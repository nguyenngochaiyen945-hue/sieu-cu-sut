// Máy chủ chính: REST API + Socket.IO + phục vụ giao diện
'use strict';
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const express = require('express');
const cookieParser = require('cookie-parser');
const multer = require('multer');
const QRCode = require('qrcode');
const bcrypt = require('bcryptjs');
const { Server } = require('socket.io');
const { db, tx, DATA_DIR } = require('./db');
const Q = require('./questions');
const { parseWorkbook, parseWordText, templateWorkbook, docxToText } = require('./importer');
const { StadiumRoom } = require('./game/stadium');
const { LOOKS, DEFAULT_SETTINGS } = require('./game/catalog');
const M = require('../public/js/shared/football.mjs');
const reports = require('./reports');

const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, '..');
const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10000, pingTimeout: 20000, maxHttpBufferSize: 1e6, cors: { origin: false } });

const rooms = new Map(); // code -> Room
const now = () => Date.now();

app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

// ---------------- Xác thực giáo viên ----------------
const COOKIE = 'dt_token';
function teacherFromToken(token) {
  if (!token) return null;
  const row = db.prepare('SELECT t.id, t.email, t.name, t.school, a.expires_at FROM auth_tokens a JOIN teachers t ON t.id=a.teacher_id WHERE a.token=?').get(token);
  if (!row || row.expires_at < now()) return null;
  return { id: row.id, email: row.email, name: row.name, school: row.school };
}
function auth(req, res, next) {
  const t = teacherFromToken(req.cookies[COOKIE]);
  if (!t) return res.status(401).json({ error: 'Vui lòng đăng nhập.' });
  req.teacher = t; next();
}
function issueToken(res, teacherId, req) {
  const token = crypto.randomBytes(32).toString('base64url');
  const ttl = 30 * 24 * 3600 * 1000;
  db.prepare('INSERT INTO auth_tokens (token, teacher_id, expires_at) VALUES (?,?,?)').run(token, teacherId, now() + ttl);
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: ttl });
}
const loginAttempts = new Map();
function limited(key) {
  const e = loginAttempts.get(key) || { n: 0, t: now() };
  if (now() - e.t > 15 * 60000) { e.n = 0; e.t = now(); }
  e.n++; loginAttempts.set(key, e);
  return e.n > 20;
}
const wrap = (fn) => (req, res) => { try { const r = fn(req, res); if (r && r.catch) r.catch(e => fail(res, e)); } catch (e) { fail(res, e); } };
function fail(res, e) { console.error(e); if (!res.headersSent) res.status(400).json({ error: e.message || 'Có lỗi xảy ra.' }); }

app.post('/api/auth/register', wrap((req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const name = String(req.body.name || '').trim().slice(0, 80);
  const pw = String(req.body.password || '').normalize('NFC');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Email không hợp lệ.');
  if (!name) throw new Error('Vui lòng nhập họ tên.');
  if (pw.length < 6) throw new Error('Mật khẩu cần ít nhất 6 ký tự.');
  if (db.prepare('SELECT 1 FROM teachers WHERE email=?').get(email)) throw new Error('Email này đã được đăng ký.');
  const info = db.prepare('INSERT INTO teachers (email, name, school, pass_hash, created_at) VALUES (?,?,?,?,?)').run(email, name, String(req.body.school || '').slice(0, 120), bcrypt.hashSync(pw, 10), now());
  const id = Number(info.lastInsertRowid);
  createSampleSet(id);
  issueToken(res, id, req);
  res.json({ ok: true });
}));
// so mật khẩu: chấp nhận cả các cách mã hóa chữ có dấu khác nhau (bàn phím tiếng Việt) và khoảng trắng thừa ở hai đầu
const pwVariants = (p) => [...new Set([p, p.normalize('NFC'), p.normalize('NFD'), p.trim(), p.trim().normalize('NFC'), p.trim().normalize('NFD')])];
const pwOk = (p, hash) => pwVariants(String(p || '')).some(v => bcrypt.compareSync(v, hash));
app.post('/api/auth/login', wrap((req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (limited(req.ip + email)) throw new Error('Bạn đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.');
  const t = db.prepare('SELECT * FROM teachers WHERE email=?').get(email);
  if (!t || !pwOk(req.body.password, t.pass_hash)) throw new Error('Email hoặc mật khẩu không đúng.');
  issueToken(res, t.id, req);
  res.json({ ok: true });
}));
app.post('/api/auth/logout', (req, res) => {
  if (req.cookies[COOKIE]) db.prepare('DELETE FROM auth_tokens WHERE token=?').run(req.cookies[COOKIE]);
  res.clearCookie(COOKIE); res.json({ ok: true });
});
app.get('/api/auth/me', auth, (req, res) => res.json(req.teacher));
app.put('/api/auth/me', auth, wrap((req, res) => {
  const { name, school, password, newPassword } = req.body;
  if (name) db.prepare('UPDATE teachers SET name=?, school=? WHERE id=?').run(String(name).slice(0, 80), String(school || '').slice(0, 120), req.teacher.id);
  if (newPassword) {
    const t = db.prepare('SELECT pass_hash FROM teachers WHERE id=?').get(req.teacher.id);
    if (!pwOk(password, t.pass_hash)) throw new Error('Mật khẩu hiện tại không đúng.');
    if (String(newPassword).length < 6) throw new Error('Mật khẩu mới cần ít nhất 6 ký tự.');
    db.prepare('UPDATE teachers SET pass_hash=? WHERE id=?').run(bcrypt.hashSync(String(newPassword).normalize('NFC'), 10), req.teacher.id);
  }
  res.json({ ok: true });
}));

