// Phòng chơi Siêu Cú Sút – Đại Chiến Sân Cỏ Tri Thức.
// Nhịp chơi: khai cuộc → (câu hỏi → đáp án → sút penalty → tỉ số) × N → loạt sút quyết định
// (thủ môn khổng lồ, mọi bạn sút một quả, cú sút toàn lớp) → vinh danh.
// Máy chủ quyết định thời gian, chấm điểm, phát loại bóng (bóng đặc biệt cho bạn trả lời đúng),
// nhận lượt sút (mỗi bạn một lượt mỗi vòng) và tự mô phỏng kết quả từng cú sút.
'use strict';
const crypto = require('crypto');
const { db } = require('../db');
const Q = require('../questions');
const F = require('../../public/js/shared/football.mjs');
const { sanitizeLook, DEFAULT_SETTINGS } = require('./catalog');

const GRACE_MS = 1500;
const now = () => Date.now();
const r2 = (v) => Math.round(v * 100) / 100;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const stmt = {
  insPlayer: db.prepare(`INSERT INTO session_players (session_id, player_key, name, student_code, hero, team, joined_at) VALUES (?,?,?,?,?,?,?)`),
  updPlayer: db.prepare(`UPDATE session_players SET name=?, hero=?, team=?, knowledge=?, correct=?, wrong=?, answered=?, total_time_ms=?, best_streak=?, coins=?, popped=?, gold=?, race_detail=? WHERE id=?`),
  delPlayer: db.prepare(`DELETE FROM session_players WHERE id=?`),
  insAnswer: db.prepare(`INSERT INTO answers (session_id, player_id, q_index, question_id, round, answer, ratio, is_correct, points, speed_bonus, time_ms, needs_grading, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`),
  sessSettings: db.prepare('UPDATE game_sessions SET settings=? WHERE id=?'),
  sessStatus: db.prepare(`UPDATE game_sessions SET status=?, started_at=COALESCE(started_at, ?), ended_at=?, boss_defeated=? WHERE id=?`),
  sessCase: db.prepare('UPDATE game_sessions SET case_info=? WHERE id=?'),
};

class StadiumRoom {
  constructor({ io, code, sessionId, teacherId, setTitle, questions, settings, solo = false }) {
    this.io = io; this.code = code; this.sessionId = sessionId; this.teacherId = teacherId; this.setTitle = setTitle; this.solo = solo;
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
    if (solo) this.settings.teams = 0;
    this.questions = questions;
    const n = clamp(this.settings.questionCount || F.suggestCount(this.settings.minutes || 6, this.settings.answerSec || 25, this.shootSec()), 1, Math.min(F.MAX_ROUNDS, questions.length));
    let idx = questions.map((_, i) => i);
    if (this.settings.shuffleQuestions) for (let i = idx.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    this.order = idx.slice(0, n);
    this.seed = crypto.randomInt(1, 2 ** 31);
    this.plan = F.roundPlan(n, this.seed); // mỗi vòng một thủ môn và một tình huống, giống nhau cho cả lớp
    this.players = new Map(); this.byKey = new Map();
    this.phase = 'lobby'; this.phaseAt = now(); this.phaseUntil = 0; this.locked = false; this.paused = false; this.pausedAt = 0; this.pausedRemain = -1;
    this.createdAt = now(); this.lastActivity = now(); this.timer = null; this.timerFn = null; this.timerAt = 0;
    this.round = 0; this.cq = null; this.summary = null; this.history = [];
    this.classStats = { correctSum: 0, possible: 0 };
    this.shoot = null; this.roundLog = []; this.lastScore = null; this.final = null; this.results = null;
    this.leaderboardVisible = this.settings.showLeaderboard;
    this.slowTimer = setInterval(() => this.slowTick(), 300); this.slowTimer.unref?.();
  }
  get rid() { return `room:${this.code}`; }
  get hostRoom() { return `host:${this.code}`; }
  dbOn() { return !!this.sessionId; }
  qkey(i) { return `${this.code}:${this.sessionId || 'solo'}:${i}`; }
  connectedPlayers() { return [...this.players.values()].filter(p => p.connected); }
  qTime(qi) { const s = this.settings.answerSec || this.questions[qi].time_limit || 25; return clamp(s, 5, 300); }
  shootSec() { return clamp(this.settings.shootSec || F.DEFAULTS.shootSec, 6, 30); }
  teamCount() { return this.solo ? 0 : clamp(+this.settings.teams || 0, 0, F.TEAMS.length); }

  // ---------------- Người chơi ----------------
  newPlayer({ name, studentCode, look }) {
    const key = crypto.randomBytes(18).toString('base64url');
    const team = this.autoTeam();
    let id;
    if (this.dbOn()) id = Number(stmt.insPlayer.run(this.sessionId, key, name, studentCode || '', JSON.stringify(look), team, now()).lastInsertRowid);
    else id = this.players.size + 1;
    const p = {
      id, key, name, studentCode: studentCode || '', look, team, socketId: null, connected: false,
      knowledge: 0, correct: 0, wrong: 0, answered: 0, totalTime: 0, streak: 0, bestStreak: 0,
      items: [], ratios: [], lastResult: null, ball: 'normal',
      shots: [], goals: 0, sport: 0, specialGoals: 0, finalShot: null,
    };
    this.players.set(p.id, p); this.byKey.set(key, p);
    return p;
  }
  // chia đội: bạn mới vào đội ít người nhất
  autoTeam() {
    const n = this.teamCount(); if (!n) return -1;
    const size = Array(n).fill(0); for (const p of this.players.values()) if (p.team >= 0 && p.team < n) size[p.team]++;
    return size.indexOf(Math.min(...size));
  }
  setTeam(id, team) {
    const n = this.teamCount(); if (!n) return { error: 'Phòng này chơi cá nhân.' };
    if (['results', 'ended'].includes(this.phase)) return { error: 'Trò chơi đã kết thúc.' };
    const p = this.players.get(+id); if (!p) return { error: 'Không tìm thấy học sinh.' };
    team = Math.floor(+team); if (!(team >= 0 && team < n)) return { error: 'Đội không hợp lệ.' };
    p.team = team; this.persist(p); this.sendSelf(p); this.pushState(true); this.pushRoster();
    return { ok: true };
  }
  balanceTeams() {
    const n = this.teamCount(); if (!n) return;
    const ps = [...this.players.values()].sort((a, b) => a.id - b.id);
    ps.forEach((p, i) => { p.team = i % n; this.sendSelf(p); });
    this.persistAll(); this.pushState(true); this.pushRoster();
  }
  persist(p) {
    if (!this.dbOn()) return;
    stmt.updPlayer.run(p.name, JSON.stringify(p.look), p.team, r2(p.knowledge), p.correct, p.wrong, p.answered, p.totalTime, p.bestStreak, p.goals, p.shots.length + (p.finalShot ? 1 : 0), Math.round(p.sport),
      JSON.stringify({ items: p.items, ratios: p.ratios, specialGoals: p.specialGoals, shots: p.shots.map(s => ({ r: s.round, aim: s.aim, power: s.power, ball: s.ball, keeper: s.keeper, outcome: s.outcome, auto: s.auto })), final: p.finalShot ? { aim: p.finalShot.aim, ball: p.finalShot.ball, outcome: p.finalShot.outcome } : null }).slice(0, 6000), p.id);
  }
  persistAll() { if (!this.dbOn()) return; db.exec('BEGIN'); try { for (const p of this.players.values()) this.persist(p); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); console.error(e); } }

