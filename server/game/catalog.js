// Danh mục trò chơi: cầu thủ đại diện và thiết lập mặc định của phòng
'use strict';
const F = require('../../public/js/shared/football.mjs');

const LOOKS = {
  avatars: Object.fromEntries(Object.entries(F.AVATARS).map(([k, v]) => [k, v.name])),
  colors: ['#ff5fa2', '#3fa9f5', '#ffc83d', '#7ee06a', '#a855f7', '#ff7a3d', '#22d3c5', '#ff4b5c'],
};
function sanitizeLook(l) {
  l = l && typeof l === 'object' ? l : {};
  const idx = (v, n, d) => { v = Math.floor(+v); return Number.isFinite(v) ? Math.max(0, Math.min(n - 1, v)) : d; };
  return { avatar: Object.prototype.hasOwnProperty.call(F.AVATARS, l.avatar) ? l.avatar : 'bunny', color: idx(l.color, LOOKS.colors.length, 0) };
}

const DEFAULT_SETTINGS = {
  minutes: 6,                // thời lượng dự kiến: 5, 6 hoặc 7 phút
  questionCount: 6,          // mặc định 6 câu hỏi cho 6 phút
  answerSec: 25,             // thời gian trả lời mỗi câu (0 = dùng thời gian riêng của từng câu)
  shootSec: 10,              // thời gian sút penalty mỗi vòng
  teams: 0,                  // 0 = chơi cá nhân; 2–4 = chia đội bóng
  teamMode: 'auto',          // auto = máy chia đều; manual = giáo viên tự xếp đội
  goalTarget: 60,            // mục tiêu kiến thức (% đúng cả lớp) để kích hoạt CÚ SÚT TRI THỨC
  className: '',             // tên lớp hiện trên màn ăn mừng
  speedBonus: false,
  showLeaderboard: true,
  shuffleQuestions: false,
  shuffleOptions: true,
  showExplanation: true,
  requireStudentCode: false,
};

module.exports = { LOOKS, sanitizeLook, DEFAULT_SETTINGS };