// ---------------- Bộ câu hỏi ----------------
const qRow = (r) => ({ id: r.id, set_id: r.set_id, position: r.position, type: r.type, level: r.level, points: r.points, time_limit: r.time_limit, data: JSON.parse(r.data) });
function ownSet(req, id) {
  const s = db.prepare('SELECT * FROM question_sets WHERE id=? AND teacher_id=?').get(id, req.teacher.id);
  if (!s) throw new Error('Không tìm thấy bộ câu hỏi.');
  return s;
}
function ownQuestion(req, qid) {
  const q = db.prepare('SELECT q.* FROM questions q JOIN question_sets s ON s.id=q.set_id WHERE q.id=? AND s.teacher_id=?').get(qid, req.teacher.id);
  if (!q) throw new Error('Không tìm thấy câu hỏi.');
  return q;
}
const touch = (setId) => db.prepare('UPDATE question_sets SET updated_at=? WHERE id=?').run(now(), setId);
const meta = (b) => ({ title: String(b.title || '').trim().slice(0, 200), subject: String(b.subject || '').slice(0, 80), grade: String(b.grade || '').slice(0, 40), topic: String(b.topic || '').slice(0, 200), lesson: String(b.lesson || '').slice(0, 200), description: String(b.description || '').slice(0, 2000) });

