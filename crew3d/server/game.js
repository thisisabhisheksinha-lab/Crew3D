// Authoritative game logic for Crew3D. One Room instance per lobby code.
import { CONST } from '../shared/nav.js';

const MIN_PLAYERS = 2;
export const DEFAULT_SETTINGS = {
  impostors: 1, killCooldown: 25, speed: 1, tasks: 6,
  discuss: 15, vote: 45, emergencies: 1, confirmEjects: true, impostorVision: 1.5,
};
const LIMITS = {
  impostors: [1, 3], killCooldown: [10, 60], speed: [0.75, 1.5], tasks: [2, 12],
  discuss: [0, 60], vote: [15, 120], emergencies: [0, 3], impostorVision: [1, 2.5],
};
const SAB_COOLDOWN = 30000;
const SAB_CRIT_TIME = 45000;
const RESULT_TIME = 8000;
const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

export class Room {
  constructor(code, nav, map, onEmpty) {
    this.code = code; this.nav = nav; this.map = map; this.onEmpty = onEmpty;
    this.players = new Map(); this.nextId = 1; this.hostId = null;
    this.phase = 'lobby';
    this.settings = { ...DEFAULT_SETTINGS };
    this.bodies = []; this.sab = null; this.sabReadyAt = 0; this.meeting = null;
    this.created = Date.now();
    this.stationById = new Map(map.tasks.map((t) => [t.id, t]));
    this.ventById = new Map(map.vents.map((v) => [v.id, v]));
  }

