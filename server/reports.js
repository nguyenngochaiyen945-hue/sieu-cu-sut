// Báo cáo kết quả học tập: thống kê, xuất Excel / CSV / PDF
'use strict';
const path = require('path');
const XLSX = require('xlsx');
const PDFDocument = require('pdfkit');
const { db } = require('./db');
const Q = require('./questions');
const M = require('../public/js/shared/football.mjs');

function buildReport(sessionId, teacherId) {
  const s = db.prepare('SELECT * FROM game_sessions WHERE id=? AND teacher_id=?').get(sessionId, teacherId);
  if (!s) return null;
  const settings = JSON.parse(s.settings);
  const allQs = JSON.parse(s.questions_snapshot);
  const questions = allQs;
  // chỉ các câu đã phát trong lượt chơi (theo đúng thứ tự)
  const played = Array.isArray(settings.played) ? settings.played : [];
  const nPlayed = played.length;
  const players = db.prepare('SELECT * FROM session_players WHERE session_id=? ORDER BY knowledge DESC, correct DESC, name').all(sessionId);
  const allAnswers = db.prepare('SELECT * FROM answers WHERE session_id=?').all(sessionId);
  const answers = allAnswers.filter(a => a.round !== 'rescue');
  const rescueAns = allAnswers.filter(a => a.round === 'rescue');
  const qkey = (i) => `${s.code}:${s.id}:${i}`;

  const byPlayer = new Map(players.map(p => [p.id, []]));
  answers.forEach(a => byPlayer.get(a.player_id)?.push(a));

  const playerRows = players.map((p, i) => {
    const list = byPlayer.get(p.id) || [];
    const objective = list.filter(a => !a.needs_grading);
    const correct = objective.filter(a => a.is_correct).length;
    const knowledge = list.reduce((s2, a) => s2 + a.points + a.speed_bonus, 0);
    const avgTime = list.length ? list.reduce((s2, a) => s2 + a.time_ms, 0) / list.length / 1000 : 0;
    const detail = (() => { try { return JSON.parse(p.race_detail || '{}'); } catch { return {}; } })();
    let avatar = ''; try { avatar = JSON.parse(p.hero || '{}').avatar || ''; } catch { /* bỏ qua */ }
    return {
      rank: i + 1, id: p.id, name: p.name, studentCode: p.student_code, avatar, avatarName: M.AVATARS[avatar]?.name || '',
      knowledge: Math.round(knowledge * 10) / 10, answered: list.length, correct, wrong: objective.length - correct,
      unanswered: Math.max(0, nPlayed - list.length), accuracy: objective.length ? Math.round(correct / objective.length * 100) : 0,
      avgTime: Math.round(avgTime * 10) / 10, bestStreak: p.best_streak || 0,
      items: (detail.items || []).map(k => M.ITEMS[k]?.name || k), team: p.team, teamName: p.team >= 0 ? M.TEAMS[p.team]?.name || '' : '',
      goals: p.coins || 0, shots: p.popped || 0, sport: p.gold || 0, specialGoals: detail.specialGoals || 0, shotList: detail.shots || [], finalShot: detail.final || null,
      pendingEssays: list.filter(a => a.needs_grading && !a.graded).length,
    };
  }).sort((a, b) => b.knowledge - a.knowledge || b.correct - a.correct).map((r, i) => ({ ...r, rank: i + 1 }));

  const qStats = played.map((i, n) => {
    const q = questions[i];
    const list = answers.filter(a => a.q_index === i);
    const correct = list.filter(a => a.is_correct).length;
    const avgRatio = list.length ? list.reduce((s2, a) => s2 + a.ratio, 0) / list.length : 0;
    return {
      index: i, number: n + 1, type: q.type, typeName: Q.TYPES[q.type], level: q.level, levelName: Q.LEVELS[q.level], text: q.type === 'fill' ? String(q.data.text).replace(/\[([^\]]+)\]/g, (m, a) => `[${a.split('|')[0].trim()}]`) : q.data.text,
      answered: list.length, correct, wrong: list.length - correct, rate: list.length ? Math.round(correct / list.length * 100) : 0,
      avgScore: Math.round(avgRatio * 100), avgTime: list.length ? Math.round(list.reduce((s2, a) => s2 + a.time_ms, 0) / list.length / 100) / 10 : 0,
      answerText: Q.answerText(q), points: q.points,
    };
  });
  const levelStats = [1, 2, 3].map(l => {
    const idx = new Set(played.filter(i => questions[i].level === l));
    const list = answers.filter(a => idx.has(a.q_index) && !a.needs_grading);
    const c = list.filter(a => a.is_correct).length;
    return { level: l, name: Q.LEVELS[l], questions: idx.size, answers: list.length, correct: c, rate: list.length ? Math.round(c / list.length * 100) : 0 };
  });
  const hardest = qStats.filter(q => q.answered > 0 && q.type !== 'essay').sort((a, b) => a.rate - b.rate).slice(0, 5).filter(q => q.rate < 70);
  const essays = answers.filter(a => a.needs_grading).map(a => {
    const p = players.find(x => x.id === a.player_id); const q = questions[a.q_index];
    return { answerId: a.id, player: p?.name, qNumber: played.indexOf(a.q_index) + 1, question: q?.data.text, rubric: q?.data.rubric, answer: JSON.parse(a.answer || 'null'), maxPoints: q?.points, points: a.points, graded: !!a.graded, comment: a.teacher_comment };
  });
  const total = answers.filter(a => !a.needs_grading);
  let info = {}; try { info = JSON.parse(s.case_info || '{}'); } catch { /* bỏ qua */ }
  const OUT = { goal: 'Vào lưới', save: 'Thủ môn cản', post: 'Trúng cột', bar: 'Trúng xà', miss: 'Ra ngoài', duck: 'Đập trúng vịt' };
  const rounds = (info.rounds || []).map(x => ({ ...x, highlightName: x.highlight?.name || '', highlightText: x.highlight ? `${x.highlight.name}: ${OUT[x.highlight.shot.outcome]} (${M.BALLS[x.highlight.shot.ball]?.name || ''}, ${M.CELL_NAMES[x.highlight.shot.aim]})` : '' }));
  const teams = (info.teams || []).map(t => ({ ...t }));
  if (teams.length) for (const t of teams) { const mem = playerRows.filter(p => p.team === t.team); t.members = mem.length; t.knowledge = Math.round(mem.reduce((a, p) => a + p.knowledge, 0)); t.knowledgeAvg = mem.length ? Math.round(t.knowledge / mem.length) : 0; t.goals = mem.reduce((a, p) => a + p.goals, 0); t.goalsAvg = mem.length ? Math.round(t.goals / mem.length * 100) / 100 : 0; t.accuracy = mem.length ? Math.round(mem.reduce((a, p) => a + p.accuracy, 0) / mem.length) : 0; }
  const match = { finished: ['finished', 'ended'].includes(s.status) || !!info.final, rounds, final: info.final || null, teams, goals: playerRows.reduce((a, p) => a + p.goals, 0), shots: playerRows.reduce((a, p) => a + p.shots, 0), outcomes: OUT,
    settings: { minutes: settings.minutes, answerSec: settings.answerSec, shootSec: settings.shootSec, teams: settings.teams || 0, goalTarget: settings.goalTarget, className: settings.className || '' } };
  const maxKnowledge = played.reduce((s2, i) => s2 + questions[i].points, 0);
  return {
    session: { id: s.id, code: s.code, title: s.set_title, created_at: s.created_at, started_at: s.started_at, ended_at: s.ended_at, status: s.status, minutes: settings.minutes },
    summary: {
      players: players.length, questions: nPlayed, maxKnowledge,
      accuracy: total.length ? Math.round(total.filter(a => a.is_correct).length / total.length * 100) : 0,
      avgKnowledge: playerRows.length ? Math.round(playerRows.reduce((s2, p) => s2 + p.knowledge, 0) / playerRows.length) : 0,
      avgTime: answers.length ? Math.round(answers.reduce((s2, a) => s2 + a.time_ms, 0) / answers.length / 100) / 10 : 0,
    },
    players: playerRows, questions: qStats, levels: levelStats, hardest, essays, match,
    detail: answers.map(a => ({ player: a.player_id, q: played.indexOf(a.q_index), ratio: a.ratio, text: Q.describeAnswer(questions[a.q_index], qkey(a.q_index), JSON.parse(a.answer || 'null')) })),
  };
}

