// Authoritative game logic for Crew3D. One Room instance per lobby code.
import { CONST } from '../shared/nav.js';
import { randomBytes } from 'node:crypto';
import { buildTasks, pickCommon } from './jobs.js';

const MIN_PLAYERS = 3;
export const DEFAULT_SETTINGS = {
  maxPlayers: 12, impostors: 1, killCooldown: 25, speed: 1, tasks: 6,
  discuss: 15, vote: 45, emergencies: 1, confirmEjects: true,
  crewVision: 1, killRange: 2.8, taskBar: 0, map: 'skeld',
};
const IMP_VISION = 1.5;
const CREW_ROLES = ['engineer', 'scientist', 'guardian', 'detective', 'tracker', 'noisemaker'];
const IMP_ROLES = ['shapeshifter', 'phantom', 'cleaner'];
const LIMITS = {
  maxPlayers: [3, 12], impostors: [1, 3], killCooldown: [10, 60], speed: [0.75, 1.5], tasks: [2, 12],
  discuss: [0, 60], vote: [15, 120], emergencies: [0, 3],
  crewVision: [0.5, 1.5], killRange: [1.5, 4.5], taskBar: [0, 2],
};
const INT_KEYS = new Set(['maxPlayers', 'impostors', 'killCooldown', 'tasks', 'discuss', 'vote', 'emergencies', 'taskBar']);
const ENG_VENTS = 2, ENG_VENT_TIME = 25000, SCI_SCANS = 2, GUARD_SHIELDS = 1, SHIELD_TIME = 12000, DET_CD = 8000, NEAR_R = 10;
const SHIFT_TIME = 25000, SHIFT_CD = 30000, PHANTOM_TIME = 8000, PHANTOM_CD = 30000, CLEAN_CD = 25000, TRACK_TIME = 25000, TRACK_USES = 2, TRACK_R = 10, ALERT_MS = 10000;
const SAB_COOLDOWN = 30000;
const SAB_CRIT_TIME = 45000;
const RESULT_TIME = 8000;
const DOOR_TIME = 10000, DOOR_CD = 25000, DISC_GRACE = 90000;
const token = () => randomBytes(12).toString('hex');
const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
// A spot in the open near a vent (so players never pop out flush against / inside a wall)
function clearanceOf(nav, x, z, cap = 1.8) {
  for (let r = 0.2; r <= cap; r += 0.2) for (let a = 0; a < 360; a += 15) { const t = a * Math.PI / 180; if (!nav.walkable(x + r * Math.cos(t), z + r * Math.sin(t))) return r; }
  return cap;
}
function safeStand(nav, pos) {
  const [x, z] = pos; let best = [x, z], bc = clearanceOf(nav, x, z);
  if (bc >= 1.5) return best;
  for (let r = 0.3; r <= 1.6; r += 0.3) for (let a = 0; a < 360; a += 20) {
    const t = a * Math.PI / 180, px = x + r * Math.cos(t), pz = z + r * Math.sin(t);
    if (!nav.walkable(px, pz)) continue; const c = clearanceOf(nav, px, pz);
    if (c > bc + 0.05) { bc = c; best = [px, pz]; }
  }
  return best;
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

export class Room {
  constructor(code, maps, onEmpty) {
    this.code = code; this.maps = maps; this.mapId = 'skeld'; this.onEmpty = onEmpty;
    this.public = false; this.banned = new Set(); this.doorUntil = new Map(); this.doorReady = new Map(); this.emptySince = 0;
    this.players = new Map(); this.nextId = 1; this.hostId = null;
    this.phase = 'lobby';
    this.settings = { ...DEFAULT_SETTINGS };
    this.bodies = []; this.sab = null; this.sabReadyAt = 0; this.meeting = null;
    this.created = Date.now();
    this.useMap('skeld');
  }
  // switch the room to one of the loaded maps (lobby only)
  useMap(id) {
    const m = this.maps[id]; if (!m) return;
    this.mapId = id; this.nav = m.nav.fork(); this.map = m.data;
    this.doorsById = new Map(this.map.doors.map((d) => [d.id, d]));
    this.stationById = new Map(this.map.tasks.map((t) => [t.id, t]));
    this.ventById = new Map(this.map.vents.map((v) => [v.id, v]));
    for (const v of this.map.vents) if (!v.stand) v.stand = safeStand(m.nav, v.pos);
    this.portals = this.map.portals || [];
    this.doorUntil = new Map(); this.doorReady = new Map();
    for (const p of this.players.values()) { const sp = this.spawnPos(0); p.x = sp[0]; p.z = sp[1]; p.lastPos = Date.now(); p.budget = 1; }
  }
  // name of the room containing (x,z), or null
  roomAt(x, z) {
    const rr = this.map.roomRects;
    if (rr) { for (const [k, rs] of Object.entries(rr)) for (const r of rs) if (x >= r[0] && x <= r[1] && z >= r[2] && z <= r[3]) return k; return null; }
    let best = null, bd = 1e9; for (const [k, pos] of Object.entries(this.map.rooms)) { const d = dist(x, z, pos[0], pos[1]); if (d < bd) { bd = d; best = k; } }
    return bd <= this.map.roomSpread ? best : null;
  }
  // stairs / ladders / hatches: step on a pad and arrive on the other deck
  onPortal(p, id) {
    if (p.inVent || p.left || (this.phase !== 'play' && this.phase !== 'lobby')) return;
    const now = Date.now(); if (now < (p.portalAt || 0)) return;
    const po = this.portals.find((q) => q.id === id); if (!po) return;
    for (let i = 0; i < 2; i++) {
      const e = po.ends[i];
      if (dist(p.x, p.z, e.pos[0], e.pos[1]) <= 1.7) {
        const to = po.ends[i].arrive;   // arrive = destination when stepping on this pad
        p.x = to[0]; p.z = to[1]; p.lastPos = now; p.budget = 1; p.mv = false; p.portalAt = now + 900;
        this.send(p, { t: 'tp', x: p.x, z: p.z, fade: 1 }); return;
      }
    }
  }

  // ---------- helpers ----------
  send(p, obj) { if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(obj)); }
  broadcast(obj, filter) { for (const p of this.players.values()) if (!filter || filter(p)) this.send(p, obj); }
  get list() { return [...this.players.values()]; }
  pub(p) { return { id: p.id, name: p.name, color: p.color, hat: p.hat, pet: p.pet }; }
  spawnPos(i) { const s = this.map.spawns[i % this.map.spawns.length]; return s; }
  speed() { return CONST.BASE_SPEED * this.settings.speed; }
  aliveList() { return this.list.filter((p) => p.alive && !p.left); }

  // ---------- practice mode (solo with bots) ----------
  setupPractice(want) {
    this.practice = true; this.practiceRole = ['crew', 'imp'].includes(want) ? want : 'random';
    this.settings.public = false; this.settings.maxPlayers = 12;
    const names = ['Bot Sky', 'Bot Pine', 'Bot Rust', 'Bot Moss'];
    for (const nm of names) {
      const stub = { readyState: 3, send() {}, close() {}, bot: true };
      const r = this.addPlayer(stub, nm, null); if (r.p) { r.p.bot = true; r.p.tgt = null; r.p.stuckAt = 0; r.p.hat = (Math.random() * 3) | 0; }
    }
  }
  botTick(now, dt) {
    const pts = [...Object.values(this.map.rooms), ...this.map.tasks.map((t) => t.pos)];
    for (const p of this.players.values()) {
      if (!p.bot || !p.alive || p.left) continue;
      if (p.waitUntil && now < p.waitUntil) { p.mv = false; continue; }
      if (!p.tgt || Math.hypot(p.tgt[0] - p.x, p.tgt[1] - p.z) < 1.2 || now - p.tgtAt > 9000) {
        const near = pts.filter((q) => Math.abs(q[1] - p.z) < 12); const pl = near.length ? near : pts; p.tgt = this.nav.nearestWalkable(...pl[(Math.random() * pl.length) | 0]); p.tgtAt = now;
        if (Math.random() < 0.4) p.waitUntil = now + 1500 + Math.random() * 3500; p.lastX = p.x; p.lastZ = p.z; p.stuckAt = now; continue;
      }
      const dx = p.tgt[0] - p.x, dz = p.tgt[1] - p.z, l = Math.hypot(dx, dz) || 1, step = this.speed() * 0.8 * dt;
      const [nx, nz] = this.nav.move(p.x, p.z, (dx / l) * step, (dz / l) * step);
      p.mv = Math.hypot(nx - p.x, nz - p.z) > step * 0.3; p.x = nx; p.z = nz; p.ry = Math.atan2(dx, dz);
      if (now - p.stuckAt > 1500) { if (Math.hypot(p.x - p.lastX, p.z - p.lastZ) < 0.8) p.tgt = null; p.lastX = p.x; p.lastZ = p.z; p.stuckAt = now; }
    }
  }

  // ---------- lobby ----------
  addPlayer(ws, name, ip) {
    if (ip && this.banned.has(ip)) return { error: 'You were removed from this room by the host.' };
    if (this.list.filter((q) => !q.left).length >= this.settings.maxPlayers) return { error: `Room is full (${this.settings.maxPlayers} players max).` };
    if (this.phase !== 'lobby') return { error: 'That game has already started.' };
    const used = new Set(this.list.map((p) => p.color));
    let color = 0; while (used.has(color) && color < CONST.COLORS.length - 1) color++;
    const id = this.nextId++;
    const sp = this.spawnPos(this.players.size);
    const p = {
      id, ws, name: cleanName(name) || `Crew${id}`, color, x: sp[0], z: sp[1], ry: 0, mv: false,
      alive: true, role: 'crew', tasks: [], lastPos: Date.now(), inVent: false, ventId: null,
      killReadyAt: 0, emergencies: 0, vote: undefined, left: false, hold: null, lastChat: 0, joined: Date.now(),
      token: token(), ip, hat: 0, pet: 0, cams: false, discAt: 0,
      sub: null, uses: 0, abilityAt: 0, shieldUntil: 0, ventUntil: 0, budget: 1, disguise: null, disguiseUntil: 0, cloakUntil: 0, trackId: null, trackUntil: 0,
    };
    this.players.set(id, p);
    if (this.hostId == null) this.hostId = id;
    return { p };
  }

  lobbyMsg() {
    return { t: 'lobby', code: this.code, hostId: this.hostId, settings: this.settings, public: this.public, players: this.list.map((p) => this.pub(p)), phase: this.phase };
  }

  setColor(p, c) {
    if (this.phase !== 'lobby') return;
    c = c | 0; if (c < 0 || c >= CONST.COLORS.length) return;
    if (this.list.some((o) => o.id !== p.id && o.color === c)) return;
    p.color = c; this.broadcast(this.lobbyMsg());
  }

  applySettings(obj) { if (obj && typeof obj === 'object') for (const [k, v] of Object.entries(obj)) this.setKey(k, v); }
  setKey(key, value) {
    if (key === 'confirmEjects') this.settings.confirmEjects = !!value;
    else if (key === 'public') this.public = !!value;
    else if (key === 'map') { if (this.maps[value] && this.phase === 'lobby') { this.useMap(value); this.settings.map = value; } }
    else if (Object.hasOwn(LIMITS, key)) { let v = Number(value); if (Number.isFinite(v)) { if (INT_KEYS.has(key)) v = Math.round(v); this.settings[key] = clamp(v, LIMITS[key][0], LIMITS[key][1]); } }
  }
  setCosmetic(p, hat, pet) {
    if (this.phase !== 'lobby') return;
    hat = hat | 0; pet = pet | 0;
    if (hat >= 0 && hat < CONST.HATS.length) p.hat = hat;
    if (pet >= 0 && pet < CONST.PETS.length) p.pet = pet;
    this.broadcast(this.lobbyMsg());
  }
  kick(p, id) {
    if (p.id !== this.hostId || this.phase !== 'lobby' || id === p.id) return;
    const q = this.players.get(id); if (!q) return;
    if (q.ip) this.banned.add(q.ip);
    this.send(q, { t: 'kicked' }); const ws = q.ws; this.removePlayer(q); try { ws && ws.close(); } catch {}
  }
  setSetting(p, key, value) {
    if (p.id !== this.hostId || this.phase !== 'lobby') return;
    if (key === 'confirmEjects') this.settings.confirmEjects = !!value;
    else if (key === 'public') this.public = !!value;
    else if (key === 'map') { if (!this.maps[value]) return; this.useMap(value); this.settings.map = value; for (const q of this.players.values()) this.send(q, { t: 'tp', x: q.x, z: q.z }); this.broadcast({ t: 'mapchg', map: value }); }
    else if (Object.hasOwn(LIMITS, key)) {
      let v = Number(value); if (!Number.isFinite(v)) return;
      if (INT_KEYS.has(key)) v = Math.round(v);
      this.settings[key] = clamp(v, LIMITS[key][0], LIMITS[key][1]);
    } else return;
    this.broadcast(this.lobbyMsg());
  }

  start(p) {
    if (p.id !== this.hostId || this.phase !== 'lobby') return;
    for (const q of [...this.players.values()]) if (q.left || !q.ws) this.players.delete(q.id);
    const ps = this.list;
    if (ps.length < MIN_PLAYERS) return this.send(p, { t: 'err', msg: `Need at least ${MIN_PLAYERS} players to start.` });
    const maxImp = Math.max(1, Math.floor((ps.length - 1) / 2));
    const nImp = clamp(this.settings.impostors | 0, 1, maxImp);
    const order = shuffle([...ps]);
    order.forEach((q, i) => { q.role = i < nImp ? 'imp' : 'crew'; q.sub = null; });
    // Random roles: every crewmate gets a crew role and every impostor gets an impostor role.
    // Roles are dealt like cards (no repeats until the whole set has been used).
    if (this.practice && this.practiceRole !== 'random' && p.role !== this.practiceRole) {
      const o = order.find((q) => q.bot && q.role === this.practiceRole);
      if (o) { [p.role, o.role] = [o.role, p.role]; }
    }
    const crewOrder = order.filter((q) => q.role === 'crew');
    let deck = [];
    for (const q of crewOrder) { if (!deck.length) deck = shuffle([...CREW_ROLES]); q.sub = deck.pop(); }
    const impOrder = order.filter((q) => q.role === 'imp');
    let ideck = [];
    for (const q of impOrder) { if (!ideck.length) ideck = shuffle([...IMP_ROLES]); q.sub = ideck.pop(); }
    const common = pickCommon(1, this.map);
    ps.forEach((q, i) => {
      const sp = this.spawnPos(i); q.x = sp[0]; q.z = sp[1]; q.alive = true; q.left = false; q.inVent = false; q.ventId = null;
      q.emergencies = this.settings.emergencies; q.vote = undefined; q.hold = null; q.lastPos = Date.now();
      q.killReadyAt = Date.now() + this.settings.killCooldown * 1000;
      q.shieldUntil = 0; q.ventUntil = 0; q.abilityAt = 0; q.budget = 1; q.disguise = null; q.disguiseUntil = 0; q.cloakUntil = 0; q.trackId = null; q.trackUntil = 0; this.refill(q);
      q.tasks = buildTasks(this.map, this.settings.tasks, common); q.visUntil = 0; this.shownProg = 0;
    });
    this.bodies = []; this.sab = null; this.sabReadyAt = Date.now() + 20000; this.meeting = null;
    this.openAllDoors(false); for (const d of this.map.doors) this.doorReady.set(d.room, Date.now() + 20000);
    for (const q of ps) { q.cams = false; q.discAt = 0; }
    this.phase = 'play';
    const imps = ps.filter((q) => q.role === 'imp').map((q) => q.id);
    for (const q of ps) {
      this.send(q, {
        t: 'start', role: q.role, sub: q.sub, uses: q.uses, impostors: q.role === 'imp' ? imps : [], nImp,
        tasks: q.tasks, killCooldown: this.settings.killCooldown, players: ps.map((o) => this.pub(o)),
        x: q.x, z: q.z, settings: this.settings, hostId: this.hostId,
      });
    }
  }

  playAgain(p) {
    if (p.id !== this.hostId || this.phase !== 'ended') return;
    this.phase = 'lobby'; this.bodies = []; this.sab = null; this.meeting = null;
    // drop players that left
    for (const q of [...this.players.values()]) if (q.left || !q.ws) this.players.delete(q.id);
    this.ensureHost();
    this.list.forEach((q, i) => { q.alive = true; q.role = 'crew'; q.sub = null; q.shieldUntil = 0; q.budget = 1; q.disguise = null; q.cloakUntil = 0; q.trackId = null; q.tasks = []; q.inVent = false; const sp = this.spawnPos(i); q.x = sp[0]; q.z = sp[1]; q.lastPos = Date.now(); this.send(q, { t: 'tp', x: q.x, z: q.z }); });
    this.broadcast({ t: 'tolobby' });
    this.broadcast(this.lobbyMsg());
  }

  removePlayer(p) {   // socket closed or kicked
    p.ws = null;
    const lobbyLike = this.phase === 'lobby' || this.phase === 'ended';
    if (lobbyLike) this.players.delete(p.id);
    else { p.discAt = Date.now(); p.mv = false; p.cams = false; }
    const connected = this.list.filter((q) => !q.left && q.ws);
    this.ensureHost();
    if (!connected.length) { if (lobbyLike) { this.players.clear(); this.onEmpty && this.onEmpty(this); } return; }
    if (lobbyLike) { this.broadcast({ t: 'left', id: p.id }); this.broadcast(this.lobbyMsg()); return; }
    this.broadcast({ t: 'disc', id: p.id });
    if (this.phase === 'meeting' && this.meeting && this.meeting.sub === 'vote') this.checkAllVoted();
  }
  ensureHost() {
    const h = this.players.get(this.hostId);
    if (h && !h.left && h.ws) return;
    const c = this.list.find((q) => !q.left && q.ws);
    if (c) { this.hostId = c.id; if (this.phase === 'lobby' || this.phase === 'ended') this.broadcast(this.lobbyMsg()); }
  }
  refill(p) {
    p.uses = p.sub === 'engineer' ? ENG_VENTS : p.sub === 'scientist' ? SCI_SCANS : p.sub === 'guardian' ? GUARD_SHIELDS : p.sub === 'tracker' ? TRACK_USES : 0;
  }
  forceLeave(p) {      // gave up reconnecting
    if (p.left) return;
    if (this.phase === 'lobby' || this.phase === 'ended') { this.players.delete(p.id); this.broadcast({ t: 'left', id: p.id }); this.ensureHost(); return; }
    p.left = true; p.ws = null; p.alive = false; p.inVent = false;
    this.bodies = this.bodies.filter((b) => b.id !== p.id);
    this.broadcast({ t: 'left', id: p.id });
    this.ensureHost();
    if (this.phase === 'meeting' && this.meeting && this.meeting.sub === 'vote') this.checkAllVoted();
    this.checkWin();
  }
  rejoin(p, ws) {
    p.ws = ws; p.discAt = 0; p.lastPos = Date.now(); this.emptySince = 0; p.budget = 1;
    if (p.inVent) { p.inVent = false; const v = this.ventById.get(p.ventId); p.ventId = null; if (v) { const nx = v.stand && this.nav.walkable(v.stand[0], v.stand[1]) ? v.stand : v.pos; p.x = nx[0]; p.z = nx[1]; } }
    this.ensureHost();
    const m = this.meeting;
    this.send(p, {
      t: 'rejoined', id: p.id, code: this.code, phase: this.phase, hostId: this.hostId, settings: this.settings, role: p.role, sub: p.sub, uses: p.uses,
      impostors: p.role === 'imp' ? this.list.filter((q) => q.role === 'imp').map((q) => q.id) : [], tasks: p.tasks,
      players: this.list.filter((q) => !q.left).map((q) => ({ ...this.pub(q), alive: q.alive })), x: p.x, z: p.z, alive: p.alive,
      doors: [...this.doorUntil.keys()], sab: this.sab ? { kind: this.sab.kind, stations: this.stationsFor(this.sab.kind) } : null,
      meeting: m ? { caller: m.caller, bodyId: m.bodyId, sub: m.sub, discussEnd: m.discussEnd, voteEnd: m.voteEnd, resultEnd: m.resultEnd, voted: this.list.filter((q) => q.vote !== undefined).map((q) => q.id), now: Date.now() } : null,
    });
    if (this.phase === 'ended' && this.lastEnd) this.send(p, { ...this.lastEnd, hostId: this.hostId });
    this.broadcast({ t: 'peerback', id: p.id }, (q) => q.id !== p.id);
  }

  // ---------- movement ----------
  onPos(p, m) {
    if (this.phase !== 'lobby' && this.phase !== 'play') return;
    if (p.inVent || p.left) return;
    if (p.cams) p.cams = false;
    let { x, z, ry, mv } = m;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    const now = Date.now();
    const dt = Math.min(0.6, (now - p.lastPos) / 1000); p.lastPos = now;
    // movement budget refills with time, so a burst of messages cannot beat the speed limit
    p.budget = Math.min(1.2, (p.budget ?? 1) + this.speed() * dt * 1.5);
    const d = dist(x, z, p.x, p.z);
    const ghost = !p.alive;
    const ok = d <= p.budget && (ghost ? this.nav.inBounds(x, z) : this.nav.walkable(x, z));
    if (!ok) { this.send(p, { t: 'tp', x: p.x, z: p.z }); return; }
    p.budget -= d;
    p.x = x; p.z = z; p.ry = Number.isFinite(ry) ? ry : p.ry; p.mv = !!mv;
  }

  visionRadius(p) {
    if (!p.alive || this.phase !== 'play') return Infinity;
    const cv = CONST.VIEW_CREW * (this.settings.crewVision || 1);
    if (p.role === 'imp') return cv * IMP_VISION;
    if (this.sab && this.sab.kind === 'lights') return Math.min(CONST.VIEW_LIGHTS_OUT, cv);
    return cv;
  }

  canSee(r, o) {
    if (o.id === r.id) return true;
    if (o.left) return false;
    if (this.phase === 'lobby') return true;
    if (!r.alive) return true; // ghosts see everything
    if (!o.alive) return false; // living can't see ghosts
    if (o.inVent) return false;
    if (o.cloakUntil > Date.now() && r.role !== 'imp') return false;   // phantom
    const rad = this.visionRadius(r);
    if (dist(r.x, r.z, o.x, o.z) <= rad && this.nav.losClear(r.x, r.z, o.x, o.z)) return true;
    return r.cams && this.camSees(o.x, o.z);
  }

  trackInfo(r, now) {
    if (!r.trackId || r.trackUntil <= now || !r.alive) return 0;
    const t = this.players.get(r.trackId); if (!t || t.left || !t.alive) return 0;
    if (t.inVent) return { lost: 1, left: r.trackUntil - now };
    return { x: +t.x.toFixed(1), z: +t.z.toFixed(1), c: t.disguise != null && t.disguiseUntil > now ? (this.players.get(t.disguise) || t).color : t.color, left: r.trackUntil - now };
  }
  shownColor(q) { const now = Date.now(); return q.disguise != null && q.disguiseUntil > now ? (this.players.get(q.disguise) || q).color : q.color; }
  camSees(x, z) { for (const c of this.map.cams) if (dist(c.pos[0], c.pos[1], x, z) <= CONST.CAM_RADIUS && this.nav.losClear(c.pos[0], c.pos[1], x, z)) return true; return false; }
  snapshot() {
    if (this.phase !== 'lobby' && this.phase !== 'play') return;
    const now = Date.now();
    const total = this.totalTasks();
    const live = total ? this.doneTasks() / total : 0;
    const tb = this.settings.taskBar | 0; if (tb === 0 || this.shownProg == null) this.shownProg = live;
    const prog = tb === 2 ? -1 : tb === 1 ? this.shownProg : live;
    const sab = this.sab ? { kind: this.sab.kind, left: Math.max(0, this.sab.until ? this.sab.until - now : 0), ok: this.sab.ok || null, holdA: this.holdValid('A'), holdB: this.holdValid('B') } : null;
    for (const r of this.players.values()) {
      if (r.left || !r.ws) continue;
      const ps = [];
      for (const o of this.players.values()) {
        if (!this.canSee(r, o)) continue;
        ps.push({ id: o.id, x: +o.x.toFixed(2), z: +o.z.toFixed(2), ry: +o.ry.toFixed(2), mv: o.mv ? 1 : 0, al: o.alive ? 1 : 0, v: o.inVent ? 1 : 0, ...(o.visUntil > now ? { vt: 1 } : {}), ...(o.shieldUntil > now && (r.id === o.id || !r.alive) ? { sh: 1 } : {}), ...(o.disguise != null && o.disguiseUntil > now ? { as: o.disguise } : {}), ...(o.cloakUntil > now && (r.id === o.id || r.role === 'imp' || !r.alive) ? { cl: 1 } : {}) });
      }
      const rad = this.visionRadius(r);
      const bodies = this.bodies.filter((b) => !r.alive || (dist(r.x, r.z, b.x, b.z) <= rad && this.nav.losClear(r.x, r.z, b.x, b.z)) || (r.cams && this.camSees(b.x, b.z))).map((b) => ({ id: b.id, x: b.x, z: b.z, c: b.color }));
      this.send(r, {
        t: 'snap', ps, bodies, prog, sab, vr: rad === Infinity ? 0 : rad,
        kcd: r.role === 'imp' ? Math.max(0, r.killReadyAt - now) : 0,
        scd: r.role === 'imp' ? Math.max(0, this.sabReadyAt - now) : 0,
        u: r.uses, acd: r.sub ? Math.max(0, r.abilityAt - now) : 0, ad: Math.max(0, (r.disguise != null ? r.disguiseUntil : r.cloakUntil) - now), tr: this.trackInfo(r, now), vl: r.inVent && r.role !== 'imp' ? Math.max(0, r.ventUntil - now) : 0,
        em: r.emergencies, dc: this.doorUntil.size ? [...this.doorUntil.keys()] : 0,
      });
    }
  }

  // ---------- tasks ----------
  totalTasks() { let n = 0; for (const p of this.players.values()) if (p.role === 'crew' && !p.left) n += p.tasks.reduce((a, t) => a + t.steps.length, 0); return n; }
  doneTasks() { let n = 0; for (const p of this.players.values()) if (p.role === 'crew' && !p.left) n += p.tasks.reduce((a, t) => a + (t.done ? t.steps.length : t.step), 0); return n; }
  onVisual(p, on) { if (this.phase === 'play' && p.role === 'crew' && p.alive && !p.left) p.visUntil = on ? Date.now() + 1800 : 0; }

  onTask(p, id) {
    if (this.phase !== 'play' || p.left || p.inVent) return;
    const st = this.stationById.get(id); if (!st) return;
    if (dist(p.x, p.z, st.pos[0], st.pos[1]) > CONST.USE_RANGE + 1.2) return;
    const t = p.tasks.find((q) => !q.done && q.steps[q.step].st === id); if (!t) return;
    t.step++; if (t.step >= t.steps.length) t.done = true; p.visUntil = 0;
    this.send(p, { t: 'taskok', uid: t.uid, step: t.step, done: t.done });
    if (p.role === 'crew') this.checkWin();
  }

  // ---------- combat ----------
  onKill(p, targetId) {
    if (this.phase !== 'play' || p.role !== 'imp' || !p.alive || p.inVent) return;
    if (Date.now() < p.killReadyAt) return;
    const v = this.players.get(targetId);
    if (!v || !v.alive || v.role === 'imp' || v.left || v.inVent) return;
    if (dist(p.x, p.z, v.x, v.z) > (this.settings.killRange || CONST.KILL_RANGE)) return;
    const now = Date.now();
    if (v.shieldUntil > now) {   // guardian angel shield absorbs the kill
      v.shieldUntil = 0; p.killReadyAt = now + 5000;
      this.send(p, { t: 'blocked' }); this.send(v, { t: 'saved' });
      for (const g of this.players.values()) if (g.sub === 'guardian' && !g.alive && g.ws) this.send(g, { t: 'saved', by: v.id });
      return;
    }
    v.alive = false; v.mv = false;
    const near = this.list.filter((q) => q.alive && !q.left && q.id !== v.id && dist(q.x, q.z, v.x, v.z) <= NEAR_R).map((q) => this.shownColor(q));
    this.bodies.push({ id: v.id, x: v.x, z: v.z, color: v.color, at: now, near });
    if (v.sub === 'noisemaker') this.broadcast({ t: 'alert', x: v.x, z: v.z, ms: ALERT_MS });
    if (p.cloakUntil) p.cloakUntil = 0;   // attacking breaks the cloak
    p.killReadyAt = Date.now() + this.settings.killCooldown * 1000;
    p.x = v.x; p.z = v.z; this.send(p, { t: 'tp', x: p.x, z: p.z });
    this.send(v, { t: 'dead', by: p.id });
    this.broadcast({ t: 'ev', k: 'kill', x: v.x, z: v.z }, (q) => q.alive && dist(q.x, q.z, v.x, v.z) < 14);
    this.checkWin();
  }

  // ---------- vents ----------
  onVent(p, id) {
    if (this.phase !== 'play' || !p.alive) return;
    if (p.role !== 'imp' && p.sub !== 'engineer') return;
    if (!p.inVent) {
      const v = this.ventById.get(id); if (!v) return;
      if (dist(p.x, p.z, v.pos[0], v.pos[1]) > CONST.USE_RANGE) return;
      if (p.role !== 'imp') { if (p.uses <= 0) return this.send(p, { t: 'toast', msg: 'No vent uses left this round.' }); p.uses--; p.ventUntil = Date.now() + ENG_VENT_TIME; this.send(p, { t: 'uses', uses: p.uses }); }
      p.inVent = true; p.ventId = id; p.x = v.pos[0]; p.z = v.pos[1]; p.mv = false;
      this.send(p, { t: 'vent', on: true, id, x: p.x, z: p.z });
      this.broadcast({ t: 'ev', k: 'vent', x: p.x, z: p.z }, (q) => q.id !== p.id && dist(q.x, q.z, p.x, p.z) < 12);
    } else if (id == null) {
      p.inVent = false; p.ventUntil = 0; const v = this.ventById.get(p.ventId); p.ventId = null; if (!v) return;
      if (v && v.stand) { const nx = this.nav.walkable(v.stand[0], v.stand[1]) ? v.stand : v.pos; p.x = nx[0]; p.z = nx[1]; }
      this.send(p, { t: 'vent', on: false, x: p.x, z: p.z });
      this.broadcast({ t: 'ev', k: 'vent', x: v.pos[0], z: v.pos[1] }, (q) => q.id !== p.id && dist(q.x, q.z, v.pos[0], v.pos[1]) < 12);
    } else {
      const cur = this.ventById.get(p.ventId), nv = this.ventById.get(id);
      if (!cur || !nv || nv.group !== cur.group || nv.id === cur.id) return;
      p.ventId = id; p.x = nv.pos[0]; p.z = nv.pos[1];
      this.send(p, { t: 'vent', on: true, id, x: p.x, z: p.z });
    }
  }

  // ---------- sabotage ----------
  onSabotage(p, kind) {
    if (this.phase !== 'play' || p.role !== 'imp' || !p.alive) return;
    if (this.sab || Date.now() < this.sabReadyAt) return;
    if (!['lights', 'reactor', 'o2', 'comms'].includes(kind)) return;
    if (kind === 'lights' || kind === 'comms') this.sab = { kind, until: 0 };
    else this.sab = { kind, until: Date.now() + SAB_CRIT_TIME, ok: { A: false, B: false }, holds: {} };
    this.broadcast({ t: 'sab', kind, stations: this.stationsFor(kind) });
  }
  stationsFor(kind) {
    const s = this.map.sab;
    if (kind === 'lights') return { A: s.lights };
    if (kind === 'comms') return { A: s.comms };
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
    s = s === 'B' ? 'B' : 'A';
    const st = this.stationsFor(k)[s]; if (!st) return;
    if (dist(p.x, p.z, st[0], st[1]) > CONST.USE_RANGE + 1.2) return;
    if (k === 'lights' || k === 'comms') return this.endSab(p.id);
    if (k === 'o2') { this.sab.ok[s] = true; if (this.sab.ok.A && this.sab.ok.B) this.endSab(p.id); }
  }
  onHold(p, k, s, on) {
    if (this.phase !== 'play' || !p.alive || !this.sab || this.sab.kind !== 'reactor' || k !== 'reactor') return;
    s = s === 'B' ? 'B' : 'A';
    const st = this.stationsFor('reactor')[s]; if (!st) return;
    if (on && dist(p.x, p.z, st[0], st[1]) <= CONST.USE_RANGE + 1.2) this.sab.holds[s] = { by: p.id, until: Date.now() + 1200 };
    else if (!on && this.sab.holds[s] && this.sab.holds[s].by === p.id) delete this.sab.holds[s];
  }

  // ---------- doors ----------
  doorRooms() { return [...new Set(this.map.doors.map((d) => d.room))]; }
  onDoors(p, room) {
    if (this.phase !== 'play' || p.role !== 'imp' || !p.alive) return;
    const ds = this.map.doors.filter((d) => d.room === room); if (!ds.length) return;
    const now = Date.now(); if (now < (this.doorReady.get(room) || 0)) return;
    this.doorReady.set(room, now + DOOR_CD + DOOR_TIME);
    for (const d of ds) { this.nav.setDoor(d.rect, true); this.doorUntil.set(d.id, now + DOOR_TIME); }
    for (const q of this.players.values()) {
      if (q.left) continue;
      if (ds.some((d) => this.nav.inRect(q.x, q.z, d.rect))) { const [nx, nz] = this.nav.nearestWalkable(q.x, q.z); q.x = nx; q.z = nz; q.lastPos = now; this.send(q, { t: 'tp', x: nx, z: nz }); }
    }
    this.broadcast({ t: 'doors', closed: [...this.doorUntil.keys()], room });
  }
  openAllDoors(announce = true) {
    for (const id of this.doorUntil.keys()) this.nav.setDoor(this.doorsById.get(id).rect, false);
    const had = this.doorUntil.size; this.doorUntil.clear(); if (had && announce) this.broadcast({ t: 'doors', closed: [] });
  }
  // ---------- cameras & admin table ----------
  onCams(p, on) {
    if (!on) { p.cams = false; return; }
    if (this.phase !== 'play' || !p.alive || p.inVent) return;
    if (this.sab && this.sab.kind === 'comms') return this.send(p, { t: 'toast', msg: 'Comms are down — cameras offline.' });
    const c = this.map.consoles.cams; if (dist(p.x, p.z, c[0], c[1]) > CONST.USE_RANGE + 1.5) return;
    p.cams = true; this.send(p, { t: 'camson', cams: this.map.cams.map((q) => ({ id: q.id, name: q.name, pos: q.pos })) });
  }
  onAdmin(p) {
    if (this.phase !== 'play' || !p.alive) return;
    const c = this.map.consoles.admin; if (dist(p.x, p.z, c[0], c[1]) > CONST.USE_RANGE + 1.5) return;
    if (this.sab && this.sab.kind !== 'lights') return this.send(p, { t: 'admin', off: true });
    this.send(p, { t: 'admin', rooms: this.adminRooms() });
  }
  adminRooms() {
    const rooms = {}; for (const k of Object.keys(this.map.rooms)) rooms[k] = [];
    for (const q of this.players.values()) {
      if (!q.alive || q.left || q.inVent) continue;
      const best = this.roomAt(q.x, q.z); if (best) rooms[best].push(q.color);
    }
    return rooms;
  }

  impAbility(p, now, targetId) {
    if (!p.alive || p.inVent) return;
    if (now < p.abilityAt) return;
    if (p.sub === 'shapeshifter') {
      if (p.disguise != null && p.disguiseUntil > now) return;
      const cand = [...this.players.values()].filter((q) => q.id !== p.id && q.alive && !q.left);
      const best = targetId != null ? cand.find((q) => q.id === targetId) : null;
      if (!best) {
        if (!cand.length) return this.send(p, { t: 'toast', msg: 'Nobody to copy.' });
        return this.send(p, { t: 'shiftpick', list: cand.map((q) => ({ id: q.id, name: q.name, color: q.color })) });
      }
      p.disguise = best.id; p.disguiseUntil = now + SHIFT_TIME; p.abilityAt = now + SHIFT_TIME + SHIFT_CD;
      this.send(p, { t: 'toast', msg: 'You look like ' + best.name + ' for 25 seconds.' });
    } else if (p.sub === 'phantom') {
      p.cloakUntil = now + PHANTOM_TIME; p.abilityAt = now + PHANTOM_TIME + PHANTOM_CD;
      this.send(p, { t: 'toast', msg: 'Invisible for 8 seconds. Attacking breaks it.' });
    } else if (p.sub === 'cleaner') {
      const i = this.bodies.findIndex((b) => dist(p.x, p.z, b.x, b.z) <= CONST.REPORT_RANGE + 1.5);
      if (i < 0) return this.send(p, { t: 'toast', msg: 'Stand next to a body to clean it.' });
      this.bodies.splice(i, 1); p.abilityAt = now + CLEAN_CD; this.send(p, { t: 'toast', msg: 'Body cleaned.' });
    }
  }

  // ---------- crewmate special roles ----------
  onAbility(p, targetId) {
    if (this.phase !== 'play' || p.left || !p.sub) return;
    const now = Date.now();
    if (p.role === 'imp') return this.impAbility(p, now, targetId);
    if (p.sub === 'tracker') {
      if (!p.alive || p.inVent) return;
      if (p.uses <= 0) return this.send(p, { t: 'toast', msg: 'No tracking left this round.' });
      let best = null, bd = TRACK_R;
      for (const q of this.players.values()) { if (q.id === p.id || !q.alive || q.left || q.inVent) continue; const d = dist(p.x, p.z, q.x, q.z); if (d < bd && this.nav.losClear(p.x, p.z, q.x, q.z)) { bd = d; best = q; } }
      if (!best) return this.send(p, { t: 'toast', msg: 'Get closer to someone you can see to track them.' });
      p.uses--; p.trackId = best.id; p.trackUntil = now + TRACK_TIME; this.send(p, { t: 'uses', uses: p.uses }); this.send(p, { t: 'toast', msg: 'Tracking ' + best.name + ' for 25 seconds.' });
      return;
    }
    if (p.sub === 'scientist') {
      if (!p.alive || p.inVent) return;
      if (this.sab && this.sab.kind !== 'lights') return this.send(p, { t: 'toast', msg: 'Comms are down during this sabotage.' });
      if (p.uses <= 0) return this.send(p, { t: 'toast', msg: 'No scans left this round.' });
      p.uses--; this.send(p, { t: 'uses', uses: p.uses }); this.send(p, { t: 'admin', rooms: this.adminRooms(), remote: true });
    } else if (p.sub === 'guardian') {
      if (p.alive) return;
      if (p.uses <= 0) return this.send(p, { t: 'toast', msg: 'Shield already used this round.' });
      let best = null, bd = 4.5;
      for (const q of this.players.values()) { if (!q.alive || q.left || q.inVent || q.id === p.id) continue; const d = dist(p.x, p.z, q.x, q.z); if (d < bd) { bd = d; best = q; } }
      if (!best) return this.send(p, { t: 'toast', msg: 'Get close to a living player to shield them.' });
      p.uses--; best.shieldUntil = now + SHIELD_TIME;
      this.send(p, { t: 'uses', uses: p.uses }); this.send(p, { t: 'toast', msg: 'Shield placed on ' + best.name + '.' });
      this.send(best, { t: 'shielded', ms: SHIELD_TIME });
    } else if (p.sub === 'detective') {
      if (!p.alive || p.inVent) return;
      if (now < p.abilityAt) return;
      const body = this.bodies.find((b) => dist(p.x, p.z, b.x, b.z) <= CONST.REPORT_RANGE + 1);
      if (!body) return this.send(p, { t: 'toast', msg: 'Stand next to a body to examine it.' });
      p.abilityAt = now + DET_CD;
      this.send(p, { t: 'clue', color: body.color, secs: Math.round((now - body.at) / 1000), near: body.near || [] });
    }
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
    if (this.sab && (this.sab.kind === 'reactor' || this.sab.kind === 'o2')) return;
    if (dist(p.x, p.z, this.map.button[0], this.map.button[1]) > CONST.BUTTON_RANGE + 1) return;
    p.emergencies--;
    this.startMeeting(p, null);
  }
  startMeeting(caller, bodyId) {
    const now = Date.now();
    this.phase = 'meeting'; this.openAllDoors(true); { const tt = this.totalTasks(); this.shownProg = tt ? this.doneTasks() / tt : 0; }
    for (const p of this.players.values()) { p.vote = undefined; p.inVent = false; p.mv = false; p.cams = false; p.disguise = null; p.disguiseUntil = 0; p.cloakUntil = 0; p.trackId = null; p.trackUntil = 0; }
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
    if (this.aliveList().filter((q) => q.ws).every((q) => q.vote !== undefined)) this.finishVote();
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
    for (const p of this.players.values()) { if (p.role === 'imp') p.killReadyAt = now + this.settings.killCooldown * 1000; p.shieldUntil = 0; p.ventUntil = 0; p.budget = 1; this.refill(p); if (p.ws) this.send(p, { t: 'uses', uses: p.uses }); }
    if (this.sab && this.sab.pausedLeft != null) { this.sab.until = now + this.sab.pausedLeft; delete this.sab.pausedLeft; }
    this.sabReadyAt = Math.max(this.sabReadyAt, now + 15000);
    this.broadcast({ t: 'resume' });
  }

  // ---------- win conditions ----------
  checkWin() {
    if (this.phase === 'ended' || this.phase === 'lobby') return false;
    if (this.practice) return false;
    const crewAlive = this.list.filter((p) => p.alive && p.role === 'crew' && !p.left).length;
    const impAlive = this.list.filter((p) => p.alive && p.role === 'imp' && !p.left).length;
    const total = this.totalTasks();
    if (impAlive === 0) return this.endGame('crew', 'All impostors were eliminated');
    if (impAlive >= crewAlive) return this.endGame('imp', 'The impostors outnumber the crew');
    if (total > 0 && this.doneTasks() >= total) return this.endGame('crew', 'All tasks were completed');
    return false;
  }
  endGame(winner, reason) {
    this.phase = 'ended'; this.meeting = null; this.sab = null; this.openAllDoors(false);
    this.ensureHost();
    this.lastEnd = { t: 'end', winner, reason, hostId: this.hostId, roles: this.list.map((p) => ({ id: p.id, name: p.name, color: p.color, role: p.role, sub: p.sub, alive: p.alive })) };
    this.broadcast({ t: 'end', winner, reason, hostId: this.hostId, roles: this.list.map((p) => ({ id: p.id, name: p.name, color: p.color, role: p.role, sub: p.sub, alive: p.alive })) });
    return true;
  }

  // ---------- tick ----------
  tick() {
    const now = Date.now(); const dtb = Math.min(0.2, (now - (this.lastBotT || now)) / 1000); this.lastBotT = now;
    if (this.practice && this.phase === 'play') this.botTick(now, dtb);
    if (this.practice && this.phase === 'meeting' && this.meeting && this.meeting.sub === 'vote') for (const q of this.players.values()) if (q.bot && q.alive && q.vote === undefined && Math.random() < 0.05) this.onVote(q, 'skip');
    for (const p of this.players.values()) if (p.discAt && !p.ws && !p.left && now - p.discAt > DISC_GRACE) this.forceLeave(p);
    if (!this.list.some((q) => q.ws && !q.left)) { if (!this.emptySince) this.emptySince = now; else if (now - this.emptySince > 120000) { this.players.clear(); this.onEmpty && this.onEmpty(this); return; } } else this.emptySince = 0;
    if (this.doorUntil.size) { let ch = false; for (const [id, t] of this.doorUntil) if (now >= t) { this.nav.setDoor(this.doorsById.get(id).rect, false); this.doorUntil.delete(id); ch = true; } if (ch) this.broadcast({ t: 'doors', closed: [...this.doorUntil.keys()] }); }
    if (this.phase === 'play') for (const p of this.players.values()) { if (p.inVent && p.ventUntil && now >= p.ventUntil) this.onVent(p, null); if (p.disguise != null && now >= p.disguiseUntil) { p.disguise = null; } }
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