  join(socket, { name, studentCode, look, key }) {
    this.lastActivity = now();
    let p = key ? this.byKey.get(key) : null;
    if (!p) {
      if (this.phase === 'ended') return { error: 'Trò chơi đã kết thúc.' };
      if (this.locked) return { error: 'Phòng đã khóa. Hãy nhờ giáo viên mở khóa.' };
      name = String(name || '').trim().slice(0, 40);
      if (!name) return { error: 'Vui lòng nhập họ tên.' };
      if (this.settings.requireStudentCode && !String(studentCode || '').trim()) return { error: 'Vui lòng nhập mã học sinh.' };
      if (this.players.size >= (this.solo ? 1 : 200)) return { error: 'Phòng đã đủ người chơi.' };
      p = this.newPlayer({ name, studentCode: String(studentCode || '').trim().slice(0, 30), look: sanitizeLook(look) });
    }
    if (p.socketId && p.socketId !== socket.id) {
      const old = this.io.sockets.sockets.get(p.socketId);
      if (old) { old.emit('kicked', { reason: 'Em vừa vào từ thiết bị khác.' }); old.leave(this.rid); old.data.playerId = null; }
    }
    p.socketId = socket.id; p.connected = true;
    socket.join(this.rid); socket.data.room = this.code; socket.data.playerId = p.id;
    this.fx({ type: 'join', id: p.id, name: p.name, avatar: p.look.avatar, team: p.team });
    this.pushState(); this.pushRoster();
    return { ok: true, key: p.key, playerId: p.id };
  }
  leave(socket) {
    const p = this.players.get(socket.data.playerId);
    if (p && p.socketId === socket.id) { p.connected = false; this.pushState(); this.maybeAllAnswered(); this.maybeAllShot(); }
  }
  kick(id) {
    const p = this.players.get(id); if (!p) return;
    const s = p.socketId && this.io.sockets.sockets.get(p.socketId);
    if (s) { s.emit('kicked', { reason: 'Giáo viên đã mời em rời phòng (có thể do tên chưa đúng). Hãy tham gia lại.' }); s.leave(this.rid); s.data.playerId = null; }
    this.players.delete(id); this.byKey.delete(p.key);
    if (this.phase === 'lobby' && this.dbOn()) stmt.delPlayer.run(id);
    this.pushState(); this.pushRoster();
  }
  setLook(p, look) {
    if (!['lobby', 'intro'].includes(this.phase)) return { error: 'Chỉ đổi cầu thủ khi đang ở phòng chờ.' };
    p.look = sanitizeLook(look); this.persist(p); this.pushState(); this.pushRoster(); this.sendSelf(p);
    return { ok: true };
  }