  // ---------- helpers ----------
  send(p, obj) { if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(obj)); }
  broadcast(obj, filter) { for (const p of this.players.values()) if (!filter || filter(p)) this.send(p, obj); }
  get list() { return [...this.players.values()]; }
  pub(p) { return { id: p.id, name: p.name, color: p.color }; }
  spawnPos(i) { const s = this.map.spawns[i % this.map.spawns.length]; return s; }
  speed() { return CONST.BASE_SPEED * this.settings.speed; }
  aliveList() { return this.list.filter((p) => p.alive && !p.left); }

  // ---------- lobby ----------
  addPlayer(ws, name) {
    if (this.players.size >= CONST.MAX_PLAYERS) return { error: 'Room is full (12 players max).' };
    if (this.phase !== 'lobby') return { error: 'That game has already started.' };
    const used = new Set(this.list.map((p) => p.color));
    let color = 0; while (used.has(color) && color < CONST.COLORS.length - 1) color++;
    const id = this.nextId++;
    const sp = this.spawnPos(this.players.size);
    const p = {
      id, ws, name: cleanName(name) || `Crew${id}`, color, x: sp[0], z: sp[1], ry: 0, mv: false,
      alive: true, role: 'crew', tasks: [], lastPos: Date.now(), inVent: false, ventId: null,
      killReadyAt: 0, emergencies: 0, vote: undefined, left: false, hold: null, lastChat: 0, joined: Date.now(),
    };
    this.players.set(id, p);
    if (this.hostId == null) this.hostId = id;
    return { p };
  }

  lobbyMsg() {
    return { t: 'lobby', code: this.code, hostId: this.hostId, settings: this.settings, players: this.list.map((p) => this.pub(p)), phase: this.phase };
  }

  setColor(p, c) {
    if (this.phase !== 'lobby') return;
    c = c | 0; if (c < 0 || c >= CONST.COLORS.length) return;
    if (this.list.some((o) => o.id !== p.id && o.color === c)) return;
    p.color = c; this.broadcast(this.lobbyMsg());
  }

  setSetting(p, key, value) {
    if (p.id !== this.hostId || this.phase !== 'lobby') return;
    if (key === 'confirmEjects') this.settings.confirmEjects = !!value;
    else if (LIMITS[key]) {
      const v = Number(value); if (!Number.isFinite(v)) return;
      this.settings[key] = clamp(v, LIMITS[key][0], LIMITS[key][1]);
    } else return;
    this.broadcast(this.lobbyMsg());
  }

  start(p) {
    if (p.id !== this.hostId || this.phase !== 'lobby') return;
    const ps = this.list;
    if (ps.length < MIN_PLAYERS) return this.send(p, { t: 'err', msg: `Need at least ${MIN_PLAYERS} players to start.` });
    const maxImp = Math.max(1, Math.floor((ps.length - 1) / 2));
    const nImp = clamp(this.settings.impostors | 0, 1, maxImp);
    const order = shuffle([...ps]);
    order.forEach((q, i) => { q.role = i < nImp ? 'imp' : 'crew'; });
    const catalog = this.map.tasks;
    ps.forEach((q, i) => {
      const sp = this.spawnPos(i); q.x = sp[0]; q.z = sp[1]; q.alive = true; q.left = false; q.inVent = false; q.ventId = null;
      q.emergencies = this.settings.emergencies; q.vote = undefined; q.hold = null; q.lastPos = Date.now();
      q.killReadyAt = Date.now() + this.settings.killCooldown * 1000;
      const pick = shuffle([...catalog]).slice(0, Math.min(this.settings.tasks, catalog.length));
      q.tasks = pick.map((t) => ({ id: t.id, done: false }));
    });
    this.bodies = []; this.sab = null; this.sabReadyAt = Date.now() + 20000; this.meeting = null;
    this.phase = 'play';
    const imps = ps.filter((q) => q.role === 'imp').map((q) => q.id);
    for (const q of ps) {
      this.send(q, {
        t: 'start', role: q.role, impostors: q.role === 'imp' ? imps : [], nImp,
        tasks: q.tasks, killCooldown: this.settings.killCooldown, players: ps.map((o) => this.pub(o)),
        x: q.x, z: q.z, settings: this.settings,
      });
    }
  }

  playAgain(p) {
    if (p.id !== this.hostId || this.phase !== 'ended') return;
    this.phase = 'lobby'; this.bodies = []; this.sab = null; this.meeting = null;
    // drop players that left
    for (const q of [...this.players.values()]) if (q.left) this.players.delete(q.id);
    this.list.forEach((q, i) => { q.alive = true; q.role = 'crew'; q.tasks = []; q.inVent = false; const sp = this.spawnPos(i); q.x = sp[0]; q.z = sp[1]; q.lastPos = Date.now(); this.send(q, { t: 'tp', x: q.x, z: q.z }); });
    this.broadcast({ t: 'tolobby' });
    this.broadcast(this.lobbyMsg());
  }

  removePlayer(p) {
    p.ws = null;
    const lobbyLike = this.phase === 'lobby' || this.phase === 'ended';
    if (lobbyLike) this.players.delete(p.id);
    else { p.left = true; }
    const connected = this.list.filter((q) => !q.left && q.ws);
    if (connected.length === 0) { this.players.clear(); this.onEmpty && this.onEmpty(this); return; }
    if (this.hostId === p.id) this.hostId = connected[0].id;
    this.broadcast({ t: 'left', id: p.id });
    if (lobbyLike) { this.broadcast(this.lobbyMsg()); return; }
    const wasAlive = p.alive;
    p.alive = false; p.inVent = false;
    this.bodies = this.bodies.filter((b) => b.id !== p.id);
    if (this.phase === 'meeting' && this.meeting && this.meeting.sub === 'vote') this.checkAllVoted();
    if (wasAlive) this.checkWin();
  }

  // ---------- movement ----------
  onPos(p, m) {
    if (this.phase !== 'lobby' && this.phase !== 'play') return;
    if (p.inVent || p.left) return;
    let { x, z, ry, mv } = m;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const now = Date.now();
    const dt = Math.min(0.6, (now - p.lastPos) / 1000); p.lastPos = now;
    const maxd = this.speed() * dt * 1.6 + 0.5;
    const d = dist(x, z, p.x, p.z);
    const ghost = !p.alive;
    const ok = d <= maxd && (ghost ? this.nav.inBounds(x, z) : this.nav.walkable(x, z));
    if (!ok) { this.send(p, { t: 'tp', x: p.x, z: p.z }); return; }
    p.x = x; p.z = z; p.ry = Number.isFinite(ry) ? ry : p.ry; p.mv = !!mv;
  }

  visionRadius(p) {
    if (!p.alive || this.phase !== 'play') return Infinity;
    if (p.role === 'imp') return CONST.VIEW_CREW * this.settings.impostorVision;
    if (this.sab && this.sab.kind === 'lights') return CONST.VIEW_LIGHTS_OUT;
    return CONST.VIEW_CREW;
  }

  canSee(r, o) {
    if (o.id === r.id) return true;
    if (o.left) return false;
    if (this.phase === 'lobby') return true;
    if (!r.alive) return true; // ghosts see everything
    if (!o.alive) return false; // living can't see ghosts
    if (o.inVent) return false;
    const rad = this.visionRadius(r);
    if (dist(r.x, r.z, o.x, o.z) > rad) return false;
    return this.nav.losClear(r.x, r.z, o.x, o.z);
  }

  snapshot() {
    if (this.phase !== 'lobby' && this.phase !== 'play') return;
    const now = Date.now();
    const total = this.totalTasks();
    const prog = total ? this.doneTasks() / total : 0;
    const sab = this.sab ? { kind: this.sab.kind, left: Math.max(0, this.sab.until ? this.sab.until - now : 0), ok: this.sab.ok || null, holdA: this.holdValid('A'), holdB: this.holdValid('B') } : null;
    for (const r of this.players.values()) {
      if (r.left || !r.ws) continue;
      const ps = [];
      for (const o of this.players.values()) {
        if (!this.canSee(r, o)) continue;
        ps.push({ id: o.id, x: +o.x.toFixed(2), z: +o.z.toFixed(2), ry: +o.ry.toFixed(2), mv: o.mv ? 1 : 0, al: o.alive ? 1 : 0, v: o.inVent ? 1 : 0 });
      }
      const rad = this.visionRadius(r);
      const bodies = this.bodies.filter((b) => !r.alive || (dist(r.x, r.z, b.x, b.z) <= rad && this.nav.losClear(r.x, r.z, b.x, b.z))).map((b) => ({ id: b.id, x: b.x, z: b.z, c: b.color }));
      this.send(r, {
        t: 'snap', ps, bodies, prog, sab, vr: rad === Infinity ? 0 : rad,
        kcd: r.role === 'imp' ? Math.max(0, r.killReadyAt - now) : 0,
        scd: r.role === 'imp' ? Math.max(0, this.sabReadyAt - now) : 0,
        em: r.emergencies,
      });
    }
  }

  // ---------- tasks ----------
  totalTasks() { let n = 0; for (const p of this.players.values()) if (p.role === 'crew' && !p.left) n += p.tasks.length; return n; }
  doneTasks() { let n = 0; for (const p of this.players.values()) if (p.role === 'crew' && !p.left) n += p.tasks.filter((t) => t.done).length; return n; }

  onTask(p, id) {
    if (this.phase !== 'play' || p.left) return;
    const t = p.tasks.find((q) => q.id === id); if (!t || t.done) return;
    const st = this.stationById.get(id); if (!st) return;
    if (dist(p.x, p.z, st.pos[0], st.pos[1]) > CONST.USE_RANGE + 1.2) return;
    t.done = true;
    this.send(p, { t: 'taskok', id });
    if (p.role === 'crew') this.checkWin();
  }

  // ---------- combat ----------
  onKill(p, targetId) {
    if (this.phase !== 'play' || p.role !== 'imp' || !p.alive || p.inVent) return;
    if (Date.now() < p.killReadyAt) return;
    const v = this.players.get(targetId);
    if (!v || !v.alive || v.role === 'imp' || v.left || v.inVent) return;
    if (dist(p.x, p.z, v.x, v.z) > CONST.KILL_RANGE) return;
    v.alive = false; v.mv = false;
    this.bodies.push({ id: v.id, x: v.x, z: v.z, color: v.color });
    p.killReadyAt = Date.now() + this.settings.killCooldown * 1000;
    p.x = v.x; p.z = v.z; this.send(p, { t: 'tp', x: p.x, z: p.z });
    this.send(v, { t: 'dead', by: p.id });
    this.broadcast({ t: 'ev', k: 'kill', x: v.x, z: v.z }, (q) => q.alive && dist(q.x, q.z, v.x, v.z) < 14);
    this.checkWin();
  }

  // ---------- vents ----------
  onVent(p, id) {
    if (this.phase !== 'play' || p.role !== 'imp' || !p.alive) return;
    if (!p.inVent) {
      const v = this.ventById.get(id); if (!v) return;
      if (dist(p.x, p.z, v.pos[0], v.pos[1]) > CONST.USE_RANGE) return;
      p.inVent = true; p.ventId = id; p.x = v.pos[0]; p.z = v.pos[1]; p.mv = false;
      this.send(p, { t: 'vent', on: true, id, x: p.x, z: p.z });
      this.broadcast({ t: 'ev', k: 'vent', x: p.x, z: p.z }, (q) => q.id !== p.id && dist(q.x, q.z, p.x, p.z) < 12);
    } else if (id == null) {
      p.inVent = false; const v = this.ventById.get(p.ventId); p.ventId = null;
      this.send(p, { t: 'vent', on: false, x: p.x, z: p.z });
      this.broadcast({ t: 'ev', k: 'vent', x: v.pos[0], z: v.pos[1] }, (q) => q.id !== p.id && dist(q.x, q.z, v.pos[0], v.pos[1]) < 12);
    } else {
      const cur = this.ventById.get(p.ventId), nv = this.ventById.get(id);
      if (!nv || nv.group !== cur.group || nv.id === cur.id) return;
      p.ventId = id; p.x = nv.pos[0]; p.z = nv.pos[1];
      this.send(p, { t: 'vent', on: true, id, x: p.x, z: p.z });
    }
  }

  // ---------- sabotage ----------
  onSabotage(p, kind) {
    if (this.phase !== 'play' || p.role !== 'imp' || !p.alive) return;
    if (this.sab || Date.now() < this.sabReadyAt) return;
    if (!['lights', 'reactor', 'o2'].includes(kind)) return;
    if (kind === 'lights') this.sab = { kind, until: 0 };
    else this.sab = { kind, until: Date.now() + SAB_CRIT_TIME, ok: { A: false, B: false }, holds: {} };
    this.broadcast({ t: 'sab', kind, stations: this.stationsFor(kind) });
  }
  stationsFor(kind) {
    const s = this.map.sab;
    if (kind === 'lights') return { A: s.lights };
    if (kind === 'reactor') return { A: s.reactorA, B: s.reactorB };
    if (kind === 'o2') return { A: s.o2A, B: s.o2B };
    return {};
  }
  holdValid(st) {
    if (!this.sab || this.sab.kind !== 'reactor') return false;
    const h = this.sab.holds[st]; return !!h && h.until > Date.now();
  }
  endSab(by) {
    if (!this.sab) return;
    const kind = this.sab.kind; this.sab = null; this.sabReadyAt = Date.now() + SAB_COOLDOWN;
    this.broadcast({ t: 'sabend', kind, by });
  }
  onFix(p, k, s) {
    if (this.phase !== 'play' || !p.alive || !this.sab || this.sab.kind !== k) return;
    const st = this.stationsFor(k)[s || 'A']; if (!st) return;
    if (dist(p.x, p.z, st[0], st[1]) > CONST.USE_RANGE + 1.2) return;
    if (k === 'lights') return this.endSab(p.id);
    if (k === 'o2') { this.sab.ok[s] = true; if (this.sab.ok.A && this.sab.ok.B) this.endSab(p.id); }
  }
  onHold(p, k, s, on) {
    if (this.phase !== 'play' || !p.alive || !this.sab || this.sab.kind !== 'reactor' || k !== 'reactor') return;
    const st = this.stationsFor('reactor')[s]; if (!st) return;
    if (on && dist(p.x, p.z, st[0], st[1]) <= CONST.USE_RANGE + 1.2) this.sab.holds[s] = { by: p.id, until: Date.now() + 1200 };
    else if (!on) delete this.sab.holds[s];
  }

  // ---------- meetings ----------
  onReport(p) {
    if (this.phase !== 'play' || !p.alive || p.inVent) return;
    const body = this.bodies.find((b) => dist(p.x, p.z, b.x, b.z) <= CONST.REPORT_RANGE && this.nav.losClear(p.x, p.z, b.x, b.z));
    if (!body) return;
    this.startMeeting(p, body.id);
  }
  onButton(p) {
    if (this.phase !== 'play' || !p.alive || p.inVent || p.emergencies <= 0) return;
    if (this.sab && this.sab.kind !== 'lights') return;
    if (dist(p.x, p.z, this.map.button[0], this.map.button[1]) > CONST.BUTTON_RANGE + 1) return;
    p.emergencies--;
    this.startMeeting(p, null);
  }
  startMeeting(caller, bodyId) {
    const now = Date.now();
    this.phase = 'meeting';
    for (const p of this.players.values()) { p.vote = undefined; p.inVent = false; p.mv = false; }
    // pause sabotage timers
    if (this.sab && this.sab.until) this.sab.pausedLeft = this.sab.until - now;
    const m = this.meeting = {
      caller: caller.id, bodyId, sub: 'discuss', discussEnd: now + this.settings.discuss * 1000,
      voteEnd: now + (this.settings.discuss + this.settings.vote) * 1000, resultEnd: 0, result: null,
    };
    if (this.settings.discuss === 0) { m.sub = 'vote'; }
    this.broadcast({
      t: 'meeting', caller: caller.id, bodyId, sub: m.sub, discussEnd: m.discussEnd, voteEnd: m.voteEnd,
      players: this.list.filter((p) => !p.left).map((p) => ({ ...this.pub(p), alive: p.alive })),
      now,
    });
  }
  onVote(p, target) {
    if (this.phase !== 'meeting' || !this.meeting || this.meeting.sub !== 'vote' || !p.alive) return;
    if (p.vote !== undefined) return;
    if (target !== 'skip') { const t = this.players.get(target); if (!t || !t.alive) return; }
    p.vote = target;
    this.broadcast({ t: 'voted', id: p.id });
    this.checkAllVoted();
  }
  checkAllVoted() {
    if (!this.meeting || this.meeting.sub !== 'vote') return;
    if (this.aliveList().every((q) => q.vote !== undefined)) this.finishVote();
  }
  onChat(p, text) {
    if (this.phase !== 'meeting' && this.phase !== 'lobby' && this.phase !== 'ended') return;
    const now = Date.now(); if (now - p.lastChat < 700) return; p.lastChat = now;
    text = String(text || '').replace(/[\u0000-\u001f]/g, '').slice(0, 160).trim(); if (!text) return;
    if (this.meeting && this.meeting.sub === 'result') return;
    const msg = { t: 'chat', id: p.id, name: p.name, color: p.color, text, ghost: this.phase === 'meeting' && !p.alive };
    this.broadcast(msg, (q) => !msg.ghost || !q.alive);
  }
  finishVote() {
    const m = this.meeting; const tally = {}; let skips = 0; const votes = [];
    for (const p of this.aliveList()) {
      if (p.vote === undefined || p.vote === 'skip') { skips++; votes.push({ voter: p.id, target: 'skip' }); continue; }
      tally[p.vote] = (tally[p.vote] || 0) + 1; votes.push({ voter: p.id, target: p.vote });
    }
    let best = 0, ejected = null, tie = false;
    for (const [id, n] of Object.entries(tally)) { if (n > best) { best = n; ejected = +id; tie = false; } else if (n === best) tie = true; }
    if (tie || best <= skips) ejected = null;
    const ej = ejected != null ? this.players.get(ejected) : null;
    m.sub = 'result'; m.resultEnd = Date.now() + RESULT_TIME; m.result = { ejected };
    this.broadcast({
      t: 'result', ejected, name: ej ? ej.name : null, color: ej ? ej.color : null,
      impostor: ej && this.settings.confirmEjects ? ej.role === 'imp' : null,
      votes, tie: tie && ejected == null, impLeft: undefined, resultEnd: m.resultEnd,
    });
  }
  endMeeting() {
    const m = this.meeting; const ej = m.result && m.result.ejected != null ? this.players.get(m.result.ejected) : null;
    if (ej) { ej.alive = false; }
    this.meeting = null;
    if (this.checkWin()) return;
    this.phase = 'play';
    const now = Date.now();
    this.bodies = [];
    const alive = this.aliveList();
    alive.forEach((p, i) => { const sp = this.spawnPos(i); p.x = sp[0]; p.z = sp[1]; p.lastPos = now; p.mv = false; this.send(p, { t: 'tp', x: p.x, z: p.z }); });
    for (const p of this.players.values()) if (p.role === 'imp') p.killReadyAt = now + this.settings.killCooldown * 1000;
    if (this.sab && this.sab.pausedLeft != null) { this.sab.until = now + this.sab.pausedLeft; delete this.sab.pausedLeft; }
    this.sabReadyAt = Math.max(this.sabReadyAt, now + 15000);
    this.broadcast({ t: 'resume' });
  }

  // ---------- win conditions ----------
  checkWin() {
    if (this.phase === 'ended' || this.phase === 'lobby') return false;
    const crewAlive = this.list.filter((p) => p.alive && p.role === 'crew' && !p.left).length;
    const impAlive = this.list.filter((p) => p.alive && p.role === 'imp' && !p.left).length;
    const total = this.totalTasks();
    if (impAlive === 0) return this.endGame('crew', 'All impostors were eliminated');
    if (impAlive >= crewAlive) return this.endGame('imp', 'The impostors outnumber the crew');
    if (total > 0 && this.doneTasks() >= total) return this.endGame('crew', 'All tasks were completed');
    return false;
  }
  endGame(winner, reason) {
    this.phase = 'ended'; this.meeting = null; this.sab = null;
    this.broadcast({ t: 'end', winner, reason, roles: this.list.map((p) => ({ id: p.id, name: p.name, color: p.color, role: p.role, alive: p.alive })) });
    return true;
  }

  // ---------- tick ----------
  tick() {
    const now = Date.now();
    if (this.phase === 'play' && this.sab) {
      if (this.sab.kind === 'reactor') {
        if (this.holdValid('A') && this.holdValid('B')) this.endSab(null);
      }
      if (this.sab && this.sab.until && now >= this.sab.until) {
        this.endGame('imp', this.sab.kind === 'reactor' ? 'The reactor melted down' : 'The crew ran out of oxygen');
      }
    }
    if (this.phase === 'meeting' && this.meeting) {
      const m = this.meeting;
      if (m.sub === 'discuss' && now >= m.discussEnd) { m.sub = 'vote'; this.broadcast({ t: 'msub', sub: 'vote', voteEnd: m.voteEnd }); }
      else if (m.sub === 'vote' && now >= m.voteEnd) this.finishVote();
      else if (m.sub === 'result' && now >= m.resultEnd) this.endMeeting();
    }
  }

  // ---------- webrtc voice signalling ----------
  relay(p, to, data) {
    const q = this.players.get(to); if (q && q.ws) this.send(q, { t: 'rtc', from: p.id, data });
  }
}

function cleanName(n) { return String(n || '').replace(/[^\p{L}\p{N} _\-.!]/gu, '').trim().slice(0, 12); }
