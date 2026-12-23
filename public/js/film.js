// Đồ họa 2.5D (Canvas) dùng chung của Siêu Cú Sút: diễn viên động vật có khung xương chuyển động, trang phục,
// bối cảnh nhiều lớp (parallax), phương tiện, đạo cụ, biến cố và phim trường. Tất cả được vẽ bằng mã – nguyên bản.
export const W = 1600, H = 900, GROUND = 735;
export const TAU = Math.PI * 2;
export const shade = (hex, f) => {
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  if (f >= 0) { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; } else { r *= 1 + f; g *= 1 + f; b *= 1 + f; }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const ease = (k) => k < 0 ? 0 : k > 1 ? 1 : k * k * (3 - 2 * k);
export const easeOutBack = (k) => { k = clamp(k, 0, 1); const c = 1.7; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };
// hạt ngẫu nhiên cố định theo chỉ số (để khung cảnh không nhấp nháy)
export const hrand = (i, k = 0) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };

// khối có ánh sáng & bóng (giả 3D): sáng ở góc trên trái, tối dần ra mép, viền đậm
export function blob(c, x, y, rx, ry, col, o = {}) {
  const g = c.createRadialGradient(x - rx * 0.35, y - ry * 0.4, Math.min(rx, ry) * 0.1, x, y, Math.max(rx, ry) * 1.15);
  g.addColorStop(0, shade(col, 0.45)); g.addColorStop(0.45, col); g.addColorStop(1, shade(col, -0.35));
  c.beginPath(); c.ellipse(x, y, rx, ry, o.rot || 0, 0, TAU); c.fillStyle = g; c.fill();
  if (o.line !== false) { c.lineWidth = o.lw || Math.max(1.5, Math.min(rx, ry) * 0.07); c.strokeStyle = o.stroke || shade(col, -0.55); c.stroke(); }
}
export function lin(c, x0, y0, x1, y1, stops) { const g = c.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, col]) => g.addColorStop(o, col)); return g; }
function limb(c, x0, y0, x1, y1, w, col) {
  c.lineCap = 'round'; c.strokeStyle = shade(col, -0.5); c.lineWidth = w + 4; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
  c.strokeStyle = lin(c, x0 - w, y0, x0 + w, y0, [[0, shade(col, 0.25)], [1, shade(col, -0.2)]]); c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
}
export function rrect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
export function shadowAt(c, x, y, rx, a = 0.28) { c.fillStyle = `rgba(20,10,40,${a})`; c.beginPath(); c.ellipse(x, y, rx, rx * 0.22, 0, 0, TAU); c.fill(); }
export function star(c, x, y, R, r, n = 5) { c.beginPath(); for (let i = 0; i < n * 2; i++) { const a = -Math.PI / 2 + i * Math.PI / n; const rr = i % 2 ? r : R; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } c.closePath(); }

// ---------------- Diễn viên ----------------
export const ACTOR_LOOK = {
  duck: { body: '#ffd23f', limb: '#ff9b1f', head: '#ffd23f' },
  monkey: { body: '#9a5b33', limb: '#9a5b33', head: '#9a5b33' },
  panda: { body: '#f6f6f6', limb: '#2b2b33', head: '#f6f6f6' },
  dino: { body: '#55c46a', limb: '#4aae5e', head: '#55c46a' },
  cat: { body: '#ff9a3c', limb: '#ff9a3c', head: '#ff9a3c' },
  robot: { body: '#a9c1de', limb: '#7f93ad', head: '#c4d5ea' },
};
// tư thế → góc tay chân & độ nhún
function rig(pose, t, speed = 1) {
  const r = { legL: 0, legR: 0, armL: 0.25, armR: -0.25, bob: 0, tilt: 0, lift: 0, sit: false, eyes: 'open', mouth: 'smile' };
  const w = t * 9 * speed;
  switch (pose) {
    case 'walk': r.legL = Math.sin(w) * 0.5; r.legR = -r.legL; r.armL = -Math.sin(w) * 0.6 + 0.2; r.armR = Math.sin(w) * 0.6 - 0.2; r.bob = Math.abs(Math.sin(w)) * 6; break;
    case 'run': r.legL = Math.sin(w * 1.5) * 0.9; r.legR = -r.legL; r.armL = -Math.sin(w * 1.5) * 1.1 + 0.4; r.armR = Math.sin(w * 1.5) * 1.1 - 0.4; r.bob = Math.abs(Math.sin(w * 1.5)) * 12; r.tilt = 0.15; r.mouth = 'open'; break;
    case 'startle': r.legL = -0.5; r.legR = 0.5; r.armL = 2.6; r.armR = -2.6; r.lift = 40; r.eyes = 'wide'; r.mouth = 'o'; break;
    case 'cheer': r.armL = 2.7 + Math.sin(t * 14) * 0.25; r.armR = -2.7 - Math.sin(t * 14) * 0.25; r.bob = Math.abs(Math.sin(t * 7)) * 18; r.eyes = 'happy'; r.mouth = 'open'; r.legL = -0.2; r.legR = 0.2; break;
    case 'dance': { const b = Math.floor(t * 4) % 4; r.armL = [2.6, 0.9, 2.6, -0.4][b]; r.armR = [-0.4, -2.6, -0.9, -2.6][b]; r.tilt = Math.sin(t * 8) * 0.18; r.legL = Math.sin(t * 8) * 0.4; r.legR = Math.sin(t * 8 + 1.5) * 0.4; r.bob = Math.abs(Math.sin(t * 8)) * 10; r.eyes = 'happy'; r.mouth = 'open'; break; }
    case 'sit': r.sit = true; r.armL = 1.3; r.armR = -1.1 + Math.sin(t * 5) * 0.1; r.bob = Math.sin(t * 10) * 2; break;
    case 'use': r.armR = -1.45; r.armL = 0.5; r.bob = Math.sin(t * 4) * 2; r.mouth = 'open'; break;
    case 'float': r.legL = 0.3 + Math.sin(t * 3) * 0.2; r.legR = -0.3 - Math.sin(t * 3) * 0.2; r.armL = 1.7 + Math.sin(t * 4) * 0.3; r.armR = -1.7 - Math.sin(t * 4) * 0.3; r.eyes = 'wide'; r.mouth = 'o'; break;
    case 'wave': r.armR = -2.5 + Math.sin(t * 12) * 0.35; r.bob = Math.sin(t * 3) * 2; break;
    case 'eat': r.armR = -2.0 + Math.sin(t * 12) * 0.2; r.armL = 2.0 - Math.sin(t * 12) * 0.2; r.mouth = Math.sin(t * 12) > 0 ? 'open' : 'smile'; r.eyes = 'happy'; break;
    case 'dizzy': r.tilt = Math.sin(t * 6) * 0.25; r.eyes = 'dizzy'; r.mouth = 'o'; r.armL = 1.2; r.armR = -1.2; break;
    case 'bow': r.tilt = 0.5; r.armL = 0.2; r.armR = -0.2; r.eyes = 'happy'; break;
    case 'ready': r.legL = -0.42; r.legR = 0.42; r.armL = 1.05 + Math.sin(t * 5) * 0.08; r.armR = -1.05 - Math.sin(t * 5) * 0.08; r.bob = -8 + Math.abs(Math.sin(t * 5)) * 7; r.mouth = 'smile'; break;
    case 'reach': r.legL = -0.25; r.legR = 0.35; r.armL = 2.85; r.armR = -2.85; r.eyes = 'wide'; r.mouth = 'o'; break;
    case 'sleep': r.legL = -0.3; r.legR = 0.3; r.armL = 0.35; r.armR = -0.35; r.tilt = Math.sin(t * 1.5) * 0.08; r.bob = Math.sin(t * 1.5) * 3; r.eyes = 'closed'; r.mouth = Math.sin(t * 0.9) > 0.6 ? 'open' : 'o'; break;
    case 'sad': r.armL = 2.4; r.armR = -2.4; r.eyes = 'dizzy'; r.mouth = 'o'; r.tilt = Math.sin(t * 3) * 0.06; break;
    case 'sneeze': r.tilt = -0.25 + Math.min(0.5, Math.max(0, Math.sin(t * 6)) * 0.5); r.armL = 0.6; r.armR = -0.6; r.eyes = 'closed'; r.mouth = 'open'; break;
    case 'slip': r.legL = 1.3; r.legR = 0.9; r.armL = 2.2; r.armR = -0.4; r.eyes = 'wide'; r.mouth = 'o'; r.tilt = 0.4; break;
    default: r.armL = 0.25 + Math.sin(t * 2) * 0.06; r.armR = -0.25 - Math.sin(t * 2) * 0.06; r.bob = Math.sin(t * 2.4) * 2;
  }
  return r;
}
function eyes(c, x, y, r, mode, t, look = 0, col = '#26163a') {
  const blink = (mode === 'open' && (t % 3.7) < 0.12) || mode === 'closed';
  for (const sx of [-1, 1]) {
    const ex = x + sx * r * 1.15;
    if (mode === 'happy') { c.strokeStyle = col; c.lineWidth = r * 0.45; c.lineCap = 'round'; c.beginPath(); c.arc(ex, y + r * 0.3, r * 0.7, Math.PI * 1.15, Math.PI * 1.85); c.stroke(); continue; }
    if (mode === 'dizzy') { c.strokeStyle = col; c.lineWidth = r * 0.3; c.beginPath(); for (let a = 0; a < 9; a += 0.3) { const rr = a * r * 0.1; c.lineTo(ex + Math.cos(a + t * 8) * rr, y + Math.sin(a + t * 8) * rr); } c.stroke(); continue; }
    const er = mode === 'wide' ? r * 1.25 : r;
    c.fillStyle = '#fff'; c.beginPath(); c.ellipse(ex, y, er * 0.85, blink ? er * 0.12 : er, 0, 0, TAU); c.fill(); c.strokeStyle = 'rgba(40,20,60,.6)'; c.lineWidth = r * 0.12; c.stroke();
    if (blink) continue;
    const pr = mode === 'wide' ? er * 0.35 : er * 0.55;
    c.fillStyle = col; c.beginPath(); c.arc(ex + look * er * 0.3, y + er * 0.12, pr, 0, TAU); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(ex + look * er * 0.3 - pr * 0.35, y - pr * 0.2, pr * 0.35, 0, TAU); c.fill();
  }
}
function mouth(c, x, y, w, mode, col = '#4a1530') {
  c.lineCap = 'round'; c.strokeStyle = col; c.lineWidth = w * 0.18;
  if (mode === 'open') { c.fillStyle = col; c.beginPath(); c.ellipse(x, y + w * 0.15, w * 0.55, w * 0.45, 0, 0, Math.PI); c.fill(); c.fillStyle = '#ff6f8f'; c.beginPath(); c.ellipse(x, y + w * 0.42, w * 0.3, w * 0.15, 0, 0, TAU); c.fill(); }
  else if (mode === 'o') { c.fillStyle = col; c.beginPath(); c.ellipse(x, y + w * 0.2, w * 0.25, w * 0.32, 0, 0, TAU); c.fill(); }
  else { c.beginPath(); c.arc(x, y - w * 0.15, w * 0.5, Math.PI * 0.2, Math.PI * 0.8); c.stroke(); }
}

