// Siêu Cú Sút – bộ dựng hình sân vận động 2.5D (Canvas) và trình diễn cú sút.
// Phối cảnh thật: mọi vật có tọa độ mét (x ngang, y cao, z tính từ vạch vôi về phía người sút) và được chiếu
// qua một máy quay có thể tiến, lùi, lia theo quả bóng. Khán đài, biển quảng cáo, khung thành, lưới (rung khi
// bóng chạm), thủ môn, cầu thủ và quả bóng đều vẽ bằng mã – nguyên bản. Kết quả cú sút do máy chủ quyết định;
// lớp này chỉ diễn lại đúng quỹ đạo, pha bay người của thủ môn và hậu quả va chạm.
import * as F from './shared/football.mjs';
import { drawActor, blob, lin, rrect, star, shade, hrand, TAU, ease } from './film.js';
import { avatarImage, COLORS } from './art.js';
import { sfx } from './audio.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const G = 9.8;
const GW2 = F.GOAL_W / 2, GH = F.GOAL_H, NET_D = 1.9, NET_BACK_H = 1.9;

// ================= Khán đài dựng sẵn (vẽ một lần, chiếu như một mặt phẳng ở xa) =================
const STAND = { z: -15, x0: -48, x1: 48, y0: 0.4, y1: 12.5, ppm: 18 };
const CAM0 = { x: 0, y: 2.4, z: 20 };
let standSheets = null;
function buildStands() {
  if (standSheets) return standSheets;
  const w = Math.round((STAND.x1 - STAND.x0) * STAND.ppm), h = Math.round((STAND.y1 - STAND.y0) * STAND.ppm);
  const make = (arms) => {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const c = cv.getContext('2d');
    const Y = (y) => h - (y - STAND.y0) * STAND.ppm; const X = (x) => (x - STAND.x0) * STAND.ppm;
    // kết cấu khán đài
    c.fillStyle = lin(c, 0, 0, 0, h, [[0, '#1c1f4a'], [0.5, '#262a63'], [1, '#30357a']]); c.fillRect(0, 0, w, h);
    const rows = 12;
    for (let i = 0; i < rows; i++) {
      const y = STAND.y0 + 0.8 + i * 0.98; const yy = Y(y);
      c.fillStyle = i % 2 ? '#2c3277' : '#343b8a'; c.fillRect(0, yy - 14, w, 14);
      c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(0, yy, w, 3);
      // khán giả
      for (let x = STAND.x0 + 0.4; x < STAND.x1; x += 0.62) {
        const k = i * 1000 + Math.round(x * 10); const r = hrand(k, 1);
        if (r < 0.06) continue;
        const px = X(x + (hrand(k, 2) - 0.5) * 0.2); const py = yy - 14;
        const zone = x < -16 ? 0 : x > 16 ? 1 : 2; // hai khối cổ động viên mang màu riêng
        const cols = [['#ef3b3b', '#ff7a7a', '#ffffff'], ['#2f7cf6', '#7fb0ff', '#ffffff'], ['#ffc21a', '#7ee06a', '#ff5fa2', '#3fa9f5', '#ffffff', '#a855f7']][zone];
        const shirt = cols[Math.floor(hrand(k, 3) * cols.length)];
        const skin = ['#ffd9b8', '#f2c299', '#d99a6c', '#a86b45', '#ffe1c8'][Math.floor(hrand(k, 4) * 5)];
        c.fillStyle = shirt; rrect(c, px - 4.5, py - 3, 9, 10, 3); c.fill();
        c.fillStyle = skin; c.beginPath(); c.arc(px, py - 6, 3.6, 0, TAU); c.fill();
        if (hrand(k, 5) < 0.3) { c.fillStyle = ['#2a1a2e', '#6b3b1c', '#e8b44a', '#2a1a2e'][Math.floor(hrand(k, 6) * 4)]; c.beginPath(); c.arc(px, py - 7.5, 3.6, Math.PI, TAU); c.fill(); }
        const up = arms && hrand(k, 7) < 0.75;
        c.strokeStyle = skin; c.lineWidth = 2; c.lineCap = 'round'; c.beginPath();
        if (up) { c.moveTo(px - 4, py - 1); c.lineTo(px - 7, py - 12); c.moveTo(px + 4, py - 1); c.lineTo(px + 7, py - 12); }
        else { c.moveTo(px - 4, py); c.lineTo(px - 6, py + 5); c.moveTo(px + 4, py); c.lineTo(px + 6, py + 5); }
        c.stroke();
        if (arms && hrand(k, 8) < 0.06) { c.fillStyle = shirt; c.fillRect(px + 6, py - 22, 14, 9); c.strokeStyle = '#ddd'; c.lineWidth = 1; c.beginPath(); c.moveTo(px + 6, py - 22); c.lineTo(px + 6, py - 4); c.stroke(); }
      }
    }
    // băng rôn cổ vũ
    const banners = [['TRI THỨC LÀ SỨC MẠNH', '#ffc21a', '#3a1c00'], ['CỐ LÊN LỚP MÌNH!', '#ff4b5c', '#fff'], ['SIÊU CÚ SÚT', '#2f7cf6', '#fff'], ['HỌC VUI – SÚT HAY', '#7ee06a', '#103a10']];
    banners.forEach(([t, bg, fg], i) => {
      const x = X(-40 + i * 26), y = Y(STAND.y0 + 1.6 + (i % 2) * 6.8);
      c.save(); c.translate(x, y); c.rotate((i % 2 ? 1 : -1) * 0.03);
      c.fillStyle = bg; rrect(c, -70, -11, 140, 22, 3); c.fill(); c.fillStyle = fg; c.font = '900 12px Baloo, system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, 0, 1); c.restore();
    });
    // mái che & cột đèn
    c.fillStyle = '#14163a'; c.fillRect(0, 0, w, 18);
    for (const fx of [-34, 34]) {
      const x = X(fx); c.fillStyle = '#5c6684'; c.fillRect(x - 3, 0, 6, h * 0.25);
    }
    return cv;
  };
  standSheets = [make(false), make(true)];
  return standSheets;
}

// ================= Thủ môn bạch tuộc (vẽ riêng vì không có chân tay như các bạn khác) =================
export function drawOctopus(c, x, y, s, t, o = {}) {
  const body = o.color || '#e2507a';
  c.save(); c.translate(x, y); c.scale(s, s); c.rotate(o.rot || 0);
  // tám xúc tu
  const reach = o.reach || null;
  for (let i = 0; i < 8; i++) {
    const a = -Math.PI * 0.95 + (i / 7) * Math.PI * 0.9 + Math.PI; // tỏa ra phía dưới
    const base = { x: Math.cos(a) * 44, y: -70 + Math.sin(a) * 18 };
    let ex = Math.cos(a) * 110, ey = 0;
    const wav = Math.sin(t * 5 + i) * 14;
    const up = o.pose === 'reach' || o.pose === 'ready' ? (i === 0 || i === 7 ? 1 : i === 1 || i === 6 ? 0.6 : 0) : o.pose === 'cheer' ? (i % 2 ? 1 : 0.2) : 0;
    if (up) { ex = Math.cos(a) * 150; ey = -190 * up; }
    if (reach && (i === (reach.dx < 0 ? 0 : 7) || i === (reach.dx < 0 ? 1 : 6))) { ex = reach.dx / s; ey = reach.dy / s; }
    c.strokeStyle = shade(body, -0.2); c.lineCap = 'round';
    c.lineWidth = 26; c.beginPath(); c.moveTo(base.x, base.y); c.quadraticCurveTo((base.x + ex) / 2 + wav, (base.y + ey) / 2 + 30, ex, ey); c.stroke();
    c.strokeStyle = body; c.lineWidth = 20; c.stroke();
    c.fillStyle = '#ffc0d4'; for (let k = 1; k < 4; k++) { const u = k / 4; const px = lerp(base.x, ex, u) + wav * Math.sin(u * Math.PI) * 0.5, py = lerp(base.y, ey, u) + 30 * Math.sin(u * Math.PI) * 0.5; c.beginPath(); c.arc(px, py + 4, 3.5, 0, TAU); c.fill(); }
    if (up || (reach && (i === 0 || i === 7 || i === 1 || i === 6))) { blob(c, ex, ey, 18, 18, o.gloves || '#ffe14d'); c.fillStyle = '#fff'; c.fillRect(ex - 12, ey + 7, 24, 5); }
  }
  // thân (đầu tròn to)
  const g = c.createRadialGradient(-30, -190, 20, 0, -150, 120);
  g.addColorStop(0, shade(body, 0.45)); g.addColorStop(0.6, body); g.addColorStop(1, shade(body, -0.35));
  c.fillStyle = g; c.beginPath(); c.ellipse(0, -150 + Math.sin(t * 3) * 4, 84, 100, 0, 0, TAU); c.fill(); c.strokeStyle = shade(body, -0.5); c.lineWidth = 4; c.stroke();
  for (let i = 0; i < 6; i++) { c.fillStyle = shade(body, 0.25); c.beginPath(); c.arc(-40 + hrand(i, 3) * 80, -210 + hrand(i, 4) * 50, 6 + hrand(i, 5) * 5, 0, TAU); c.fill(); }
  // áo đấu (băng ngang) và số 1
  c.fillStyle = o.kit || '#5b5bf0'; c.beginPath(); c.ellipse(0, -92, 70, 26, 0, 0, Math.PI); c.fill();
  c.fillStyle = '#fff'; c.font = '900 26px Baloo, system-ui'; c.textAlign = 'center'; c.fillText('1', 0, -76);
  // mắt
  const eyesMode = o.eyes || (o.pose === 'reach' ? 'wide' : o.pose === 'cheer' ? 'happy' : o.pose === 'sad' ? 'dizzy' : 'open');
  for (const sx of [-1, 1]) {
    const ex = sx * 30, ey = -150;
    if (eyesMode === 'happy') { c.strokeStyle = '#26163a'; c.lineWidth = 6; c.beginPath(); c.arc(ex, ey + 6, 13, Math.PI * 1.15, Math.PI * 1.85); c.stroke(); continue; }
    if (eyesMode === 'dizzy') { c.strokeStyle = '#26163a'; c.lineWidth = 4; c.beginPath(); for (let a = 0; a < 9; a += 0.3) c.lineTo(ex + Math.cos(a + t * 8) * a * 1.6, ey + Math.sin(a + t * 8) * a * 1.6); c.stroke(); continue; }
    const r = eyesMode === 'wide' ? 22 : 18;
    c.fillStyle = '#fff'; c.beginPath(); c.ellipse(ex, ey, r * 0.85, r, 0, 0, TAU); c.fill(); c.strokeStyle = '#26163a'; c.lineWidth = 3; c.stroke();
    c.fillStyle = '#26163a'; c.beginPath(); c.arc(ex + (o.look || 0) * 5, ey + 3, r * 0.45, 0, TAU); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(ex - 3, ey - 3, 4, 0, TAU); c.fill();
  }
  c.fillStyle = '#7a1630'; c.beginPath(); if (eyesMode === 'wide' || eyesMode === 'dizzy') c.ellipse(0, -110, 12, 15, 0, 0, TAU); else c.arc(0, -116, 18, 0.15, Math.PI - 0.15); c.fill();
  c.restore();
}

