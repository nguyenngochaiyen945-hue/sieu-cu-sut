// Kiểm thử tải: 1 giáo viên + N học sinh mô phỏng chơi trọn Siêu Cú Sút qua HTTP và Socket.IO thật.
// Mỗi học sinh mô phỏng: trả lời câu hỏi (đúng/sai ngẫu nhiên), sút penalty bằng thanh lực, vuốt hoặc sút tự động,
// thử sút hai lần và sút ô không hợp lệ (phải bị chặn), kết nối lại giữa chừng, sút loạt quyết định, nhận kết quả cuối.
// Chỉ dùng cho kiểm thử – các phòng chơi thực tế không bao giờ có học sinh ảo.
// Cách dùng: node tests/load-test.js [URL] [số học sinh]   (mặc định http://localhost:3000, 45)
// Biến môi trường: QCOUNT=6 ANSWER_SEC=12 SHOOT_SEC=10 TEAMS=2
'use strict';
const { io } = require('socket.io-client');
const M = require('../public/js/shared/football.mjs');

const BASE = process.argv[2] || process.env.TEST_URL || 'http://localhost:3000';
const N = +(process.argv[3] || process.env.PLAYERS || 45);
const QCOUNT = +(process.env.QCOUNT || 6);
const ANSWER_SEC = +(process.env.ANSWER_SEC || 12);
const SHOOT_SEC = +(process.env.SHOOT_SEC || 10);
const TEAMS = +(process.env.TEAMS ?? 2);
const AGENT = process.env.HTTPS_AGENT ? require(process.env.HTTPS_AGENT) : null;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const lat = { answer: [], join: [], shoot: [] };
const stats = { answers: 0, correct: 0, rejected: 0, errors: [], reconnects: 0, phases: {}, dupBlocked: 0, shots: 0, goals: 0, dupShotBlocked: 0, badAimBlocked: 0, roundResults: 0, items: 0, finals: 0, special: 0, modes: {}, actErr: {}, myShots: {}, rrShots: {}, autoFilled: 0, autoRejoin: 0, outcomes: {} };
let cookie = '';
async function http(path, opts = {}) {
  const r = await fetch(BASE + path, { method: opts.method || 'GET', headers: { 'Content-Type': 'application/json', cookie }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json() : await r.arrayBuffer();
  if (!r.ok) throw new Error(`${path}: ${data.error || r.status}`);
  return { status: r.status, data };
}
const sock = (extra = {}) => io(BASE, { transports: ['websocket'], forceNew: true, ...(AGENT ? { agent: AGENT } : {}), ...extra });
const emit = (s, ev, d) => new Promise(res => { const t = setTimeout(() => res({ error: 'timeout' }), 15000); s.emit(ev, d, (r) => { clearTimeout(t); res(r); }); });
const err = (k, r) => { if (r && r.error) { const key = `${k}: ${r.error}`; stats.actErr[key] = (stats.actErr[key] || 0) + 1; } };

// câu trả lời ngẫu nhiên hợp lệ theo dạng câu hỏi (đúng hay sai tùy may mắn)
function randomAnswer(q) {
  switch (q.type) {
    case 'single': case 'media': return pick(q.options).id;
    case 'multiple': return q.options.filter(() => Math.random() < 0.5).map(o => o.id).concat(q.options[0].id).filter((x, i, a) => a.indexOf(x) === i);
    case 'truefalse': return Math.random() < 0.5;
    case 'tfgroup': return (q.statements || []).map(() => Math.random() < 0.5);
    case 'short': return 'đáp án';
    case 'fill': return (q.blanks || [1]).map(() => 'x');
    case 'match': return (q.left || []).map((l, i) => [l.id, (q.right || [])[i]?.id]);
    case 'order': return (q.items || []).map(x => x.id);
    case 'dragdrop': return Object.fromEntries((q.items || []).map(it => [it.id, (q.zones || [])[0]?.id]));
    case 'hotspot': return { x: Math.random(), y: Math.random() };
    case 'essay': return 'Bài làm của em.';
    default: return null;
  }
}

class Bot {
  constructor(i, code) { this.i = i; this.code = code; this.s = null; this.key = null; this.id = null; this.self = null; this.phase = null; this.final = null; this.answerFn = null; this.offset = 0; this.answeredQ = new Set(); this.shotR = new Set(); this.seenR = new Set(); this.attach(); }
  attach() {
    this.s = sock();
    this.s.on('self', d => { this.self = d; if (d.serverNow) this.offset = d.serverNow - Date.now(); });
    this.s.on('phase', d => { this.phase = d; if (d.serverNow) this.offset = d.serverNow - Date.now(); if (this.i === 0) stats.phases[d.phase] = (stats.phases[d.phase] || 0) + 1; this.onPhase(d); });
    this.s.on('final', d => { if (!this.final) stats.finals++; this.final = d; });
    this.s.on('cresult', r => { if (r.correct) stats.correct++; if (r.item) stats.items++; if (r.correct && !M.BALLS[r.ball]?.special) stats.errors.push('trả lời đúng mà không nhận bóng đặc biệt'); if (!r.correct && r.ball !== 'normal') stats.errors.push('trả lời sai mà nhận bóng đặc biệt'); this.lastResult = r; });
    this.s.on('roundResult', r => { if (this.i === 0 && !r.restored) stats.roundResults++; this.lastRound = r; if (r.shot && !r.restored && !this.seenR.has(r.round)) { this.seenR.add(r.round); (stats.rrShots[r.round] ||= []).push(r.shot.outcome); if (r.shot.server) stats.autoFilled++; } });
    this.s.on('tally', () => stats.errors.push('học sinh nhận được bảng sút của màn chiếu'));
    // mạng chập chờn: socket tự nối lại thì vào lại phòng bằng khóa cũ, như điện thoại thật
    this.s.io.on('reconnect', () => { stats.autoRejoin++; this.join().catch(() => {}); });
    this.s.on('kicked', () => stats.errors.push(`học sinh ${this.i + 1} bị mời ra`));
  }
  async join() {
    const t = Date.now();
    const r = await emit(this.s, 'player:join', this.key ? { code: this.code, key: this.key } : { code: this.code, name: `Học sinh thử ${this.i + 1}`, look: { avatar: M.AVATAR_KEYS[this.i % M.AVATAR_KEYS.length], color: this.i % 8 } });
    lat.join.push(Date.now() - t);
    if (r.error) { stats.errors.push('vào phòng: ' + r.error); return; }
    this.key = r.key; this.id = r.playerId;
  }
  reconnect() { const old = this.s; old.disconnect(); this.attach(); stats.reconnects++; return this.join(); }
  onPhase(p) {
    if (p.paused) return;
    if (p.phase === 'question' && p.cq && !this.answeredQ.has(p.cq.qIndex)) { this.answeredQ.add(p.cq.qIndex); setTimeout(() => this.answer(p.cq).catch(e => stats.errors.push('bot: ' + e.message)), 1500 + Math.random() * Math.min(9000, (p.cq.deadline - p.cq.startsAt) * 0.6)); }
    if (['shoot', 'finalShoot'].includes(p.phase) && p.shoot && !this.shotR.has(p.shoot.round)) {
      this.shotR.add(p.shoot.round);
      const ms = Math.max(700, Math.min((p.shoot.until - Date.now() - this.offset) * 0.8, 700 + Math.random() * 6500));
      setTimeout(() => this.shoot(p.shoot).catch(e => stats.errors.push('bot sút: ' + e.message)), ms);
    }
  }
  async answer(pl) {
    const q = pl.question;
    const ans = this.answerFn ? this.answerFn(pl.qIndex, q) : (Math.random() < 0.92 ? randomAnswer(q) : null);
    if (ans === null || ans === undefined) return;
    const t = Date.now(); const r = await emit(this.s, 'player:answer', { qIndex: pl.qIndex, answer: ans }); lat.answer.push(Date.now() - t);
    if (r?.error) { stats.rejected++; err('answer', r); } else stats.answers++;
    if (!r?.error && Math.random() < 0.05) { const d = await emit(this.s, 'player:answer', { qIndex: pl.qIndex, answer: ans }); if (d?.error) stats.dupBlocked++; else stats.errors.push('nhận trả lời trùng'); }
  }
  async shoot(sh) {
    if (Math.random() > 0.95) return; // vài bạn không kịp sút
    if (Math.random() < 0.05) { const r = await emit(this.s, 'player:shoot', { round: sh.round, aim: 12, mode: 'meter', at: 1000 }); if (r?.error) stats.badAimBlocked++; else stats.errors.push('nhận ô sút không hợp lệ'); await sleep(150); }
    const x = Math.random(); const mode = x < 0.65 ? 'meter' : x < 0.9 ? 'swipe' : 'auto';
    const at = Date.now() + this.offset - sh.startAt;
    const d = { round: sh.round, aim: Math.floor(Math.random() * 9), mode, at, power: 0.4 + Math.random() * 0.5 };
    const t = Date.now(); const r = await emit(this.s, 'player:shoot', d); lat.shoot.push(Date.now() - t);
    if (r?.error) { err('shoot', r); return; }
    stats.shots++; stats.modes[mode] = (stats.modes[mode] || 0) + 1; stats.outcomes[r.shot.outcome] = (stats.outcomes[r.shot.outcome] || 0) + 1;
    if (r.shot.outcome === 'goal') stats.goals++;
    if (M.BALLS[r.shot.ball]?.special) stats.special++;
    if (mode === 'meter' && Math.abs(r.shot.power - M.meterPower(Math.max(0, Math.min(at, at)))) > 0.6) stats.errors.push('lực sút lệch quá xa thanh lực');
    (stats.myShots[sh.round] ||= []).push(r.shot.outcome);
    if (Math.random() < 0.1) { await sleep(200); const r2 = await emit(this.s, 'player:shoot', d); if (r2?.error) stats.dupShotBlocked++; else stats.errors.push('nhận cú sút thứ hai'); }
  }
}

async function main() {
  console.log(`Kiểm thử tải ${BASE} với ${N} học sinh mô phỏng, ${QCOUNT} câu, trả lời ${ANSWER_SEC}s, sút ${SHOOT_SEC}s, ${TEAMS ? TEAMS + ' đội' : 'cá nhân'}`);
  await http('/api/auth/register', { method: 'POST', body: { email: `tai${Date.now()}@kiem-thu.vn`, name: 'Giáo viên kiểm thử', password: 'matkhau123' } });
  const sets = (await http('/api/sets')).data; const set = sets.find(s => /Khởi động/.test(s.title)) || sets[0];
  const room = (await http('/api/rooms', { method: 'POST', body: { setId: set.id, settings: { minutes: 6, questionCount: QCOUNT, answerSec: ANSWER_SEC, shootSec: SHOOT_SEC, teams: TEAMS, goalTarget: 50, className: '7A' } } })).data;
  const host = sock({ extraHeaders: { cookie } });
  let hphase = null, hstate = null; const hPhases = []; let tallies = 0, hostShots = 0;
  host.on('phase', p => { hphase = p; if (hPhases[hPhases.length - 1] !== p.phase) hPhases.push(p.phase); });
  host.on('state', s => { hstate = s; }); host.on('tally', () => tallies++); host.on('fx', e => { if (e.type === 'shot') hostShots++; });
  const hj = await emit(host, 'host:join', room.code); if (hj?.error) throw new Error(hj.error);
  const bots = [];
  for (let i = 0; i < N; i++) { const b = new Bot(i, room.code); bots.push(b); await b.join(); await sleep(20); }
  console.log(`Đã vào phòng ${room.code}: ${bots.length} học sinh`);
  await sleep(1000);
  if (TEAMS) { const sizes = Array(TEAMS).fill(0); hstate.players.forEach(p => sizes[p.team]++); if (Math.max(...sizes) - Math.min(...sizes) > 1) stats.errors.push('chia đội không đều: ' + sizes); const mv = await emit(host, 'host:team', { id: hstate.players[0].id, team: TEAMS - 1 }); if (mv?.error) stats.errors.push('đổi đội: ' + mv.error); await emit(host, 'host:balance'); }
  const t0 = Date.now();
  const st = await emit(host, 'host:start'); if (st?.error) throw new Error(st.error);
  setTimeout(() => { for (const b of bots.slice(0, 5)) b.reconnect(); }, 30000);
  let resWait = 0;
  while (true) {
    await sleep(1000);
    if (hphase?.phase === 'results' && bots.every(b => b.final || !b.id)) break;
    if (hphase?.phase === 'results') { resWait = resWait || Date.now(); if (Date.now() - resWait > 20000) { stats.errors.push(`${bots.filter(b => !b.final).length} học sinh chưa nhận kết quả cuối: ${bots.filter(b => !b.final).map(b => b.i + 1 + (b.s.connected ? '' : ' (mất kết nối)')).join(', ')}`); break; } }
    if ((Date.now() - t0) % 30000 < 1000) console.log(`  … ${Math.round((Date.now() - t0) / 1000)}s: ${hphase?.phase} vòng ${hphase?.round ?? '-'}, ${bots.filter(b => b.s.connected).length}/${bots.length} đang kết nối`);
    if (Date.now() - t0 > 15 * 60000) { stats.errors.push('quá thời gian chờ'); break; }
  }
  const dur = (Date.now() - t0) / 1000;
  if (stats.finals < bots.filter(b => b.id).length) stats.errors.push(`chỉ ${stats.finals}/${bots.length} học sinh nhận kết quả cuối`);
  const log = hstate?.roundLog || [];
  for (const x of log) { const mine = stats.rrShots[x.round] || []; if (mine.length !== x.shots) stats.errors.push(`vòng ${x.round}: máy chủ đếm ${x.shots} cú sút, bot sút ${mine.length}`); if (mine.filter(o => o === 'goal').length !== x.goal) stats.errors.push(`vòng ${x.round}: số bàn thắng lệch`); }
  if (log.length !== QCOUNT) stats.errors.push(`chỉ có ${log.length}/${QCOUNT} vòng sút`);
  const fin = hphase?.results?.final; if (!fin || fin.shots == null) stats.errors.push('chưa có loạt sút quyết định');
  const cg = hphase?.results?.goals; const botGoals = bots.reduce((a, b) => a + (b.final?.goals || 0), 0); if (cg !== botGoals) stats.errors.push(`tổng bàn thắng máy chủ ${cg}, các bạn nhận ${botGoals}`);
  if (TEAMS && (hphase?.results?.teams || []).length !== TEAMS) stats.errors.push('thiếu bảng đội');
  await emit(host, 'host:finish');
  const rep = (await http(`/api/sessions/${room.sessionId}/report`)).data;
  for (const f of ['xlsx', 'csv', 'pdf']) { const r = await http(`/api/sessions/${room.sessionId}/export.${f}`); if (!r.data.byteLength) stats.errors.push('xuất ' + f + ' rỗng'); }
  if ((rep.match?.rounds?.length || 0) !== log.length) stats.errors.push('báo cáo thiếu các vòng sút');
  if (rep.match.goals !== cg) stats.errors.push(`báo cáo ${rep.match.goals} bàn, máy chủ ${cg}`);
  const mt = (await http(`/api/sessions/${room.sessionId}/match`)).data; if (!mt.rounds?.length) stats.errors.push('không xem lại được trận đấu');
  const q = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? `trung vị ${s[Math.floor(s.length / 2)]} ms, lớn nhất ${s[s.length - 1]} ms` : '-'; };
  console.log(`\nHoàn thành sau ${dur.toFixed(0)} giây (${(dur / 60).toFixed(1)} phút)`);
  console.log('Giai đoạn:', hPhases.join(' → '));
  console.log(`Đáp án: ${stats.answers} (đúng ${stats.correct}), bị từ chối ${stats.rejected}, chặn gửi trùng ${stats.dupBlocked}, trang bị ${stats.items}`);
  console.log(`Sút: ${stats.shots} cú (${JSON.stringify(stats.modes)}), ${stats.goals} bàn, bóng đặc biệt ${stats.special}; kết quả ${JSON.stringify(stats.outcomes)}; chặn sút lần hai ${stats.dupShotBlocked}, chặn ô sai ${stats.badAimBlocked}; máy sút giúp ${stats.autoFilled} cú; màn chiếu nhận ${hostShots} cú sút, ${tallies} cập nhật tỉ số`);
  console.log('Các vòng:', log.map(x => `${x.round}:${x.keeperName}/${x.eventName} ${x.goal}/${x.shots}`).join(' | '));
  console.log(`Loạt sút quyết định: ${fin?.goal}/${fin?.shots} bàn, đúng cả lớp ${fin?.accuracy}% / mục tiêu ${fin?.target}% → ${fin?.super ? 'CÚ SÚT TRI THỨC' : 'chưa đạt'}`);
  if (TEAMS) console.log('Đội:', (hphase?.results?.teams || []).map(t => `${t.name} ${t.members} bạn, KT TB ${t.knowledgeAvg}, ${t.goals} bàn (${t.goalsAvg}/người)`).join(' | '));
  console.log(`Kết nối lại ${stats.reconnects} (tự nối lại ${stats.autoRejoin}); nhận kết quả cuối ${stats.finals}; đúng cả lớp ${hstate?.classAccuracy}%`);
  console.log('Lỗi hành động (bình thường khi bấm sát giờ):', JSON.stringify(stats.actErr));
  console.log(`Độ trễ: vào phòng ${q(lat.join)}; gửi đáp án ${q(lat.answer)}; sút ${q(lat.shoot)}`);
  console.log(`Báo cáo: ${rep.players.length} học sinh, ${rep.questions.length} câu hỏi, ${rep.match.rounds.length} vòng sút`);
  if (stats.errors.length) console.log('LỖI:', stats.errors.slice(0, 20)); else console.log('Không có lỗi.');
  for (const b of bots) b.s.disconnect(); host.disconnect();
  process.exit(stats.errors.length ? 1 : 0);
}
if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { Bot, stats, randomAnswer };
