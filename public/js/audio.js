// Âm thanh của Siêu Cú Sút – tổng hợp hoàn toàn bằng Web Audio API (giai điệu nguyên bản, không dùng tệp ghi âm).
// Nhạc phòng chờ, nhạc nền khi trả lời (tự giảm âm lượng), nhạc sân vận động, nhạc hồi hộp trước loạt sút quyết định,
// tiếng còi, tiếng sút bóng, bóng chạm lưới, chạm cột, tiếng hò reo và tiếng "ồ" tiếc nuối của khán đài.
const LS = 'sc_audio';
const saved = JSON.parse(localStorage.getItem(LS) || '{}');
export const audioSettings = {
  music: saved.music ?? 0.55, sfx: saved.sfx ?? 0.8, muted: saved.muted ?? false,
  calm: saved.calm ?? (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches),
};
let ctx = null, master, comp, musicBus, sfxBus, noiseBuf, duck = 1;
function save() { localStorage.setItem(LS, JSON.stringify(audioSettings)); }
export function setCalm(v) { audioSettings.calm = !!v; save(); }
export function ensureAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
  ctx = new AC({ latencyHint: 'interactive' });
  master = ctx.createGain(); master.connect(ctx.destination);
  comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.connect(master);
  musicBus = ctx.createGain(); sfxBus = ctx.createGain(); musicBus.connect(comp); sfxBus.connect(comp);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  applyVolumes(); if (pendingMood) { const m = pendingMood; pendingMood = null; playMusic(m); }
  return ctx;
}
export function applyVolumes() {
  if (!ctx) return;
  master.gain.value = audioSettings.muted ? 0 : 1;
  musicBus.gain.setTargetAtTime(audioSettings.music * 0.5 * duck, ctx.currentTime, 0.15);
  sfxBus.gain.value = audioSettings.sfx;
}
export function setVolume(kind, v) { audioSettings[kind] = v; applyVolumes(); save(); }
export function setMuted(m) { audioSettings.muted = m; applyVolumes(); save(); }
// giảm nhạc khi học sinh đang đọc câu hỏi
export function setDuck(on) { duck = on ? 0.3 : 1; applyVolumes(); }

// ---------------- Nhạc cụ tổng hợp ----------------
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
function tone(t, midi, dur, { type = 'triangle', vol = 0.2, bus = musicBus, att = 0.01, rel = 0.12, detune = 0, slide = 0, vib = 0 } = {}) {
  const o = ctx.createOscillator(); const g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(hz(midi), t); o.detune.value = detune; if (slide) o.frequency.exponentialRampToValueAtTime(hz(midi + slide), t + dur);
  if (vib) { const l = ctx.createOscillator(); const lg = ctx.createGain(); l.frequency.value = 5.5; lg.gain.value = vib; l.connect(lg); lg.connect(o.detune); l.start(t); l.stop(t + dur + 0.05); }
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + att); g.gain.setValueAtTime(vol, t + Math.max(att, dur - rel)); g.gain.linearRampToValueAtTime(0, t + dur);
  o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.05);
}
function noise(t, dur, { vol = 0.2, f = 3000, q = 1, type = 'bandpass', bus = musicBus, fEnd } = {}) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = dur > 0.9; const bf = ctx.createBiquadFilter(); bf.type = type; bf.frequency.setValueAtTime(f, t); bf.Q.value = q; if (fEnd) bf.frequency.exponentialRampToValueAtTime(fEnd, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(bf); bf.connect(g); g.connect(bus); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
}
function kick(t, v = 0.5, bus = musicBus) { const o = ctx.createOscillator(); const g = ctx.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2); o.connect(g); g.connect(bus); o.start(t); o.stop(t + 0.22); }
const snare = (t, v = 0.2) => { noise(t, 0.14, { vol: v, f: 2200, q: 0.8 }); tone(t, 55, 0.06, { type: 'triangle', vol: v * 0.5 }); };
const hat = (t, v = 0.07) => noise(t, 0.04, { vol: v, f: 8000, type: 'highpass' });
const brush = (t, v = 0.05) => noise(t, 0.12, { vol: v, f: 5000, q: 0.5 });
const timp = (t, n, v = 0.35) => { tone(t, n, 0.5, { type: 'sine', vol: v, slide: -2 }); noise(t, 0.08, { vol: v * 0.3, f: 300 }); };