// ================= Cầu thủ (nhìn từ phía sau) =================
function drawKicker(c, x, y, s, t, o) {
  const shirt = o.shirt || '#ef3b3b', dark = shade(shirt, -0.35);
  const run = o.pose === 'run', kick = o.pose === 'kick', cele = o.pose === 'celebrate', sad = o.pose === 'sad';
  const w = t * 12;
  const legA = run ? Math.sin(w) * 0.7 : kick ? 0 : cele ? Math.sin(t * 14) * 0.2 : 0;
  const kickA = kick ? clamp(o.kickK || 0, 0, 1) : 0;
  const bob = run ? Math.abs(Math.sin(w)) * 8 : cele ? Math.abs(Math.sin(t * 8)) * 26 : 0;
  c.save(); c.translate(x, y - bob * s); c.scale(s, s);
  // bóng đổ
  c.fillStyle = 'rgba(0,0,0,.25)'; c.beginPath(); c.ellipse(0, bob, 70, 14, 0, 0, TAU); c.fill();
  // chân
  const leg = (sx, a, lift) => {
    const hx = sx * 20, hy = -110; const kx = hx + Math.sin(a) * 30, ky = hy + 55 - lift * 10, fx = hx + Math.sin(a) * 42, fy = -6 - lift * 40;
    c.strokeStyle = '#f2c9a0'; c.lineWidth = 20; c.lineCap = 'round'; c.beginPath(); c.moveTo(hx, hy); c.lineTo(kx, ky); c.stroke();
    c.strokeStyle = shirt; c.lineWidth = 22; c.beginPath(); c.moveTo(kx, ky); c.lineTo(fx, fy); c.stroke();
    c.fillStyle = '#fff'; c.fillRect(kx - 11, ky - 2, 22, 7);
    blob(c, fx, fy + 4, 20, 11, o.goldBoots ? '#ffc928' : '#1d1d28');
  };
  leg(-1, legA, 0); leg(1, -legA - kickA * 1.3, kickA);
  // quần
  c.fillStyle = '#1b1f3b'; rrect(c, -40, -138, 80, 44, 12); c.fill();
  // thân áo (lưng áo, có số và tên)
  c.fillStyle = lin(c, -50, 0, 50, 0, [[0, dark], [0.45, shirt], [1, dark]]); rrect(c, -48, -240, 96, 112, 30); c.fill();
  c.strokeStyle = shade(shirt, -0.55); c.lineWidth = 3; c.stroke();
  c.fillStyle = '#fff'; c.font = '900 46px Baloo, system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(o.number ?? 10), 0, -168);
  c.font = '800 15px Baloo, system-ui'; c.fillText(String(o.label || '').toUpperCase().slice(0, 12), 0, -212);
  if (o.captain) { c.fillStyle = '#ffc928'; c.fillRect(-58, -216, 14, 22); c.fillStyle = '#3a1c00'; c.font = '900 13px Baloo'; c.fillText('C', -51, -204); }
  // tay
  const arm = (sx) => {
    const ax = sx * 46, ay = -226; let a = sx * (run ? 0.5 + Math.sin(w + (sx > 0 ? 0 : Math.PI)) * 0.6 : kick ? 0.9 + kickA * 0.4 : cele ? 2.7 : sad ? 2.6 : 0.35);
    const ex = ax + Math.sin(a) * 62, ey = ay + Math.cos(a) * 62 * (cele || sad ? -1 : 1) * (cele || sad ? -1 : 1);
    const ey2 = cele || sad ? ay - Math.abs(Math.cos(a)) * 62 - 10 : ey;
    c.strokeStyle = shirt; c.lineWidth = 20; c.beginPath(); c.moveTo(ax, ay); c.lineTo((ax + ex) / 2, (ay + ey2) / 2); c.stroke();
    c.strokeStyle = '#f2c9a0'; c.lineWidth = 16; c.beginPath(); c.moveTo((ax + ex) / 2, (ay + ey2) / 2); c.lineTo(ex, ey2); c.stroke();
    blob(c, ex, ey2, 10, 10, '#f2c9a0');
  };
  arm(-1); arm(1);
  // đầu (nhân vật học sinh chọn)
  if (o.img && o.img.complete && o.img.naturalWidth) c.drawImage(o.img, -64, -366, 128, 133);
  else { c.fillStyle = '#ffd9b8'; c.beginPath(); c.arc(0, -290, 50, 0, TAU); c.fill(); }
  c.restore();
}

// ================= Quả bóng =================
function drawBall(c, x, y, r, rot, type, t, alpha = 1) {
  if (r < 0.6) return;
  c.save(); c.globalAlpha = alpha; c.translate(x, y);
  if (type === 'banana') { // biến thành quả chuối hoạt hình
    c.rotate(rot * 0.5); c.fillStyle = '#ffe14d'; c.strokeStyle = '#8a6a00'; c.lineWidth = Math.max(1, r * 0.12);
    c.beginPath(); c.arc(0, -r * 0.6, r * 1.4, Math.PI * 0.15, Math.PI * 0.85); c.arc(0, -r * 1.2, r * 1.6, Math.PI * 0.8, Math.PI * 0.2, true); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#6b4a00'; c.fillRect(r * 1.2, -r * 0.1, r * 0.3, r * 0.3); c.restore(); return;
  }
  const gold = type === 'gold';
  const g = c.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.1, 0, 0, r);
  g.addColorStop(0, gold ? '#fff6c2' : '#ffffff'); g.addColorStop(0.7, gold ? '#ffcb2e' : '#e9edf5'); g.addColorStop(1, gold ? '#b07a00' : '#9aa3b8');
  c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
  c.save(); c.beginPath(); c.arc(0, 0, r, 0, TAU); c.clip(); c.rotate(rot);
  c.fillStyle = gold ? '#9a6a00' : type === 'rainbow' ? `hsl(${(t * 300) % 360},80%,45%)` : '#232838';
  const pent = (px, py, R) => { c.beginPath(); for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + i * TAU / 5; c.lineTo(px + Math.cos(a) * R, py + Math.sin(a) * R); } c.closePath(); c.fill(); };
  pent(0, 0, r * 0.36); for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + i * TAU / 5; pent(Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95, r * 0.3); }
  c.restore();
  c.strokeStyle = gold ? '#8a5a00' : 'rgba(30,30,50,.55)'; c.lineWidth = Math.max(1, r * 0.06); c.beginPath(); c.arc(0, 0, r, 0, TAU); c.stroke();
  if (type === 'rocket') { c.fillStyle = '#ff4b5c'; c.beginPath(); c.moveTo(-r * 0.3, r * 0.9); c.lineTo(0, r * 1.5); c.lineTo(r * 0.3, r * 0.9); c.fill(); }
  c.restore();
}

// ================= Hiệu ứng hạt =================
class Particles {
  constructor() { this.list = []; }
  add(p) { if (this.list.length < 600) this.list.push(p); }
  burst(x, y, n, o = {}) {
    for (let i = 0; i < n; i++) {
      const a = (o.a ?? -Math.PI / 2) + (Math.random() - 0.5) * (o.spread ?? Math.PI * 2); const v = (o.v ?? 400) * (0.4 + Math.random() * 0.8);
      this.add({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: o.g ?? 600, life: o.life ?? 1.6, age: 0, size: (o.size ?? 8) * (0.6 + Math.random() * 0.8), kind: o.kind || 'confetti', col: o.cols ? o.cols[i % o.cols.length] : `hsl(${Math.random() * 360},90%,60%)`, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12 });
    }
  }
  step(dt) { for (const p of this.list) { p.age += dt; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.99; p.rot += p.vr * dt; } this.list = this.list.filter(p => p.age < p.life); }
  draw(c) {
    for (const p of this.list) {
      const a = 1 - p.age / p.life; c.globalAlpha = Math.max(0, Math.min(1, a * 1.5));
      if (p.kind === 'confetti') { c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.fillStyle = p.col; c.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); c.restore(); }
      else if (p.kind === 'spark') { c.fillStyle = p.col; star(c, p.x, p.y, p.size, p.size * 0.4); c.fill(); }
      else if (p.kind === 'grass') { c.fillStyle = p.col; c.fillRect(p.x, p.y, p.size * 0.4, p.size); }
      else if (p.kind === 'smoke') { c.fillStyle = `rgba(230,230,240,${0.5 * a})`; c.beginPath(); c.arc(p.x, p.y, p.size * (1.5 - a), 0, TAU); c.fill(); }
      else if (p.kind === 'drop') { c.fillStyle = p.col; c.beginPath(); c.arc(p.x, p.y, p.size * 0.4, 0, TAU); c.fill(); }
      else if (p.kind === 'z') { c.fillStyle = '#cfe0ff'; c.font = `900 ${p.size * 3}px Baloo, system-ui`; c.fillText('z', p.x, p.y); }
    }
    c.globalAlpha = 1;
  }
}

