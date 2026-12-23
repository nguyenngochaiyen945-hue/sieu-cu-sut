// Trình soạn câu hỏi cho 12 dạng, có tải lên đa phương tiện, chèn công thức/mã và xem trước trực tiếp
import { $, $$, esc, api, toast, modal, icon, TYPE_NAMES } from './common.js';
import { renderAnswerUI, questionHeader } from './qrender.js';
import { renderMath } from './common.js';

const DEFAULTS = {
  single: () => ({ options: [{ text: '' }, { text: '' }, { text: '' }, { text: '' }], correct: 0 }),
  media: () => ({ options: [{ text: '' }, { text: '' }, { text: '' }, { text: '' }], correct: 0 }),
  multiple: () => ({ options: [{ text: '' }, { text: '' }, { text: '' }, { text: '' }], correct: [0] }),
  truefalse: () => ({ correct: true }),
  tfgroup: () => ({ statements: [{ text: '', correct: true }, { text: '', correct: false }, { text: '', correct: true }, { text: '', correct: false }] }),
  short: () => ({ accepted: [''], caseSensitive: false }),
  fill: () => ({ caseSensitive: false }),
  match: () => ({ pairs: [{ left: '', right: '' }, { left: '', right: '' }, { left: '', right: '' }] }),
  dragdrop: () => ({ categories: ['Nhóm 1', 'Nhóm 2'], items: [{ text: '', cat: 0 }, { text: '', cat: 1 }, { text: '', cat: 0 }] }),
  order: () => ({ items: ['', '', '', ''] }),
  hotspot: () => ({ regions: [], aspect: 0.75 }),
  essay: () => ({ rubric: '', maxWords: 0 }),
};

async function upload(file) {
  const fd = new FormData(); fd.append('file', file);
  return api('/api/upload', { method: 'POST', body: fd });
}

// Bản xem trước phía máy khách (mô phỏng phiên bản đã ẩn đáp án)
export function previewSanitize(q) {
  const d = q.data; const base = { type: q.type, level: q.level, points: q.points, time_limit: q.time_limit, text: d.text, media: d.media };
  const ids = (n, p) => [...Array(n).keys()].map(i => `${p}${i}`);
  switch (q.type) {
    case 'single': case 'multiple': case 'media': base.options = d.options.map((o, i) => ({ id: 'o' + i, text: o.text, image: o.image })); base.selectCount = Array.isArray(d.correct) ? d.correct.length : 1; break;
    case 'tfgroup': base.statements = d.statements.map(s => s.text); break;
    case 'fill': { let n = 0; base.text = d.text.replace(/\[([^\[\]]+)\]/g, () => `{{${n++}}}`); base.blankCount = n; break; }
    case 'match': base.lefts = d.pairs.map((p, i) => ({ id: 'L' + i, text: p.left })); base.rights = d.pairs.map((p, i) => ({ id: 'R' + i, text: p.right })).sort(() => Math.random() - 0.5); break;
    case 'dragdrop': base.categories = d.categories; base.items = d.items.map((it, i) => ({ id: 'I' + i, text: it.text })).sort(() => Math.random() - 0.5); break;
    case 'order': base.items = d.items.map((t, i) => ({ id: 'O' + i, text: t })).sort(() => Math.random() - 0.5); break;
    case 'hotspot': base.aspect = d.aspect; break;
    case 'essay': base.maxWords = d.maxWords; break;
  }
  ids; return base;
}
function previewReveal(q) {
  const d = q.data;
  switch (q.type) {
    case 'single': case 'media': return { correct: ['o' + d.correct] };
    case 'multiple': return { correct: d.correct.map(i => 'o' + i) };
    case 'truefalse': return { correct: d.correct };
    case 'tfgroup': return { correct: d.statements.map(s => s.correct) };
    case 'short': return { correct: d.accepted };
    case 'fill': return { correct: [...d.text.matchAll(/\[([^\[\]]+)\]/g)].map(m => m[1].split('|')) };
    case 'match': return { correct: d.pairs.map((_, i) => ['L' + i, 'R' + i]), pairs: d.pairs };
    case 'dragdrop': return { correct: Object.fromEntries(d.items.map((it, i) => ['I' + i, it.cat])) };
    case 'order': return { correct: d.items.map((_, i) => 'O' + i), items: d.items };
    case 'hotspot': return { correct: d.regions };
    default: return {};
  }
}
export function showPreview(q) {
  const m = modal(`<header><h2>Xem trước câu hỏi</h2><button class="btn sm ghost" data-close>Đóng</button></header><div class="row small muted" style="margin-bottom:8px"><span class="badge l${q.level}">${['', 'Nhận biết', 'Thông hiểu', 'Vận dụng'][q.level]}</span><span class="badge">${TYPE_NAMES[q.type]}</span><span class="badge">${q.time_limit} giây</span><span class="badge gold">${q.points} điểm</span></div><div id="pvHead"></div><div id="pvBox"></div><div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn green" id="pvReveal">Hiện đáp án</button></div><div id="pvExp"></div>`, { wide: true });
  const sq = previewSanitize(q);
  $('#pvHead', m.el).innerHTML = q.type === 'hotspot' ? `<div class="q-text rich">${esc(q.data.text)}</div>` : questionHeader(sq); renderMath($('#pvHead', m.el));
  const ui = renderAnswerUI($('#pvBox', m.el), sq);
  $('#pvReveal', m.el).onclick = () => { ui.lock(); ui.reveal(previewReveal(q)); if (q.data.explanation) { $('#pvExp', m.el).innerHTML = `<div class="explain"><b>Giải thích:</b> ${esc(q.data.explanation)}</div>`; } };
}