// ---------------- Nhạc nền (bộ lập lịch nhìn trước) ----------------
// Mỗi kiểu nhạc là một vòng 4 ô nhịp × 16 phách con, giai điệu viết riêng cho trò chơi.
const MOODS = {
  // phòng chờ: jazz nhẹ, bass đi bộ, đàn dây gẩy
  lobby: { bpm: 108, chords: [[60, 64, 67, 71], [57, 60, 64, 67], [62, 65, 69, 72], [55, 59, 62, 65]], bass: [[48, 52, 55, 57], [45, 48, 52, 53], [50, 53, 57, 55], [43, 47, 50, 52]],
    mel: [[76, null, 74, null, 72, null, 71, 72, null, null, 67, null, 69, null, null, null], [72, null, 71, null, 69, null, 67, 69, null, null, 64, null, 67, null, null, null], [74, null, 72, null, 74, 77, null, 76, null, 74, 72, null, 69, null, null, null], [71, null, 72, null, 74, null, 71, null, 67, null, null, null, null, null, null, null]] },
  // khi trả lời: nhịp nhún nhảy nhẹ nhàng (tự giảm âm lượng)
  quiz: { bpm: 100, chords: [[60, 64, 67], [65, 69, 72], [57, 60, 64], [55, 59, 62]], bass: [[48], [53], [45], [43]] },
  // phim hoạt hình vui nhộn: kèn tuba "ùm-pa" + mộc cầm
  // phòng thí nghiệm sáng tạo: mộc cầm sủi bọt + kèn tuba nhún nhảy
  lab: { bpm: 126, chords: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]], bass: [[36, 43], [31, 38], [33, 40], [29, 36]],
    mel: [[72, 74, 76, null, 79, null, 76, null, 72, null, 74, 76, 74, null, null, null], [71, 72, 74, null, 77, null, 74, null, 71, null, 72, 74, 71, null, null, null], [69, 71, 72, null, 76, null, 72, null, 69, 72, 76, 81, 79, null, null, null], [77, null, 76, null, 74, null, 72, null, 71, null, 72, null, 74, null, 79, null]] },
  'film-epic': { bpm: 96, chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], bass: [[33], [29], [36], [31]],
    mel: [[69, null, null, 72, 76, null, null, null, 74, null, 72, null, 71, null, null, null], [69, null, null, 72, 77, null, null, null, 76, null, 74, null, 72, null, null, null], [72, null, null, 76, 79, null, null, null, 77, null, 76, null, 74, null, 72, null], [74, null, 76, null, 79, null, null, null, 83, null, null, null, null, null, null, null]] },
  'film-mystery': { bpm: 92, chords: [[57, 60, 64], [57, 60, 65], [56, 59, 64], [57, 60, 64]], bass: [[33], [29], [28], [33]],
    mel: [[76, null, null, null, 77, null, 76, null, 72, null, null, null, null, null, null, null], [76, null, null, null, 77, null, 81, null, 80, null, null, null, null, null, null, null], [76, null, 75, null, 76, null, 80, null, 83, null, null, null, 81, null, null, null], [80, null, 77, null, 76, null, null, null, null, null, null, null, null, null, null, null]] },
  // sân vận động: trống cổ vũ "tùng tùng – tùng tùng tùng" và kèn đồng hào hứng
  stadium: { bpm: 132, chords: [[60, 64, 67], [65, 69, 72], [62, 65, 69], [55, 59, 62]], bass: [[36, 43], [41, 48], [38, 45], [31, 38]],
    mel: [[72, null, 72, null, 76, null, 79, null, 77, null, 76, null, 74, null, null, null], [77, null, 77, null, 81, null, 79, null, 77, null, 76, null, 74, null, null, null], [74, null, 74, null, 77, null, 81, null, 79, null, 77, null, 76, null, 74, null], [71, null, 72, null, 74, null, 76, null, 79, null, null, null, 79, null, null, null]] },
  // kích hoạt: dồn dập, bass chạy nốt móc kép
  drive: { bpm: 150, chords: [[57, 60, 64], [62, 65, 69], [55, 59, 62], [60, 64, 67]], bass: [[33, 45], [38, 50], [31, 43], [36, 48]],
    mel: [[76, null, 76, 79, null, 76, 74, null, 72, null, 74, null, 76, null, null, null], [77, null, 77, 81, null, 77, 76, null, 74, null, 76, null, 77, null, null, null], [74, null, 74, 79, null, 74, 72, null, 71, null, 72, null, 74, null, null, null], [76, null, 79, null, 81, null, 79, 76, 72, null, null, null, null, null, null, null]] },
  results: { bpm: 120, chords: [[60, 64, 67], [65, 69, 72], [55, 59, 62], [60, 64, 67]], bass: [[36, 43], [41, 48], [31, 38], [36, 43]],
    mel: [[72, null, 72, 74, 76, null, 79, null, 76, null, 72, null, 74, null, null, null], [77, null, 77, 76, 74, null, 72, null, 69, null, 72, null, 77, null, null, null], [79, null, 77, 76, 74, null, 71, null, 74, null, 79, null, 77, null, null, null], [76, null, 74, null, 72, null, null, null, 84, null, null, null, null, null, null, null]] },
};
let currentMood = null, pendingMood = null, schedTimer = null, nextT = 0, step = 0;
export function playMusic(mood) {
  if (!ctx) { pendingMood = mood; return; }
  if (mood === currentMood) return;
  currentMood = mood; step = 0; nextT = ctx.currentTime + 0.1;
  clearInterval(schedTimer);
  if (!mood) return;
  schedTimer = setInterval(tick, 25);
}
// khoảnh khắc im lặng: tắt hẳn nhạc trong vài giây rồi trở lại
export function hush(sec = 1.2) { if (!ctx) return; const t = ctx.currentTime; musicBus.gain.cancelScheduledValues(t); musicBus.gain.setTargetAtTime(0, t, 0.05); setTimeout(() => applyVolumes(), sec * 1000); }
export function stopMusic() { currentMood = null; clearInterval(schedTimer); }
export const musicMood = () => currentMood;
function tick() {
  const M = MOODS[currentMood] || MOODS.quiz; const bpm = currentMood === 'suspense' ? 120 : currentMood === 'studio' ? 126 : M.bpm;
  const spb = 60 / bpm / 4;
  while (nextT < ctx.currentTime + 0.15) { playStep(nextT, step, spb); nextT += spb; step++; }
}
function playStep(t, s, spb) {
  const m = currentMood; const M = MOODS[m] || MOODS.quiz; const bar = Math.floor(s / 16) % 4, i = s % 16; const ch = M.chords[bar];
  if (m === 'suspense') { // trống lăn hồi hộp + nốt trầm dâng dần
    noise(t, spb * 0.9, { vol: 0.05 + (s % 64) / 64 * 0.07, f: 1800, q: 0.7 });
    if (i % 8 === 0) tone(t, 33 + Math.floor((s % 64) / 16), spb * 8, { type: 'sawtooth', vol: 0.05, att: 0.2 });
    if (i % 4 === 0) tone(t, 69 + (Math.floor(s / 4) % 2), spb * 2, { type: 'triangle', vol: 0.03, vib: 20 });
    return;
  }
  if (m === 'studio') { // máy quay khởi động: nhịp tiến lên rộn ràng
    if (i % 4 === 0) kick(t, 0.32); if (i % 2 === 1) hat(t, 0.05); if (i === 4 || i === 12) snare(t, 0.12);
    tone(t, [48, 48, 55, 53][bar] + (i % 2 ? 12 : 0), spb * 0.9, { type: 'square', vol: 0.05 });
    if (i % 4 === 0) [60, 64, 67].forEach(n => tone(t, n + [0, 0, 7, 5][bar], spb * 3, { type: 'sawtooth', vol: 0.025 }));
    return;
  }
  if (m === 'lobby') {
    if (i % 4 === 0) tone(t, M.bass[bar][i / 4], spb * 3.6, { type: 'triangle', vol: 0.2 });
    if (i === 2 || i === 10) ch.forEach(n => tone(t, n, spb * 1.2, { type: 'triangle', vol: 0.04, att: 0.005, rel: 0.06 }));
    if (i % 4 === 0) brush(t, 0.04); if (i % 4 === 3) brush(t, 0.025);
    const n = M.mel[bar][i]; if (n) tone(t, n, spb * 1.8, { type: 'sine', vol: 0.07, vib: 8 });
    return;
  }
  if (m === 'quiz') {
    if (i % 8 === 0) tone(t, M.bass[bar][0], spb * 3, { type: 'sine', vol: 0.18 });
    if (i % 2 === 0) tone(t, ch[(i / 2) % 3] + 12, spb * 0.9, { type: 'triangle', vol: 0.05, att: 0.003, rel: 0.05 });
    if (i % 4 === 2) hat(t, 0.025);
    return;
  }
  if (m === 'lab' || m === 'results') {
    if (m === 'lab' && i % 8 === 5) tone(t, 84 + ((s >> 3) % 5) * 2, spb * 0.6, { type: 'sine', vol: 0.035, slide: 7 });
    if (i % 4 === 0) tone(t, M.bass[bar][(i / 4) % 2], spb * 1.6, { type: 'square', vol: 0.07, att: 0.005 });
    if (i % 4 === 2) ch.forEach(n => tone(t, n, spb * 0.8, { type: 'triangle', vol: 0.045, att: 0.003 }));
    if (i % 4 === 0) kick(t, 0.25); if (i === 4 || i === 12) snare(t, 0.1);
    const n = M.mel[bar][i]; if (n) { tone(t, n + 12, spb * 0.9, { type: 'sine', vol: 0.08, att: 0.002, rel: 0.1 }); tone(t, n, spb * 1.4, { type: 'square', vol: 0.025 }); }
    if (m === 'results' && i % 2 === 1) hat(t, 0.04);
    return;
  }
  if (m === 'film-epic') {
    if (i === 0) { timp(t, M.bass[bar][0] + 12); ch.forEach(n => tone(t, n, spb * 16, { type: 'sawtooth', vol: 0.03, att: 0.3, rel: 0.5 })); }
    if (i === 8 || i === 14) timp(t, M.bass[bar][0] + 12, 0.25);
    if (i % 2 === 0) tone(t, M.bass[bar][0] + 12, spb * 1.8, { type: 'triangle', vol: 0.08 });
    const n = M.mel[bar][i]; if (n) { tone(t, n, spb * 3, { type: 'sawtooth', vol: 0.045, att: 0.04, detune: 6 }); tone(t, n - 12, spb * 3, { type: 'square', vol: 0.03, att: 0.04 }); }
    return;
  }
  if (m === 'film-mystery') {
    if (i % 2 === 0) tone(t, ch[(i / 2) % 3] + (i % 8 < 4 ? 0 : 12), spb * 1.8, { type: 'triangle', vol: 0.05 });
    if (i === 0) tone(t, M.bass[bar][0], spb * 16, { type: 'sine', vol: 0.18, att: 0.2 });
    if (i % 8 === 4) noise(t, 0.3, { vol: 0.03, f: 6000, q: 3 });
    const n = M.mel[bar][i]; if (n) tone(t, n, spb * 4, { type: 'sine', vol: 0.08, vib: 35, att: 0.08 });
    return;
  }
  if (m === 'stadium') {
    const drum = [1, 0, 1, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 0, 0];
    if (drum[i]) { kick(t, i % 4 === 0 ? 0.4 : 0.28); noise(t, 0.1, { vol: 0.05, f: 900, q: 0.6 }); }
    if (i % 2 === 1) hat(t, 0.035); if (i === 4 || i === 12) snare(t, 0.11);
    if (i % 4 === 0) tone(t, M.bass[bar][(i / 4) % 2], spb * 2, { type: 'triangle', vol: 0.12 });
    if (i % 8 === 0) ch.forEach(n => tone(t, n, spb * 3, { type: 'sawtooth', vol: 0.022, att: 0.02 }));
    const n = M.mel[bar][i]; if (n) { tone(t, n, spb * 1.6, { type: 'sawtooth', vol: 0.04, att: 0.02, detune: 5 }); tone(t, n - 12, spb * 1.6, { type: 'square', vol: 0.02 }); }
    if (bar === 3 && i >= 12) noise(t, spb, { vol: 0.03, f: 1500, q: 0.8 }); // khán giả hò theo cuối câu nhạc
    return;
  }
  if (m === 'drive') {
    if (i % 2 === 0) hat(t, 0.06); if (s % 64 >= 48 && i % 2 === 1) snare(t, 0.05 + (s % 16) / 160);
    if (i % 4 === 0) kick(t, 0.38); if (i % 4 === 2) noise(t, 0.08, { vol: 0.08, f: 9000, type: 'highpass' }); if (i === 4 || i === 12) { snare(t, 0.12); }
    tone(t, M.bass[bar][i % 2], spb * 0.8, { type: 'sawtooth', vol: 0.06 });
    if (i % 8 === 6) ch.forEach(n => tone(t, n + 12, spb * 1.5, { type: 'square', vol: 0.025 }));
    const n = M.mel[bar][i]; if (n) tone(t, n, spb * 1.2, { type: 'square', vol: 0.04, detune: 5 });
  }
}