// ================= Trình diễn sân bóng =================
// mode: 'host' (màn chiếu, có âm thanh, chữ to) hoặc 'phone' (nhẹ hơn, có ô ngắm)
export class PitchView {
  constructor(canvas, o = {}) {
    this.cv = canvas; this.c = canvas.getContext('2d'); this.o = o; this.sound = !!o.sound; this.mode = o.mode || 'host';
    this.cam = { ...CAM0 }; this.camT = { ...this.cam };
    this.round = { keeper: 'panda', event: 'none', wind: 0, startAt: 0 }; this.offset = () => 0;
    this.shot = null; this.queue = []; this.parts = new Particles(); this.texts = []; this.flash = 0; this.cheer = 0;
    this.net = { hx: 0, hy: 1, t: -9, amp: 0 }; this.aim = null; this.aimOn = false; this.idleT = 0; this.finale = null;
    this.scoreText = ''; this.kicker = null; this.dpr = 1; this.w = 0; this.h = 0; this.last = performance.now(); this.alive = true;
    this.resize(); this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas);
    this.raf = requestAnimationFrame(() => this.loop());
    buildStands();
  }
  destroy() { this.alive = false; cancelAnimationFrame(this.raf); this.ro.disconnect(); }
  resize() {
    const r = this.cv.getBoundingClientRect(); this.dpr = Math.min(this.mode === 'phone' ? 2 : 1.5, window.devicePixelRatio || 1);
    this.w = Math.max(10, r.width); this.h = Math.max(10, r.height);
    this.cv.width = Math.round(this.w * this.dpr); this.cv.height = Math.round(this.h * this.dpr);
    // tiêu cự: khung thành chiếm phần lớn chiều ngang (dọc) hoặc vừa khung hình (ngang)
    const port = this.h > this.w * 1.05;
    const gw = this.mode === 'phone' ? Math.min(this.w * 0.88, this.h * 1.25) : port ? this.w * 0.9 : Math.min(this.w * 0.4, this.h * 0.8);
    this.f = gw * CAM0.z / F.GOAL_W;
    this.gcy = this.h * (this.mode === 'phone' ? 0.36 : port ? 0.33 : 0.46);
    this.hy = this.gcy + (1.22 - CAM0.y) * this.f / CAM0.z;
  }
  // ---- phép chiếu
  P(x, y, z) { const d = Math.max(0.35, this.cam.z - z); const s = this.f / d; return { x: this.w / 2 + (x - this.cam.x) * s, y: this.hy - (y - this.cam.y) * s + (this.cam.y - 1.45) * 0 , s }; }
  // ---- trạng thái vòng: thủ môn, tình huống, thời điểm bắt đầu lượt sút (theo giờ máy chủ)
  setRound(r, serverNow) { this.round = { ...this.round, ...r }; if (serverNow) this.serverNow = serverNow; }
  ms() { return this.serverNow && this.round.startAt ? this.serverNow() - this.round.startAt : performance.now(); }
  setAim(on, cell = null) { this.aimOn = on; this.aim = cell; }
  // ô ngắm nào nằm dưới điểm chạm (tọa độ CSS so với canvas)
  cellAt(px, py) {
    const off = this.goalX(this.ms()); let best = -1, bd = 1e9;
    for (let i = 0; i < 9; i++) { const cp = F.cellPoint(i); const p = this.P(cp.x + off, cp.y, 0); const d = Math.hypot(px - p.x, py - p.y); if (d < bd) { bd = d; best = i; } }
    const p0 = this.P(-GW2 + off, 0, 0), p1 = this.P(GW2 + off, GH, 0);
    const padX = (p1.x - p0.x) * 0.12, padY = (p0.y - p1.y) * 0.25;
    if (px < p0.x - padX || px > p1.x + padX || py < p1.y - padY || py > p0.y + padY) return -1;
    return best;
  }
  goalX(ms) { return this.round.event === 'movingGoal' ? F.goalOffset(ms) : 0; }
  // ---- phát một cú sút
  play(shot, o = {}) {
    this.shot = { s: shot, o, st: 0, tk: o.fast ? 0.45 : 1.0, done: false, slow: !!o.slow, flags: {} };
    this.kicker = o.kicker || null; this.aimOn = false;
    if (o.round) this.round = { ...this.round, ...o.round };
    this.cam = { ...CAM0 };
    if (this.sound && !o.silent) sfx.whistleShort?.();
  }
  clearShot() { this.shot = null; this.cam = { ...CAM0 }; }
  say(text, o = {}) { this.texts.push({ text, age: 0, life: o.life || 1.6, col: o.col || '#fff', size: o.size || 1, y: o.y ?? 0.3, stroke: o.stroke || '#2a1146' }); }
  // ---- màn cú sút toàn lớp
  playFinale(d) { this.finale = { ...d, t: 0, kicked: false, done: false, flags: {} }; this.shot = null; this.round = { keeper: 'giant', event: 'none', wind: 0, startAt: 0 }; this.cam = { ...CAM0 }; }

  loop() {
    if (!this.alive) return;
    const n = performance.now(); let dt = Math.min(0.05, (n - this.last) / 1000); this.last = n;
    this.idleT += dt;
    try { this.update(dt); this.draw(); } catch (e) { console.error(e); }
    this.raf = requestAnimationFrame(() => this.loop());
  }
  // ================= Cập nhật theo thời gian =================
  update(dt) {
    let speed = 1;
    const S = this.shot;
    if (S && !S.done) {
      const s = S.s; const u = (S.st - S.tk) / s.T;
      if (S.slow && s.outcome === 'goal' && u > 0.7 && u < 1.6) speed = 0.32;
      if (S.slow && s.outcome !== 'goal' && u > 0.75 && u < 1.25) speed = 0.45;
      S.st += dt * speed;
      this.events(S);
      // máy quay bám theo bóng
      const k = clamp((S.st - S.tk + 0.15) / (s.T + 0.2), 0, 1);
      const tx = this.ballPos(S).x;
      this.camT = { x: lerp(0, clamp(tx * 0.35, -1.6, 1.6), ease(k)), y: lerp(CAM0.y, 1.7, ease(k)), z: lerp(CAM0.z, this.mode === 'phone' ? 12 : 11, ease(k)) };
      if (s.outcome === 'miss' && u > 1) this.camT.y = 2.4;
      const endT = S.tk + s.T + (S.o.quick ? (s.outcome === 'goal' ? 1.3 : 0.9) : s.outcome === 'goal' ? 2.4 : 2.1);
      if (S.st > endT && !S.done) { S.done = true; S.o.onEnd?.(s); }
    } else if (this.finale) this.updateFinale(dt);
    else this.camT = { ...CAM0 };
    const kc = 1 - Math.pow(0.02, dt);
    this.cam.x = lerp(this.cam.x, this.camT.x, kc); this.cam.y = lerp(this.cam.y, this.camT.y, kc); this.cam.z = lerp(this.cam.z, this.camT.z, kc);
    this.parts.step(dt * speed); this.texts.forEach(t => { t.age += dt; }); this.texts = this.texts.filter(t => t.age < t.life);
    this.flash = Math.max(0, this.flash - dt * 2.5); this.cheer = Math.max(0, this.cheer - dt);
    this.speed = speed;
  }
  // âm thanh & hiệu ứng theo mốc thời gian của cú sút
  events(S) {
    const s = S.s, f = S.flags, snd = this.sound && !S.o.silent;
    const kp = s.keeperPlan; const surprise = kp.surprise;
    if (!f.pre && surprise === 'sneeze' && S.st > S.tk - 0.45) { f.pre = 1; if (snd) sfx.sneeze(); }
    if (!f.dance && surprise === 'dance' && S.st > 0.05) { f.dance = 1; if (snd) sfx.robotdance(); }
    if (!f.yawn && surprise === 'yawn' && S.st > 0.05) { f.yawn = 1; if (snd) sfx.yawn?.(); }
    if (!f.run && S.st > 0.05 && S.tk > 0.6) { f.run = 1; if (snd) sfx.steps(3); }
    if (!f.kick && S.st >= S.tk) {
      f.kick = 1; if (snd) { sfx.kickball?.(); if (s.ball === 'rocket') sfx.rocket(); if (s.ball === 'clone' || s.ball === 'invisible') sfx.magic(); if (s.ball === 'gold') sfx.shimmer(); if (s.ball === 'giant') sfx.boing(); }
      const b = this.P(0, 0, F.SPOT); this.parts.burst(b.x, b.y, 10, { kind: 'grass', cols: ['#3e9e3a', '#57c24e', '#2c7a2a'], v: 220, size: 7, life: 0.8, spread: 1.6 });
    }
    if (!f.dive && S.st >= S.tk + kp.react * 0.45) { f.dive = 1; if (snd) this.keeperSound(s.keeper, surprise); }
    if (!f.banana && s.ball === 'banana' && S.st > S.tk + s.T * 0.3) { f.banana = 1; if (snd) sfx.slidewhistle(); }
    if (s.ev === 'bouncy' && S.st > S.tk && S.st < S.tk + s.T) { const u = (S.st - S.tk) / s.T; const k = Math.floor(u * 3); if (f.bn !== k) { f.bn = k; if (snd && k > 0) sfx.boing(); } }
    if (!f.hit && S.st >= S.tk + s.T) {
      f.hit = 1; const out = s.outcome; const bp = this.ballPos(S); const sp = this.P(bp.x, bp.y, bp.z);
      if (out === 'goal') {
        this.net = { hx: s.rel, hy: s.target.y, t: 0, amp: s.ball === 'giant' ? 0.9 : 0.6 };
        this.flash = 1; this.cheer = 3.5; this.parts.burst(this.w / 2, this.h * 0.1, this.mode === 'phone' ? 70 : 140, { v: 520, g: 380, life: 2.6, size: this.mode === 'phone' ? 9 : 12, spread: Math.PI * 1.6, a: Math.PI / 2 });
        if (s.ball === 'gold') this.parts.burst(sp.x, sp.y, 60, { kind: 'spark', cols: ['#ffe14d', '#fff3a0', '#ffb300'], v: 500, g: 150, life: 1.8, size: 10 });
        this.say(s.ball === 'gold' ? 'BÀN THẮNG VÀNG!' : s.through ? 'XUYÊN QUA TAY THỦ MÔN!' : 'VÀOOOO!', { col: s.ball === 'gold' ? '#ffe14d' : '#fff', size: 1.25, life: 2.2 });
        if (snd) { sfx.netswish?.(); sfx.cheer(2.4); setTimeout(() => sfx.horn?.(), 250); if (S.o.voice) speak('Vào!'); }
      } else if (out === 'save') {
        if (snd) { sfx.punch(); setTimeout(() => sfx.crowdOoh?.(), 150); }
        this.say(kp.catch ? 'BẮT GỌN!' : 'CẢN PHÁ!', { col: '#9be7ff', size: 1.1 }); this.cheer = 1.2;
      } else if (out === 'post' || out === 'bar') {
        if (snd) { sfx.clang?.(); setTimeout(() => sfx.crowdOoh?.(), 150); }
        this.say(out === 'post' ? 'TRÚNG CỘT DỌC!' : 'TRÚNG XÀ NGANG!', { col: '#ffd166' });
        this.parts.burst(sp.x, sp.y, 16, { kind: 'spark', cols: ['#fff', '#ffe14d'], v: 300, g: 300, life: 0.7, size: 7 });
      } else if (out === 'duck') {
        if (snd) { sfx.quack(); sfx.boing(); }
        this.say('ĐẬP TRÚNG CHÚ VỊT!', { col: '#ffe14d' }); this.parts.burst(sp.x, sp.y, 20, { kind: 'drop', cols: ['#fff', '#ffd23f'], v: 260, life: 0.9, size: 8 });
      } else { if (snd) sfx.crowdOoh?.(); this.say('RA NGOÀI!', { col: '#ffb3c1' }); }
    }
  }
  keeperSound(k, surprise) {
    if (k === 'monkey') sfx.squeak(); else if (k === 'octopus' || k === 'giant') sfx.bubbles(); else if (k === 'dino') sfx.stomp(1); else if (k === 'robot') sfx.beeps(); else if (k === 'duck') { if (surprise === 'slip') sfx.skid(); sfx.quack(); } else if (k === 'panda') sfx.whoosh();
  }
  // vị trí quả bóng (mét) theo thời gian của cú sút
  ballPos(S) {
    const s = S.s; const t = S.st - S.tk;
    if (t <= 0) return { x: 0, y: F.BALL_R, z: F.SPOT, rot: 0, u: 0 };
    const tx = s.target.x, ty = s.target.y;
    if (t <= s.T) {
      const u = t / s.T;
      let y = F.BALL_R + (ty - F.BALL_R) * u + s.lift * Math.sin(Math.PI * u);
      if (s.ev === 'bouncy') y = Math.max(F.BALL_R, ty * u * u * u + Math.abs(Math.sin(Math.PI * 3 * u)) * 0.9 * (1 - u) + F.BALL_R);
      const x = tx * u + (s.curve || 0) * Math.sin(Math.PI * u) * 0.5;
      return { x, y, z: F.SPOT * (1 - u), rot: t * 25, u };
    }
    const v = t - s.T; const out = s.outcome;
    const vz = F.SPOT / s.T;
    if (out === 'goal') {
      const z = -Math.min(NET_D - 0.2, vz * 0.5 * (1 - Math.exp(-v * 4)) / 2 * 4 / 2 + v * 0.4);
      const ky = Math.max(F.BALL_R, ty - 4.9 * Math.max(0, v - 0.25) ** 2);
      return { x: tx + (s.curve ? -Math.sign(s.curve) * 0.2 * Math.min(1, v) : 0), y: ky, z: Math.max(-NET_D + 0.15, z), rot: (s.T + v * 0.3) * 25, u: 1 + v };
    }
    if (out === 'save' && s.keeperPlan.catch) { const k = this.keeperPos(S); return { x: k.x + (k.rot ? Math.sin(k.rot) * 0.3 : 0), y: k.y + 0.25, z: 0.45, rot: 0, u: 1 + v, held: true }; }
    if (out === 'miss') return { x: tx + tx * 0.12 * v * vz / F.SPOT, y: ty + 1.5 * v, z: -vz * v, rot: (s.T + v) * 25, u: 1 + v, fade: clamp(1 - v * 1.2, 0, 1) };
    // bật ra (cản phá, cột, xà, vịt): chuyển động ném xiên có nảy
    const d = s.deflect || { x: 0, y: 1, z: 4 };
    let y = ty + d.y * v - 0.5 * G * v * v; let vy = d.y - G * v; let bounces = 0, yy = y, tt = v, vy0 = d.y, y0 = ty;
    while (yy < F.BALL_R && bounces < 4) { const tHit = (vy0 + Math.sqrt(Math.max(0, vy0 * vy0 + 2 * G * (y0 - F.BALL_R)))) / G; tt -= tHit; if (tt < 0) break; vy0 = Math.abs(vy0 - G * tHit) * 0.5; y0 = F.BALL_R; yy = y0 + vy0 * tt - 0.5 * G * tt * tt; bounces++; }
    y = Math.max(F.BALL_R, yy); void vy;
    return { x: tx + d.x * v * 0.8, y, z: (out === 'duck' ? 0.4 : 0) + d.z * v * 0.8, rot: (s.T + v) * 18, u: 1 + v };
  }
  // vị trí & tư thế thủ môn
  keeperPos(S) {
    const r = this.round; const t = this.idleT;
    const off = this.goalX(S ? S.s.atMs + (S.st - S.tk) * 1000 : this.ms());
    if (!S) {
      const sway = Math.sin(t * 1.6) * 0.35;
      const sur = r.keeper === 'robot' && this.idleDance ? 'dance' : null;
      return { x: off + sway, y: 0, rot: 0, pose: sur === 'dance' ? 'dance' : 'ready', look: Math.sin(t * 1.6) };
    }
    const s = S.s, kp = s.keeperPlan; const ds = S.tk + kp.react * 0.45; const st = S.st;
    const sur = kp.surprise;
    if (st < ds) {
      let pose = 'ready';
      if (sur === 'yawn' && st < S.tk + kp.react * 0.4) pose = 'sleep';
      if (sur === 'dance' && st < S.tk + 0.1) pose = 'dance';
      if (sur === 'sneeze' && st > S.tk - 0.5 && st < S.tk + 0.15) pose = 'sneeze';
      let x = off + Math.sin(st * 4) * 0.15;
      if (sur === 'feint' && st > S.tk) x += -Math.sign(kp.kx || 1) * 0.6 * Math.min(1, (st - S.tk) / 0.12);
      return { x, y: 0, rot: 0, pose, look: 0 };
    }
    const dd = Math.max(0.12, s.T - kp.react * 0.45);
    const k = clamp((st - ds) / dd, 0, 1); const e = 1 - Math.pow(1 - k, 2.2);
    const startX = sur === 'feint' ? -Math.sign(kp.kx || 1) * 0.6 : 0;
    const tx = kp.kx, ty = kp.ky - 1.0;
    let x = off + lerp(startX, tx, e), y = Math.max(0, ty * e);
    let rot = clamp(tx / 2.3, -1.35, 1.35) * e * (kp.ky > 1.7 ? 0.85 : 1);
    const after = st - (ds + dd);
    let pose = Math.abs(tx) > 0.5 || kp.ky > 1.6 ? 'reach' : 'ready';
    if (sur === 'slip') { pose = 'slip'; rot = -Math.sign(tx || 1) * 0.4 * e; }
    if (after > 0) {
      // rơi xuống sân sau khi bay người
      const fall = clamp(after / 0.45, 0, 1);
      y = lerp(y, Math.abs(rot) > 0.5 ? 0.35 : 0, fall * fall);
      if (Math.abs(rot) > 0.5) rot = Math.sign(rot) * lerp(Math.abs(rot), 1.5, fall);
      if (after > 0.9) {
        const out = s.outcome;
        if (out === 'save') { const up = clamp((after - 0.9) / 0.4, 0, 1); y = lerp(y, 0, up); rot = lerp(rot, 0, up); pose = 'cheer'; }
        else if (out === 'goal') pose = 'sad';
        else pose = after > 1.2 ? 'cheer' : pose;
      }
    }
    return { x, y, rot, pose, look: Math.sign(tx) };
  }

  // ================= Vẽ =================
  draw() {
    const c = this.c; c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const W = this.w, H = this.h;
    // bầu trời
    c.fillStyle = lin(c, 0, 0, 0, H * 0.5, [[0, '#0b1240'], [0.6, '#283a8c'], [1, '#5a64c4']]); c.fillRect(0, 0, W, H);
    for (let i = 0; i < 40; i++) { c.fillStyle = `rgba(255,255,255,${0.3 + hrand(i, 1) * 0.5})`; c.fillRect(hrand(i, 2) * W, hrand(i, 3) * H * 0.25, 2, 2); }
    this.drawStands(c);
    if (!this.noBoard) this.drawScoreboard(c);
    this.drawPitch(c);
    this.drawBoards(c);
    const S = this.shot; const msNow = S ? S.s.atMs + (S.st - S.tk) * 1000 : this.ms();
    const off = this.goalX(msNow);
    this.drawNet(c, off, 'back');
    // vịt chạy ngang
    if (this.round.event === 'duckCross') this.drawDuck(c, msNow, S);
    // thủ môn
    this.drawKeeper(c, S);
    this.drawGoalFrame(c, off);
    this.drawNet(c, off, 'front');
    // bóng & cầu thủ
    this.drawBallAndKicker(c, S);
    if (this.finale) this.drawFinale(c);
    if (this.aimOn) this.drawAim(c, off);
    this.drawWind(c);
    this.parts.draw(c);
    if (this.flash > 0 && !this.o.calm) { c.fillStyle = `rgba(255,255,255,${this.flash * 0.35})`; c.fillRect(0, 0, W, H); }
    this.drawTexts(c);
    if (this.speed < 1) { c.fillStyle = 'rgba(255,255,255,.9)'; c.font = `800 ${Math.round(Math.max(12, H * 0.025))}px Baloo, system-ui`; c.textAlign = 'left'; c.fillText('▶▶ QUAY CHẬM', 16, H - 18); }
  }
  drawStands(c) {
    const sheets = buildStands(); const sh = sheets[this.cheer > 0 && Math.floor(this.idleT * 6) % 2 ? 1 : 0];
    const p0 = this.P(STAND.x0, STAND.y1, STAND.z), p1 = this.P(STAND.x1, STAND.y0, STAND.z);
    const bounce = this.cheer > 0 ? Math.abs(Math.sin(this.idleT * 12)) * 3 : 0;
    c.drawImage(sh, p0.x, p0.y - bounce, p1.x - p0.x, p1.y - p0.y);
    // đèn sân vận động
    for (const fx of [-30, 30]) {
      const p = this.P(fx, STAND.y1 + 1.6, STAND.z); const s = p.s;
      c.fillStyle = '#5c6684'; c.fillRect(p.x - 0.15 * s, p.y, 0.3 * s, 4 * s);
      c.fillStyle = '#2b3150'; rrect(c, p.x - 2.6 * s, p.y - 1.6 * s, 5.2 * s, 2 * s, 0.3 * s); c.fill();
      for (let i = 0; i < 8; i++) { c.fillStyle = '#fffbe0'; c.beginPath(); c.arc(p.x - 2.1 * s + (i % 4) * 1.4 * s, p.y - 1.15 * s + Math.floor(i / 4) * 0.9 * s, 0.32 * s, 0, TAU); c.fill(); }
      const g = c.createRadialGradient(p.x, p.y - 0.6 * s, 0, p.x, p.y - 0.6 * s, 12 * s); g.addColorStop(0, 'rgba(255,250,210,.45)'); g.addColorStop(1, 'rgba(255,250,210,0)');
      c.fillStyle = g; c.fillRect(p.x - 12 * s, p.y - 12 * s, 24 * s, 24 * s);
    }
    // cờ cổ vũ bay phấp phới (theo gió)
    const wind = this.round.event === 'wind' ? this.round.wind : 0.3;
    for (let i = 0; i < 10; i++) {
      const fx = -40 + i * 9 + hrand(i, 9) * 3; const p = this.P(fx, 5 + (i % 3) * 3.5, STAND.z + 0.5); const s = p.s;
      const col = ['#ef3b3b', '#2f7cf6', '#ffc21a', '#7ee06a', '#ff5fa2'][i % 5];
      c.strokeStyle = '#ddd'; c.lineWidth = Math.max(1, s * 0.05); c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x, p.y - 2 * s); c.stroke();
      c.fillStyle = col; c.beginPath(); c.moveTo(p.x, p.y - 2 * s);
      for (let k = 0; k <= 6; k++) { const u = k / 6; c.lineTo(p.x + Math.sign(wind || 1) * u * 1.6 * s, p.y - 2 * s + Math.sin(this.idleT * 8 + u * 4 + i) * 0.15 * s * (1 + Math.abs(wind))); }
      for (let k = 6; k >= 0; k--) { const u = k / 6; c.lineTo(p.x + Math.sign(wind || 1) * u * 1.6 * s, p.y - 1.1 * s + Math.sin(this.idleT * 8 + u * 4 + i) * 0.15 * s * (1 + Math.abs(wind))); }
      c.fill();
    }
  }
  drawScoreboard(c) {
    const p = this.P(0, 7.9, STAND.z + 0.6); const s = p.s; const w = 9 * s, h = 2.3 * s;
    c.fillStyle = '#10132e'; rrect(c, p.x - w / 2 - 0.3 * s, p.y - 0.3 * s, w + 0.6 * s, h + 0.6 * s, 0.4 * s); c.fill();
    c.fillStyle = lin(c, 0, p.y, 0, p.y + h, [[0, '#1d2a6e'], [1, '#0c1440']]); c.fillRect(p.x - w / 2, p.y, w, h);
        const txt = this.scoreText || 'SIÊU CÚ SÚT';
    const lines = String(txt).split('\n');
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = this.cheer > 0 && Math.floor(this.idleT * 8) % 2 ? '#ffe14d' : '#ffffff';
    if (this.cheer > 2) { c.font = `900 ${1.6 * s}px Baloo, system-ui`; c.fillText('VÀO!!!', p.x, p.y + h / 2); }
    else { c.font = `900 ${(lines.length > 1 ? 0.8 : 1.1) * s}px Baloo, system-ui`; lines.forEach((l, i) => c.fillText(l, p.x, p.y + h / 2 + (i - (lines.length - 1) / 2) * 0.95 * s, w * 0.94)); }
  }
  drawPitch(c) {
    const W = this.w;
    // cỏ: các dải sọc theo chiều sâu
    const bands = [-5.6, -2.5, 0, 3, 6, 9, 12, 15, 18];
    for (let i = 0; i < bands.length - 1; i++) {
      const z0 = bands[i], z1 = bands[i + 1]; if (z0 > this.cam.z - 0.4) break;
      const a = this.P(-60, 0, z0), b = this.P(-60, 0, Math.min(z1, this.cam.z - 0.4));
      c.fillStyle = i % 2 ? '#3c9a3a' : '#47ad44'; c.fillRect(0, a.y, W, b.y - a.y + 1);
    }
    const last = this.P(0, 0, Math.min(18, this.cam.z - 0.4)); c.fillStyle = '#47ad44'; c.fillRect(0, last.y, W, this.h - last.y);
    // đường kẻ vôi
    c.strokeStyle = 'rgba(255,255,255,.88)'; c.lineCap = 'round';
    const line = (pts, wM = 0.12) => { c.beginPath(); pts.forEach(([x, z], i) => { const p = this.P(x, 0, z); if (i) c.lineTo(p.x, p.y); else c.moveTo(p.x, p.y); c.lineWidth = Math.max(1, wM * p.s); }); c.stroke(); };
    line([[-40, 0], [40, 0]]);
    line([[-9.16, 0], [-9.16, 5.5], [9.16, 5.5], [9.16, 0]]);
    line([[-20.16, 0], [-20.16, 16.5], [20.16, 16.5], [20.16, 0]]);
    const sp = this.P(0, 0, F.SPOT); c.fillStyle = '#fff'; c.beginPath(); c.ellipse(sp.x, sp.y, 0.12 * sp.s, 0.035 * sp.s, 0, 0, TAU); c.fill();
    // bóng đổ lớn của khung thành
    const g0 = this.P(-GW2, 0, -0.2), g1 = this.P(GW2, 0, -NET_D);
    c.fillStyle = 'rgba(0,30,0,.18)'; c.fillRect(g0.x, g1.y, g1.x - g0.x, g0.y - g1.y);
  }
  drawBoards(c) {
    const z = -6; const items = [['SIÊU CÚ SÚT', '#ff4b5c'], ['TRI THỨC', '#2f7cf6'], ['ĐẠI CHIẾN SÂN CỎ', '#ffc21a'], ['HỌC VUI MỖI NGÀY', '#22d3c5'], ['GHI BÀN BẰNG KIẾN THỨC', '#a855f7']];
    for (let i = -6; i < 6; i++) {
      const x0 = i * 7, x1 = x0 + 7; const a = this.P(x0, 1.0, z), b = this.P(x1, 0, z);
      const [t, col] = items[(i + 12) % items.length];
      c.fillStyle = col; c.fillRect(a.x, a.y, b.x - a.x + 0.5, b.y - a.y);
      c.fillStyle = '#fff'; c.font = `900 ${0.55 * a.s}px Baloo, system-ui`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, (a.x + b.x) / 2, (a.y + b.y) / 2);
    }
  }
  // lưới: mặt sau và hai bên (rung khi bóng chạm lưới)
  netDisp(x, y) {
    const n = this.net; const tt = n.t; if (tt < 0 || tt > 2.5) return 0;
    const d2 = (x - n.hx) ** 2 + ((y - n.hy) * 1.2) ** 2;
    return n.amp * Math.exp(-d2 / 0.9) * Math.exp(-tt * 2.2) * Math.cos(tt * 11) * 1.0 + n.amp * 0.6 * Math.exp(-d2 / 0.9) * Math.exp(-tt * 6);
  }
  drawNet(c, off, part) {
    this.net.t += part === 'back' ? 1 / 60 * (this.speed || 1) : 0;
    c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = Math.max(0.8, this.P(0, 0, -1).s * 0.025);
    const backPt = (x, y) => { const d = this.netDisp(x, y); return this.P(off + x, y, -NET_D + (y / NET_BACK_H) * 0.0 - d); };
    if (part === 'back') {
      // dọc
      for (let x = -GW2; x <= GW2 + 0.01; x += 0.32) {
        c.beginPath(); for (let y = 0; y <= NET_BACK_H + 0.01; y += 0.2) { const p = backPt(x, y); if (y) c.lineTo(p.x, p.y); else c.moveTo(p.x, p.y); }
        const top = this.P(off + x, GH, 0); c.lineTo(top.x, top.y); c.stroke();
      }
      for (let y = 0; y <= NET_BACK_H + 0.01; y += 0.3) { c.beginPath(); for (let x = -GW2; x <= GW2 + 0.01; x += 0.3) { const p = backPt(x, y); if (x > -GW2) c.lineTo(p.x, p.y); else c.moveTo(p.x, p.y); } c.stroke(); }
      // mái lưới
      for (let k = 0.25; k < 1; k += 0.25) { c.beginPath(); for (let x = -GW2; x <= GW2 + 0.01; x += 0.5) { const p = this.P(off + x, lerp(NET_BACK_H, GH, k), lerp(-NET_D, 0, k)); if (x > -GW2) c.lineTo(p.x, p.y); else c.moveTo(p.x, p.y); } c.stroke(); }
      // khung sau
      c.strokeStyle = 'rgba(220,225,235,.9)'; c.lineWidth = Math.max(1, this.P(0, 0, -NET_D).s * 0.05);
      const q = [[-GW2, 0, -NET_D], [-GW2, NET_BACK_H, -NET_D], [GW2, NET_BACK_H, -NET_D], [GW2, 0, -NET_D]].map(([x, y, z]) => this.P(off + x, y, z));
      c.beginPath(); q.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); c.stroke();
    } else {
      // lưới hai bên
      c.strokeStyle = 'rgba(255,255,255,.4)';
      for (const sx of [-1, 1]) {
        for (let k = 0; k <= 1.001; k += 0.2) { const a = this.P(off + sx * GW2, 0, -NET_D * k), b = this.P(off + sx * GW2, lerp(GH, NET_BACK_H, k), -NET_D * k); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
        for (let y = 0.3; y < GH; y += 0.35) { const a = this.P(off + sx * GW2, y, 0), b = this.P(off + sx * GW2, Math.min(y, NET_BACK_H), -NET_D); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); }
      }
    }
  }
  drawGoalFrame(c, off) {
    const R = F.POST_R * 1.2;
    const bar = (x0, y0, x1, y1) => {
      const a = this.P(off + x0, y0, 0), b = this.P(off + x1, y1, 0); const w = R * 2 * a.s;
      c.lineCap = 'round'; c.strokeStyle = '#b9c0cf'; c.lineWidth = w; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
      c.strokeStyle = '#ffffff'; c.lineWidth = w * 0.55; c.beginPath(); c.moveTo(a.x - w * 0.12, a.y - w * 0.12); c.lineTo(b.x - w * 0.12, b.y - w * 0.12); c.stroke();
    };
    bar(-GW2, 0, -GW2, GH); bar(GW2, 0, GW2, GH); bar(-GW2, GH, GW2, GH);
  }
  drawKeeper(c, S) {
    const r = this.round; const key = r.keeper || 'panda';
    const giant = key === 'giant'; const K = giant ? F.GIANT : F.KEEPERS[key];
    let k = this.keeperPos(S);
    if (this.finale) k = this.finaleKeeper();
    const scale = giant ? F.GIANT.scale : key === 'dino' ? 1.18 : 1;
    const base = this.P(k.x, k.y, 0.35); const s = base.s;
    // bóng đổ
    const gp = this.P(k.x, 0, 0.35); c.fillStyle = 'rgba(0,20,0,.3)'; c.beginPath(); c.ellipse(gp.x, gp.y, 0.7 * s * scale, 0.14 * s * scale, 0, 0, TAU); c.fill();
    const H = 1.9 * scale; // chiều cao thủ môn (m)
    const t = this.idleT;
    c.save();
    // xoay quanh tâm thân người
    const cy = this.P(k.x, k.y + H * 0.5, 0.35);
    c.translate(cy.x, cy.y); c.rotate(k.rot || 0);
    if (key === 'octopus' || giant) {
      const sc = H * s / 330;
      let reach = null;
      if (S && S.s.keeperPlan.surprise === 'tentacle' && S.st > S.tk) { const kp = S.s.keeperPlan; const u = clamp((S.st - S.tk) / S.s.T, 0, 1); reach = { dx: (S.s.rel - kp.kx) * s * u * 0.9 + Math.sign(S.s.rel - kp.kx || 1) * 60 * sc, dy: -(S.s.target.y - kp.ky) * s * u - 120 * sc }; }
      drawOctopus(c, 0, H * s * 0.5, sc, t, { pose: k.pose === 'sad' ? 'sad' : k.pose === 'cheer' ? 'cheer' : k.pose === 'reach' || k.pose === 'ready' ? k.pose : 'ready', kit: K.kit || '#5b5bf0', look: k.look, reach });
    } else {
      const sc = H * s / 245;
      drawActor(c, key, 0, H * s * 0.5, sc, t, { pose: k.pose, kit: key === 'robot' ? null : K.kit, gloves: '#ffe14d', look: k.look, noShadow: true, marks: false });
      if (k.pose === 'sleep' && Math.floor(t * 3) !== this._lastZ) { this._lastZ = Math.floor(t * 3); this.parts.add({ x: cy.x + 0.3 * s, y: cy.y - H * s * 0.55, vx: 20, vy: -40, g: 0, life: 1.4, age: 0, size: 0.12 * s, kind: 'z', rot: 0, vr: 0 }); }
      if (k.pose === 'sneeze' && S && S.st > S.tk - 0.15 && !S.flags.spray) { S.flags.spray = 1; this.parts.burst(cy.x, cy.y - H * s * 0.4, 26, { kind: 'drop', cols: ['#c8f0ff', '#ffffff'], v: 380, g: 500, life: 0.9, size: 0.1 * s, a: Math.PI / 2, spread: 1.2 }); this.say('HẮT XÌ!', { col: '#c8f0ff', size: 0.9, y: 0.22 }); }
    }
    c.restore();
  }
  drawDuck(c, ms, S) {
    const x = F.duckX(ms) + this.goalX(ms); let y = 0, rot = 0, flying = false;
    if (S && S.s.outcome === 'duck' && S.st > S.tk + S.s.T) { const v = S.st - S.tk - S.s.T; y = 3 * v - 4.9 * v * v + 0.2; rot = v * 9; flying = y > 0; y = Math.max(0, y); }
    const p = this.P(x, y, 0.8); const sc = 0.9 * p.s / 245;
    const dir = ((ms / 1000) % 4) / 4 < 0.5 ? 1 : -1;
    c.save(); c.translate(p.x, p.y - 0.45 * p.s); c.rotate(rot);
    drawActor(c, 'duck', 0, 0.45 * p.s, sc, this.idleT, { pose: flying ? 'startle' : 'run', speed: 1.6, facing: dir, noShadow: false, marks: false });
    c.restore();
  }
  drawBallAndKicker(c, S) {
    const kk = this.kicker; const t = this.idleT;
    if (!S && !this.finale) {
      // bóng chờ trên chấm phạt đền
      const b = this.P(0, F.BALL_R, F.SPOT); drawBall(c, b.x, b.y, F.BALL_R * b.s, 0, 'normal', t);
      if (kk) this.drawKickerAt(c, null, kk);
      return;
    }
    if (!S) return;
    const s = S.s; const bp = this.ballPos(S);
    const big = s.ball === 'giant' && S.st > S.tk ? clamp((S.st - S.tk) / 0.25, 0, 1) * 1.2 + 1 : 1;
    const p = this.P(bp.x, bp.y, bp.z); const r = F.BALL_R * p.s * big;
    // bóng đổ của quả bóng
    const gp = this.P(bp.x, 0, bp.z); c.fillStyle = 'rgba(0,30,0,.3)'; c.beginPath(); c.ellipse(gp.x, gp.y, r * 1.1, r * 0.35, 0, 0, TAU); c.fill();
    const flying = S.st > S.tk && S.st < S.tk + s.T + 0.1;
    // vệt bay theo loại bóng
    if (flying) {
      const trail = [];
      for (let i = 1; i <= 8; i++) { const st = { ...S, st: S.st - i * 0.018 }; const q = this.ballPos(st); trail.push(this.P(q.x, q.y, q.z)); }
      if (s.ball === 'rainbow') trail.forEach((q, i) => { c.fillStyle = `hsla(${(i * 45 + t * 400) % 360},90%,60%,${0.6 - i * 0.06})`; c.beginPath(); c.arc(q.x, q.y, r * (1 - i * 0.07), 0, TAU); c.fill(); });
      else if (s.ball === 'rocket') trail.forEach((q, i) => { c.fillStyle = `rgba(255,${120 + i * 15},40,${0.7 - i * 0.08})`; c.beginPath(); c.arc(q.x, q.y, r * (0.9 - i * 0.08), 0, TAU); c.fill(); if (i % 3 === 0) this.parts.add({ x: q.x, y: q.y, vx: (Math.random() - 0.5) * 30, vy: -20, g: -30, life: 0.6, age: 0, size: r * 0.8, kind: 'smoke', rot: 0, vr: 0 }); });
      else if (s.ball === 'gold') trail.forEach((q, i) => { if (i % 2 === 0) { c.fillStyle = `rgba(255,220,80,${0.7 - i * 0.08})`; star(c, q.x, q.y, r * 0.6, r * 0.25); c.fill(); } });
      else trail.forEach((q, i) => { c.fillStyle = `rgba(255,255,255,${0.25 - i * 0.03})`; c.beginPath(); c.arc(q.x, q.y, r * (0.9 - i * 0.08), 0, TAU); c.fill(); });
    }
    let alpha = bp.fade ?? 1;
    if (s.ball === 'invisible' && flying) { const u = (S.st - S.tk) / s.T; if (u > 0.2 && u < 0.75) alpha = 0.08 + 0.1 * Math.abs(Math.sin(t * 30)); }
    if (s.ball === 'clone' && flying) {
      const u = (S.st - S.tk) / s.T;
      for (const d of [-1.5, 1.5, -0.8]) { const q = this.P(bp.x + d * Math.sin(Math.PI * u) * 1.2, bp.y + Math.abs(d) * 0.3 * Math.sin(Math.PI * u), bp.z); drawBall(c, q.x, q.y, r, bp.rot, 'normal', t, 0.45); }
    }
    const asBanana = s.ball === 'banana' && flying && (S.st - S.tk) / s.T > 0.3 && (S.st - S.tk) / s.T < 0.85;
    // cầu thủ vẽ trước nếu quả bóng đã bay xa
    if (bp.z < F.SPOT - 1) this.drawKickerAt(c, S, kk);
    drawBall(c, p.x, p.y, r, bp.rot, asBanana ? 'banana' : s.ball, t, alpha);
    if (bp.z >= F.SPOT - 1) this.drawKickerAt(c, S, kk);
    if (s.ball === 'gold' && flying) { const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3); g.addColorStop(0, 'rgba(255,230,120,.5)'); g.addColorStop(1, 'rgba(255,230,120,0)'); c.fillStyle = g; c.fillRect(p.x - r * 3, p.y - r * 3, r * 6, r * 6); }
  }
  drawKickerAt(c, S, kk) {
    if (!kk) return;
    const t = this.idleT;
    let pose = 'idle', x = -1.1, z = F.SPOT + 1.6, kickK = 0;
    if (S) {
      const st = S.st, tk = S.tk;
      if (st < tk) { const u = clamp(st / tk, 0, 1); pose = 'run'; x = lerp(-1.6, -0.4, u); z = lerp(F.SPOT + 2.6, F.SPOT + 0.5, u); }
      else if (st < tk + 0.5) { pose = 'kick'; x = -0.4; z = F.SPOT + 0.5; kickK = Math.sin(clamp((st - tk) / 0.5, 0, 1) * Math.PI) ; }
      else { const out = S.s.outcome; pose = st > tk + S.s.T + 0.3 ? (out === 'goal' ? 'celebrate' : 'sad') : 'idle'; x = -0.4; z = F.SPOT + 0.5; }
    }
    if (z > this.cam.z - 0.8) return; // máy quay đã tiến qua cầu thủ
    const p = this.P(x, 0, z); const s = p.s * 1.25 / 370;
    drawKicker(c, p.x, p.y, s, t, { pose, kickK, shirt: kk.shirt, number: kk.number, label: kk.label, img: kk.img, goldBoots: kk.goldBoots, captain: kk.captain });
  }
  drawAim(c, off) {
    const t = this.idleT;
    for (let i = 0; i < 9; i++) {
      const cp = F.cellPoint(i); const p = this.P(off + cp.x, cp.y, 0); const r = 0.42 * p.s; const on = this.aim === i;
      c.fillStyle = on ? 'rgba(255,214,0,.85)' : 'rgba(255,255,255,.22)'; c.strokeStyle = on ? '#fff' : 'rgba(255,255,255,.75)'; c.lineWidth = on ? 4 : 2;
      c.beginPath(); c.arc(p.x, p.y, r * (on ? 1 + Math.sin(t * 8) * 0.06 : 1), 0, TAU); c.fill(); c.stroke();
      if (on) { c.strokeStyle = '#2a1146'; c.lineWidth = 3; c.beginPath(); c.moveTo(p.x - r * 0.5, p.y); c.lineTo(p.x + r * 0.5, p.y); c.moveTo(p.x, p.y - r * 0.5); c.lineTo(p.x, p.y + r * 0.5); c.stroke(); }
    }
    if (this.aim != null && this.aim >= 0) {
      const cp = F.cellPoint(this.aim); const a = this.P(off + cp.x, cp.y, 0), b = this.P(0, F.BALL_R, F.SPOT);
      c.setLineDash([10, 10]); c.lineDashOffset = -t * 40; c.strokeStyle = '#ffe14d'; c.lineWidth = 4; c.beginPath(); c.moveTo(b.x, b.y); c.lineTo(a.x, a.y); c.stroke(); c.setLineDash([]);
    }
  }
  drawWind(c) {
    if (this.round.event !== 'wind') return;
    const w = this.round.wind; const t = this.idleT;
    c.strokeStyle = 'rgba(220,240,255,.55)'; c.lineWidth = 2;
    for (let i = 0; i < 14; i++) { const y = this.h * (0.15 + hrand(i, 2) * 0.6); const x = ((hrand(i, 3) * this.w + t * 380 * Math.sign(w)) % (this.w + 200) + this.w + 200) % (this.w + 200) - 100; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x - 30 * Math.sign(w), y - 8, x - 80 * Math.sign(w), y); c.stroke(); }
  }
  drawTexts(c) {
    for (const tx of this.texts) {
      const k = tx.age / tx.life; const sc = (k < 0.15 ? 0.6 + k / 0.15 * 0.5 : 1.1 - Math.min(0.1, (k - 0.15))) * tx.size;
      let fs = Math.round(Math.min(this.w * 0.11, this.h * 0.13) * sc);
      c.save(); c.globalAlpha = k > 0.8 ? (1 - k) * 5 : 1; c.translate(this.w / 2, this.h * tx.y); c.rotate(-0.04);
      c.font = `900 ${fs}px Baloo, system-ui`; const mw = c.measureText(tx.text).width; if (mw > this.w * 0.92) { fs = Math.floor(fs * this.w * 0.92 / mw); c.font = `900 ${fs}px Baloo, system-ui`; } c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineWidth = fs * 0.16; c.strokeStyle = tx.stroke; c.lineJoin = 'round'; c.strokeText(tx.text, 0, 0); c.fillStyle = tx.col; c.fillText(tx.text, 0, 0); c.restore();
    }
  }

  // ================= Cú sút toàn lớp (loạt sút quyết định) =================
  finaleKeeper() {
    const f = this.finale; const t = f.t;
    if (t < 6.4) return { x: Math.sin(this.idleT * 1.4) * 0.6, y: 0, rot: 0, pose: 'ready', look: 0 };
    const k = clamp((t - 6.4) / 0.5, 0, 1);
    if (f.super) { const e = ease(k); return { x: lerp(0, -1.6, e), y: 0.6 * e, rot: -1.0 * e, pose: t > 8.2 ? 'sad' : 'reach', look: 1 }; }
    return { x: lerp(0, 1.9, ease(k)), y: 0.7 * ease(k), rot: 0.4 * ease(k), pose: t > 8 ? 'cheer' : 'reach', look: 1 };
  }
  updateFinale(dt) {
    const f = this.finale; f.t += dt; const t = f.t; const fl = f.flags; const snd = this.sound;
    this.camT = t > 6 && t < 9 ? { x: 0, y: 1.8, z: 11.5 } : { ...CAM0 };
    if (!fl.a) { fl.a = 1; this.say('CÚ SÚT TOÀN LỚP!', { col: '#ffe14d', size: 1.1, life: 2.4, y: 0.2 }); if (snd) sfx.drumroll?.(4); }
    if (!fl.b && t > 3.2) { fl.b = 1; this.say(f.super ? 'TUYỆT KỸ: CÚ SÚT TRI THỨC!' : 'DỒN HẾT SỨC MẠNH!', { col: f.super ? '#ffe14d' : '#fff', size: 0.9, life: 2.6, y: 0.2 }); if (snd) sfx.ignite(); }
    if (!fl.c && t > 6) { fl.c = 1; if (snd) { sfx.kickball?.(); sfx.rocket(); } }
    if (!fl.d && t > 6.7) {
      fl.d = 1;
      if (f.super) {
        this.net = { hx: 2.2, hy: 1.6, t: 0, amp: 1.3 }; this.flash = 1.3; this.cheer = 6;
        for (let i = 0; i < 4; i++) setTimeout(() => this.parts.burst(this.w * (0.2 + i * 0.2), this.h * 0.25, 90, { v: 600, g: 300, life: 3, size: 12 }), i * 260);
        this.say('VÀOOOOOO!', { col: '#ffe14d', size: 1.4, life: 2.4, y: 0.32 });
        if (snd) { sfx.netswish?.(); sfx.cheer(4); sfx.fireworks(); setTimeout(() => sfx.victory(), 900); speak('Vào! Tri thức lên ngôi!'); }
      } else { this.cheer = 0; this.say('THỦ MÔN BẮT GỌN!', { col: '#9be7ff', size: 1.05, life: 2.4, y: 0.32 }); if (snd) { sfx.punch(); sfx.crowdOoh?.(); setTimeout(() => sfx.encourage(), 700); } }
    }
    if (!fl.e && t > 9) { fl.e = 1; f.done = true; f.onEnd?.(); }
  }
  drawFinale(c) {
    const f = this.finale; const t = f.t; const balls = f.balls || [];
    const center = this.P(0, 0.6, F.SPOT); const R = Math.min(this.w, this.h);
    // các quả bóng của cả lớp bay lại hợp thành một
    const merge = clamp((t - 0.6) / 2.6, 0, 1);
    // cả lớp đứng thành hàng dưới sân, mỗi bạn góp một quả bóng bay vào quả bóng lớn
    const list = balls.slice(0, 48); const n = list.length; const heads = f.heads || [];
    const rowY = this.h * 0.93, span = Math.min(this.w * 0.92, n * R * 0.09);
    const homeOf = (i) => ({ x: this.w / 2 - span / 2 + (n > 1 ? i / (n - 1) : 0.5) * span, y: rowY - (i % 2) * R * 0.05 });
    list.forEach((b, i) => {
      const hp = homeOf(i); const hop = Math.abs(Math.sin(t * 7 + i)) * R * 0.02 * (t < 6.5 || f.super ? 1 : 0.3);
      const img = heads[i % Math.max(1, heads.length)];
      if (img && img.complete && img.naturalWidth) c.drawImage(img, hp.x - R * 0.035, hp.y - R * 0.07 - hop, R * 0.07, R * 0.073);
      else { c.fillStyle = ['#ef3b3b', '#2f7cf6', '#ffc21a', '#2fbf63'][i % 4]; c.beginPath(); c.arc(hp.x, hp.y - R * 0.035 - hop, R * 0.028, 0, TAU); c.fill(); }
      const k = clamp((t - 0.5 - (i / Math.max(1, n)) * 1.2) / 1.4, 0, 1);
      if (k > 0 && k < 1) { const e = ease(k); const x = lerp(hp.x, center.x, e), y = lerp(hp.y - R * 0.09, center.y - R * 0.02, e) - Math.sin(Math.PI * e) * R * 0.18; drawBall(c, x, y, R * 0.016 * (b.goal ? 1.3 : 1), t * 6 + i, b.ball || 'normal', t, 0.95); }
    });
    void merge;
    // quả bóng lớn
    const gold = f.super; const grow = ease(clamp((t - 0.8) / 2.6, 0, 1));
    if (t < 6) {
      const r = R * 0.02 + R * 0.05 * grow + Math.sin(t * 10) * R * 0.003 * grow;
      const gx = center.x, gy = center.y - R * 0.2 * (1 - grow) - R * 0.02;
      const g = c.createRadialGradient(gx, gy, 0, gx, gy, r * 3.2); g.addColorStop(0, gold ? 'rgba(255,230,120,.75)' : 'rgba(160,220,255,.6)'); g.addColorStop(1, 'rgba(255,230,120,0)');
      c.fillStyle = g; c.fillRect(gx - r * 3.2, gy - r * 3.2, r * 6.4, r * 6.4);
      drawBall(c, gx, gy, r, t * 3, gold ? 'gold' : 'normal', t);
    } else {
      // bay vào góc cao khung thành
      const u = clamp((t - 6) / 0.7, 0, 1); const tx = gold ? 2.3 : 1.9, ty = gold ? 1.75 : 1.4;
      let x = tx * u, y = 0.8 + (ty - 0.8) * u + 0.4 * Math.sin(Math.PI * u), z = F.SPOT * (1 - u);
      if (u >= 1) { const v = t - 6.7; if (gold) { z = -Math.min(NET_D - 0.3, v * 3); y = Math.max(0.5, ty - 2 * v * v); } else { const k = this.finaleKeeper(); x = k.x + 0.1; y = k.y + 1.4; z = 0.6; } }
      const p = this.P(x, y, z); const r = 0.5 * p.s;
      if (u < 1) for (let i = 1; i < 7; i++) { const q = this.P(tx * (u - i * 0.03), 0.8 + (ty - 0.8) * (u - i * 0.03), F.SPOT * (1 - u + i * 0.03)); c.fillStyle = gold ? `rgba(255,210,60,${0.5 - i * 0.07})` : `rgba(200,230,255,${0.4 - i * 0.05})`; c.beginPath(); c.arc(q.x, q.y, r * (1 - i * 0.1), 0, TAU); c.fill(); }
      drawBall(c, p.x, p.y, r, t * 6, gold ? 'gold' : 'normal', t);
    }
    // cúp vàng
    if (gold && t > 7.4) {
      const k = ease(clamp((t - 7.4) / 1, 0, 1)); const x = this.w / 2, y = this.h * (1.1 - 0.5 * k); const s = Math.min(this.w, this.h) * 0.0016;
      drawTrophy(c, x, y, s, t);
    }
  }
}