app.get('/api/sets', auth, (req, res) => {
  const rows = db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM questions q WHERE q.set_id=s.id) AS count FROM question_sets s WHERE teacher_id=? ORDER BY updated_at DESC`).all(req.teacher.id);
  res.json(rows);
});
app.post('/api/sets', auth, wrap((req, res) => {
  const m = meta(req.body); if (!m.title) throw new Error('Vui lòng nhập tên bộ câu hỏi.');
  const info = db.prepare('INSERT INTO question_sets (teacher_id,title,subject,grade,topic,lesson,description,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(req.teacher.id, m.title, m.subject, m.grade, m.topic, m.lesson, m.description, now(), now());
  res.json({ id: Number(info.lastInsertRowid) });
}));
app.get('/api/sets/:id', auth, wrap((req, res) => {
  const s = ownSet(req, req.params.id);
  s.questions = db.prepare('SELECT * FROM questions WHERE set_id=? ORDER BY position, id').all(s.id).map(qRow);
  res.json(s);
}));
app.put('/api/sets/:id', auth, wrap((req, res) => {
  ownSet(req, req.params.id); const m = meta(req.body); if (!m.title) throw new Error('Vui lòng nhập tên bộ câu hỏi.');
  db.prepare('UPDATE question_sets SET title=?, subject=?, grade=?, topic=?, lesson=?, description=?, updated_at=? WHERE id=?').run(m.title, m.subject, m.grade, m.topic, m.lesson, m.description, now(), req.params.id);
  res.json({ ok: true });
}));
app.delete('/api/sets/:id', auth, wrap((req, res) => { ownSet(req, req.params.id); db.prepare('DELETE FROM question_sets WHERE id=?').run(req.params.id); res.json({ ok: true }); }));
app.post('/api/sets/:id/duplicate', auth, wrap((req, res) => {
  const s = ownSet(req, req.params.id);
  const id = tx(() => {
    const info = db.prepare('INSERT INTO question_sets (teacher_id,title,subject,grade,topic,lesson,description,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(req.teacher.id, s.title + ' (bản sao)', s.subject, s.grade, s.topic, s.lesson, s.description, now(), now());
    const nid = Number(info.lastInsertRowid);
    db.prepare('INSERT INTO questions (set_id,position,type,level,points,time_limit,data,created_at,updated_at) SELECT ?,position,type,level,points,time_limit,data,?,? FROM questions WHERE set_id=?').run(nid, now(), now(), s.id);
    return nid;
  });
  res.json({ id });
}));
app.post('/api/sets/:id/practice', auth, wrap((req, res) => {
  const s = ownSet(req, req.params.id);
  let code = s.practice_code;
  if (!code) code = crypto.randomBytes(5).toString('base64url');
  db.prepare('UPDATE question_sets SET practice_code=?, practice_enabled=? WHERE id=?').run(code, req.body.enabled ? 1 : 0, s.id);
  res.json({ code, enabled: !!req.body.enabled, url: `${baseUrl(req)}/tu-hoc?ma=${code}` });
}));

function insertQuestion(setId, nq, position) {
  const pos = position ?? ((db.prepare('SELECT MAX(position) m FROM questions WHERE set_id=?').get(setId).m ?? -1) + 1);
  const info = db.prepare('INSERT INTO questions (set_id,position,type,level,points,time_limit,data,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(setId, pos, nq.type, nq.level, nq.points, nq.time_limit, JSON.stringify(nq.data), now(), now());
  return Number(info.lastInsertRowid);
}
app.post('/api/sets/:id/questions', auth, wrap((req, res) => {
  ownSet(req, req.params.id); const nq = Q.normalizeQuestion(req.body);
  const id = insertQuestion(+req.params.id, nq); touch(req.params.id);
  res.json(qRow(db.prepare('SELECT * FROM questions WHERE id=?').get(id)));
}));
app.post('/api/sets/:id/questions/bulk', auth, wrap((req, res) => {
  ownSet(req, req.params.id);
  const list = (req.body.questions || []).map(q => Q.normalizeQuestion(q));
  tx(() => list.forEach(nq => insertQuestion(+req.params.id, nq)));
  touch(req.params.id); res.json({ added: list.length });
}));
app.put('/api/questions/:qid', auth, wrap((req, res) => {
  const q = ownQuestion(req, req.params.qid); const nq = Q.normalizeQuestion(req.body);
  db.prepare('UPDATE questions SET type=?, level=?, points=?, time_limit=?, data=?, updated_at=? WHERE id=?').run(nq.type, nq.level, nq.points, nq.time_limit, JSON.stringify(nq.data), now(), q.id);
  touch(q.set_id); res.json(qRow(db.prepare('SELECT * FROM questions WHERE id=?').get(q.id)));
}));
app.delete('/api/questions/:qid', auth, wrap((req, res) => { const q = ownQuestion(req, req.params.qid); db.prepare('DELETE FROM questions WHERE id=?').run(q.id); touch(q.set_id); res.json({ ok: true }); }));
app.post('/api/questions/:qid/duplicate', auth, wrap((req, res) => {
  const q = ownQuestion(req, req.params.qid);
  const id = tx(() => {
    db.prepare('UPDATE questions SET position=position+1 WHERE set_id=? AND position>?').run(q.set_id, q.position);
    return insertQuestion(q.set_id, { type: q.type, level: q.level, points: q.points, time_limit: q.time_limit, data: JSON.parse(q.data) }, q.position + 1);
  });
  touch(q.set_id); res.json({ id });
}));
app.put('/api/sets/:id/order', auth, wrap((req, res) => {
  ownSet(req, req.params.id);
  const up = db.prepare('UPDATE questions SET position=? WHERE id=? AND set_id=?');
  tx(() => (req.body.ids || []).forEach((qid, i) => up.run(i, qid, req.params.id)));
  touch(req.params.id); res.json({ ok: true });
}));
app.post('/api/sets/:id/bulk-update', auth, wrap((req, res) => {
  // áp dụng thời gian/điểm cho nhiều câu
  ownSet(req, req.params.id);
  const { time_limit, points } = req.body;
  if (time_limit) db.prepare('UPDATE questions SET time_limit=? WHERE set_id=?').run(Math.max(5, Math.min(3600, +time_limit)), req.params.id);
  if (points != null && points !== '') db.prepare('UPDATE questions SET points=? WHERE set_id=?').run(Math.max(0, Math.min(10000, +points)), req.params.id);
  touch(req.params.id); res.json({ ok: true });
}));

// ---------------- Nhập hàng loạt & tệp đa phương tiện ----------------
const memUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
app.post('/api/import/parse', auth, memUpload.single('file'), wrap((req, res) => {
  let r;
  if (req.file) {
    const name = req.file.originalname.toLowerCase();
    if (/\.(xlsx|xls|csv|ods)$/.test(name)) r = parseWorkbook(req.file.buffer, name);
    else if (/\.txt$/.test(name)) r = parseWordText(req.file.buffer.toString('utf8'));
    else if (/\.docx$/.test(name)) r = parseWordText(docxToText(req.file.buffer));
    else throw new Error('Chỉ hỗ trợ tệp .xlsx, .xls, .csv, .ods, .docx hoặc .txt');
  } else r = parseWordText(req.body.text || '');
  res.json(r);
}));
app.get('/api/import/template', (req, res) => {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="mau-nhap-cau-hoi.xlsx"; filename*=UTF-8''${encodeURIComponent('Mẫu nhập câu hỏi - Học Viện Thám Tử.xlsx')}`);
  res.send(templateWorkbook());
});
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const diskUpload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, f, cb) => cb(null, crypto.randomBytes(12).toString('hex') + (path.extname(f.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '') || '')),
  }),
  limits: { fileSize: 40 * 1024 * 1024 },
  fileFilter: (req, f, cb) => cb(null, /^(image|audio|video)\//.test(f.mimetype) && !/svg/.test(f.mimetype)),
});
app.post('/api/upload', auth, diskUpload.single('file'), wrap((req, res) => {
  if (!req.file) throw new Error('Tệp không hợp lệ (chỉ nhận ảnh, âm thanh, video; tối đa 40MB).');
  db.prepare('INSERT INTO media (teacher_id, filename, original_name, mime, size, created_at) VALUES (?,?,?,?,?,?)').run(req.teacher.id, req.file.filename, req.file.originalname, req.file.mimetype, req.file.size, now());
  const type = req.file.mimetype.split('/')[0];
  res.json({ url: '/uploads/' + req.file.filename, type });
}));
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d', setHeaders: (res) => res.setHeader('Content-Security-Policy', "default-src 'none'") }));

app.get('/api/meta', (req, res) => res.json({ types: Q.TYPES, levels: Q.LEVELS, looks: LOOKS, defaults: DEFAULT_SETTINGS, avatars: M.AVATARS, items: M.ITEMS, slowTypes: M.SLOW_TYPES, timing: M.DEFAULTS, keepers: Object.fromEntries(Object.entries(M.KEEPERS).map(([k, v]) => [k, v.name])), balls: Object.fromEntries(Object.entries(M.BALLS).map(([k, v]) => [k, v.name])), events: Object.fromEntries(Object.entries(M.EVENTS).map(([k, v]) => [k, v.name])), teams: M.TEAMS }));