  // ---------------- Hẹn giờ ----------------
  schedule(ms, fn) { clearTimeout(this.timer); this.timerFn = fn; this.timerAt = now() + ms; this.timer = setTimeout(() => { this.timer = null; if (!this.paused) fn(); }, ms); }
  unschedule() { clearTimeout(this.timer); this.timer = null; this.timerFn = null; this.timerAt = 0; }
  go(phase, ms, fn, extra) {
    this.phase = phase; this.phaseAt = now(); this.phaseUntil = ms ? now() + ms : 0; this.lastActivity = now();
    if (ms) this.schedule(ms, fn); else this.unschedule();
    this.broadcastPhase(extra); this.broadcastSelves(); this.pushState(true);
  }

  // ---------------- Điều khiển của giáo viên ----------------
  start() {
    if (this.phase !== 'lobby') return;
    if (!this.players.size) return { error: 'Chưa có học sinh nào tham gia.' };
    if (!this.order.length) return { error: 'Bộ câu hỏi chưa có câu hỏi.' };
    if (this.dbOn()) stmt.sessStatus.run('running', now(), null, 0, this.sessionId);
    this.persistAll(); this.saveCase();
    this.go('intro', (this.solo ? 5 : F.DEFAULTS.introSec) * 1000, () => this.nextQuestion());
  }
  pause() {
    if (this.paused || ['lobby', 'ended', 'results', 'finalShow'].includes(this.phase)) return;
    this.paused = true; this.pausedAt = now(); this.pausedRemain = this.timerAt ? Math.max(0, this.timerAt - now()) : -1; clearTimeout(this.timer);
    this.broadcastPhase(); this.pushState(true);
  }
  resume() {
    if (!this.paused) return;
    const dur = now() - this.pausedAt; this.paused = false;
    if (this.phaseUntil) this.phaseUntil += dur;
    if (this.cq) { this.cq.deadline += dur; this.cq.startsAt += dur; }
    if (this.shoot) { this.shoot.until += dur; this.shoot.startAt += dur; }
    if (this.timerFn && this.pausedRemain >= 0) this.schedule(this.pausedRemain, this.timerFn);
    this.broadcastPhase(); this.broadcastSelves(); this.pushState(true);
  }
  setLock(v) { this.locked = !!v; this.pushState(true); }
  next() {
    if (this.paused) return { error: 'Trò chơi đang tạm dừng.' };
    if (now() - this.phaseAt < 800) return { error: 'Vừa chuyển bước, vui lòng bấm lại sau giây lát.' };
    if (['lobby', 'ended'].includes(this.phase)) return;
    if (this.phase === 'results') return this.finish();
    const fn = this.timerFn; this.unschedule(); if (fn) fn();
  }
  extend(sec) {
    if (!this.phaseUntil || !this.timerFn || this.paused || !['question', 'shoot', 'reveal', 'finalShoot'].includes(this.phase)) return;
    const ms = (+sec || 10) * 1000; this.phaseUntil += ms;
    if (this.cq) this.cq.deadline += ms; if (this.shoot) this.shoot.until += ms;
    this.schedule(this.phaseUntil - now(), this.timerFn); this.broadcastPhase();
  }
  // kết thúc sớm: chuyển thẳng tới loạt sút quyết định; bấm lần nữa → vinh danh
  end() {
    if (['lobby', 'results', 'ended'].includes(this.phase)) return;
    this.paused = false;
    if (['finalIntro', 'finalShoot', 'finalShow'].includes(this.phase)) { if (this.phase === 'finalShoot') this.closeFinal(true); return this.toResults(); }
    if (this.cq && !this.cq.revealed) this.reveal(true);
    if (this.shoot && !this.shoot.closed) this.closeShoot(true);
    return this.startFinal();
  }
  finish() {
    this.unschedule(); this.phase = 'ended'; this.phaseUntil = 0; this.persistAll();
    if (this.dbOn()) stmt.sessStatus.run('ended', now(), now(), this.final?.super ? 1 : 0, this.sessionId);
    this.broadcastPhase(); this.pushState(true);
  }
  destroy() { clearInterval(this.slowTimer); clearTimeout(this.timer); }