// cúp vàng
export function drawTrophy(c, x, y, s, t) {
  c.save(); c.translate(x, y); c.scale(s, s);
  const g = lin(c, -80, 0, 80, 0, [[0, '#b07a00'], [0.35, '#ffe68a'], [0.6, '#ffc928'], [1, '#8a5a00']]);
  c.fillStyle = '#5a3a14'; rrect(c, -70, 120, 140, 40, 8); c.fill(); c.fillStyle = '#ffc928'; c.fillRect(-50, 132, 100, 14);
  c.fillStyle = g; c.beginPath(); c.moveTo(-26, 120); c.lineTo(26, 120); c.lineTo(14, 60); c.lineTo(-14, 60); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(-80, -100); c.lineTo(80, -100); c.quadraticCurveTo(76, 40, 0, 62); c.quadraticCurveTo(-76, 40, -80, -100); c.fill();
  c.strokeStyle = g; c.lineWidth = 16; c.beginPath(); c.arc(-86, -40, 34, Math.PI * 0.4, Math.PI * 1.6); c.stroke(); c.beginPath(); c.arc(86, -40, 34, -Math.PI * 0.6, Math.PI * 0.6); c.stroke();
  c.fillStyle = '#fff8d0'; star(c, 0, -30, 34, 14); c.fill();
  c.fillStyle = `rgba(255,255,255,${0.4 + Math.sin(t * 6) * 0.3})`; c.beginPath(); c.ellipse(-40, -60, 10, 30, 0.3, 0, TAU); c.fill();
  c.restore();
}

