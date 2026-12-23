// Chế độ tự học: học sinh luyện theo tốc độ riêng, xem lời giải thích, luyện lại câu sai
import { $, $$, esc, api, toast, icon, rich, renderMath } from './common.js';
import { sfx, playMusic, ensureAudio } from './audio.js';
import { renderAnswerUI, questionHeader } from './qrender.js';

const code = new URLSearchParams(location.search).get('ma');
let data = null; let order = []; let pos = 0; let results = {}; let ui = null;
let knowledge = 0; let streak = 0; let round = 1;
const main = $('#main');

async function start() {
  try { data = await api(`/api/practice/${encodeURIComponent(code)}`); } catch (e) { main.innerHTML = `<div class="panel center"><h2>Không mở được bài tự học</h2><p>${esc(e.message)}</p></div>`; return; }
  main.innerHTML = `<div class="panel fancy stack"><h2 class="center">${esc(data.title)}</h2><p class="center muted">${data.questions.length} câu hỏi • ${esc([data.subject, data.grade].filter(Boolean).join(' • '))}</p>
    <div class="grid2 solo-modes">
      <div class="panel center"><h3>Sân tập của riêng em</h3><p class="muted small">Trả lời câu hỏi, nhận bóng đặc biệt rồi tự sút penalty với các thủ môn – cuối cùng là cú sút quyết định của riêng em.</p><a class="btn gold lg" href="/play?tuhoc=${encodeURIComponent(code)}">Ra sân tập</a></div>
      <div class="panel center"><h3>Luyện nhanh từng câu</h3><p class="muted small">Chỉ tập trung vào câu hỏi, xem giải thích ngay và luyện lại các câu chưa đúng.</p><button class="btn blue lg" id="go">Luyện nhanh</button></div>
    </div>
    <div class="grid2"><div><label class="f">Họ tên</label><input class="input" id="nm" value="${esc(localStorage.getItem('sc_name') || '')}"></div><div><label class="f">Mã học sinh (nếu có)</label><input class="input" id="sid"></div></div></div>`;
  $('#go').onclick = () => { ensureAudio(); localStorage.setItem('sc_name', $('#nm').value.trim()); window.__sid = $('#sid').value.trim(); order = data.questions.map((_, i) => i); pos = 0; playMusic('quiz'); next(); };
}
function next() {
  if (pos >= order.length) return finishRound();
  const q = data.questions[order[pos]];
  $('#tag').textContent = `${round > 1 ? 'Luyện lại • ' : ''}Câu ${pos + 1}/${order.length}`;
  main.innerHTML = `<div class="panel"><div class="row between small"><span class="badge l${q.level}">${['', 'Nhận biết', 'Thông hiểu', 'Vận dụng'][q.level]}</span><span class="muted">Điểm: <b>${Math.round(knowledge)}</b> • Chuỗi đúng: ${streak}</span></div>
    <div id="qh"></div><div id="qb"></div><div class="submit-bar"><button class="btn gold lg" id="sub" disabled>${icon('check')} Kiểm tra</button></div><div id="fb"></div></div>`;
  $('#qh').innerHTML = q.type === 'hotspot' ? `<div class="q-text rich">${rich(q.text)}</div>` : questionHeader(q); renderMath($('#qh'));
  ui = renderAnswerUI($('#qb'), q, { onChange: ok => { $('#sub').disabled = !ok; } });
  $('#sub').onclick = async () => {
    $('#sub').disabled = true; sfx.submit(); ui.lock();
    const r = await api(`/api/practice/${encodeURIComponent(code)}/check`, { method: 'POST', body: { qid: q.id, answer: ui.getAnswer() } }).catch(e => { toast(e.message, 'err'); return null; });
    if (!r) return;
    ui.reveal(r.reveal);
    results[q.id] = r;
    if (round === 1 && !r.needsGrading) knowledge += r.points;
    const good = r.correct || r.ratio > 0;
    if (r.correct) { streak++; sfx.correct(); }
    else { streak = 0; (good ? sfx.correct : sfx.encourage)(); }
    $('#fb').innerHTML = `<div class="feedback ${good ? 'good' : 'try'}"><div class="big">${r.needsGrading ? 'Đã ghi nhận' : r.correct ? 'Chính xác!' : good ? `Đúng ${Math.round(r.ratio * 100)}%` : 'Chưa đúng – cố lên!'}</div>${r.needsGrading ? '<p>Câu tự luận – hãy nhờ thầy cô nhận xét.</p>' : `<p class="muted">Đáp án: ${esc(r.answerText)}</p>`}</div>
      ${r.explanation ? `<div class="explain rich"><b>Giải thích:</b> ${rich(r.explanation)}</div>` : ''}<div class="row" style="justify-content:center;margin-top:10px"><button class="btn blue lg" id="nx">Câu tiếp theo ${icon('next')}</button></div>`;
    renderMath($('#fb')); $('#sub').classList.add('hidden');
    $('#nx').onclick = () => { pos++; next(); };
  };
}
function finishRound() {
  const qsAll = data.questions; const wrong = qsAll.filter(q => results[q.id] && !results[q.id].correct && !results[q.id].needsGrading);
  const correct = qsAll.filter(q => results[q.id]?.correct).length;
  if (round === 1) api(`/api/practice/${encodeURIComponent(code)}/finish`, { method: 'POST', body: { name: localStorage.getItem('sc_name'), studentCode: window.__sid, correct, total: qsAll.length, knowledge } }).catch(() => {});
  sfx.victory(); playMusic('lobby');
  main.innerHTML = `<div class="panel fancy center"><h1>${round === 1 ? 'Hoàn thành!' : 'Luyện lại xong!'}</h1><p>Đúng <b>${correct}/${qsAll.length}</b> câu • Điểm kiến thức lượt đầu: <b>${Math.round(knowledge)}</b></p>
    ${wrong.length ? `<p>Còn <b>${wrong.length}</b> câu chưa đúng. Luyện lại để ghi nhớ nhé!</p><div class="row" style="justify-content:center"><button class="btn gold lg" id="retry">${icon('refresh')} Luyện lại câu sai</button></div>` : '<p>Tuyệt vời! Em đã trả lời đúng tất cả.</p>'}
    <div class="row" style="justify-content:center;margin-top:10px"><button class="btn ghost" id="again">Làm lại từ đầu</button></div></div>`;
  const rt = $('#retry'); if (rt) rt.onclick = () => { round++; order = wrong.map(q => qsAll.indexOf(q)); wrong.forEach(q => delete results[q.id]); pos = 0; playMusic('quiz'); next(); };
  $('#again').onclick = () => location.reload();
}
start();
