// Siêu Cú Sút – Đại Chiến Sân Cỏ Tri Thức: dữ liệu và mô phỏng dùng chung cho máy chủ và trình duyệt.
// Gồm thủ môn, các loại bóng, tình huống bất ngờ theo vòng, đội bóng, thời lượng,
// và bộ mô phỏng cú sút: từ vị trí ngắm, lực sút và thời điểm sút tính ra quỹ đạo bóng,
// pha phản ứng của thủ môn và kết quả (vào lưới, bị cản, chạm cột, chạm xà, ra ngoài).
// Máy chủ chạy mô phỏng để quyết định kết quả; trình duyệt chỉ diễn hoạt lại đúng kết quả đó.

export const DEFAULTS = { answerSec: 25, revealSec: 5, shootSec: 10, scoreSec: 5, introSec: 7, finalIntroSec: 5, finalShootSec: 10, finalShowSec: 13, joinSec: 45, resultsSec: 25, goalTarget: 60 };
export const MAX_ROUNDS = 10;

export const PHASES = {
  lobby: 'Phòng chờ', intro: 'Khai cuộc', question: 'Câu hỏi', reveal: 'Đáp án', shoot: 'Sút penalty', score: 'Tỉ số',
  finalIntro: 'Loạt sút quyết định', finalShoot: 'Cú sút cuối', finalShow: 'Cú sút toàn lớp', results: 'Vinh danh', ended: 'Kết thúc',
};

// ---------------- Sân và khung thành (đơn vị: mét) ----------------
export const GOAL_W = 7.32, GOAL_H = 2.44, SPOT = 11, BALL_R = 0.11, POST_R = 0.06;
// 9 ô ngắm: hàng 0 = trên, 1 = giữa, 2 = dưới; cột 0 = trái, 1 = giữa, 2 = phải
export const CELL_NAMES = ['Trên trái', 'Trên giữa', 'Trên phải', 'Giữa trái', 'Chính giữa', 'Giữa phải', 'Dưới trái', 'Dưới giữa', 'Dưới phải'];
const COL_X = [-2.55, 0, 2.55], ROW_Y = [1.95, 1.22, 0.42];
export const cellPoint = (cell) => ({ x: COL_X[cell % 3], y: ROW_Y[Math.floor(cell / 3)] });
export const OPT = [0.55, 0.8]; // vùng lực tối ưu
// thanh lực chạy qua lại theo thời gian của máy chủ: mọi máy thấy cùng một nhịp
export const METER_PERIOD = 1500;
export function meterPower(ms) { const k = ((ms % METER_PERIOD) + METER_PERIOD) % METER_PERIOD / METER_PERIOD; return k < 0.5 ? k * 2 : 2 - k * 2; }
export const powerZone = (p) => p < 0.35 ? 'Quá nhẹ' : p < OPT[0] ? 'Hơi nhẹ' : p <= OPT[1] ? 'Hoàn hảo' : p <= 0.9 ? 'Hơi mạnh' : 'Quá mạnh';

// ---------------- Thủ môn ----------------
// read: khả năng đoán đúng hướng; react: thời gian phản xạ (giây); speed: tốc độ bay người (m/s); reach: tầm với (m)
export const KEEPERS = {
  panda: { name: 'Gấu trúc ngủ gật', short: 'Gấu trúc', read: 0.34, react: 0.26, speed: 5.2, reach: 1.05, surprise: 'yawn', surpriseP: 0.3, desc: 'Thỉnh thoảng ngáp ngủ, phản ứng chậm', color: '#2b2b33', kit: '#7ee06a' },
  monkey: { name: 'Khỉ siêu tốc', short: 'Khỉ', read: 0.4, react: 0.15, speed: 5.6, reach: 0.95, surprise: 'feint', surpriseP: 0.3, desc: 'Di chuyển cực nhanh giữa các vị trí', color: '#9a5b33', kit: '#ffb02e' },
  octopus: { name: 'Bạch tuộc tám tay', short: 'Bạch tuộc', read: 0.36, react: 0.24, speed: 4.6, reach: 1.2, surprise: 'tentacle', surpriseP: 0.25, desc: 'Vươn xúc tu cản bóng khắp khung thành', color: '#e2507a', kit: '#5b5bf0' },
  dino: { name: 'Khủng long khổng lồ', short: 'Khủng long', read: 0.34, react: 0.24, speed: 4.4, reach: 1.3, surprise: 'sneeze', surpriseP: 0.3, desc: 'To lớn che gần nửa khung thành, hay hắt hơi', color: '#55c46a', kit: '#ff7a3d' },
  robot: { name: 'Robot phản xạ nhanh', short: 'Robot', read: 0.5, react: 0.2, speed: 5.6, reach: 1.0, surprise: 'dance', surpriseP: 0.28, desc: 'Quét hướng bóng, đôi khi mải nhảy múa', color: '#a9c1de', kit: '#22d3c5' },
  duck: { name: 'Vịt hậu đậu', short: 'Vịt', read: 0.38, react: 0.2, speed: 5.8, reach: 1.0, surprise: 'slip', surpriseP: 0.3, desc: 'Hay nhảy nhầm hướng hoặc trượt chân', color: '#ffd23f', kit: '#ff4b5c' },
};
export const KEEPER_ORDER = Object.keys(KEEPERS);
// thủ môn khổng lồ của loạt sút quyết định
export const GIANT = { name: 'Bạch tuộc khổng lồ', short: 'Bạch tuộc khổng lồ', base: 'octopus', read: 0.42, react: 0.2, speed: 5.4, reach: 1.9, surprise: 'tentacle', surpriseP: 0.4, scale: 1.55, desc: 'Tám xúc tu che kín khung thành' };
export const SURPRISE_NAMES = { yawn: 'ngáp ngủ', feint: 'đổi hướng', tentacle: 'vươn xúc tu', sneeze: 'hắt xì', dance: 'nhảy múa', slip: 'trượt chân' };