// lời bình luận tiếng Việt ngắn (nếu trình duyệt hỗ trợ giọng đọc tiếng Việt)
let viVoice = undefined;
export function speak(text) {
  try {
    const ss = window.speechSynthesis; if (!ss) return;
    if (viVoice === undefined) viVoice = (ss.getVoices() || []).find(v => /^vi/i.test(v.lang)) || null;
    if (!viVoice) return;
    const u = new SpeechSynthesisUtterance(text); u.voice = viVoice; u.lang = viVoice.lang; u.rate = 1.15; u.pitch = 1.2; ss.cancel(); ss.speak(u);
  } catch { /* bỏ qua */ }
}

// ảnh minh họa thủ môn cho thẻ giới thiệu
export function keeperThumb(key, w = 200, h = 200) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const c = cv.getContext('2d');
  c.fillStyle = lin(c, 0, 0, 0, h, [[0, '#3b4bb0'], [1, '#1c2462']]); c.fillRect(0, 0, w, h);
  c.fillStyle = '#47ad44'; c.fillRect(0, h * 0.82, w, h * 0.18);
  c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 2; for (let i = 1; i < 8; i++) { c.beginPath(); c.moveTo(i * w / 8, h * 0.08); c.lineTo(i * w / 8, h * 0.82); c.stroke(); }
  c.strokeStyle = '#fff'; c.lineWidth = 6; c.beginPath(); c.moveTo(4, h * 0.82); c.lineTo(4, h * 0.06); c.lineTo(w - 4, h * 0.06); c.lineTo(w - 4, h * 0.82); c.stroke();
  const K = key === 'giant' ? F.GIANT : F.KEEPERS[key];
  if (key === 'octopus' || key === 'giant') drawOctopus(c, w / 2, h * 0.9, h / 360, 0.5, { pose: 'ready', kit: K.kit || '#5b5bf0' });
  else drawActor(c, key, w / 2, h * 0.9, h / 300, 0.5, { pose: 'ready', kit: key === 'robot' ? null : K.kit, gloves: '#ffe14d', marks: false });
  return cv.toDataURL('image/png');
}

