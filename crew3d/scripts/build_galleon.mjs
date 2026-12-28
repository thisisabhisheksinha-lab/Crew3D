// Builds public/assets/galleon.json (nav grid + gameplay data) from shared/galleon_shape.js
import fs from 'fs';
import * as G from '../shared/galleon_shape.js';
import { Nav } from '../shared/nav.js';

const CELL = 0.2, X0 = -2, XMAX = 66, ZMIN = -11, ZMAX = 4 * G.DZ + 11, Y0 = -ZMAX;
const W = Math.round((XMAX - X0) / CELL), H = Math.round((ZMAX - ZMIN) / CELL);
const cx = (c) => X0 + (c + 0.5) * CELL, cz = (r) => ZMAX - (r + 0.5) * CELL;
const inRect = (x, z, r) => x >= r[0] && x <= r[1] && z >= r[2] && z <= r[3];

function cellInfo(x, z) {
  const L = G.levelOf(z); const zl = z - L * G.DZ; if (Math.abs(zl) > 11) return null; return { L, zl };
}
const solidHit = (L, x, zl, m) => G.SOLIDS.some((s) => s.L === L && (s.box ? (x >= s.box[0] - m && x <= s.box[1] + m && zl >= s.box[2] - m && zl <= s.box[3] + m) : Math.hypot(x - s.circle[0], zl - s.circle[1]) <= s.circle[2] + m));

const base = new Uint8Array(W * H);   // inside a room/doorway & inside planking  (before furniture)
const hullIn = new Uint8Array(W * H);
const walk0 = new Uint8Array(W * H);
for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
  const x = cx(c), z = cz(r), ci = cellInfo(x, z); if (!ci) continue; const { L, zl } = ci; const i = r * W + c;
  if (Math.abs(zl) <= G.hull(L, x)) hullIn[i] = 1;
  if (Math.abs(zl) > G.inner(L, x)) continue;
  let ok = false;
  for (const rm of Object.values(G.ROOMS)) if (rm.L === L && rm.rects.some((q) => inRect(x, zl, q))) { ok = true; break; }
  if (!ok) for (const d of G.DOORWAYS) if (d.L === L && inRect(x, zl, d.rect)) { ok = true; break; }
  if (ok && L === 4 && Math.hypot(x - 30, zl) > 2.35) ok = false;
  if (ok) base[i] = 1;
}
for (let i = 0; i < W * H; i++) { if (!base[i]) continue; const c = i % W, r = (i / W) | 0; const x = cx(c), z = cz(r), { L, zl } = cellInfo(x, z); walk0[i] = solidHit(L, x, zl, 0.22) ? 0 : 1; }
// erode 1 cell from walls so the body never visually clips them
const walk = new Uint8Array(W * H);
for (let r = 1; r < H - 1; r++) for (let c = 1; c < W - 1; c++) { const i = r * W + c; if (!walk0[i]) continue; if (walk0[i - 1] && walk0[i + 1] && walk0[i - W] && walk0[i + W]) walk[i] = 1; else { // keep cells that touch only furniture, not walls
  const wallN = (j) => !base[j]; if (!(wallN(i - 1) || wallN(i + 1) || wallN(i - W) || wallN(i + W))) walk[i] = 1; } }
// doorway cells may be eroded by the bulkhead; re-open the doorway centres
for (const d of G.DOORWAYS) for (let r = 0; r < H; r++) { const z = cz(r), ci = cellInfo(0, z); if (!ci || ci.L !== d.L) continue; const zl = z - d.L * G.DZ; if (zl < d.rect[2] + 0.2 || zl > d.rect[3] - 0.2) continue; for (let c = 0; c < W; c++) { const x = cx(c); if (x >= d.rect[0] - 0.4 && x <= d.rect[1] + 0.4 && base[r * W + c]) walk[r * W + c] = 1; } }
// sight blockers = walls & outside (not furniture)
const los = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) los[i] = base[i] ? 0 : 1;

const pack = (a) => { const out = Buffer.alloc(Math.ceil(a.length / 8)); for (let i = 0; i < a.length; i++) if (a[i]) out[i >> 3] |= 128 >> (i & 7); return out.toString('base64'); };

