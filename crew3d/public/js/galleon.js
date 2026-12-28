// Procedural 3D "Pirate Galleon": hull, five decks, rooms, props, masts, sails, sea. Built from shared/galleon_shape.js
// (the same data the collision grid was rasterised from) so what you see is exactly what you can walk on.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DZ, LEVEL_Y, hull, inner, ROOMS, SOLIDS, WALL_H } from '/shared/galleon_shape.js';
import * as TX from './galleon_tex.js';

const SEA_Y = -0.45;
const LVL_N = 5;
const TAU = Math.PI * 2;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();
const lerp = (a, b, t) => a + (b - a) * t;
const T = (g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => { _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e); _p.set(x, y, z); _s.set(sx, sy, sz); _m.compose(_p, _q, _s); g.applyMatrix4(_m); return g; };
function scaleUV(g, su, sv) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); return g; }
function boxG(w, h, d, tile = 0) {
  const g = new THREE.BoxGeometry(w, h, d); if (!tile) return g; const uv = g.attributes.uv;
  for (let i = 0; i < 24; i++) { const f = i >> 2; const a = f < 2 ? d : w, b = f < 2 ? h : f < 4 ? d : h; uv.setXY(i, uv.getX(i) * a / tile, uv.getY(i) * b / tile); }
  return g;
}

class Batch {
  constructor() { this.m = new Map(); }
  add(k, g) { let a = this.m.get(k); if (!a) this.m.set(k, a = []); a.push(g); }
  build(mats, parent, flags = {}) {
    const out = [];
    for (const [k, list] of this.m) {
      const mat = mats[k]; if (!mat) throw new Error('material ' + k);
      const g = mergeGeometries(list, false); for (const l of list) l.dispose();
      const mesh = new THREE.Mesh(g, mat); mesh.matrixAutoUpdate = false; Object.assign(mesh, flags); parent.add(mesh); out.push(mesh);
    }
    this.m.clear(); return out;
  }
}