// thông tin cầu thủ để vẽ: áo theo đội (nếu chơi theo đội) hoặc theo màu em chọn
export function kickerInfo(p, teamsOn) {
  const team = teamsOn && p.team >= 0 ? F.TEAMS[p.team] : null;
  const items = p.items || [];
  return { shirt: team ? team.color : COLORS[p.color ?? p.look?.color ?? 0], number: ((p.id || 7) % 23) + 1, label: p.name || '', img: avatarImage(p.avatar || p.look?.avatar || 'bunny', 'rgba(0,0,0,0)', items.filter(k => ['headband', 'crown'].includes(k))), goldBoots: items.includes('boots'), captain: items.includes('captain') };
}

// ảnh quả bóng cho thẻ giao diện
const ballCache = new Map();
export function ballThumb(type = 'normal', size = 64) {
  const k = type + size; if (ballCache.has(k)) return ballCache.get(k);
  const cv = document.createElement('canvas'); cv.width = cv.height = size; const c = cv.getContext('2d');
  if (type === 'rocket') { c.fillStyle = 'rgba(255,120,40,.7)'; c.beginPath(); c.moveTo(size * 0.2, size * 0.75); c.lineTo(size * 0.02, size * 0.98); c.lineTo(size * 0.35, size * 0.85); c.fill(); }
  if (type === 'rainbow') ['#ff4b5c', '#ffb02e', '#ffe14d', '#7ee06a', '#3fa9f5', '#a855f7'].forEach((col, i) => { c.strokeStyle = col; c.lineWidth = size * 0.05; c.beginPath(); c.arc(size / 2, size / 2, size * (0.47 - i * 0.0), Math.PI * (0.6 + i * 0.1), Math.PI * (0.75 + i * 0.1)); c.stroke(); });
  if (type === 'gold') { const g = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2); g.addColorStop(0, 'rgba(255,230,120,.8)'); g.addColorStop(1, 'rgba(255,230,120,0)'); c.fillStyle = g; c.fillRect(0, 0, size, size); }
  if (type === 'clone') { drawBall(c, size * 0.3, size * 0.45, size * 0.2, 0.5, 'normal', 0, 0.4); drawBall(c, size * 0.7, size * 0.45, size * 0.2, 1, 'normal', 0, 0.4); }
  drawBall(c, size / 2, size / 2, size * (type === 'giant' ? 0.44 : 0.34), 0.3, type === 'banana' ? 'banana' : type, 0.4, type === 'invisible' ? 0.45 : 1);
  const url = cv.toDataURL('image/png'); ballCache.set(k, url); return url;
}