// Vẽ một diễn viên. (x, y) = điểm giữa hai bàn chân; s = tỉ lệ (1 ≈ cao 250 điểm ảnh).
export function drawActor(c, key, x, y, s, t, o = {}) {
  const L = ACTOR_LOOK[key] || ACTOR_LOOK.duck;
  const R = rig(o.pose || 'idle', t, o.speed);
  if (o.eyes) R.eyes = o.eyes; if (o.mouth) R.mouth = o.mouth;
  const baby = !!o.baby; const headK = baby ? 1.3 : 1; const bodyK = baby ? 0.72 : 1;
  if (!o.noShadow) shadowAt(c, x, y, 60 * s * (o.lift ? 0.8 : 1), 0.25);
  c.save(); c.translate(x, y - (R.bob + R.lift + (o.lift || 0)) * s); c.scale(s * (o.facing === -1 ? -1 : 1), s); c.rotate(R.tilt + (o.rot || 0));
  if (o.hue) c.filter = `hue-rotate(${o.hue}deg)`;
  const hipY = -62 * bodyK, bodyY = -110 * bodyK, headY = -190 * bodyK + (baby ? 18 : 0), legLen = 60 * bodyK;
  // đuôi & áo choàng (phía sau)
  if (o.costume === 'cape') { c.fillStyle = lin(c, 0, -150, 0, -20, [[0, '#e3263b'], [1, '#8f0f22']]); c.beginPath(); c.moveTo(-34, bodyY - 38); c.quadraticCurveTo(-70 - Math.sin(t * 6) * 14, -40, -64 - Math.sin(t * 5) * 18, -18); c.lineTo(40, -22); c.quadraticCurveTo(30, -70, 34, bodyY - 38); c.closePath(); c.fill(); }
  if (key === 'monkey') { c.strokeStyle = shade(L.body, -0.2); c.lineWidth = 9; c.lineCap = 'round'; c.beginPath(); c.moveTo(-30, hipY - 10); c.bezierCurveTo(-90, hipY, -95, hipY - 80, -60 + Math.sin(t * 3) * 8, hipY - 90); c.stroke(); }
  if (key === 'cat') { c.strokeStyle = L.body; c.lineWidth = 12; c.lineCap = 'round'; c.beginPath(); c.moveTo(-30, hipY - 8); c.quadraticCurveTo(-85, hipY - 20 + Math.sin(t * 4) * 10, -70, hipY - 95); c.stroke(); }
  if (key === 'dino') { blob(c, -62, hipY + 10, 55, 22, L.body, { rot: -0.35 }); for (let i = 0; i < 6; i++) { const a = -0.6 + i * 0.32; c.fillStyle = '#ff9b3d'; c.beginPath(); const px = -20 + Math.cos(a + Math.PI * 1.1) * 52, py = bodyY + Math.sin(a + Math.PI * 1.1) * 60 - 8; c.moveTo(px - 9, py + 6); c.lineTo(px, py - 16); c.lineTo(px + 9, py + 6); c.fill(); } }
  // chân
  const legCol = key === 'duck' ? '#ff9b1f' : L.limb;
  if (R.sit) { limb(c, -16, hipY, 30, hipY + 6, 17, legCol); limb(c, 16, hipY, 46, hipY + 8, 17, legCol); blob(c, 34, hipY + 10, 14, 9, legCol); blob(c, 52, hipY + 12, 14, 9, legCol); }
  else for (const [sx, a] of [[-1, R.legL], [1, R.legR]]) {
    const hx = sx * 18, fx = hx + Math.sin(a) * legLen, fy = hipY + Math.cos(a) * legLen;
    limb(c, hx, hipY, fx, fy, key === 'dino' ? 24 : 17, key === 'robot' ? '#6f829b' : legCol);
    if (key === 'duck') { c.fillStyle = '#ff9b1f'; c.strokeStyle = '#b8560a'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(fx - 4, fy - 4); c.lineTo(fx + 24, fy + 2); c.lineTo(fx + 20, fy + 6); c.lineTo(fx - 8, fy + 6); c.closePath(); c.fill(); c.stroke(); }
    else blob(c, fx + 6, fy, 17, 9, key === 'robot' ? '#56677f' : key === 'panda' ? '#2b2b33' : shade(legCol, -0.1));
  }
  // thân
  if (key === 'robot') {
    c.fillStyle = lin(c, -44, 0, 44, 0, [[0, '#7c93b0'], [0.35, '#e1ebf7'], [1, '#6f849f']]); rrect(c, -44, bodyY - 52, 88, 100, 16); c.fill(); c.strokeStyle = '#4b5d77'; c.lineWidth = 4; c.stroke();
    c.fillStyle = '#26324a'; rrect(c, -26, bodyY - 30, 52, 36, 7); c.fill();
    ['#ff5d6c', '#ffd23f', '#4cd964'].forEach((col, i) => { c.fillStyle = (Math.floor(t * 4) + i) % 3 === 0 ? col : shade(col, -0.5); c.beginPath(); c.arc(-14 + i * 14, bodyY - 12, 5, 0, TAU); c.fill(); });
  } else {
    blob(c, 0, bodyY, 44, 54, L.body);
    const belly = { duck: '#fff2b0', monkey: '#f1c896', panda: '#ffffff', dino: '#f6efb4', cat: '#ffe1bd' }[key];
    if (belly) { c.fillStyle = belly; c.beginPath(); c.ellipse(4, bodyY + 10, 26, 34, 0, 0, TAU); c.fill(); }
    if (key === 'dino') { c.strokeStyle = 'rgba(160,140,60,.5)'; c.lineWidth = 2.5; for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(-14, bodyY - 10 + i * 12); c.lineTo(22, bodyY - 10 + i * 12); c.stroke(); } }
    if (key === 'cat') { c.strokeStyle = '#d4691d'; c.lineWidth = 5; for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(-30, bodyY - 20 + i * 16, 14, -0.6, 0.6); c.stroke(); } }
    if (key === 'duck') { c.fillStyle = lin(c, -44, 0, 44, 0, [[0, '#1b1b24'], [0.5, '#3b3b4c'], [1, '#14141b']]); c.beginPath(); c.moveTo(-44, bodyY - 20); c.quadraticCurveTo(-40, bodyY + 48, 0, bodyY + 54); c.quadraticCurveTo(-14, bodyY + 10, -6, bodyY - 40); c.quadraticCurveTo(-20, bodyY - 56, -44, bodyY - 20); c.fill(); c.beginPath(); c.moveTo(44, bodyY - 20); c.quadraticCurveTo(40, bodyY + 48, 6, bodyY + 54); c.quadraticCurveTo(16, bodyY + 10, 8, bodyY - 40); c.quadraticCurveTo(20, bodyY - 56, 44, bodyY - 20); c.fill(); c.fillStyle = '#c9c9d6'; c.beginPath(); c.arc(-24, bodyY + 4, 3, 0, TAU); c.arc(-26, bodyY + 22, 3, 0, TAU); c.fill(); }
    if (key === 'panda') { c.fillStyle = '#2b2b33'; c.fillRect(-42, bodyY + 18, 84, 9); c.fillStyle = '#d62839'; c.fillRect(-8, bodyY + 15, 16, 15); }
  }
  if (o.kit && key !== 'robot') {
    c.fillStyle = lin(c, -46, 0, 46, 0, [[0, shade(o.kit, -0.25)], [0.45, o.kit], [1, shade(o.kit, -0.3)]]);
    c.beginPath(); c.ellipse(0, bodyY + 2, 46, 52, 0, 0, TAU); c.fill(); c.strokeStyle = shade(o.kit, -0.45); c.lineWidth = 3; c.stroke();
    c.fillStyle = 'rgba(255,255,255,.85)'; c.fillRect(-46, bodyY + 4, 92, 7);
    c.fillStyle = '#fff'; c.font = '900 34px Baloo, system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(o.number || '1', 0, bodyY - 16);
    c.strokeStyle = '#fff'; c.lineWidth = 4; c.beginPath(); c.arc(0, bodyY - 50, 14, 0.2, Math.PI - 0.2); c.stroke();
  }
  if (o.costume === 'bowtie') { c.fillStyle = '#e3263b'; c.strokeStyle = '#7a0d1b'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, bodyY - 44); c.lineTo(-30, bodyY - 60); c.lineTo(-30, bodyY - 28); c.closePath(); c.moveTo(0, bodyY - 44); c.lineTo(30, bodyY - 60); c.lineTo(30, bodyY - 28); c.closePath(); c.fill(); c.stroke(); blob(c, 0, bodyY - 44, 8, 8, '#ff4b5c'); }
  // tay
  const armCol = key === 'duck' ? '#ffd23f' : L.limb, armLen = key === 'dino' ? 34 : 52;
  const hands = [];
  for (const [sx, a] of [[-1, R.armL], [1, R.armR]]) {
    const sxp = sx * 38, syp = bodyY - 30, ex = sxp - Math.sin(a) * armLen, ey = syp + Math.cos(a) * armLen;
    limb(c, sxp, syp, ex, ey, key === 'robot' ? 13 : 15, key === 'robot' ? '#8193ab' : armCol);
    if (o.gloves) { blob(c, ex, ey, 17, 17, o.gloves); c.strokeStyle = shade(o.gloves, -0.4); c.lineWidth = 2.5; c.stroke(); c.fillStyle = '#fff'; c.fillRect(ex - 12, ey + 6, 24, 5); }
    else blob(c, ex, ey, 11, 11, key === 'robot' ? '#56677f' : key === 'panda' ? '#2b2b33' : shade(armCol, 0.05));
    hands.push([ex, ey]);
  }
  // đầu
  c.save(); c.translate(0, headY); c.scale(headK, headK);
  const look = o.look || 0;
  switch (key) {
    case 'duck':
      blob(c, 0, 0, 50, 47, L.head);
      c.fillStyle = '#ffd23f'; c.beginPath(); c.moveTo(-6, -44); c.quadraticCurveTo(-4, -72, 10, -66); c.quadraticCurveTo(2, -56, 8, -44); c.fill();
      blob(c, 4, 22, 40, 14, '#ff9b1f');
      if (R.mouth === 'open' || R.mouth === 'o') { c.fillStyle = '#9a3d07'; c.beginPath(); c.ellipse(4, 32, 26, 7, 0, 0, Math.PI); c.fill(); }
      if (R.eyes === 'happy' || R.eyes === 'dizzy') eyes(c, 0, -6, 9, R.eyes, t);
      else { // kính râm
        c.fillStyle = lin(c, -40, -18, 40, 4, [[0, '#0c0c14'], [0.5, '#2c2c48'], [1, '#0c0c14']]);
        rrect(c, -42, -20, 38, 24, 9); c.fill(); rrect(c, 4, -20, 38, 24, 9); c.fill(); c.fillRect(-6, -14, 12, 5);
        c.strokeStyle = 'rgba(255,255,255,.65)'; c.lineWidth = 3; c.beginPath(); c.moveTo(-34, -14); c.lineTo(-24, -6); c.moveTo(12, -14); c.lineTo(22, -6); c.stroke();
        if (R.eyes === 'wide') { c.fillStyle = '#fff'; c.beginPath(); c.arc(-23, 12, 6, 0, TAU); c.arc(23, 12, 6, 0, TAU); c.fill(); }
      }
      break;
    case 'monkey':
      for (const sx of [-1, 1]) { blob(c, sx * 52, -4, 17, 19, L.head); c.fillStyle = '#f1c896'; c.beginPath(); c.arc(sx * 52, -4, 10, 0, TAU); c.fill(); }
      blob(c, 0, 0, 48, 46, L.head);
      c.fillStyle = '#f1c896'; c.beginPath(); c.moveTo(0, -18); c.bezierCurveTo(-20, -40, -46, -10, -30, 14); c.quadraticCurveTo(0, 42, 30, 14); c.bezierCurveTo(46, -10, 20, -40, 0, -18); c.fill();
      eyes(c, 0, -6, 9, R.eyes, t, look); c.fillStyle = '#5a3018'; c.beginPath(); c.arc(-5, 12, 2.5, 0, TAU); c.arc(5, 12, 2.5, 0, TAU); c.fill(); mouth(c, 0, 26, 22, R.mouth);
      c.fillStyle = '#5a3018'; c.beginPath(); c.moveTo(-6, -44); c.quadraticCurveTo(0, -60, 8, -46); c.fill();
      break;
    case 'panda':
      for (const sx of [-1, 1]) blob(c, sx * 36, -36, 15, 15, '#2b2b33');
      blob(c, 0, 0, 50, 46, L.head);
      for (const sx of [-1, 1]) { c.fillStyle = '#2b2b33'; c.beginPath(); c.ellipse(sx * 18, -4, 13, 17, sx * -0.5, 0, TAU); c.fill(); }
      eyes(c, 0, -5, 7.5, R.eyes, t, look);
      c.fillStyle = '#2b2b33'; c.beginPath(); c.ellipse(0, 14, 7, 5, 0, 0, TAU); c.fill(); mouth(c, 0, 26, 18, R.mouth);
      c.fillStyle = '#d62839'; c.fillRect(-50, -30, 100, 11); c.beginPath(); c.moveTo(46, -28); c.lineTo(76, -36 + Math.sin(t * 9) * 8); c.lineTo(74, -24 + Math.sin(t * 9) * 8); c.closePath(); c.moveTo(46, -24); c.lineTo(72, -14 + Math.sin(t * 9 + 1) * 8); c.lineTo(66, -8 + Math.sin(t * 9 + 1) * 8); c.closePath(); c.fill();
      break;
    case 'dino':
      blob(c, 14, 2, 58, 42, L.head);
      c.fillStyle = '#f6efb4'; c.beginPath(); c.ellipse(26, 26, 40, 12, 0, 0, Math.PI); c.fill();
      if (R.mouth === 'open' || R.mouth === 'o') { c.fillStyle = '#7a1630'; c.beginPath(); c.ellipse(28, 24, 36, 14, 0, 0, Math.PI); c.fill(); }
      c.fillStyle = '#fff'; for (let i = 0; i < 5; i++) { c.beginPath(); c.moveTo(-4 + i * 13, 22); c.lineTo(2 + i * 13, 31); c.lineTo(8 + i * 13, 22); c.fill(); }
      c.fillStyle = '#2f7a3d'; c.beginPath(); c.arc(56, -6, 3, 0, TAU); c.arc(64, -4, 3, 0, TAU); c.fill();
      eyes(c, 4, -18, 9, R.eyes, t, look);
      break;
    case 'cat':
      for (const sx of [-1, 1]) { c.fillStyle = L.head; c.strokeStyle = shade(L.head, -0.55); c.lineWidth = 3; c.beginPath(); c.moveTo(sx * 46, -14); c.lineTo(sx * 40, -66); c.lineTo(sx * 10, -40); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#ffb0c4'; c.beginPath(); c.moveTo(sx * 38, -22); c.lineTo(sx * 36, -54); c.lineTo(sx * 18, -38); c.fill(); }
      blob(c, 0, 0, 50, 44, L.head);
      c.strokeStyle = '#d4691d'; c.lineWidth = 5; c.beginPath(); c.moveTo(-10, -42); c.lineTo(-6, -28); c.moveTo(0, -44); c.lineTo(0, -28); c.moveTo(10, -42); c.lineTo(6, -28); c.stroke();
      eyes(c, 0, -4, 9.5, R.eyes, t, look, '#1f5a2a');
      c.fillStyle = '#ff6f8f'; c.beginPath(); c.moveTo(-6, 10); c.lineTo(6, 10); c.lineTo(0, 17); c.fill();
      c.strokeStyle = '#5a2a10'; c.lineWidth = 2; for (const sx of [-1, 1]) { c.beginPath(); c.moveTo(sx * 18, 16); c.lineTo(sx * 52, 10); c.moveTo(sx * 18, 20); c.lineTo(sx * 52, 22); c.stroke(); }
      if (R.mouth === 'smile') { c.strokeStyle = '#5a2a10'; c.lineWidth = 3; c.beginPath(); c.arc(-7, 18, 7, 0.1, Math.PI - 0.3); c.arc(7, 18, 7, 0.3, Math.PI - 0.1); c.stroke(); } else mouth(c, 0, 24, 18, R.mouth);
      break;
    case 'robot':
      c.strokeStyle = '#5c6f8a'; c.lineWidth = 4; c.beginPath(); c.moveTo(0, -46); c.lineTo(0, -70); c.stroke();
      blob(c, 0, -74, 9, 9, Math.floor(t * 3) % 2 ? '#ff5d6c' : '#ffd23f');
      c.fillStyle = lin(c, -52, -46, 52, 46, [[0, '#e8f0fa'], [0.5, L.head], [1, '#7d92ad']]); rrect(c, -54, -46, 108, 88, 22); c.fill(); c.strokeStyle = '#4b5d77'; c.lineWidth = 4; c.stroke();
      c.fillStyle = '#162238'; rrect(c, -42, -32, 84, 58, 14); c.fill();
      c.fillStyle = '#4ff0ff'; c.shadowColor = '#4ff0ff'; c.shadowBlur = 12;
      if (R.eyes === 'happy') { c.strokeStyle = '#4ff0ff'; c.lineWidth = 6; c.lineCap = 'round'; c.beginPath(); c.arc(-18, -2, 9, Math.PI * 1.1, Math.PI * 1.9); c.moveTo(27, -2); c.arc(18, -2, 9, Math.PI * 1.1, Math.PI * 1.9); c.stroke(); }
      else if (R.eyes === 'wide') { c.beginPath(); c.arc(-18, -6, 11, 0, TAU); c.arc(18, -6, 11, 0, TAU); c.fill(); }
      else if (R.eyes === 'dizzy') { c.font = 'bold 22px sans-serif'; c.textAlign = 'center'; c.fillText('@', -18, 2); c.fillText('@', 18, 2); }
      else { const bl = (t % 3.2) < 0.12; c.fillRect(-26, -10, 16, bl ? 3 : 14); c.fillRect(10, -10, 16, bl ? 3 : 14); }
      c.fillRect(-12, 12, 24, R.mouth === 'open' || R.mouth === 'o' ? 8 : 3); c.shadowBlur = 0;
      for (const sx of [-1, 1]) blob(c, sx * 58, -4, 8, 14, '#8da2bd');
      break;
  }
  if (key !== 'duck' && key !== 'robot' && key !== 'monkey' && key !== 'cat' && key !== 'panda' && key !== 'dino') eyes(c, 0, 0, 9, R.eyes, t);
  if (key === 'duck' || key === 'cat' || key === 'monkey') { c.fillStyle = 'rgba(255,110,150,.35)'; c.beginPath(); c.ellipse(-34, 14, 9, 6, 0, 0, TAU); c.ellipse(34, 14, 9, 6, 0, 0, TAU); c.fill(); }
  // trang phục trên đầu
  drawHeadwear(c, o.costume, t);
  if (baby) { c.fillStyle = '#ff8fb8'; c.beginPath(); c.arc(0, 28, 10, 0, TAU); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 28, 4, 0, TAU); c.fill(); c.fillStyle = '#ffd1e6'; c.strokeStyle = '#e88ab4'; c.lineWidth = 3; c.beginPath(); c.arc(0, -30, 50, Math.PI * 1.08, Math.PI * 1.92); c.quadraticCurveTo(0, -60, -47, -44); c.fill(); c.stroke(); c.fillStyle = '#fff'; for (let i = 0; i < 7; i++) { c.beginPath(); c.arc(-42 + i * 14, -46 - Math.sin(i / 6 * Math.PI) * 30, 6, 0, TAU); c.fill(); } }
  c.restore();
  // món đồ trên tay
  if (o.hold) { c.save(); c.translate(hands[1][0], hands[1][1]); c.scale(o.facing === -1 ? 1 : 1, 1); o.hold(c); c.restore(); }
  c.filter = 'none';
  c.restore();
  if (R.eyes === 'wide' && o.marks !== false) { c.fillStyle = '#fff'; c.strokeStyle = '#2a1146'; c.lineWidth = 4 * s; c.font = `900 ${46 * s}px Baloo, system-ui`; c.textAlign = 'center'; const yy = y - (R.lift + 290) * s; c.strokeText('!', x - 40 * s, yy); c.fillText('!', x - 40 * s, yy); c.strokeText('!', x + 40 * s, yy - 10 * s); c.fillText('!', x + 40 * s, yy - 10 * s); }
}
function drawHeadwear(c, costume, t) {
  switch (costume) {
    case 'cowboy': c.fillStyle = lin(c, 0, -80, 0, -30, [[0, '#b77a3e'], [1, '#7a4a1c']]); c.beginPath(); c.ellipse(0, -40, 78, 14, 0, 0, TAU); c.fill(); rrect(c, -36, -88, 72, 50, 16); c.fill(); c.fillStyle = '#d62839'; c.fillRect(-36, -50, 72, 8); break;
    case 'crown': c.fillStyle = lin(c, 0, -90, 0, -40, [[0, '#fff3a0'], [0.5, '#ffc928'], [1, '#d18e00']]); c.beginPath(); c.moveTo(-34, -40); c.lineTo(-38, -86); c.lineTo(-18, -62); c.lineTo(0, -94); c.lineTo(18, -62); c.lineTo(38, -86); c.lineTo(34, -40); c.closePath(); c.fill(); c.strokeStyle = '#a36b00'; c.lineWidth = 3; c.stroke(); ['#ff4b5c', '#2fa8ff', '#4cd964'].forEach((col, i) => { c.fillStyle = col; c.beginPath(); c.arc(-20 + i * 20, -52, 5, 0, TAU); c.fill(); }); break;
    case 'chef': c.fillStyle = '#fff'; c.strokeStyle = '#c9c9d6'; c.lineWidth = 3; rrect(c, -30, -70, 60, 30, 6); c.fill(); c.stroke(); for (const [x, y, r] of [[-22, -84, 20], [0, -96, 24], [22, -84, 20]]) { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.stroke(); } c.fillRect(-28, -76, 56, 14); break;
    case 'astro': { const g = c.createRadialGradient(-20, -30, 5, 0, 0, 80); g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(0.6, 'rgba(160,220,255,.16)'); g.addColorStop(1, 'rgba(120,180,255,.35)'); c.fillStyle = g; c.strokeStyle = 'rgba(220,240,255,.9)'; c.lineWidth = 5; c.beginPath(); c.arc(4, -2, 72, 0, TAU); c.fill(); c.stroke(); c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 6; c.beginPath(); c.arc(4, -2, 58, Math.PI * 1.15, Math.PI * 1.4); c.stroke(); c.fillStyle = '#c9d3e3'; rrect(c, -50, 58, 108, 16, 8); c.fill(); break; }
  }
  void t;
}