// ---------------- Hiệu ứng âm thanh ----------------
const now = () => ctx.currentTime;
const S = (fn) => (...a) => { if (!ctx || audioSettings.muted) return; try { fn(...a); } catch { /* bỏ qua */ } };
const T = (t, n, d, o) => tone(t, n, d, { bus: sfxBus, ...o });
const N = (t, d, o) => noise(t, d, { bus: sfxBus, ...o });
// tiếng cười của khán giả: nhiều giọng "ha ha" tổng hợp bằng sóng có lọc formant
function laughVoice(t, base, n) { for (let i = 0; i < n; i++) { const tt = t + i * 0.14; T(tt, base + (i % 2 ? -1 : 0), 0.1, { type: 'sawtooth', vol: 0.025, att: 0.01, rel: 0.05, slide: -2 }); N(tt, 0.09, { vol: 0.04, f: 1100 + base * 4, q: 4 }); } }
export const sfx = {
  select: S(() => T(now(), 84, 0.05, { type: 'triangle', vol: 0.07 })),
  submit: S(() => { const t = now(); T(t, 79, 0.08, { vol: 0.1 }); T(t + 0.07, 86, 0.12, { vol: 0.1 }); }),
  vote: S(() => { const t = now(); N(t, 0.05, { vol: 0.12, f: 2500 }); T(t, 72, 0.1, { type: 'square', vol: 0.06 }); T(t + 0.08, 79, 0.18, { type: 'square', vol: 0.06 }); }),
  correct: S(() => { const t = now(); [72, 76, 79, 84].forEach((n, i) => T(t + i * 0.08, n, 0.22, { vol: 0.16 })); }),
  encourage: S(() => { const t = now(); [67, 71, 74].forEach((n, i) => T(t + i * 0.09, n, 0.2, { type: 'sine', vol: 0.1 })); }),
  tick: S(() => T(now(), 96, 0.03, { type: 'sine', vol: 0.06 })),
  whoosh: S(() => N(now(), 0.5, { vol: 0.18, f: 400, q: 0.8, fEnd: 4000 })),
  item: S(() => { const t = now(); [72, 76, 79, 84, 88].forEach((n, i) => T(t + i * 0.06, n, 0.16, { vol: 0.12 })); }),
  reveal: S(() => { const t = now(); kick(t, 0.5, sfxBus); N(t, 0.6, { vol: 0.2, f: 6000, type: 'highpass' }); [60, 64, 67, 72].forEach(n => T(t, n, 0.7, { type: 'sawtooth', vol: 0.05 })); }),
  page: S(() => N(now(), 0.12, { vol: 0.05, f: 3000, q: 0.7 })),
  start: S(() => { const t = now(); [60, 64, 67, 72].forEach((n, i) => T(t + i * 0.1, n, 0.25, { type: 'square', vol: 0.08 })); }),
  victory: S(() => { const t = now(); const mel = [[72, 0.15], [72, 0.15], [72, 0.15], [76, 0.45], [74, 0.15], [76, 0.15], [79, 0.9]]; let x = t; mel.forEach(([n, d]) => { T(x, n, d, { type: 'square', vol: 0.09 }); T(x, n - 12, d, { vol: 0.1 }); x += d; }); [60, 64, 67, 72].forEach(n => T(x - 0.9, n, 1.2, { vol: 0.05 })); }),
  // ---- phim trường
  projector: S((dur = 2.5) => { const t = now(); for (let i = 0; i < dur * 22; i++) N(t + i / 22, 0.03, { vol: 0.07, f: 2500, q: 2 }); N(t, dur, { vol: 0.04, f: 300, q: 0.5 }); }),
  clapper: S(() => { const t = now(); N(t, 0.06, { vol: 0.45, f: 3000, q: 0.6 }); T(t, 90, 0.03, { type: 'square', vol: 0.1 }); }),
  fanfare: S(() => { const t = now(); [[67, 0, 0.18], [72, 0.18, 0.18], [76, 0.36, 0.18], [79, 0.54, 0.6]].forEach(([n, d, l]) => { T(t + d, n, l, { type: 'sawtooth', vol: 0.06, detune: 6 }); T(t + d, n - 12, l, { type: 'square', vol: 0.04 }); }); kick(t + 0.54, 0.4, sfxBus); }),
  steps: S((n = 6) => { const t = now(); for (let i = 0; i < n; i++) { N(t + i * 0.22, 0.05, { vol: 0.12, f: 500, q: 1 }); T(t + i * 0.22, 40, 0.05, { type: 'sine', vol: 0.12 }); } }),
  slidewhistle: S(() => { const t = now(); T(t, 72, 0.5, { type: 'sine', vol: 0.12, slide: 14 }); T(t + 0.5, 86, 0.4, { type: 'sine', vol: 0.12, slide: -18 }); }),
  whistleDown: S(() => T(now(), 96, 0.8, { type: 'sine', vol: 0.1, slide: -24, vib: 10 })),
  thud: S(() => { const t = now(); kick(t, 0.6, sfxBus); N(t, 0.25, { vol: 0.15, f: 300, q: 0.5 }); }),
  boing: S(() => T(now(), 55, 0.4, { type: 'sine', vol: 0.2, slide: 14, vib: 60 })),
  magic: S(() => { const t = now(); for (let i = 0; i < 10; i++) T(t + i * 0.04, 84 + (i * 5) % 14, 0.12, { type: 'sine', vol: 0.06 }); }),
  skid: S(() => { const t = now(); N(t, 0.8, { vol: 0.15, f: 2800, q: 8, fEnd: 1600 }); T(t, 76, 0.8, { type: 'sawtooth', vol: 0.03, slide: -8 }); }),
  startle: S(() => { const t = now(); T(t, 79, 0.12, { type: 'square', vol: 0.08, slide: 12 }); N(t, 0.15, { vol: 0.12, f: 1500 }); T(t + 0.1, 60, 0.3, { type: 'triangle', vol: 0.1, slide: 24 }); }),
  shrink: S(() => { const t = now(); T(t, 60, 0.6, { type: 'square', vol: 0.06, slide: 30 }); T(t + 0.6, 96, 0.1, { type: 'sine', vol: 0.08 }); }),
  sneeze: S(() => { const t = now(); N(t, 0.4, { vol: 0.08, f: 1200, q: 2, fEnd: 2500 }); N(t + 0.45, 0.35, { vol: 0.35, f: 3500, q: 0.6, fEnd: 800 }); T(t + 0.45, 64, 0.2, { type: 'sawtooth', vol: 0.05, slide: -12 }); }),
  disco: S(() => { const t = now(); for (let i = 0; i < 8; i++) { kick(t + i * 0.25, 0.3, sfxBus); N(t + i * 0.25 + 0.125, 0.05, { vol: 0.08, f: 9000, type: 'highpass' }); T(t + i * 0.125, [45, 57][i % 2], 0.1, { type: 'sawtooth', vol: 0.05 }); } }),
  laugh: S(() => { const t = now(); laughVoice(t, 62, 5); laughVoice(t + 0.05, 69, 4); laughVoice(t + 0.12, 55, 4); laughVoice(t + 0.2, 74, 3); }),
  applause: S((dur = 2.2) => { const t = now(); for (let i = 0; i < dur * 60; i++) N(t + Math.random() * dur, 0.04, { vol: 0.08 * (1 - (i / (dur * 60)) * 0.5), f: 1500 + Math.random() * 1500, q: 1.2 }); }),
  cheer: S((dur = 2) => { const t = now(); for (let i = 0; i < 14; i++) { const st = t + Math.random() * 0.4; const n = 64 + Math.floor(Math.random() * 12); T(st, n, dur * 0.6, { type: 'sawtooth', vol: 0.018, att: 0.1, slide: 3, vib: 30 }); } sfx.applause(dur); }),
  credits: S(() => { const t = now(); [72, 76, 79, 84, 79, 76, 72].forEach((n, i) => T(t + i * 0.18, n, 0.3, { type: 'sine', vol: 0.08 })); }),
  engine: S((dur = 1.5) => { const t = now(); const o = ctx.createOscillator(); const g = ctx.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(55, t); o.frequency.linearRampToValueAtTime(120, t + dur); g.gain.setValueAtTime(0.05, t); g.gain.linearRampToValueAtTime(0, t + dur); const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600; o.connect(f); f.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + dur); }),
  honk: S(() => { const t = now(); [0, 0.25].forEach(d => { T(t + d, 64, 0.18, { type: 'square', vol: 0.08 }); T(t + d, 68, 0.18, { type: 'square', vol: 0.06 }); }); }),
  cluck: S(() => { const t = now(); for (let i = 0; i < 4; i++) { T(t + i * 0.12, 70 - i, 0.07, { type: 'square', vol: 0.06, slide: 6 }); N(t + i * 0.12, 0.05, { vol: 0.08, f: 1800, q: 3 }); } T(t + 0.55, 76, 0.5, { type: 'sawtooth', vol: 0.06, slide: -10 }); }),
  stomp: S((n = 4) => { const t = now(); for (let i = 0; i < n; i++) { kick(t + i * 0.4, 0.7, sfxBus); N(t + i * 0.4, 0.3, { vol: 0.12, f: 200 }); } }),
  ufo: S(() => { const t = now(); T(t, 74, 2.2, { type: 'sine', vol: 0.08, vib: 120 }); T(t, 50, 2.2, { type: 'sawtooth', vol: 0.03, vib: 40 }); }),
  beeps: S(() => { const t = now(); for (let i = 0; i < 8; i++) T(t + i * 0.1, 80 + ((i * 7) % 12), 0.06, { type: 'square', vol: 0.05 }); }),
  baby: S(() => { const t = now(); T(t, 79, 0.25, { type: 'sine', vol: 0.08, slide: 5, vib: 40 }); T(t + 0.3, 84, 0.3, { type: 'sine', vol: 0.08, slide: -7, vib: 40 }); }),
  bubbles: S(() => { const t = now(); for (let i = 0; i < 10; i++) T(t + i * 0.07, 72 + Math.random() * 20, 0.06, { type: 'sine', vol: 0.06, slide: 8 }); }),
  splat: S(() => { const t = now(); N(t, 0.25, { vol: 0.3, f: 600, q: 0.6, fEnd: 200 }); T(t, 50, 0.2, { type: 'sine', vol: 0.15, slide: -10 }); }),
  zap: S(() => { const t = now(); T(t, 90, 0.4, { type: 'sawtooth', vol: 0.05, slide: -30 }); }),
  quack: S(() => { const t = now(); for (let i = 0; i < 3; i++) T(t + i * 0.16, 62, 0.12, { type: 'sawtooth', vol: 0.07, slide: -5 }); }),
  rocket: S(() => { const t = now(); N(t, 2, { vol: 0.2, f: 300, q: 0.4, fEnd: 1500 }); }),
  flap: S(() => { const t = now(); for (let i = 0; i < 6; i++) N(t + i * 0.28, 0.15, { vol: 0.15, f: 400, q: 0.6, fEnd: 150 }); }),
  jingle: S(() => { const t = now(); [84, 88, 91, 88, 84, 88, 91, 96].forEach((n, i) => T(t + i * 0.15, n, 0.14, { type: 'sine', vol: 0.07 })); }),
  shimmer: S(() => { const t = now(); for (let i = 0; i < 16; i++) T(t + i * 0.05, 84 + (i * 3) % 16, 0.3, { type: 'sine', vol: 0.04 }); }),
  pop: S(() => { const t = now(); N(t, 0.1, { vol: 0.3, f: 1400, q: 0.9, fEnd: 400 }); }),
  // ---- hiệu ứng máy móc
  plug: S(() => { const t = now(); N(t, 0.06, { vol: 0.3, f: 1200, q: 2 }); T(t, 40, 0.15, { type: 'square', vol: 0.08 }); }),
  domino: S(() => { const t = now(); N(t, 0.035, { vol: 0.22, f: 2600 + Math.random() * 800, q: 3 }); T(t, 88 + Math.random() * 4, 0.02, { type: 'square', vol: 0.03 }); }),
  domglow: S(() => { const t = now(); N(t, 0.03, { vol: 0.15, f: 3000, q: 3 }); T(t, 90 + Math.floor(Math.random() * 8), 0.08, { type: 'sine', vol: 0.05 }); }),
  boom: S(() => { const t = now(); kick(t, 0.9, sfxBus); N(t, 0.7, { vol: 0.35, f: 180, q: 0.4 }); }),
  roll: S((d = 2.5) => { const t = now(); N(t, d, { vol: 0.06, f: 450, q: 1.5, fEnd: 700 }); }),
  rollheavy: S((d = 2.5) => { const t = now(); N(t, d, { vol: 0.12, f: 160, q: 1, fEnd: 260 }); }),
  whirl: S(() => { const t = now(); T(t, 67, 1.2, { type: 'sine', vol: 0.06, slide: 12, vib: 70 }); N(t, 1.2, { vol: 0.05, f: 900, q: 4, fEnd: 2400 }); }),
  jump: S(() => { const t = now(); T(t, 60, 0.35, { type: 'square', vol: 0.06, slide: 19 }); }),
  clunk: S(() => { const t = now(); kick(t, 0.6, sfxBus); T(t, 45, 0.2, { type: 'square', vol: 0.06 }); }),
  plop: S(() => { const t = now(); T(t, 70, 0.12, { type: 'sine', vol: 0.15, slide: -12 }); }),
  rope: S(() => { const t = now(); for (let i = 0; i < 10; i++) N(t + i * 0.1, 0.05, { vol: 0.05, f: 1800, q: 4 }); }),
  gears: S((d = 2) => { const t = now(); for (let i = 0; i < d * 12; i++) { N(t + i / 12, 0.03, { vol: 0.12, f: 3200, q: 6 }); if (i % 3 === 0) T(t + i / 12, 48, 0.04, { type: 'square', vol: 0.03 }); } }),
  gearbig: S((d = 2.5) => { const t = now(); for (let i = 0; i < d * 6; i++) { N(t + i / 6, 0.08, { vol: 0.2, f: 900, q: 3 }); kick(t + i / 6, 0.25, sfxBus); } }),
  belt: S((d = 2) => { const t = now(); N(t, d, { vol: 0.05, f: 600, q: 2 }); for (let i = 0; i < d * 8; i++) N(t + i / 8, 0.02, { vol: 0.06, f: 2500, q: 5 }); }),
  boingbig: S(() => { T(now(), 40, 0.8, { type: 'sine', vol: 0.25, slide: 24, vib: 90 }); }),
  bell: S(() => { const t = now(); [0, 7, 12, 16].forEach((d, i) => T(t, 79 + d, 2.2 - i * 0.3, { type: 'sine', vol: 0.09 - i * 0.015, att: 0.002, rel: 1.6 })); }),
  click: S(() => { const t = now(); N(t, 0.03, { vol: 0.25, f: 4000, q: 2 }); T(t, 84, 0.04, { type: 'square', vol: 0.05 }); }),
  lever: S(() => { const t = now(); N(t, 0.12, { vol: 0.2, f: 900, q: 2, fEnd: 400 }); kick(t + 0.1, 0.35, sfxBus); }),
  alarm: S(() => { const t = now(); for (let i = 0; i < 12; i++) T(t + i * 0.07, i % 2 ? 93 : 96, 0.06, { type: 'square', vol: 0.05 }); }),
  squeak: S(() => { const t = now(); T(t, 96, 0.08, { type: 'sine', vol: 0.08, slide: 5 }); T(t + 0.12, 98, 0.1, { type: 'sine', vol: 0.08, slide: -4 }); }),
  wheel: S((d = 2.2) => { const t = now(); for (let i = 0; i < d * 10; i++) N(t + i / 10, 0.03, { vol: 0.07, f: 1600, q: 4 }); T(t, 50, d, { type: 'sawtooth', vol: 0.02, slide: 12 }); }),
  wheelfast: S((d = 2) => { const t = now(); for (let i = 0; i < d * 20; i++) N(t + i / 20, 0.02, { vol: 0.07, f: 2200, q: 4 }); T(t, 55, d, { type: 'sawtooth', vol: 0.03, slide: 24 }); }),
  machine: S((d = 2) => { const t = now(); for (let i = 0; i < d * 8; i++) { T(t + i / 8, 43 + (i % 2) * 3, 0.08, { type: 'square', vol: 0.05 }); N(t + i / 8, 0.05, { vol: 0.06, f: 1200 }); } }),
  candy: S(() => { const t = now(); for (let i = 0; i < 18; i++) T(t + i * 0.07, 80 + Math.floor(Math.random() * 16), 0.05, { type: 'sine', vol: 0.05 }); }),
  splash: S(() => { const t = now(); N(t, 0.5, { vol: 0.3, f: 1200, q: 0.5, fEnd: 400 }); T(t, 60, 0.15, { type: 'sine', vol: 0.1, slide: -14 }); }),
  spring: S(() => T(now(), 60, 0.3, { type: 'sine', vol: 0.15, slide: 12, vib: 50 })),
  punch: S(() => { const t = now(); kick(t, 0.7, sfxBus); N(t, 0.12, { vol: 0.35, f: 1500, q: 0.5 }); }),
  robotboot: S(() => { const t = now(); [48, 55, 60, 67, 72].forEach((n, i) => T(t + i * 0.08, n, 0.1, { type: 'square', vol: 0.05 })); for (let i = 0; i < 6; i++) T(t + 0.5 + i * 0.07, 84 + ((i * 5) % 12), 0.05, { type: 'square', vol: 0.04 }); }),
  robotdance: S(() => { const t = now(); for (let i = 0; i < 12; i++) { kick(t + i * 0.2, 0.3, sfxBus); T(t + i * 0.1, [69, 72, 76, 72][i % 4], 0.08, { type: 'square', vol: 0.04 }); } }),
  djscratch: S(() => { const t = now(); for (let i = 0; i < 4; i++) N(t + i * 0.18, 0.15, { vol: 0.2, f: 900 + (i % 2) * 900, q: 3, fEnd: 2000 - (i % 2) * 900 }); sfx.robotdance(); }),
  hush: S(() => { hush(1.3); }),
  ignite: S(() => { const t = now(); N(t, 1.1, { vol: 0.2, f: 500, q: 0.5, fEnd: 1500 }); for (let i = 0; i < 8; i++) N(t + i * 0.12, 0.06, { vol: 0.1, f: 3000, q: 2 }); }),
  fireworks: S(() => { const t = now(); for (let i = 0; i < 7; i++) { T(t + i * 0.55, 72, 0.4, { type: 'sine', vol: 0.03, slide: 20 }); kick(t + i * 0.55 + 0.4, 0.5, sfxBus); N(t + i * 0.55 + 0.4, 0.8, { vol: 0.15, f: 4000, type: 'highpass' }); } }),
  confetti: S(() => { const t = now(); for (let i = 0; i < 4; i++) N(t + i * 0.15, 0.12, { vol: 0.3, f: 1600, q: 0.8, fEnd: 500 }); sfx.shimmer(); }),
  laser: S(() => { const t = now(); for (let i = 0; i < 8; i++) T(t + i * 0.2, 96 - i * 2, 0.25, { type: 'sawtooth', vol: 0.03, slide: -24 }); }),
  part: S(() => { const t = now(); N(t, 0.04, { vol: 0.2, f: 2500, q: 3 }); T(t, 67, 0.07, { type: 'square', vol: 0.06 }); T(t + 0.06, 79, 0.1, { type: 'triangle', vol: 0.08 }); }),
  // ---- sân bóng
  whistle: S((long = false) => { const t = now(); const d = long ? 0.9 : 0.35; const o = ctx.createOscillator(); const g = ctx.createGain(); const l = ctx.createOscillator(); const lg = ctx.createGain(); o.type = 'sine'; o.frequency.value = 2650; l.frequency.value = 38; lg.gain.value = 140; l.connect(lg); lg.connect(o.frequency); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.14, t + 0.02); g.gain.setValueAtTime(0.14, t + d - 0.05); g.gain.linearRampToValueAtTime(0, t + d); o.connect(g); g.connect(sfxBus); o.start(t); l.start(t); o.stop(t + d + 0.05); l.stop(t + d + 0.05); N(t, d, { vol: 0.03, f: 2600, q: 4 }); }),
  whistleShort: S(() => sfx.whistle(false)),
  whistleEnd: S(() => { sfx.whistle(false); setTimeout(() => sfx.whistle(false), 420); setTimeout(() => sfx.whistle(true), 840); }),
  kickball: S(() => { const t = now(); kick(t, 0.75, sfxBus); N(t, 0.07, { vol: 0.32, f: 1800, q: 0.6 }); T(t, 50, 0.08, { type: 'square', vol: 0.05 }); }),
  netswish: S(() => { const t = now(); N(t, 0.6, { vol: 0.22, f: 5000, q: 0.5, fEnd: 1500 }); N(t + 0.05, 0.4, { vol: 0.12, f: 900, q: 0.8 }); kick(t, 0.25, sfxBus); }),
  clang: S(() => { const t = now(); [0, 5.1, 9.3, 14.2].forEach((d, i) => T(t, 81 + d, 1.4 - i * 0.25, { type: 'sine', vol: 0.11 - i * 0.02, att: 0.001, rel: 1 })); N(t, 0.05, { vol: 0.3, f: 4000, q: 1 }); }),
  crowdOoh: S(() => { const t = now(); for (let i = 0; i < 12; i++) { const n = 52 + Math.floor(Math.random() * 10); T(t + Math.random() * 0.15, n, 1.0, { type: 'sawtooth', vol: 0.016, att: 0.15, slide: -4, vib: 20 }); } N(t, 1, { vol: 0.05, f: 700, q: 0.7 }); }),
  horn: S(() => { const t = now(); [0, 0.32].forEach(d => { T(t + d, 62, 0.28, { type: 'sawtooth', vol: 0.07 }); T(t + d, 69, 0.28, { type: 'sawtooth', vol: 0.05 }); }); T(t + 0.64, 64, 0.7, { type: 'sawtooth', vol: 0.08, vib: 20 }); T(t + 0.64, 71, 0.7, { type: 'sawtooth', vol: 0.06, vib: 20 }); }),
  drumroll: S((dur = 3) => { const t = now(); const n = Math.floor(dur * 22); for (let i = 0; i < n; i++) N(t + i / 22, 0.05, { vol: 0.04 + (i / n) * 0.12, f: 1800, q: 0.7 }); T(t + dur, 41, 0.5, { type: 'sine', vol: 0.3, slide: -5 }); }),
  yawn: S(() => { const t = now(); T(t, 55, 1.1, { type: 'sawtooth', vol: 0.05, att: 0.2, slide: -7, vib: 15 }); N(t, 1.1, { vol: 0.05, f: 700, q: 2, fEnd: 300 }); }),
  wave: S(() => { const t = now(); for (let i = 0; i < 20; i++) N(t + i * 0.08, 0.4, { vol: 0.03 + Math.sin(i / 20 * Math.PI) * 0.06, f: 1200 + i * 40, q: 0.8 }); }),
  unlock: S(() => { const t = now(); T(t, 72, 0.08, { type: 'square', vol: 0.06 }); [79, 84, 88].forEach((n, i) => T(t + 0.1 + i * 0.07, n, 0.15, { type: 'sine', vol: 0.09 })); }),
  energy: S(() => { const t = now(); T(t, 60 + Math.floor(Math.random() * 12), 0.12, { type: 'sawtooth', vol: 0.05, slide: 12 }); }),
};
// âm thanh theo kịch bản (tên trùng với sfx); vài tên ghép nhiều hiệu ứng
const CUES = { victory: ['victory'], cheer: ['cheer'] };
export function cue(name) {
  if (!ctx || audioSettings.muted) return;
  const list = CUES[name] || [name];
  list.forEach((n, i) => { const fn = sfx[n]; if (fn) { if (i) setTimeout(() => fn(), i * 350); else fn(); } });
}
