// Thiết bị học sinh – Siêu Cú Sút: vào phòng không cần tài khoản, chọn cầu thủ, trả lời câu hỏi,
// rồi tự tay sút penalty: chọn góc (9 ô hoặc chạm thẳng vào khung thành), canh thanh lực và bấm SÚT – hoặc vuốt.
// Điểm kiến thức, loại bóng, thời điểm và kết quả cú sút đều do máy chủ xác nhận; máy này chỉ diễn lại kết quả.
import { io } from '/socket.io/socket.io.esm.min.js';
import * as F from './shared/football.mjs';
import { $, $$, esc, api, toast, renderMath, icon, rich } from './common.js';
import { sfx, playMusic, ensureAudio, audioSettings, setMuted, setVolume, setCalm, setDuck } from './audio.js';
import { renderAnswerUI, questionHeader } from './qrender.js';
import { avatarSvg, makeCanvas, COLORS } from './art.js';
import { PitchView, kickerInfo, keeperThumb, ballThumb, drawTrophy } from './pitch.js';

const qs = new URLSearchParams(location.search);
let code = qs.get('code') || ''; const practice = qs.get('tuhoc') || qs.get('practice') || '';
let sock = null, myKey = null, me = null, ph = null, offset = 0, finalData = null;
let qUI = null, qCur = null, submitted = false, timerInt = null, lastResult = null;
const keyFor = (c) => `sc_key_${c}`;
const ENCOURAGE = ['Không sao cả! Em vẫn được sút bằng bóng thường.', 'Cố lên! Đọc lời giải rồi câu sau sẽ đúng.', 'Cầu thủ giỏi nào cũng từng sút trượt!', 'Mỗi lần sai là một lần học thêm điều mới.'];
const OUT_TXT = { goal: 'VÀOOOO!', save: 'Thủ môn cản phá!', post: 'Trúng cột dọc!', bar: 'Trúng xà ngang!', miss: 'Bóng ra ngoài!', duck: 'Đập trúng chú vịt!' };
const serverNow = () => Date.now() + offset;
const keeperName = (k) => k === 'giant' ? F.GIANT.name : F.KEEPERS[k]?.name || '';

const soundIcon = () => { $('#btnSound').innerHTML = icon(audioSettings.muted ? 'mute' : 'sound'); }; soundIcon();
$('#btnSettings').innerHTML = icon('settings');
$('#btnSound').onclick = () => { ensureAudio(); setMuted(!audioSettings.muted); soundIcon(); };
$('#btnSettings').onclick = openSettings;
$('#sheetX').onclick = () => $('#sheet').classList.add('hidden');