  // ---------------- Câu hỏi ----------------
  nextQuestion() {
    if (this.round >= this.order.length) return this.startFinal();
    const qi = this.order[this.round]; this.round++;
    const t = now(); const ms = this.qTime(qi) * 1000;
    this.cq = { qIndex: qi, startsAt: t + 400, deadline: t + 400 + ms, answers: new Map(), revealed: false };
    this.summary = null; this.shoot = null; this.lastScore = null;
    this.go('question', ms + 400 + GRACE_MS, () => this.reveal());
  }
  submit(p, { qIndex, answer } = {}) {
    const cq = this.cq;
    if (!cq || cq.revealed || this.paused || this.phase !== 'question') return { error: 'Hiện chưa nhận đáp án.' };
    if (qIndex !== cq.qIndex) return { error: 'Câu hỏi đã thay đổi.' };
    if (cq.answers.has(p.id)) return { error: 'Em đã gửi đáp án cho câu này.' };
    const t = now(); if (t > cq.deadline + GRACE_MS) return { error: 'Đã hết thời gian.' };
    let ansStr; try { ansStr = JSON.stringify(answer ?? null); } catch { return { error: 'Đáp án không hợp lệ.' }; }
    if (ansStr.length > 20000) return { error: 'Đáp án quá dài.' };
    const q = this.questions[qIndex]; const g = Q.grade(q, this.qkey(qIndex), answer);
    const timeMs = Math.max(0, Math.min(t, cq.deadline) - cq.startsAt);
    let points = 0, speed = 0;
    if (!g.needsGrading) { points = q.points * g.ratio; if (this.settings.speedBonus && g.correct) speed = Math.round(q.points * 0.2 * Math.max(0, (cq.deadline - t) / (cq.deadline - cq.startsAt))); }
    if (this.dbOn()) {
      try { stmt.insAnswer.run(this.sessionId, p.id, qIndex, q.id || null, 'main', ansStr, g.ratio, g.correct ? 1 : 0, points, speed, timeMs, g.needsGrading ? 1 : 0, t); }
      catch (e) { if (String(e.message).includes('UNIQUE')) return { error: 'Em đã gửi đáp án cho câu này.' }; throw e; }
    }
    cq.answers.set(p.id, { ...g, points, speed, timeMs, answer });
    this.lastActivity = t; this.fx({ type: 'answered', id: p.id, avatar: p.look.avatar }); this.pushState(); this.maybeAllAnswered();
    return { ok: true };
  }
  maybeAllAnswered() {
    const cq = this.cq; if (!cq || cq.revealed || this.paused || this.phase !== 'question') return;
    const conn = this.connectedPlayers();
    if (conn.length && conn.every(p => cq.answers.has(p.id)) && this.timerAt - now() > 1200) this.schedule(900, () => this.reveal());
  }
  reveal(silent) {
    const cq = this.cq; if (!cq || cq.revealed) return;
    cq.revealed = true;
    const q = this.questions[cq.qIndex];
    let correctCount = 0, ratioSum = 0;
    const n = this.connectedPlayers().length || this.players.size;
    const plan = this.plan[this.round - 1];
    for (const p of this.players.values()) {
      const a = cq.answers.get(p.id);
      // trả lời đúng → một quả bóng đặc biệt; sai hoặc chưa trả lời → bóng thường, vẫn được sút
      p.ball = a?.correct ? F.pickBall(this.seed, this.round, p.id) : 'normal';
      const res = { qIndex: cq.qIndex, answered: !!a, correct: !!a?.correct, ratio: a ? (a.needsGrading ? 0 : a.ratio) : 0, pending: !!a?.needsGrading, knowledge: 0, item: null, ball: p.ball, keeper: plan?.keeper, event: plan?.event };
      if (a) {
        if (a.correct) correctCount++; ratioSum += a.needsGrading ? 0 : a.ratio;
        p.answered++; p.totalTime += a.timeMs; p.knowledge += a.points + a.speed; res.knowledge = Math.round(a.points + a.speed);
        if (!a.needsGrading) { if (a.correct) p.correct++; else p.wrong++; p.ratios.push(r2(a.ratio)); }
        if (a.correct) {
          p.streak++; p.bestStreak = Math.max(p.bestStreak, p.streak);
          const it = F.ITEM_ORDER.find(k => !p.items.includes(k)); if (it) { p.items.push(it); res.item = it; }
        } else if (!a.needsGrading) p.streak = 0;
      } else if (p.connected) { p.streak = 0; p.ratios.push(0); }
      res.explanation = this.settings.showExplanation ? q.data.explanation || '' : '';
      res.reveal = Q.reveal(q, this.qkey(cq.qIndex)); res.answerText = Q.answerText(q, true);
      res.total = Math.round(p.knowledge);
      p.lastResult = res; this.toPlayer(p, 'cresult', res);
    }
    const rate = n ? correctCount / n : 0;
    this.classStats.correctSum += ratioSum; this.classStats.possible += n;
    const summary = { qIndex: cq.qIndex, answeredCount: cq.answers.size, correctCount, correctRate: Math.round(rate * 100), dist: this.distribution(q, cq),
      reveal: Q.reveal(q, this.qkey(cq.qIndex)), explanation: this.settings.showExplanation ? q.data.explanation || '' : '', answerText: Q.answerText(q, true), question: Q.sanitize(q, this.qkey(cq.qIndex)), plan };
    this.summary = summary;
    this.history.push({ qIndex: cq.qIndex, round: this.round, correctRate: summary.correctRate, answeredCount: summary.answeredCount });
    if (this.dbOn()) stmt.sessSettings.run(JSON.stringify({ ...this.settings, played: this.history.map(h => h.qIndex) }), this.sessionId);
    this.persistAll();
    if (silent) return;
    this.go('reveal', F.DEFAULTS.revealSec * 1000, () => this.startShoot(plan), { summary });
  }
  distribution(q, cq) {
    const counts = {}; let correct = 0, partial = 0, wrong = 0, pending = 0;
    for (const a of cq.answers.values()) {
      if (a.needsGrading) pending++; else if (a.correct) correct++; else if (a.ratio > 0) partial++; else wrong++;
      if (['single', 'media'].includes(q.type)) counts[a.answer] = (counts[a.answer] || 0) + 1;
      else if (q.type === 'multiple' && Array.isArray(a.answer)) a.answer.forEach(t => { counts[t] = (counts[t] || 0) + 1; });
      else if (q.type === 'truefalse') { const k = String(a.answer === true || a.answer === 'true'); counts[k] = (counts[k] || 0) + 1; }
    }
    return { counts, correct, partial, wrong, pending, noAnswer: Math.max(0, this.players.size - cq.answers.size) };
  }