// ---------------- Phương tiện (vẽ lớp sau → người lái → lớp trước) ----------------
export function drawVehicle(c, key, x, y, s, t, o = {}, rider) {
  c.save(); c.translate(x, y); c.scale(s * (o.facing === -1 ? -1 : 1), s);
  const fly = ['bathtub', 'rocket', 'flydino', 'carpet'].includes(key);
  if (o.shadow !== false) { c.save(); c.scale(1, 1); shadowAt(c, 0, fly ? (o.alt || 0) : 0, 150, fly ? 0.16 : 0.3); c.restore(); }
  const by = fly ? -(o.alt ?? 90) + Math.sin(t * 3) * 8 : 0;
  c.translate(0, by); c.rotate(o.rot || 0);
  const wheel = (wx, wy, r) => { c.save(); c.translate(wx, wy); c.rotate(t * (o.wheelSpeed ?? 8)); blob(c, 0, 0, r, r, '#2a2a33'); c.fillStyle = '#c9c9d6'; c.beginPath(); c.arc(0, 0, r * 0.5, 0, TAU); c.fill(); c.strokeStyle = '#777'; c.lineWidth = 3; for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(i * Math.PI / 2) * r * 0.5, Math.sin(i * Math.PI / 2) * r * 0.5); c.stroke(); } c.restore(); };
  const ride = (rx, ry, rs = 0.62) => { if (rider) { c.save(); c.translate(rx, ry + 60 * rs); if (o.facing === -1) c.scale(-1, 1); rider(c, rs); c.restore(); } };
  switch (key) {
    case 'banana': {
      c.fillStyle = '#e4b92a'; c.beginPath(); c.moveTo(-120, -60); c.quadraticCurveTo(-150, -110 + Math.sin(t * 6) * 6, -170, -96); c.quadraticCurveTo(-140, -60, -110, -44); c.fill();
      ride(-10, -52);
      c.fillStyle = lin(c, 0, -110, 0, -20, [[0, '#fff27a'], [0.5, '#ffd23f'], [1, '#d9a50f']]);
      c.beginPath(); c.moveTo(-150, -70); c.quadraticCurveTo(0, -10, 150, -76); c.quadraticCurveTo(160, -50, 130, -30); c.quadraticCurveTo(0, 10, -130, -34); c.quadraticCurveTo(-160, -48, -150, -70); c.fill(); c.strokeStyle = '#9a6d00'; c.lineWidth = 4; c.stroke();
      c.fillStyle = '#5a3d0a'; c.beginPath(); c.arc(150, -74, 8, 0, TAU); c.arc(-150, -68, 7, 0, TAU); c.fill();
      c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 6; c.beginPath(); c.moveTo(-90, -46); c.quadraticCurveTo(0, -18, 90, -50); c.stroke();
      blob(c, 128, -62, 14, 10, '#fff8b0'); wheel(-90, -14, 26); wheel(90, -14, 26);
      break; }
    case 'bathtub': {
      c.save(); c.translate(-160, -40); c.rotate(t * 30); c.fillStyle = '#c9d3e3'; for (let i = 0; i < 3; i++) { c.rotate(TAU / 3); c.beginPath(); c.ellipse(0, -20, 7, 22, 0, 0, TAU); c.fill(); } c.restore();
      ride(-10, -40, 0.6);
      c.fillStyle = lin(c, 0, -80, 0, 0, [[0, '#ffffff'], [1, '#c6d3e6']]); c.beginPath(); c.moveTo(-150, -70); c.lineTo(150, -70); c.quadraticCurveTo(150, 0, 100, 4); c.lineTo(-100, 4); c.quadraticCurveTo(-150, 0, -150, -70); c.fill(); c.strokeStyle = '#8193ab'; c.lineWidth = 4; c.stroke();
      c.fillStyle = '#e7eef8'; rrect(c, -158, -80, 316, 16, 8); c.fill(); c.stroke();
      for (const fx of [-100, 100]) { c.fillStyle = '#ffc928'; c.beginPath(); c.moveTo(fx - 10, 2); c.lineTo(fx - 18, 22); c.lineTo(fx + 10, 22); c.lineTo(fx + 8, 2); c.fill(); }
      for (let i = 0; i < 9; i++) { const bx = -130 + i * 32, bb = 10 + hrand(i) * 10; c.fillStyle = 'rgba(255,255,255,.95)'; c.strokeStyle = 'rgba(150,200,255,.8)'; c.lineWidth = 2; c.beginPath(); c.arc(bx, -82 - Math.sin(t * 4 + i) * 3, bb, 0, TAU); c.fill(); c.stroke(); }
      c.save(); c.translate(118, -96); c.scale(0.5, 0.5); blob(c, 0, 0, 24, 20, '#ffd23f'); blob(c, 16, -20, 14, 13, '#ffd23f'); blob(c, 30, -18, 9, 4, '#ff9b1f'); c.restore();
      break; }
    case 'rocket': {
      const fl = 1 + Math.sin(t * 40) * 0.15;
      c.fillStyle = lin(c, -260, 0, -170, 0, [[0, 'rgba(255,90,40,0)'], [0.5, '#ff8a1c'], [1, '#ffe14d']]); c.beginPath(); c.moveTo(-170, -70); c.quadraticCurveTo(-240 * fl, -50, -290 * fl, -40); c.quadraticCurveTo(-240 * fl, -30, -170, -10); c.fill();
      c.fillStyle = '#fff6b0'; c.beginPath(); c.moveTo(-170, -56); c.quadraticCurveTo(-210 * fl, -40, -170, -24); c.fill();
      ride(-30, -78, 0.6);
      c.fillStyle = lin(c, 0, -90, 0, 0, [[0, '#ffffff'], [0.6, '#dfe6f1'], [1, '#9aa9c0']]); c.beginPath(); c.moveTo(-170, -78); c.lineTo(90, -78); c.quadraticCurveTo(190, -60, 200, -40); c.quadraticCurveTo(190, -20, 90, -2); c.lineTo(-170, -2); c.closePath(); c.fill(); c.strokeStyle = '#5c6f8a'; c.lineWidth = 4; c.stroke();
      c.fillStyle = '#e3263b'; c.beginPath(); c.moveTo(110, -76); c.quadraticCurveTo(190, -60, 200, -40); c.quadraticCurveTo(190, -20, 110, -4); c.quadraticCurveTo(130, -40, 110, -76); c.fill();
      for (const sy of [-1, 1]) { c.beginPath(); c.moveTo(-150, -40 + sy * 38); c.lineTo(-190, -40 + sy * 74); c.lineTo(-110, -40 + sy * 38); c.fill(); }
      blob(c, 30, -40, 20, 20, '#7fd6ff', { stroke: '#5c6f8a' });
      c.fillStyle = '#e3263b'; c.fillRect(-120, -46, 90, 12);
      break; }
    case 'flydino': {
      const wa = Math.sin(t * 7) * 0.6;
      const wing = (sx) => { c.save(); c.translate(0, -60); c.rotate(wa * sx * 0.3); c.fillStyle = lin(c, 0, -120, 0, 0, [[0, '#5fd3c0'], [1, '#2a8f8a']]); c.beginPath(); c.moveTo(-50, 0); c.quadraticCurveTo(-40, -110 - wa * 60, sx * 40 + 40, -150 - wa * 80); c.quadraticCurveTo(30, -60, 60, 0); c.closePath(); c.fill(); c.strokeStyle = '#1d6763'; c.lineWidth = 3; c.stroke(); c.restore(); };
      wing(-1);
      blob(c, 0, -50, 110, 40, '#3fbfae'); c.fillStyle = '#f6efb4'; c.beginPath(); c.ellipse(0, -30, 80, 16, 0, 0, Math.PI); c.fill();
      blob(c, 130, -90, 40, 30, '#3fbfae'); c.fillStyle = '#ffc928'; c.beginPath(); c.moveTo(150, -90); c.lineTo(230, -78); c.lineTo(150, -70); c.fill(); c.fillStyle = '#ff6f3d'; c.beginPath(); c.moveTo(110, -110); c.lineTo(70, -150); c.lineTo(130, -118); c.fill();
      eyes(c, 140, -100, 7, 'open', t);
      c.strokeStyle = '#3fbfae'; c.lineWidth = 14; c.lineCap = 'round'; c.beginPath(); c.moveTo(-100, -50); c.quadraticCurveTo(-160, -40, -190, -70 + Math.sin(t * 4) * 10); c.stroke();
      wing(1);
      ride(-10, -82, 0.6);
      break; }
    case 'icecream': {
      wheel(-90, -16, 28); wheel(100, -16, 28);
      c.fillStyle = lin(c, 0, -190, 0, -10, [[0, '#ffe0ef'], [1, '#ff9ec6']]); rrect(c, -160, -170, 290, 156, 26); c.fill(); c.strokeStyle = '#b8507e'; c.lineWidth = 4; c.stroke();
      c.fillStyle = '#9be7d8'; rrect(c, 110, -110, 70, 96, 16); c.fill(); c.stroke();
      for (let i = 0; i < 7; i++) { c.fillStyle = i % 2 ? '#fff' : '#ff6f9f'; c.beginPath(); c.moveTo(-150 + i * 40, -170); c.lineTo(-110 + i * 40, -170); c.lineTo(-110 + i * 40, -150); c.quadraticCurveTo(-130 + i * 40, -136, -150 + i * 40, -150); c.fill(); }
      c.fillStyle = '#5ac8fa'; rrect(c, -40, -130, 120, 70, 12); c.fill();
      ride(20, -60, 0.5);
      c.fillStyle = '#ff9ec6'; rrect(c, -46, -66, 132, 30, 6); c.fill();
      c.fillStyle = '#e6a85c'; c.beginPath(); c.moveTo(-110, -170); c.lineTo(-70, -170); c.lineTo(-90, -110); c.fill();
      blob(c, -90, -188, 30, 26, '#fff0f6'); blob(c, -90, -214, 24, 20, '#ff8fb8'); blob(c, -88, -234, 6, 6, '#e3263b');
      c.fillStyle = '#b8507e'; c.font = '900 26px Baloo, system-ui'; c.textAlign = 'center'; c.fillText('KEM', 0, -24);
      break; }
    case 'carpet': {
      const wv = (i) => Math.sin(t * 6 + i * 0.6) * 8;
      ride(0, -22, 0.6);
      c.fillStyle = lin(c, -150, 0, 150, 0, [[0, '#a0123a'], [0.5, '#e3263b'], [1, '#a0123a']]); c.beginPath(); c.moveTo(-160, -10 + wv(0));
      for (let i = 0; i <= 10; i++) c.lineTo(-160 + i * 32, -10 + wv(i)); for (let i = 10; i >= 0; i--) c.lineTo(-160 + i * 32, 14 + wv(i)); c.fill();
      c.strokeStyle = '#ffc928'; c.lineWidth = 3; c.beginPath(); for (let i = 0; i <= 10; i++) c.lineTo(-160 + i * 32, -4 + wv(i)); c.stroke(); c.beginPath(); for (let i = 0; i <= 10; i++) c.lineTo(-160 + i * 32, 8 + wv(i)); c.stroke();
      for (const [ex, i] of [[-164, 0], [164, 10]]) for (let k = 0; k < 4; k++) { c.strokeStyle = '#ffc928'; c.beginPath(); c.moveTo(ex, -8 + wv(i) + k * 6); c.lineTo(ex + Math.sign(ex) * 16, -4 + wv(i) + k * 6); c.stroke(); }
      for (let i = 0; i < 4; i++) { c.fillStyle = 'rgba(255,240,150,.7)'; star(c, -120 + i * 80 + Math.sin(t * 2 + i) * 10, 40 + Math.sin(t * 3 + i) * 10, 6, 2.5); c.fill(); }
      break; }
  }
  c.restore();
}