// ---------- gameplay data ----------
const N = (L, x, zl) => [+x.toFixed(2), +(L * G.DZ + zl).toFixed(2)];
const meta = { S: 1, CX: 0, CY: 0, X0, Y0, CELL, W, H, id: 'galleon', DZ: G.DZ, levelY: G.LEVEL_Y, levelNames: G.LEVEL_NAMES };
const data = { meta, nav: { walk: pack(walk), los: pack(los), hull: pack(hullIn) } };
data.name = 'Pirate Galleon'; data.jobs = 'galleon'; data.spawnRoom = 'Main Deck'; data.cx = 0;
data.labels = { lights: 'LANTERNS OUT', comms: 'SIGNAL FLAGS TORN', reactor: 'POWDER FUSE LIT', o2: 'SHIP FLOODING', lightsBtn: '🕯 Lanterns', commsBtn: '📡 Signals', reactorBtn: '💣 Powder fuse', o2Btn: '🌊 Flood the hold' };
data.rooms = {}; data.roomRects = {};
for (const [name, rm] of Object.entries(G.ROOMS)) {
  const [a, b, z0, z1] = rm.rects[0]; const hw = Math.min(z1, 6.5);
  const xs = []; for (let x = a; x <= b; x += 0.5) if (G.inner(rm.L, x) > 1.2) xs.push(x);
  const mx = xs.length ? (xs[0] + xs[xs.length - 1]) / 2 : (a + b) / 2;
  data.rooms[name] = N(rm.L, mx, 0); data.roomRects[name] = rm.rects.map((q) => [q[0], q[1], rm.L * G.DZ + Math.max(q[2], -11), rm.L * G.DZ + Math.min(q[3], 11)]);
}
data.roomSpread = 99;
data.tasks = G.STATIONS.map(([id, name, type, room, x, z]) => ({ id, name, type, room, pos: N(G.ROOMS[room].L, x, z) }));
data.vents = G.VENTS.map((v) => ({ id: v.id, room: v.label, label: v.label, group: v.group, pos: N(v.L, v.x, v.z) }));
data.sab = {}; for (const [k, [room, x, z]] of Object.entries(G.SABS)) data.sab[k] = N(G.ROOMS[room].L, x, z);
data.button = N(G.BUTTON.L, G.BUTTON.x, G.BUTTON.z);
data.consoles = { cams: N(G.ROOMS[G.CONSOLES.cams[0]].L, G.CONSOLES.cams[1], G.CONSOLES.cams[2]), admin: N(G.ROOMS[G.CONSOLES.admin[0]].L, G.CONSOLES.admin[1], G.CONSOLES.admin[2]) };
data.cams = G.CAMS.map((c) => ({ id: c.id, name: c.name, pos: N(c.L, c.x, c.z) }));
data.doors = G.DOORWAYS.filter((d) => d.room).map((d) => { const [x0, x1, z0, z1] = d.rect; return { id: d.id, room: d.room, rect: [+((x0 + x1) / 2).toFixed(2), +(d.L * G.DZ + (z0 + z1) / 2).toFixed(2), +((x1 - x0) / 2 + 0.1).toFixed(2), +((z1 - z0) / 2).toFixed(2)] }; });
data.portals = G.PORTALS.map((p) => ({ id: p.id, name: p.name, a: { pos: N(p.a.L, p.a.x, p.a.z), to: N(p.a.L, p.a.ax, p.a.az) }, b: { pos: N(p.b.L, p.b.x, p.b.z), to: N(p.b.L, p.b.ax, p.b.az) } }));
// "a" trigger -> arrive at b.to ; "b" trigger -> arrive at a.to
data.portals = data.portals.map((p) => ({ id: p.id, name: p.name, ends: [{ pos: p.a.pos, arrive: p.b.to }, { pos: p.b.pos, arrive: p.a.to }] }));

const nav = new Nav(data);
// spawns around the bell
const sp = []; const bc = G.SPAWN_CENTER;
for (let k = 0; k < 24 && sp.length < 12; k++) { const a = k * 2.399, r = 1.3 + 0.5 * Math.sqrt(k); const p = nav.nearestWalkable(bc.x + Math.cos(a) * r, 2 * G.DZ + bc.z + Math.sin(a) * r * 0.8); if (p && !sp.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.9)) sp.push([+p[0].toFixed(2), +p[1].toFixed(2)]); }
data.spawns = sp;

