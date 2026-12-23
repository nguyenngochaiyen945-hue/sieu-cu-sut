// Giao diện trả lời cho 12 dạng câu hỏi (chạm, nhấn, kéo thả, nhập văn bản) + hiển thị đáp án khi công bố
import { esc, rich, renderMath, mediaHtml, icon } from './common.js';
import { sfx } from './audio.js';

const L = (i) => String.fromCharCode(65 + i);
const TAG_COLORS = ['#ffd36b', '#7fd4ff', '#8dffb8', '#ff9cf0', '#ffb27a', '#c9b3ff', '#fff59a', '#9affea'];

// kéo thả bằng con trỏ (chuột + cảm ứng)
function makeDraggable(el, { onDrop, onStart }) {
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const startX = e.clientX, startY = e.clientY; let ghost = null; let over = null;
    const move = (ev) => {
      if (!ghost && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 8) {
        ghost = el.cloneNode(true); ghost.classList.add('dragging'); ghost.style.width = el.offsetWidth + 'px'; document.body.appendChild(ghost); onStart && onStart();
      }
      if (ghost) {
        ev.preventDefault(); ghost.style.left = ev.clientX - el.offsetWidth / 2 + 'px'; ghost.style.top = ev.clientY - 20 + 'px';
        const t = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-drop]');
        if (over !== t) { over?.classList.remove('over'); over = t; over?.classList.add('over'); }
      }
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      if (ghost) { ghost.remove(); over?.classList.remove('over'); onDrop(over, ev); }
    };
    window.addEventListener('pointermove', move, { passive: false }); window.addEventListener('pointerup', up);
  });
}

export function questionHeader(q) {
  // điền khuyết: câu văn kèm ô trống đã nằm trong phần trả lời, tiêu đề chỉ ghi hướng dẫn
  if (q.type === 'fill') return `<div class="q-text">Điền vào chỗ trống</div>${mediaHtml(q.media)}`;
  return `<div class="q-text rich">${rich(q.text || '')}</div>${mediaHtml(q.media)}`;
}