// ---------------- Đạo cụ ----------------
export function drawProp(c, key, x, y, s, t, o = {}) {
  c.save(); c.translate(x, y); c.scale(s, s); c.rotate(o.rot || 0);
  if (o.hue) c.filter = `hue-rotate(${o.hue}deg) saturate(1.3)`;
  switch (key) {
    case 'bubble':
      c.fillStyle = lin(c, -40, -40, 40, 30, [[0, '#7fd6ff'], [1, '#2a7fd6']]); rrect(c, -40, -36, 80, 64, 14); c.fill(); c.strokeStyle = '#1a4f8f'; c.lineWidth = 4; c.stroke();
      c.fillStyle = '#c9d3e3'; rrect(c, 36, -20, 40, 20, 6); c.fill(); c.stroke(); blob(c, 82, -10, 10, 14, '#ff8fb8');
      blob(c, -12, -6, 13, 13, '#ffd23f'); c.strokeStyle = '#1a4f8f'; c.lineWidth = 3; c.beginPath(); c.moveTo(-12, -6); c.lineTo(-12 + Math.cos(t * 5) * 9, -6 + Math.sin(t * 5) * 9); c.stroke();
      blob(c, 18, 10, 6, 6, '#4cd964'); blob(c, 18, -16, 6, 6, '#ff5d6c');
      break;
    case 'umbrella': {
      const open = o.open ?? 1;
      c.strokeStyle = '#5a3d1a'; c.lineWidth = 6; c.lineCap = 'round'; c.beginPath(); c.moveTo(0, -80); c.lineTo(0, 40); c.arc(-12, 40, 12, 0, Math.PI); c.stroke();
      const cols = ['#ff4b5c', '#ffd23f', '#4cd964', '#2fa8ff', '#a855f7', '#ff9f1c'];
      for (let i = 0; i < 6; i++) { const a0 = Math.PI + i * Math.PI / 6, a1 = a0 + Math.PI / 6; c.fillStyle = cols[i]; c.beginPath(); c.moveTo(0, -80); c.lineTo(Math.cos(a0) * 90 * open, -80 + Math.sin(a0) * 60); c.quadraticCurveTo(Math.cos((a0 + a1) / 2) * 70 * open, -80 + Math.sin((a0 + a1) / 2) * 40 + 10, Math.cos(a1) * 90 * open, -80 + Math.sin(a1) * 60); c.closePath(); c.fill(); }
      blob(c, 0, -142, 7, 7, '#ffc928');
      break; }
    case 'pencil':
      c.rotate(-0.5);
      c.fillStyle = lin(c, 0, -14, 0, 14, [[0, '#ffe27a'], [0.5, '#ffc928'], [1, '#d99b00']]); c.fillRect(-90, -14, 150, 28);
      c.fillStyle = '#ff8fb8'; rrect(c, -116, -14, 30, 28, 8); c.fill(); c.fillStyle = '#c9c9d6'; c.fillRect(-92, -15, 10, 30);
      c.fillStyle = '#f2d2a9'; c.beginPath(); c.moveTo(60, -14); c.lineTo(104, 0); c.lineTo(60, 14); c.fill(); c.fillStyle = '#2a2a33'; c.beginPath(); c.moveTo(90, -4); c.lineTo(104, 0); c.lineTo(90, 4); c.fill();
      c.strokeStyle = 'rgba(160,100,0,.5)'; c.lineWidth = 2; c.beginPath(); c.moveTo(-82, -5); c.lineTo(60, -5); c.moveTo(-82, 5); c.lineTo(60, 5); c.stroke();
      break;
    case 'cake':
      c.fillStyle = lin(c, 0, -30, 0, 30, [[0, '#ffd1e6'], [1, '#ff7fb0']]); rrect(c, -50, -24, 100, 40, 16); c.fill(); c.strokeStyle = '#b8507e'; c.lineWidth = 4; c.stroke();
      c.fillStyle = '#ff7fb0'; rrect(c, -40, 10, 26, 46, 8); c.fill(); c.stroke();
      c.fillStyle = '#c9d3e3'; rrect(c, 46, -14, 30, 20, 6); c.fill(); c.stroke();
      c.fillStyle = '#f2d2a9'; c.beginPath(); c.moveTo(76, -20); c.lineTo(110, -26); c.lineTo(110, 10); c.lineTo(76, 6); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(98, -26, 12, Math.PI, 0); c.fill(); blob(c, 98, -38, 5, 5, '#e3263b');
      c.fillStyle = '#7fd6ff'; c.beginPath(); c.arc(-6, -4, 8, 0, TAU); c.fill();
      break;
    case 'magnet':
      c.lineWidth = 30; c.lineCap = 'butt'; c.strokeStyle = lin(c, -50, 0, 50, 0, [[0, '#ff6b6b'], [0.5, '#e3263b'], [1, '#a0123a']]); c.beginPath(); c.arc(0, 0, 42, Math.PI, 0, true); c.stroke();
      c.fillStyle = '#d9dee8'; c.fillRect(-57, -34, 30, 36); c.fillRect(27, -34, 30, 36); c.strokeStyle = '#7f8ca3'; c.lineWidth = 3; c.strokeRect(-57, -34, 30, 36); c.strokeRect(27, -34, 30, 36);
      if (o.active) { c.strokeStyle = `rgba(120,200,255,${0.5 + Math.sin(t * 20) * 0.3})`; c.lineWidth = 4; for (let i = 1; i <= 3; i++) { c.beginPath(); c.arc(0, -40, 40 + i * 22 + (t * 80 % 22), Math.PI * 1.15, Math.PI * 1.85); c.stroke(); } }
      break;
    case 'wand':
      c.rotate(0.6); c.fillStyle = lin(c, -6, 0, 6, 0, [[0, '#2a2a33'], [1, '#55556a']]); rrect(c, -6, -10, 12, 110, 6); c.fill(); c.fillStyle = '#fff'; c.fillRect(-6, 84, 12, 16);
      c.shadowColor = '#ffe14d'; c.shadowBlur = 20 + Math.sin(t * 8) * 8; c.fillStyle = '#ffd23f'; star(c, 0, -30, 30, 13); c.fill(); c.shadowBlur = 0; c.strokeStyle = '#d18e00'; c.lineWidth = 3; c.stroke();
      break;
  }
  c.filter = 'none'; c.restore();
}

