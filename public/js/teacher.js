// Trang quản lý của giáo viên: tài khoản, ngân hàng câu hỏi, nhập hàng loạt, tạo phòng, lịch sử và báo cáo
import { $, $$, esc, api, toast, modal, confirmBox, icon, rich, renderMath, TYPE_NAMES, LEVEL_NAMES, fmtTime, copyText } from './common.js';
import { openEditor, showPreview } from './qeditor.js';
import * as B from './shared/football.mjs';

const app = $('#app'); let me = null; let meta = null; let portraits = {};

const TYPE_DESC = { single: 'Chọn 1 trong nhiều phương án', multiple: 'Chọn nhiều phương án đúng', truefalse: 'Một nhận định Đúng/Sai', tfgroup: 'Tình huống + nhiều nhận định Đ/S', short: 'Nhập câu trả lời ngắn', fill: 'Điền vào chỗ trống', match: 'Nối hai cột tương ứng', dragdrop: 'Kéo mục vào đúng nhóm', order: 'Sắp xếp đúng thứ tự', hotspot: 'Chạm đúng vị trí trên hình', media: 'Nghe/xem rồi trả lời', essay: 'Viết bài, giáo viên chấm' };

import('./art.js').then(m => { ['bunny', 'bear', 'cat', 'pup', 'frog', 'panda'].forEach((k, i) => { portraits[i] = m.avatarSvg(k, 120, ['#ff5fa2', '#3fa9f5', '#ffc83d', '#7ee06a', '#a855f7', '#ff7a3d'][i]); }); if (!me) renderAuth(); }).catch(() => {});