// ---------------- Bóng ----------------
// Các loại bóng chỉ ảnh hưởng phần thể thao, không bao giờ thay đổi điểm kiến thức.
export const BALLS = {
  normal: { name: 'Bóng thường', desc: 'Quả bóng da quen thuộc', special: false },
  rocket: { name: 'Bóng tên lửa', desc: 'Tăng tốc phụt lửa, thủ môn khó kịp phản xạ', special: true, w: 18 },
  rainbow: { name: 'Bóng cầu vồng', desc: 'Vệt sáng bảy màu, sút chính xác hơn', special: true, w: 18 },
  banana: { name: 'Bóng chuối', desc: 'Bay vòng cung, biến thành quả chuối giữa không trung', special: true, w: 16 },
  giant: { name: 'Bóng khổng lồ', desc: 'Phình to khi sút, có thể xuyên qua tay thủ môn', special: true, w: 14 },
  clone: { name: 'Bóng phân thân', desc: 'Tách thành nhiều bóng ảo đánh lừa thủ môn', special: true, w: 14 },
  invisible: { name: 'Bóng tàng hình', desc: 'Biến mất trong chốc lát', special: true, w: 12 },
  gold: { name: 'Bóng vàng', desc: 'Hiếm có! Ghi bàn là cả sân ăn mừng', special: true, w: 8 },
};
export const SPECIAL_BALLS = Object.keys(BALLS).filter(k => BALLS[k].special);
export function pickBall(seed, round, pid) {
  const r = rng(hashSeed(seed, 'ball', round, pid)); const tot = SPECIAL_BALLS.reduce((s, k) => s + BALLS[k].w, 0);
  let x = r() * tot; for (const k of SPECIAL_BALLS) { x -= BALLS[k].w; if (x <= 0) return k; } return 'rocket';
}
// điểm thể thao (tách riêng điểm kiến thức)
export const SPORT_POINTS = { goal: 10, specialGoal: 5, goldGoal: 10, finalGoal: 20 };

// ---------------- Tình huống bất ngờ theo vòng ----------------
// Cả vòng dùng chung một tình huống để công bằng giữa các bạn.
export const EVENTS = {
  none: { name: 'Thi đấu bình thường', desc: '' },
  wind: { name: 'Gió lốc', desc: 'Gió thổi làm bóng dạt sang một bên – hãy ngắm bù!' },
  movingGoal: { name: 'Khung thành di động', desc: 'Khung thành trượt qua lại – canh đúng lúc mà sút!' },
  duckCross: { name: 'Vịt chạy ngang', desc: 'Một chú vịt chạy ngang khung thành – bóng sệt có thể đập vào vịt!' },
  bouncy: { name: 'Bóng nảy tưng tưng', desc: 'Sân trơn, bóng nảy nhiều lần trước khi tới khung thành' },
};
export const EVENT_ORDER = ['wind', 'movingGoal', 'duckCross', 'bouncy'];