  // ---------------- Sút penalty ----------------
  startShoot(plan, final = false) {
    this.cq = null;
    const ms = this.shootSec() * 1000;
    const t = now();
    this.shoot = { round: final ? 'final' : this.round, final, keeper: final ? 'giant' : plan.keeper, event: final ? 'none' : plan.event, wind: final ? 0 : plan.wind,
      startAt: t + 600, until: t + 600 + ms, shots: new Map(), closed: false };
    if (final) for (const p of this.players.values()) p.ball = p.ratios.length && this.accuracy(p) >= 0.5 ? F.pickBall(this.seed, 'final', p.id) : 'normal';
    this.go(final ? 'finalShoot' : 'shoot', ms + 600 + 400, () => (final ? this.closeFinal() : this.closeShoot()), { shoot: this.shootPayload() });
  }
  shootPayload() { const s = this.shoot; return s ? { round: s.round, final: s.final, keeper: s.keeper, event: s.event, wind: s.wind, startAt: s.startAt, until: s.until, period: F.METER_PERIOD } : null; }
  // nhận một cú sút: máy chủ kiểm tra lượt, thời gian, ô ngắm; tự tính lực theo thời điểm bấm và mô phỏng kết quả
  kick(p, { round, aim, at, power, mode } = {}) {
    const s = this.shoot; const t = now();
    if (!s || s.closed || !['shoot', 'finalShoot'].includes(this.phase) || this.paused) return { error: 'Chưa đến lượt sút.' };
    if (round !== s.round) return { error: 'Lượt sút đã thay đổi.' };
    if (s.shots.has(p.id)) return { error: 'Em đã sút ở lượt này rồi.' };
    if (t < s.startAt - 300) return { error: 'Chờ tiếng còi đã nào!' };
    if (t > s.until + GRACE_MS) return { error: 'Đã hết thời gian sút.' };
    mode = ['meter', 'swipe', 'auto'].includes(mode) ? mode : 'meter';
    const recv = t - s.startAt; const key = `${this.seed}:${s.round}:${p.id}`;
    let atMs, pw, auto = false;
    if (mode === 'auto') { const a = F.autoShot(key); aim = a.aim; pw = a.power; atMs = recv; auto = true; }
    else {
      aim = Math.floor(+aim); if (!(aim >= 0 && aim <= 8)) return { error: 'Hãy chọn vị trí sút trên khung thành.' };
      // thời điểm bấm do máy gửi lên chỉ được chấp nhận trong khoảng trễ mạng hợp lý
      atMs = Number.isFinite(+at) ? clamp(+at, recv - 400, recv + 50) : recv; atMs = Math.max(0, atMs);
      if (mode === 'meter') pw = F.meterPower(atMs);
      else { const r = F.rng(F.hashSeed('swipe', key)); pw = clamp((Number.isFinite(+power) ? +power : 0.6) + (r() - 0.5) * 0.12, 0, 1); }
    }
    const shot = this.makeShot(p, { aim, pw, atMs, mode, auto });
    this.lastActivity = t; this._shotDirty = true;
    this.pushState(); this.maybeAllShot();
    return { ok: true, shot, goals: p.goals, sport: Math.round(p.sport) };
  }
  // tạo và ghi nhận một cú sút (máy chủ là nơi duy nhất quyết định kết quả)
  makeShot(p, { aim, pw, atMs, mode, auto, server }) {
    const s = this.shoot; const key = `${this.seed}:${s.round}:${p.id}`;
    const shot = F.simulateShot({ aim, power: pw, ball: p.ball, keeper: s.keeper, atMs, ev: s.event, wind: s.wind, key, auto });
    shot.round = s.round; shot.id = p.id; shot.mode = mode; if (server) shot.server = true;
    shot.points = F.sportPoints(shot, s.final);
    s.shots.set(p.id, shot);
    if (s.final) p.finalShot = shot; else p.shots.push(shot);
    if (F.isGoal(shot)) { p.goals++; p.sport += shot.points; if (F.BALLS[shot.ball]?.special) p.specialGoals++; }
    this.fx({ type: 'shot', id: p.id, name: p.name, avatar: p.look.avatar, color: p.look.color, team: p.team, shot });
    return shot;
  }
  // bạn đang ở trong phòng mà chưa kịp sút: máy sút tự động giúp – không ai bị bỏ lại
  autoFill() {
    const s = this.shoot; if (!s || s.closed) return;
    for (const p of this.connectedPlayers()) if (!s.shots.has(p.id)) { const a = F.autoShot(`${this.seed}:${s.round}:${p.id}`); this.makeShot(p, { aim: a.aim, pw: a.power, atMs: Math.max(0, s.until - s.startAt), mode: 'auto', auto: true, server: true }); }
  }
  maybeAllShot() {
    const s = this.shoot; if (!s || s.closed || this.paused || !['shoot', 'finalShoot'].includes(this.phase)) return;
    const conn = this.connectedPlayers();
    // chờ thêm một chút để mọi máy diễn xong cú sút của mình
    if (conn.length && conn.every(p => s.shots.has(p.id)) && this.timerAt - now() > 3000) this.schedule(2600, this.timerFn);
  }
  roundStats(s) {
    const shots = [...s.shots.values()]; const c = { goal: 0, save: 0, post: 0, bar: 0, miss: 0, duck: 0 };
    for (const x of shots) c[x.outcome] = (c[x.outcome] || 0) + 1;
    return { shots: shots.length, ...c };
  }
  // cú sút tiêu biểu để phát lại: ưu tiên bàn thắng bằng bóng vàng / bóng đặc biệt, rồi pha cản phá đẹp
  highlight(s) {
    const list = [...s.shots.values()]; if (!list.length) return null;
    const score = (x) => (x.outcome === 'goal' ? 100 : x.outcome === 'save' ? 40 : x.outcome === 'post' || x.outcome === 'bar' ? 55 : x.outcome === 'duck' ? 60 : 0) + (x.ball === 'gold' ? 30 : F.BALLS[x.ball]?.special ? 15 : 0) + (x.through ? 20 : 0) + (x.aim !== 4 ? 5 : 0) + (x.keeperPlan.surprise ? 8 : 0);
    const best = list.reduce((a, b) => (score(b) > score(a) || (score(b) === score(a) && b.id < a.id) ? b : a));
    const p = this.players.get(best.id);
    return { shot: best, name: p?.name || '', avatar: p?.look.avatar || 'bunny', color: p?.look.color ?? 0, team: p?.team ?? -1, items: p?.items || [] };
  }
  closeShoot(silent) {
    const s = this.shoot; if (!s || s.closed) return;
    this.autoFill();
    s.closed = true;
    const stats = this.roundStats(s);
    const entry = { round: s.round, keeper: s.keeper, keeperName: F.KEEPERS[s.keeper]?.name, event: s.event, eventName: F.EVENTS[s.event]?.name, ...stats, highlight: this.highlight(s) };
    this.roundLog.push(entry); this.lastScore = { ...entry, teams: this.teamTable(), classGoals: this.classGoals() };
    for (const p of this.players.values()) { const shot = s.shots.get(p.id) || null; this.toPlayer(p, 'roundResult', { round: s.round, shot, goals: p.goals, sport: Math.round(p.sport), teams: this.lastScore.teams, classGoals: this.lastScore.classGoals, stats }); }
    this.saveCase(); this.persistAll();
    if (silent) return;
    this.go('score', F.DEFAULTS.scoreSec * 1000, () => this.nextQuestion(), { score: this.lastScore });
  }