export function buildGalleon(world, map, nav) {
  const root = new THREE.Group(); root.name = 'galleon';
  const levels = [], lamps = [], doorMeshes = new Map();
  for (let L = 0; L < LVL_N; L++) { const g = new THREE.Group(); g.position.y = LEVEL_Y[L]; g.userData.lvl = L; root.add(g); levels.push(g); lamps.push([]); }
  const rigMast = new THREE.Group(), rigSail = new THREE.Group(); root.add(rigMast, rigSail);
  const lvOf = (z) => Math.max(0, Math.min(LVL_N - 1, Math.round(z / DZ)));

  // ---------------- materials ----------------
  const tex = {};
  const wood = (tone, o) => TX.toTex(TX.plankCanvas(tone, o));
  tex.floor = wood([30, 36, 34], { wear: 0.9 }); tex.floorHold = wood([26, 30, 24], { wear: 1.2 }); tex.deck = wood([34, 32, 40], { wear: 1.0 });
  tex.wallV = wood([27, 34, 25], { vertical: true, rows: 6 }); tex.hullOut = wood([24, 36, 19], { rows: 8, wear: 1.2 }); tex.hullIn = wood([26, 34, 22], { rows: 8, wear: 0.9 });
  tex.dark = wood([22, 30, 16], { rows: 6 }); tex.wood = wood([29, 38, 30], { rows: 5 }); tex.mast = wood([27, 30, 26], { vertical: true, rows: 4, wear: 0.4 });
  tex.sail = TX.toTex(TX.sailCanvas()); tex.sail.wrapS = tex.sail.wrapT = THREE.ClampToEdgeWrapping; tex.flag = TX.toTex(TX.flagCanvas()); tex.flag.wrapS = tex.flag.wrapT = THREE.ClampToEdgeWrapping;
  tex.barrel = TX.toTex(TX.barrelCanvas()); tex.powder = TX.toTex(TX.barrelCanvas([8, 18, 14])); tex.crate = TX.toTex(TX.crateCanvas()); tex.map = TX.toTex(TX.parchmentCanvas());
  const L = (o) => new THREE.MeshLambertMaterial(o);
  const mats = {
    floor: L({ map: tex.floor }), floorHold: L({ map: tex.floorHold }), deck: L({ map: tex.deck }), wall: L({ map: tex.wallV }), dark: L({ map: tex.dark }), wood: L({ map: tex.wood }), mast: L({ map: tex.mast }),
    iron: L({ color: 0x24272d }), steel: L({ color: 0x555b66 }), brass: L({ color: 0xc79b3b, emissive: 0x2a1a00 }), cloth: L({ color: 0xcfc6ae }), canvas: L({ color: 0x9c8a62 }),
    red: L({ color: 0x7b1e1e }), rope: L({ color: 0x8b7549 }), blue: L({ color: 0x2c4a6e }), stone: L({ color: 0x6b5446 }),
    barrel: L({ map: tex.barrel }), powder: L({ map: tex.powder }), crate: L({ map: tex.crate }), parch: L({ map: tex.map }),
    flame: new THREE.MeshBasicMaterial({ color: 0xffc766, fog: false }), glass: new THREE.MeshBasicMaterial({ color: 0xffd58a }),
    bookA: L({ color: 0x6c2a22 }), bookB: L({ color: 0x2b4b3a }), bookC: L({ color: 0x3a3158 }), bookD: L({ color: 0x8a6a2a }),
    portLid: L({ color: 0x1c1410 }), glow: new THREE.MeshBasicMaterial({ color: 0xffa83a, fog: false }),
  };
  const sailMat = L({ map: tex.sail, side: THREE.DoubleSide, emissive: 0x0b0d16 }), flagMat = L({ map: tex.flag, side: THREE.DoubleSide, emissive: 0x111111 });

  // ---------------- geometry helpers into per-level batches ----------------
  const batches = Array.from({ length: LVL_N }, () => new Batch()); const rigB = new Batch(), sailB = new Batch();
  const rod = (B, key, ax, ay, az, bx, by, bz, r1, r2 = r1, seg = 7) => {
    _d.set(bx - ax, by - ay, bz - az); const len = _d.length(); if (len < 1e-5) return; _d.normalize(); _q.setFromUnitVectors(_up, _d);
    const g = new THREE.CylinderGeometry(r2, r1, len, seg, 1); _p.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2); _s.set(1, 1, 1); _m.compose(_p, _q, _s); g.applyMatrix4(_m); B.add(key, g);
  };
  const box = (B, key, cx, cy, cz, w, h, d, ry = 0, tile = 0, rx = 0, rz = 0) => B.add(key, T(boxG(w, h, d, tile), cx, cy, cz, rx, ry, rz));
  const cyl = (B, key, cx, cy, cz, rt, rb, h, seg = 12, rx = 0, ry = 0, rz = 0) => B.add(key, T(new THREE.CylinderGeometry(rt, rb, h, seg), cx, cy, cz, rx, ry, rz));
  const sph = (B, key, cx, cy, cz, r, sx = 1, sy = 1, sz = 1, seg = 12) => B.add(key, T(new THREE.SphereGeometry(r, seg, Math.max(6, seg - 4)), cx, cy, cz, 0, 0, 0, sx, sy, sz));
  const tor = (B, key, cx, cy, cz, R, r, rx = 0, ry = 0, rz = 0, seg = 18) => B.add(key, T(new THREE.TorusGeometry(R, r, 6, seg), cx, cy, cz, rx, ry, rz));

  // ---------------- hull ----------------
  const hullBands = [];     // {mesh, lvl}
  function loft(wFn, x0, x1, y0, y1, nx, ny, uvTile = 3) {
    const pos = [], uv = [], idx = [];
    const ax = []; for (let i = 0; i <= nx; i++) { const t = i / nx; ax.push(x0 + (x1 - x0) * (1 - Math.cos(Math.PI * t)) / 2); }
    for (const s of [1, -1]) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const x = ax[i], y = lerp(y0, y1, j / ny), w = wFn(x, y); pos.push(x, y, s * w); uv.push(x / uvTile, (y + (s > 0 ? 0 : 0.37) + Math.abs(w) * 0.0) / uvTile * 1.2);
    }
    const row = nx + 1, half = (ny + 1) * row;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = j * row + i, b = a + 1, c = a + row, d = c + 1; idx.push(a, b, c, b, d, c);
      const a2 = half + a, b2 = a2 + 1, c2 = a2 + row, d2 = c2 + 1; idx.push(a2, c2, b2, b2, c2, d2);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  function addBand(lvl, geo, yBase) {   // yBase = level floor y; geometry is in absolute ship y -> shift into level group
    geo.translate(0, -yBase, 0);
    const m = L({ map: tex.hullOut.clone ? tex.hullOut : tex.hullOut, side: THREE.DoubleSide }); const mesh = new THREE.Mesh(geo, m); mesh.userData.band = true; levels[lvl].add(mesh); hullBands.push({ mesh, lvl, always: false }); return mesh;
  }
  const W0 = (x, y) => lerp(hull(0, x), hull(1, x), y / 3), W1 = (x, y) => lerp(hull(1, x), hull(2, x), (y - 3) / 3);
  const keelW = (x, y) => { const t = Math.min(1, -y / 2.6); return hull(0, x) * (0.12 + 0.88 * Math.pow(Math.max(0, 1 - t * t), 0.5)); };
  addBand(0, loft(keelW, 4, 55, -2.6, 0, 70, 7), 0); addBand(0, loft(W0, 4, 55, 0, 3, 90, 3), 0);
  addBand(1, loft(W1, 1.5, 58.5, 3, 6, 110, 3), 3);
  addBand(2, loft((x) => hull(2, x), 0.02, 14.6, 6, 8.6, 50, 2), 6); addBand(2, loft((x) => hull(2, x), 14.6, 45.4, 6, 7.2, 70, 1), 6); addBand(2, loft((x) => hull(2, x), 45.4, 61.98, 6, 7.55, 40, 1), 6);
  addBand(3, loft((x) => hull(2, x), 0.6, 19.6, 8.6, 9.95, 40, 1), 8.6);
  { const nest = new THREE.CylinderGeometry(2.9, 2.9, 1.15, 28, 1, true); nest.translate(30, 0.575, 0); addBand(4, nest, 0); hullBands[hullBands.length - 1].mesh.geometry.translate(0, 0, 0);
    const cone = new THREE.CylinderGeometry(2.9, 0.9, 1.9, 28, 1, true); cone.translate(30, -0.95, 0); const cm = new THREE.Mesh(cone, L({ map: tex.hullOut, side: THREE.DoubleSide })); levels[4].add(cm); }
  // rails on top of each hull section (flat cap strip)
  function capStrip(lvl, y, x0, x1, wFn, wd = 0.28, n = 80) {
    const B = batches[lvl]; const pos = [], idx = [], uv = []; let k = 0;
    for (const s of [1, -1]) { for (let i = 0; i <= n; i++) { const x = lerp(x0, x1, i / n), w = wFn(x); pos.push(x, y, s * w, x, y, s * Math.max(0, w - wd)); uv.push(x / 3, 0, x / 3, 0.2); }
      for (let i = 0; i < n; i++) { const a = k + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } k += (n + 1) * 2; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length / 3 * 3).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(idx); B.add('dark', g);
  }
  const rl = (lvl, base, x0, x1, top) => capStrip(lvl, top - base, x0, x1, (x) => hull(2, x), 0.3);
  rl(2, 6, 0.3, 14.6, 8.6); rl(2, 6, 14.6, 45.4, 7.2); rl(2, 6, 45.4, 61.7, 7.55); rl(3, 8.6, 0.7, 19.6, 9.95);
  // stern / forecastle details: transom beam strip and ornate rail posts
  for (let x = 16; x <= 44; x += 4.5) for (const s of [1, -1]) { const w = hull(2, x) - 0.15; box(batches[2], 'dark', x, 1.2, s * w, 0.16, 1.2, 0.16); }

  // ---------------- floors ----------------
  const holes = Array.from({ length: LVL_N }, () => []);
  const portals = (map.portals || []).map((p) => {
    const e = p.ends.map((en) => { const l = lvOf(en.pos[1]); return { L: l, x: en.pos[0], z: en.pos[1] - l * DZ, to: en.arrive }; });
    return { id: p.id, name: p.name, e };
  });
  const polyX = (lvl) => { let a = 1e9, b = -1e9; for (let x = -1; x < 64; x += 0.1) if (inner(lvl, x) > 0.06) { a = Math.min(a, x); b = Math.max(b, x); } return [a, b]; };
  function floorFor(lvl) {
    const [xa, xb] = polyX(lvl); const sh = new THREE.Shape(); const pts = [];
    const n = Math.ceil((xb - xa) / 0.25); for (let i = 0; i <= n; i++) { const x = xa + (xb - xa) * i / n; pts.push([x, inner(lvl, x)]); }
    sh.moveTo(pts[0][0], -pts[0][1]); for (const [x, w] of pts) sh.lineTo(x, -w); for (let i = pts.length - 1; i >= 0; i--) sh.lineTo(pts[i][0], pts[i][1]); sh.closePath();
    for (const h of holes[lvl]) { const p = new THREE.Path(); p.moveTo(h[0], -h[2]); p.lineTo(h[0], -h[3]); p.lineTo(h[1], -h[3]); p.lineTo(h[1], -h[2]); p.closePath(); sh.holes.push(p); }
    const g = new THREE.ShapeGeometry(sh, 1); g.rotateX(-Math.PI / 2); scaleUV(g, 1 / 2.4, 1 / 2.4); g.translate(0, 0.0, 0);
    const mesh = new THREE.Mesh(g, mats[lvl === 0 ? 'floorHold' : lvl === 2 || lvl === 3 ? 'deck' : 'floor']); levels[lvl].add(mesh);
  }
  const inHull = (lvl, x, z, m = 0.15) => Math.abs(z) < inner(lvl, x) - m;
  // portal geometry decisions (stairs vs ladder) + floor holes
  for (const p of portals) {
    const up = p.e[0].L > p.e[1].L ? p.e[0] : p.e[1], lo = up === p.e[0] ? p.e[1] : p.e[0];
    p.up = up; p.lo = lo; p.run = Math.hypot(up.x - lo.x, up.z - lo.z); p.stairs = p.run >= 2.2;
    const x0 = Math.min(up.x, lo.x) - 0.95, x1 = Math.max(up.x, lo.x) + 0.95, z0 = Math.min(up.z, lo.z) - 0.95, z1 = Math.max(up.z, lo.z) + 0.95;
    let hole = p.stairs ? [x0, x1, z0, z1] : [up.x - 0.8, up.x + 0.8, up.z - 0.8, up.z + 0.8];
    if (up.L === 4) hole = [up.x - 0.8, up.x + 0.8, up.z - 0.8, up.z + 0.8];
    if (up.L !== 3 && [[hole[0], hole[2]], [hole[0], hole[3]], [hole[1], hole[2]], [hole[1], hole[3]]].every(([x, z]) => inHull(up.L, x, z))) { holes[up.L].push(hole); p.hole = hole; }
  }
  for (let l = 0; l < LVL_N; l++) { if (l === 4) { floorNest(); continue; } floorFor(l); }
  function floorNest() {
    const sh = new THREE.Shape(); sh.absarc(30, 0, 2.35, 0, TAU, false);
    for (const h of holes[4]) { const p = new THREE.Path(); p.moveTo(h[0], -h[2]); p.lineTo(h[0], -h[3]); p.lineTo(h[1], -h[3]); p.lineTo(h[1], -h[2]); p.closePath(); sh.holes.push(p); }
    const g = new THREE.ShapeGeometry(sh, 24); g.rotateX(-Math.PI / 2); scaleUV(g, 1 / 2.4, 1 / 2.4); levels[4].add(new THREE.Mesh(g, mats.deck));
  }
  // hatch coamings
  for (const p of portals) if (p.hole) { const [x0, x1, z0, z1] = p.hole, B = batches[p.up.L], cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    box(B, 'dark', cx, 0.09, z0, x1 - x0 + 0.2, 0.18, 0.12); box(B, 'dark', cx, 0.09, z1, x1 - x0 + 0.2, 0.18, 0.12); box(B, 'dark', x0, 0.09, cz, 0.12, 0.18, z1 - z0); box(B, 'dark', x1, 0.09, cz, 0.12, 0.18, z1 - z0); }

  // ---------------- roofs (deck beams / planks over rooms; the roof of the room you stand in turns see-through) ----------------
  const roofs = [];
  function addRoofs() {
    const tx = tex.dark;
    for (const lvl of [0, 1, 2]) {
      const rooms = Object.values(ROOMS).filter((r) => r.L === lvl && (lvl !== 2 || r.rects[0][0] < 5)).map((r) => [r.rects[0][0], r.rects[0][1]]).sort((a, b) => a[0] - b[0]);
      const [pa, pb] = polyX(lvl); const ceil = (lvl === 2 ? 2.6 : LEVEL_Y[lvl + 1] - LEVEL_Y[lvl]) - 0.04;
      rooms.forEach((r, i) => {
        const xa = i === 0 ? pa : (rooms[i - 1][1] + r[0]) / 2, xb = i === rooms.length - 1 ? (lvl === 2 ? 14.6 : pb) : (r[1] + rooms[i + 1][0]) / 2;
        const sh = new THREE.Shape(), n = Math.max(2, Math.ceil((xb - xa) / 0.5)), top = [], bot = [];
        for (let k = 0; k <= n; k++) { const x = xa + (xb - xa) * k / n, w = inner(lvl, x); top.push([x, -w]); bot.push([x, w]); }
        sh.moveTo(top[0][0], top[0][1]); for (const [x, y] of top) sh.lineTo(x, y); for (let k = bot.length - 1; k >= 0; k--) sh.lineTo(bot[k][0], bot[k][1]); sh.closePath();
        for (const p of portals) if (p.hole && p.lo.L === lvl) { const h = p.hole; if (h[0] > xa + 0.3 && h[1] < xb - 0.3) { const pa2 = new THREE.Path(); pa2.moveTo(h[0], -h[2]); pa2.lineTo(h[0], -h[3]); pa2.lineTo(h[1], -h[3]); pa2.lineTo(h[1], -h[2]); pa2.closePath(); sh.holes.push(pa2); } }
        const g = new THREE.ShapeGeometry(sh, 1); g.rotateX(-Math.PI / 2); scaleUV(g, 1 / 2.4, 1 / 2.4);
        const mat = L({ map: tx, side: THREE.DoubleSide, transparent: true, opacity: 1 }); const grp = new THREE.Group(); grp.position.y = ceil; grp.add(new THREE.Mesh(g, mat));
        const B = new Batch(); for (let x = xa + 1.2; x < xb - 0.5; x += 3.6) { const w = inner(lvl, x); box(B, 'dark', x, -0.14, 0, 0.18, 0.22, w * 2); } B.build(mats, grp);
        levels[lvl].add(grp); roofs.push({ mat, grp, xa, xb, lvl, cur: 1, ceil });
      });
    }
  }
  addRoofs();

  // ---------------- walls from the collision grid ----------------
  function buildWalls(lvl) {
    const W = nav.m.W, B = batches[lvl], z0 = lvl * DZ - 11, z1 = lvl * DZ + 11; const r0 = nav.row(z1), r1 = nav.row(z0); const rows = [];
    const cls = (c, r) => {
      const k = r * W + c; if (nav.los[k] !== 1) return 0; const x = nav.cellX(c), zl = nav.cellZ(r) - lvl * DZ; if (Math.abs(zl) >= inner(lvl, x) - 0.02) return 0;
      if (lvl === 4) return 0;
      if (lvl === 3 && x > 18.5) { if (Math.abs(zl) > 3.9 && Math.abs(zl) < 6.1) return 0; return 2; }
      return 1;
    };
    const runsFor = (r) => { const out = []; let c = 0; while (c < W) { const k = cls(c, r); if (!k) { c++; continue; } let e = c; while (e + 1 < W && cls(e + 1, r) === k) e++; out.push([c, e, k]); c = e + 1; } return out; };
    let open = new Map();
    const flush = (run, rEnd) => { const [c0, c1, k] = run.key; const rs = run.r0; const cell = nav.m.CELL; const xa = nav.cellX(c0) - cell / 2, xb = nav.cellX(c1) + cell / 2; const za = nav.cellZ(rEnd) - lvl * DZ - cell / 2, zb = nav.cellZ(rs) - lvl * DZ + cell / 2;
      const h = k === 2 ? 1.05 : lvl === 2 ? 2.6 : WALL_H; box(B, 'wall', (xa + xb) / 2, h / 2, (za + zb) / 2, xb - xa, h, zb - za, 0, 1.6); };
    for (let r = r0; r <= r1; r++) {
      const runs = runsFor(r), nxt = new Map();
      for (const ru of runs) { const key = ru.join(','); const o = open.get(key); if (o) { nxt.set(key, o); open.delete(key); } else nxt.set(key, { key: ru, r0: r }); }
      for (const o of open.values()) flush(o, r - 1); open = nxt;
    }
    for (const o of open.values()) flush(o, r1);
  }
  for (let l = 0; l < 4; l++) buildWalls(l);

  // ---------------- furniture ----------------
  const addLamp = (lvl, x, y, z) => { const B = batches[lvl]; cyl(B, 'iron', x, y - 0.14, z, 0.05, 0.05, 0.04, 6); cyl(B, 'brass', x, y, z, 0.09, 0.11, 0.2, 8); sph(B, 'glass', x, y, z, 0.1, 1, 1.15, 1, 8); cyl(B, 'iron', x, y + 0.13, z, 0.02, 0.1, 0.07, 8); lamps[lvl].push({ x, y, z }); };
  function barrel(B, cx, cz, r, h, key = 'barrel') {
    const pts = [new THREE.Vector2(r * 0.82, 0), new THREE.Vector2(r * 0.98, h * 0.28), new THREE.Vector2(r * 1.06, h * 0.5), new THREE.Vector2(r * 0.98, h * 0.72), new THREE.Vector2(r * 0.82, h)];
    const g = new THREE.LatheGeometry(pts, 14); B.add(key, T(g, cx, 0, cz)); cyl(B, 'wood', cx, h, cz, r * 0.82, r * 0.82, 0.03, 14);
    tor(B, 'iron', cx, h * 0.22, cz, r * 0.93, 0.02, Math.PI / 2); tor(B, 'iron', cx, h * 0.78, cz, r * 0.93, 0.02, Math.PI / 2);
  }
  function cannon(B, cx, cz, ang, key = 'iron', len = 1.5) {   // ang: direction the muzzle points (radians about y, 0 = +z)
    const cs = Math.cos(ang), sn = Math.sin(ang), at = (f, s, y) => [cx + sn * f + cs * s, y, cz + cs * f - sn * s];
    for (const s of [-0.34, 0.34]) { const [x, y, z] = at(0.0, s, 0.34); box(B, 'wood', x, y, z, 0.12, 0.5, 1.15, ang); }
    for (const [f, s] of [[-0.35, -0.42], [-0.35, 0.42], [0.35, -0.42], [0.35, 0.42]]) { const [x, y, z] = at(f, s, 0.17); cyl(B, 'dark', x, y, z, 0.17, 0.17, 0.1, 10, 0, 0, Math.PI / 2); B.m.get('dark').at(-1).applyMatrix4(new THREE.Matrix4()); }
    { const [x, y, z] = at(0.12, 0, 0.56); const g = new THREE.CylinderGeometry(0.17, 0.23, len, 12); T(g, 0, 0, 0, Math.PI / 2); T(g, x, y, z, 0, ang); B.add(key, g);
      const [x2, y2, z2] = at(0.12 + len / 2 + 0.01, 0, 0.56); const r = new THREE.TorusGeometry(0.18, 0.04, 6, 12); T(r, x2, y2, z2, 0, ang); B.add(key, r);
      const [x3, y3, z3] = at(0.12 - len / 2 - 0.08, 0, 0.56); sph(B, key, x3, y3, z3, 0.1, 1, 1, 1, 8); }
  }
  function mkFurniture(s) {
    const B = batches[s.L]; let cx, cz, sx, sz;
    if (s.box) { cx = (s.box[0] + s.box[1]) / 2; cz = (s.box[2] + s.box[3]) / 2; sx = s.box[1] - s.box[0]; sz = s.box[3] - s.box[2]; } else { [cx, cz] = s.circle; sx = sz = s.circle[2] * 2; }
    const h = s.h;
    switch (s.kind) {
      case 'desk': box(B, 'wood', cx, h - 0.05, cz, sx, 0.1, sz, 0, 1.2); for (const a of [-1, 1]) for (const b of [-1, 1]) box(B, 'dark', cx + a * (sx / 2 - 0.12), (h - 0.1) / 2, cz + b * (sz / 2 - 0.12), 0.14, h - 0.1, 0.14);
        box(B, 'dark', cx, h - 0.28, cz + sz / 2 - 0.1, sx - 0.3, 0.3, 0.06); box(B, 'cloth', cx - 0.4, h + 0.005, cz + 0.1, 0.7, 0.012, 0.5, 0.2); box(B, 'parch', cx + 0.5, h + 0.005, cz - 0.2, 0.55, 0.012, 0.4, -0.3);
        cyl(B, 'cloth', cx + 1.1, h + 0.13, cz + 0.55, 0.04, 0.04, 0.26, 8); sph(B, 'flame', cx + 1.1, h + 0.3, cz + 0.55, 0.035, 1, 1.5, 1, 6); sph(B, 'iron', cx - 1.0, h + 0.07, cz - 0.5, 0.06, 1, 1, 1, 8); break;
      case 'bed': box(B, 'dark', cx, 0.28, cz, sx, 0.22, sz, 0, 1.2); box(B, 'dark', cx - sx / 2 + 0.06, 0.55, cz, 0.12, 0.9, sz); box(B, 'cloth', cx + 0.1, 0.5, cz, sx - 0.4, 0.22, sz - 0.2); box(B, 'red', cx + 0.5, 0.63, cz, sx * 0.55, 0.06, sz - 0.14); box(B, 'cloth', cx - sx / 2 + 0.5, 0.66, cz, 0.55, 0.14, sz * 0.7); break;
      case 'chest': box(B, 'wood', cx, h * 0.3, cz, sx, h * 0.6, sz, 0, 1.0); { const g = new THREE.CylinderGeometry(sz / 2, sz / 2, sx, 14, 1, false, 0, Math.PI); T(g, 0, 0, 0, 0, 0, Math.PI / 2); g.scale(1, 0.42, 1); B.add('wood', T(g, cx, h * 0.6, cz)); }
        for (const o of [-0.35, 0.35]) box(B, 'iron', cx + o * sx, h * 0.45, cz, 0.08, h * 0.95, sz + 0.03); box(B, 'brass', cx, h * 0.55, cz + sz / 2 + 0.02, 0.14, 0.16, 0.04); break;
      case 'shelf': { box(B, 'dark', cx, h / 2, cz, sx, h, sz * 0.35, 0, 1.2); const along = sx > sz; for (let k = 0; k < 4; k++) { const y = 0.25 + k * (h - 0.35) / 3; box(B, 'wood', cx, y, cz, sx, 0.06, sz); const n = Math.floor(sx / 0.22); for (let i = 0; i < n && k < 3; i++) { const bx = cx - sx / 2 + 0.15 + i * 0.22; if ((i * 7 + k * 3) % 5 === 0) continue; box(B, ['bookA', 'bookB', 'bookC', 'bookD'][(i + k) % 4], bx, y + 0.19, cz, 0.14, 0.32 - ((i * 3) % 4) * 0.02, sz * 0.55); } } void along; break; }
      case 'cannon': { const side = cz < 0 ? -1 : 1; cannon(B, cx, cz, side > 0 ? 0 : Math.PI, 'iron', 1.5); if (s.gun) { const w = lerp(hull(1, cx), hull(2, cx), 0.4) - 0.04; box(B, 'portLid', cx, 1.1, side * w, 1.0, 0.85, 0.1); } break; }
      case 'barrels': { const n = Math.max(1, Math.floor(sx / 0.85)), m = Math.max(1, Math.floor(sz / 0.85)); for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) barrel(B, cx - sx / 2 + (i + 0.5) * sx / n, cz - sz / 2 + (j + 0.5) * sz / m, Math.min(sx / n, sz / m) * 0.46, h); break; }
      case 'powder': { const n = Math.max(1, Math.floor(sx / 0.8)), m = Math.max(1, Math.floor(sz / 0.8)); for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const bx = cx - sx / 2 + (i + 0.5) * sx / n, bz = cz - sz / 2 + (j + 0.5) * sz / m, r = Math.min(sx / n, sz / m) * 0.44; barrel(B, bx, bz, r, 0.55, 'powder'); if ((i + j) % 2 === 0) { const g = new THREE.LatheGeometry([new THREE.Vector2(r * .82, 0), new THREE.Vector2(r * 1.06, .27), new THREE.Vector2(r * .82, .55)], 12); B.add('powder', T(g, bx, 0.56, bz)); } } break; }
      case 'capstan': cyl(B, 'wood', cx, 0.5, cz, 0.45, 0.55, 1.0, 14); cyl(B, 'dark', cx, 1.05, cz, 0.6, 0.6, 0.1, 14); for (let k = 0; k < 4; k++) rod(B, 'wood', cx, 1.1, cz, cx + Math.cos(k * Math.PI / 2) * 1.5, 1.1, cz + Math.sin(k * Math.PI / 2) * 1.5, 0.05); tor(B, 'rope', cx, 0.3, cz, 0.55, 0.07, Math.PI / 2); break;
      case 'windlass': for (const o of [-1, 1]) box(B, 'dark', cx, 0.55, cz + o * 0.85, 0.5, 1.1, 0.14); rod(B, 'wood', cx, 0.9, cz - 0.8, cx, 0.9, cz + 0.8, 0.27, 0.27, 12); tor(B, 'rope', cx, 0.9, cz, 0.3, 0.06, 0, 0, 0); for (let k = 0; k < 4; k++) rod(B, 'iron', cx + 0.05, 0.9, cz - 0.8 + k * 0.5, cx + 0.5, 0.9 + (k % 2 ? 0.35 : -0.35), cz - 0.8 + k * 0.5, 0.035); box(B, 'iron', cx + 0.7, 0.18, cz, 0.5, 0.36, 0.5); break;
      case 'crates': { const n = Math.max(1, Math.round(sx / 0.9)), m = Math.max(1, Math.round(sz / 0.9)), cs = Math.min(sx / n, sz / m); for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const bx = cx - sx / 2 + (i + 0.5) * sx / n, bz = cz - sz / 2 + (j + 0.5) * sz / m; box(B, 'crate', bx, cs / 2, bz, cs * 0.98, cs, cs * 0.98, (i * 5 + j * 3) * 0.07); if (h > 1.2 && (i + j) % 2 === 0) box(B, 'crate', bx, cs * 1.5, bz, cs * 0.8, cs * 0.8, cs * 0.8, (i + j) * 0.31); } break; }
      case 'wheel': box(B, 'dark', cx + 0.15, 0.45, cz, 0.7, 0.9, 0.5, 0, 1.2); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; rod(B, 'wood', cx, 1.28, cz, cx, 1.28 + Math.sin(a) * 0.82, cz + Math.cos(a) * 0.82, 0.035); sph(B, 'brass', cx, 1.28 + Math.sin(a) * 0.82, cz + Math.cos(a) * 0.82, 0.055, 1, 1, 1, 6); sph(B, 'wood', cx, 1.28 + Math.sin(a) * 0.62, cz + Math.cos(a) * 0.62, 0.04, 1, 1, 1, 6); }
        tor(B, 'dark', cx, 1.28, cz, 0.62, 0.05, 0, Math.PI / 2, 0, 24); cyl(B, 'brass', cx - 0.05, 1.28, cz, 0.1, 0.1, 0.18, 10, 0, 0, Math.PI / 2); sph(B, 'glass', cx + 0.15, 0.95, cz - 0.6, 0.12, 1, 1, 1, 8); break;
      case 'lantern_post': cyl(B, 'iron', cx, 1.0, cz, 0.05, 0.07, 2.0, 8); addLamp(s.L, cx, 2.1, cz); break;
      case 'mast': if (s.L <= 1) { cyl(B, 'mast', cx, 1.5, cz, s.circle[2] * 0.9, s.circle[2], 3.0, 14); tor(B, 'iron', cx, 0.8, cz, s.circle[2] * 1.02, 0.04, Math.PI / 2); tor(B, 'iron', cx, 2.1, cz, s.circle[2] * 0.97, 0.04, Math.PI / 2); } break;
      case 'hammock': { const along = sx > sz; const g = new THREE.SphereGeometry(1, 14, 8); T(g, 0, 0, 0, 0, 0, 0, along ? sx * 0.5 : sz * 0.5, 0.2, along ? sz * 0.5 : sx * 0.5); B.add('cloth', T(g, cx, 0.62, cz, 0, along ? 0 : Math.PI / 2 * 0, 0));
        for (const e of [-1, 1]) { const ex = along ? cx + e * (sx / 2 + 0.05) : cx, ez = along ? cz : cz + e * (sz / 2 + 0.05); rod(B, 'dark', ex, 0, ez, ex, 1.5, ez, 0.045); rod(B, 'rope', ex, 1.45, ez, along ? cx + e * sx * 0.35 : cx, 0.75, along ? cz : cz + e * sz * 0.35, 0.012); }
        box(B, 'blue', cx + (along ? 0.3 : 0), 0.78, cz + (along ? 0 : 0.3), along ? sx * 0.5 : sz * 0.5, 0.05, along ? sz * 0.55 : sx * 0.55); break; }
      case 'table': { const tw = sx, td = sz; box(B, 'wood', cx, h - 0.04, cz, tw, 0.08, td, 0, 1.2); for (const a of [-1, 1]) for (const b of [-1, 1]) box(B, 'dark', cx + a * (tw / 2 - 0.12), (h - 0.08) / 2, cz + b * (td / 2 - 0.12), 0.12, h - 0.08, 0.12);
        for (const b of [-1, 1]) box(B, 'wood', cx, 0.28, cz + b * (td / 2 + 0.3), tw * 0.9, 0.07, 0.32), (box(B, 'dark', cx - tw * 0.35, 0.14, cz + b * (td / 2 + 0.3), 0.1, 0.28, 0.28), box(B, 'dark', cx + tw * 0.35, 0.14, cz + b * (td / 2 + 0.3), 0.1, 0.28, 0.28));
        for (const [a, b] of [[-0.3, -0.2], [0.35, 0.25], [0, 0.3]]) { cyl(B, 'brass', cx + a * tw, h + 0.07, cz + b * td, 0.06, 0.05, 0.14, 8); }
        cyl(B, 'iron', cx, h + 0.04, cz, 0.16, 0.16, 0.04, 10); sph(B, 'flame', cx, h + 0.32, cz, 0.04, 1, 1.4, 1, 6); cyl(B, 'cloth', cx, h + 0.19, cz, 0.035, 0.035, 0.24, 6); break; }
      case 'stove': box(B, 'stone', cx, h * 0.45, cz, sx, h * 0.9, sz, 0, 0.8); box(B, 'iron', cx, h * 0.93, cz, sx + 0.1, 0.1, sz + 0.1); box(B, 'iron', cx, h * 0.45, cz + sz / 2 + 0.02, 0.9, 0.6, 0.04); box(B, 'glow', cx, h * 0.38, cz + sz / 2 + 0.04, 0.6, 0.3, 0.02);
        cyl(B, 'iron', cx - sx / 4, 2.2, cz, 0.13, 0.13, 3.0, 10); for (let k = 0; k < 3; k++) { cyl(B, 'iron', cx + sx / 4 - k * 0.7 + 0.4, h + 0.15, cz, 0.22, 0.26, 0.2, 10); } cyl(B, 'iron', cx + 0.4, h + 0.36, cz, 0.28, 0.26, 0.2, 10); break;
      case 'cot': box(B, 'dark', cx, 0.28, cz, sx, 0.08, sz); for (const a of [-1, 1]) for (const b of [-1, 1]) box(B, 'dark', cx + a * (sx / 2 - 0.05), 0.14, cz + b * (sz / 2 - 0.05), 0.07, 0.28, 0.07); box(B, 'cloth', cx, 0.38, cz, sx - 0.1, 0.12, sz - 0.1); box(B, 'blue', cx + 0.4, 0.45, cz, sx * 0.55, 0.04, sz - 0.14); box(B, 'cloth', cx - sx / 2 + 0.4, 0.5, cz, 0.45, 0.12, sz * 0.6); break;
      case 'pump': box(B, 'dark', cx, 0.15, cz, sx, 0.3, sz); cyl(B, 'iron', cx, 0.8, cz, 0.2, 0.22, 1.4, 12); rod(B, 'iron', cx, 1.35, cz, cx + 0.9, 1.15, cz, 0.04); sph(B, 'iron', cx + 0.95, 1.12, cz, 0.07, 1, 1, 1, 6); cyl(B, 'iron', cx, 0.2, cz + 0.4, 0.07, 0.07, 0.5, 6, Math.PI / 2); break;
      case 'balls': for (let k = 0; k < 3; k++) for (let i = 0; i < 3 - k; i++) for (let j = 0; j < 3 - k; j++) sph(B, 'iron', cx - 0.35 + (i + k * 0.5) * 0.3, 0.12 + k * 0.23, cz - 0.35 + (j + k * 0.5) * 0.3, 0.14, 1, 1, 1, 8); break;
      case 'bars': { const alongZ = sz > sx; const len = alongZ ? sz : sx, n = Math.round(len / 0.26); for (let i = 0; i <= n; i++) { const o = -len / 2 + i * len / n; cyl(B, 'iron', alongZ ? cx : cx + o, 1.0, alongZ ? cz + o : cz, 0.035, 0.035, 2.0, 6); }
        box(B, 'iron', cx, 1.95, cz, alongZ ? 0.1 : len, 0.1, alongZ ? len : 0.1); box(B, 'iron', cx, 0.1, cz, alongZ ? 0.1 : len, 0.1, alongZ ? len : 0.1); box(B, 'iron', cx, 1.0, cz, alongZ ? 0.06 : len, 0.06, alongZ ? len : 0.06); break; }
      default: break;
    }
  }
  for (const s of SOLIDS) mkFurniture(s);
  // wall sconces along the hull (they also feed the moving lantern lights)
  for (const [lvl, xs] of [[0, [8, 16, 24, 32, 40, 47, 52]], [1, [5, 10, 17, 23, 31, 37, 44, 50, 55]], [2, [3, 8, 12, 50, 55, 59]], [3, [4, 9, 14]]])
    for (const x of xs) for (const s of [-1, 1]) addLamp(lvl, x, 1.7, s * (inner(lvl, x) - 0.12));
  for (const [x, z] of [[19.5, -1.8], [19.5, 1.8], [45.4, 0]]) addLamp(2, x, 2.0, z);

  // ---------------- portals: stairs / ladders ----------------
  for (const p of portals) {
    const lo = p.lo, up = p.up, B = batches[lo.L], rise = LEVEL_Y[up.L] - LEVEL_Y[lo.L], rope = up.L === 4;
    if (p.stairs) {
      const n = Math.ceil(rise / 0.2), dx = up.x - lo.x, dz = up.z - lo.z, run = Math.hypot(dx, dz), ry = Math.atan2(dx, dz);
      for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, top = rise * (i + 1) / n; box(B, 'wood', lo.x + dx * t, top / 2, lo.z + dz * t, 1.5, top, run / n + 0.02, ry, 1.0); }
      for (const s of [-0.8, 0.8]) { const ox = Math.cos(ry) * s, oz = -Math.sin(ry) * s; rod(B, 'dark', lo.x + ox, 0.95, lo.z + oz, up.x + ox, rise + 0.95, up.z + oz, 0.04); rod(B, 'dark', lo.x + ox, 0.0, lo.z + oz, lo.x + ox, 0.95, lo.z + oz, 0.04); rod(B, 'dark', up.x + ox, rise, up.z + oz, up.x + ox, rise + 0.95, up.z + oz, 0.04); }
    } else {
      const mx = (up.x + lo.x) / 2, mz = (up.z + lo.z) / 2, tx = up.x - lo.x, tz = up.z - lo.z, lean = rope ? 0 : 0.25;
      const ax = mx - tx * 0.5 - (rope ? 0 : 0.2), az = mz - tz * 0.5, bx = mx + tx * 0.5, bz = mz + tz * 0.5; const px = -tz, pz = tx, pl = Math.hypot(px, pz) || 1; const nx = (pz === 0 && px === 0) ? 0 : px / pl, nz = (pz === 0 && px === 0) ? 1 : pz / pl;
      const wd = rope ? 0.32 : 0.28; void lean;
      for (const s of [-1, 1]) rod(B, rope ? 'rope' : 'wood', ax + nx * wd * s, 0, az + nz * wd * s, bx + nx * wd * s, rise + 0.85, bz + nz * wd * s, rope ? 0.02 : 0.035, rope ? 0.02 : 0.035, 5);
      const n = Math.floor(rise / 0.34); for (let i = 1; i <= n; i++) { const t = i * 0.34 / (rise + 0.85); const x = lerp(ax, bx, t), z = lerp(az, bz, t); rod(B, 'wood', x + nx * wd, i * 0.34, z + nz * wd, x - nx * wd, i * 0.34, z - nz * wd, 0.022, 0.022, 5); }
    }
  }
  // glowing pads + arrows
  const arrowUp = TX.toTex(TX.arrowCanvas(true)), arrowDn = TX.toTex(TX.arrowCanvas(false)); const padMeshes = [];
  for (const p of portals) for (const en of p.e) {
    const goingUp = en === p.lo; const g = new THREE.Group(); g.position.set(en.x, 0.04, en.z);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.68, 28), new THREE.MeshBasicMaterial({ color: 0xffb84a, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })); ring.rotation.x = -Math.PI / 2;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.5, 24), new THREE.MeshBasicMaterial({ color: 0xffb84a, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false })); disc.rotation.x = -Math.PI / 2;
    const arrow = new THREE.Sprite(new THREE.SpriteMaterial({ map: goingUp ? arrowUp : arrowDn, transparent: true, depthWrite: false })); arrow.scale.set(0.7, 0.7, 1); arrow.position.y = 1.15; arrow.userData.base = 1.15;
    g.add(ring, disc, arrow); levels[en.L].add(g); padMeshes.push(arrow);
  }

  // ---------------- batches -> meshes ----------------
  for (let l = 0; l < LVL_N; l++) batches[l].build(mats, levels[l]);

  // ---------------- masts, rigging, sails ----------------
  const MAST = [
    { b: [31, 6, 0], t: [30, 36, 0], r1: 0.95, r2: 0.34 },
    { b: [51.5, 6, 0], t: [50.4, 31, 0], r1: 0.78, r2: 0.3 },
    { b: [12, 8.6, 0], t: [11.2, 28.5, 0], r1: 0.6, r2: 0.24 },
  ];
  const mastAt = (m, y) => { const t = (y - m.b[1]) / (m.t[1] - m.b[1]); return lerp(m.b[0], m.t[0], t); };
  for (const m of MAST) {
    rod(rigB, 'mast', m.b[0], m.b[1], 0, m.t[0], m.t[1], 0, m.r1, m.r2, 14);
    for (let y = m.b[1] + 1.2; y < m.t[1] - 2; y += 3.4) { const x = mastAt(m, y), r = lerp(m.r1, m.r2, (y - m.b[1]) / (m.t[1] - m.b[1])); tor(rigB, 'iron', x, y, 0, r * 1.04, 0.035, Math.PI / 2); }
    sph(rigB, 'brass', m.t[0], m.t[1] + 0.15, 0, 0.22, 1, 1, 1, 10);
    const base = new THREE.CylinderGeometry(m.r1 * 1.5, m.r1 * 1.6, 0.35, 14); rigB.add('dark', T(base, m.b[0], m.b[1] + 0.17, 0));   // mast step / fife rail
    for (let k = 0; k < 8; k++) { const a = k * TAU / 8; rod(rigB, 'wood', m.b[0] + Math.cos(a) * m.r1 * 1.5, m.b[1] + 0.35, Math.sin(a) * m.r1 * 1.5, m.b[0] + Math.cos(a) * m.r1 * 1.5, m.b[1] + 0.9, Math.sin(a) * m.r1 * 1.5, 0.03); }
  }
  const yard = (m, y, hw) => { const x = mastAt(m, y); rod(sailB, 'wood', x, y, -hw, x, y, hw, 0.2, 0.2, 8); for (const s of [-1, 1]) sph(sailB, 'dark', x, y, s * hw, 0.2, 1, 1, 1, 8); };
  yard(MAST[0], 22.4, 7.8); yard(MAST[0], 31.4, 5.4); yard(MAST[1], 21.4, 6.5); yard(MAST[1], 28.4, 4.6);
  { const x = mastAt(MAST[0], 16.2); rod(sailB, 'wood', x, 16.2, -6.8, x, 16.2, 6.8, 0.14, 0.14, 6); }
  rod(sailB, 'wood', 11.6, 16.9, 0, 0.8, 16.9, 0, 0.16, 0.12, 8); rod(sailB, 'wood', 11.4, 25.0, 0, 4.2, 22.4, 0, 0.12, 0.09, 8);   // boom + gaff
  rod(rigB, 'mast', 60.6, 7.0, 0, 74.2, 13.6, 0, 0.42, 0.22, 10);                                                                      // bowsprit
  // figurehead: a carved dragon-ish prow ornament
  sph(rigB, 'brass', 61.4, 7.6, 0, 0.3, 1.5, 1, 0.8, 10); rod(rigB, 'brass', 61.4, 7.6, 0, 62.8, 8.5, 0, 0.12, 0.05);
  // sails
  const sailGrid = (pts, nu, nv, belly, fn) => {   // fn(u,v) -> [x,y,z]
    const pos = [], uv = [], idx = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const u = i / nu, v = j / nv, p = fn(u, v); pos.push(p[0], p[1], p[2]); uv.push(u, v); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i; idx.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); void pts; void belly; return g;
  };
  const square = (m, yFoot, yHead, wFoot, wHead, bel) => sailGrid(0, 14, 10, bel, (u, v) => { const y = lerp(yFoot, yHead, v), w = lerp(wFoot, wHead, v), uu = u * 2 - 1; return [mastAt(m, y) + 0.45 + bel * (1 - uu * uu) * (0.35 + 0.65 * Math.sin(Math.PI * (0.1 + 0.9 * v))), y, uu * w]; });
  const sails = [square(MAST[0], 15.7, 22.2, 6.6, 7.6, 2.2), square(MAST[0], 26.4, 31.2, 4.4, 5.2, 1.6), square(MAST[1], 15.6, 21.2, 5.6, 6.3, 1.9), square(MAST[1], 24.2, 28.2, 3.6, 4.4, 1.3)];
  { const A = [11.4, 17.0], B2 = [11.3, 24.8], C = [4.4, 22.3], D = [1.0, 17.0]; sails.push(sailGrid(0, 12, 10, 0, (u, v) => { const lo = [lerp(A[0], D[0], u), lerp(A[1], D[1], u)], hi = [lerp(B2[0], C[0], u), lerp(B2[1], C[1], u)]; return [lerp(lo[0], hi[0], v), lerp(lo[1], hi[1], v), 0.2 + 1.2 * Math.sin(Math.PI * u) * Math.sin(Math.PI * v)]; })); }
  { const Tk = [73.2, 13.7, 0], H = [51.6, 29.0, 0], C = [58.5, 17.6, 0]; const pos = [], uv = [], idx = [], n = 9; const id = {};
    for (let a = 0; a <= n; a++) for (let b = 0; b <= n - a; b++) { const x = Tk[0] + (a / n) * (H[0] - Tk[0]) + (b / n) * (C[0] - Tk[0]), y = Tk[1] + (a / n) * (H[1] - Tk[1]) + (b / n) * (C[1] - Tk[1]); id[a + ',' + b] = pos.length / 3; pos.push(x + 0.3, y, 0.9 * Math.sin(Math.PI * a / n) * Math.sin(Math.PI * (a + b) / n) * (1 - 0.2)); uv.push(a / n, b / n); }
    for (let a = 0; a < n; a++) for (let b = 0; b < n - a; b++) { idx.push(id[a + ',' + b], id[(a + 1) + ',' + b], id[a + ',' + (b + 1)]); if (b < n - a - 1) idx.push(id[(a + 1) + ',' + b], id[(a + 1) + ',' + (b + 1)], id[a + ',' + (b + 1)]); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); sails.push(g); }
  for (const g of sails) { const m = new THREE.Mesh(g, sailMat); rigSail.add(m); }
  // rigging lines
  { const pts = []; const L2 = (a, b) => pts.push(...a, ...b);
    for (const [mi, hw, ytop] of [[0, 7.3, 21.8], [1, 7.2, 20.8], [2, 3.2, 24]]) { const m = MAST[mi], yb = mi === 2 ? 9.4 : 7.2;
      for (const s of [-1, 1]) { const xs = [-1.6, -0.55, 0.55, 1.6]; for (const dx of xs) L2([m.b[0] + dx, yb, s * hw], [mastAt(m, ytop - 1 + dx * 0.2), ytop, s * 0.3]);
        for (let y = yb + 1.3; y < Math.min(ytop - 1, 15.2); y += 1.1) { const t = (y - yb) / (ytop - yb); const e = (dx) => [lerp(m.b[0] + dx, mastAt(m, ytop - 1 + dx * 0.2), t), y, lerp(s * hw, s * 0.3, t)]; L2(e(-1.6), e(1.6)); } } }
    L2([30, 36, 0], [50.4, 31, 0]); L2([50.4, 31, 0], [74.2, 13.6, 0]); L2([30, 35, 0], [11.2, 28.5, 0]); L2([11.2, 28.4, 0], [1.5, 8.4, 3]); L2([11.2, 28.4, 0], [1.5, 8.4, -3]); L2([30, 35, 0], [2.5, 7.2, 5]); L2([30, 35, 0], [2.5, 7.2, -5]);
    for (const m of [MAST[0], MAST[1]]) for (const s of [-1, 1]) { const y = m === MAST[0] ? 22.4 : 21.4; L2([mastAt(m, y), y, s * 7.8], [mastAt(m, y) + 6, 7.4, s * 7.2]); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); const ls = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x7a6a48 })); rigMast.add(ls); }
  // flags (waving)
  const flags = [];
  function flag(px, py, w, h, mat) { const g = new THREE.PlaneGeometry(w, h, 14, 4); g.translate(w / 2, 0, 0); const m = new THREE.Mesh(g, mat); m.position.set(px, py, 0); m.userData.base = g.attributes.position.array.slice(); m.userData.w = w; rigMast.add(m); flags.push(m); }
  flag(11.35, 27.0, 5.2, 3.4, flagMat); flag(30.05, 34.8, 4.0, 0.9, L({ color: 0x8b1a1a, side: THREE.DoubleSide })); flag(50.45, 29.6, 3.4, 0.8, L({ color: 0x8b1a1a, side: THREE.DoubleSide }));
  rigB.build(mats, rigMast); sailB.build(mats, rigSail);

  // ---------------- props that need game positions ----------------
  const lvPos = (pos) => { const l = lvOf(pos[1]); return [l, pos[0], pos[1] - l * DZ]; };
  const extra = Array.from({ length: LVL_N }, () => new Batch());
  function addVents(list) {
    for (const v of list) { const [l, x, z] = lvPos(v.pos), B = extra[l];
      box(B, 'iron', x, 0.025, z, 1.1, 0.05, 1.1); for (let i = -3; i <= 3; i++) box(B, 'steel', x, 0.06, z + i * 0.14, 1.0, 0.05, 0.05); box(B, 'dark', x, 0.07, z - 0.56, 1.2, 0.1, 0.1); box(B, 'dark', x, 0.07, z + 0.56, 1.2, 0.1, 0.1); box(B, 'dark', x - 0.56, 0.07, z, 0.1, 0.1, 1.0); box(B, 'dark', x + 0.56, 0.07, z, 0.1, 0.1, 1.0); }
    flush();
  }
  function addBell(pos) {
    const [l, x, z] = lvPos(pos), B = extra[l];
    cyl(B, 'dark', x, 0.9, z, 0.09, 0.11, 1.8, 8); box(B, 'dark', x, 0.2, z, 0.7, 0.4, 0.7); rod(B, 'dark', x, 1.78, z - 0.55, x, 1.78, z + 0.55, 0.07);
    const g = new THREE.LatheGeometry([new THREE.Vector2(0.06, 0.0), new THREE.Vector2(0.42, 0.02), new THREE.Vector2(0.36, 0.16), new THREE.Vector2(0.28, 0.4), new THREE.Vector2(0.14, 0.52), new THREE.Vector2(0.06, 0.56)], 18); g.scale(1, 1, 1); B.add('brass', T(g, x, 1.1, z, Math.PI, 0, 0));
    sph(B, 'brass', x, 1.14, z, 0.06, 1, 1, 1, 6); rod(B, 'rope', x, 1.66, z, x, 1.2, z, 0.015); cyl(B, 'rope', x + 0.4, 0.8, z + 0.0, 0.03, 0.03, 1.4, 6, 0, 0, 0.0); sph(B, 'red', x + 0.4, 0.15, z, 0.09, 1, 1.2, 1, 8); flush();
  }
  function addMapStand(pos, key = 'parch') {
    const [l, x, z] = lvPos(pos), B = extra[l];
    for (const a of [-1, 1]) rod(B, 'dark', x + a * 0.55, 0, z - 0.35, x + a * 0.3, 0.95, z, 0.04); rod(B, 'dark', x, 0, z + 0.4, x, 0.95, z, 0.04); box(B, 'dark', x, 0.96, z, 1.35, 0.06, 0.95, 0, 0, -0.35);
    const g = new THREE.PlaneGeometry(1.2, 0.8); g.rotateX(-Math.PI / 2 + 0.35); B.add(key, T(g, x, 1.0, z - 0.02)); cyl(B, 'brass', x + 0.52, 1.07, z + 0.2, 0.1, 0.1, 0.04, 14); sph(B, 'flame', x + 0.52, 1.1, z + 0.2, 0.025, 1, 1, 1, 6); flush();
  }
  function addSpyglass(pos) {
    const [l, x, z] = lvPos(pos), B = extra[l];
    cyl(B, 'dark', x, 0.5, z, 0.09, 0.16, 1.0, 8); box(B, 'dark', x, 0.03, z, 0.7, 0.06, 0.7); sph(B, 'brass', x, 1.05, z, 0.1, 1, 1, 1, 8);
    rod(B, 'brass', x - 0.55, 1.18, z - 0.28, x + 0.55, 1.34, z + 0.28, 0.1, 0.075, 10); rod(B, 'brass', x + 0.5, 1.33, z + 0.25, x + 0.85, 1.39, z + 0.4, 0.065, 0.06, 10); sph(B, 'glass', x + 0.88, 1.4, z + 0.41, 0.06, 1, 1, 1, 8);
    for (let k = 0; k < 3; k++) tor(B, 'dark', x - 0.2 + k * 0.35, 1.23 + k * 0.045, z - 0.1 + k * 0.1, 0.1, 0.012, 0, Math.atan2(0.56, -1.1), 0); flush();
  }
  function flush() { for (let l = 0; l < LVL_N; l++) extra[l].build(mats, levels[l]); }

  // ---------------- doors (sabotage gates) ----------------
  function buildDoors(doors) {
    const gateTex = mats.dark; for (const d of doors) {
      const [cx, cz, hx, hz] = d.rect, l = lvOf(cz), zl = cz - l * DZ; const gr = new THREE.Group();
      const B = new Batch(); const h = 2.4; box(B, 'dark', 0, 0, 0, hx * 2, h, hz * 2, 0, 1.0); const bw = Math.max(hx * 2, hz * 2);
      for (const y of [-0.8, 0, 0.8]) box(B, 'iron', 0, y, 0, hx * 2 + 0.04, 0.12, hz * 2 + 0.04); for (const o of [-1, 1]) box(B, 'iron', 0.0, 0, o * 0, hx * 2 + 0.05, h - 0.1, 0.03); void bw; void gateTex;
      B.build({ dark: new THREE.MeshLambertMaterial({ color: 0x7a2a1c, emissive: 0x2a0600, map: tex.dark, transparent: true, opacity: 0.94 }), iron: mats.iron }, gr);
      gr.position.set(cx, -1.3, zl); gr.visible = false; gr.userData = { t: 0, closed: false, y0: -1.3, rise: 2.45, lvl: l }; levels[l].add(gr); doorMeshes.set(d.id, gr);
    }
  }

  // ---------------- sea + sky ----------------
  const sea = new THREE.Group(); sea.name = 'sea'; root.add(sea);
  const nrm = TX.toTex(TX.seaNormalCanvas(), false); nrm.repeat.set(70, 70);
  const seaMat = new THREE.MeshStandardMaterial({ color: 0x0b2036, roughness: 0.4, metalness: 0.15, normalMap: nrm, normalScale: new THREE.Vector2(0.3, 0.3) });
  const seaMesh = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), seaMat); seaMesh.rotation.x = -Math.PI / 2; seaMesh.position.set(30, SEA_Y, 0); sea.add(seaMesh);
  // foam collar around the hull
  { const n = 90, pos = [], col = [], idx = []; let k = 0; for (const s of [1, -1]) { for (let i = 0; i <= n; i++) { const x = 4 + 51 * (1 - Math.cos(Math.PI * i / n)) / 2, w = keelW(x, SEA_Y) * 0.98; pos.push(x, SEA_Y + 0.02, s * w, x, SEA_Y + 0.02, s * (w + 1.5)); col.push(0.8, 0.88, 0.95, 0.35, 0.8, 0.88, 0.95, 0); }
      for (let i = 0; i < n; i++) { const a = k + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2, a, a + 2, a + 1, a + 1, a + 2, a + 3); } k += (n + 1) * 2; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(idx);
    const f = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide })); f.renderOrder = 1; sea.add(f); }
  // bow wave / stern wake
  const moonTex = TX.toTex(TX.moonCanvas()); const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex, fog: false, transparent: true, depthWrite: false })); moon.scale.set(70, 70, 1); moon.position.set(-130, 120, -170); moon.material.depthTest = false; moon.renderOrder = -1; root.add(moon);
  const moonLight = new THREE.DirectionalLight(0xa9bfff, 0.8); moonLight.position.set(-60, 90, -80); root.add(moonLight);
  const lampLights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffa953, 2.2, 11, 1.6); l.visible = false; root.add(l); return l; });

  // ---------------- runtime state ----------------
  let active = 2, lobby = false;
  function setActive(a, isLobby = false) {
    active = a; lobby = isLobby;
    for (let l = 0; l < LVL_N; l++) levels[l].visible = isLobby || l <= a;
    rigMast.visible = isLobby || a >= 2; for (const c of rigMast.children) c.visible = true; rigSail.visible = isLobby || a === 2 || a === 3;
    for (const hb of hullBands) { const want = (!isLobby && hb.lvl === a) ? THREE.BackSide : THREE.DoubleSide; const ms = hb.mesh.material; const wantMap = hb.lvl === a && !isLobby ? tex.hullIn : tex.hullOut; if (ms.side !== want || ms.map !== wantMap) { ms.side = want; ms.map = wantMap; ms.needsUpdate = true; } }
    moonLight.intensity = a >= 2 || isLobby ? 0.85 : 0.35;
    if (world.hemi) world.hemi.intensity = isLobby ? 0.85 : a >= 2 ? 0.95 : 0.8;
    if (world.sun) world.sun.intensity = 0;
  }
  const _lp = new THREE.Vector3();
  function update(t, fx, fz) {
    nrm.offset.set(t * 0.004, t * 0.006); 
    for (const f of flags) { const pos = f.geometry.attributes.position, b = f.userData.base, w = f.userData.w; for (let i = 0; i < pos.count; i++) { const x = b[i * 3], k = x / w; pos.setZ(i, Math.sin(x * 1.5 - t * 4.2 + b[i * 3 + 1]) * 0.35 * k + Math.sin(x * 0.7 - t * 2.1) * 0.15 * k); pos.setY(i, b[i * 3 + 1] + Math.sin(x * 1.1 - t * 3.3) * 0.08 * k); } pos.needsUpdate = true; }
    for (const a of padMeshes) a.position.y = a.userData.base + Math.sin(t * 3 + a.parent.position.x) * 0.1;
    const alvl = lobby ? -1 : active;
    for (const r of roofs) {
      const want = 1; void alvl;
      r.cur += (want - r.cur) * 0.12; r.mat.opacity = r.cur; r.mat.depthWrite = r.cur > 0.95; r.grp.visible = roofsOn && r.cur > 0.02;
    }
    // 3 lantern lights follow the nearest wall lamps on the player's deck
    const lvl = lobby ? 2 : active; const list = lamps[lvl] || []; const cand = list.map((l) => ({ l, d: (l.x - fx) ** 2 + (l.z - fz) ** 2 })).sort((a, b) => a.d - b.d).slice(0, 3);
    lampLights.forEach((pl, i) => { const c = cand[i]; if (!c || lobby) { pl.visible = false; return; } pl.visible = true; pl.position.set(c.l.x, LEVEL_Y[lvl] + c.l.y, c.l.z); pl.intensity = (lvl >= 2 ? 1.9 : 3.2) * (0.92 + 0.08 * Math.sin(t * 9 + i * 2) + 0.04 * Math.sin(t * 23 + i)); }); void _lp;
  }
  // ceiling height of the roofed room around x on the active deck (0 = open sky)
  const indoor = (fx) => { if (lobby) return 0; for (const r of roofs) if (r.lvl === active && fx > r.xa && fx < r.xb) return r.ceil; return 0; };
  let roofsOn = true;
  function setRoofsVisible(v) { roofsOn = v; for (const r of roofs) r.grp.visible = v; }
  function dispose() { root.parent && root.parent.remove(root); world.disposeTree(root); }

  return { root, levels, setRoofsVisible, indoor, doorMeshes, portals, setActive, update, addVents, addBell, addMapStand, addSpyglass, buildDoors, dispose, lamps, get active() { return active; } };
}
