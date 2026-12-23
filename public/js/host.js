// Màn hình trình chiếu – Siêu Cú Sút: sân vận động toàn màn hình, mã QR lớn, chia đội, câu hỏi + đồng hồ + biểu đồ đáp án,
// trình diễn các cú sút thật của học sinh (ưu tiên pha đẹp), bản đồ cú sút, tỉ số đội, phát lại bàn thắng quay chậm,
// loạt sút quyết định với thủ môn khổng lồ, CÚ SÚT TRI THỨC của cả lớp và bảng vinh danh.
import { io } from '/socket.io/socket.io.esm.min.js';
import * as F from './shared/football.mjs';
import { $, $$, esc, api, toast, icon, copyText, rich, renderMath, confirmBox } from './common.js';
import { sfx, playMusic, audioSettings, setMuted, ensureAudio, setDuck } from './audio.js';
import { renderQuestionDisplay } from './qrender.js';
import { avatarSvg, avatarImage, COLORS } from './art.js';
import { PitchView, kickerInfo, keeperThumb, ballThumb, speak } from './pitch.js';

const code = new URLSearchParams(location.search).get('code');
if (!code) location.href = '/giao-vien';
const OPT_COLORS = ['#e8455a', '#2f86e8', '#e8a21f', '#23a85d', '#b27cff', '#ff8a3d', '#3bc4ff', '#ff4f8b'];
const OUT_TXT = { goal: 'VÀO!', save: 'cản phá', post: 'trúng cột', bar: 'trúng xà', miss: 'ra ngoài', duck: 'trúng vịt' };
const OUT_COL = { goal: '#2fbf63', save: '#3fa9f5', post: '#ffd23f', bar: '#ffd23f', miss: '#ff6b7a', duck: '#ff9b1f' };
let st = null, ph = null, offset = 0, info = null, roster = [], lastQ = null, timerInt = null, tally = null, finaleKey = '';
const serverNow = () => Date.now() + offset;
const nameOf = (id) => st?.players.find(p => p.id === id)?.name || roster.find(p => p.id === id)?.name || '';
const teamsOn = () => ph?.teamsOn || st?.teamsOn || 0;

// ================= Sân vận động toàn màn hình =================
const pv = new PitchView($('#pitchCanvas'), { mode: 'host', sound: true, calm: audioSettings.calm });
pv.serverNow = serverNow;
const dimEl = document.createElement('div'); dimEl.className = 'stage-dim'; $('#stage').appendChild(dimEl);
const setDim = (v) => { dimEl.style.opacity = v; };
function scoreboard() {
  const cg = ph?.classGoals || st?.classGoals || { goals: 0 };
  const top = ph?.className ? `LỚP ${ph.className.toUpperCase()}` : 'SIÊU CÚ SÚT';
  const ts = (ph?.teams || []).filter(t => t.members);
  pv.scoreText = ts.length >= 2 && ts.length <= 3 ? `${top}\n${ts.map(t => `${t.name.split(' ').pop().toUpperCase()} ${t.goals}`).join(' – ')}` : `${top}\n${cg.goals} BÀN THẮNG`;
}

// ================= Kết nối =================
$('#bSound').onclick = () => { ensureAudio(); setMuted(!audioSettings.muted); soundIco(); };
const soundIco = () => { $('#bSound').innerHTML = icon(audioSettings.muted ? 'mute' : 'sound'); }; soundIco();
$('#bFull').innerHTML = icon('full'); $('#bFull').onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); };
document.addEventListener('pointerdown', () => { ensureAudio(); if (ph) musicFor(ph); }, { once: true });