// ---------- validation ----------
let bad = 0; const chk = (what, [x, z], need = true) => { if (!nav.walkable(x, z)) { console.log('NOT WALKABLE:', what, x, z, G.toLocal(x, z)); bad++; } };
for (const t of data.tasks) chk('task ' + t.id, t.pos);
for (const v of data.vents) chk('vent ' + v.id, v.pos);
for (const [k, p] of Object.entries(data.sab)) chk('sab ' + k, p);
chk('button', data.button); chk('cams console', data.consoles.cams); chk('admin console', data.consoles.admin);
for (const p of data.portals) for (const e of p.ends) { chk('portal ' + p.id + ' pad', e.pos); chk('portal ' + p.id + ' arrive', e.arrive); }
for (const s of data.spawns) chk('spawn', s);
for (const c of data.cams) chk('cam ' + c.id, c.pos);
// flood fill with portals
const key = (c, r) => r * W + c; const seen = new Uint8Array(W * H); const q = [];
const start = nav.nearestWalkable(...data.spawns[0]); q.push([nav.col(start[0]), nav.row(start[1])]); seen[key(...q[0])] = 1;
const portalEnds = data.portals.flatMap((p) => p.ends.map((e) => ({ c: nav.col(e.pos[0]), r: nav.row(e.pos[1]), to: e.arrive })));
for (let qi = 0; qi < q.length; qi++) { const [c, r] = q[qi]; for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nc = c + dc, nr = r + dr; if (nc < 0 || nr < 0 || nc >= W || nr >= H) continue; const k = key(nc, nr); if (seen[k] || !walk[k]) continue; seen[k] = 1; q.push([nc, nr]); }
  for (const pe of portalEnds) if (Math.abs(pe.c - c) <= 3 && Math.abs(pe.r - r) <= 3) { const nc = nav.col(pe.to[0]), nr = nav.row(pe.to[1]); const k = key(nc, nr); if (!seen[k] && walk[k]) { seen[k] = 1; q.push([nc, nr]); } } }
const reach = (what, [x, z]) => { const k = key(nav.col(x), nav.row(z)); if (!seen[k]) { console.log('UNREACHABLE:', what, x, z, G.toLocal(x, z)); bad++; } };
for (const t of data.tasks) reach('task ' + t.id, t.pos); for (const v of data.vents) reach('vent ' + v.id, v.pos); for (const [k, p] of Object.entries(data.sab)) reach('sab ' + k, p); reach('cams', data.consoles.cams); reach('admin', data.consoles.admin);
// spacing between stations (so USE picks the right one)
const all = [...data.tasks.map((t) => [t.id, t.pos]), ...data.vents.map((v) => [v.id, v.pos]), ...Object.entries(data.sab).map(([k, p]) => ['sab_' + k, p]), ['button', data.button], ['cams', data.consoles.cams], ['admin', data.consoles.admin], ...data.portals.flatMap((p) => p.ends.map((e, i) => [p.id + i, e.pos]))];
for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) { const d = Math.hypot(all[i][1][0] - all[j][1][0], all[i][1][1] - all[j][1][1]); if (d < 1.6) { console.log('TOO CLOSE', all[i][0], all[j][0], d.toFixed(2)); bad++; } }
console.log('walkable cells', walk.reduce((a, b) => a + b, 0), 'problems', bad);
fs.writeFileSync(new URL('../public/assets/galleon.json', import.meta.url), JSON.stringify(data));
if (process.argv.includes('--ascii')) {
  const lv = +process.argv[process.argv.indexOf('--ascii') + 1];
  for (let zl = 11; zl >= -11; zl -= 0.4) { let line = ''; for (let x = 0; x <= 63; x += 0.5) { const z = lv * G.DZ + zl; let ch = ' '; const i = nav.idx(x, z); if (i >= 0) { ch = walk[i] ? '.' : (base[i] ? 'o' : (hullIn[i] ? '#' : ' ')); } for (const t of data.tasks) if (Math.abs(t.pos[0] - x) < 0.3 && Math.abs(t.pos[1] - z) < 0.25) ch = 'T'; for (const v of data.vents) if (Math.abs(v.pos[0] - x) < 0.3 && Math.abs(v.pos[1] - z) < 0.25) ch = 'V'; for (const p of data.portals) for (const e of p.ends) if (Math.abs(e.pos[0] - x) < 0.3 && Math.abs(e.pos[1] - z) < 0.25) ch = 'S'; line += ch; } console.log(line); }
}
