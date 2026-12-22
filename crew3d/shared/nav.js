// Shared navigation / collision grid. Used by BOTH the server (authoritative checks)
// and the browser client (prediction), so movement rules are identical on both sides.

function unpack(b64, n) {
  const bin = atob(b64);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = (bin.charCodeAt(i >> 3) >> (7 - (i & 7))) & 1;
  return out;
}

export class Nav {
  constructor(data) {
    this.m = data.meta;
    const n = this.m.W * this.m.H;
    this.walk = unpack(data.nav.walk, n);
    this.los = unpack(data.nav.los, n);
    this.S = this.m.S;
    // world bounds (used for ghosts)
    this.minX = (this.m.X0 - this.m.CX) * this.S;
    this.maxX = (this.m.X0 + this.m.W * this.m.CELL - this.m.CX) * this.S;
    this.maxZ = -(this.m.Y0 - this.m.CY) * this.S;
    this.minZ = -(this.m.Y0 + this.m.H * this.m.CELL - this.m.CY) * this.S;
  }
  col(x) { return Math.floor((x / this.S + this.m.CX - this.m.X0) / this.m.CELL); }
  row(z) { return Math.floor((this.m.CY - z / this.S - this.m.Y0) / this.m.CELL); }
  cellX(c) { return ((this.m.X0 + (c + 0.5) * this.m.CELL) - this.m.CX) * this.S; }
  cellZ(r) { return -((this.m.Y0 + (r + 0.5) * this.m.CELL) - this.m.CY) * this.S; }
  idx(x, z) {
    const c = this.col(x), r = this.row(z);
    if (c < 0 || r < 0 || c >= this.m.W || r >= this.m.H) return -1;
    return r * this.m.W + c;
  }
  walkable(x, z) { const i = this.idx(x, z); return i >= 0 && this.walk[i] === 1; }
  inBounds(x, z) { return x > this.minX && x < this.maxX && z > this.minZ && z < this.maxZ; }
  // true if the straight line between two points is not blocked by a wall
  losClear(x0, z0, x1, z1) {
    const dx = x1 - x0, dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const step = this.m.CELL * this.S * 0.9;
    const n = Math.ceil(len / step);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const k = this.idx(x0 + dx * t, z0 + dz * t);
      if (k < 0 || this.los[k] === 1) return false;
    }
    return true;
  }
  // Move with wall sliding. Returns [x, z].
  move(x, z, dx, dz) {
    if (this.walkable(x + dx, z + dz)) return [x + dx, z + dz];
    if (dx !== 0 && this.walkable(x + dx, z)) return [x + dx, z];
    if (dz !== 0 && this.walkable(x, z + dz)) return [x, z + dz];
    // try half steps (helps in corners)
    if (this.walkable(x + dx * 0.5, z + dz * 0.5)) return [x + dx * 0.5, z + dz * 0.5];
    return [x, z];
  }
  nearestWalkable(x, z, maxCells = 40) {
    if (this.walkable(x, z)) return [x, z];
    const c0 = this.col(x), r0 = this.row(z);
    for (let rad = 1; rad <= maxCells; rad++) {
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue;
          const c = c0 + dc, r = r0 + dr;
          if (c < 0 || r < 0 || c >= this.m.W || r >= this.m.H) continue;
          if (this.walk[r * this.m.W + c]) return [this.cellX(c), this.cellZ(r)];
        }
      }
    }
    return [x, z];
  }
}

export const CONST = {
  MAX_PLAYERS: 12,
  BASE_SPEED: 4.2,        // units / second
  USE_RANGE: 2.6,
  KILL_RANGE: 2.8,
  REPORT_RANGE: 4.0,
  BUTTON_RANGE: 3.2,
  VIEW_CREW: 11,
  VIEW_LIGHTS_OUT: 3.6,
  COLORS: [
    ['Red', '#d33a3a'], ['Blue', '#2f55d4'], ['Green', '#2c9c4b'], ['Pink', '#ee6fb4'],
    ['Orange', '#ee8a1f'], ['Yellow', '#e8d93a'], ['Black', '#3b4252'], ['White', '#e9edf2'],
    ['Purple', '#8040c9'], ['Brown', '#8b5a2b'], ['Cyan', '#35d0d6'], ['Lime', '#8ee03a'],
  ],
};
