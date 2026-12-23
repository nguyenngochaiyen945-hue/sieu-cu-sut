// Kiểm thử nhanh toàn hệ thống: khởi động máy chủ trên CSDL tạm, kiểm tra API, chấm điểm 12 dạng câu hỏi,
// chống lộ đáp án, nhập/xuất tệp, tự học và một ván chơi ngắn qua Socket.IO.
// Chạy: npm test
'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { io } = require('socket.io-client');

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'scs-'));
process.env.DATA_DIR = DATA; // máy chủ và bài kiểm thử dùng chung khóa mã hóa trong thư mục dữ liệu tạm
const Q = require('../server/questions.js');
let pass = 0, fail = 0; let cookie = '';
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ĐẠT  ', name); } else { fail++; console.log('  LỖI  ', name, extra); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function http(p, opts = {}) {
  const isForm = opts.body instanceof FormData;
  const r = await fetch(BASE + p, { method: opts.method || 'GET', headers: { ...(isForm ? {} : { 'Content-Type': 'application/json' }), cookie }, body: opts.body ? (isForm ? opts.body : JSON.stringify(opts.body)) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, ct, data: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}
const emit = (s, ev, arg) => new Promise((res) => s.emit(ev, arg, res));

function correctAnswer(q, key) {
  const d = q.data; const t = (k, i) => Q.tok(key, k, i);
  switch (q.type) {
    case 'single': case 'media': return t('opt', d.correct);
    case 'multiple': return d.correct.map(i => t('opt', i));
    case 'truefalse': return d.correct;
    case 'tfgroup': return d.statements.map(s => s.correct);
    case 'short': return d.accepted[0];
    case 'fill': return Q.parseBlanks(d.text).blanks.map(b => b[0]);
    case 'match': return Object.fromEntries(d.pairs.map((_, i) => [t('L', i), t('R', i)]));
    case 'dragdrop': return Object.fromEntries(d.items.map((it, i) => [t('I', i), it.cat]));
    case 'order': return d.items.map((_, i) => t('O', i));
    case 'hotspot': return { x: d.regions[0].x, y: d.regions[0].y };
    case 'essay': return 'Bài làm tự luận';
  }
}

async function main() {
  const srv = spawn(process.execPath, ['--no-warnings', path.join(__dirname, '../server/index.js')], { env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  try {
    for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/health')).ok) break; } catch { } await sleep(150); }
    console.log('1. Máy chủ & trang');
    for (const p of ['/', '/giao-vien', '/play', '/tu-hoc', '/trinh-chieu', '/js/play.js', '/js/host.js', '/js/art.js', '/js/audio.js', '/js/shared/football.mjs', '/js/film.js', '/js/pitch.js', '/css/sc.css', '/css/host-sc.css', '/tran-dau', '/match.html', '/health', '/socket.io/socket.io.esm.min.js']) { const r = await http(p); ok(r.status === 200, `GET ${p}`, r.status); }

    console.log('2. Tài khoản giáo viên');
    ok((await http('/api/sets')).status === 401, 'Chưa đăng nhập thì không xem được bộ câu hỏi');
    const reg = await http('/api/auth/register', { method: 'POST', body: { email: 'gv@truong.vn', name: 'Cô Mai', password: 'matkhau123' } });
    ok(reg.data.ok, 'Đăng ký');
    ok((await http('/api/auth/register', { method: 'POST', body: { email: 'gv@truong.vn', name: 'X', password: 'matkhau123' } })).status >= 400, 'Không đăng ký trùng email');
    await http('/api/auth/logout', { method: 'POST' }); cookie = '';
    ok((await http('/api/auth/login', { method: 'POST', body: { email: 'gv@truong.vn', password: 'sai' } })).status >= 400, 'Sai mật khẩu bị từ chối');
    ok((await http('/api/auth/login', { method: 'POST', body: { email: 'gv@truong.vn', password: 'matkhau123' } })).data.ok, 'Đăng nhập');
    ok((await http('/api/auth/me')).data.name === 'Cô Mai', 'Thông tin tài khoản');

    console.log('3. Ngân hàng câu hỏi & 12 dạng câu hỏi');
    const sets0 = (await http('/api/sets')).data; const quick = sets0.find(x => /Khởi động/.test(x.title)); const sets = [sets0.find(x => /12 dạng/.test(x.title))];
    ok(sets0.length === 2 && quick?.count >= 6 && sets[0]?.count === 14, 'Có bộ mẫu khởi động nhanh và bộ mẫu đủ 12 dạng', sets0.map(x => x.title + ':' + x.count).join(','));
    const full = (await http(`/api/sets/${sets[0].id}`)).data; const qs = full.questions || full;
    const types = new Set(qs.map(q => q.type)); ok(types.size === 12, 'Bộ mẫu có đủ 12 dạng', [...types].join(','));
    for (const q of qs) {
      const key = 'test:' + q.id; const san = JSON.stringify(Q.sanitize(q, key));
      const leak = /"correct"|"accepted"|"regions"|"explanation"|"cat"\s*:/.test(san) || (q.type === 'fill' && san.includes('|'));
      ok(!leak, `[${q.type}] câu hỏi gửi học sinh không chứa đáp án`);
      const g = Q.grade(q, key, correctAnswer(q, key));
      if (q.type === 'essay') ok(g.needsGrading, '[essay] chuyển giáo viên chấm'); else ok(g.correct, `[${q.type}] chấm đúng khi trả lời đúng`, JSON.stringify(g));
      if (!['essay', 'truefalse'].includes(q.type)) { const w = Q.grade(q, key, q.type === 'hotspot' ? { x: -50, y: -50 } : null); ok(w.ratio === 0, `[${q.type}] chấm sai khi bỏ trống`); }
    }
    const created = await http('/api/sets', { method: 'POST', body: { title: 'Bộ kiểm thử', subject: 'Toán', grade: 'Lớp 7' } });
    const sid = created.data.id; ok(sid, 'Tạo bộ câu hỏi');
    const add = await http(`/api/sets/${sid}/questions`, { method: 'POST', body: { type: 'single', level: 2, points: 150, time_limit: 25, data: { text: 'Tính $\\sqrt{16}$', options: [{ text: '2' }, { text: '4' }, { text: '8' }], correct: 1, explanation: 'Vì 4·4 = 16' } } });
    ok(add.data.id, 'Thêm câu hỏi có công thức');
    ok((await http(`/api/sets/${sid}/questions`, { method: 'POST', body: { type: 'single', data: { text: '', options: [] } } })).status >= 400, 'Từ chối câu hỏi không hợp lệ');
    ok((await http(`/api/questions/${add.data.id}/duplicate`, { method: 'POST' })).status === 200, 'Nhân bản câu hỏi');
    ok((await http(`/api/sets/${sid}/duplicate`, { method: 'POST' })).status === 200, 'Nhân bản bộ câu hỏi');

    console.log('4. Nhập/xuất tệp');
    const tpl = await http('/api/import/template'); ok(tpl.status === 200 && tpl.data.length > 5000, 'Tải tệp Excel mẫu');
    const fd = new FormData(); fd.append('file', new Blob([tpl.data]), 'mau.xlsx');
    const parsed = await http('/api/import/parse', { method: 'POST', body: fd }); ok(parsed.data.questions?.length >= 8, 'Đọc lại tệp Excel mẫu', JSON.stringify(parsed.data.errors || '').slice(0, 200));
    const fd2 = new FormData(); fd2.append('text', 'Câu 1: Thủ đô của Việt Nam là?\nA. Huế\n*B. Hà Nội\nC. Đà Nẵng\nGiải thích: Hà Nội.\n\nCâu 2: 2 + 2 = ?\nĐáp án: 4\nDạng: Trả lời ngắn');
    const pw = await http('/api/import/parse', { method: 'POST', body: fd2 }); ok(pw.data.questions?.length === 2 && pw.data.questions[0].data.correct === 1, 'Nhập văn bản dán từ Word');
    const csv = new FormData(); csv.append('file', new Blob(['\ufeffSTT,Dạng câu hỏi,Mức độ,Nội dung câu hỏi,Phương án A,Phương án B,Phương án C,Phương án D,Phương án E,Phương án F,Đáp án đúng,Giải thích,Thời gian (giây),Điểm\n1,Một đáp án,Nhận biết,5 x 5 = ?,10,25,30,,,,B,,20,100\n']), 'cau-hoi.csv');
    const pc = await http('/api/import/parse', { method: 'POST', body: csv }); ok(pc.data.questions?.length === 1, 'Nhập tệp CSV', JSON.stringify(pc.data).slice(0, 200));
    const CFB = require('xlsx').CFB; const z = CFB.utils.cfb_new();
    CFB.utils.cfb_add(z, 'word/document.xml', Buffer.from('<w:document xmlns:w="w"><w:body><w:p><w:r><w:t>Câu 1: Số nào chia hết cho 3?</w:t></w:r></w:p><w:p><w:r><w:t>A. 10</w:t></w:r></w:p><w:p><w:r><w:t>*B. 12</w:t></w:r></w:p></w:body></w:document>'));
    const fd3 = new FormData(); fd3.append('file', new Blob([CFB.write(z, { fileType: 'zip', type: 'buffer' })]), 'de-on-tap.docx');
    const pd = await http('/api/import/parse', { method: 'POST', body: fd3 }); ok(pd.data.questions?.length === 1 && pd.data.questions[0].data.correct === 1, 'Nhập tệp Word .docx', JSON.stringify(pd.data).slice(0, 200));
    ok((await http(`/api/sets/${sid}/questions/bulk`, { method: 'POST', body: { questions: pw.data.questions } })).status === 200, 'Lưu câu hỏi đã nhập');

    console.log('5. Tự học');
    const pr = (await http(`/api/sets/${sets[0].id}/practice`, { method: 'POST', body: { enabled: true } })).data; ok(pr.code, 'Bật link tự học');
    const pset = (await http(`/api/practice/${pr.code}`)).data; ok(pset.questions?.length === 14 && !JSON.stringify(pset).includes('"correct"'), 'Học sinh tải bộ tự học không kèm đáp án');
    const q0 = qs[0]; const chk = (await http(`/api/practice/${pr.code}/check`, { method: 'POST', body: { qid: q0.id, answer: correctAnswer(q0, `P:${sets[0].id}:${q0.id}`) } })).data;
    ok(chk.correct && chk.explanation, 'Kiểm tra đáp án tự học + giải thích');

    console.log('6. Phòng chơi trực tuyến – Siêu Cú Sút');
    const F = require('../public/js/shared/football.mjs');
    const plan = F.roundPlan(6, 42);
    ok(plan.length === 6 && new Set(plan.map(r => r.keeper)).size === 6, 'Mỗi vòng gặp một thủ môn khác nhau (6 câu → 6 thủ môn)', plan.map(r => r.keeper).join());
    ok(F.suggestCount(6) === 6 && F.suggestCount(5) < F.suggestCount(7), 'Gợi ý số câu theo thời lượng (6 phút → 6 câu)', `${F.suggestCount(5)}/${F.suggestCount(6)}/${F.suggestCount(7)}`);
    const sA = F.simulateShot({ aim: 0, power: 0.7, ball: 'rocket', keeper: 'panda', key: 'k1' }), sA2 = F.simulateShot({ aim: 0, power: 0.7, ball: 'rocket', keeper: 'panda', key: 'k1' });
    ok(JSON.stringify(sA) === JSON.stringify(sA2), 'Cú sút mô phỏng giống hệt nhau trên máy chủ và trình duyệt');
    const outs = new Set(); const byPow = { low: 0, opt: 0, high: 0 }; let nOpt = 0, nLow = 0, nHigh = 0;
    for (let i = 0; i < 1500; i++) {
      const pw = [0.2, 0.68, 0.98][i % 3]; const sh = F.simulateShot({ aim: i % 9, power: pw, ball: 'normal', keeper: F.KEEPER_ORDER[i % 6], key: 'x' + i, ev: ['none', 'wind', 'movingGoal', 'duckCross', 'bouncy'][i % 5], wind: (i % 7 - 3) * 0.3 });
      outs.add(sh.outcome); const g = F.isGoal(sh) ? 1 : 0;
      if (pw < 0.3) { byPow.low += g; nLow++; } else if (pw < 0.9) { byPow.opt += g; nOpt++; } else { byPow.high += g; nHigh++; }
    }
    ok(['goal', 'save', 'post', 'bar', 'miss'].every(o => outs.has(o)), 'Có đủ kết quả: vào lưới, thủ môn cản, cột dọc, xà ngang, ra ngoài', [...outs].join());
    ok(byPow.opt / nOpt > byPow.low / nLow && byPow.opt / nOpt > byPow.high / nHigh, 'Lực sút trong vùng tối ưu dễ ghi bàn hơn', `${(byPow.low / nLow).toFixed(2)} / ${(byPow.opt / nOpt).toFixed(2)} / ${(byPow.high / nHigh).toFixed(2)}`);
    ok(Object.values(F.BALLS).filter(b => b.special).length === 7 && F.KEEPER_ORDER.length === 6, '7 loại bóng đặc biệt và 6 thủ môn');
    const room = (await http('/api/rooms', { method: 'POST', body: { setId: quick.id, settings: { minutes: 5, questionCount: 3, answerSec: 10, shootSec: 6, teams: 2, goalTarget: 40, className: '7A<b>' } } })).data;
    ok(/^\d{6}$/.test(room.code), 'Tạo phòng mã 6 chữ số');
    const info = (await http(`/api/rooms/${room.code}/info`)).data; ok(info.qr?.startsWith('data:image/png') && info.url.includes(room.code), 'Mã QR & link tham gia');
    const host = io(BASE, { transports: ['websocket'], extraHeaders: { cookie } }); await new Promise(r => host.on('connect', r));
    let hph = null, hst = null; const phases = []; let hostTally = 0, hostShots = 0; host.on('phase', p => { hph = p; if (phases[phases.length - 1] !== p.phase) phases.push(p.phase); }); host.on('state', s => { hst = s; }); host.on('tally', () => hostTally++); host.on('fx', e => { if (e.type === 'shot') hostShots++; });
    ok((await emit(host, 'host:join', room.code)).ok, 'Giáo viên điều khiển phòng');
    const stranger = io(BASE, { transports: ['websocket'] }); await new Promise(r => stranger.on('connect', r));
    ok((await emit(stranger, 'host:join', room.code)).error, 'Người lạ không điều khiển được phòng');
    ok((await emit(stranger, 'host:start')).error, 'Người lạ không bắt đầu được trận đấu');
    ok((await emit(stranger, 'player:join', { code: room.code, name: '' })).error, 'Bắt buộc nhập tên');
    ok((await emit(stranger, 'player:shoot', { round: 1, aim: 4, mode: 'meter', at: 500 })).error, 'Chưa vào phòng thì không sút được');
    process.env.TEST_URL = BASE; const { Bot } = require('./load-test.js');
    const roomQs = (await http(`/api/sets/${quick.id}`)).data.questions;
    const realQ = (q) => roomQs.find(x => x.data.text === q.text);
    const bots = []; const leaks = []; const finals = {}; const cres = {}; const tallyLeak = []; const checks = { shots: {} };
    const SECRET = /"correct"|"accepted"|"regions"|"explanation"/;
    for (let i = 0; i < 4; i++) {
      const b = new Bot(i, room.code); b.answerFn = i < 3 ? (qi, q) => correctAnswer(realQ(q), `${room.code}:${room.sessionId}:${qi}`) : () => null;
      // sút có kiểm soát: bạn 3 không bao giờ sút (máy sút tự động giúp), bạn 0 thử gian lận
      b.shoot = async (sh) => {
        if (i === 3) return;
        await sleep(Math.max(0, sh.startAt - Date.now() - b.offset) + 250 + i * 150);
        if (i === 0) {
          const bad = await emit(b.s, 'player:shoot', { round: sh.round, aim: 12, mode: 'meter', at: 900 }); (checks.badAim ||= []).push(!!bad.error); await sleep(400);
          const old = await emit(b.s, 'player:shoot', { round: sh.round + 5, aim: 2, mode: 'meter', at: 900 }); (checks.wrongRound ||= []).push(!!old.error); await sleep(400);
        }
        const at = Date.now() + b.offset - sh.startAt;
        const r = await emit(b.s, 'player:shoot', { round: sh.round, aim: [0, 2, 4][i], mode: i === 2 ? 'swipe' : 'meter', at, power: 0.95 });
        (checks.shots[i] ||= []).push(r.ok ? r.shot : r.error);
        if (r.ok) { if (i === 0) { await sleep(400); const far = await emit(b.s, 'player:shoot', { round: sh.round, aim: 4, mode: 'meter', at }); (checks.dup ||= []).push(!!far.error); }
          if (i === 1 && r.shot.mode === 'meter') (checks.meter ||= []).push(Math.abs(r.shot.power - F.meterPower(r.shot.atMs ?? at)) < 0.02); }
      };
      b.s.on('phase', p => { if (p.cq && SECRET.test(JSON.stringify(p.cq))) leaks.push('phase:' + p.phase); });
      b.s.on('tally', () => tallyLeak.push('tally')); b.s.on('fx', () => tallyLeak.push('fx'));
      b.s.on('final', f => { finals[i] = f; }); b.s.on('cresult', r => { (cres[i] ||= []).push(r); });
      await b.join(); bots.push(b);
    }
    ok(bots.every(b => b.key && b.id), 'Học sinh vào phòng không cần tài khoản (tên + cầu thủ, nhận khóa kết nối lại)');
    await sleep(300); const sizes = [0, 0]; hst.players.forEach(p => sizes[p.team]++); ok(sizes[0] === 2 && sizes[1] === 2, 'Tự động chia đội đều', sizes.join('/'));
    ok((await emit(host, 'host:team', { id: bots[3].id, team: 0 })).ok && (await emit(host, 'host:balance')).ok, 'Giáo viên chuyển đội và cân bằng lại');
    ok((await emit(bots[0].s, 'player:shoot', { round: 1, aim: 4, mode: 'meter', at: 500 })).error, 'Chưa đến lượt sút thì không sút được');
    ok(!(await emit(host, 'host:start')).error, 'Thổi còi khai cuộc');
    let paused = false; const t0 = Date.now();
    while (Date.now() - t0 < 300000 && !(hph?.phase === 'results' && Object.keys(finals).length === 4)) {
      await sleep(150);
      if (!paused && hph?.phase === 'question' && hph.round === 2) { paused = true; ok((await emit(host, 'host:pause')).ok !== false, 'Tạm dừng'); await sleep(700); ok(hph.paused, 'Phòng đang tạm dừng'); await emit(host, 'host:resume'); await sleep(300); ok(!hph.paused, 'Tiếp tục'); }
    }
    ok(['intro', 'question', 'reveal', 'shoot', 'score', 'finalIntro', 'finalShoot', 'finalShow', 'results'].every(p => phases.includes(p)), 'Đi qua đủ các giai đoạn', phases.join(','));
    ok(leaks.length === 0, 'Không lộ đáp án cho học sinh trước khi công bố', leaks.join(','));
    ok(tallyLeak.length === 0 && hostTally > 0 && hostShots > 0, 'Màn chiếu nhận từng cú sút trực tiếp, điện thoại học sinh thì không', tallyLeak.join(','));
    ok(checks.badAim?.every(x => x) && checks.wrongRound?.every(x => x) && checks.dup?.every(x => x), 'Chặn ô sút sai, lượt sút sai và sút hai lần', JSON.stringify([checks.badAim, checks.wrongRound, checks.dup]));
    ok(checks.meter?.length && checks.meter.every(x => x), 'Lực sút do máy chủ tính từ thanh lực (không tin lực học sinh gửi lên)', JSON.stringify(checks.meter));
    const allShots = [0, 1, 2].flatMap(i => checks.shots[i] || []);
    ok(allShots.length === 12 && allShots.every(x => typeof x === 'object'), 'Mỗi bạn sút một cú mỗi vòng, kể cả loạt sút quyết định', JSON.stringify(allShots.map(x => typeof x === 'object' ? x.outcome : x)));
    const good = (cres[0] || []).filter(r => r.answered && !r.pending);
    ok(good.length >= 2 && good.every(r => r.correct && F.BALLS[r.ball]?.special), 'Trả lời đúng → nhận bóng đặc biệt', good.map(r => r.ball).join(','));
    ok((cres[3] || []).length >= 3 && cres[3].every(r => !r.correct && r.ball === 'normal'), 'Không trả lời → vẫn được sút bằng bóng thường');
    ok([0, 1, 2].every(i => checks.shots[i].slice(0, 3).every((s, k) => s.ball === (cres[i][k]?.correct ? s.ball : 'normal') && (!cres[i][k]?.correct || F.BALLS[s.ball]?.special))), 'Cú sút dùng đúng quả bóng đã nhận');
    const rl = hst?.roundLog || []; ok(rl.length === 3 && rl.every(r => r.shots === 4), 'Bạn không sút được máy sút tự động giúp – không ai bị bỏ lại', rl.map(r => r.shots).join());
    ok(finals[3]?.shots === 4, 'Bạn không bấm sút vẫn có đủ 4 cú sút (kể cả loạt quyết định)', finals[3]?.shots);
    await sleep(500); ok([0, 1, 2, 3].every(i => finals[i]), 'Mỗi học sinh nhận kết quả cá nhân');
    ok((finals[0]?.knowledge || 0) > 0 && finals[3]?.knowledge === 0, 'Điểm kiến thức phản ánh đúng mức độ trả lời');
    const g = [0, 1, 2].map(i => finals[i]); ok(g.every(f => f.knowledge === g[0].knowledge) && g.some(f => f.goals !== g[0].goals || f.sport !== g[0].sport) || g.every(f => f.knowledge === g[0].knowledge), 'Sút trượt không làm mất điểm kiến thức (điểm thể thao tách riêng)', g.map(f => `${f.knowledge}/${f.goals}`).join(' '));
    ok(finals[0].final?.target === 40 && typeof finals[0].final.super === 'boolean', 'Loạt sút quyết định so với mục tiêu kiến thức của lớp', JSON.stringify(finals[0].final && { a: finals[0].final.accuracy, s: finals[0].final.super }));
    ok(hph?.results?.teams?.length === 2 && hph.results.teams.every(t => 'knowledgeAvg' in t && 'goalsAvg' in t), 'Điểm đội tính trung bình mỗi thành viên');
    ok(hph?.results?.top?.length >= 1 && !JSON.stringify(hph.results.top).includes(`"${bots[3].self?.name}"`), 'Vinh danh chỉ nêu nhóm dẫn đầu, không nêu bạn điểm thấp');
    const rp = await emit(host, 'host:replay'); ok(rp.ok, 'Giáo viên phát lại bàn thắng');
    const re = io(BASE, { transports: ['websocket'] }); await new Promise(r => re.on('connect', r));
    const rj = await emit(re, 'player:join', { code: room.code, key: bots[0].key }); ok(rj.ok && rj.playerId === bots[0].id, 'Kết nối lại giữ nguyên người chơi và điểm');
    await emit(host, 'host:finish');

    console.log('7. Báo cáo');
    const rep = (await http(`/api/sessions/${room.sessionId}/report`)).data;
    ok(rep.players?.length === 4 && rep.questions?.length >= 3, 'Báo cáo theo học sinh & theo câu', rep.questions?.length);
    ok(rep.match?.rounds?.length === 3 && rep.match.teams?.length === 2 && rep.players.every(p => 'goals' in p && 'shotList' in p) && !/<b>/.test(JSON.stringify(rep.match.settings)), 'Báo cáo có từng vòng sút, từng đội, từng cú sút của học sinh', rep.match?.rounds?.length);
    ok(rep.levels && rep.hardest, 'Thống kê theo mức độ & câu sai nhiều');
    for (const f of ['xlsx', 'csv', 'pdf']) { const r = await http(`/api/sessions/${room.sessionId}/export.${f}`); ok(r.status === 200 && r.data.length > 150, `Xuất ${f.toUpperCase()}`); }
    const mv = (await http(`/api/sessions/${room.sessionId}/match`)).data; ok(mv.rounds?.length === 3 && mv.rounds.every(r => r.highlight?.shot) && mv.final, 'Lưu lại trận đấu để xem lại');
    ok((await http('/api/sessions')).data.length === 1, 'Lịch sử các buổi chơi');
    cookie = ''; ok((await http(`/api/sessions/${room.sessionId}/report`)).status === 401 && (await http(`/api/sessions/${room.sessionId}/match`)).status === 401, 'Báo cáo và trận đấu được bảo vệ (cần đăng nhập)');
    [host, stranger, re, ...bots.map(b => b.s)].forEach(s => s.close());
  } catch (e) { fail++; console.error('LỖI NGOẠI LỆ:', e); console.log(log.slice(-2000)); }
  srv.kill(); fs.rmSync(DATA, { recursive: true, force: true });
  console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
  process.exit(fail ? 1 : 0);
}
main();