const fmtDate = (t) => t ? new Date(t).toLocaleString('vi-VN', { timeZone: process.env.TZ_DISPLAY || 'Asia/Ho_Chi_Minh' }) : '';

function playersTable(r) {
  return [['Hạng', 'Họ tên', 'Mã HS', 'Cầu thủ', 'Đội', 'Điểm kiến thức', 'Số câu trả lời', 'Đúng', 'Sai', 'Chưa làm', 'Tỉ lệ chính xác (%)', 'TG trả lời TB (giây)', 'Chuỗi đúng dài nhất', 'Tự luận chờ chấm', 'Số cú sút', 'Số bàn thắng', 'Bàn thắng bằng bóng đặc biệt', 'Điểm thể thao', 'Trang bị nhận được'],
    ...r.players.map(p => [p.rank, p.name, p.studentCode, p.avatarName, p.teamName, p.knowledge, p.answered, p.correct, p.wrong, p.unanswered, p.accuracy, p.avgTime, p.bestStreak, p.pendingEssays, p.shots, p.goals, p.specialGoals, p.sport, p.items.join(', ')])];
}

function toXlsx(r) {
  const wb = XLSX.utils.book_new(); const mt = r.match;
  const info = [['BÁO CÁO KẾT QUẢ – SIÊU CÚ SÚT – ĐẠI CHIẾN SÂN CỎ TRI THỨC'], [], ['Bộ câu hỏi', r.session.title], ['Mã phòng', r.session.code], ['Lớp', mt.settings.className], ['Thời gian', fmtDate(r.session.started_at || r.session.created_at)], ['Thời lượng dự kiến (phút)', mt.settings.minutes],
    ['Hình thức', mt.settings.teams ? `Chia ${mt.settings.teams} đội` : 'Cá nhân'], ['Số học sinh', r.summary.players], ['Số câu hỏi đã chơi', r.summary.questions], ['Tỉ lệ chính xác cả lớp (%)', r.summary.accuracy], ['Điểm kiến thức TB', r.summary.avgKnowledge], ['Điểm tối đa', r.summary.maxKnowledge],
    ['Tổng số cú sút', mt.shots], ['Tổng số bàn thắng', mt.goals], ['Mục tiêu kiến thức cho CÚ SÚT TRI THỨC (%)', mt.settings.goalTarget], ['CÚ SÚT TRI THỨC', mt.final ? (mt.final.super ? 'Đã kích hoạt' : 'Chưa đạt mục tiêu') : '(chưa tới loạt sút quyết định)'],
    [], ['Theo mức độ', 'Số câu', 'Lượt trả lời', 'Đúng', 'Tỉ lệ (%)'], ...r.levels.map(l => [l.name, l.questions, l.answers, l.correct, l.rate]),
    [], ['Câu hỏi nhiều học sinh trả lời sai', 'Tỉ lệ đúng (%)'], ...r.hardest.map(q => [`Câu ${q.number}: ${q.text}`, q.rate])];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(info), 'Tổng quan');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(playersTable(r)), 'Học sinh');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Câu', 'Dạng', 'Mức độ', 'Nội dung', 'Đáp án đúng', 'Lượt trả lời', 'Đúng', 'Sai', 'Tỉ lệ đúng (%)', 'Điểm TB (%)', 'TG TB (giây)'],
    ...r.questions.map(q => [q.number, q.typeName, q.levelName, q.text, q.answerText, q.answered, q.correct, q.wrong, q.rate, q.avgScore, q.avgTime])]), 'Câu hỏi');
  if (mt.teams.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Đội', 'Số thành viên', 'Tổng điểm kiến thức', 'Điểm kiến thức TB/người', 'Tỉ lệ chính xác TB (%)', 'Số bàn thắng', 'Bàn thắng TB/người'],
    ...mt.teams.map(t => [t.name, t.members, t.knowledge, t.knowledgeAvg, t.accuracy, t.goals, t.goalsAvg])]), 'Đội bóng');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Vòng', 'Thủ môn', 'Tình huống', 'Số cú sút', 'Vào lưới', 'Thủ môn cản', 'Trúng cột/xà', 'Ra ngoài', 'Cú sút tiêu biểu'],
    ...mt.rounds.map(x => [x.round, x.keeperName, x.eventName, x.shots, x.goal, x.save, (x.post || 0) + (x.bar || 0), (x.miss || 0) + (x.duck || 0), x.highlightText]),
    ...(mt.final && mt.final.shots != null ? [['Loạt sút quyết định', M.GIANT.name, mt.final.super ? 'CÚ SÚT TRI THỨC' : '', mt.final.shots, mt.final.goal, mt.final.save, (mt.final.post || 0) + (mt.final.bar || 0), (mt.final.miss || 0) + (mt.final.duck || 0), '']] : [])]), 'Các vòng sút');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Học sinh', 'Vòng', 'Vị trí sút', 'Lực sút', 'Loại bóng', 'Thủ môn', 'Kết quả', 'Sút tự động'],
    ...r.players.flatMap(p => [...p.shotList.map(x => [p.name, x.r, M.CELL_NAMES[x.aim], Math.round(x.power * 100) + '%', M.BALLS[x.ball]?.name || x.ball, M.KEEPERS[x.keeper]?.short || x.keeper, mt.outcomes[x.outcome] || x.outcome, x.auto ? 'Có' : '']),
      ...(p.finalShot ? [[p.name, 'Quyết định', M.CELL_NAMES[p.finalShot.aim], '', M.BALLS[p.finalShot.ball]?.name || '', M.GIANT.short, mt.outcomes[p.finalShot.outcome] || '', '']] : [])])]), 'Từng cú sút');
  const pname = new Map(r.players.map(p => [p.id, p.name]));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Học sinh', 'Câu', 'Câu trả lời', 'Tỉ lệ điểm'], ...r.detail.map(d => [pname.get(d.player), d.q + 1, d.text, d.ratio])]), 'Chi tiết');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