export function renderAnswerUI(box, q, { onChange = () => {} } = {}) {
  let state; let locked = false;
  const changed = () => { onChange(api.isComplete()); };
  const api = { getAnswer: () => state, isComplete: () => true, lock() { locked = true; box.classList.add('locked'); }, reveal() {} };
  box.innerHTML = '';
  const wrap = document.createElement('div'); wrap.className = 'answer-ui'; box.appendChild(wrap);

  switch (q.type) {
    case 'single': case 'media': case 'multiple': {
      const multi = q.type === 'multiple'; state = multi ? [] : null;
      wrap.innerHTML = (multi ? `<div class="hint">Chọn ${q.selectCount || 'các'} đáp án đúng</div>` : '') + `<div class="opts">${q.options.map((o, i) => `<button class="opt" data-id="${o.id}"><span class="key">${L(i)}</span><span class="rich">${rich(o.text, { inline: true })}</span>${o.image ? `<img src="${esc(o.image)}" alt="">` : ''}</button>`).join('')}</div>`;
      wrap.querySelectorAll('.opt').forEach(b => b.onclick = () => {
        if (locked) return; sfx.select(); const id = b.dataset.id;
        if (multi) { state = state.includes(id) ? state.filter(x => x !== id) : [...state, id]; b.classList.toggle('sel'); }
        else { state = id; wrap.querySelectorAll('.opt').forEach(x => x.classList.toggle('sel', x === b)); }
        changed();
      });
      api.isComplete = () => multi ? state.length > 0 : !!state;
      api.reveal = (rv) => { wrap.querySelectorAll('.opt').forEach(b => { const ok = rv.correct.includes(b.dataset.id); b.classList.toggle('right', ok); if (!ok) b.classList.add(b.classList.contains('sel') ? 'wrongpick' : 'dim'); }); };
      break;
    }
    case 'truefalse': {
      state = null;
      wrap.innerHTML = `<div class="tf-row"><button class="opt t" data-v="true">${icon('check')} Đúng</button><button class="opt f" data-v="false">${icon('x')} Sai</button></div>`;
      wrap.querySelectorAll('.opt').forEach(b => b.onclick = () => { if (locked) return; sfx.select(); state = b.dataset.v === 'true'; wrap.querySelectorAll('.opt').forEach(x => x.classList.toggle('sel', x === b)); changed(); });
      api.isComplete = () => state !== null;
      api.reveal = (rv) => wrap.querySelectorAll('.opt').forEach(b => { const ok = (b.dataset.v === 'true') === rv.correct; b.classList.toggle('right', ok); if (!ok) b.classList.add('dim'); });
      break;
    }
    case 'tfgroup': {
      state = q.statements.map(() => null);
      wrap.innerHTML = q.statements.map((s, i) => `<div class="stmt"><b>${String.fromCharCode(97 + i)})</b><span class="t rich">${rich(s, { inline: true })}</span><span class="seg" data-i="${i}"><button class="t" data-v="1">Đ</button><button class="f" data-v="0">S</button></span><span class="mark"></span></div>`).join('');
      wrap.querySelectorAll('.seg').forEach(sg => sg.querySelectorAll('button').forEach(b => b.onclick = () => { if (locked) return; sfx.select(); const i = +sg.dataset.i; state[i] = b.dataset.v === '1'; sg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); changed(); }));
      api.isComplete = () => state.every(v => v !== null);
      api.reveal = (rv) => wrap.querySelectorAll('.stmt').forEach((st, i) => { const ok = state[i] === rv.correct[i]; st.querySelector('.mark').innerHTML = `<span class="badge ${ok ? 'l1' : 'l3'}">${rv.correct[i] ? 'Đúng' : 'Sai'}</span>`; });
      break;
    }
    case 'short': {
      state = '';
      wrap.innerHTML = `<input class="input big-input" maxlength="300" placeholder="Nhập câu trả lời..." autocomplete="off">`;
      const inp = wrap.querySelector('input'); inp.oninput = () => { state = inp.value; changed(); };
      setTimeout(() => inp.focus(), 100);
      api.isComplete = () => state.trim().length > 0; api.lock = () => { locked = true; inp.disabled = true; };
      api.reveal = (rv) => { wrap.insertAdjacentHTML('beforeend', `<div class="reveal-line">Đáp án đúng: <b>${rv.correct.map(esc).join(' / ')}</b></div>`); };
      break;
    }
    case 'fill': {
      state = Array(q.blankCount).fill('');
      const html = rich(q.text).replace(/\{\{(\d+)\}\}/g, (_, i) => `<input class="input blank-input" data-i="${i}" autocomplete="off" placeholder="(${+i + 1})">`);
      wrap.innerHTML = `<div class="fill-text rich">${html}</div>`; renderMath(wrap);
      wrap.querySelectorAll('input').forEach(inp => inp.oninput = () => { state[+inp.dataset.i] = inp.value; changed(); });
      api.isComplete = () => state.some(s => s.trim()); api.lock = () => { locked = true; wrap.querySelectorAll('input').forEach(i => { i.disabled = true; }); };
      api.reveal = (rv) => wrap.querySelectorAll('input').forEach(inp => { const acc = rv.correct[+inp.dataset.i] || []; const ok = acc.some(a => a.trim().toLowerCase() === inp.value.trim().toLowerCase()); inp.style.borderColor = ok ? 'var(--green)' : 'var(--red)'; if (!ok) inp.insertAdjacentHTML('afterend', `<span class="badge l1">${esc(acc[0] || '')}</span>`); });
      break;
    }
    case 'match': {
      state = {}; let active = null;
      wrap.innerHTML = `<div class="hint">Chạm một ô bên trái rồi chạm ô tương ứng bên phải để nối.</div><div class="match-grid"><div class="col-l">${q.lefts.map(l => `<div class="match-item" data-l="${l.id}"><span class="tag"></span><span class="rich">${rich(l.text, { inline: true })}</span></div>`).join('')}</div><div class="col-r">${q.rights.map(r => `<div class="match-item" data-r="${r.id}"><span class="tag"></span><span class="rich">${rich(r.text, { inline: true })}</span></div>`).join('')}</div></div>`;
      const paint = () => {
        const lefts = q.lefts.map(l => l.id);
        wrap.querySelectorAll('[data-l]').forEach(el => { const i = lefts.indexOf(el.dataset.l); const paired = state[el.dataset.l]; const tag = el.querySelector('.tag'); tag.style.background = paired ? TAG_COLORS[i % 8] : 'transparent'; tag.textContent = paired ? i + 1 : ''; el.classList.toggle('active', active === el.dataset.l); });
        wrap.querySelectorAll('[data-r]').forEach(el => { const l = Object.keys(state).find(k => state[k] === el.dataset.r); const tag = el.querySelector('.tag'); const i = lefts.indexOf(l); tag.style.background = l ? TAG_COLORS[i % 8] : 'transparent'; tag.textContent = l ? i + 1 : ''; });
      };
      wrap.querySelectorAll('[data-l]').forEach(el => el.onclick = () => { if (locked) return; sfx.select(); active = active === el.dataset.l ? null : el.dataset.l; paint(); });
      wrap.querySelectorAll('[data-r]').forEach(el => el.onclick = () => {
        if (locked) return; if (!active) { const l = Object.keys(state).find(k => state[k] === el.dataset.r); if (l) { delete state[l]; paint(); changed(); } return; }
        sfx.select(); for (const k of Object.keys(state)) if (state[k] === el.dataset.r) delete state[k];
        state[active] = el.dataset.r; active = null; paint(); changed();
      });
      paint();
      api.isComplete = () => Object.keys(state).length > 0;
      api.reveal = (rv) => { const map = Object.fromEntries(rv.correct); wrap.querySelectorAll('[data-l]').forEach(el => { const ok = state[el.dataset.l] === map[el.dataset.l]; el.style.borderColor = ok ? 'var(--green)' : 'var(--red)'; }); if (rv.pairs) wrap.insertAdjacentHTML('beforeend', `<div class="reveal-line">Đáp án: ${rv.pairs.map(p => `<b>${esc(p.left)}</b> – ${esc(p.right)}`).join('; ')}</div>`); };
      break;
    }
    case 'dragdrop': {
      state = {}; let picked = null;
      wrap.innerHTML = `<div class="hint">Kéo từng mục vào đúng nhóm (hoặc chạm mục rồi chạm nhóm).</div><div class="chips pool" data-drop="-1"></div><div class="dd-cats">${q.categories.map((c, i) => `<div class="dd-cat" data-drop="${i}"><h4>${esc(c)}</h4><div class="chips in"></div></div>`).join('')}</div>`;
      const chips = {};
      q.items.forEach(it => {
        const c = document.createElement('div'); c.className = 'chip'; c.innerHTML = rich(it.text, { inline: true }); c.dataset.id = it.id; chips[it.id] = c;
        const place = (target) => { if (!target || locked) return; const cat = +target.dataset.drop; if (cat < 0) delete state[it.id]; else state[it.id] = cat; (cat < 0 ? target : target.querySelector('.chips')).appendChild(c); sfx.select(); changed(); };
        makeDraggable(c, { onDrop: place });
        c.addEventListener('click', () => { if (locked) return; picked = picked === c ? null : c; Object.values(chips).forEach(x => x.classList.toggle('picked', x === picked)); });
        c._place = place;
      });
      const pool = wrap.querySelector('.pool'); Object.values(chips).forEach(c => pool.appendChild(c));
      wrap.querySelectorAll('[data-drop]').forEach(t => t.addEventListener('click', (e) => { if (picked && !e.target.closest('.chip')) { picked._place(t); picked.classList.remove('picked'); picked = null; } }));
      renderMath(wrap);
      api.isComplete = () => Object.keys(state).length > 0;
      api.reveal = (rv) => Object.entries(chips).forEach(([id, c]) => { const ok = state[id] === rv.correct[id]; c.style.background = ok ? 'linear-gradient(180deg,#5ef0a0,#1fbf6a)' : 'linear-gradient(180deg,#ff8a96,#ec4157)'; if (!ok) c.title = 'Nhóm đúng: ' + q.categories[rv.correct[id]]; if (!ok) c.insertAdjacentHTML('beforeend', ` <small>→ ${esc(q.categories[rv.correct[id]])}</small>`); });
      break;
    }
    case 'order': {
      state = q.items.map(i => i.id);
      wrap.innerHTML = `<div class="hint">Kéo thả hoặc dùng mũi tên để sắp xếp đúng thứ tự.</div><ol class="order-list"></ol>`;
      const ol = wrap.querySelector('ol'); const text = Object.fromEntries(q.items.map(i => [i.id, i.text]));
      const draw = () => {
        ol.innerHTML = state.map((id, i) => `<li data-id="${id}" data-drop="${i}"><span class="num">${i + 1}</span><span class="rich">${rich(text[id], { inline: true })}</span><span class="grip"><button class="icon-btn" data-up="${i}">${icon('up')}</button><button class="icon-btn" data-dn="${i}">${icon('down')}</button></span></li>`).join('');
        renderMath(ol);
        ol.querySelectorAll('[data-up]').forEach(b => b.onclick = () => { if (locked) return; const i = +b.dataset.up; if (i > 0) { [state[i - 1], state[i]] = [state[i], state[i - 1]]; sfx.select(); draw(); changed(); } });
        ol.querySelectorAll('[data-dn]').forEach(b => b.onclick = () => { if (locked) return; const i = +b.dataset.dn; if (i < state.length - 1) { [state[i + 1], state[i]] = [state[i], state[i + 1]]; sfx.select(); draw(); changed(); } });
        ol.querySelectorAll('li').forEach(li => makeDraggable(li.querySelector('.rich'), { onDrop: (t) => { if (!t || locked) return; const from = state.indexOf(li.dataset.id); const to = +t.dataset.drop; state.splice(from, 1); state.splice(to, 0, li.dataset.id); sfx.select(); draw(); changed(); } }));
      };
      draw();
      api.reveal = (rv) => ol.querySelectorAll('li').forEach((li, i) => { li.style.borderColor = rv.correct[i] === li.dataset.id ? 'var(--green)' : 'var(--red)'; });
      api.revealText = (rv) => rv.items;
      break;
    }
    case 'hotspot': {
      state = null;
      wrap.innerHTML = `<div class="hint">Chạm vào vị trí đúng trên hình.</div><div class="center"><div class="hotspot-wrap"><img src="${esc(q.media?.url)}" alt="Hình câu hỏi" draggable="false"><svg class="hotspot-pin hidden" viewBox="0 0 24 24"><path d="M12 2a7 7 0 0 1 7 7c0 5-7 13-7 13S5 14 5 9a7 7 0 0 1 7-7z" fill="#ff4f6a" stroke="#fff" stroke-width="1.5"/><circle cx="12" cy="9" r="2.6" fill="#fff"/></svg></div></div>`;
      const hw = wrap.querySelector('.hotspot-wrap'); const pin = wrap.querySelector('.hotspot-pin');
      hw.onclick = (e) => { if (locked) return; const r = hw.getBoundingClientRect(); state = { x: (e.clientX - r.left) / r.width * 100, y: (e.clientY - r.top) / r.height * 100 }; pin.classList.remove('hidden'); pin.style.left = state.x + '%'; pin.style.top = state.y + '%'; sfx.select(); changed(); };
      api.isComplete = () => !!state;
      api.reveal = (rv) => rv.correct.forEach(r => { const d = document.createElement('div'); d.className = 'hotspot-region'; d.style.left = r.x + '%'; d.style.top = r.y + '%'; d.style.width = d.style.height = (r.r * 2) + '%'; d.style.height = 'auto'; d.style.aspectRatio = '1'; hw.appendChild(d); });
      // ẩn ảnh trùng ở phần đầu câu hỏi
      box.dataset.hideMedia = '1';
      break;
    }
    case 'essay': {
      state = '';
      wrap.innerHTML = `<textarea class="input" rows="6" maxlength="8000" placeholder="Viết câu trả lời của em..."></textarea><div class="small muted wc">0 từ${q.maxWords ? ` / tối đa ${q.maxWords}` : ''}</div>`;
      const ta = wrap.querySelector('textarea'); const wc = wrap.querySelector('.wc');
      ta.oninput = () => { state = ta.value; const n = (ta.value.trim().match(/\S+/g) || []).length; wc.textContent = `${n} từ${q.maxWords ? ` / tối đa ${q.maxWords}` : ''}`; wc.style.color = q.maxWords && n > q.maxWords ? 'var(--red)' : ''; changed(); };
      api.isComplete = () => state.trim().length > 0; api.lock = () => { locked = true; ta.disabled = true; };
      api.reveal = () => wrap.insertAdjacentHTML('beforeend', '<div class="reveal-line">Bài tự luận sẽ được giáo viên chấm sau.</div>');
      break;
    }
  }
  renderMath(wrap);
  return api;
}

// Hiển thị câu hỏi đầy đủ (dùng cho màn hình trình chiếu & xem trước)
export function renderQuestionDisplay(el, q) {
  const hideMedia = q.type === 'hotspot';
  el.innerHTML = `<div class="q-text rich">${rich(q.text || '')}</div>${hideMedia ? '' : mediaHtml(q.media)}`;
  if (q.type === 'fill') el.querySelector('.q-text').innerHTML = rich(q.text).replace(/\{\{(\d+)\}\}/g, (_, i) => `<span class="blank">(${+i + 1}) ________</span>`);
  renderMath(el);
}