async function boot() {
  meta = await api('/api/meta');
  try { me = await api('/api/auth/me'); } catch { me = null; }
  window.addEventListener('hashchange', route);
  route();
}
function setNav(k) { $$('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === k)); }
function route() {
  if (!me) return renderAuth();
  $('#topbar').classList.remove('hidden'); $('#who').textContent = me.name;
  const h = location.hash.slice(1) || 'bo-cau-hoi'; const [page, id] = h.split('/');
  loadActive();
  if (page === 'bo' && id) { setNav('bo'); return renderSet(+id); }
  if (page === 'lich-su') { setNav('lich'); return renderHistory(); }
  if (page === 'bao-cao' && id) { setNav('lich'); return renderReport(+id); }
  if (page === 'tai-khoan') { setNav('tai'); return renderAccount(); }
  setNav('bo'); renderSets();
}
$('#logout').onclick = async () => { await api('/api/auth/logout', { method: 'POST' }); location.hash = ''; location.reload(); };

async function loadActive() {
  try {
    const list = await api('/api/rooms/active');
    $('#activeRooms').innerHTML = list.length ? `<div class="active-banner"><div class="panel"><b>Phòng đang mở:</b>${list.map(r => `<a class="btn sm green" href="/trinh-chieu?code=${r.code}" target="_blank">${icon('play')} ${esc(r.title)} – mã ${r.code} (${r.players} HS)</a>`).join('')}</div></div>` : '';
  } catch { /* ignore */ }
}

// ---------- đăng nhập / đăng ký ----------
function renderAuth(tab = 'login') {
  $('#topbar').classList.add('hidden'); $('#activeRooms').innerHTML = '';
  app.innerHTML = `<div class="auth-wrap">
    <div class="auth-hero"><div class="sc-logo"><span class="l1">SIÊU CÚ SÚT</span><span class="l2">ĐẠI CHIẾN SÂN CỎ TRI THỨC</span></div>
      <div class="heroes">${Object.keys(portraits).map(k => `${portraits[k]}`).join('')}</div>
      <p class="muted">Trò chơi khởi động 5–7 phút: học sinh trả lời câu hỏi rồi tự tay sút penalty vào lưới 6 thủ môn hoạt hình. Trả lời đúng nhận bóng đặc biệt; cuối trận cả lớp cùng thực hiện CÚ SÚT TRI THỨC.</p></div>
    <div class="panel fancy"><div class="tabs"><button data-t="login" class="${tab === 'login' ? 'on' : ''}">Đăng nhập</button><button data-t="reg" class="${tab === 'reg' ? 'on' : ''}">Đăng ký giáo viên</button></div>
      <form id="authForm" class="stack">
        ${tab === 'reg' ? '<div><label class="f">Họ và tên</label><input class="input" name="name" required maxlength="80"></div><div><label class="f">Trường (không bắt buộc)</label><input class="input" name="school" maxlength="120"></div>' : ''}
        <div><label class="f">Email</label><input class="input" name="email" type="email" required autocomplete="email" autocapitalize="off" spellcheck="false"></div>
        <div><label class="f">Mật khẩu</label><div class="pw-wrap"><input class="input" name="password" id="pwIn" type="password" required minlength="6" autocomplete="${tab === 'reg' ? 'new-password' : 'current-password'}" autocapitalize="off" autocorrect="off" spellcheck="false"><button type="button" class="pw-eye" id="pwEye" aria-label="Hiện mật khẩu">Hiện</button></div><small class="muted" id="pwWarn"></small></div>
        <button class="btn gold lg" style="width:100%">${tab === 'reg' ? 'Tạo tài khoản' : 'Đăng nhập'}</button>
        <p class="muted small center">Học sinh không cần tài khoản – chỉ cần mã phòng. <a href="/play">Vào trang học sinh</a></p>
      </form></div></div>`;
  $$('.tabs button').forEach(b => b.onclick = () => renderAuth(b.dataset.t));
  $('#pwEye').onclick = () => { const i = $('#pwIn'); const show = i.type === 'password'; i.type = show ? 'text' : 'password'; $('#pwEye').textContent = show ? 'Ẩn' : 'Hiện'; };
  $('#pwIn').oninput = () => { $('#pwWarn').textContent = /[^\x20-\x7e]/.test($('#pwIn').value) ? 'Mật khẩu đang có chữ có dấu – kiểm tra bàn phím tiếng Việt (Telex/VNI) nếu không cố ý.' : ''; };
  $('#authForm').onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    try { await api(tab === 'reg' ? '/api/auth/register' : '/api/auth/login', { method: 'POST', body: f }); me = await api('/api/auth/me'); toast(tab === 'reg' ? 'Chào mừng thầy cô! Một bộ câu hỏi mẫu đã được tạo.' : 'Đăng nhập thành công', 'ok'); route(); }
    catch (err) { toast(err.message, 'err'); }
  };
}

// ---------- danh sách bộ câu hỏi ----------
let filterState = { q: '', subject: '', grade: '', topic: '' };
async function renderSets() {
  const sets = await api('/api/sets');
  const uniq = (k) => [...new Set(sets.map(s => s[k]).filter(Boolean))].sort();
  app.innerHTML = `<div class="row between"><h1>Ngân hàng câu hỏi</h1><div class="row"><a class="btn ghost" href="/api/import/template">${icon('download')} Tải tệp Excel mẫu</a><button class="btn gold" id="newSet">${icon('plus')} Tạo bộ câu hỏi</button></div></div>
    <div class="filters"><input class="input" id="fQ" placeholder="Tìm theo tên, chủ đề, bài học..." value="${esc(filterState.q)}" style="flex:1">
      ${['subject', 'grade', 'topic'].map(k => `<select class="input" data-f="${k}"><option value="">${{ subject: 'Tất cả môn học', grade: 'Tất cả khối lớp', topic: 'Tất cả chủ đề' }[k]}</option>${uniq(k).map(v => `<option ${filterState[k] === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`).join('')}</div>
    <div class="sets-grid" id="setsGrid"></div>`;
  const draw = () => {
    const f = filterState; const q = f.q.toLowerCase();
    const list = sets.filter(s => (!f.subject || s.subject === f.subject) && (!f.grade || s.grade === f.grade) && (!f.topic || s.topic === f.topic) && (!q || [s.title, s.topic, s.lesson, s.subject, s.description].join(' ').toLowerCase().includes(q)));
    $('#setsGrid').innerHTML = list.map(s => `<div class="panel set-card"><h3>${esc(s.title)}</h3><div class="tags">${s.subject ? `<span class="badge">${esc(s.subject)}</span>` : ''}${s.grade ? `<span class="badge">${esc(s.grade)}</span>` : ''}${s.topic ? `<span class="badge">${esc(s.topic)}</span>` : ''}${s.lesson ? `<span class="badge">${esc(s.lesson)}</span>` : ''}</div>
      <div class="muted small">${s.count} câu hỏi • cập nhật ${fmtTime(s.updated_at)}</div>
      <div class="acts"><button class="btn sm green" data-play="${s.id}" ${s.count ? '' : 'disabled'}>${icon('play')} Tạo phòng chơi</button><a class="btn sm" href="#bo/${s.id}">${icon('edit')} Soạn</a><button class="icon-btn" data-dup="${s.id}" title="Sao chép">${icon('dup')}</button><button class="icon-btn danger" data-del="${s.id}" title="Xóa">${icon('trash')}</button></div></div>`).join('') || '<div class="empty panel">Chưa có bộ câu hỏi nào phù hợp.</div>';
    $$('[data-play]').forEach(b => b.onclick = () => api(`/api/sets/${b.dataset.play}`).then(full => roomSetup(+b.dataset.play, { ...full, count: full.questions.length })).catch(e => toast(e.message, 'err')));
    $$('[data-dup]').forEach(b => b.onclick = async () => { await api(`/api/sets/${b.dataset.dup}/duplicate`, { method: 'POST' }); toast('Đã sao chép bộ câu hỏi', 'ok'); renderSets(); });
    $$('[data-del]').forEach(b => b.onclick = async () => { if (await confirmBox('Xóa bộ câu hỏi này và toàn bộ câu hỏi bên trong? Lịch sử các buổi chơi vẫn được giữ.', 'Xóa')) { await api(`/api/sets/${b.dataset.del}`, { method: 'DELETE' }); toast('Đã xóa', 'ok'); renderSets(); } });
  };
  $('#fQ').oninput = (e) => { filterState.q = e.target.value; draw(); };
  $$('[data-f]').forEach(s => s.onchange = () => { filterState[s.dataset.f] = s.value; draw(); });
  $('#newSet').onclick = () => setMetaDialog(null);
  draw();
}
function setMetaDialog(set) {
  const s = set || {};
  const m = modal(`<header><h2>${set ? 'Thông tin bộ câu hỏi' : 'Tạo bộ câu hỏi mới'}</h2><button class="btn sm ghost" data-close>Đóng</button></header>
    <form id="smf" class="stack"><div><label class="f">Tên bộ câu hỏi *</label><input class="input" name="title" required value="${esc(s.title || '')}"></div>
    <div class="grid2"><div><label class="f">Môn học</label><input class="input" name="subject" list="subjects" value="${esc(s.subject || '')}"></div><div><label class="f">Khối lớp</label><input class="input" name="grade" list="grades" value="${esc(s.grade || '')}"></div>
    <div><label class="f">Chủ đề</label><input class="input" name="topic" value="${esc(s.topic || '')}"></div><div><label class="f">Bài học</label><input class="input" name="lesson" value="${esc(s.lesson || '')}"></div></div>
    <div><label class="f">Mô tả</label><textarea class="input" name="description" rows="2">${esc(s.description || '')}</textarea></div>
    <div class="row" style="justify-content:flex-end"><button class="btn gold">Lưu</button></div></form>
    <datalist id="subjects">${['Toán', 'Ngữ văn', 'Tiếng Anh', 'Khoa học tự nhiên', 'Vật lí', 'Hóa học', 'Sinh học', 'Lịch sử', 'Địa lí', 'Tin học', 'Công nghệ', 'Giáo dục công dân', 'Tự nhiên và Xã hội', 'Tiếng Việt'].map(x => `<option>${x}</option>`).join('')}</datalist>
    <datalist id="grades">${[...Array(12)].map((_, i) => `<option>Lớp ${i + 1}</option>`).join('')}</datalist>`);
  $('#smf', m.el).onsubmit = async (e) => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(e.target));
    try { if (set) { await api(`/api/sets/${set.id}`, { method: 'PUT', body: f }); m.close(); renderSet(set.id); } else { const r = await api('/api/sets', { method: 'POST', body: f }); m.close(); location.hash = `bo/${r.id}`; } toast('Đã lưu', 'ok'); }
    catch (err) { toast(err.message, 'err'); }
  };
}

// ---------- soạn bộ câu hỏi ----------
async function renderSet(id) {
  let set;
  try { set = await api(`/api/sets/${id}`); } catch (e) { toast(e.message, 'err'); location.hash = 'bo-cau-hoi'; return; }
  const qs = set.questions; const byLv = [1, 2, 3].map(l => qs.filter(q => q.level === l).length);
  app.innerHTML = `<div class="row between"><div><a href="#bo-cau-hoi" class="muted">← Ngân hàng câu hỏi</a><h1 style="margin-top:4px">${esc(set.title)}</h1>
      <div class="row small">${[set.subject, set.grade, set.topic, set.lesson].filter(Boolean).map(x => `<span class="badge">${esc(x)}</span>`).join('')}<span class="muted">${qs.length} câu • ${byLv[0]} nhận biết • ${byLv[1]} thông hiểu • ${byLv[2]} vận dụng</span></div></div>
    <div class="row"><button class="btn ghost" id="editMeta">${icon('edit')} Thông tin</button><button class="btn green" id="playSet" ${qs.length ? '' : 'disabled'}>${icon('play')} Tạo phòng chơi</button></div></div>
    <div class="panel" style="margin:14px 0"><div class="row">
      <button class="btn gold" id="addQ">${icon('plus')} Thêm câu hỏi</button>
      <button class="btn blue" id="impFile">${icon('upload')} Nhập Excel / CSV</button>
      <button class="btn blue" id="impWord">${icon('book')} Dán từ Word</button>
      <a class="btn ghost" href="/api/import/template">${icon('download')} Tệp Excel mẫu</a>
      <button class="btn ghost" id="bulkSet">Đặt thời gian/điểm hàng loạt</button>
      <button class="btn ghost" id="practice">${icon('link')} Link tự học</button>
    </div></div>
    <div id="qList">${qs.length ? '' : '<div class="empty panel">Bộ câu hỏi chưa có câu nào. Bấm "Thêm câu hỏi" hoặc nhập từ Excel/Word.</div>'}</div>`;
  const list = $('#qList');
  list.innerHTML += qs.map((q, i) => `<div class="q-row" draggable="true" data-id="${q.id}"><span class="num" title="Kéo để đổi thứ tự">${i + 1}</span><div class="body"><div class="txt rich">${rich(q.type === 'fill' ? String(q.data.text || '').replace(/\[([^\]]+)\]/g, (m, a) => `[${a.split('|')[0].trim()}]`) : q.data.text || '', { inline: true })}</div>
      <div class="row small" style="gap:6px;margin-top:4px"><span class="badge l${q.level}">${LEVEL_NAMES[q.level]}</span><span class="badge">${TYPE_NAMES[q.type]}</span><span class="muted">${q.time_limit} giây • ${q.points} điểm${q.data.media ? ' • có ' + { image: 'hình ảnh', audio: 'âm thanh', video: 'video' }[q.data.media.type] : ''}</span></div></div>
      <div class="acts"><button class="icon-btn" data-up="${i}" title="Lên">${icon('up')}</button><button class="icon-btn" data-dn="${i}" title="Xuống">${icon('down')}</button><button class="icon-btn" data-pv="${i}" title="Xem trước">${icon('eye')}</button><button class="icon-btn" data-ed="${i}" title="Sửa">${icon('edit')}</button><button class="icon-btn" data-cp="${q.id}" title="Sao chép">${icon('dup')}</button><button class="icon-btn danger" data-rm="${q.id}" title="Xóa">${icon('trash')}</button></div></div>`).join('');
  renderMath(list);
  const saveOrder = async (ids) => { await api(`/api/sets/${id}/order`, { method: 'PUT', body: { ids } }); renderSet(id); };
  const ids = qs.map(q => q.id);
  $$('[data-up]').forEach(b => b.onclick = () => { const i = +b.dataset.up; if (i > 0) { [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; saveOrder(ids); } });
  $$('[data-dn]').forEach(b => b.onclick = () => { const i = +b.dataset.dn; if (i < ids.length - 1) { [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]]; saveOrder(ids); } });
  let dragId = null;
  $$('.q-row').forEach(r => {
    r.ondragstart = () => { dragId = +r.dataset.id; };
    r.ondragover = (e) => { e.preventDefault(); r.classList.add('drag-over'); };
    r.ondragleave = () => r.classList.remove('drag-over');
    r.ondrop = (e) => { e.preventDefault(); r.classList.remove('drag-over'); const to = ids.indexOf(+r.dataset.id); const from = ids.indexOf(dragId); if (from < 0 || from === to) return; ids.splice(from, 1); ids.splice(to, 0, dragId); saveOrder(ids); };
  });
  $$('[data-pv]').forEach(b => b.onclick = () => showPreview(qs[+b.dataset.pv]));
  $$('[data-ed]').forEach(b => b.onclick = () => openEditor({ question: qs[+b.dataset.ed], setId: id, onSaved: () => renderSet(id) }));
  $$('[data-cp]').forEach(b => b.onclick = async () => { await api(`/api/questions/${b.dataset.cp}/duplicate`, { method: 'POST' }); toast('Đã sao chép câu hỏi', 'ok'); renderSet(id); });
  $$('[data-rm]').forEach(b => b.onclick = async () => { if (await confirmBox('Xóa câu hỏi này?', 'Xóa')) { await api(`/api/questions/${b.dataset.rm}`, { method: 'DELETE' }); renderSet(id); } });
  $('#editMeta').onclick = () => setMetaDialog(set);
  $('#playSet').onclick = () => roomSetup(id, { ...set, count: qs.length, questions: qs });
  $('#addQ').onclick = () => {
    const m = modal(`<header><h2>Chọn dạng câu hỏi</h2><button class="btn sm ghost" data-close>Đóng</button></header><div class="type-grid">${Object.entries(TYPE_NAMES).map(([k, v]) => `<button data-t="${k}">${v}<small>${TYPE_DESC[k]}</small></button>`).join('')}</div>`, { wide: true });
    $$('[data-t]', m.el).forEach(b => b.onclick = () => { m.close(); openEditor({ setId: id, question: null, onSaved: () => renderSet(id) }); setTimeout(() => { const sel = $('#eType'); if (sel) { sel.value = b.dataset.t; sel.dispatchEvent(new Event('change')); } }, 30); });
  };
  $('#impFile').onclick = () => importDialog(id, 'file');
  $('#impWord').onclick = () => importDialog(id, 'word');
  $('#bulkSet').onclick = () => {
    const m = modal(`<header><h2>Áp dụng cho tất cả câu hỏi</h2><button class="btn sm ghost" data-close>Đóng</button></header><div class="grid2"><div><label class="f">Thời gian (giây) – để trống nếu giữ nguyên</label><input class="input" id="bT" type="number" min="5"></div><div><label class="f">Điểm mỗi câu – để trống nếu giữ nguyên</label><input class="input" id="bP" type="number" min="0"></div></div><div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn gold" id="bOk">Áp dụng</button></div>`);
    $('#bOk', m.el).onclick = async () => { await api(`/api/sets/${id}/bulk-update`, { method: 'POST', body: { time_limit: $('#bT', m.el).value, points: $('#bP', m.el).value } }); m.close(); toast('Đã cập nhật', 'ok'); renderSet(id); };
  };
  $('#practice').onclick = async () => {
    const enabled = !!set.practice_enabled;
    const m = modal(`<header><h2>Chế độ tự học</h2><button class="btn sm ghost" data-close>Đóng</button></header><p>Học sinh luyện tập theo tốc độ riêng, xem lời giải thích ngay sau mỗi câu và luyện lại những câu trả lời sai.</p>
      <label class="check"><input type="checkbox" id="pEn" ${enabled ? 'checked' : ''}> Bật link tự học cho bộ câu hỏi này</label><div id="pLink" style="margin-top:10px"></div><h3 style="margin-top:14px">Lượt tự học gần đây</h3><div id="pAtt" class="scroll" style="max-height:240px"></div>`);
    const show = async (en) => {
      const r = await api(`/api/sets/${id}/practice`, { method: 'POST', body: { enabled: en } }); set.practice_enabled = en ? 1 : 0;
      $('#pLink', m.el).innerHTML = en ? `<div class="row"><input class="input" readonly value="${esc(r.url)}" style="flex:1"><button class="btn sm gold" id="pCopy">Sao chép</button></div>` : '<p class="muted">Link đang tắt.</p>';
      const c = $('#pCopy', m.el); if (c) c.onclick = () => copyText(r.url).then(() => toast('Đã sao chép', 'ok'));
    };
    $('#pEn', m.el).onchange = (e) => show(e.target.checked);
    if (enabled) show(true);
    const att = await api(`/api/sets/${id}/practice-attempts`);
    $('#pAtt', m.el).innerHTML = att.length ? `<table class="tbl"><tr><th>Học sinh</th><th>Đúng</th><th>Điểm</th><th>Thời gian</th></tr>${att.map(a => `<tr><td>${esc(a.name)} ${a.student_code ? `<small class="muted">${esc(a.student_code)}</small>` : ''}</td><td>${a.correct}/${a.total}</td><td>${Math.round(a.knowledge)}</td><td>${fmtTime(a.created_at)}</td></tr>`).join('')}</table>` : '<p class="muted">Chưa có lượt tự học.</p>';
  };
}