// ---------------- Phòng chơi ----------------
function baseUrl(req) { return process.env.PUBLIC_URL ? process.env.PUBLIC_URL.replace(/\/$/, '') : `${req.protocol}://${req.get('host')}`; }
function newCode() {
  for (let i = 0; i < 1000; i++) {
    const c = String(crypto.randomInt(100000, 1000000));
    if (!rooms.has(c)) return c;
  }
  throw new Error('Không tạo được mã phòng, thử lại.');
}
function sanitizeSettings(st) {
  const num = (v, a, b, d) => { v = +v; return Number.isFinite(v) ? Math.max(a, Math.min(b, Math.round(v))) : d; };
  st.minutes = num(st.minutes, 2, 30, 6);
  st.answerSec = st.answerSec === 0 || st.answerSec === '0' ? 0 : num(st.answerSec, 5, 120, 25);
  st.shootSec = num(st.shootSec, 6, 30, 10);
  st.questionCount = num(st.questionCount, 1, M.MAX_ROUNDS, 6);
  st.teams = [0, 2, 3, 4].includes(+st.teams) ? +st.teams : 0;
  st.teamMode = st.teamMode === 'manual' ? 'manual' : 'auto';
  st.goalTarget = num(st.goalTarget, 0, 100, 60);
  st.className = String(st.className || '').replace(/[<>]/g, '').trim().slice(0, 20);
  for (const k of ['speedBonus', 'showLeaderboard', 'shuffleQuestions', 'shuffleOptions', 'showExplanation', 'requireStudentCode']) st[k] = !!st[k];
  return st;
}
app.post('/api/rooms', auth, wrap(async (req, res) => {
  const s = ownSet(req, req.body.setId);
  let questions = db.prepare('SELECT * FROM questions WHERE set_id=? ORDER BY position, id').all(s.id).map(qRow);
  if (!questions.length) throw new Error('Bộ câu hỏi chưa có câu hỏi nào.');
  const settings = { ...DEFAULT_SETTINGS };
  for (const k of Object.keys(DEFAULT_SETTINGS)) if (req.body.settings && req.body.settings[k] !== undefined) settings[k] = req.body.settings[k];
  sanitizeSettings(settings);
  if (settings.shuffleOptions === false) questions.forEach(q => { q.data.shuffle = false; });
  const code = newCode();
  const info = db.prepare('INSERT INTO game_sessions (teacher_id,set_id,set_title,code,mode,settings,questions_snapshot,status,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(req.teacher.id, s.id, s.title, code, 'class', JSON.stringify(settings), JSON.stringify(questions), 'lobby', now());
  const room = new StadiumRoom({ io, code, sessionId: Number(info.lastInsertRowid), teacherId: req.teacher.id, setTitle: s.title, questions, settings });
  rooms.set(code, room);
  res.json({ code, sessionId: room.sessionId });
}));
app.get('/api/rooms/active', auth, (req, res) => {
  res.json([...rooms.values()].filter(r => r.teacherId === req.teacher.id && r.phase !== 'ended').map(r => ({ code: r.code, title: r.setTitle, phase: r.phase, players: r.players.size, createdAt: r.createdAt })));
});
app.get('/api/rooms/:code/info', auth, wrap(async (req, res) => {
  const r = rooms.get(req.params.code);
  if (!r || r.teacherId !== req.teacher.id) throw new Error('Không tìm thấy phòng.');
  const url = `${baseUrl(req)}/play?code=${r.code}`;
  const qr = await QRCode.toDataURL(url, { width: 640, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#2a1146', light: '#ffffff' } });
  res.json({ code: r.code, url, qr, base: baseUrl(req) });
}));
app.get('/api/public/room/:code', (req, res) => {
  const r = rooms.get(String(req.params.code));
  if (!r) return res.json({ exists: false });
  res.json({ exists: true, locked: r.locked, phase: r.phase, title: r.setTitle, requireStudentCode: r.settings.requireStudentCode });
});

// ---------------- Lịch sử & báo cáo ----------------
app.get('/api/sessions', auth, (req, res) => {
  res.json(db.prepare(`SELECT g.id, g.code, g.set_title, g.mode, g.status, g.boss_defeated, g.created_at, g.started_at, g.ended_at,
    (SELECT COUNT(*) FROM session_players p WHERE p.session_id=g.id) AS players FROM game_sessions g WHERE teacher_id=? ORDER BY created_at DESC LIMIT 300`).all(req.teacher.id)
    .map(s => ({ ...s, live: rooms.has(s.code) && rooms.get(s.code).sessionId === s.id && rooms.get(s.code).phase !== 'ended' })));
});
app.get('/api/sessions/:id/report', auth, wrap((req, res) => {
  const r = reports.buildReport(+req.params.id, req.teacher.id); if (!r) throw new Error('Không tìm thấy buổi chơi.');
  res.json(r);
}));
app.get('/api/sessions/:id/export.:fmt', auth, wrap((req, res) => {
  const r = reports.buildReport(+req.params.id, req.teacher.id); if (!r) throw new Error('Không tìm thấy buổi chơi.');
  const base = `bao-cao-${r.session.code}-${new Date(r.session.created_at).toISOString().slice(0, 10)}`;
  if (req.params.fmt === 'xlsx') { res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('Content-Disposition', `attachment; filename="${base}.xlsx"`); return res.send(reports.toXlsx(r)); }
  if (req.params.fmt === 'csv') { res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${base}.csv"`); return res.send(reports.toCsv(r)); }
  if (req.params.fmt === 'pdf') { res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `attachment; filename="${base}.pdf"`); return reports.toPdf(r, res); }
  throw new Error('Định dạng không hỗ trợ.');
}));
app.get('/api/sessions/:id/match', auth, wrap((req, res) => {
  const s = db.prepare('SELECT id, code, set_title, created_at, case_info, settings FROM game_sessions WHERE id=? AND teacher_id=?').get(req.params.id, req.teacher.id);
  if (!s) throw new Error('Không tìm thấy buổi chơi.');
  let info = {}; try { info = JSON.parse(s.case_info || '{}'); } catch { /* bỏ qua */ }
  if (!info.rounds) throw new Error('Buổi chơi này chưa có lượt sút nào.');
  res.json({ session: { id: s.id, code: s.code, title: s.set_title, created_at: s.created_at }, rounds: info.rounds, final: info.final || null, teams: info.teams || [], classGoals: info.classGoals || null, className: (() => { try { return JSON.parse(s.settings || '{}').className || ''; } catch { return ''; } })() });
}));
app.delete('/api/sessions/:id', auth, wrap((req, res) => { db.prepare('DELETE FROM game_sessions WHERE id=? AND teacher_id=?').run(req.params.id, req.teacher.id); res.json({ ok: true }); }));
app.post('/api/answers/:id/grade', auth, wrap((req, res) => {
  const a = db.prepare('SELECT a.*, g.questions_snapshot, g.teacher_id FROM answers a JOIN game_sessions g ON g.id=a.session_id WHERE a.id=?').get(req.params.id);
  if (!a || a.teacher_id !== req.teacher.id) throw new Error('Không tìm thấy bài làm.');
  const q = JSON.parse(a.questions_snapshot)[a.q_index];
  const pts = Math.max(0, Math.min(q.points, +req.body.points || 0));
  const ratio = q.points ? pts / q.points : 0;
  tx(() => {
    db.prepare('UPDATE answers SET points=?, ratio=?, is_correct=?, graded=1, teacher_comment=? WHERE id=?').run(pts, ratio, ratio >= 0.5 ? 1 : 0, String(req.body.comment || '').slice(0, 2000), a.id);
    const sum = db.prepare('SELECT SUM(points+speed_bonus) s FROM answers WHERE player_id=?').get(a.player_id).s || 0;
    db.prepare('UPDATE session_players SET knowledge=? WHERE id=?').run(sum, a.player_id);
  });
  res.json({ ok: true });
}));

// ---------------- Chế độ tự học (công khai, không cần tài khoản) ----------------
function practiceSet(code) {
  const s = db.prepare('SELECT * FROM question_sets WHERE practice_code=? AND practice_enabled=1').get(String(code));
  if (!s) throw new Error('Mã tự học không tồn tại hoặc đã bị tắt.');
  return s;
}
app.get('/api/practice/:code', wrap((req, res) => {
  const s = practiceSet(req.params.code);
  const qs = db.prepare('SELECT * FROM questions WHERE set_id=? ORDER BY position, id').all(s.id).map(qRow);
  res.json({ title: s.title, subject: s.subject, grade: s.grade, questions: qs.map(q => ({ id: q.id, ...Q.sanitize(q, `P:${s.id}:${q.id}`) })) });
}));
app.post('/api/practice/:code/check', wrap((req, res) => {
  const s = practiceSet(req.params.code);
  const row = db.prepare('SELECT * FROM questions WHERE id=? AND set_id=?').get(req.body.qid, s.id);
  if (!row) throw new Error('Không tìm thấy câu hỏi.');
  const q = qRow(row); const key = `P:${s.id}:${q.id}`;
  const g = Q.grade(q, key, req.body.answer);
  res.json({ ...g, points: Math.round(q.points * g.ratio), reveal: Q.reveal(q, key), explanation: q.data.explanation, answerText: Q.answerText(q, true) });
}));
app.post('/api/practice/:code/finish', wrap((req, res) => {
  const s = practiceSet(req.params.code);
  db.prepare('INSERT INTO practice_attempts (set_id,name,student_code,correct,total,knowledge,created_at) VALUES (?,?,?,?,?,?,?)').run(s.id, String(req.body.name || '').slice(0, 60), String(req.body.studentCode || '').slice(0, 30), +req.body.correct || 0, +req.body.total || 0, +req.body.knowledge || 0, now());
  res.json({ ok: true });
}));
app.get('/api/sets/:id/practice-attempts', auth, wrap((req, res) => { ownSet(req, req.params.id); res.json(db.prepare('SELECT * FROM practice_attempts WHERE set_id=? ORDER BY created_at DESC LIMIT 500').all(req.params.id)); }));

// ---------------- Giao diện ----------------
app.use('/vendor/katex', express.static(path.join(ROOT, 'node_modules/katex/dist'), { maxAge: '30d' }));
app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'], maxAge: 0, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
const page = (f) => (req, res) => res.sendFile(path.join(ROOT, 'public', f));
app.get('/giao-vien', page('teacher.html'));
app.get('/trinh-chieu', page('host.html'));
app.get('/tu-hoc', page('solo.html'));
app.get('/tran-dau', page('match.html'));
app.get('/play', page('play.html'));
app.get('/health', (req, res) => res.json({ ok: true, rooms: rooms.size, sockets: io.engine.clientsCount, uptime: process.uptime(), backup: require('./persist').status() }));

// ---------------- Socket.IO ----------------
function parseCookie(str) { const o = {}; String(str || '').split(';').forEach(kv => { const i = kv.indexOf('='); if (i > 0) o[kv.slice(0, i).trim()] = decodeURIComponent(kv.slice(i + 1).trim()); }); return o; }
const safe = (fn) => (...args) => { const cb = typeof args[args.length - 1] === 'function' ? args.pop() : () => {}; try { const r = fn(...args); cb(r || { ok: true }); } catch (e) { console.error(e); cb({ error: 'Có lỗi xảy ra, vui lòng thử lại.' }); } };

io.on('connection', (socket) => {
  const teacher = teacherFromToken(parseCookie(socket.handshake.headers.cookie)[COOKIE]);
  // ---- học sinh
  let last = 0;
  const throttle = () => { const t = now(); if (t - last < 120) return true; last = t; return false; };
  const me = () => { const r = rooms.get(socket.data.room); const p = r && r.players.get(socket.data.playerId); return p ? [r, p] : [null, null]; };

  socket.on('player:join', safe((data) => {
    const r = rooms.get(String(data?.code || ''));
    if (!r) return { error: 'Mã phòng không tồn tại hoặc trò chơi đã kết thúc.' };
    const res = r.join(socket, data || {});
    if (res.ok) {
      const p = r.players.get(res.playerId);
      setTimeout(() => { socket.emit('phase', r.phasePayload()); r.sendSelf(p); if (p.lastResult && r.phase === 'reveal') socket.emit('cresult', { ...p.lastResult, restored: true }); if (r.results) socket.emit('final', r.personalFinal(p)); if (['score', 'finalShow'].includes(r.phase)) { const sh = r.phase === 'score' ? p.shots.at(-1) : p.finalShot; socket.emit('roundResult', { round: r.phase === 'score' ? r.round : 'final', shot: sh || null, goals: p.goals, sport: Math.round(p.sport), teams: r.teamTable(), classGoals: r.classGoals(), restored: true, final: r.final }); } }, 50);
    }
    return res;
  }));
  const R = (name, fn, thr) => socket.on(name, safe((arg) => { if (thr && throttle()) return { error: 'Thao tác quá nhanh.' }; const [r, p] = me(); if (!r) return { error: 'Mất kết nối phòng.' }; return fn(r, p, arg); }));
  R('player:look', (r, p, look) => r.setLook(p, look));
  R('player:answer', (r, p, d) => r.submit(p, d || {}));
  R('player:shoot', (r, p, d) => r.kick(p, d || {}), true);
  // ---- tự học: một sân bóng riêng cho một học sinh, không lưu vào lịch sử lớp
  socket.on('solo:join', safe((d) => {
    const s = db.prepare('SELECT * FROM question_sets WHERE practice_code=? AND practice_enabled=1').get(String(d?.practiceCode || ''));
    if (!s) return { error: 'Mã tự học không tồn tại hoặc đã bị tắt.' };
    if (rooms.has(socket.data.room) && rooms.get(socket.data.room).solo) { rooms.get(socket.data.room).destroy(); rooms.delete(socket.data.room); }
    const questions = db.prepare('SELECT * FROM questions WHERE set_id=? ORDER BY position, id').all(s.id).map(qRow);
    if (!questions.length) return { error: 'Bộ câu hỏi chưa có câu hỏi.' };
    const settings = sanitizeSettings({ ...DEFAULT_SETTINGS, questionCount: Math.min(questions.length, +d?.count || 6), showLeaderboard: false });
    const code = 'S' + crypto.randomBytes(6).toString('hex');
    const room = new StadiumRoom({ io, code, sessionId: null, teacherId: -1, setTitle: s.title, questions, settings, solo: true });
    rooms.set(code, room);
    const res = room.join(socket, { name: String(d.name || 'Em').slice(0, 40) || 'Em', studentCode: d.studentCode, look: d.look });
    if (res.error) return res;
    const p = room.players.get(res.playerId); room.solo_set = s.id;
    setTimeout(() => { socket.emit('phase', room.phasePayload()); room.sendSelf(p); }, 80);
    return { ...res, code };
  }));
  socket.on('solo:start', safe(() => { const [r] = me(); if (!r || !r.solo) return { error: 'Không có phòng tự học.' }; return r.start(); }));

  // ---- giáo viên (màn hình trình chiếu)
  const hostRoom = () => { const r = rooms.get(socket.data.hostOf); return r && teacher && r.teacherId === teacher.id ? r : null; };
  socket.on('host:join', safe((code) => {
    if (!teacher) return { error: 'Vui lòng đăng nhập tài khoản giáo viên.' };
    const r = rooms.get(String(code));
    if (!r || r.teacherId !== teacher.id) return { error: 'Không tìm thấy phòng của bạn.' };
    socket.data.hostOf = r.code; socket.join(r.hostRoom);
    setTimeout(() => { socket.emit('phase', r.phasePayload()); socket.emit('state', r.hostState()); socket.emit('roster', r.rosterPayload()); }, 30);
    return { ok: true };
  }));
  const H = (name, fn) => socket.on(name, safe((arg) => { const r = hostRoom(); if (!r) return { error: 'Không có quyền điều khiển.' }; r.lastActivity = now(); return fn(r, arg); }));
  H('host:start', (r) => r.start());
  H('host:pause', (r) => r.pause());
  H('host:resume', (r) => r.resume());
  H('host:lock', (r, v) => r.setLock(v));
  H('host:next', (r) => r.next());
  H('host:end', (r) => r.end());
  H('host:finish', (r) => r.finish());
  H('host:kick', (r, id) => r.kick(+id));
  H('host:leaderboard', (r, v) => { r.leaderboardVisible = !!v; r.pushState(true); r.broadcastPhase(); });
  H('host:extend', (r, sec) => r.extend(sec));
  H('host:replay', (r) => r.replay());
  H('host:team', (r, d) => r.setTeam(d?.id, d?.team));
  H('host:balance', (r) => r.balanceTeams());

  socket.on('disconnect', () => {
    const r = rooms.get(socket.data.room);
    if (r && socket.data.playerId) { r.leave(socket); if (r.solo) { r.destroy(); rooms.delete(r.code); } }
  });
});

// dọn phòng cũ
setInterval(() => {
  for (const [code, r] of rooms) {
    const idle = now() - r.lastActivity;
    if ((r.phase === 'ended' && idle > 2 * 3600e3) || idle > 8 * 3600e3) { r.persistAll(); r.destroy(); rooms.delete(code); }
  }
  db.prepare('DELETE FROM auth_tokens WHERE expires_at<?').run(now());
}, 10 * 60e3).unref();

// ---------------- Bộ câu hỏi mẫu cho tài khoản mới ----------------
function createSampleSet(teacherId) {
  const info = db.prepare('INSERT INTO question_sets (teacher_id,title,subject,grade,topic,lesson,description,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(teacherId, 'Bộ mẫu: Khởi động nhanh 6 phút', 'Tổng hợp', 'Lớp 6', 'Khởi động', 'Bài mẫu', 'Bộ câu hỏi ngắn, trả lời nhanh – phù hợp lượt chơi Siêu Cú Sút 6 phút', now(), now());
  const sid = Number(info.lastInsertRowid);
  const sample = [
    { type: 'single', level: 1, time_limit: 20, data: { text: 'Hành tinh nào gần Mặt Trời nhất?', options: ['Sao Thủy', 'Sao Kim', 'Trái Đất', 'Sao Hỏa'].map(t => ({ text: t })), correct: 0, explanation: 'Sao Thủy là hành tinh gần Mặt Trời nhất.' } },
    { type: 'truefalse', level: 1, time_limit: 15, data: { text: 'Nước đóng băng ở 0°C (áp suất tiêu chuẩn).', correct: true, explanation: 'Điểm đông đặc của nước tinh khiết là 0°C.' } },
    { type: 'short', level: 1, time_limit: 20, data: { text: 'Tính: $12 \\times 8 = ?$', accepted: ['96'], explanation: '$12 \\times 8 = 96$' } },
    { type: 'multiple', level: 2, time_limit: 25, data: { text: 'Những số nào sau đây là số nguyên tố?', options: ['2', '9', '13', '21'].map(t => ({ text: t })), correct: [0, 2], explanation: '2 và 13 chỉ có hai ước là 1 và chính nó.' } },
    { type: 'hotspot', level: 2, time_limit: 25, data: { text: 'Chạm vào hành tinh LỚN NHẤT trong Hệ Mặt Trời trên hình.', media: { type: 'image', url: '/mau/he-mat-troi.png' }, regions: [{ x: 53, y: 50, r: 7 }], aspect: 0.625, explanation: 'Sao Mộc là hành tinh lớn nhất.' } },
    { type: 'fill', level: 1, time_limit: 25, data: { text: 'Thủ đô của Việt Nam là [Hà Nội|Ha Noi].', explanation: '' } },
    { type: 'media', level: 1, time_limit: 25, data: { text: 'Nghe đoạn âm thanh: em nghe thấy bao nhiêu tiếng chuông?', media: { type: 'audio', url: '/mau/tieng-chuong.wav' }, options: ['2', '3', '4', '5'].map(t => ({ text: t })), correct: 1, explanation: 'Có 3 tiếng chuông cách đều nhau.' } },
    { type: 'single', level: 2, time_limit: 25, data: { text: 'Đoạn mã sau in ra gì?\n```\nx = 3\nx = x * 2\nprint(x)\n```', options: ['3', '5', '6', '9'].map(t => ({ text: t })), correct: 2, explanation: 'x = 3 × 2 = 6.' } },
    { type: 'single', level: 2, time_limit: 20, data: { text: 'Nghiệm của phương trình $2x + 6 = 0$ là:', options: ['$x = 3$', '$x = -3$', '$x = 6$', '$x = -6$'].map(t => ({ text: t })), correct: 1, explanation: '$2x = -6 \\Rightarrow x = -3$' } },
  ];
  sample.forEach((q, i) => insertQuestion(sid, Q.normalizeQuestion({ ...q, points: 100 }), i));
  createFullSample(teacherId);
}
function createFullSample(teacherId) {
  const info = db.prepare('INSERT INTO question_sets (teacher_id,title,subject,grade,topic,lesson,description,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(teacherId, 'Bộ mẫu: Đủ 12 dạng câu hỏi', 'Tổng hợp', 'Lớp 6', 'Ôn tập', 'Bài mẫu', 'Bộ câu hỏi mẫu minh hoạ đủ các dạng câu hỏi. Thầy cô có thể sửa hoặc sao chép.', now(), now());
  const sid = Number(info.lastInsertRowid);
  const sample = [
    { type: 'single', level: 1, time_limit: 20, data: { text: 'Hành tinh nào gần Mặt Trời nhất?', options: ['Sao Thủy', 'Sao Kim', 'Trái Đất', 'Sao Hỏa'].map(t => ({ text: t })), correct: 0, explanation: 'Sao Thủy là hành tinh gần Mặt Trời nhất trong Hệ Mặt Trời.' } },
    { type: 'truefalse', level: 1, time_limit: 15, data: { text: 'Nước đóng băng ở 0°C (áp suất tiêu chuẩn).', correct: true, explanation: 'Điểm đông đặc của nước tinh khiết là 0°C.' } },
    { type: 'fill', level: 1, time_limit: 30, data: { text: 'Việt Nam có thủ đô là [Hà Nội|Ha Noi] và thành phố lớn nhất là [TP. Hồ Chí Minh|Hồ Chí Minh|Thành phố Hồ Chí Minh|Sài Gòn].', explanation: '' } },
    { type: 'media', level: 1, time_limit: 25, data: { text: 'Nghe đoạn âm thanh: em nghe thấy bao nhiêu tiếng chuông?', media: { type: 'audio', url: '/mau/tieng-chuong.wav' }, options: ['2', '3', '4', '5'].map(t => ({ text: t })), correct: 1, explanation: 'Đoạn âm thanh có 3 tiếng chuông cách đều nhau.' } },
    { type: 'hotspot', level: 2, time_limit: 30, data: { text: 'Chạm vào hành tinh LỚN NHẤT trong Hệ Mặt Trời trên hình.', media: { type: 'image', url: '/mau/he-mat-troi.png' }, regions: [{ x: 53, y: 50, r: 7 }], aspect: 0.625, explanation: 'Sao Mộc là hành tinh lớn nhất, có các dải mây và "Vết Đỏ Lớn".' } },
    { type: 'multiple', level: 2, time_limit: 30, data: { text: 'Những số nào sau đây là số nguyên tố?', options: ['2', '9', '13', '21'].map(t => ({ text: t })), correct: [0, 2], explanation: '2 và 13 chỉ có hai ước là 1 và chính nó.' } },
    { type: 'match', level: 2, time_limit: 40, data: { text: 'Nối con vật với môi trường sống phù hợp.', pairs: [{ left: 'Cá heo', right: 'Biển' }, { left: 'Lạc đà', right: 'Sa mạc' }, { left: 'Gấu Bắc Cực', right: 'Vùng băng giá' }], explanation: '' } },
    { type: 'dragdrop', level: 2, time_limit: 40, data: { text: 'Kéo mỗi chất vào đúng trạng thái ở nhiệt độ phòng.', categories: ['Rắn', 'Lỏng', 'Khí'], items: [{ text: 'Sắt', cat: 0 }, { text: 'Nước', cat: 1 }, { text: 'Oxi', cat: 2 }, { text: 'Muối ăn', cat: 0 }, { text: 'Dầu ăn', cat: 1 }], explanation: '' } },
    { type: 'short', level: 2, time_limit: 25, data: { text: 'Tính: $12 \\times 8 = ?$', accepted: ['96'], explanation: '$12 \\times 8 = 96$' } },
    { type: 'order', level: 3, time_limit: 40, data: { text: 'Sắp xếp các giai đoạn phát triển của cây đậu theo đúng thứ tự.', items: ['Hạt nảy mầm', 'Cây con mọc lá', 'Cây ra hoa', 'Tạo quả và hạt'], explanation: '' } },
    { type: 'tfgroup', level: 3, time_limit: 60, data: { text: 'Một hình chữ nhật có chiều dài 8 cm, chiều rộng 5 cm. Xét các nhận định:', statements: [{ text: 'Chu vi là 26 cm', correct: true }, { text: 'Diện tích là 13 cm²', correct: false }, { text: 'Diện tích là 40 cm²', correct: true }, { text: 'Đường chéo dài hơn 10 cm', correct: false }], explanation: 'P = 2(8+5) = 26; S = 8×5 = 40; đường chéo = √89 ≈ 9,43 cm.' } },
    { type: 'single', level: 3, time_limit: 45, data: { text: 'Đoạn mã sau in ra gì?\n```\nx = 3\nfor i in range(2):\n    x = x * 2\nprint(x)\n```', options: ['6', '12', '9', '3'].map(t => ({ text: t })), correct: 1, explanation: 'x nhân đôi hai lần: 3 → 6 → 12.' } },
    { type: 'single', level: 3, time_limit: 40, data: { text: 'Nghiệm của phương trình $2x + 6 = 0$ là:', options: ['$x = 3$', '$x = -3$', '$x = 6$', '$x = -6$'].map(t => ({ text: t })), correct: 1, explanation: '$2x = -6 \\Rightarrow x = -3$' } },
    { type: 'essay', level: 3, time_limit: 120, data: { text: 'Em hãy nêu hai việc làm cụ thể để bảo vệ môi trường ở trường học.', rubric: 'Nêu đúng 2 việc làm cụ thể, hợp lý.' } },
  ];
  sample.forEach((q, i) => insertQuestion(sid, Q.normalizeQuestion({ ...q, points: 100 }), i));
}

server.listen(PORT, () => console.log(`Siêu Cú Sút – Đại Chiến Sân Cỏ Tri Thức đang chạy tại http://localhost:${PORT}`));
module.exports = { app, server, rooms };