// ---------------- Biến cố ----------------
export function drawChicken(c, x, y, s, t, o = {}) {
  c.save(); c.translate(x, y); c.scale(s * (o.facing === -1 ? -1 : 1), s);
  const st = Math.sin(t * 6);
  shadowAt(c, 0, 0, 150, 0.3);
  for (const [sx, k] of [[-30, st], [30, -st]]) { c.strokeStyle = '#ff9b1f'; c.lineWidth = 14; c.lineCap = 'round'; c.beginPath(); c.moveTo(sx, -120); c.lineTo(sx + k * 30, -6); c.stroke(); c.lineWidth = 8; c.beginPath(); c.moveTo(sx + k * 30, -6); c.lineTo(sx + k * 30 + 34, 0); c.moveTo(sx + k * 30, -6); c.lineTo(sx + k * 30 - 22, 0); c.stroke(); }
  blob(c, 0, -210, 150, 120, '#ffffff', { stroke: '#b8c2d3' });
  c.fillStyle = '#eef2f8'; c.beginPath(); c.moveTo(-150, -230); c.quadraticCurveTo(-230, -300 + st * 10, -200, -170); c.quadraticCurveTo(-170, -200, -150, -180); c.fill();
  blob(c, -40, -220, 70, 44, '#f4f6fb', { rot: 0.3 + st * 0.15, stroke: '#b8c2d3' });
  blob(c, 110, -330, 70, 66, '#ffffff', { stroke: '#b8c2d3' });
  c.fillStyle = '#e3263b'; for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(90 + i * 24, -396 + Math.abs(i - 1) * 6, 18, 0, TAU); c.fill(); }
  c.fillStyle = '#ffc928'; c.beginPath(); c.moveTo(170, -340); c.lineTo(230 + (o.cluck ? 10 : 0), -322); c.lineTo(170, -306); c.fill(); if (o.cluck) { c.fillStyle = '#ffa800'; c.beginPath(); c.moveTo(172, -318); c.lineTo(220, -300); c.lineTo(170, -296); c.fill(); }
  c.fillStyle = '#e3263b'; c.beginPath(); c.ellipse(168, -288, 12, 20, 0, 0, TAU); c.fill();
  eyes(c, 120, -350, 13, o.eyes || 'open', t);
  c.restore();
}
export function drawCake(c, x, y, s, t, o = {}) {
  c.save(); c.translate(x, y); c.scale(s * (o.facing === -1 ? -1 : 1), s);
  const run = o.run ? t * 14 : 0;
  if (o.legs !== false) { shadowAt(c, 0, 0, 110, 0.28); for (const [sx, k] of [[-30, Math.sin(run)], [30, -Math.sin(run)]]) { c.strokeStyle = '#f2d2a9'; c.lineWidth = 12; c.lineCap = 'round'; c.beginPath(); c.moveTo(sx, -40); c.lineTo(sx + k * 24, -8); c.stroke(); blob(c, sx + k * 24 + 8, -6, 16, 8, '#ff6f9f'); } }
  const bob = o.run ? Math.abs(Math.sin(run)) * 10 : 0; c.translate(0, -bob - (o.legs !== false ? 36 : 0));
  const tier = (w, h, yy, col) => { c.fillStyle = lin(c, -w, 0, w, 0, [[0, shade(col, -0.2)], [0.35, shade(col, 0.25)], [1, shade(col, -0.25)]]); rrect(c, -w, yy - h, w * 2, h, 14); c.fill(); c.fillStyle = '#fff6fb'; c.beginPath(); c.moveTo(-w, yy - h + 6); for (let i = 0; i <= 8; i++) { const xx = -w + i * w / 4; c.quadraticCurveTo(xx - w / 8, yy - h + 22 + (i % 2) * 10, xx, yy - h + 8); } c.lineTo(w, yy - h); c.lineTo(-w, yy - h); c.fill(); };
  tier(110, 80, 0, '#ff9ec6'); tier(80, 66, -80, '#ffd1e6'); tier(52, 54, -146, '#ff9ec6');
  for (let i = 0; i < 3; i++) { c.fillStyle = ['#7fd6ff', '#ffd23f', '#4cd964'][i]; c.fillRect(-26 + i * 22, -230, 8, 32); c.fillStyle = '#ffb02e'; c.beginPath(); c.ellipse(-22 + i * 22, -238 + Math.sin(t * 20 + i) * 2, 5, 9, 0, 0, TAU); c.fill(); }
  c.fillStyle = '#e3263b'; for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(-80 + i * 40, -146, 8, 0, TAU); c.fill(); }
  eyes(c, 0, -42, 11, o.eyes || (o.run ? 'wide' : 'happy'), t); mouth(c, 0, -14, 26, o.mouth || 'open');
  c.restore();
}
export function drawUFO(c, x, y, s, t, o = {}) {
  c.save(); c.translate(x, y); c.scale(s, s);
  if (o.beam) { c.fillStyle = lin(c, 0, 20, 0, 420, [[0, 'rgba(160,255,200,.55)'], [1, 'rgba(160,255,200,0)']]); c.beginPath(); c.moveTo(-50, 20); c.lineTo(50, 20); c.lineTo(150, 420); c.lineTo(-150, 420); c.fill(); }
  blob(c, 0, -26, 60, 46, '#9be7ff', { stroke: '#4a7fa6' });
  c.fillStyle = lin(c, 0, -20, 0, 30, [[0, '#e6ecf5'], [1, '#7d8ca3']]); c.beginPath(); c.ellipse(0, 6, 150, 34, 0, 0, TAU); c.fill(); c.strokeStyle = '#4b5d77'; c.lineWidth = 4; c.stroke();
  for (let i = 0; i < 7; i++) { c.fillStyle = (Math.floor(t * 6) + i) % 2 ? '#ffe14d' : '#ff5d6c'; c.beginPath(); c.arc(-108 + i * 36, 12, 7, 0, TAU); c.fill(); }
  c.restore();
}
export function drawAlien(c, x, y, s, t, o = {}) {
  c.save(); c.translate(x, y - Math.abs(Math.sin(t * 5 + (o.ph || 0))) * 8 * s); c.scale(s, s);
  shadowAt(c, 0, 0, 34, 0.2);
  limb(c, -10, -40, -12, 0, 10, '#6fdc6f'); limb(c, 10, -40, 12, 0, 10, '#6fdc6f');
  blob(c, 0, -60, 28, 32, '#6fdc6f');
  limb(c, 22, -70, 44, -100 + Math.sin(t * 10) * 10, 9, '#6fdc6f');
  if (o.camera) { c.fillStyle = '#2a2a33'; rrect(c, -48, -88, 34, 24, 5); c.fill(); c.fillStyle = '#9be7ff'; c.beginPath(); c.arc(-31, -76, 7, 0, TAU); c.fill(); if ((t * 2 + (o.ph || 0)) % 2 < 0.12) { c.fillStyle = 'rgba(255,255,255,.95)'; c.beginPath(); c.arc(-31, -76, 40, 0, TAU); c.fill(); } }
  blob(c, 0, -118, 40, 34, '#7ff07f');
  for (const sx of [-1, 1]) { c.strokeStyle = '#4cbf4c'; c.lineWidth = 4; c.beginPath(); c.moveTo(sx * 14, -146); c.lineTo(sx * 24, -176); c.stroke(); blob(c, sx * 24, -180, 7, 7, '#ff8fb8'); }
  c.fillStyle = '#1b1b24'; for (const sx of [-1, 1]) { c.beginPath(); c.ellipse(sx * 15, -118, 10, 14, sx * 0.4, 0, TAU); c.fill(); } c.fillStyle = '#fff'; c.beginPath(); c.arc(-12, -124, 3, 0, TAU); c.arc(18, -124, 3, 0, TAU); c.fill();
  c.strokeStyle = '#1b6b1b'; c.lineWidth = 3; c.beginPath(); c.arc(0, -100, 9, 0.2, Math.PI - 0.2); c.stroke();
  c.restore();
}
export function drawCandy(c, x, y, s, rot, kind, col) {
  c.save(); c.translate(x, y); c.rotate(rot); c.scale(s, s);
  if (kind === 0) { // kẹo gói
    c.fillStyle = shade(col, 0.2); c.beginPath(); c.moveTo(-26, 0); c.lineTo(-46, -16); c.lineTo(-46, 16); c.closePath(); c.moveTo(26, 0); c.lineTo(46, -16); c.lineTo(46, 16); c.closePath(); c.fill();
    blob(c, 0, 0, 28, 20, col); c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 5; c.beginPath(); c.moveTo(-12, -16); c.lineTo(8, 16); c.stroke();
  } else if (kind === 1) { // kẹo mút
    c.strokeStyle = '#fff'; c.lineWidth = 8; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, 70); c.stroke();
    blob(c, 0, 0, 34, 34, col); c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 6; c.beginPath(); for (let a = 0; a < 14; a += 0.2) c.lineTo(Math.cos(a) * a * 2.2, Math.sin(a) * a * 2.2); c.stroke();
  } else { blob(c, 0, 0, 22, 22, col); c.fillStyle = 'rgba(255,255,255,.6)'; c.beginPath(); c.arc(-7, -8, 6, 0, TAU); c.fill(); }
  c.restore();
}
export function drawBalloonBunch(c, x, y, s, t) {
  const cols = ['#ff4b5c', '#ffd23f', '#2fa8ff', '#4cd964', '#a855f7'];
  for (let i = 0; i < 5; i++) {
    const bx = x + (i - 2) * 34 * s + Math.sin(t * 2 + i) * 6 * s, by = y - 150 * s - (i % 2) * 40 * s;
    c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo((x + bx) / 2 + 10, (y + by) / 2, bx, by + 34 * s); c.stroke();
    blob(c, bx, by, 30 * s, 36 * s, cols[i], { line: false });
    c.fillStyle = 'rgba(255,255,255,.55)'; c.beginPath(); c.ellipse(bx - 10 * s, by - 14 * s, 7 * s, 11 * s, -0.4, 0, TAU); c.fill();
  }
}