function toCsv(r) {
  const rows = playersTable(r);
  const esc = (v) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '\ufeff' + rows.map(row => row.map(esc).join(',')).join('\r\n');
}

function toPdf(r, res) {
  const fonts = path.join(__dirname, '..', 'fonts');
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: 'Báo cáo Siêu Cú Sút' } });
  doc.registerFont('R', path.join(fonts, 'DejaVuSans.ttf'));
  doc.registerFont('B', path.join(fonts, 'DejaVuSans-Bold.ttf'));
  doc.pipe(res);
  const W = doc.page.width - 80;
  doc.font('B').fontSize(17).fillColor('#9b2fc4').text('BÁO CÁO KẾT QUẢ – SIÊU CÚ SÚT', { align: 'center' });
  doc.moveDown(0.3).font('R').fontSize(10).fillColor('#333')
    .text(`Bộ câu hỏi: ${r.session.title}   •   Mã phòng: ${r.session.code}`, { align: 'center' })
    .text(`Thời gian: ${fmtDate(r.session.started_at || r.session.created_at)}`, { align: 'center' });
  doc.moveDown(0.8);
  const box = (label, val, x, y) => { doc.roundedRect(x, y, 120, 46, 6).fillAndStroke('#eaf2ff', '#a9c6ff'); doc.fillColor('#1f4fc4').font('B').fontSize(16).text(val, x, y + 6, { width: 120, align: 'center' }); doc.font('R').fontSize(8).fillColor('#555').text(label, x, y + 29, { width: 120, align: 'center' }); };
  const y0 = doc.y;
  box('Học sinh', String(r.summary.players), 40, y0); box('Câu hỏi', String(r.summary.questions), 170, y0); box('Tỉ lệ chính xác', r.summary.accuracy + '%', 300, y0); box('Điểm TB / tối đa', `${r.summary.avgKnowledge}/${r.summary.maxKnowledge}`, 430, y0);
  doc.y = y0 + 60;
  // biểu đồ theo mức độ
  doc.font('B').fontSize(12).fillColor('#222').text('Kết quả theo mức độ nhận thức', 40);
  doc.moveDown(0.3);
  r.levels.forEach(l => {
    const y = doc.y; doc.font('R').fontSize(9).fillColor('#333').text(`${l.name} (${l.questions} câu)`, 40, y + 2, { width: 120 });
    doc.rect(165, y, 300, 12).fill('#eee'); doc.rect(165, y, 3 * l.rate, 12).fill(['#4caf50', '#2196f3', '#ff9800'][l.level - 1]);
    doc.fillColor('#333').text(`${l.rate}%`, 472, y + 2); doc.y = y + 18;
  });
  doc.moveDown(0.5);
  const table = (headers, widths, rows) => {
    const draw = (cells, bold, fill) => {
      const y = doc.y; const h = Math.max(16, ...cells.map((c, i) => doc.font(bold ? 'B' : 'R').fontSize(8).heightOfString(String(c), { width: widths[i] - 6 }) + 6));
      if (y + h > doc.page.height - 50) { doc.addPage(); return draw(cells, bold, fill); }
      if (fill) doc.rect(40, y, W, h).fill(fill);
      let x = 40; cells.forEach((c, i) => { doc.fillColor('#222').font(bold ? 'B' : 'R').fontSize(8).text(String(c), x + 3, y + 3, { width: widths[i] - 6 }); x += widths[i]; });
      doc.y = y + h; return null;
    };
    draw(headers, true, '#dce8ff'); rows.forEach((r2, i) => draw(r2, false, i % 2 ? '#f6f9ff' : null));
  };
  doc.font('B').fontSize(12).fillColor('#222').text('Kết quả từng học sinh', 40); doc.moveDown(0.3);
  table(['#', 'Họ tên', 'Mã HS', 'Điểm KT', 'Đúng', 'Sai', 'Chính xác', 'TG TB'], [26, 160, 70, 60, 45, 45, 55, 54],
    r.players.map(p => [p.rank, p.name, p.studentCode, p.knowledge, p.correct, p.wrong, p.accuracy + '%', p.avgTime + 's']));
  doc.moveDown(0.8); doc.font('B').fontSize(12).text('Thống kê theo câu hỏi', 40); doc.moveDown(0.3);
  table(['Câu', 'Nội dung', 'Mức độ', 'Đáp án đúng', 'Tỉ lệ đúng'], [30, 220, 65, 145, 55], r.questions.map(q => [q.number, q.text.slice(0, 200), q.levelName, q.answerText.slice(0, 150), q.rate + '%']));
  const mt = r.match;
  doc.moveDown(0.8); doc.font('B').fontSize(12).text('Trận đấu của lớp (điểm thể thao không tính vào điểm kiến thức)', 40); doc.moveDown(0.3);
  doc.font('R').fontSize(10).text(`Tổng cộng ${mt.goals} bàn thắng / ${mt.shots} cú sút. CÚ SÚT TRI THỨC: ${mt.final ? (mt.final.super ? 'đã kích hoạt' : `chưa đạt mục tiêu ${mt.settings.goalTarget}%`) : 'chưa tới loạt sút quyết định'}.`, 40);
  doc.moveDown(0.3);
  table(['Vòng', 'Thủ môn', 'Tình huống', 'Cú sút', 'Vào lưới', 'Bị cản', 'Cột/xà', 'Cú sút tiêu biểu'], [36, 95, 80, 40, 45, 40, 40, 139], mt.rounds.map(x => [x.round, x.keeperName, x.eventName, x.shots, x.goal, x.save, (x.post || 0) + (x.bar || 0), x.highlightText]));
  if (mt.teams.length) { doc.moveDown(0.6); doc.font('B').fontSize(12).text('Kết quả từng đội (tính trung bình theo số thành viên)', 40); doc.moveDown(0.3);
    table(['Đội', 'Thành viên', 'Điểm KT TB/người', 'Chính xác TB', 'Bàn thắng', 'Bàn TB/người'], [130, 70, 95, 75, 70, 75], mt.teams.map(t => [t.name, t.members, t.knowledgeAvg, t.accuracy + '%', t.goals, t.goalsAvg])); }
  doc.moveDown(0.6); doc.font('B').fontSize(12).text('Thành tích sút bóng từng học sinh', 40); doc.moveDown(0.3);
  table(['Họ tên', 'Đội', 'Cú sút', 'Bàn thắng', 'Bóng đặc biệt', 'Điểm thể thao'], [170, 90, 60, 70, 70, 55], r.players.slice().sort((a, b) => b.goals - a.goals).map(p => [p.name, p.teamName, p.shots, p.goals, p.specialGoals, p.sport]));
  if (r.hardest.length) { doc.moveDown(0.8); doc.font('B').fontSize(12).text('Câu hỏi cần ôn tập lại (nhiều học sinh trả lời sai)', 40); doc.moveDown(0.3); r.hardest.forEach(q => doc.font('R').fontSize(9).text(`• Câu ${q.number} (${q.rate}% đúng): ${q.text.slice(0, 160)}`, 48)); }
  doc.end();
}

module.exports = { buildReport, toXlsx, toCsv, toPdf };