  // ---------------- Loạt sút quyết định ----------------
  startFinal() {
    this.unschedule(); this.cq = null; this.shoot = null;
    const acc = this.classAccuracy(); const target = clamp(+this.settings.goalTarget || F.DEFAULTS.goalTarget, 0, 100);
    this.final = { target, accuracy: acc, super: acc >= target };
    this.saveCase();
    this.go('finalIntro', (this.solo ? 3 : F.DEFAULTS.finalIntroSec) * 1000, () => this.startShoot(null, true), { final: this.final });
  }
  closeFinal(silent) {
    const s = this.shoot; if (!s || s.closed) return;
    this.autoFill();
    s.closed = true;
    const stats = this.roundStats(s);
    Object.assign(this.final, { ...stats, highlight: this.highlight(s), teams: this.teamTable(), classGoals: this.classGoals(), showAt: now() + 400 });
    for (const p of this.players.values()) this.toPlayer(p, 'roundResult', { round: 'final', shot: s.shots.get(p.id) || null, goals: p.goals, sport: Math.round(p.sport), teams: this.final.teams, classGoals: this.final.classGoals, stats, final: this.final });
    this.saveCase(); this.persistAll();
    if (this.dbOn()) stmt.sessStatus.run('running', now(), null, this.final.super ? 1 : 0, this.sessionId);
    if (silent) return;
    this.go('finalShow', (this.solo ? 9 : F.DEFAULTS.finalShowSec) * 1000, () => this.toResults(), { final: this.final });
  }
  toResults() {
    this.unschedule(); this.shoot = null;
    if (!this.final) { const acc = this.classAccuracy(); this.final = { target: this.settings.goalTarget, accuracy: acc, super: acc >= this.settings.goalTarget }; }
    this.results = this.buildResults();
    this.persistAll(); this.saveCase();
    for (const p of this.players.values()) this.toPlayer(p, 'final', this.personalFinal(p));
    this.go('results', (this.solo ? 90 : 240) * 1000, () => this.finish(), { results: this.results });
  }