// ---------------- Đội bóng ----------------
export const TEAMS = [
  { name: 'Sư Tử Đỏ', color: '#ef3b3b', dark: '#9b1620' },
  { name: 'Cá Mập Xanh', color: '#2f7cf6', dark: '#173f8a' },
  { name: 'Báo Vàng', color: '#ffc21a', dark: '#a06c00' },
  { name: 'Ếch Lục', color: '#2fbf63', dark: '#16703a' },
];

// ---------------- Kế hoạch vòng chơi ----------------
export function roundPlan(n, seed = 1) {
  n = Math.max(0, Math.min(MAX_ROUNDS, n | 0));
  const r = rng(hashSeed(seed, 'plan'));
  const keepers = shuffle(KEEPER_ORDER.slice(), r);
  const events = shuffle(EVENT_ORDER.slice(), r);
  const plan = [];
  for (let i = 0; i < n; i++) {
    // vòng đầu thi đấu bình thường để làm quen; sau đó xen kẽ các tình huống bất ngờ
    let ev = 'none';
    if (i > 0 && (i % 2 === 1 || n <= 3 || i === n - 1)) ev = events[(Math.floor(i / 2) + (i % 2 ? 0 : 2)) % events.length];
    plan.push({ round: i + 1, keeper: keepers[i % keepers.length], event: ev, wind: ev === 'wind' ? (r() < 0.5 ? -1 : 1) * (0.6 + r() * 0.4) : 0 });
  }
  return plan;
}
function shuffle(a, r) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ---------------- Thời lượng ----------------
export function roundSec(answerSec = DEFAULTS.answerSec, shootSec = DEFAULTS.shootSec) { return answerSec + DEFAULTS.revealSec + shootSec + DEFAULTS.scoreSec; }
const FIXED = () => DEFAULTS.introSec + DEFAULTS.finalIntroSec + DEFAULTS.finalShootSec + DEFAULTS.finalShowSec;
export function suggestCount(minutes, answerSec = DEFAULTS.answerSec, shootSec = DEFAULTS.shootSec) {
  const play = minutes * 60 - DEFAULTS.joinSec - FIXED() - DEFAULTS.resultsSec + 25;
  return Math.max(1, Math.min(MAX_ROUNDS, Math.round(play / roundSec(answerSec, shootSec))));
}
export function estimateSec(n, answerSec = DEFAULTS.answerSec, shootSec = DEFAULTS.shootSec) {
  return DEFAULTS.joinSec + n * roundSec(answerSec, shootSec) + FIXED() + DEFAULTS.resultsSec;
}
export const SLOW_TYPES = { essay: 'Tự luận', order: 'Sắp xếp', match: 'Nối cặp', dragdrop: 'Kéo thả', tfgroup: 'Đúng/sai nhiều nhận định' };

// ---------------- Cầu thủ của học sinh & phần thưởng ----------------
export const AVATARS = {
  bunny: { name: 'Thỏ Bông', color: '#ffb3d1' }, bear: { name: 'Gấu Mật', color: '#c98a52' }, cat: { name: 'Mèo Mây', color: '#ffcf6b' },
  pup: { name: 'Cún Nhí', color: '#f4e1c1' }, frog: { name: 'Ếch Xanh', color: '#7ad96b' }, chick: { name: 'Gà Con', color: '#ffe14d' },
  panda: { name: 'Gấu Trúc', color: '#f5f5f5' }, fox: { name: 'Cáo Lửa', color: '#ff8a3d' },
};
export const AVATAR_KEYS = Object.keys(AVATARS);
// trả lời đúng → nhận một món trang bị cầu thủ (theo thứ tự)
export const ITEMS = {
  headband: { name: 'Băng đô thể thao' }, boots: { name: 'Giày vàng' }, captain: { name: 'Băng đội trưởng' },
  medal: { name: 'Huy chương' }, star: { name: 'Ngôi sao sân cỏ' }, crown: { name: 'Vương miện vua phá lưới' },
};
export const ITEM_ORDER = ['headband', 'boots', 'captain', 'medal', 'star', 'crown'];