// ---------- trình soạn ----------
export function openEditor({ question = null, setId, onSaved }) {
  let q = question ? JSON.parse(JSON.stringify(question)) : { type: 'single', level: 1, points: 100, time_limit: 30, data: { text: '', explanation: '', media: null, partial: true, shuffle: true, ...DEFAULTS.single() } };
  const m = modal(`<header><h2>${question ? 'Sửa câu hỏi' : 'Thêm câu hỏi mới'}</h2><button class="btn sm ghost" data-close>Đóng</button></header><div id="edBody"></div>
    <div class="row" style="justify-content:flex-end;margin-top:14px;position:sticky;bottom:-18px;background:rgba(34,17,80,.97);padding:10px 0"><button class="btn ghost" id="edPrev">${icon('eye')} Xem trước</button><button class="btn ghost" data-close>Hủy</button><button class="btn green" id="edSave">${icon('check')} Lưu câu hỏi</button></div>`, { wide: true });
  const body = $('#edBody', m.el);

  const draw = () => {
    const d = q.data; const t = q.type;
    body.innerHTML = `
      <div class="grid3">
        <div><label class="f">Dạng câu hỏi</label><select class="input" id="eType">${Object.entries(TYPE_NAMES).map(([k, v]) => `<option value="${k}" ${k === t ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div><label class="f">Mức độ</label><select class="input" id="eLevel"><option value="1">Nhận biết</option><option value="2">Thông hiểu</option><option value="3">Vận dụng</option></select></div>
        <div class="row" style="gap:8px;flex-wrap:nowrap"><div class="grow"><label class="f">Thời gian (giây)</label><input class="input" type="number" id="eTime" min="5" max="3600" value="${q.time_limit}"></div><div class="grow"><label class="f">Điểm</label><input class="input" type="number" id="ePoints" min="0" max="10000" value="${q.points}"></div></div>
      </div>
      <div style="margin-top:12px"><label class="f">Nội dung câu hỏi ${t === 'fill' ? '– đặt đáp án trong ngoặc vuông, nhiều cách viết cách nhau dấu |, ví dụ: Thủ đô là [Hà Nội|Ha Noi]' : ''}</label>
        <div class="row" style="gap:6px;margin-bottom:6px"><button class="icon-btn" data-ins="math">Chèn công thức $x^2$</button><button class="icon-btn" data-ins="block">Công thức khối $$…$$</button><button class="icon-btn" data-ins="code">Chèn đoạn mã</button><button class="icon-btn" data-ins="bold">In đậm</button></div>
        <textarea class="input" id="eText" rows="4">${esc(d.text)}</textarea></div>
      <div class="row" style="margin-top:8px"><label class="f" style="margin:0">Hình ảnh / âm thanh / video ${t === 'media' ? '(bắt buộc âm thanh hoặc video)' : t === 'hotspot' ? '(bắt buộc hình ảnh)' : '(không bắt buộc)'}</label>
        <label class="btn sm ghost">${icon('upload')} Tải tệp lên<input type="file" id="eFile" accept="image/*,audio/*,video/*" hidden></label>
        <input class="input" id="eUrl" placeholder="hoặc dán đường dẫn https://..." style="flex:1;min-width:200px" value="${esc(d.media?.url || '')}">
        ${d.media ? `<button class="icon-btn danger" id="eRmMedia">${icon('trash')} Gỡ</button>` : ''}</div>
      ${d.media && t !== 'hotspot' ? `<div class="qmedia">${d.media.type === 'image' ? `<img src="${esc(d.media.url)}" style="max-height:160px">` : d.media.type === 'audio' ? `<audio controls src="${esc(d.media.url)}"></audio>` : `<video controls src="${esc(d.media.url)}" style="max-height:200px"></video>`}</div>` : ''}
      <div class="panel" style="margin-top:12px;background:rgba(0,0,0,.18)" id="eSpecific"></div>
      <div style="margin-top:12px"><label class="f">Lời giải thích (hiện sau khi công bố đáp án)</label><textarea class="input" id="eExp" rows="2">${esc(d.explanation || '')}</textarea></div>
      <div class="row" style="margin-top:8px">${['multiple', 'tfgroup', 'fill', 'match', 'dragdrop', 'order'].includes(t) ? `<label class="check"><input type="checkbox" id="ePartial" ${d.partial !== false ? 'checked' : ''}> Chấm điểm thành phần</label>` : ''}${['single', 'multiple', 'media'].includes(t) ? `<label class="check"><input type="checkbox" id="eShuffle" ${d.shuffle !== false ? 'checked' : ''}> Xáo trộn đáp án</label>` : ''}</div>`;
    $('#eLevel', body).value = q.level;
    drawSpecific();
    $('#eType', body).onchange = (e) => { collect(); const nt = e.target.value; const keep = { text: q.data.text, explanation: q.data.explanation, media: q.data.media, partial: q.data.partial, shuffle: q.data.shuffle };
      // giữ lại phương án khi đổi giữa các dạng trắc nghiệm
      const opts = q.data.options;
      q.type = nt; q.data = { ...keep, ...DEFAULTS[nt]() };
      if (opts && ['single', 'multiple', 'media'].includes(nt)) q.data.options = opts;
      if (nt === 'essay') q.time_limit = Math.max(q.time_limit, 120);
      draw(); };
    $$('[data-ins]', body).forEach(b => b.onclick = () => {
      const ta = $('#eText', body); const s = ta.selectionStart, e = ta.selectionEnd; const sel = ta.value.slice(s, e);
      const ins = { math: `$${sel || 'x^2 + 1'}$`, block: `$$${sel || '\\frac{a}{b}'}$$`, code: `\n\`\`\`\n${sel || 'print("Xin chào")'}\n\`\`\`\n`, bold: `**${sel || 'chữ đậm'}**` }[b.dataset.ins];
      ta.setRangeText(ins, s, e, 'end'); ta.focus();
    });
    $('#eFile', body).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { collect(); toast('Đang tải lên...'); const r = await upload(f); q.data.media = { type: r.type, url: r.url }; toast('Đã tải lên', 'ok'); draw(); } catch (err) { toast(err.message, 'err'); } };
    $('#eUrl', body).onchange = (e) => { collect(); const u = e.target.value.trim(); if (!u) { q.data.media = null; } else { const type = /\.(mp3|wav|ogg|m4a)(\?|$)/i.test(u) ? 'audio' : /\.(mp4|webm|mov)(\?|$)/i.test(u) ? 'video' : 'image'; q.data.media = { type, url: u }; } draw(); };
    const rm = $('#eRmMedia', body); if (rm) rm.onclick = () => { collect(); q.data.media = null; draw(); };
  };

  const row = (inner, i, list) => `<div class="row" style="gap:6px;margin-bottom:6px;flex-wrap:nowrap" data-row="${i}">${inner}<button class="icon-btn" data-mv="${i}" title="Lên">${icon('up')}</button><button class="icon-btn danger" data-del="${i}" title="Xóa">${icon('trash')}</button></div>`;
  function drawSpecific() {
    const box = $('#eSpecific', body); const d = q.data; const t = q.type;
    const listOps = (arr, rerender) => {
      $$('[data-del]', box).forEach(b => b.onclick = () => { collect(); arr().splice(+b.dataset.del, 1); fixCorrect(); rerender(); });
      $$('[data-mv]', box).forEach(b => b.onclick = () => { collect(); const i = +b.dataset.mv; if (i > 0) { const a = arr(); [a[i - 1], a[i]] = [a[i], a[i - 1]]; fixCorrect(i); } rerender(); });
    };
    if (['single', 'multiple', 'media'].includes(t)) {
      const multi = t === 'multiple';
      box.innerHTML = `<label class="f">Phương án trả lời – đánh dấu ${multi ? 'các' : ''} đáp án đúng</label>` + d.options.map((o, i) => row(`<input type="${multi ? 'checkbox' : 'radio'}" name="corr" data-c="${i}" ${multi ? (d.correct.includes(i) ? 'checked' : '') : d.correct === i ? 'checked' : ''} style="width:22px;height:22px;accent-color:#3ddc84"><b>${String.fromCharCode(65 + i)}</b><input class="input" data-o="${i}" value="${esc(o.text)}" placeholder="Phương án ${String.fromCharCode(65 + i)}"><label class="icon-btn" title="Ảnh cho phương án">${icon('upload')}<input type="file" accept="image/*" data-oimg="${i}" hidden></label>${o.image ? `<img src="${esc(o.image)}" style="height:36px;border-radius:6px">` : ''}`, i)).join('') + `<button class="btn sm ghost" id="addOpt">${icon('plus')} Thêm phương án</button>`;
      $('#addOpt', box).onclick = () => { collect(); if (d.options.length < 8) d.options.push({ text: '' }); drawSpecific(); };
      $$('[data-oimg]', box).forEach(inp => inp.onchange = async () => { const f = inp.files[0]; if (!f) return; collect(); try { const r = await upload(f); d.options[+inp.dataset.oimg].image = r.url; drawSpecific(); } catch (e) { toast(e.message, 'err'); } });
      listOps(() => d.options, drawSpecific);
    } else if (t === 'truefalse') {
      box.innerHTML = `<label class="f">Đáp án đúng</label><div class="row"><label class="check"><input type="radio" name="tf" value="1" ${d.correct ? 'checked' : ''}> Đúng</label><label class="check"><input type="radio" name="tf" value="0" ${!d.correct ? 'checked' : ''}> Sai</label></div>`;
    } else if (t === 'tfgroup') {
      box.innerHTML = `<label class="f">Các nhận định – chọn Đúng/Sai cho từng nhận định</label>` + d.statements.map((s, i) => row(`<b>${String.fromCharCode(97 + i)})</b><input class="input" data-s="${i}" value="${esc(s.text)}" placeholder="Nhận định ${i + 1}"><select class="input" data-sc="${i}" style="width:90px"><option value="1" ${s.correct ? 'selected' : ''}>Đúng</option><option value="0" ${!s.correct ? 'selected' : ''}>Sai</option></select>`, i)).join('') + `<button class="btn sm ghost" id="addSt">${icon('plus')} Thêm nhận định</button>`;
      $('#addSt', box).onclick = () => { collect(); d.statements.push({ text: '', correct: true }); drawSpecific(); };
      listOps(() => d.statements, drawSpecific);
    } else if (t === 'short') {
      box.innerHTML = `<label class="f">Các đáp án được chấp nhận (mỗi dòng một cách viết)</label><textarea class="input" id="eAcc" rows="3">${esc(d.accepted.join('\n'))}</textarea><label class="check" style="margin-top:6px"><input type="checkbox" id="eCase" ${d.caseSensitive ? 'checked' : ''}> Phân biệt chữ hoa/thường</label><p class="muted small">Số thập phân viết dấu phẩy hay dấu chấm đều được chấp nhận; khoảng trắng thừa được bỏ qua.</p>`;
    } else if (t === 'fill') {
      const blanks = [...(d.text || '').matchAll(/\[([^\[\]]+)\]/g)].map(x => x[1]);
      box.innerHTML = `<label class="f">Các chỗ trống được phát hiện</label>${blanks.length ? blanks.map((b, i) => `<div><span class="badge gold">(${i + 1})</span> ${b.split('|').map(esc).join(' <span class="muted">hoặc</span> ')}</div>`).join('') : '<p class="muted">Chưa có chỗ trống. Hãy viết đáp án trong ngoặc vuông ngay trong nội dung câu hỏi.</p>'}<label class="check" style="margin-top:6px"><input type="checkbox" id="eCase" ${d.caseSensitive ? 'checked' : ''}> Phân biệt chữ hoa/thường</label>`;
    } else if (t === 'match') {
      box.innerHTML = `<label class="f">Các cặp tương ứng (vế phải sẽ được xáo trộn khi chơi)</label>` + d.pairs.map((p, i) => row(`<input class="input" data-pl="${i}" value="${esc(p.left)}" placeholder="Vế trái"><span>⟷</span><input class="input" data-pr="${i}" value="${esc(p.right)}" placeholder="Vế phải">`, i)).join('') + `<button class="btn sm ghost" id="addPair">${icon('plus')} Thêm cặp</button>`;
      $('#addPair', box).onclick = () => { collect(); d.pairs.push({ left: '', right: '' }); drawSpecific(); };
      listOps(() => d.pairs, drawSpecific);
    } else if (t === 'dragdrop') {
      box.innerHTML = `<label class="f">Các nhóm (vùng thả)</label>` + d.categories.map((c, i) => row(`<input class="input" data-cat="${i}" value="${esc(c)}">`, 'c' + i)).join('').replace(/data-mv="c\d+"[^>]*>.*?<\/button>/g, m => m) + `<button class="btn sm ghost" id="addCat">${icon('plus')} Thêm nhóm</button>
        <label class="f" style="margin-top:12px">Các mục kéo thả và nhóm đúng</label>` + d.items.map((it, i) => row(`<input class="input" data-it="${i}" value="${esc(it.text)}" placeholder="Mục ${i + 1}"><select class="input" data-itc="${i}" style="width:180px">${d.categories.map((c, ci) => `<option value="${ci}" ${it.cat === ci ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`, i)).join('') + `<button class="btn sm ghost" id="addIt">${icon('plus')} Thêm mục</button>`;
      $('#addCat', box).onclick = () => { collect(); d.categories.push(`Nhóm ${d.categories.length + 1}`); drawSpecific(); };
      $('#addIt', box).onclick = () => { collect(); d.items.push({ text: '', cat: 0 }); drawSpecific(); };
      $$('[data-del]', box).forEach(b => b.onclick = () => { collect(); const k = b.dataset.del; if (k.startsWith('c')) { const ci = +k.slice(1); if (d.categories.length <= 2) return toast('Cần ít nhất 2 nhóm', 'err'); d.categories.splice(ci, 1); d.items.forEach(it => { if (it.cat === ci) it.cat = 0; else if (it.cat > ci) it.cat--; }); } else d.items.splice(+k, 1); drawSpecific(); });
      $$('[data-mv]', box).forEach(b => b.onclick = () => { collect(); const k = b.dataset.mv; if (!k.startsWith('c')) { const i = +k; if (i > 0) [d.items[i - 1], d.items[i]] = [d.items[i], d.items[i - 1]]; } drawSpecific(); });
    } else if (t === 'order') {
      box.innerHTML = `<label class="f">Các mục theo ĐÚNG thứ tự (hệ thống tự xáo trộn khi chơi)</label>` + d.items.map((it, i) => row(`<span class="badge gold">${i + 1}</span><input class="input" data-ord="${i}" value="${esc(it)}">`, i)).join('') + `<button class="btn sm ghost" id="addOrd">${icon('plus')} Thêm mục</button>`;
      $('#addOrd', box).onclick = () => { collect(); d.items.push(''); drawSpecific(); };
      listOps(() => d.items, drawSpecific);
    } else if (t === 'hotspot') {
      if (!d.media || d.media.type !== 'image') { box.innerHTML = '<p class="muted">Hãy tải lên một hình ảnh ở phía trên, sau đó bấm vào hình để đánh dấu các vùng đúng.</p>'; return; }
      box.innerHTML = `<label class="f">Bấm lên hình để thêm vùng đúng. Bán kính vùng: <input type="range" id="hsR" min="2" max="25" value="8"> <span id="hsRv">8</span>%</label>
        <div class="center"><div class="hotspot-wrap" id="hsW"><img src="${esc(d.media.url)}" id="hsImg" draggable="false"></div></div>
        <div id="hsList" class="row" style="margin-top:8px"></div>`;
      const w = $('#hsW', box); const img = $('#hsImg', box);
      const paint = () => { $$('.hotspot-region', w).forEach(x => x.remove()); d.regions.forEach(r => { const el = document.createElement('div'); el.className = 'hotspot-region'; Object.assign(el.style, { left: r.x + '%', top: r.y + '%', width: r.r * 2 + '%', aspectRatio: '1' }); w.appendChild(el); }); $('#hsList', box).innerHTML = d.regions.map((r, i) => `<span class="badge">Vùng ${i + 1} (${Math.round(r.x)}%, ${Math.round(r.y)}%) <span style="cursor:pointer" data-rr="${i}">${icon('x', 'ico')}</span></span>`).join(''); $$('[data-rr]', box).forEach(b => b.onclick = () => { d.regions.splice(+b.dataset.rr, 1); paint(); }); };
      img.onload = () => { d.aspect = img.naturalHeight / img.naturalWidth; };
      $('#hsR', box).oninput = (e) => { $('#hsRv', box).textContent = e.target.value; };
      w.onclick = (e) => { const r = w.getBoundingClientRect(); d.regions.push({ x: (e.clientX - r.left) / r.width * 100, y: (e.clientY - r.top) / r.height * 100, r: +$('#hsR', box).value }); paint(); };
      paint();
    } else if (t === 'essay') {
      box.innerHTML = `<label class="f">Tiêu chí / hướng dẫn chấm (chỉ giáo viên xem)</label><textarea class="input" id="eRubric" rows="3">${esc(d.rubric || '')}</textarea><label class="f" style="margin-top:8px">Giới hạn số từ (0 = không giới hạn)</label><input class="input" type="number" id="eMaxW" min="0" value="${d.maxWords || 0}" style="width:160px"><p class="muted small">Câu tự luận không chấm tự động; học sinh vẫn nhận kinh nghiệm tham gia. Thầy cô chấm trong mục Báo cáo.</p>`;
    } else if (t === 'media') { /* handled with single */ }
  }
  function fixCorrect(swapIdx) {
    const d = q.data;
    if (q.type === 'single' || q.type === 'media') d.correct = Math.min(d.correct, d.options.length - 1);
    if (q.type === 'multiple') d.correct = d.correct.filter(i => i < d.options.length);
    void swapIdx;
  }
  function collect() {
    const d = q.data; const g = (s) => $(s, body);
    q.level = +g('#eLevel').value; q.time_limit = +g('#eTime').value || 30; q.points = +g('#ePoints').value; d.text = g('#eText').value; d.explanation = g('#eExp').value;
    if (g('#ePartial')) d.partial = g('#ePartial').checked; if (g('#eShuffle')) d.shuffle = g('#eShuffle').checked;
    const t = q.type;
    if (['single', 'multiple', 'media'].includes(t)) { $$('[data-o]', body).forEach(i => { d.options[+i.dataset.o].text = i.value; }); if (t === 'multiple') d.correct = $$('[data-c]', body).filter(c => c.checked).map(c => +c.dataset.c); else { const c = $$('[data-c]', body).find(c => c.checked); d.correct = c ? +c.dataset.c : 0; } }
    if (t === 'truefalse') d.correct = $$('[name=tf]', body).find(r => r.checked)?.value === '1';
    if (t === 'tfgroup') { $$('[data-s]', body).forEach(i => { d.statements[+i.dataset.s].text = i.value; }); $$('[data-sc]', body).forEach(s => { d.statements[+s.dataset.sc].correct = s.value === '1'; }); }
    if (t === 'short') { d.accepted = g('#eAcc').value.split('\n').map(s => s.trim()).filter(Boolean); d.caseSensitive = g('#eCase').checked; }
    if (t === 'fill' && g('#eCase')) d.caseSensitive = g('#eCase').checked;
    if (t === 'match') { $$('[data-pl]', body).forEach(i => { d.pairs[+i.dataset.pl].left = i.value; }); $$('[data-pr]', body).forEach(i => { d.pairs[+i.dataset.pr].right = i.value; }); }
    if (t === 'dragdrop') { $$('[data-cat]', body).forEach(i => { d.categories[+i.dataset.cat] = i.value; }); $$('[data-it]', body).forEach(i => { d.items[+i.dataset.it].text = i.value; }); $$('[data-itc]', body).forEach(s => { d.items[+s.dataset.itc].cat = +s.value; }); }
    if (t === 'order') $$('[data-ord]', body).forEach(i => { d.items[+i.dataset.ord] = i.value; });
    if (t === 'essay') { d.rubric = g('#eRubric').value; d.maxWords = +g('#eMaxW').value || 0; }
  }
  draw();
  $('#eText', body).addEventListener('input', () => { if (q.type === 'fill') { collect(); drawSpecific(); } });
  body.addEventListener('input', (e) => { if (e.target.id === 'eText' && q.type === 'fill') { collect(); drawSpecific(); } });
  $('#edPrev', m.el).onclick = () => { collect(); showPreview(cleaned()); };
  const cleaned = () => {
    const c = JSON.parse(JSON.stringify(q)); const d = c.data;
    if (d.options) d.options = d.options.filter(o => o.text.trim() || o.image);
    if (d.statements) d.statements = d.statements.filter(s => s.text.trim());
    if (d.pairs) d.pairs = d.pairs.filter(p => p.left.trim() && p.right.trim());
    if (c.type === 'order') d.items = d.items.filter(s => s.trim());
    if (c.type === 'dragdrop') d.items = d.items.filter(s => s.text.trim());
    return c;
  };
  $('#edSave', m.el).onclick = async () => {
    collect(); const c = cleaned();
    try {
      const saved = question?.id ? await api(`/api/questions/${question.id}`, { method: 'PUT', body: c }) : await api(`/api/sets/${setId}/questions`, { method: 'POST', body: c });
      toast('Đã lưu câu hỏi', 'ok'); m.close(); onSaved && onSaved(saved);
    } catch (e) { toast(e.message, 'err'); }
  };
}