  // ---------------- Đội bóng & thống kê ----------------
  classGoals() { let g = 0, n = 0; for (const p of this.players.values()) { g += p.goals; n += p.shots.length + (p.finalShot ? 1 : 0); } return { goals: g, shots: n }; }
  // điểm đội công bằng theo số thành viên: điểm kiến thức trung bình và số bàn trung bình mỗi bạn
  teamTable() {
    const n = this.teamCount(); if (!n) return [];
    const rows = F.TEAMS.slice(0, n).map((t, i) => ({ team: i, name: t.name, color: t.color, members: 0, knowledge: 0, goals: 0, shots: 0, correct: 0 }));
    for (const p of this.players.values()) { const r = rows[p.team]; if (!r) continue; r.members++; r.knowledge += p.knowledge; r.goals += p.goals; r.shots += p.shots.length + (p.finalShot ? 1 : 0); r.correct += p.correct; }
    for (const r of rows) { r.knowledgeAvg = r.members ? Math.round(r.knowledge / r.members) : 0; r.goalsAvg = r.members ? Math.round(r.goals / r.members * 100) / 100 : 0; r.knowledge = Math.round(r.knowledge); }
    return rows;
  }
  improvement(p) {
    const r = p.ratios; if (r.length < 2) return 0;
    const h = Math.floor(r.length / 2); const avg = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
    return avg(r.slice(h)) - avg(r.slice(0, h));
  }
  accuracy(p) { return p.ratios.length ? p.ratios.reduce((s, x) => s + x, 0) / p.ratios.length : 0; }
  buildResults() {
    const ps = [...this.players.values()];
    const card = (p) => ({ id: p.id, name: p.name, avatar: p.look.avatar, color: p.look.color, items: p.items, team: p.team, knowledge: Math.round(p.knowledge), goals: p.goals, sport: Math.round(p.sport), correct: p.correct, accuracy: Math.round(this.accuracy(p) * 100) });
    const top = ps.slice().sort((a, b) => b.knowledge - a.knowledge || b.correct - a.correct || a.totalTime - b.totalTime).filter(p => p.knowledge > 0).slice(0, 3).map(card);
    const topIds = new Set(top.map(t => t.id));
    const imp = ps.filter(p => !topIds.has(p.id) && this.improvement(p) > 0.2).sort((a, b) => this.improvement(b) - this.improvement(a))[0];
    const scorers = ps.filter(p => p.goals > 0).sort((a, b) => b.goals - a.goals || b.sport - a.sport || b.knowledge - a.knowledge).slice(0, 3).map(card);
    const stars = ps.filter(p => !topIds.has(p.id) && p.ratios.length >= 2 && this.accuracy(p) >= 0.8).sort((a, b) => this.accuracy(b) - this.accuracy(a) || b.knowledge - a.knowledge).slice(0, 8).map(card);
    const teams = this.teamTable();
    const bestKnow = teams.length ? teams.filter(t => t.members && t.knowledgeAvg > 0).sort((a, b) => b.knowledgeAvg - a.knowledgeAvg)[0] || null : null;
    const bestBall = teams.length ? teams.filter(t => t.members && t.goals > 0).sort((a, b) => b.goalsAvg - a.goalsAvg || b.goals - a.goals)[0] || null : null;
    const cg = this.classGoals();
    return { top, improved: imp ? { ...card(imp), delta: Math.round(this.improvement(imp) * 100) } : null, scorers, stars, classAccuracy: this.classAccuracy(), rounds: this.history.length, players: ps.length,
      teams, bestKnowledgeTeam: bestKnow?.team ?? null, bestFootballTeam: bestBall?.team ?? null, goals: cg.goals, shots: cg.shots, final: this.final, className: this.settings.className || '' };
  }
  personalFinal(p) {
    const r = this.results || this.buildResults();
    const rank = [...this.players.values()].sort((a, b) => b.knowledge - a.knowledge).findIndex(x => x.id === p.id) + 1;
    const team = p.team >= 0 ? r.teams.find(t => t.team === p.team) : null;
    return { name: p.name, avatar: p.look.avatar, color: p.look.color, knowledge: Math.round(p.knowledge), correct: p.correct, answered: p.answered, total: this.history.length,
      accuracy: Math.round(this.accuracy(p) * 100), bestStreak: p.bestStreak, items: p.items, goals: p.goals, shots: p.shots.length + (p.finalShot ? 1 : 0), sport: Math.round(p.sport), specialGoals: p.specialGoals,
      team: team ? { name: team.name, color: team.color, knowledgeAvg: team.knowledgeAvg, goals: team.goals, best: [r.bestKnowledgeTeam === p.team ? 'knowledge' : null, r.bestFootballTeam === p.team ? 'football' : null].filter(Boolean) } : null,
      top3: r.top.some(t => t.id === p.id) ? rank : 0, improved: r.improved?.id === p.id, star: r.stars.some(s => s.id === p.id), scorer: r.scorers.some(s => s.id === p.id), final: r.final };
  }
  classAccuracy() { return this.classStats.possible ? Math.round(this.classStats.correctSum / this.classStats.possible * 100) : 0; }
  saveCase() {
    if (!this.dbOn()) return;
    stmt.sessCase.run(JSON.stringify({ plan: this.plan, rounds: this.roundLog, final: this.final, teams: this.teamTable(), classGoals: this.classGoals(), classAccuracy: this.classAccuracy(), seed: this.seed }), this.sessionId);
  }
  // phát lại cú sút tiêu biểu trên màn chiếu
  replay() {
    const h = this.final?.highlight || this.roundLog.at(-1)?.highlight; if (!h) return { error: 'Chưa có cú sút nào.' };
    this.io.to(this.hostRoom).emit('replay', { ...h, startAt: now() + 500 }); return { ok: true };
  }