// ---------------- Số ngẫu nhiên có hạt giống ----------------
export function hashSeed(...xs) { let h = 2166136261; for (const x of xs) { const s = String(x); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= 0x9e37; } return h >>> 0; }
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (r) => { let u = 0, v = 0; while (u === 0) u = r(); v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// khung thành di động: độ lệch theo thời gian (ms kể từ đầu lượt sút)
export const goalOffset = (ms) => Math.sin(ms / 1000 * 1.9) * 1.7;
// vịt chạy ngang: vị trí theo thời gian (m), chạy qua lại trên vạch vôi
export const duckX = (ms) => { const k = ((ms / 1000) % 4) / 4; return k < 0.5 ? -5 + k * 20 : 15 - k * 20; };

// ---------------- Mô phỏng cú sút ----------------
// aim: ô 0..8; power: 0..1; ball: loại bóng; keeper: khóa thủ môn hoặc 'giant'; atMs: thời điểm sút kể từ đầu lượt;
// ev: tình huống của vòng; wind: lực gió; key: chuỗi hạt giống riêng cho cú sút.
export function simulateShot({ aim = 4, power = 0.65, ball = 'normal', keeper = 'panda', atMs = 3000, ev = 'none', wind = 0, key = '1', auto = false } = {}) {
  aim = clamp(aim | 0, 0, 8); power = clamp(+power || 0, 0, 1);
  const K = keeper === 'giant' ? GIANT : KEEPERS[keeper] || KEEPERS.panda;
  const r = rng(hashSeed('shot', key));
  const tgt = cellPoint(aim);
  // độ lệch: sút hoàn hảo thì chính xác, lực lệch vùng tối ưu thì lệch nhiều hơn
  const off = power < OPT[0] ? OPT[0] - power : power > OPT[1] ? power - OPT[1] : 0;
  let sigma = 0.22 + off * 2.2; if (ball === 'rainbow' || ball === 'gold') sigma *= 0.55; if (auto) sigma = 0.3;
  let x = tgt.x + gauss(r) * sigma, y = tgt.y + gauss(r) * sigma * 0.7;
  if (power > 0.88) y += (power - 0.88) * 9; // quá mạnh: bóng bổng
  if (power < 0.3) y = Math.min(y, 0.25 + r() * 0.3); // quá nhẹ: bóng sệt
  // gió lốc
  let drift = 0; if (ev === 'wind') { drift = wind * (0.9 + r() * 0.3); x += drift; }
  // khung thành di động: ô ngắm tính theo khung thành lúc sút; bóng đến nơi thì khung thành đã trượt đi
  const speed = (power < 0.35 ? 10 + power * 22 : 17.5 + Math.min(power, OPT[1]) * 12) * (ball === 'rocket' ? 1.4 : 1) * (ball === 'giant' ? 0.9 : 1);
  const lift = power < 0.3 ? 0 : 0.15 + (1 - power) * 0.5;
  const T = clamp(SPOT / speed * (ball === 'banana' ? 1.12 : 1) * (ev === 'bouncy' ? 1.15 : 1), 0.3, 1.2);
  let gx0 = 0, gx1 = 0;
  if (ev === 'movingGoal') { gx0 = goalOffset(atMs); gx1 = goalOffset(atMs + T * 1000); x += gx0; }
  const curve = ball === 'banana' ? (x >= gx1 ? -1 : 1) * (1.6 + r() * 0.8) : 0;
  const rel = x - gx1; // vị trí so với khung thành lúc bóng tới
  const br = BALL_R * (ball === 'giant' ? 2.2 : 1);
  // ---- thủ môn
  let react = K.react + r() * 0.06, read = K.read; let surprise = null;
  if (r() < K.surpriseP) surprise = K.surprise;
  if (ball === 'banana') read *= 0.5; if (ball === 'clone') read *= 0.35; if (ball === 'invisible') { react += 0.3; read *= 0.8; } if (ball === 'gold') read *= 0.6; if (ball === 'rocket') read *= 0.7; if (ball === 'rainbow') read *= 0.7;
  if (!off) read *= 0.8; // lực hoàn hảo: cú sút dứt khoát, thủ môn khó đọc
  if (surprise === 'yawn') react += 0.45; if (surprise === 'dance') react += 0.3; if (surprise === 'sneeze') react += 0.25;
  // keeper đoán hướng (cột) – đọc đúng hoặc đoán ngẫu nhiên
  const realCol = rel < -1.3 ? 0 : rel > 1.3 ? 2 : 1;
  let col = r() < read ? realCol : Math.floor(r() * 3);
  if (surprise === 'slip') col = realCol === 1 ? (r() < 0.5 ? 0 : 2) : 2 - realCol; // nhảy nhầm hướng
  // bóng chậm: thủ môn kịp nhìn rõ và đổi hướng
  if (T - react > 0.5) col = realCol;
  const feint = surprise === 'feint' && col !== realCol;
  if (feint) col = realCol; // khỉ đổi hướng giữa chừng
  const row = r() < read ? (y > 1.5 ? 0 : y > 0.8 ? 1 : 2) : Math.floor(r() * 3);
  let toX = COL_X[col] * 0.85, toY = ROW_Y[row];
  if (col === realCol) { toX = clamp(rel + gauss(r) * 0.35, -3.3, 3.3); toY = clamp(y + gauss(r) * 0.3, 0.3, 2.3); }
  // vị trí thủ môn khi bóng tới
  const moveT = Math.max(0, T - react * 0.45 - (feint ? 0.1 : 0)); // thủ môn đoán trước nên bay người sớm
  const dist = Math.hypot(toX, toY - 1.0); const travel = Math.min(dist, K.speed * moveT);
  const kx = dist ? toX * travel / dist : 0, ky = 1.0 + (dist ? (toY - 1.0) * travel / dist : 0);
  let reach = K.reach + (surprise === 'tentacle' ? 0.45 : 0) + (keeper === 'dino' ? 0.1 : 0);
  if (ball === 'clone' && col !== realCol) reach *= 0.9;
  const dK = Math.hypot(rel - kx, y - ky) - br;
  // ---- kết quả
  let outcome, through = false, duckHit = false;
  const inX = Math.abs(rel) < GOAL_W / 2 - POST_R - br, inY = y < GOAL_H - POST_R - br && y > -0.05;
  const postX = Math.abs(Math.abs(rel) - GOAL_W / 2) < POST_R + br && y < GOAL_H + br;
  const barY = Math.abs(y - GOAL_H) < POST_R + br && Math.abs(rel) < GOAL_W / 2 + br;
  if (ev === 'duckCross' && y < 0.5) { const dx = duckX(atMs + T * 900); if (Math.abs(dx - rel) < 0.75) duckHit = true; }
  if (duckHit) outcome = 'duck';
  else if (postX) outcome = 'post';
  else if (barY) outcome = 'bar';
  else if (!inX || !inY) outcome = 'miss';
  else if (dK < reach * (y < 0.5 ? 0.9 : 1)) {
    if (ball === 'giant' && r() < 0.4) { outcome = 'goal'; through = true; }
    else outcome = 'save';
  } else outcome = 'goal';
  const catchIt = outcome === 'save' && power < 0.55 && Math.abs(kx - rel) < 0.7;
  // hướng bóng bật ra sau khi bị cản / chạm cột / chạm vịt
  const dside = rel >= kx ? 1 : -1;
  const deflect = outcome === 'save' ? (catchIt ? { x: 0, y: 0, z: 0 } : { x: dside * (2 + r() * 3), y: 1.5 + r() * 3, z: 4 + r() * 4 })
    : outcome === 'post' ? { x: -Math.sign(rel) * (1 + r() * 2), y: 0.5 + r(), z: r() < 0.5 ? 5 : -2 }
    : outcome === 'bar' ? { x: gauss(r) * 1.5, y: 4 + r() * 2, z: 4 + r() * 3 }
    : outcome === 'duck' ? { x: gauss(r) * 2, y: 4, z: 5 } : null;
  return {
    aim, power: Math.round(power * 1000) / 1000, ball, keeper, ev, auto: !!auto,
    target: { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 }, rel: Math.round(rel * 1000) / 1000,
    T: Math.round(T * 1000) / 1000, curve, lift, drift, gx0, gx1, atMs,
    keeperPlan: { react: Math.round(react * 1000) / 1000, toX: Math.round(toX * 1000) / 1000, toY: Math.round(toY * 1000) / 1000, kx, ky, speed: K.speed, reach, surprise, feint, col, catch: catchIt },
    outcome, through, deflect, zone: powerZone(power),
  };
}
export const OUTCOME_TEXT = { goal: 'VÀO!', save: 'Thủ môn cản phá!', post: 'Trúng cột dọc!', bar: 'Trúng xà ngang!', miss: 'Ra ngoài!', duck: 'Đập trúng chú vịt!' };
export const isGoal = (s) => s?.outcome === 'goal';
export function sportPoints(s, final = false) {
  if (!isGoal(s)) return 0;
  return (final ? SPORT_POINTS.finalGoal : SPORT_POINTS.goal) + (BALLS[s.ball]?.special ? SPORT_POINTS.specialGoal : 0) + (s.ball === 'gold' ? SPORT_POINTS.goldGoal : 0);
}
// sút tự động: chọn ô và lực hợp lý giúp bạn không thuận tiện thao tác
export function autoShot(key) { const r = rng(hashSeed('auto', key)); return { aim: [0, 2, 3, 5, 6, 8, 1, 7][Math.floor(r() * 8)], power: 0.58 + r() * 0.18 }; }