function importDialog(setId, mode) {
  const m = modal(`<header><h2>${mode === 'file' ? 'Nhập câu hỏi từ Excel / CSV' : 'Dán nội dung từ Word'}</h2><button class="btn sm ghost" data-close>Đóng</button></header>
    ${mode === 'file' ? `<p class="muted">Dùng <a href="/api/import/template">tệp Excel mẫu</a> (có trang hướng dẫn cho từng dạng câu hỏi). Hỗ trợ .xlsx, .xls, .csv (UTF-8), .ods.</p><label class="btn blue">${icon('upload')} Chọn tệp<input type="file" id="impF" accept=".xlsx,.xls,.csv,.ods,.txt" hidden></label>`
      : `<p class="muted small">Mỗi câu bắt đầu bằng <b>Câu 1:</b>, <b>Câu 2:</b>... Phương án viết <b>A.</b> <b>B.</b>... Đánh dấu đáp án bằng dòng <b>Đáp án: B</b> (nhiều đáp án: <b>Đáp án: A,C</b>; tình huống Đ/S: <b>Đáp án: Đ,S,Đ,S</b>) hoặc dấu <b>*</b> trước phương án đúng. Có thể thêm <b>Giải thích:</b> và <b>Mức độ: Thông hiểu</b>. Câu điền khuyết đặt đáp án trong [ngoặc vuông]; câu không có phương án và đáp án sẽ là tự luận.</p>
      <textarea class="input" id="impT" rows="10" placeholder="Câu 1: Thủ đô của Việt Nam là?\nA. Huế\nB. Hà Nội\nC. Đà Nẵng\nD. Cần Thơ\nĐáp án: B\nGiải thích: Hà Nội là thủ đô.\nMức độ: Nhận biết\n\nCâu 2: Nước sôi ở 100°C.\nĐáp án: Đúng"></textarea><div class="row" style="justify-content:space-between;margin-top:8px"><label class="btn ghost">${icon('upload')} Hoặc chọn tệp Word (.docx)<input type="file" id="impF" accept=".docx,.txt" hidden></label><button class="btn blue" id="impParse">Phân tích</button></div>`}
    <div id="impRes" style="margin-top:12px"></div>`, { wide: true });
  const showRes = (r) => {
    $('#impRes', m.el).innerHTML = `${r.errors.length ? `<div class="panel" style="border-color:var(--red)"><b>Có ${r.errors.length} lỗi:</b><ul>${r.errors.slice(0, 30).map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}
      <h3>Xem trước: ${r.questions.length} câu hợp lệ</h3><div class="scroll" style="max-height:300px">${r.questions.map((q, i) => `<div class="q-row"><span class="num">${i + 1}</span><div class="body"><div class="txt">${esc(q.data.text)}</div><div class="row small"><span class="badge l${q.level}">${LEVEL_NAMES[q.level]}</span><span class="badge">${TYPE_NAMES[q.type]}</span></div></div><button class="icon-btn" data-pvi="${i}">${icon('eye')}</button></div>`).join('')}</div>
      ${r.questions.length ? `<div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn gold" id="impSave">Thêm ${r.questions.length} câu vào bộ</button></div>` : ''}`;
    $$('[data-pvi]', m.el).forEach(b => b.onclick = () => showPreview(r.questions[+b.dataset.pvi]));
    const s = $('#impSave', m.el); if (s) s.onclick = async () => { try { const x = await api(`/api/sets/${setId}/questions/bulk`, { method: 'POST', body: { questions: r.questions } }); toast(`Đã thêm ${x.added} câu hỏi`, 'ok'); m.close(); renderSet(setId); } catch (e) { toast(e.message, 'err'); } };
  };
  $('#impF', m.el).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; const fd = new FormData(); fd.append('file', f); try { showRes(await api('/api/import/parse', { method: 'POST', body: fd })); } catch (err) { toast(err.message, 'err'); } };
  if (mode !== 'file') $('#impParse', m.el).onclick = async () => { try { showRes(await api('/api/import/parse', { method: 'POST', body: { text: $('#impT', m.el).value } })); } catch (err) { toast(err.message, 'err'); } };
}

// ---------- tạo phòng ----------
function roomSetup(setId, set) {
  const d = meta.defaults; const total = set?.count || 0; const T = meta.timing || {};
  const sw = (k, label, desc = '') => `<div class="opt-line"><div><b>${label}</b>${desc ? `<div class="muted small">${desc}</div>` : ''}</div><label class="switch"><input type="checkbox" data-s="${k}" ${d[k] ? 'checked' : ''}><span></span></label></div>`;
  const num = (k, label, desc, min, max, step = 1) => `<div class="opt-line"><div><b>${label}</b><div class="muted small">${desc}</div></div><input class="input" type="number" data-n="${k}" value="${d[k]}" min="${min}" max="${max}" step="${step}" style="width:100px"></div>`;
  let m = null;
  m = modal(`<header><h2>Tạo phòng: ${esc(set?.title || '')}</h2><button class="btn sm ghost" data-close>Đóng</button></header>
    <div class="room-setup">
      <div class="muted small">Bộ câu hỏi có <b>${total}</b> câu. Mỗi vòng: trả lời câu hỏi → xem đáp án → cả lớp cùng sút penalty. Trả lời đúng nhận bóng đặc biệt; trả lời sai vẫn được sút bằng bóng thường; bàn thắng không cộng, không trừ điểm kiến thức; không ai bị loại.</div>
      <label class="f">Thời lượng buổi chơi</label><div class="mode-cards four" id="minPick">
        ${[5, 6, 7].map(n => `<label><input type="radio" name="minutes" value="${n}" ${d.minutes === n ? 'checked' : ''}><b>${n} phút</b><span class="muted small">Gợi ý ${suggest(n)} câu hỏi</span></label>`).join('')}
        <label><input type="radio" name="minutes" value="custom"><b>Tùy chỉnh</b><span class="muted small"><input class="input" type="number" id="minCustom" min="2" max="30" value="10" style="width:80px"> phút</span></label></div>
      ${num('questionCount', 'Số câu hỏi (= số lượt sút)', 'Mặc định 6 câu cho 6 phút – mỗi vòng gặp một thủ môn khác nhau. Câu hỏi ngắn giúp trận đấu sôi động hơn.', 1, 10)}
      ${num('answerSec', 'Thời gian trả lời mỗi câu (giây)', 'Mặc định 25 giây; có thể đặt riêng từng câu trong bộ câu hỏi', 10, 120)}
      ${num('shootSec', 'Thời gian sút mỗi vòng (giây)', 'Mặc định 10 giây – hết giờ máy sẽ sút tự động giúp bạn chưa sút', 6, 30)}
      <div class="opt-line"><div><b>Hình thức thi đấu</b><div class="muted small">Theo đội: điểm đội tính trung bình mỗi thành viên nên đội đông hay ít người đều công bằng.</div></div><select class="input" data-v="teams" style="width:200px"><option value="0">Cá nhân</option><option value="2">2 đội</option><option value="3">3 đội</option><option value="4">4 đội</option></select></div>
      <div class="opt-line" id="tmLine"><div><b>Cách chia đội</b><div class="muted small">Tự động: chia đều khi học sinh vào phòng. Thủ công: thầy cô chuyển đội trên màn hình phòng chờ.</div></div><select class="input" data-v="teamMode" style="width:200px"><option value="auto">Tự động chia đều</option><option value="manual">Thầy cô tự chia</option></select></div>
      ${num('goalTarget', 'Mục tiêu kiến thức của lớp (%)', 'Cả lớp trả lời đúng từ mức này trở lên sẽ mở khóa CÚ SÚT TRI THỨC trong loạt sút quyết định. Mặc định 60%.', 0, 100, 5)}
      <div class="panel warn-box" id="estBox"></div>
      <div class="opt-line"><div><b>Tên lớp trên màn chiến thắng</b><div class="muted small">Ví dụ 7A → bảng điện tử sân vận động hiện “LỚP 7A”. Để trống nếu không muốn hiện.</div></div><input class="input" data-t="className" maxlength="20" placeholder="7A" style="width:120px"></div>
      ${sw('speedBonus', 'Điểm thưởng tốc độ', 'Tối đa +20% điểm câu, chỉ khi trả lời đúng hoàn toàn')}
      ${sw('showLeaderboard', 'Hiển thị bảng xếp hạng', 'Chỉ hiện nhóm dẫn đầu (sau mỗi vòng), không bao giờ nêu tên học sinh điểm thấp')}
      ${sw('shuffleQuestions', 'Xáo trộn thứ tự câu hỏi')}
      ${sw('shuffleOptions', 'Xáo trộn phương án trả lời')}
      ${sw('showExplanation', 'Hiện lời giải thích sau mỗi câu')}
      ${sw('requireStudentCode', 'Bắt buộc nhập mã học sinh')}
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn gold lg" id="mkRoom">${icon('play')} Tạo phòng & mở màn hình trình chiếu</button></div></div>`, { wide: true });
  function suggest(min) { const a = +(m?.el && $('[data-n=answerSec]', m.el)?.value) || d.answerSec, s = +(m?.el && $('[data-n=shootSec]', m.el)?.value) || d.shootSec; return Math.min(total || 99, B.suggestCount(min, a, s)); }
  const minutes = () => { const v = $$('[name=minutes]', m.el).find(r => r.checked)?.value; return v === 'custom' ? +$('#minCustom', m.el).value || 6 : +v; };
  const est = () => {
    const n = +$('[data-n=questionCount]', m.el).value || 1, a = +$('[data-n=answerSec]', m.el).value, s = +$('[data-n=shootSec]', m.el).value;
    const picked = (set?.questions || []).slice(0, n); const slow = picked.filter(q => B.SLOW_TYPES[q.type]).length;
    const sec = B.estimateSec(Math.min(n, total || n), a, s); const min = minutes();
    const warn = [];
    if (n > total) warn.push(`Bộ câu hỏi chỉ có ${total} câu – sẽ dùng ${total} câu.`);
    if (sec > min * 60 + 40) warn.push(`Với ${n} câu, buổi chơi dài khoảng ${Math.round(sec / 60)} phút, vượt ${min} phút. Nên giảm còn ${suggest(min)} câu hoặc giảm thời gian trả lời.`);
    if (slow) warn.push(`${slow} câu thuộc dạng cần nhiều thời gian (tự luận, sắp xếp, nối cặp, kéo thả, đúng/sai nhiều ý). Trò chơi khởi động hợp nhất với câu trắc nghiệm, đúng/sai, trả lời ngắn.`);
    $('#estBox', m.el).innerHTML = `<b>Dự kiến: khoảng ${Math.round(sec / 60 * 10) / 10} phút</b> (${n} câu × (trả lời tối đa ${a}s + đáp án ${B.DEFAULTS.revealSec}s + sút ${s}s + tỉ số ${B.DEFAULTS.scoreSec}s) + khai cuộc, loạt sút quyết định khoảng 30 giây và vinh danh; thường ngắn hơn vì cả lớp trả lời và sút xong sớm)${warn.length ? warn.map(w => `<div class="warn">⚠ ${esc(w)}</div>`).join('') : '<div class="ok-t">✓ Phù hợp với thời lượng đã chọn</div>'}`;
  };
  $$('[name=minutes]', m.el).forEach(r => r.onchange = () => { if (r.checked && r.value !== 'custom') $('[data-n=questionCount]', m.el).value = suggest(+r.value); else $('[data-n=questionCount]', m.el).value = suggest(minutes()); est(); });
  $('#minCustom', m.el).oninput = () => { $$('[name=minutes]', m.el).find(r => r.value === 'custom').checked = true; $('[data-n=questionCount]', m.el).value = suggest(minutes()); est(); };
  $$('[data-n]', m.el).forEach(i => i.addEventListener('input', est));
  if (total && total < d.questionCount) $('[data-n=questionCount]', m.el).value = total;
  $('[data-t=className]', m.el).value = localStorage.getItem('sc_class') || '';
  $('[data-v=teams]', m.el).value = localStorage.getItem('sc_teams') || String(d.teams || 0);
  const tmSync = () => { $('#tmLine', m.el).classList.toggle('hidden', $('[data-v=teams]', m.el).value === '0'); }; $('[data-v=teams]', m.el).onchange = tmSync; tmSync();
  est();
  $('#mkRoom', m.el).onclick = async () => {
    const settings = { minutes: minutes() };
    $$('[data-s]', m.el).forEach(c => { settings[c.dataset.s] = c.checked; });
    $$('[data-n]', m.el).forEach(c => { settings[c.dataset.n] = +c.value; });
    $$('[data-t]', m.el).forEach(c => { settings[c.dataset.t] = c.value.trim(); }); localStorage.setItem('sc_class', settings.className || '');
    settings.teams = +$('[data-v=teams]', m.el).value; settings.teamMode = $('[data-v=teamMode]', m.el).value; localStorage.setItem('sc_teams', String(settings.teams));
    const w = window.open('about:blank', '_blank');
    try { const r = await api('/api/rooms', { method: 'POST', body: { setId, settings } }); m.close(); const url = `/trinh-chieu?code=${r.code}`; if (w) w.location = url; else location.href = url; toast(`Đã tạo phòng ${r.code}`, 'ok'); loadActive(); }
    catch (e) { w?.close(); toast(e.message, 'err'); }
  };
}

// ---------- lịch sử ----------
async function renderHistory() {
  const list = await api('/api/sessions');
  app.innerHTML = `<h1>Lịch sử các buổi tổ chức</h1><div class="panel scroll"><table class="tbl"><tr><th>Thời gian</th><th>Bộ câu hỏi</th><th>Mã phòng</th><th>Học sinh</th><th>Trạng thái</th><th></th></tr>
    ${list.map(s => `<tr><td>${fmtTime(s.created_at)}</td><td>${esc(s.set_title)}</td><td>${s.code}</td><td>${s.players}</td><td>${s.live ? '<span class="badge l1">Đang mở</span>' : s.status === 'ended' ? (s.boss_defeated ? '<span class="badge gold">Cú sút tri thức</span>' : '<span class="badge">Đã kết thúc</span>') : '<span class="badge">Chưa hoàn tất</span>'}</td>
      <td class="row" style="gap:4px;flex-wrap:nowrap">${s.live ? `<a class="btn sm green" href="/trinh-chieu?code=${s.code}" target="_blank">Trình chiếu</a>` : ''}${s.status === 'ended' ? `<a class="btn sm gold" href="/tran-dau?id=${s.id}" target="_blank">${icon('play')} Xem lại trận</a>` : ''}<a class="btn sm" href="#bao-cao/${s.id}">${icon('report')} Báo cáo</a><button class="icon-btn danger" data-del="${s.id}">${icon('trash')}</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">Chưa có buổi chơi nào.</td></tr>'}</table></div>`;
  $$('[data-del]').forEach(b => b.onclick = async () => { if (await confirmBox('Xóa vĩnh viễn buổi chơi và kết quả?', 'Xóa')) { await api(`/api/sessions/${b.dataset.del}`, { method: 'DELETE' }); renderHistory(); } });
}

// ---------- báo cáo ----------
async function renderReport(id) {
  let r; try { r = await api(`/api/sessions/${id}/report`); } catch (e) { toast(e.message, 'err'); return; }
  const s = r.summary;
  // phân bố điểm theo khoảng 10%
  const bins = Array(10).fill(0); r.players.forEach(p => { const k = s.maxKnowledge ? Math.min(9, Math.floor(p.knowledge / s.maxKnowledge * 10)) : 0; bins[k]++; }); const bmax = Math.max(1, ...bins);
  app.innerHTML = `<div class="row between"><div><a href="#lich-su" class="muted">← Lịch sử</a><h1 style="margin-top:4px">Báo cáo: ${esc(r.session.title)}</h1><div class="muted">${fmtTime(r.session.started_at || r.session.created_at)} • mã ${r.session.code}</div></div>
    <div class="row"><a class="btn sm green" href="/api/sessions/${id}/export.xlsx">${icon('download')} Excel</a><a class="btn sm blue" href="/api/sessions/${id}/export.csv">${icon('download')} CSV</a><a class="btn sm red" href="/api/sessions/${id}/export.pdf">${icon('download')} PDF</a></div></div>
    <div class="tiles"><div class="panel tile"><b>${s.players}</b>học sinh</div><div class="panel tile"><b>${s.questions}</b>câu hỏi</div><div class="panel tile"><b>${s.accuracy}%</b>tỉ lệ chính xác</div><div class="panel tile"><b>${s.avgKnowledge}</b>điểm TB / ${s.maxKnowledge}</div><div class="panel tile"><b>${s.avgTime}s</b>thời gian TB</div></div>
    <div class="grid2"><div class="panel"><h3>Phân bố điểm kiến thức của lớp</h3><div class="chart-bars">${bins.map((v, i) => `<div class="c"><b>${v || ''}</b><i style="height:${v / bmax * 140}px"></i><span>${i * 10}-${i * 10 + 10}%</span></div>`).join('')}</div></div>
      <div class="panel"><h3>Theo mức độ nhận thức</h3>${r.levels.map(l => `<div class="hbar"><span class="l">${l.name} <small class="muted">(${l.questions} câu)</small></span><span class="b"><i style="width:${l.rate}%;background:${['#3ddc84', '#4fb6ff', '#ff9f43'][l.level - 1]}"></i></span><b>${l.rate}%</b></div>`).join('')}
      ${r.hardest.length ? `<h3 style="margin-top:14px">Câu hỏi cần ôn lại</h3>${r.hardest.map(q => `<div class="small">• <b>Câu ${q.number}</b> (${q.rate}% đúng): <span class="rich">${rich(q.text.slice(0, 160), { inline: true })}</span></div>`).join('')}` : ''}</div></div>
    <div class="panel scroll" style="margin-top:14px"><h3>Kết quả từng học sinh</h3><table class="tbl"><tr><th>#</th><th>Họ tên</th><th>Mã HS</th><th>Cầu thủ</th>${(r.match?.teams || []).some(t => t.members) ? '<th>Đội</th>' : ''}<th>Điểm KT</th><th>Đúng</th><th>Sai</th><th>Bỏ trống</th><th>Chính xác</th><th>TG TB</th><th>Chuỗi đúng</th></tr>
      ${r.players.map(p => `<tr><td>${p.rank}</td><td>${esc(p.name)}${p.pendingEssays ? ` <span class="badge l3">${p.pendingEssays} bài chờ chấm</span>` : ''}</td><td>${esc(p.studentCode)}</td><td>${esc(p.avatarName || '')}</td>${(r.match?.teams || []).some(t => t.members) ? `<td>${esc(p.teamName || '')}</td>` : ''}<td><b>${p.knowledge}</b></td><td>${p.correct}</td><td>${p.wrong}</td><td>${p.unanswered}</td><td>${p.accuracy}%</td><td>${p.avgTime}s</td><td>${p.bestStreak}</td></tr>`).join('')}</table></div>
    ${matchHtml(r, id)}
    <div class="panel scroll" style="margin-top:14px"><h3>Thống kê theo câu hỏi</h3><table class="tbl"><tr><th>Câu</th><th>Nội dung</th><th>Dạng</th><th>Mức độ</th><th>Đáp án đúng</th><th>Trả lời</th><th>Tỉ lệ đúng</th><th>Điểm TB</th><th>TG TB</th></tr>
      ${r.questions.map(q => `<tr><td>${q.number}</td><td class="rich">${rich(q.text.slice(0, 200), { inline: true })}</td><td>${esc(q.typeName)}</td><td>${q.levelName}</td><td>${esc(q.answerText.slice(0, 120))}</td><td>${q.answered}</td><td><div class="hbar" style="margin:0"><span class="b" style="width:70px"><i style="width:${q.rate}%;background:${q.rate >= 70 ? '#3ddc84' : q.rate >= 40 ? '#ffd36b' : '#ff6b7a'}"></i></span>${q.rate}%</div></td><td>${q.avgScore}%</td><td>${q.avgTime}s</td></tr>`).join('')}</table></div>
    ${r.essays.length ? `<div class="panel" style="margin-top:14px"><h3>Chấm bài tự luận</h3>${r.essays.map(e => `<div class="q-row"><div class="body"><div class="small muted">Câu ${e.qNumber} • ${esc(e.player)} ${e.graded ? '<span class="badge l1">Đã chấm</span>' : '<span class="badge l3">Chờ chấm</span>'}</div><div><b>${esc(e.question)}</b></div>${e.rubric ? `<div class="small muted">Tiêu chí: ${esc(e.rubric)}</div>` : ''}<div class="panel" style="margin:6px 0;white-space:pre-wrap">${esc(e.answer)}</div>
      <div class="row"><label class="f" style="margin:0">Điểm (tối đa ${e.maxPoints})</label><input class="input" type="number" min="0" max="${e.maxPoints}" value="${e.graded ? e.points : ''}" data-gp="${e.answerId}" style="width:100px"><input class="input" placeholder="Nhận xét" value="${esc(e.comment || '')}" data-gc="${e.answerId}" style="flex:1"><button class="btn sm gold" data-g="${e.answerId}">Lưu điểm</button></div></div></div>`).join('')}</div>` : ''}`;
  renderMath(app);
  $$('[data-g]').forEach(b => b.onclick = async () => { const aid = b.dataset.g; try { await api(`/api/answers/${aid}/grade`, { method: 'POST', body: { points: $(`[data-gp="${aid}"]`).value, comment: $(`[data-gc="${aid}"]`).value } }); toast('Đã lưu điểm', 'ok'); renderReport(id); } catch (e) { toast(e.message, 'err'); } });
}

// phần thể thao của báo cáo: các vòng sút, đội, từng học sinh (tách riêng điểm kiến thức)
function matchHtml(r, id) {
  const mt = r.match || { rounds: [], teams: [] }; const O = mt.outcomes || {}; const f = mt.final;
  const teams = (mt.teams || []).filter(t => t.members);
  return `<div class="panel scroll" style="margin-top:14px"><div class="row between"><h3>Trận đấu &amp; bàn thắng <small class="muted">(điểm thể thao tách riêng, không cộng, không trừ điểm kiến thức)</small></h3>${mt.rounds.length ? `<a class="btn sm gold" href="/tran-dau?id=${id}" target="_blank">${icon('play')} Xem lại trận đấu</a>` : ''}</div>
    <div class="tiles"><div class="panel tile"><b>${mt.goals}</b>bàn thắng</div><div class="panel tile"><b>${mt.shots}</b>cú sút</div><div class="panel tile"><b>${mt.shots ? Math.round(mt.goals / mt.shots * 100) : 0}%</b>tỉ lệ vào lưới</div><div class="panel tile"><b>${f ? (f.super ? 'Đã mở' : 'Chưa mở') : '-'}</b>Cú sút tri thức${f ? ` (${f.accuracy}% / ${f.target}%)` : ''}</div></div>
    ${teams.length ? `<h3>Kết quả theo đội <small class="muted">(trung bình mỗi thành viên)</small></h3><table class="tbl"><tr><th>Đội</th><th>Thành viên</th><th>Điểm KT trung bình</th><th>Bàn thắng</th><th>Bàn TB / bạn</th></tr>${teams.map(t => `<tr><td><b style="color:${t.color}">${esc(t.name)}</b></td><td>${t.members}</td><td>${t.knowledgeAvg}</td><td>${t.goals}</td><td>${t.goalsAvg}</td></tr>`).join('')}</table>` : ''}
    <h3 style="margin-top:10px">Các vòng sút</h3><table class="tbl"><tr><th>Vòng</th><th>Thủ môn</th><th>Tình huống</th><th>Cú sút</th><th>Vào lưới</th><th>Bị cản</th><th>Cột / xà</th><th>Ra ngoài</th><th>Cú sút tiêu biểu</th></tr>${mt.rounds.map(x => `<tr><td>${x.round}</td><td>${esc(x.keeperName || '')}</td><td>${esc(x.eventName || '')}</td><td>${x.shots}</td><td><b>${x.goal}</b></td><td>${x.save}</td><td>${(x.post || 0) + (x.bar || 0)}</td><td>${(x.miss || 0) + (x.duck || 0)}</td><td class="small">${esc(x.highlightText || '')}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">Chưa có vòng sút nào.</td></tr>'}
    ${f && f.shots != null ? `<tr><td>Quyết định</td><td>${esc(B.GIANT.name)}</td><td>${f.super ? 'Cú sút tri thức' : ''}</td><td>${f.shots}</td><td><b>${f.goal}</b></td><td>${f.save}</td><td>${(f.post || 0) + (f.bar || 0)}</td><td>${(f.miss || 0) + (f.duck || 0)}</td><td class="small"></td></tr>` : ''}</table>
    <h3 style="margin-top:10px">Bàn thắng của từng học sinh</h3><table class="tbl"><tr><th>Họ tên</th>${teams.length ? '<th>Đội</th>' : ''}<th>Cú sút</th><th>Bàn thắng</th><th>Bóng đặc biệt ghi bàn</th><th>Điểm thể thao</th><th>Chi tiết</th></tr>${r.players.slice().sort((a, b) => b.goals - a.goals || b.sport - a.sport).map(p => `<tr><td>${esc(p.name)}</td>${teams.length ? `<td>${esc(p.teamName || '')}</td>` : ''}<td>${p.shots}</td><td><b>${p.goals}</b></td><td>${p.specialGoals}</td><td>${p.sport}</td><td class="small">${[...(p.shotList || []), ...(p.finalShot ? [{ ...p.finalShot, r: 'QĐ' }] : [])].map(x => `<span title="${esc(B.CELL_NAMES[x.aim] || '')}, lực ${Math.round((x.power || 0) * 100)}%">${x.r}: ${esc(O[x.outcome] || x.outcome)}</span>`).join(' · ')}</td></tr>`).join('')}</table></div>`;
}

// ---------- tài khoản ----------
function renderAccount() {
  app.innerHTML = `<h1>Tài khoản giáo viên</h1><div class="grid2"><form class="panel stack" id="pf"><h3>Thông tin</h3><div><label class="f">Email</label><input class="input" value="${esc(me.email)}" disabled></div><div><label class="f">Họ tên</label><input class="input" name="name" value="${esc(me.name)}"></div><div><label class="f">Trường</label><input class="input" name="school" value="${esc(me.school || '')}"></div><button class="btn gold">Lưu thông tin</button></form>
    <form class="panel stack" id="pw"><h3>Đổi mật khẩu</h3><div><label class="f">Mật khẩu hiện tại</label><input class="input" type="password" name="password" required></div><div><label class="f">Mật khẩu mới</label><input class="input" type="password" name="newPassword" minlength="6" required></div><button class="btn blue">Đổi mật khẩu</button></form></div>
    <div class="panel" style="margin-top:14px"><h3>Bảo vệ thông tin học sinh</h3><p class="muted">Học sinh không cần tài khoản. Hệ thống chỉ lưu họ tên, mã học sinh (nếu có) và kết quả trả lời; chỉ giáo viên tạo phòng mới xem được báo cáo. Thầy cô có thể xóa vĩnh viễn một buổi chơi trong mục Lịch sử.</p></div>`;
  $('#pf').onsubmit = async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); try { await api('/api/auth/me', { method: 'PUT', body: f }); me = await api('/api/auth/me'); toast('Đã lưu', 'ok'); route(); } catch (err) { toast(err.message, 'err'); } };
  $('#pw').onsubmit = async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); try { await api('/api/auth/me', { method: 'PUT', body: f }); toast('Đã đổi mật khẩu', 'ok'); e.target.reset(); } catch (err) { toast(err.message, 'err'); } };
}

boot();