  slowTick() {
    if (this._shotDirty && this.shoot) { this._shotDirty = false; const st = this.roundStats(this.shoot); this.io.to(this.hostRoom).emit('tally', { round: this.shoot.round, ...st, teams: this.teamTable(), classGoals: this.classGoals() }); }
    if (this._stateDirty) this.pushState(true);
  }

  // ---------------- Gửi dữ liệu ----------------
  toPlayer(p, ev, data) { if (p.socketId) this.io.to(p.socketId).emit(ev, data); }
  fx(ev) { this.io.to(this.hostRoom).emit('fx', ev); }
  leaderboard(limit = 10) { return [...this.players.values()].sort((a, b) => b.knowledge - a.knowledge).slice(0, limit).map((p, i) => ({ rank: i + 1, id: p.id, name: p.name, avatar: p.look.avatar, team: p.team, knowledge: Math.round(p.knowledge), goals: p.goals })); }
  cqPayload() {
    const cq = this.cq; if (!cq || cq.revealed) return null;
    return { qIndex: cq.qIndex, question: Q.sanitize(this.questions[cq.qIndex], this.qkey(cq.qIndex)), startsAt: cq.startsAt, deadline: cq.deadline };
  }
  phasePayload(extra = {}) {
    const base = {
      phase: this.phase, name: F.PHASES[this.phase] || '', round: this.round, total: this.order.length, plan: this.plan,
      until: this.phaseUntil, serverNow: now(), paused: this.paused, solo: this.solo, title: this.setTitle, className: this.settings.className || '', seed: this.seed,
      teamsOn: this.teamCount(), cq: this.cqPayload(), leaderboard: this.leaderboardVisible ? this.leaderboard(5) : null, teams: this.teamTable(), classGoals: this.classGoals(),
    };
    if (this.phase === 'reveal' && this.summary) base.summary = this.summary;
    if (['shoot', 'finalShoot'].includes(this.phase) && this.shoot) base.shoot = this.shootPayload();
    if (this.phase === 'score' && this.lastScore) base.score = this.lastScore;
    if (['finalIntro', 'finalShoot', 'finalShow'].includes(this.phase) && this.final) base.final = this.final;
    if (this.phase === 'results' || this.phase === 'ended') { base.results = this.results; base.final = this.final; }
    return { ...base, ...extra };
  }
  broadcastPhase(extra = {}) {
    const payload = this.phasePayload(extra);
    this.io.to(this.rid).emit('phase', payload);
    this.io.to(this.hostRoom).emit('phase', payload);
  }
  selfPayload(p) {
    const s = this.shoot && !this.shoot.closed ? this.shoot : null;
    return {
      id: p.id, name: p.name, look: p.look, team: p.team, knowledge: Math.round(p.knowledge), correct: p.correct, answered: p.answered, streak: p.streak, items: p.items,
      goals: p.goals, sport: Math.round(p.sport), ball: p.ball,
      answered_now: !!(this.cq && !this.cq.revealed && this.cq.answers.has(p.id)),
      shot_now: s ? s.shots.get(p.id) || null : null, serverNow: now(),
    };
  }
  sendSelf(p) { if (p.socketId) this.io.to(p.socketId).emit('self', this.selfPayload(p)); }
  broadcastSelves() { for (const p of this.players.values()) this.sendSelf(p); }
  rosterPayload() { return [...this.players.values()].map(p => ({ id: p.id, name: p.name, avatar: p.look.avatar, color: p.look.color, items: p.items, connected: p.connected, team: p.team })); }
  pushRoster() {
    if (this._rosterTimer) return; this._rosterTimer = setTimeout(() => { this._rosterTimer = null; this.io.to(this.hostRoom).emit('roster', this.rosterPayload()); }, 400);
  }
  hostState() {
    const s = this.shoot && !this.shoot.closed ? this.shoot : null;
    const players = [...this.players.values()].map(p => ({ id: p.id, name: p.name, avatar: p.look.avatar, color: p.look.color, items: p.items, connected: p.connected, team: p.team, knowledge: Math.round(p.knowledge), goals: p.goals,
      answered: !!(this.cq && !this.cq.revealed && this.cq.answers.has(p.id)), shot: !!(s && s.shots.has(p.id)) }));
    return {
      code: this.code, sessionId: this.sessionId, setTitle: this.setTitle, settings: this.settings, phase: this.phase, paused: this.paused, locked: this.locked,
      round: this.round, total: this.order.length, plan: this.plan, players, connectedCount: this.connectedPlayers().length,
      answeredCount: this.cq && !this.cq.revealed ? this.cq.answers.size : 0, shotCount: s ? s.shots.size : 0,
      leaderboard: this.leaderboard(10), leaderboardVisible: this.leaderboardVisible, classAccuracy: this.classAccuracy(), teamsOn: this.teamCount(), teams: this.teamTable(), classGoals: this.classGoals(), roundLog: this.roundLog,
      history: this.history, estimateSec: F.estimateSec(this.order.length, this.settings.answerSec || 25, this.shootSec()), seed: this.seed,
    };
  }
  pushState(immediate) {
    if (!immediate) { this._stateDirty = true; return; }
    this._stateDirty = false; this.io.to(this.hostRoom).emit('state', this.hostState());
  }
}

module.exports = { StadiumRoom };