// ---------------- Bối cảnh (nhiều lớp, cuộn theo máy quay) ----------------
// camX: vị trí máy quay (điểm ảnh); candy: 0..1 mức "biến thành kẹo" cho cái kết
const wrap = (v, m) => ((v % m) + m) % m;
export function drawBackdrop(c, key, t, camX = 0, o = {}) {
  const P = (k) => -camX * k;
  c.save();
  switch (key) {
    case 'city': {
      c.fillStyle = lin(c, 0, 0, 0, H, [[0, '#1b1446'], [0.45, '#5a2f8f'], [0.75, '#ff7eb6'], [1, '#ffc58a']]); c.fillRect(0, 0, W, H);
      for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(255,255,255,${0.3 + hrand(i) * 0.6})`; c.fillRect(hrand(i, 1) * W, hrand(i, 2) * 300, 2, 2); }
      blob(c, 1250 + P(0.05), 170, 70, 70, '#ffe6f2', { line: false });
      for (let i = 0; i < 14; i++) { const x = wrap(i * 190 + P(0.25), 2660) - 330, h = 260 + hrand(i, 3) * 200; c.fillStyle = '#3a2470'; rrect(c, x, GROUND - h - 60, 120, h + 60, 30); c.fill(); }
      for (let i = 0; i < 12; i++) {
        const x = wrap(i * 230 + P(0.55), 2760) - 380, h = 280 + hrand(i, 5) * 260, w = 130 + hrand(i, 6) * 50;
        c.fillStyle = lin(c, x, 0, x + w, 0, [[0, '#2d3f8f'], [0.5, '#5b78d6'], [1, '#26337a']]); rrect(c, x, GROUND - h, w, h, 24); c.fill();
        c.fillStyle = '#7fe8ff'; c.beginPath(); c.ellipse(x + w / 2, GROUND - h, w * 0.6, 14, 0, 0, TAU); c.fill();
        for (let r = 0; r < Math.floor(h / 46); r++) for (let k = 0; k < 3; k++) { c.fillStyle = hrand(i * 31 + r, k) > 0.4 ? 'rgba(255,240,150,.85)' : 'rgba(120,200,255,.35)'; c.fillRect(x + 18 + k * (w - 36) / 3, GROUND - h + 30 + r * 46, (w - 60) / 3, 22); }
      }
      // xe bay
      for (let i = 0; i < 3; i++) { const fx = wrap(t * (90 + i * 50) + i * 600 + P(0.4), 2200) - 300, fy = 220 + i * 90; c.fillStyle = ['#ff5d8f', '#4ff0ff', '#ffd23f'][i]; rrect(c, fx, fy, 70, 22, 11); c.fill(); c.fillStyle = 'rgba(255,255,255,.7)'; c.fillRect(fx + 40, fy + 4, 18, 8); c.fillStyle = 'rgba(255,200,120,.5)'; c.fillRect(fx - 30, fy + 8, 30, 6); }
      // đường ray trên cao
      c.fillStyle = '#c9d3e3'; c.fillRect(0, 470, W, 14); for (let i = 0; i < 9; i++) c.fillRect(wrap(i * 220 + P(0.7), 1980) - 100, 484, 16, GROUND - 484);
      c.fillStyle = lin(c, 0, GROUND, 0, H, [[0, '#3c3f6e'], [1, '#1e1f3c']]); c.fillRect(0, GROUND, W, H - GROUND);
      c.fillStyle = '#4ff0ff'; for (let i = 0; i < 12; i++) c.fillRect(wrap(i * 180 + P(1), 2160) - 200, GROUND + 70, 90, 8);
      c.fillStyle = 'rgba(255,94,180,.6)'; c.fillRect(0, GROUND, W, 5);
      break; }
    case 'candy': {
      const sky = c.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#ffb8e0'); sky.addColorStop(0.6, '#ffe3f3'); sky.addColorStop(1, '#fff5e0'); c.fillStyle = sky; c.fillRect(0, 0, W, H);
      for (let i = 0; i < 6; i++) { const x = wrap(i * 330 + P(0.1) + t * 8, 1980) - 200, y = 90 + hrand(i) * 140; for (let k = 0; k < 4; k++) blob(c, x + k * 45, y + Math.sin(k) * 12, 50, 34, k % 2 ? '#ffd1ec' : '#fff0fa', { line: false }); }
      for (let i = 0; i < 7; i++) { const x = wrap(i * 300 + P(0.3), 2100) - 250; c.fillStyle = ['#ff9ec6', '#c39bff', '#9be7d8'][i % 3]; c.beginPath(); c.ellipse(x, GROUND, 230, 190 + hrand(i) * 60, 0, Math.PI, 0); c.fill(); }
      for (let i = 0; i < 8; i++) { const x = wrap(i * 260 + 80 + P(0.6), 2080) - 220, h = 200 + hrand(i, 4) * 120;
        if (i % 2) { c.strokeStyle = '#fff'; c.lineWidth = 16; c.beginPath(); c.moveTo(x, GROUND); c.lineTo(x, GROUND - h); c.arc(x + 34, GROUND - h, 34, Math.PI, 0); c.stroke(); c.strokeStyle = '#ff4b5c'; c.setLineDash([16, 16]); c.stroke(); c.setLineDash([]); }
        else { c.strokeStyle = '#fff'; c.lineWidth = 10; c.beginPath(); c.moveTo(x, GROUND); c.lineTo(x, GROUND - h); c.stroke(); drawCandy(c, x, GROUND - h, 1.6, t * 0.3, 1, ['#ff5d8f', '#ffd23f', '#4ff0c0', '#a855f7'][i % 4]); } }
      c.fillStyle = lin(c, 0, GROUND, 0, H, [[0, '#8a4a2a'], [1, '#5a2a14']]); c.fillRect(0, GROUND, W, H - GROUND);
      c.fillStyle = '#ff9ec6'; c.beginPath(); c.moveTo(0, GROUND); for (let x = 0; x <= W; x += 40) c.quadraticCurveTo(x + 20, GROUND + 26 + Math.sin(x + P(1) * 0.05) * 4, x + 40, GROUND); c.lineTo(W, GROUND - 4); c.lineTo(0, GROUND - 4); c.fill();
      for (let i = 0; i < 16; i++) { c.fillStyle = ['#ffd23f', '#4ff0c0', '#ff5d8f', '#7fd6ff'][i % 4]; rrect(c, wrap(i * 110 + P(1), 1760) - 80, GROUND + 60 + hrand(i) * 70, 26, 10, 5); c.fill(); }
      break; }
    case 'jungle': {
      c.fillStyle = lin(c, 0, 0, 0, H, [[0, '#ff9a5a'], [0.5, '#ffd29a'], [1, '#c9f0a0']]); c.fillRect(0, 0, W, H);
      const vx = 1100 + P(0.08); c.fillStyle = '#7a4a5a'; c.beginPath(); c.moveTo(vx - 320, GROUND - 120); c.lineTo(vx - 60, 250); c.lineTo(vx + 60, 250); c.lineTo(vx + 320, GROUND - 120); c.fill(); c.fillStyle = '#ff6b3d'; c.beginPath(); c.moveTo(vx - 60, 250); c.lineTo(vx - 30, 300); c.lineTo(vx, 270); c.lineTo(vx + 30, 310); c.lineTo(vx + 60, 250); c.fill();
      for (let i = 0; i < 5; i++) { const k = (t * 0.25 + i / 5) % 1; c.fillStyle = `rgba(120,110,130,${0.5 * (1 - k)})`; c.beginPath(); c.arc(vx + Math.sin(i * 2 + t) * 30 * k, 240 - k * 220, 30 + k * 70, 0, TAU); c.fill(); }
      // khủng long cổ dài phía xa
      const dx = wrap(300 + P(0.2) + t * 12, 2200) - 300; c.fillStyle = '#5f8f6a'; c.beginPath(); c.ellipse(dx, GROUND - 160, 120, 60, 0, 0, TAU); c.fill(); c.lineWidth = 34; c.strokeStyle = '#5f8f6a'; c.lineCap = 'round'; c.beginPath(); c.moveTo(dx + 80, GROUND - 190); c.quadraticCurveTo(dx + 160, GROUND - 330, dx + 200 + Math.sin(t) * 10, GROUND - 380); c.stroke(); c.beginPath(); c.moveTo(dx - 100, GROUND - 160); c.quadraticCurveTo(dx - 200, GROUND - 120, dx - 260, GROUND - 150); c.stroke(); c.fillRect(dx - 70, GROUND - 130, 30, 110); c.fillRect(dx + 40, GROUND - 130, 30, 110);
      for (let i = 0; i < 9; i++) { const x = wrap(i * 230 + P(0.55), 2070) - 230, h = 300 + hrand(i) * 140; c.strokeStyle = '#7a4a2a'; c.lineWidth = 22; c.beginPath(); c.moveTo(x, GROUND); c.quadraticCurveTo(x + 30, GROUND - h / 2, x + 10, GROUND - h); c.stroke();
        for (let k = 0; k < 6; k++) { const a = k / 6 * TAU + Math.sin(t + i) * 0.05; c.fillStyle = k % 2 ? '#2f9a4a' : '#3fbf5a'; c.beginPath(); c.ellipse(x + 10 + Math.cos(a) * 70, GROUND - h + Math.sin(a) * 26 + 20, 85, 22, a, 0, TAU); c.fill(); } }
      c.fillStyle = lin(c, 0, GROUND, 0, H, [[0, '#5fbf4a'], [1, '#2f7a2a']]); c.fillRect(0, GROUND, W, H - GROUND);
      for (let i = 0; i < 20; i++) { const x = wrap(i * 95 + P(1.1), 1900) - 150; c.fillStyle = i % 2 ? '#2f8f3a' : '#4fbf4a'; for (let k = -2; k <= 2; k++) { c.beginPath(); c.ellipse(x + k * 14, GROUND + 4, 10, 46, k * 0.35, 0, TAU); c.fill(); } }
      break; }
    case 'planet': {
      c.fillStyle = lin(c, 0, 0, 0, H, [[0, '#06041a'], [0.6, '#2a1a5a'], [1, '#5a2a7a']]); c.fillRect(0, 0, W, H);
      for (let i = 0; i < 120; i++) { const tw = 0.5 + 0.5 * Math.sin(t * 3 + i); c.fillStyle = `rgba(255,255,255,${0.3 + tw * 0.6})`; c.beginPath(); c.arc(wrap(hrand(i) * W + P(0.03), W), hrand(i, 2) * 600, 1 + hrand(i, 3) * 1.8, 0, TAU); c.fill(); }
      const px = 1200 + P(0.06); blob(c, px, 210, 120, 120, '#ff9a5a', { line: false }); c.strokeStyle = 'rgba(255,220,160,.8)'; c.lineWidth = 12; c.beginPath(); c.ellipse(px, 210, 200, 40, -0.3, 0, TAU); c.stroke();
      blob(c, 300 + P(0.1), 150, 50, 50, '#7fd6ff', { line: false });
      for (let i = 0; i < 5; i++) { const x = wrap(i * 420 + P(0.4), 2100) - 200; c.fillStyle = '#6a3a9a'; c.beginPath(); c.ellipse(x, GROUND, 300, 120 + hrand(i) * 60, 0, Math.PI, 0); c.fill(); }
      c.fillStyle = lin(c, 0, GROUND, 0, H, [[0, '#9a5ac9'], [1, '#4a2a7a']]); c.fillRect(0, GROUND, W, H - GROUND);
      for (let i = 0; i < 10; i++) { const x = wrap(i * 200 + P(1), 2000) - 200; c.fillStyle = 'rgba(60,20,100,.5)'; c.beginPath(); c.ellipse(x, GROUND + 50 + hrand(i) * 80, 60, 16, 0, 0, TAU); c.fill(); }
      for (let i = 0; i < 8; i++) { const x = wrap(i * 260 + 100 + P(0.8), 2080) - 200; for (let k = 0; k < 3; k++) { c.fillStyle = `hsla(${180 + i * 20},90%,70%,.85)`; c.beginPath(); c.moveTo(x + k * 22 - 12, GROUND); c.lineTo(x + k * 22, GROUND - 60 - k * 20 - hrand(i, k) * 30); c.lineTo(x + k * 22 + 12, GROUND); c.fill(); } }
      break; }
    case 'castle': {
      c.fillStyle = lin(c, 0, 0, 0, H, [[0, '#6ec3ff'], [0.7, '#c9ecff'], [1, '#ffffff']]); c.fillRect(0, 0, W, H);
      c.lineWidth = 22; ['#ff4b5c', '#ff9f1c', '#ffd23f', '#4cd964', '#2fa8ff', '#a855f7'].forEach((col, i) => { c.strokeStyle = col; c.globalAlpha = 0.45; c.beginPath(); c.arc(400 + P(0.05), GROUND + 100, 560 - i * 22, Math.PI, 0); c.stroke(); }); c.globalAlpha = 1;
      for (let i = 0; i < 5; i++) { const x = wrap(i * 380 + P(0.08) + t * 6, 1900) - 200; for (let k = 0; k < 3; k++) blob(c, x + k * 50, 120 + hrand(i) * 80, 50, 32, '#ffffff', { line: false }); }
      c.fillStyle = '#7fcf6a'; c.beginPath(); c.ellipse(1050 + P(0.25), GROUND, 520, 260, 0, Math.PI, 0); c.fill();
      const cx = 1050 + P(0.25), cy = GROUND - 240;
      const tower = (x, y, w, h, roof) => { c.fillStyle = lin(c, x, 0, x + w, 0, [[0, '#e9d8ff'], [0.5, '#fff'], [1, '#c9b0f0']]); c.fillRect(x, y, w, h); c.fillStyle = roof; c.beginPath(); c.moveTo(x - 12, y); c.lineTo(x + w / 2, y - w * 1.3); c.lineTo(x + w + 12, y); c.fill(); c.strokeStyle = '#7a5a9a'; c.lineWidth = 2; c.beginPath(); c.moveTo(x + w / 2, y - w * 1.3); c.lineTo(x + w / 2, y - w * 1.3 - 40); c.stroke(); c.fillStyle = '#ff4b5c'; c.beginPath(); c.moveTo(x + w / 2, y - w * 1.3 - 40); c.lineTo(x + w / 2 + 28 + Math.sin(t * 5) * 4, y - w * 1.3 - 32); c.lineTo(x + w / 2, y - w * 1.3 - 24); c.fill(); c.fillStyle = '#5a3a8a'; rrect(c, x + w / 2 - 8, y + 30, 16, 26, 8); c.fill(); };
      c.fillStyle = '#f3e9ff'; c.fillRect(cx - 160, cy, 320, 200); tower(cx - 210, cy - 60, 80, 260, '#ff6fa8'); tower(cx + 130, cy - 60, 80, 260, '#ff6fa8'); tower(cx - 50, cy - 160, 100, 220, '#a855f7');
      c.fillStyle = '#5a3a8a'; c.beginPath(); c.arc(cx, cy + 200, 40, Math.PI, 0); c.fill();
      for (let i = 0; i < 8; i++) { const x = wrap(i * 260 + P(0.7), 2080) - 200; c.fillStyle = '#6a4a2a'; c.fillRect(x - 10, GROUND - 120, 20, 120); blob(c, x, GROUND - 160, 70, 60, i % 2 ? '#4cbf5a' : '#5fd36a', { line: false }); for (let k = 0; k < 3; k++) { c.fillStyle = '#ff8fb8'; c.beginPath(); c.arc(x - 30 + k * 30, GROUND - 170 + hrand(i, k) * 30, 7, 0, TAU); c.fill(); } }
      c.fillStyle = lin(c, 0, GROUND, 0, H, [[0, '#7fdc6a'], [1, '#4aa84a']]); c.fillRect(0, GROUND, W, H - GROUND);
      c.fillStyle = '#f2d9a9'; c.beginPath(); c.moveTo(0, GROUND + 70); c.quadraticCurveTo(W / 2, GROUND + 40, W, GROUND + 80); c.lineTo(W, GROUND + 130); c.quadraticCurveTo(W / 2, GROUND + 100, 0, GROUND + 130); c.fill();
      break; }
    case 'ocean': {
      c.fillStyle = lin(c, 0, 0, 0, H, [[0, '#3fd0ff'], [0.5, '#1a7fc9'], [1, '#0a3a7a']]); c.fillRect(0, 0, W, H);
      c.globalAlpha = 0.18; c.fillStyle = '#fff'; for (let i = 0; i < 6; i++) { const x = 200 + i * 260 + Math.sin(t * 0.5 + i) * 40; c.beginPath(); c.moveTo(x, 0); c.lineTo(x + 80, 0); c.lineTo(x + 260, H); c.lineTo(x + 120, H); c.fill(); } c.globalAlpha = 1;
      for (let i = 0; i < 6; i++) { const fx = wrap(i * 300 - t * (40 + i * 10) + P(0.3), 2000) - 200, fy = 200 + hrand(i) * 300; c.save(); c.translate(fx, fy); c.scale(-1, 1); c.fillStyle = ['#ffd23f', '#ff7a3d', '#ff5d8f'][i % 3]; c.beginPath(); c.ellipse(0, 0, 34, 20, 0, 0, TAU); c.fill(); c.beginPath(); c.moveTo(-30, 0); c.lineTo(-54, -16 + Math.sin(t * 10 + i) * 6); c.lineTo(-54, 16 + Math.sin(t * 10 + i) * 6); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(16, -4, 6, 0, TAU); c.fill(); c.fillStyle = '#1b1b24'; c.beginPath(); c.arc(18, -4, 3, 0, TAU); c.fill(); c.restore(); }
      for (let i = 0; i < 10; i++) { const x = wrap(i * 200 + P(0.6), 2000) - 200; const h = 160 + hrand(i) * 140; c.strokeStyle = i % 2 ? '#2fbf7a' : '#4fd38a'; c.lineWidth = 14; c.lineCap = 'round'; c.beginPath(); c.moveTo(x, GROUND); for (let k = 1; k <= 6; k++) c.lineTo(x + Math.sin(t * 2 + k + i) * 14, GROUND - h * k / 6); c.stroke(); }
      c.fillStyle = lin(c, 0, GROUND, 0, H, [[0, '#f2d9a9'], [1, '#c9a46a']]); c.fillRect(0, GROUND, W, H - GROUND);
      for (let i = 0; i < 8; i++) { const x = wrap(i * 250 + 120 + P(1), 2000) - 200; c.fillStyle = ['#ff6f8f', '#ff9f1c', '#c39bff'][i % 3]; for (let k = 0; k < 5; k++) { c.beginPath(); c.ellipse(x + (k - 2) * 18, GROUND - 30 - Math.abs(k - 2) * -10, 12, 40 - Math.abs(k - 2) * 8, (k - 2) * 0.3, 0, TAU); c.fill(); } }
      for (let i = 0; i < 18; i++) { const k = (t * 0.2 + hrand(i)) % 1; c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 2; c.beginPath(); c.arc(wrap(hrand(i, 2) * W + P(0.5), W), H - k * H, 4 + hrand(i, 3) * 8, 0, TAU); c.stroke(); }
      break; }
    default: c.fillStyle = '#222'; c.fillRect(0, 0, W, H);
  }
  // phép màu biến mọi thứ thành kẹo
  if (o.candy > 0) {
    c.globalAlpha = Math.min(1, o.candy); c.fillStyle = lin(c, 0, 0, 0, H, [[0, 'rgba(255,170,220,.55)'], [1, 'rgba(255,220,240,.35)']]); c.fillRect(0, 0, W, H); c.globalAlpha = 1;
    const n = Math.floor(o.candy * 40);
    for (let i = 0; i < n; i++) drawCandy(c, hrand(i, 7) * W, 200 + hrand(i, 8) * (GROUND - 200), 0.7 + hrand(i, 9) * 0.5, t + i, i % 3, ['#ff5d8f', '#ffd23f', '#4ff0c0', '#a855f7', '#7fd6ff'][i % 5]);
    c.fillStyle = 'rgba(255,255,255,.85)'; c.fillRect(0, GROUND - 6, W * Math.min(1, o.candy * 1.2), 10);
  }
  c.restore();
}

// ---------------- Phim trường (màn chiếu của giáo viên) ----------------
// st: { choices, added: {slot: thời điểm thêm}, dim, rec }
export function drawStudio(c, w, h, t, st = {}) {
  c.save();
  const k = st.cover ? Math.max(w / W, h / H) : Math.min(w / W, h / H); const ox = (w - W * k) / 2, oy = st.cover ? Math.min(0, h - H * k) * 0.35 : (h - H * k) / 2;
  c.fillStyle = '#120a24'; c.fillRect(0, 0, w, h);
  c.translate(ox, oy); c.scale(k, k);
  // tường & khung giàn đèn
  c.fillStyle = lin(c, 0, 0, 0, 600, [[0, '#1f1440'], [1, '#3a2466']]); c.fillRect(-400, 0, W + 800, 620);
  c.strokeStyle = '#59627a'; c.lineWidth = 10; c.beginPath(); c.moveTo(-400, 50); c.lineTo(W + 400, 50); c.stroke();
  for (let i = 0; i < 10; i++) { c.strokeStyle = '#45506a'; c.lineWidth = 3; c.beginPath(); c.moveTo(i * 180 - 40, 40); c.lineTo(i * 180 + 50, 60); c.stroke(); }
  // màn LED
  const sx = 330, sy = 100, sw = 940, sh = 470;
  c.fillStyle = '#0a0a14'; rrect(c, sx - 18, sy - 18, sw + 36, sh + 36, 18); c.fill();
  c.save(); rrect(c, sx, sy, sw, sh, 8); c.clip();
  const setting = st.choices?.setting;
  if (setting) { c.save(); c.translate(sx, sy); c.scale(sw / W, sh / H); drawBackdrop(c, setting, t, t * 30); c.restore(); }
  else { const bars = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0']; bars.forEach((col, i) => { c.fillStyle = col; c.fillRect(sx + i * sw / 7, sy, sw / 7 + 1, sh * 0.7); }); c.fillStyle = '#1a1a2a'; c.fillRect(sx, sy + sh * 0.7, sw, sh * 0.3); c.fillStyle = '#fff'; c.font = '900 46px Baloo, system-ui'; c.textAlign = 'center'; c.fillText('CHỜ CHỌN BỐI CẢNH', sx + sw / 2, sy + sh * 0.88); }
  c.fillStyle = 'rgba(0,0,0,.12)'; for (let y = sy; y < sy + sh; y += 4) c.fillRect(sx, y, sw, 1);
  c.restore();
  c.strokeStyle = '#2a2a3a'; c.lineWidth = 6; rrect(c, sx - 18, sy - 18, sw + 36, sh + 36, 18); c.stroke();
  // sàn sân khấu gỗ phối cảnh
  c.fillStyle = lin(c, 0, 600, 0, H, [[0, '#7a4a2a'], [1, '#3a2010']]); c.beginPath(); c.moveTo(-400, H); c.lineTo(120, 610); c.lineTo(W - 120, 610); c.lineTo(W + 400, H); c.fill();
  c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = 2; for (let i = -8; i <= 8; i++) { c.beginPath(); c.moveTo(W / 2 + i * 90, 610); c.lineTo(W / 2 + i * 260, H); c.stroke(); }
  c.fillStyle = '#ffc928'; c.fillRect(120, 606, W - 240, 6);
  // phần tử đã chọn đứng trên sân khấu
  const ch = st.choices || {}, ad = st.added || {};
  const pop = (slot) => ad[slot] ? easeOutBack((t - ad[slot]) / 0.8) : 1;
  if (ch.vehicle) { const p = pop('vehicle'); drawVehicle(c, ch.vehicle, 1120 + (1 - p) * 600, 800, 0.62, t, { alt: 50, wheelSpeed: p < 1 ? 10 : 0 }); }
  if (ch.prop) { const p = pop('prop'); c.fillStyle = '#2a2a3a'; c.fillRect(380, 720, 90, 90); c.fillStyle = '#ffc928'; c.fillRect(380, 716, 90, 8); drawProp(c, ch.prop, 425, 660 - (1 - p) * 500, 0.8, t); }
  if (ch.event) { const p = pop('event'); c.save(); c.globalAlpha = Math.min(1, p); const ex = 1445, ey = 300; c.fillStyle = '#0a0a14'; rrect(c, ex - 110, ey - 90, 220, 150, 12); c.fill(); c.save(); rrect(c, ex - 100, ey - 80, 200, 130, 8); c.clip(); c.fillStyle = '#26164a'; c.fillRect(ex - 100, ey - 80, 200, 130); drawEventIcon(c, ch.event, ex, ey + 40, 0.32, t); c.restore(); c.restore(); }
  if (ch.actor) { const p = pop('actor'); drawActor(c, ch.actor, 760, 800 + (1 - Math.min(1, p)) * 300, 0.95, t, { pose: p < 1 ? 'cheer' : 'wave', costume: ch.costume }); }
  if (ch.sidekick) { const p = pop('sidekick'); drawActor(c, ch.sidekick, 610 - (1 - Math.min(1, p)) * 700, 810, 0.7, t + 1, { pose: p < 1 ? 'run' : 'idle' }); }
  if (ch.ending) { const p = pop('ending'); c.globalAlpha = Math.min(1, p); c.fillStyle = '#ffc928'; c.font = '900 40px Baloo, system-ui'; c.textAlign = 'center'; c.fillText('★ HẾT ★', 800, 80); c.globalAlpha = 1; }
  // máy quay & ghế đạo diễn (tiền cảnh)
  drawCamera(c, 150, H - 10, 1, t, st.rec);
  drawDirectorChair(c, W - 170, H - 10, 1);
  // đèn chiếu
  for (const [lx, col] of [[230, 'rgba(255,240,180,'], [W - 230, 'rgba(180,220,255,']]) {
    const a = 0.1 + 0.04 * Math.sin(t * 2 + lx); c.fillStyle = lin(c, lx, 60, lx, H, [[0, col + (a * 2) + ')'], [1, col + '0)']]); c.beginPath(); c.moveTo(lx - 20, 70); c.lineTo(lx + 20, 70); c.lineTo(lx + (lx < W / 2 ? 700 : -300), H); c.lineTo(lx + (lx < W / 2 ? 300 : -700), H); c.fill();
    c.fillStyle = '#2a2a3a'; rrect(c, lx - 40, 46, 80, 60, 12); c.fill(); blob(c, lx, 96, 26, 12, '#fff8d0', { line: false });
  }
  if (st.dim) { c.fillStyle = `rgba(10,5,25,${st.dim})`; c.fillRect(-400, -100, W + 800, H + 200); }
  c.restore();
}
export function drawCamera(c, x, y, s, t, rec) {
  c.save(); c.translate(x, y); c.scale(s, s);
  c.strokeStyle = '#2a2a33'; c.lineWidth = 12; c.lineCap = 'round'; c.beginPath(); c.moveTo(0, -170); c.lineTo(-70, 0); c.moveTo(0, -170); c.lineTo(70, 0); c.moveTo(0, -170); c.lineTo(0, 0); c.stroke();
  c.fillStyle = lin(c, -90, -290, 90, -170, [[0, '#4a4a5a'], [1, '#1a1a24']]); rrect(c, -90, -290, 170, 110, 16); c.fill();
  c.fillStyle = '#1a1a24'; c.beginPath(); c.moveTo(80, -270); c.lineTo(150, -300); c.lineTo(150, -170); c.lineTo(80, -200); c.fill(); blob(c, 152, -235, 14, 64, '#3a4a6a', { line: false });
  for (const rx of [-50, 30]) { c.save(); c.translate(rx, -330); c.rotate(t * 3); blob(c, 0, 0, 48, 48, '#2a2a33'); c.fillStyle = '#4a4a5a'; for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(Math.cos(i * TAU / 5) * 26, Math.sin(i * TAU / 5) * 26, 9, 0, TAU); c.fill(); } c.restore(); }
  if (rec) { c.fillStyle = Math.floor(t * 2) % 2 ? '#ff2d3d' : '#7a1020'; c.beginPath(); c.arc(-62, -262, 10, 0, TAU); c.fill(); c.fillStyle = '#fff'; c.font = '900 20px system-ui'; c.textAlign = 'left'; c.fillText('REC', -46, -255); }
  c.restore();
}
export function drawDirectorChair(c, x, y, s) {
  c.save(); c.translate(x, y); c.scale(s, s);
  c.strokeStyle = '#7a4a2a'; c.lineWidth = 12; c.beginPath(); c.moveTo(-80, 0); c.lineTo(60, -170); c.moveTo(80, 0); c.lineTo(-60, -170); c.moveTo(-70, -170); c.lineTo(-70, -320); c.moveTo(70, -170); c.lineTo(70, -320); c.stroke();
  c.fillStyle = '#1a1a24'; c.fillRect(-82, -186, 164, 26); c.fillRect(-76, -310, 152, 70);
  c.fillStyle = '#ffc928'; c.font = '900 30px Baloo, system-ui'; c.textAlign = 'center'; c.fillText('ĐẠO DIỄN', 0, -264);
  // bảng clapper dựng cạnh ghế
  c.save(); c.translate(-120, 0); c.rotate(-0.15); c.fillStyle = '#1a1a24'; c.fillRect(-60, -70, 120, 70); c.fillStyle = '#fff'; c.font = '700 14px system-ui'; c.fillText('CẢNH 1 · LẦN 1', 0, -26);
  c.translate(-60, -70); c.rotate(-0.25); for (let i = 0; i < 6; i++) { c.fillStyle = i % 2 ? '#fff' : '#1a1a24'; c.fillRect(i * 20, -18, 20, 18); } c.restore();
  c.restore();
}
// biểu tượng biến cố (dùng cho phim trường, thẻ bỏ phiếu)
export function drawEventIcon(c, key, x, y, s, t) {
  switch (key) {
    case 'robots': for (let i = 0; i < 3; i++) drawActor(c, 'robot', x + (i - 1) * 150 * s, y, s * 0.9, t + i * 0.3, { pose: 'dance', noShadow: true }); break;
    case 'chicken': drawChicken(c, x - 30 * s, y, s * 0.5, t); break;
    case 'runcake': drawCake(c, x, y, s * 0.75, t, { run: true }); break;
    case 'aliens': drawUFO(c, x, y - 240 * s, s * 0.8, t, { beam: true }); drawAlien(c, x - 70 * s, y, s * 0.8, t, { camera: true }); drawAlien(c, x + 70 * s, y, s * 0.8, t, { ph: 1 }); break;
    case 'candyrain': for (let i = 0; i < 9; i++) drawCandy(c, x + (hrand(i) - 0.5) * 360 * s, y - 40 * s - ((t * 120 + i * 60) % 260) * s, s, t + i, i % 3, ['#ff5d8f', '#ffd23f', '#4ff0c0', '#a855f7'][i % 4]); break;
    case 'babies': drawActor(c, 'panda', x - 80 * s, y, s * 0.8, t, { baby: true, pose: 'idle', noShadow: true }); drawActor(c, 'cat', x + 80 * s, y, s * 0.8, t + 1, { baby: true, pose: 'cheer', noShadow: true }); break;
  }
}