const socket = io({ transports: ['websocket', 'polling'] });
socket.on('connect', () => socket.emit('host:join', code, (r) => { if (r?.error) { toast(r.error, 'err'); setTimeout(() => { location.href = '/giao-vien'; }, 2000); } }));
socket.on('disconnect', () => toast('Mất kết nối máy chủ – đang kết nối lại…', 'err'));
api(`/api/rooms/${code}/info`).then(r => { info = r; $('#qrImg').src = r.qr; $('#qrBig').src = r.qr; $('#joinHost').textContent = r.url.replace(/^https?:\/\//, '').replace(/\?.*/, ''); $('#bigCode').textContent = r.code; $('#qrCode2').textContent = r.code; $('#tCode').textContent = r.code; }).catch(() => toast('Không tải được thông tin phòng', 'err'));
$('#bQrBig').onclick = () => $('#qrFull').classList.remove('hidden');
$('#qrFull').onclick = () => $('#qrFull').classList.add('hidden');
$('#bCopy').onclick = () => { if (info) copyText(info.url).then(() => toast('Đã sao chép đường link', 'ok')); };

socket.on('state', (s) => {
  const prevN = st?.players.length || 0; st = s;
  $('#tPlayers').textContent = s.connectedCount;
  $('#tAns').textContent = `${s.answeredCount}/${s.connectedCount}`;
  $('#tShot').textContent = `${s.shotCount}/${s.connectedCount}`;
  $('#tGoal').textContent = s.classGoals?.goals ?? 0;
  $('#tAcc').textContent = s.classAccuracy + '%'; $('#tAccBox').classList.toggle('hidden', !s.history?.length);
  if (s.players.length > prevN && s.phase === 'lobby') sfx.select();
  renderLobby(); renderControls(); renderBoard();
});
socket.on('roster', (l) => { roster = l; renderLobby(); });
socket.on('phase', (p) => { const prev = ph; ph = p; offset = p.serverNow - Date.now(); onPhase(p, prev); });
socket.on('tally', (t) => { tally = t; if (ph?.teams && t.teams) ph.teams = t.teams; if (ph) ph.classGoals = t.classGoals; scoreboard(); renderTeams(); });
socket.on('replay', (h) => playReplay(h));
socket.on('fx', (e) => {
  if (e.type === 'join') feed(`${e.name} đã ra sân${teamsOn() && e.team >= 0 ? ` – đội ${F.TEAMS[e.team].name}` : ''}`);
  if (e.type === 'shot') onShot(e);
});

// ================= Giai đoạn =================
function musicFor(p) {
  const m = { lobby: 'lobby', intro: 'stadium', question: 'quiz', reveal: 'quiz', shoot: 'stadium', score: 'stadium', finalIntro: 'suspense', finalShoot: 'suspense', finalShow: null, results: 'results' }[p.phase] ?? null;
  playMusic(p.paused ? 'lobby' : m); setDuck(p.phase === 'question' || ['shoot', 'finalShoot'].includes(p.phase));
}
function onPhase(p, prev) {
  const changed = !prev || prev.phase !== p.phase || prev.round !== p.round;
  pv.noBoard = ['results', 'ended'].includes(p.phase) && !replaying; dimEl.classList.toggle('strong', pv.noBoard);
  $('#tPhase').textContent = p.paused ? 'Tạm dừng' : (F.PHASES[p.phase] || p.name || '');
  const plan = p.plan?.[(p.round || 1) - 1];
  $('#tRound').textContent = p.total && p.round && ['question', 'reveal', 'shoot', 'score'].includes(p.phase) ? `Vòng ${Math.min(p.round, p.total)}/${p.total}${plan ? ' · ' + F.KEEPERS[plan.keeper].short : ''}` : '';
  $('#tAnsBox').classList.toggle('hidden', p.phase !== 'question');
  $('#tShotBox').classList.toggle('hidden', !['shoot', 'finalShoot'].includes(p.phase));
  $('#tGoalBox').classList.toggle('hidden', ['lobby', 'intro'].includes(p.phase));
  musicFor(p);
  clearInterval(timerInt);
  const tick = () => { const l = p.until && !p.paused && !['finalShow'].includes(p.phase) ? Math.max(0, Math.ceil((p.until - serverNow()) / 1000)) : null; $('#tTimerBox').classList.toggle('hidden', l == null); $('#tTimer').textContent = l ?? ''; $('#tTimerBox').classList.toggle('low', l != null && l <= 5); const rn = $('#ringN'); if (rn && l != null) rn.textContent = l; };
  tick(); timerInt = setInterval(tick, 250);
  $('#lobby').classList.toggle('hidden', p.phase !== 'lobby');
  if (!['results', 'ended'].includes(p.phase)) $('#results').classList.add('hidden');
  if (!['question', 'reveal'].includes(p.phase)) $('#qpanel').classList.add('hidden');
  if (!['shoot', 'finalShoot'].includes(p.phase)) { $('#shootHud').classList.add('hidden'); queue.length = 0; }
  if (p.phase !== 'score') $('#scorePanel').classList.add('hidden');
  if (!['finalIntro', 'finalShow'].includes(p.phase)) $('#finalPanel').classList.add('hidden');
  if (p.phase !== 'intro') $('#intro').classList.add('hidden');
  if (p.phase !== 'finalShow') { pv.finale = null; }
  document.body.classList.toggle('play-on', ['shoot', 'finalShoot', 'finalShow'].includes(p.phase));
  setDim(['question', 'reveal'].includes(p.phase) ? 0.55 : ['results', 'ended'].includes(p.phase) && !replaying ? 0.78 : ['lobby', 'intro', 'score', 'finalIntro'].includes(p.phase) ? 0.45 : 0);
  if (p.paused) banner('Tạm dừng', 'Trọng tài đang giải thích – các cầu thủ chờ một chút nhé');
  // thủ môn của vòng hiện tại đứng chờ trong khung thành
  const sh = p.shoot;
  if (sh) pv.setRound({ keeper: sh.keeper, event: sh.event, wind: sh.wind, startAt: sh.startAt });
  else if (['finalIntro', 'finalShow'].includes(p.phase)) pv.setRound({ keeper: 'giant', event: 'none', wind: 0, startAt: 0 });
  else if (plan && ['question', 'reveal', 'score'].includes(p.phase)) pv.setRound({ keeper: plan.keeper, event: p.phase === 'score' ? plan.event : 'none', wind: plan.wind, startAt: 0 });
  else pv.setRound({ keeper: p.plan?.[0]?.keeper || 'panda', event: 'none', wind: 0, startAt: 0 });
  if (changed && ['finalIntro', 'finalShow', 'results', 'lobby', 'intro', 'question'].includes(p.phase)) replaying = false;
  if (changed && !['shoot', 'finalShoot'].includes(p.phase) && !replaying) { pv.clearShot(); pv.kicker = null; }
  scoreboard();
  switch (p.phase) {
    case 'intro': if (changed) { sfx.whistle(true); setTimeout(() => sfx.cheer(2.5), 600); } showIntro(p); break;
    case 'question': if (p.cq) showQuestion(p.cq); break;
    case 'reveal': if (p.summary) showReveal(p.summary); break;
    case 'shoot': case 'finalShoot': showShoot(p, changed); break;
    case 'score': if (p.score) showScore(p.score, changed); break;
    case 'finalIntro': showFinalIntro(p.final, changed); break;
    case 'finalShow': showFinale(p.final, changed); break;
    case 'results': case 'ended':
      if (changed && p.phase === 'results') { sfx.whistleEnd(); setTimeout(() => sfx.applause(3), 900); }
      showResults(p.results); break;
  }
  renderControls(); renderBoard(); renderTeams();
}
function showIntro(p) {
  const el = $('#intro'); el.classList.remove('hidden');
  el.innerHTML = `<div class="intro-title"><small>ĐẠI CHIẾN SÂN CỎ TRI THỨC ${esc(p.className ? `· LỚP ${p.className}` : '')}</small><b>KHAI CUỘC!</b></div>
    <div class="intro-plan keepers">${(p.plan || []).map((r, i) => `<div class="ip" style="--d:${i * 0.12}s"><img alt="" src="${keeperThumb(r.keeper, 140, 140)}"><b>Vòng ${i + 1}</b><span>${esc(F.KEEPERS[r.keeper].name)}</span>${r.event !== 'none' ? `<em>${esc(F.EVENTS[r.event].name)}</em>` : '<em class="n">Thi đấu bình thường</em>'}</div>`).join('')}</div>
    <p class="intro-note">Trả lời đúng → nhận bóng đặc biệt · Ai cũng được sút penalty · Cuối trận: loạt sút quyết định với ${esc(F.GIANT.name)}!</p>`;
}
const TYPE_NAMES = { single: 'Một đáp án', multiple: 'Nhiều đáp án', truefalse: 'Đúng/Sai', tfgroup: 'Đúng/sai nhiều nhận định', short: 'Trả lời ngắn', fill: 'Điền khuyết', match: 'Nối cặp', dragdrop: 'Kéo thả', order: 'Sắp xếp', hotspot: 'Câu hỏi hình ảnh', media: 'Âm thanh / video', essay: 'Tự luận' };
function showQuestion(cq) {
  const el = $('#qpanel'); const q = cq.question; lastQ = { qIndex: cq.qIndex, q };
  el.classList.remove('hidden'); el.className = 'qpanel panel fancy';
  const plan = ph.plan?.[ph.round - 1];
  el.innerHTML = `<div class="q-head"><span class="badge gold">Câu ${ph.round}/${ph.total}</span><span class="badge">${esc(TYPE_NAMES[q.type] || '')}</span>${plan ? `<span class="badge keeper-b"><img alt="" src="${keeperThumb(plan.keeper, 48, 48)}">Thủ môn: ${esc(F.KEEPERS[plan.keeper].name)}</span>` : ''}<span class="grow"></span><div class="ring"><b class="n" id="ringN"></b><small>giây</small></div></div>
    <div id="qDisp"></div><div id="qOpts"></div><div class="q-note">Học sinh trả lời trên máy của mình · <b id="qAnsN">${st?.answeredCount || 0}/${st?.connectedCount || 0}</b> bạn đã trả lời · đúng nhận <b>bóng đặc biệt</b></div>`;
  renderQuestionDisplay($('#qDisp'), q);
  if (q.type === 'hotspot' && q.media?.url) $('#qDisp').insertAdjacentHTML('beforeend', `<div class="qmedia"><img src="${esc(q.media.url)}" alt=""></div>`);
  if (q.options && ['single', 'multiple', 'media'].includes(q.type)) $('#qOpts').innerHTML = `<div class="host-opts">${q.options.map((o, i) => `<div class="hopt" style="--c:${OPT_COLORS[i % 8]}"><b>${String.fromCharCode(65 + i)}</b><span class="rich">${rich(o.text || '', { inline: true })}</span></div>`).join('')}</div>`;
  else if (q.type === 'truefalse') $('#qOpts').innerHTML = `<div class="host-opts two"><div class="hopt" style="--c:#23a85d"><b>Đ</b><span>Đúng</span></div><div class="hopt" style="--c:#e8455a"><b>S</b><span>Sai</span></div></div>`;
  renderMath(el);
}
setInterval(() => { const n = $('#qAnsN'); if (n && st) n.textContent = `${st.answeredCount}/${st.connectedCount}`; }, 400);
function showReveal(s) {
  const el = $('#qpanel'); el.classList.remove('hidden'); el.className = 'qpanel panel fancy reveal';
  const d = s.dist; const q = s.question || (lastQ?.qIndex === s.qIndex ? lastQ.q : null); let cols = [];
  if (q && ['single', 'media', 'multiple'].includes(q.type)) cols = q.options.map((o, i) => ({ k: String.fromCharCode(65 + i), v: d.counts?.[o.id] || 0, ok: s.reveal?.correct?.includes?.(o.id), c: OPT_COLORS[i % 8] }));
  else if (q && q.type === 'truefalse') cols = [{ k: 'Đúng', v: d.counts?.true || 0, ok: s.reveal?.correct === true, c: '#23a85d' }, { k: 'Sai', v: d.counts?.false || 0, ok: s.reveal?.correct === false, c: '#e8455a' }];
  else cols = [{ k: 'Đúng', v: d.correct, ok: true, c: '#23a85d' }, { k: 'Một phần', v: d.partial, c: '#e8a21f' }, { k: 'Chưa đúng', v: d.wrong, c: '#e8455a' }, ...(d.pending ? [{ k: 'Chờ chấm', v: d.pending, c: '#8f7bff' }] : [])];
  cols.push({ k: 'Chưa trả lời', v: d.noAnswer, c: '#7a86b8' });
  const max = Math.max(1, ...cols.map(c => c.v));
  const plan = s.plan || ph.plan?.[ph.round - 1];
  el.innerHTML = `<div class="q-head"><span class="badge gold">Đáp án câu ${ph.round}</span><span class="grow"></span><span class="rate">${s.correctRate}% trả lời đúng</span></div>
    <div class="rev-grid"><div><div id="qDisp"></div><div class="ans-line big"><b>Đáp án đúng:</b> <span class="rich">${rich(s.answerText || '', { inline: true })}</span></div>${s.explanation ? `<div class="explain-box"><b>Giải thích:</b> <span class="rich">${rich(s.explanation, { inline: true })}</span></div>` : ''}</div>
    <div class="dist">${cols.map(c => `<div class="col ${c.ok ? 'ok' : ''}"><span class="v">${c.v}</span><i style="height:${Math.round(c.v / max * 100)}%;background:${c.c}"></i><span class="k">${esc(c.k)}${c.ok ? ' ✓' : ''}</span></div>`).join('')}</div></div>
    <div class="q-note"><img class="ball-i" alt="" src="${ballThumb('rainbow', 40)}"> <b>${s.correctCount}</b> bạn trả lời đúng nhận bóng đặc biệt · các bạn khác sút bằng bóng thường${plan ? ` · Thủ môn: <b>${esc(F.KEEPERS[plan.keeper].name)}</b>${plan.event !== 'none' ? ` · Bất ngờ: <b>${esc(F.EVENTS[plan.event].name)}</b>` : ''}` : ''}</div>`;
  if (q) renderQuestionDisplay($('#qDisp'), q);
  renderMath(el);
  if (s.correctRate >= 70) sfx.correct(); else sfx.encourage();
}

// ================= Sút penalty: trình diễn cú sút thật của học sinh =================
const queue = []; let playing = null, shotsSeen = [], replaying = false;
function showShoot(p, changed) {
  const s = p.shoot; if (!s) return;
  $('#shootHud').classList.remove('hidden');
  const K = s.keeper === 'giant' ? F.GIANT : F.KEEPERS[s.keeper]; const E = F.EVENTS[s.event];
  $('#shKeeper').innerHTML = `<img alt="" src="${keeperThumb(s.keeper, 96, 96)}"><div><small>${s.final ? 'Loạt sút quyết định' : `Vòng ${s.round} · thủ môn`}</small><b>${esc(K.name)}</b><span>${esc(K.desc)}</span></div>`;
  $('#shEvent').innerHTML = s.event !== 'none' ? `<b>${esc(E.name)}</b><span>${esc(E.desc)}</span>` : '';
  $('#shEvent').classList.toggle('hidden', s.event === 'none');
  if (changed) {
    shotsSeen = []; queue.length = 0; playing = null; drawMap(); $('#shFeed').innerHTML = ''; pv.clearShot(); pv.kicker = null;
    const wait = Math.max(0, s.startAt - serverNow()); setTimeout(() => { if (ph?.shoot === s) { sfx.whistle(false); banner(s.final ? 'CÚ SÚT CUỐI CÙNG!' : 'SÚT!', s.final ? 'Mỗi bạn một cú sút – dồn hết sức mạnh!' : 'Cả lớp cùng sút trên điện thoại', 'gold'); } }, wait);
    if (s.event === 'movingGoal' || s.event === 'duckCross' || s.event === 'wind') setTimeout(() => sfx.whoosh(), 300);
  }
}
function onShot(e) {
  if (!['shoot', 'finalShoot'].includes(ph?.phase)) return;
  shotsSeen.push(e); drawMap();
  const s = e.shot; const g = F.isGoal(s);
  const it = document.createElement('div'); it.className = 'sf ' + s.outcome;
  it.innerHTML = `${avatarSvg(e.avatar, 28, COLORS[e.color ?? 0])}<b>${esc(e.name)}</b><img alt="" src="${ballThumb(s.ball, 28)}"><span>${OUT_TXT[s.outcome]}</span>`;
  $('#shFeed').prepend(it); while ($('#shFeed').children.length > 7) $('#shFeed').lastChild.remove();
  // mức độ đáng xem: bàn thắng bằng bóng đặc biệt, pha cản phá, chạm khung gỗ…
  const score = (g ? 3 : s.outcome === 'save' ? 1.5 : ['post', 'bar', 'duck'].includes(s.outcome) ? 2.2 : 0.5) + (F.BALLS[s.ball]?.special ? 1.5 : 0) + (s.ball === 'gold' ? 2 : 0) + Math.random() * 0.5;
  queue.push({ e, score });
  if (queue.length > 6) { queue.sort((a, b) => b.score - a.score); queue.length = 6; }
  if (!playing) nextShow();
}
function nextShow() {
  if (!queue.length || !['shoot', 'finalShoot'].includes(ph?.phase)) { playing = null; return; }
  // ưu tiên pha đáng xem nhất, giữ thứ tự gần đúng thời gian
  let bi = 0; for (let i = 1; i < queue.length; i++) if (queue[i].score > queue[bi].score + 1) bi = i;
  const { e } = queue.splice(bi, 1)[0]; playing = e;
  pv.kicker = kickerInfo({ ...e, items: [] }, teamsOn());
  pv.play(e.shot, { fast: true, quick: queue.length > 1, kicker: pv.kicker, onEnd: () => setTimeout(nextShow, 120) });
  pv.say(e.name, { col: teamsOn() && e.team >= 0 ? F.TEAMS[e.team].color : '#ffe14d', size: 0.45, y: 0.9, life: 1.4 });
}
// bản đồ cú sút trên khung thành (vị trí thật bóng tới)
function drawMap() {
  const cv = $('#mapCanvas'); const c = cv.getContext('2d'); const W = cv.width, H = cv.height;
  c.clearRect(0, 0, W, H);
  const sx = (x) => W / 2 + x / (F.GOAL_W / 2 + 1.2) * (W / 2), sy = (y) => H - 10 - y / 3.2 * (H - 14);
  c.fillStyle = 'rgba(47,191,99,.25)'; c.fillRect(0, sy(0), W, H - sy(0));
  c.strokeStyle = 'rgba(255,255,255,.25)'; c.lineWidth = 1; for (let i = 1; i < 3; i++) { c.beginPath(); c.moveTo(sx(-F.GOAL_W / 2 + i * F.GOAL_W / 3), sy(0)); c.lineTo(sx(-F.GOAL_W / 2 + i * F.GOAL_W / 3), sy(F.GOAL_H)); c.stroke(); c.beginPath(); c.moveTo(sx(-F.GOAL_W / 2), sy(i * F.GOAL_H / 3)); c.lineTo(sx(F.GOAL_W / 2), sy(i * F.GOAL_H / 3)); c.stroke(); }
  c.strokeStyle = '#fff'; c.lineWidth = 4; c.beginPath(); c.moveTo(sx(-F.GOAL_W / 2), sy(0)); c.lineTo(sx(-F.GOAL_W / 2), sy(F.GOAL_H)); c.lineTo(sx(F.GOAL_W / 2), sy(F.GOAL_H)); c.lineTo(sx(F.GOAL_W / 2), sy(0)); c.stroke();
  for (const e of shotsSeen) { const s = e.shot; const x = s.rel ?? s.target.x, y = s.target.y; c.fillStyle = OUT_COL[s.outcome]; c.strokeStyle = '#0b1440'; c.lineWidth = 1.5; c.beginPath(); c.arc(sx(Math.max(-5.3, Math.min(5.3, x))), sy(Math.min(3.1, y)), F.BALLS[s.ball]?.special ? 6 : 4.5, 0, Math.PI * 2); c.fill(); c.stroke(); }
}

// ================= Tỉ số sau mỗi vòng + phát lại =================
function showScore(sc, changed) {
  const el = $('#scorePanel'); el.classList.remove('hidden');
  const h = sc.highlight;
  el.innerHTML = `<div class="sp-head">${icon('flag')} KẾT THÚC VÒNG ${sc.round} · ${esc(sc.keeperName || '')}</div>
    <div class="sp-stats"><div class="g"><b>${sc.goal}</b><span>bàn thắng</span></div><div><b>${sc.save}</b><span>cản phá</span></div><div><b>${(sc.post || 0) + (sc.bar || 0)}</b><span>chạm khung gỗ</span></div><div><b>${(sc.miss || 0) + (sc.duck || 0)}</b><span>ra ngoài / trúng vịt</span></div><div class="t"><b>${sc.classGoals?.goals ?? 0}</b><span>tổng bàn của lớp</span></div></div>
    ${h ? `<div class="sp-hl">${icon('play')} Pha bóng đáng nhớ: <b>${esc(h.name)}</b> – ${esc(F.BALLS[h.shot.ball].name.toLowerCase())}, ${esc(OUT_TXT[h.shot.outcome])}</div>` : ''}`;
  if (changed) { sfx.whistle(false); if (h && !replaying) setTimeout(() => playReplay({ ...h, auto: true }), 500); }
}
function playReplay(h) {
  if (!h?.shot) return; replaying = true; ensureAudio();
  const keeper = h.shot.keeper; pv.setRound({ keeper, event: h.shot.ev || 'none', wind: 0, startAt: 0 });
  pv.kicker = kickerInfo({ ...h, id: h.shot.id }, teamsOn());
  const inRes = ['results', 'ended'].includes(ph?.phase); if (inRes) { setDim(0); pv.noBoard = false; $('#results')?.classList.add('hidden'); }
  pv.play(h.shot, { slow: true, kicker: pv.kicker, voice: true, onEnd: () => { replaying = false; if (inRes && ['results', 'ended'].includes(ph?.phase)) { setDim(0.78); pv.noBoard = true; $('#results')?.classList.remove('hidden'); } } });
  pv.say(`PHÁT LẠI · ${h.name}`, { col: '#ffe14d', size: 0.42, y: 0.2, life: 2.6 });
}

// ================= Loạt sút quyết định & CÚ SÚT TRI THỨC =================
function showFinalIntro(f, changed) {
  const el = $('#finalPanel'); el.classList.remove('hidden'); el.className = 'final-panel';
  el.innerHTML = `<div class="fp-card panel fancy"><small>${icon('trophy')} LOẠT SÚT QUYẾT ĐỊNH</small><h1>${esc(F.GIANT.name)} xuất hiện!</h1>
    <p>Mỗi bạn có một cú sút cuối. Bạn nào trả lời đúng từ một nửa số câu trở lên được sút bằng bóng đặc biệt.</p>
    <div class="acc-bar big"><i style="width:${Math.min(100, f?.accuracy || 0)}%"></i><em style="left:${f?.target ?? 60}%"></em><b>Cả lớp trả lời đúng ${f?.accuracy ?? 0}% · mục tiêu ${f?.target ?? 60}%</b></div>
    <p class="fp-goal">${f?.super ? `${icon('star')} Đã đạt mục tiêu – <b class="gold-t">CÚ SÚT TRI THỨC</b> đã sẵn sàng!` : 'Chưa đạt mục tiêu kiến thức – cả lớp vẫn cùng sút hết mình!'}</p></div>`;
  if (changed) { sfx.drumroll(3.5); setTimeout(() => sfx.stomp(2), 600); }
}
function showFinale(f, changed) {
  if (!f) return; const key = String(f.showAt); if (finaleKey === key && pv.finale) return; finaleKey = key;
  ensureAudio(); pv.clearShot(); pv.kicker = null;
  const balls = shotsSeen.length ? shotsSeen.map(e => ({ ball: e.shot.ball, goal: F.isGoal(e.shot) })) : Array.from({ length: f.shots || 10 }, () => ({ ball: 'normal' }));
  const wait = Math.max(0, (f.showAt || serverNow()) - serverNow());
  setTimeout(() => {
    const heads = shotsSeen.slice(0, 48).map(e => avatarImage(e.avatar, 'rgba(0,0,0,0)', []));
    pv.playFinale({ super: f.super, balls, heads, onEnd: () => finaleText(f) });
    if (f.super) setTimeout(() => speak('Vào! Tri thức lên ngôi!'), 6900);
  }, wait);
  $('#finalPanel').classList.add('hidden');
}
function finaleText(f) {
  const el = $('#finalPanel'); el.classList.remove('hidden'); el.className = 'final-panel show ' + (f.super ? 'super' : '');
  el.innerHTML = f.super ? `<div class="fp-big"><h1>VÀOOOOOO!<br>TRI THỨC LÊN NGÔI!</h1><p>Cả lớp trả lời đúng ${f.accuracy}% – vượt mục tiêu ${f.target}% · loạt sút cuối ${f.goal ?? 0}/${f.shots ?? 0} bàn</p></div>`
    : `<div class="fp-big calm"><h1>Cả lớp đã chiến đấu hết mình!</h1><p>Trả lời đúng ${f.accuracy}% / mục tiêu ${f.target}% · loạt sút cuối ${f.goal ?? 0}/${f.shots ?? 0} bàn. Lần sau mình cùng ghi CÚ SÚT TRI THỨC nhé!</p></div>`;
}

// ================= Vinh danh =================
function showResults(r) {
  if (!r) return; const el = $('#results'); el.classList.remove('hidden');
  pv.finale = null;
  const pod = [r.top[1], r.top[0], r.top[2]]; const T = (i) => i != null && i >= 0 ? F.TEAMS[i] : null;
  const bk = T(r.bestKnowledgeTeam), bf = T(r.bestFootballTeam);
  el.innerHTML = `<div class="res-title">${icon('trophy')} ${r.final?.super ? 'TRI THỨC LÊN NGÔI!' : 'HẾT GIỜ – TRẬN ĐẤU TUYỆT VỜI!'}</div>
    <div class="res-sub">${esc(r.className ? `Lớp ${r.className} · ` : '')}${r.players} cầu thủ · ${r.goals} bàn thắng / ${r.shots} cú sút · đúng ${r.classAccuracy}%</div>
    <div class="res-grid">
      ${r.top.length ? `<div class="podium">${pod.map((p, i) => p ? `<div class="pd p${[2, 1, 3][i]}"><div class="av">${avatarSvg(p.avatar, 84, COLORS[p.color ?? 0], p.items)}</div><b>${esc(p.name)}</b><small>${p.knowledge} điểm · ${p.correct} câu đúng</small><div class="blk">${[2, 1, 3][i]}</div></div>` : '<div class="pd empty"></div>').join('')}</div>` : `<div class="no-top panel fancy">${icon('flag')}<b>Cả lớp đã cùng ra sân!</b><span>Lần sau mình cùng ôn lại để có thêm nhiều câu đúng nhé.</span></div>`}
      <div class="res-side">
        ${bk || bf ? `<div class="team-honor">${bk ? `<div style="--tc:${bk.color}"><small>Đội kiến thức xuất sắc</small><b>${esc(bk.name)}</b><span>${r.teams.find(t => t.team === r.bestKnowledgeTeam)?.knowledgeAvg} điểm TB/bạn</span></div>` : ''}${bf ? `<div style="--tc:${bf.color}"><small>Đội bóng xuất sắc</small><b>${esc(bf.name)}</b><span>${r.teams.find(t => t.team === r.bestFootballTeam)?.goalsAvg} bàn TB/bạn</span></div>` : ''}</div>` : `<div class="stat-big"><b>${r.classAccuracy}%</b><span>Tỉ lệ trả lời đúng của cả lớp</span></div>`}
        ${r.scorers?.length ? `<div class="stars panel"><small>${icon('flag')} Chân sút xuất sắc</small><div class="star-list">${r.scorers.map(s => `<span>${avatarSvg(s.avatar, 30, COLORS[s.color ?? 0], s.items)}${esc(s.name)} · ${s.goals} bàn</span>`).join('')}</div></div>` : ''}
        ${r.improved ? `<div class="honor panel">${avatarSvg(r.improved.avatar, 60, COLORS[r.improved.color ?? 0], r.improved.items)}<div><small>${icon('up')} Tiến bộ vượt bậc</small><b>${esc(r.improved.name)}</b><span>Nửa sau đúng nhiều hơn ${r.improved.delta}%</span></div></div>` : ''}
        ${r.stars?.length ? `<div class="stars panel"><small>${icon('star')} Ngôi sao chính xác (từ 80% trở lên)</small><div class="star-list">${r.stars.map(s => `<span>${avatarSvg(s.avatar, 30, COLORS[s.color ?? 0], s.items)}${esc(s.name)}</span>`).join('')}</div></div>` : ''}
      </div>
    </div>
    ${r.teams?.length ? `<div class="team-table">${r.teams.filter(t => t.members).map(t => `<div style="--tc:${t.color}"><b>${esc(t.name)}</b><span>${t.members} bạn</span><span>Kiến thức TB <b>${t.knowledgeAvg}</b></span><span>Bàn thắng <b>${t.goals}</b> (${t.goalsAvg}/bạn)</span></div>`).join('')}</div>` : ''}`;
}

// ================= Phòng chờ, đội, bảng, điều khiển =================
function renderLobby() {
  if (!st || st.phase !== 'lobby') return;
  const list = st.players; const n = st.teamsOn;
  $('#plTitle').textContent = list.length ? `${st.connectedCount} cầu thủ đã ra sân` : 'Đang chờ cầu thủ…';
  $('#estTxt').textContent = `${st.total} câu · dự kiến khoảng ${Math.round(st.estimateSec / 60)} phút`;
  $('#teamBar').classList.toggle('hidden', !n);
  const card = (p) => `<div class="pl-w"><button class="pl ${p.connected ? '' : 'off'}" data-id="${p.id}" title="Mời ra khỏi phòng">${avatarSvg(p.avatar, 40, COLORS[p.color ?? 0], p.items)}<span>${esc(p.name)}</span></button>${n ? `<button class="tsw" data-id="${p.id}" style="background:${F.TEAMS[p.team]?.color || '#888'}" title="Chuyển đội"></button>` : ''}</div>`;
  if (n) $('#plist').innerHTML = `<div class="team-cols n${n}">${F.TEAMS.slice(0, n).map((t, i) => { const mem = list.filter(p => p.team === i); return `<div class="tcol" style="--tc:${t.color}"><h3>${esc(t.name)} <small>${mem.length}</small></h3>${mem.map(card).join('')}</div>`; }).join('')}</div>`;
  else $('#plist').innerHTML = list.map(card).join('');
  $$('#plist .pl').forEach(b => b.onclick = async () => { if (await confirmBox(`Mời ${nameOf(+b.dataset.id)} ra khỏi phòng?`, 'Mời ra')) socket.emit('host:kick', +b.dataset.id); });
  $$('#plist .tsw').forEach(b => b.onclick = () => { const p = st.players.find(x => x.id === +b.dataset.id); if (!p) return; Hx('host:team', { id: p.id, team: (p.team + 1) % n }); sfx.select(); });
}
$('#bBalance').onclick = () => { Hx('host:balance'); sfx.select(); };
function renderTeams() {
  const el = $('#teamStrip'); const ts = (ph?.teams || []).filter(t => t.members);
  const on = ts.length > 0 && ['question', 'reveal', 'shoot', 'score', 'finalShoot'].includes(ph?.phase);
  el.classList.toggle('hidden', !on); if (!on) return;
  const maxK = Math.max(1, ...ts.map(t => t.knowledgeAvg)), maxG = Math.max(0.01, ...ts.map(t => t.goalsAvg));
  el.innerHTML = ts.map(t => `<div class="ts" style="--tc:${t.color}"><b>${esc(t.name)}</b><div class="bars"><span>Kiến thức TB <em>${t.knowledgeAvg}</em></span><u><i style="width:${t.knowledgeAvg / maxK * 100}%"></i></u><span>Bàn TB <em>${t.goalsAvg}</em> · ${t.goals} bàn</span><u class="g"><i style="width:${t.goalsAvg / maxG * 100}%"></i></u></div></div>`).join('');
}
function renderBoard() {
  const el = $('#board'); if (!st || !ph) return;
  const on = st.leaderboardVisible && ph.phase === 'score' && st.leaderboard.some(r => r.knowledge > 0);
  el.classList.toggle('hidden', !on);
  if (!on) return;
  el.innerHTML = `<h3>${icon('trophy')} Điểm kiến thức</h3>${st.leaderboard.slice(0, 5).filter(r => r.knowledge > 0).map(r => `<div class="lb-row"><span class="r">${r.rank}</span>${avatarSvg(r.avatar, 26)}<span class="nm">${esc(r.name)}</span><b>${r.knowledge}</b></div>`).join('')}`;
}
function feed(text, kind = '') {
  const el = document.createElement('div'); el.className = 'fd ' + kind; el.textContent = text; $('#feed').prepend(el);
  while ($('#feed').children.length > 5) $('#feed').lastChild.remove();
  setTimeout(() => el.classList.add('out'), 4000); setTimeout(() => el.remove(), 4600);
}
function banner(t, s, kind = '') {
  const el = document.createElement('div'); el.className = `sc-banner ${kind}`; el.innerHTML = `<div class="t">${esc(t)}</div>${s ? `<div class="s">${esc(s)}</div>` : ''}`;
  $('#banners').innerHTML = ''; $('#banners').appendChild(el); setTimeout(() => el.classList.add('out'), 2600); setTimeout(() => el.remove(), 3200);
}
function renderControls() {
  if (!st || !ph) return; const p = ph.phase;
  $('#cStart').classList.toggle('hidden', p !== 'lobby'); $('#cStart').disabled = !st.players.length;
  $('#cLock').textContent = st.locked ? 'Mở khóa phòng' : 'Khóa phòng';
  const live = !['lobby', 'results', 'ended'].includes(p);
  $('#cPause').classList.toggle('hidden', !live || p === 'finalShow'); $('#cPause').textContent = st.paused ? 'Tiếp tục' : 'Tạm dừng';
  $('#cNext').classList.toggle('hidden', !live && p !== 'results'); $('#cNext').textContent = p === 'results' ? 'Kết thúc buổi chơi' : 'Bỏ qua bước này';
  $('#cExtend').classList.toggle('hidden', !['question', 'reveal', 'shoot', 'finalShoot'].includes(p));
  $('#cEnd').classList.toggle('hidden', !live || ['finalIntro', 'finalShoot', 'finalShow'].includes(p));
  $('#cReplay').classList.toggle('hidden', !['score', 'results', 'ended'].includes(p));
  $('#cBoard').textContent = `Bảng xếp hạng: ${st.leaderboardVisible ? 'Bật' : 'Tắt'}`;
  $('#cReport').classList.toggle('hidden', !['results', 'ended'].includes(p));
}
const Hx = (ev, arg) => new Promise(res => socket.emit(ev, arg, (r) => { if (r?.error) toast(r.error, 'err'); res(r); }));
$('#cStart').onclick = () => { ensureAudio(); Hx('host:start'); };
$('#cLock').onclick = () => Hx('host:lock', !st?.locked);
$('#cPause').onclick = () => Hx(st?.paused ? 'host:resume' : 'host:pause');
$('#cNext').onclick = () => Hx('host:next');
$('#cExtend').onclick = () => Hx('host:extend', 10);
$('#cBoard').onclick = () => Hx('host:leaderboard', !st?.leaderboardVisible);
$('#cReplay').onclick = () => { ensureAudio(); if (ph?.phase === 'results' || ph?.phase === 'ended') $('#results').classList.add('hidden'); Hx('host:replay'); setTimeout(() => { if (['results', 'ended'].includes(ph?.phase)) showResults(ph.results); }, 9000); };
$('#cEnd').onclick = async () => { if (await confirmBox('Vào thẳng loạt sút quyết định? Các vòng còn lại sẽ được bỏ qua.', 'Vào loạt sút')) Hx('host:end'); };
$('#cReport').onclick = () => { if (st?.sessionId) window.open(`/giao-vien#bao-cao/${st.sessionId}`, '_blank'); };