// ================= Nền sân cỏ (vẽ tĩnh, nhẹ cho điện thoại) =================
{
  const c = makeCanvas($('#bgPitch'));
  const paint = () => {
    const { ctx, st } = c; const w = st.w, h = st.h;
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#16205e'); g.addColorStop(0.35, '#2a3a96'); g.addColorStop(0.36, '#3c9a3a'); g.addColorStop(1, '#2d7d2c'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) { ctx.fillStyle = i % 2 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.05)'; const y0 = h * 0.36 + (h * 0.64) * (i / 8) ** 1.4, y1 = h * 0.36 + (h * 0.64) * ((i + 1) / 8) ** 1.4; ctx.fillRect(0, y0, w, y1 - y0); }
    for (let i = 0; i < 160; i++) { ctx.fillStyle = ['#ef3b3b', '#2f7cf6', '#ffc21a', '#fff', '#7ee06a'][i % 5]; ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.arc((i * 97.3) % w, h * 0.04 + ((i * 53.1) % (h * 0.28)), 3, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1; ctx.fillStyle = 'rgba(10,14,50,.45)'; ctx.fillRect(0, 0, w, h);
  };
  c.st.onResize = paint; paint();
}

// ================= Tham gia =================
$('#inCode').value = code;
$('#btnCode').onclick = checkCode;
$('#inCode').addEventListener('keydown', e => { if (e.key === 'Enter') checkCode(); });
let roomInfo = null; let look = JSON.parse(localStorage.getItem('sc_look') || 'null') || { avatar: F.AVATAR_KEYS[Math.floor(Math.random() * F.AVATAR_KEYS.length)], color: Math.floor(Math.random() * COLORS.length) };
if (!F.AVATARS[look.avatar]) look.avatar = F.AVATAR_KEYS[0];
async function checkCode() {
  ensureAudio();
  code = $('#inCode').value.replace(/\D/g, '');
  if (code.length !== 6) return toast('Mã phòng gồm 6 chữ số', 'err');
  const r = await api(`/api/public/room/${code}`).catch(() => ({}));
  if (!r.exists) return toast('Không tìm thấy phòng. Kiểm tra lại mã nhé.', 'err');
  history.replaceState(null, '', `/play?code=${code}`);
  if (localStorage.getItem(keyFor(code))) return connect({ key: localStorage.getItem(keyFor(code)) });
  if (r.locked) return toast('Phòng đã khóa. Nhờ thầy cô mở khóa nhé.', 'err');
  roomInfo = r; showProfile();
}
function showProfile() {
  $('#stepCode').classList.add('hidden'); $('#stepHero').classList.remove('hidden');
  $('#roomTitle').textContent = roomInfo?.title || '';
  if (roomInfo?.requireStudentCode) { $('#codeLbl').textContent = 'Mã học sinh (bắt buộc)'; $('#inSid').placeholder = 'Nhập mã học sinh'; }
  $('#inName').value = $('#inName').value || localStorage.getItem('sc_name') || '';
  renderLook();
}
function renderLook() {
  $('#avGrid').innerHTML = F.AVATAR_KEYS.map(k => `<button type="button" class="av ${look.avatar === k ? 'on' : ''}" data-a="${k}">${avatarSvg(k, 58, COLORS[look.color])}<span>${esc(F.AVATARS[k].name)}</span></button>`).join('');
  $('#colGrid').innerHTML = COLORS.map((c, i) => `<button type="button" class="${look.color === i ? 'on' : ''}" data-c="${i}" style="background:${c}" aria-label="Màu áo ${i + 1}"></button>`).join('');
  $$('#avGrid .av').forEach(b => b.onclick = () => { look.avatar = b.dataset.a; sfx.select(); renderLook(); });
  $$('#colGrid button').forEach(b => b.onclick = () => { look.color = +b.dataset.c; sfx.select(); renderLook(); });
}
if (practice) api(`/api/practice/${encodeURIComponent(practice)}`).then(p => { roomInfo = { title: `Tự luyện: ${p.title}` }; showProfile(); }).catch(e => toast(e.message, 'err'));
else if (code.length === 6) checkCode();
$('#btnJoin').onclick = () => {
  ensureAudio();
  const name = $('#inName').value.trim(); if (!name) return toast('Em hãy nhập họ tên nhé', 'err');
  if (roomInfo?.requireStudentCode && !$('#inSid').value.trim()) return toast('Em hãy nhập mã học sinh', 'err');
  localStorage.setItem('sc_name', name); localStorage.setItem('sc_look', JSON.stringify(look));
  if (practice) return connect({ solo: true, name, look, studentCode: $('#inSid').value.trim() });
  connect({ name, studentCode: $('#inSid').value.trim(), look });
};

function connect(data) {
  if (sock) sock.disconnect();
  sock = io({ transports: ['websocket', 'polling'], reconnectionDelay: 500, reconnectionDelayMax: 3000 });
  let first = true;
  sock.on('connect', () => {
    if (data.solo) {
      if (!first) { showOverlay(`<div class="panel fancy center"><h2>Mất kết nối</h2><p>Buổi tự luyện đã dừng. Em hãy bắt đầu lại nhé.</p><button class="btn gold" onclick="location.reload()">Chơi lại</button></div>`); return; }
      sock.emit('solo:join', { practiceCode: practice, name: data.name, look: data.look, studentCode: data.studentCode }, (r) => { if (r.error) { toast(r.error, 'err'); return; } myKey = r.key; enterGame(); setTimeout(() => sock.emit('solo:start', null, () => {}), 400); });
      first = false; return;
    }
    const payload = first ? { code, ...data } : { code, key: myKey };
    sock.emit('player:join', payload, (r) => {
      if (r.error) { if (data.key && first) { localStorage.removeItem(keyFor(code)); location.reload(); return; } toast(r.error, 'err'); return; }
      myKey = r.key; localStorage.setItem(keyFor(code), r.key); if (first) enterGame(); else toast('Đã kết nối lại – điểm và bàn thắng của em vẫn còn nguyên', 'ok');
      first = false;
    });
  });
  sock.on('disconnect', () => { if (ph?.phase !== 'ended') toast('Mất kết nối… đang thử kết nối lại', 'err'); });
  sock.on('kicked', (d) => { localStorage.removeItem(keyFor(code)); showOverlay(`<div class="panel fancy center"><h2>Đã rời phòng</h2><p>${esc(d.reason)}</p><button class="btn gold" onclick="location.href='/play'">Tham gia lại</button></div>`); sock.disconnect(); });
  sock.on('phase', onPhase);
  sock.on('self', onSelf);
  sock.on('cresult', onResult);
  sock.on('roundResult', onRoundResult);
  sock.on('final', (d) => { finalData = d; if (ph && ['results', 'ended'].includes(ph.phase)) showFinal(); });
}

function enterGame() {
  $('#joinView').classList.add('hidden'); $('#gameView').classList.remove('hidden');
  playMusic('lobby');
}
function onSelf(s) {
  if (s.serverNow) offset = s.serverNow - Date.now();
  const first = !me; me = s; renderStats();
  if (first && ph?.phase === 'lobby') showOverlay(lobbyHtml(), 'lobby');
  if (['shoot', 'finalShoot'].includes(ph?.phase)) syncShoot();
}
function renderStats() {
  if (!me) return;
  const team = ph?.teamsOn && me.team >= 0 ? F.TEAMS[me.team] : null;
  $('#hStats').innerHTML = `<span class="chip-s" title="Điểm kiến thức">${icon('star')}<b>${me.knowledge}</b></span><span class="chip-s gold" title="Số bàn thắng"><img class="ball-ico" alt="" src="${ballThumb('normal', 40)}"><b>${me.goals}</b></span>${team ? `<span class="team-dot" style="background:${team.color}" title="${esc(team.name)}"></span>` : ''}<span class="me-mini">${avatarSvg(me.look.avatar, 34, COLORS[me.look.color], me.items)}</span>`;
}

// ================= Giai đoạn =================
let timerTick = null;
function onPhase(p) {
  if (p.serverNow) offset = p.serverNow - Date.now();
  const prev = ph; ph = p; const changed = !prev || prev.phase !== p.phase || prev.round !== p.round;
  const plan = p.plan?.[(p.round || 1) - 1];
  $('#hRound').textContent = p.total && p.round && ['question', 'reveal', 'shoot', 'score'].includes(p.phase) ? `Vòng ${Math.min(p.round, p.total)}/${p.total}${plan ? ' · ' + F.KEEPERS[plan.keeper].short : ''}` : (p.title || '');
  $('#hPhase').textContent = p.paused ? 'Tạm dừng' : (F.PHASES[p.phase] || p.name || '');
  clearInterval(timerTick); const tt = () => { const l = p.until && !p.paused ? Math.max(0, Math.ceil((p.until - serverNow()) / 1000)) : null; $('#hTimer').textContent = l != null && !['finalShow'].includes(p.phase) ? `${l}s` : ''; $('#hTimer').classList.toggle('low', l != null && l <= 3); }; tt(); timerTick = setInterval(tt, 250);
  renderStats();
  if (p.paused) { showOverlay(`<div class="panel fancy center"><h2>${icon('pause')} Tạm dừng</h2><p>Trọng tài (thầy cô) đang tạm dừng trận đấu. Em chờ một chút nhé.</p></div>`); return; }
  if (!['shoot', 'finalShoot'].includes(p.phase)) hideShoot();
  if (!['finalShow'].includes(p.phase)) hideMovie();
  switch (p.phase) {
    case 'lobby': hideQuestion(); showOverlay(lobbyHtml(), 'lobby'); playMusic('lobby'); break;
    case 'intro': hideQuestion(); if (changed) { sfx.whistle(true); setTimeout(() => sfx.cheer(1.6), 500); playMusic('stadium'); } showOverlay(introHtml(), 'round'); break;
    case 'question': hideOverlay(); if (p.cq && (!qCur || qCur.qIndex !== p.cq.qIndex)) showQuestion(p.cq); playMusic('quiz'); break;
    case 'reveal': hideOverlay(); break;
    case 'shoot': case 'finalShoot': hideQuestion(); hideOverlay(); showShoot(p.shoot, changed); playMusic('stadium'); break;
    case 'score': hideQuestion(); if (changed || !$('#ov').classList.contains('score-ov')) showScore(); playMusic('stadium'); break;
    case 'finalIntro': hideQuestion(); if (changed) { sfx.drumroll(3); playMusic('suspense'); } showOverlay(finalIntroHtml(p.final), 'round final-intro'); break;
    case 'finalShow': hideQuestion(); hideOverlay(); showFinale(p.final, changed); if (!p.solo) playMusic(null); break;
    case 'results': case 'ended':
      hideQuestion();
      if (changed && p.phase === 'results') { sfx.whistleEnd(); setTimeout(() => sfx.victory(), 900); playMusic('results'); }
      if (finalData) showFinal(); else showOverlay(`<div class="panel fancy center"><h2>Đang tổng kết…</h2></div>`);
      break;
  }
}
function lobbyHtml() {
  const team = ph?.teamsOn && me?.team >= 0 ? F.TEAMS[me.team] : null;
  return `<div class="panel fancy center lobby-card"><div class="me-av">${avatarSvg(me?.look?.avatar || look.avatar, 96, COLORS[me?.look?.color ?? look.color], me?.items || [])}</div><h2>Chào cầu thủ ${esc(me?.name || '')}!</h2>
    ${team ? `<p class="team-line" style="--tc:${team.color}">Em thuộc đội <b>${esc(team.name)}</b></p>` : ''}<p>Em đã vào sân. Chờ trọng tài thổi còi khai cuộc nhé.</p>
    <div class="how-grid"><div>${icon('check')}<b>Trả lời câu hỏi</b><span>đúng được điểm kiến thức và một quả bóng đặc biệt</span></div><div><img alt="" src="${ballThumb('rocket', 48)}"><b>Sút penalty</b><span>chọn góc, canh lực, bấm SÚT hoặc vuốt</span></div><div>${icon('trophy')}<b>Cú sút tri thức</b><span>cả lớp đạt mục tiêu – bóng vàng khổng lồ!</span></div></div>
    <p class="muted small">Trả lời sai vẫn được sút bằng bóng thường. Bàn thắng không bao giờ làm thay đổi điểm kiến thức.</p></div>`;
}
function introHtml() {
  const plan = ph?.plan || [];
  return `<div class="panel fancy center round-card"><div class="rn">${icon('flag')} Khai cuộc!</div><h2>${esc(ph?.className ? `Đội tuyển lớp ${ph.className}` : 'Đại chiến sân cỏ tri thức')}</h2><p>${ph?.total || 6} vòng · mỗi vòng: trả lời câu hỏi → xem đáp án → sút penalty</p>
    <div class="keeper-list">${plan.map((r, i) => `<div><img alt="" src="${keeperThumb(r.keeper, 96, 96)}"><b>Vòng ${i + 1}</b><span>${esc(F.KEEPERS[r.keeper].name)}</span>${r.event !== 'none' ? `<em>${esc(F.EVENTS[r.event].name)}</em>` : ''}</div>`).join('')}</div></div>`;
}
function finalIntroHtml(f) {
  return `<div class="panel fancy center round-card final-card-in"><div class="rn">${icon('trophy')} LOẠT SÚT QUYẾT ĐỊNH</div><img class="giant-img" alt="" src="${keeperThumb('giant', 220, 200)}"><h2>${esc(F.GIANT.name)} trấn giữ khung thành!</h2>
    <p>Mỗi bạn có <b>một cú sút cuối</b>. Mục tiêu của lớp: trả lời đúng <b>${f?.target ?? 60}%</b> để mở khóa <b class="gold-t">CÚ SÚT TRI THỨC</b>.</p>
    <div class="acc-bar"><i style="width:${Math.min(100, f?.accuracy || 0)}%"></i><em style="left:${f?.target ?? 60}%"></em><b>Cả lớp: ${f?.accuracy ?? 0}%</b></div></div>`;
}

// ================= Câu hỏi =================
function showQuestion(p) {
  const q = p.question; if (!q) return;
  qCur = { qIndex: p.qIndex, deadline: p.deadline, startsAt: p.startsAt }; lastResult = null;
  submitted = !!me?.answered_now;
  setDuck(true);
  const box = $('#qcard'); const lv = { 1: 'Nhận biết', 2: 'Thông hiểu', 3: 'Vận dụng' }[q.level] || '';
  const plan = ph?.plan?.[(ph?.round || 1) - 1];
  const head = `<div class="q-mission">${plan ? `<img alt="" src="${keeperThumb(plan.keeper, 64, 64)}">` : ''}<span>${plan ? `Thủ môn sắp gặp: <b>${esc(F.KEEPERS[plan.keeper].name)}</b>. Trả lời đúng để nhận <b>bóng đặc biệt</b>!` : 'Trả lời đúng để nhận bóng đặc biệt'}</span></div>`;
  box.innerHTML = `${head}<div class="q-top"><span class="badge">Câu ${Math.min(ph?.round || 1, ph?.total || 1)}/${ph?.total || 1}</span>${lv ? `<span class="badge l${q.level}">${lv}</span>` : ''}<span class="grow"></span><div class="q-timer"><i id="qBar"></i><b id="qSec"></b></div></div>
    <div class="q-body">${q.type === 'hotspot' ? `<div class="q-text rich">${rich(q.text || '')}</div>` : questionHeader(q)}<div id="qAns"></div></div>
    <div class="q-foot"><button class="btn gold lg" id="qSubmit" disabled>Gửi đáp án</button></div>`;
  renderMath(box);
  qUI = renderAnswerUI($('#qAns'), q, { onChange: (ok) => { $('#qSubmit').disabled = !ok || submitted; sfx.select(); } });
  $('#qSubmit').onclick = submit;
  if (submitted) waitingState();
  $('#qwrap').classList.remove('hidden'); $('#qwrap').scrollTop = 0;
  clearInterval(timerInt);
  const tick = () => {
    const total = qCur.deadline - qCur.startsAt; const left = Math.max(0, qCur.deadline - serverNow());
    const b = $('#qBar'); if (!b) return clearInterval(timerInt);
    b.style.width = (left / total * 100) + '%'; $('#qSec').textContent = Math.ceil(left / 1000); b.classList.toggle('low', left < 5000);
    if (left < 5000 && left > 0 && Math.ceil(left / 1000) !== tick.last) { tick.last = Math.ceil(left / 1000); sfx.tick(); }
    if (left <= 0) { clearInterval(timerInt); if (!submitted) { qUI.lock(); $('#qSubmit').disabled = true; $('#qSubmit').textContent = 'Hết giờ'; } }
  };
  tick(); timerInt = setInterval(tick, 200);
}
function submit() {
  if (submitted || !qUI) return;
  submitted = true; $('#qSubmit').disabled = true; sfx.submit();
  sock.emit('player:answer', { qIndex: qCur.qIndex, answer: qUI.getAnswer() }, (r) => {
    if (r.error) { toast(r.error, 'err'); if (!/đã gửi/.test(r.error) && !/hết thời gian|thay đổi|chưa nhận/i.test(r.error)) { submitted = false; $('#qSubmit').disabled = false; } return; }
    waitingState();
  });
}
function waitingState() { qUI?.lock(); const f = $('#qSubmit'); if (f) { f.disabled = true; f.textContent = 'Đã gửi – chờ các bạn…'; } }
function onResult(r) {
  lastResult = r; clearInterval(timerInt); setDuck(false);
  const ok = r.correct, part = !ok && r.ratio > 0;
  if (!r.restored) { if (ok || r.pending) sfx.correct(); else sfx.encourage(); }
  const head = !r.answered ? `<h3 class="res-h">Em chưa trả lời câu này</h3>` : r.pending ? `<h3 class="res-h ok">Đã ghi nhận bài làm – thầy cô sẽ chấm sau</h3>`
    : ok ? `<h3 class="res-h ok">Chính xác!${r.knowledge ? ` +${r.knowledge} điểm kiến thức` : ''}</h3>` : part ? `<h3 class="res-h part">Đúng một phần (${Math.round(r.ratio * 100)}%)${r.knowledge ? ` +${r.knowledge} điểm` : ''}</h3>` : `<h3 class="res-h bad">Chưa đúng rồi</h3><p class="muted">${esc(ENCOURAGE[Math.floor(Math.random() * ENCOURAGE.length)])}</p>`;
  const item = r.item ? `<div class="item-won">${avatarSvg(me?.look?.avatar || 'bunny', 70, COLORS[me?.look?.color ?? 0], [...(me?.items || []).filter(x => x !== r.item), r.item])}<div><small>Trang bị mới</small><b>${esc(F.ITEMS[r.item].name)}</b></div></div>` : '';
  if (r.item && !r.restored) setTimeout(() => sfx.item(), 500);
  const B = F.BALLS[r.ball || 'normal'];
  const ball = `<div class="ball-won ${B.special ? 'sp' : ''}"><img alt="" src="${ballThumb(r.ball || 'normal', 96)}"><div><small>${B.special ? 'Em nhận được' : 'Lượt sút của em'}</small><b>${esc(B.name)}</b><span>${esc(B.desc)}</span></div></div>`;
  if (B.special && !r.restored) setTimeout(() => sfx.unlock(), 700);
  const keeper = r.keeper ? `<p class="next-k">${icon('flag')} Chuẩn bị sút vào lưới <b>${esc(F.KEEPERS[r.keeper].name)}</b>${r.event && r.event !== 'none' ? ` · ${esc(F.EVENTS[r.event].name)}` : ''}</p>` : '';
  const ans = `<div class="ans-line"><b>Đáp án đúng:</b> <span class="rich">${rich(r.answerText || '', { inline: true })}</span></div>${r.explanation ? `<div class="explain-box"><b>Giải thích:</b> <span class="rich">${rich(r.explanation, { inline: true })}</span></div>` : ''}`;
  $('#qcard').innerHTML = `<div class="result-card ${ok ? 'ok' : part ? 'part' : 'bad'}">${head}${ball}${item}${ans}${keeper}</div>`;
  renderMath($('#qcard'));
  $('#qwrap').classList.remove('hidden');
}
function hideQuestion() { $('#qwrap').classList.add('hidden'); clearInterval(timerInt); setDuck(false); qCur = null; qUI = null; }

// ================= Sút penalty =================
let pv = null, sh = null, aim = null, myShot = null, sending = false, meterRaf = 0, autoTimer = null, shotPlayed = null;
function ensurePitch() {
  if (pv && pv.cv === $('#svCanvas')) return pv;
  pv = new PitchView($('#svCanvas'), { mode: 'phone', sound: true, calm: audioSettings.calm });
  pv.serverNow = serverNow; bindCanvas();
  return pv;
}
function showShoot(s, changed) {
  if (!s) return;
  const el = $('#shootView'); el.classList.remove('hidden');
  const v = ensurePitch();
  const fresh = !sh || sh.round !== s.round;
  sh = s;
  v.setRound({ keeper: s.keeper, event: s.event, wind: s.wind, startAt: s.startAt });
  if (fresh) {
    aim = null; myShot = me?.shot_now || null; shotPlayed = null; sending = false; v.clearShot(); $('#svResult').classList.add('hidden');
    v.scoreText = s.final ? 'CÚ SÚT CUỐI' : `VÒNG ${s.round}/${ph?.total || ''}`;
    if (changed && !myShot) { const wait = Math.max(0, s.startAt - serverNow()); setTimeout(() => { if (sh === s && !myShot) sfx.whistle(false); }, wait); }
  }
  v.kicker = me ? kickerInfo({ ...me, avatar: me.look.avatar, color: me.look.color }, ph?.teamsOn) : null;
  const K = s.keeper === 'giant' ? F.GIANT : F.KEEPERS[s.keeper]; const E = F.EVENTS[s.event];
  $('#svInfo').innerHTML = `<b>${esc(K.name)}</b><span>${esc(K.desc)}</span>${s.event !== 'none' ? `<em>${esc(E.name)}: ${esc(E.desc)}</em>` : ''}`;
  const ball = me?.ball || 'normal'; const B = F.BALLS[ball];
  $('#svBall').innerHTML = `<img alt="" src="${ballThumb(ball, 64)}"><div><b>${esc(B.name)}</b>${B.special ? `<small>${esc(B.desc)}</small>` : ''}</div>`;
  $('#svBall').classList.toggle('sp', !!B.special);
  $('#aimGrid').innerHTML = F.CELL_NAMES.map((n, i) => `<button type="button" data-i="${i}" aria-label="${esc(n)}" class="${aim === i ? 'on' : ''}"></button>`).join('');
  $$('#aimGrid button').forEach(b => b.onclick = () => pickAim(+b.dataset.i));
  $('#kickBtn').onclick = () => kick('meter');
  $('#btnAuto').onclick = () => kick('auto');
  clearTimeout(autoTimer);
  if (!myShot) { const ms = s.until - serverNow() - 1300; autoTimer = setTimeout(() => { if (sh === s && !myShot && !sending) { toast('Hết giờ – máy sút tự động giúp em', ''); kick('auto'); } }, Math.max(500, ms)); }
  syncShoot(); cancelAnimationFrame(meterRaf); meterLoop();
  if (myShot && shotPlayed !== myShot) { shotPlayed = myShot; v.play(myShot, { silent: true, fast: true, kicker: v.kicker }); showShotResult(myShot, true); }
}
function syncShoot() {
  if (!sh) return;
  const done = !!myShot || sending;
  $('#svControls').classList.toggle('done', done);
  $$('#aimGrid button').forEach(b => b.classList.toggle('on', +b.dataset.i === aim));
  const ready = serverNow() >= sh.startAt - 300;
  $('#kickBtn').disabled = done || aim == null || !ready;
  $('#kickHint').textContent = done ? 'đã sút' : aim == null ? 'chọn góc sút trước' : !ready ? 'chờ tiếng còi…' : 'canh vạch vàng rồi bấm!';
  $('#aimTip').textContent = aim == null ? 'Chọn góc sút: chạm vào khung thành hoặc một ô' : `Góc sút: ${F.CELL_NAMES[aim]}`;
  if (pv) pv.setAim(!done, aim);
  $('#svSwipe').classList.toggle('hidden', done);
}
function pickAim(i) { if (myShot || sending) return; aim = i; sfx.select(); vibrate(8); syncShoot(); }
function meterLoop() {
  if (!sh) return;
  const t = serverNow() - sh.startAt; const n = $('#mNeedle');
  if (n) {
    const frozen = myShot ? myShot.power : t < 0 ? 0 : F.meterPower(t);
    n.style.left = (frozen * 100) + '%';
    $('#meter').classList.toggle('hot', !myShot && t >= 0 && frozen >= F.OPT[0] && frozen <= F.OPT[1]);
    const left = Math.max(0, Math.ceil((sh.until - serverNow()) / 1000)); $('#svTimer').textContent = t < 0 ? 'Chờ còi' : myShot ? '' : `${left}s`;
    $('#svTimer').classList.toggle('low', left <= 3);
    if (t >= -300 && $('#kickBtn').disabled && !myShot && !sending && aim != null) syncShoot();
  }
  meterRaf = requestAnimationFrame(meterLoop);
}
// gửi cú sút: máy chủ tự tính lực theo thời điểm bấm
function kick(mode, extra = {}) {
  if (!sh || myShot || sending) return;
  if (mode !== 'auto' && aim == null) { toast('Em hãy chọn góc sút trước nhé', 'err'); return; }
  const at = serverNow() - sh.startAt;
  if (at < -300) { toast('Chờ tiếng còi đã nào!', 'err'); return; }
  sending = true; syncShoot(); ensureAudio(); vibrate(30);
  const s = sh;
  sock.emit('player:shoot', { round: s.round, aim: aim ?? 4, at, mode, ...extra }, (r) => {
    sending = false;
    if (r?.error) { toast(r.error, 'err'); syncShoot(); return; }
    if (sh !== s) return;
    myShot = r.shot; clearTimeout(autoTimer);
    if (me) { me.goals = r.goals; me.sport = r.sport; }
    aim = r.shot.aim; syncShoot();
    shotPlayed = myShot;
    pv.play(myShot, { slow: myShot.outcome === 'goal', kicker: pv.kicker, onEnd: () => showShotResult(myShot) });
  });
}
function showShotResult(s, restored) {
  const g = F.isGoal(s); const z = F.powerZone(s.power);
  const box = $('#svResult'); box.className = 'sv-result ' + (g ? 'goal' : 'miss');
  box.innerHTML = `<b>${esc(OUT_TXT[s.outcome] || '')}</b><span>${g ? `+${s.points} điểm thể thao` : 'Không sao – điểm kiến thức của em vẫn giữ nguyên!'}</span><small>Lực ${Math.round(s.power * 100)}% (${esc(z)}) · ${esc(F.CELL_NAMES[s.aim])}${s.auto ? ' · sút tự động' : ''}</small>`;
  box.classList.remove('hidden'); renderStats();
  if (!restored && g) vibrate([40, 60, 40]);
}
// chạm vào khung thành để chọn góc; vuốt từ quả bóng lên để sút
function bindCanvas() {
  const cv = $('#svCanvas'); let st = null;
  cv.onpointerdown = (e) => { if (!sh || myShot || sending) return; const r = cv.getBoundingClientRect(); st = { x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() }; cv.setPointerCapture(e.pointerId); };
  cv.onpointermove = (e) => { if (!st) return; const r = cv.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top; if (st.y - y > 30) { const c = swipeCell(st, { x, y }); if (c >= 0 && c !== aim) { aim = c; syncShoot(); } } };
  cv.onpointerup = (e) => {
    if (!st) return; const r = cv.getBoundingClientRect(); const end = { x: e.clientX - r.left, y: e.clientY - r.top }; const s0 = st; st = null;
    const dx = end.x - s0.x, dy = end.y - s0.y, len = Math.hypot(dx, dy), dt = Math.max(60, performance.now() - s0.t);
    if (len < 14) { const c = pv.cellAt(end.x, end.y); if (c >= 0) pickAim(c); return; }
    if (dy < -50) { // vuốt lên = sút
      const c = swipeCell(s0, end); if (c < 0) return; aim = c;
      const speed = len / dt * (700 / Math.max(400, r.height)); const power = Math.max(0.12, Math.min(1, speed / 2.1));
      kick('swipe', { power: Math.round(power * 100) / 100 });
    }
  };
  cv.onpointercancel = () => { st = null; };
}
function swipeCell(a, b) {
  // kéo dài hướng vuốt tới độ cao khung thành rồi tìm ô gần nhất
  const goal = pv.P(0, F.GOAL_H / 2, 0); const ball = pv.P(0, F.BALL_R, F.SPOT);
  const dy = b.y - a.y; if (dy > -10) return -1;
  const k = (goal.y - ball.y) / dy; const tx = ball.x + (b.x - a.x) * k;
  const top = pv.P(0, F.GOAL_H, 0).y, bot = pv.P(0, 0, 0).y;
  const ty = Math.max(top + 4, Math.min(bot - 4, b.y < top ? top + 4 : b.y > bot ? bot - 4 : b.y));
  const c = pv.cellAt(Math.max(pv.P(-F.GOAL_W / 2, 0, 0).x + 4, Math.min(pv.P(F.GOAL_W / 2, 0, 0).x - 4, tx)), ty);
  return c;
}
function hideShoot() {
  $('#shootView').classList.add('hidden'); cancelAnimationFrame(meterRaf); clearTimeout(autoTimer);
  if (pv) { pv.destroy(); pv = null; } sh = null;
}

// ================= Tỉ số sau mỗi vòng =================
let lastRound = null;
function onRoundResult(r) { lastRound = r; if (me) { me.goals = r.goals; me.sport = r.sport; renderStats(); } if (ph?.phase === 'score') showScore(); }
function showScore() {
  const r = lastRound; const p = ph; const sc = p?.score;
  const s = r?.shot; const st = r?.stats || sc || {};
  const mine = s ? `<div class="my-shot ${F.isGoal(s) ? 'goal' : ''}"><img alt="" src="${ballThumb(s.ball, 72)}"><div><small>Cú sút của em</small><b>${esc(OUT_TXT[s.outcome] || '')}</b><span>${F.isGoal(s) ? `+${s.points} điểm thể thao` : 'Vòng sau sẽ vào!'}</span></div></div>` : `<div class="my-shot"><div><small>Cú sút của em</small><b>Em chưa sút ở vòng này</b></div></div>`;
  const teams = (r?.teams || p?.teams || []).filter(t => t.members);
  const tb = teams.length ? `<div class="team-mini">${teams.map(t => `<div style="--tc:${t.color}"><b>${esc(t.name)}</b><span>${t.goals} bàn · ${t.goalsAvg}/bạn</span><span>KT TB ${t.knowledgeAvg}</span></div>`).join('')}</div>` : '';
  showOverlay(`<div class="panel fancy center score-card"><div class="clap">${icon('flag')} KẾT QUẢ VÒNG ${esc(String(r?.round ?? p?.round ?? ''))}</div>${mine}
    <div class="round-stats"><div><b>${st.goal ?? 0}</b><span>bàn thắng</span></div><div><b>${st.save ?? 0}</b><span>cản phá</span></div><div><b>${(st.post ?? 0) + (st.bar ?? 0)}</b><span>chạm khung gỗ</span></div><div><b>${r?.classGoals?.goals ?? p?.classGoals?.goals ?? 0}</b><span>tổng bàn của lớp</span></div></div>
    ${tb}<p class="mine-line">Em đã ghi <b>${me?.goals ?? 0}</b> bàn · điểm kiến thức <b>${me?.knowledge ?? 0}</b></p></div>`, 'announce score-ov');
}

// ================= Cú sút toàn lớp =================
let mv = null;
function showFinale(f, changed) {
  if (!f) return;
  const el = $('#movieView'); el.classList.remove('hidden');
  if (!mv) { mv = new PitchView($('#mvCanvas'), { mode: 'phone', sound: !!ph?.solo, calm: audioSettings.calm }); }
  if (changed || !mv.finale) {
    const balls = Array.from({ length: Math.min(40, f.shots || 12) }, (_, i) => ({ ball: i % 5 === 0 ? 'rainbow' : 'normal', goal: i < (f.goal || 0) }));
    mv.scoreText = `${f.classGoals?.goals ?? 0} BÀN`;
    mv.playFinale({ super: f.super, balls, onEnd: () => {} });
    if (changed && f.super) setTimeout(() => { sfx.cheer(3); vibrate([60, 80, 60, 80, 200]); }, 6700);
  }
  $('#mvNote').innerHTML = f.super ? `<b class="gold-t">VÀOOOOOO! TRI THỨC LÊN NGÔI!</b><br><small>Cả lớp trả lời đúng ${f.accuracy}% – vượt mục tiêu ${f.target}%</small>`
    : `<b>Cả lớp đã chiến đấu hết mình!</b><br><small>Đúng ${f.accuracy}% / mục tiêu ${f.target}% – lần sau mình cùng ghi CÚ SÚT TRI THỨC nhé!</small>`;
}
function hideMovie() { $('#movieView').classList.add('hidden'); if (mv) { mv.destroy(); mv = null; } }

// ================= Kết quả =================
function showFinal() {
  const d = finalData; if (!d) return;
  const r = ph?.results || {};
  const badges = [];
  if (d.top3) badges.push(`<span class="title-badge">${icon('trophy')} Top ${d.top3} điểm kiến thức</span>`);
  if (d.improved) badges.push(`<span class="title-badge gold">${icon('up')} Tiến bộ vượt bậc</span>`);
  if (d.star) badges.push(`<span class="title-badge rainbow">${icon('star')} Ngôi sao chính xác</span>`);
  if (d.scorer) badges.push(`<span class="title-badge">${icon('flag')} Chân sút xuất sắc</span>`);
  if (d.team?.best?.includes('knowledge')) badges.push(`<span class="title-badge" style="--tc:${d.team.color}">Đội kiến thức xuất sắc</span>`);
  if (d.team?.best?.includes('football')) badges.push(`<span class="title-badge" style="--tc:${d.team.color}">Đội bóng xuất sắc</span>`);
  const sup = d.final?.super;
  showOverlay(`<div class="panel fancy center final-card"><div class="me-av">${avatarSvg(d.avatar, 100, COLORS[d.color ?? 0], d.items)}</div><h2>${sup ? 'TRI THỨC LÊN NGÔI!' : 'HẾT GIỜ – TRẬN ĐẤU TUYỆT VỜI!'}</h2><p class="muted">${esc(d.name)}${d.team ? ` · đội <b style="color:${d.team.color}">${esc(d.team.name)}</b>` : ''}<br><b class="film-name">${esc(d.title || r.title || ph?.title || '')}</b></p>
    <div class="final-grid"><div><b>${d.knowledge}</b><span>Điểm kiến thức</span></div><div><b>${d.correct}/${d.total}</b><span>Câu đúng</span></div><div><b>${d.accuracy}%</b><span>Độ chính xác</span></div><div><b>${d.goals}/${d.shots}</b><span>Bàn thắng</span></div></div>
    <div class="titles">${badges.join('')}</div>
    <p class="small muted">Điểm thể thao: <b>${d.sport}</b>${d.specialGoals ? ` (${d.specialGoals} bàn bằng bóng đặc biệt)` : ''}. Cả lớp ghi <b>${r.goals ?? '-'}</b> bàn, trả lời đúng <b>${r.classAccuracy ?? '-'}%</b>.</p>
    ${practice ? `<button class="btn gold" onclick="location.reload()">Đá trận mới</button>` : ''}</div>`, 'final');
}

// ================= Giao diện phụ =================
function showOverlay(html, cls = '') { const o = $('#ov'); o.className = 'overlay ' + cls; o.innerHTML = html; o.classList.remove('hidden'); }
function hideOverlay() { $('#ov').classList.add('hidden'); }
function vibrate(ms) { try { if (!audioSettings.calm) navigator.vibrate?.(ms); } catch { /* bỏ qua */ } }
function openSettings() {
  const s = audioSettings; $('#sheet').classList.remove('hidden');
  $('#sheetBody').innerHTML = `<h2>Cài đặt</h2>
    <label class="f">Âm lượng nhạc nền</label><input type="range" min="0" max="1" step="0.05" value="${s.music}" id="stMusic">
    <label class="f">Âm lượng hiệu ứng</label><input type="range" min="0" max="1" step="0.05" value="${s.sfx}" id="stSfx">
    <label class="tog"><input type="checkbox" id="stCalm" ${s.calm ? 'checked' : ''}> Giảm hiệu ứng nhấp nháy và rung</label>
    <p class="muted small">Nhạc nền tự nhỏ lại khi em đang đọc câu hỏi.</p>`;
  $('#stMusic').oninput = (e) => { ensureAudio(); setVolume('music', +e.target.value); };
  $('#stSfx').oninput = (e) => { ensureAudio(); setVolume('sfx', +e.target.value); sfx.select(); };
  $('#stCalm').onchange = (e) => setCalm(e.target.checked);
}
void drawTrophy;
