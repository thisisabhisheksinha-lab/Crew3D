// Shared description of the "Pirate Galleon" map: hull shape, decks, rooms, furniture, stairs.
// Used by scripts/build_galleon.mjs (rasterises the nav grid) AND by public/js/galleon.js (builds the 3D ship),
// so the collision and what you see always match.
//
// Coordinates: x runs stern(0) -> bow(62), zl is across the ship (+ = starboard).
// In nav/game space every deck lives in its own band:  z = level * DZ + zl.
// The client converts back to a real stacked ship with toWorld().

export const DZ = 24;
export const LEVEL_Y = [0, 3.0, 6.0, 8.6, 24.0];
export const LEVEL_NAMES = ['Hold', 'Gun Deck', 'Main Deck', 'Quarterdeck', "Crow's Nest"];
export const WALL_H = 2.35;
export const HULL_T = 0.55;

const sup = (u, n) => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), n)), 1 / n);
// Outer half-width of the hull at a deck level
export function hull(L, x) {
  if (L === 0) { const u = (x - 29.5) / 25.5; return Math.abs(u) >= 1 ? 0 : 6.4 * sup(u, u < 0 ? 3.4 : 2.4); }
  if (L === 1) { const u = (x - 30) / 28.5; return Math.abs(u) >= 1 ? 0 : 7.1 * sup(u, u < 0 ? 3.0 : 2.0); }
  if (L === 2) { const u = (x - 31) / 31; return Math.abs(u) >= 1 ? 0 : 7.8 * sup(u, u < 0 ? 3.2 : 1.8); }
  if (L === 3) { return x >= 0.6 && x <= 19.6 ? hull(2, x) : 0; }
  if (L === 4) { const d = 2.9 * 2.9 - (x - 30) * (x - 30); return d > 0 ? Math.sqrt(d) : 0; }
  return 0;
}
export const inner = (L, x) => Math.max(0, hull(L, x) - HULL_T);

// ---------- rooms: rectangles [x0, x1, z0, z1] (z in local deck coords). Walkable = rects ∩ hull. ----------
const W = 12; // "full width"
export const ROOMS = {
  "Crow's Nest": { L: 4, rects: [[27.3, 32.7, -W, W]] },
  'Helm': { L: 3, rects: [[1.2, 18.6, -W, W]] },
  "Captain's Cabin": { L: 2, rects: [[0.8, 14.2, -W, W]] },
  'Main Deck': { L: 2, rects: [[15.0, 45.0, -W, W]] },
  'Forecastle': { L: 2, rects: [[46.0, 61.4, -W, W]] },
  'Quarters': { L: 1, rects: [[2.6, 13.6, -W, W]] },
  'Galley': { L: 1, rects: [[14.4, 26.2, -W, W]] },
  'Gun Deck': { L: 1, rects: [[27.0, 47.6, -W, W]] },
  'Sick Bay': { L: 1, rects: [[48.4, 57.6, -W, W]] },
  'Cargo Hold': { L: 0, rects: [[4.6, 21.8, -W, W]] },
  'Bilge': { L: 0, rects: [[22.6, 40.0, -W, W]] },
  'Powder Magazine': { L: 0, rects: [[40.8, 48.6, -W, W]] },
  'Brig': { L: 0, rects: [[49.4, 54.2, -W, W]] },
};
// Doorways between rooms (walkable connectors across the bulkhead gaps). door:true -> can be closed by sabotage.
export const DOORWAYS = [
  // Main deck level
  { id: 'dCab1', L: 2, rect: [14.2, 15.0, -4.4, -2.4], room: "Captain's Cabin" },
  { id: 'dCab2', L: 2, rect: [14.2, 15.0, 2.4, 4.4], room: "Captain's Cabin" },
  { id: 'dFore1', L: 2, rect: [45.0, 46.0, -5.6, -2.0] },
  { id: 'dFore2', L: 2, rect: [45.0, 46.0, 2.0, 5.6] },
  // Gun deck level
  { id: 'dQ1', L: 1, rect: [13.6, 14.4, -4.0, -2.2], room: 'Quarters' },
  { id: 'dQ2', L: 1, rect: [13.6, 14.4, 2.2, 4.0], room: 'Quarters' },
  { id: 'dG1', L: 1, rect: [26.2, 27.0, -4.0, -2.2], room: 'Galley' },
  { id: 'dG2', L: 1, rect: [26.2, 27.0, 2.2, 4.0], room: 'Galley' },
  { id: 'dS1', L: 1, rect: [47.6, 48.4, -3.4, -1.6], room: 'Sick Bay' },
  { id: 'dS2', L: 1, rect: [47.6, 48.4, 1.6, 3.4], room: 'Sick Bay' },
  // Hold level
  { id: 'dC1', L: 0, rect: [21.8, 22.6, -3.6, -1.8], room: 'Cargo Hold' },
  { id: 'dC2', L: 0, rect: [21.8, 22.6, 1.8, 3.6], room: 'Cargo Hold' },
  { id: 'dB1', L: 0, rect: [40.0, 40.8, -3.4, -1.6], room: 'Powder Magazine' },
  { id: 'dB2', L: 0, rect: [40.0, 40.8, 1.6, 3.4], room: 'Powder Magazine' },
  { id: 'dBr', L: 0, rect: [48.6, 49.4, -1.4, 1.4], room: 'Brig' },
];

// ---------- solid furniture (blocks walking, not sight). box: [x0,x1,z0,z1]; circle: [cx,cz,r] ----------
export const SOLIDS = [
  // Captain's cabin
  { L: 2, kind: 'desk', box: [6.0, 9.0, -1.2, 1.2], h: 0.95 },
  { L: 2, kind: 'bed', box: [1.6, 4.8, -5.2, -2.9], h: 0.8 },
  { L: 2, kind: 'chest', box: [11.2, 13.4, 3.2, 4.6], h: 0.8 },
  { L: 2, kind: 'shelf', box: [11.0, 13.6, -4.7, -3.7], h: 1.6 },
  // Main deck
  { L: 2, kind: 'mast', circle: [31, 0, 1.0], h: 16 },
  { L: 2, kind: 'cannon', box: [20.0, 22.6, -6.6, -5.5], h: 0.9, rot: 0 },
  { L: 2, kind: 'cannon', box: [27.0, 29.6, -6.6, -5.5], h: 0.9, rot: 0 },
  { L: 2, kind: 'cannon', box: [36.0, 38.6, -6.6, -5.5], h: 0.9, rot: 0 },
  { L: 2, kind: 'cannon', box: [20.0, 22.6, 5.5, 6.6], h: 0.9, rot: 0 },
  { L: 2, kind: 'cannon', box: [27.0, 29.6, 5.5, 6.6], h: 0.9, rot: 0 },
  { L: 2, kind: 'cannon', box: [36.0, 38.6, 5.5, 6.6], h: 0.9, rot: 0 },
  { L: 2, kind: 'barrels', box: [16.2, 18.0, -6.4, -4.8], h: 1.0 },
  { L: 2, kind: 'barrels', box: [40.4, 42.4, 4.6, 6.4], h: 1.0 },
  { L: 2, kind: 'capstan', circle: [43.2, 0, 0.7], h: 1.1 },
  // Forecastle
  { L: 2, kind: 'mast', circle: [51.5, 0, 0.75], h: 13 },
  { L: 2, kind: 'windlass', box: [55.0, 57.0, -1.0, 1.0], h: 1.0 },
  { L: 2, kind: 'crates', box: [47.2, 49.0, 4.4, 6.0], h: 1.1 },
  { L: 2, kind: 'crates', box: [47.2, 49.0, -6.0, -4.4], h: 1.1 },
  // Helm
  { L: 3, kind: 'wheel', circle: [5.6, 0, 0.8], h: 1.6 },
  { L: 3, kind: 'mast', circle: [12.0, 0, 0.55], h: 14 },
  { L: 3, kind: 'barrels', box: [15.4, 17.2, -1.0, 1.0], h: 1.0 },
  { L: 3, kind: 'lantern_post', circle: [2.6, -3.4, 0.2], h: 2.2 },
  { L: 3, kind: 'lantern_post', circle: [2.6, 3.4, 0.2], h: 2.2 },
  // Crow's nest
  { L: 4, kind: 'mast', circle: [30, 0, 0.6], h: 6 },
  // Quarters (hammocks / table)
  { L: 1, kind: 'hammock', box: [3.4, 6.6, -3.5, -2.3], h: 0.7 },
  { L: 1, kind: 'hammock', box: [3.4, 6.6, 2.3, 3.5], h: 0.7 },
  { L: 1, kind: 'table', box: [8.0, 10.6, -1.0, 1.0], h: 0.9 },
  { L: 1, kind: 'hammock', box: [10.6, 13.0, -5.8, -4.6], h: 0.7 },
  { L: 1, kind: 'chest', box: [10.8, 12.8, 4.6, 5.8], h: 0.8 },
  // Galley
  { L: 1, kind: 'stove', box: [16.6, 20.6, -6.0, -4.6], h: 1.3 },
  { L: 1, kind: 'table', box: [20.6, 23.4, -0.9, 0.9], h: 0.9 },
  { L: 1, kind: 'barrels', box: [22.8, 25.0, 4.6, 6.0], h: 1.0 },
  { L: 1, kind: 'shelf', box: [22.4, 25.6, -6.2, -5.2], h: 1.7 },
  // Gun deck (two rows of cannons)
  ...[29.5, 33.5, 37.5, 41.5, 45.2].flatMap((x) => [
    { L: 1, kind: 'cannon', box: [x - 1.2, x + 1.2, -5.7, -4.5], h: 0.9, gun: true },
    { L: 1, kind: 'cannon', box: [x - 1.2, x + 1.2, 4.5, 5.7], h: 0.9, gun: true },
  ]),
  { L: 1, kind: 'mast', circle: [31, 0, 0.9], h: 3 },
  { L: 1, kind: 'mast', circle: [51.5, 0, 0.7], h: 3 },
  // Sick bay
  { L: 1, kind: 'cot', box: [49.6, 52.6, 2.2, 3.7], h: 0.6 },
  { L: 1, kind: 'cot', box: [49.6, 52.6, -3.7, -2.2], h: 0.6 },
  // Cargo hold
  { L: 0, kind: 'crates', box: [6.0, 8.2, -2.4, -0.6], h: 1.3 },
  { L: 0, kind: 'crates', box: [9.6, 12.6, 2.4, 4.4], h: 1.5 },
  { L: 0, kind: 'barrels', box: [13.6, 16.4, -4.6, -2.8], h: 1.1 },
  { L: 0, kind: 'crates', box: [17.6, 19.8, 3.2, 5.0], h: 1.4 },
  { L: 0, kind: 'barrels', box: [18.0, 20.4, -5.2, -3.8], h: 1.0 },
  { L: 0, kind: 'mast', circle: [31, 0, 0.9], h: 3 },
  // Bilge
  { L: 0, kind: 'pump', box: [27.0, 28.6, -1.2, 1.2], h: 1.4 },
  { L: 0, kind: 'barrels', box: [36.2, 38.4, -5.4, -3.8], h: 1.0 },
  // Magazine
  { L: 0, kind: 'powder', box: [42.0, 44.0, -4.9, -3.2], h: 1.1 },
  { L: 0, kind: 'powder', box: [45.4, 47.4, 3.2, 4.9], h: 1.1 },
  { L: 0, kind: 'balls', box: [42.2, 43.6, 3.4, 4.6], h: 0.5 },
  // Brig cells (bars)
  { L: 0, kind: 'bars', box: [51.0, 51.3, -4.0, -0.9], h: 2.0 },
  { L: 0, kind: 'bars', box: [51.0, 51.3, 0.9, 4.0], h: 2.0 },
];

// ---------- stairs / ladders. Walk onto the pad (x,z) -> you arrive at (ax,az) on the other deck. ----------
export const PORTALS = [
  { id: 'helmP', name: 'Helm stairs (port)', a: { L: 2, x: 21.0, z: -5.0, ax: 20.0, az: -4.2 }, b: { L: 3, x: 17.2, z: -5.0, ax: 16.0, az: -4.2 } },
  { id: 'helmS', name: 'Helm stairs (starboard)', a: { L: 2, x: 21.0, z: 5.0, ax: 20.0, az: 4.2 }, b: { L: 3, x: 17.2, z: 5.0, ax: 16.0, az: 4.2 } },
  { id: 'aftHatch', name: 'Aft stairs', a: { L: 2, x: 17.2, z: 4.4, ax: 18.4, az: 3.6 }, b: { L: 1, x: 17.8, z: 3.0, ax: 19.0, az: 3.4 } },
  { id: 'fwdHatch', name: 'Forward stairs', a: { L: 2, x: 41.0, z: -3.6, ax: 40.0, az: -3.0 }, b: { L: 1, x: 42.0, z: -2.6, ax: 40.8, az: -2.2 } },
  { id: 'aftLadder', name: 'Aft ladder', a: { L: 1, x: 5.4, z: 0.0, ax: 5.4, az: 1.2 }, b: { L: 0, x: 8.6, z: 0.4, ax: 9.8, az: 0.6 } },
  { id: 'midStairs', name: 'Mid stairs', a: { L: 1, x: 33.0, z: 0.0, ax: 34.0, az: 0.0 }, b: { L: 0, x: 33.4, z: 0.0, ax: 34.6, az: 0.0 } },
  { id: 'fwdLadder', name: 'Forward ladder', a: { L: 1, x: 56.8, z: 0.0, ax: 55.9, az: 0.0 }, b: { L: 0, x: 50.6, z: 0.0, ax: 50.0, az: 1.9 } },
  { id: 'ropeLadder', name: 'Rope ladder to the crow\'s nest', a: { L: 2, x: 31.0, z: 2.5, ax: 31.0, az: 3.4 }, b: { L: 4, x: 30.0, z: 1.9, ax: 30.6, az: 1.3 } },
];

// ---------- stations ----------
// [id, title, mini-game type, room, x, z]  (z local)
export const STATIONS = [
  ['stamp', 'Stamp the Ship\'s Papers', 'swipe', "Captain's Cabin", 10.0, 2.4],
  ['rig_main', 'Mend the Rigging', 'wires', 'Main Deck', 23.0, 2.6],
  ['rig_fore', 'Mend the Rigging', 'wires', 'Forecastle', 49.0, 0.0],
  ['rig_helm', 'Mend the Rigging', 'wires', 'Helm', 9.8, -3.2],
  ['pw_load1', 'Load the Cannons', 'hold', 'Gun Deck', 45.0, -1.4],
  ['pw_load2', 'Load the Cannons', 'hold', 'Gun Deck', 36.0, 3.0],
  ['pw_mag', 'Grab Gunpowder', 'hold', 'Powder Magazine', 44.5, 0.4],
  ['map_copy_q', 'Copy the Treasure Map', 'download', 'Quarters', 11.4, 0.4],
  ['map_copy_g', 'Copy the Treasure Map', 'download', 'Galley', 21.0, 3.0],
  ['map_copy_c', 'Copy the Treasure Map', 'download', 'Cargo Hold', 12.0, -0.6],
  ['map_copy_s', 'Copy the Treasure Map', 'download', 'Sick Bay', 52.8, 0.6],
  ['map_copy_f', 'Copy the Treasure Map', 'download', 'Forecastle', 52.5, 3.0],
  ['map_give', 'Deliver the Map', 'upload', "Captain's Cabin", 10.2, -2.6],
  ['sail_helm', 'Trim the Sails', 'divert', 'Helm', 8.6, 3.0],
  ['sail_main', 'Secure the Sheet', 'lever', 'Main Deck', 33.8, -3.2],
  ['sail_fore', 'Secure the Sheet', 'lever', 'Forecastle', 58.2, 0.0],
  ['sail_gun', 'Secure the Sheet', 'lever', 'Gun Deck', 35.8, -0.2],
  ['sail_cab', 'Secure the Sheet', 'lever', "Captain's Cabin", 4.0, 0.0],
  ['sail_hold', 'Secure the Sheet', 'lever', 'Cargo Hold', 10.6, -3.4],
  ['sail_bilge', 'Secure the Sheet', 'lever', 'Bilge', 25.0, 0.0],
  ['sail_mag', 'Secure the Sheet', 'lever', 'Powder Magazine', 46.4, -2.2],
  ['aim_port', 'Aim the Port Cannons', 'align', 'Gun Deck', 38.0, -3.4],
  ['aim_star', 'Aim the Starboard Cannons', 'align', 'Gun Deck', 43.4, 3.6],
  ['bells', 'Ring the Ship\'s Bells', 'simon', 'Forecastle', 54.0, 3.8],
  ['fire_guns', 'Fire at the Enemy Ship', 'asteroids', 'Gun Deck', 30.8, -3.0],
  ['steady', 'Steady the Helm', 'steering', 'Helm', 8.0, 0.0],
  ['chart', 'Chart the Course', 'chart', "Captain's Cabin", 7.4, -3.6],
  ['scrub', 'Scrub the Deck', 'filter', 'Main Deck', 17.6, 0.0],
  ['slop', 'Empty the Slop Bucket', 'lever', 'Galley', 23.0, 1.9],
  ['slop_rail', 'Tip it Overboard', 'lever', 'Main Deck', 33.0, 6.0],
  ['bail', 'Bail the Bilge', 'lever', 'Bilge', 31.0, 3.6],
  ['patch', 'Patch the Hull Planks', 'shields', 'Cargo Hold', 15.0, 2.4],
  ['medicine', 'Mix the Medicine', 'sample', 'Sick Bay', 53.0, -3.0],
  ['checkup', 'Surgeon\'s Check-up', 'scan', 'Sick Bay', 54.6, -1.6],
  ['balls', 'Sort the Cannonballs', 'manifolds', 'Powder Magazine', 41.9, 0.0],
  ['compass', 'Calibrate the Compass', 'distributor', 'Helm', 3.8, 0.0],
  ['grog', 'Pour a Mug of Grog', 'beverage', 'Galley', 19.4, 1.6],
  ['flags', 'Hoist the Signal Flags', 'wifi', "Crow's Nest", 28.2, -0.9],
  ['hatch_a', 'Clear the Hatch Grate', 'cleanvent', 'Cargo Hold', 7.0, 2.4],
  ['hatch_b', 'Clear the Hatch Grate', 'cleanvent', 'Galley', 24.8, -2.6],
];

// vent networks => "hatches"
export const VENTS = [
  { id: 'h_cargo', label: 'Cargo Hold', L: 0, x: 8.2, z: -3.8, group: 0 },
  { id: 'h_galley', label: 'Galley', L: 1, x: 25.4, z: 3.2, group: 0 },
  { id: 'h_helm', label: 'Helm', L: 3, x: 3.6, z: 3.8, group: 0 },
  { id: 'h_brig', label: 'Brig', L: 0, x: 52.6, z: -2.0, group: 0 },
  { id: 'h_quart', label: 'Quarters', L: 1, x: 12.4, z: -2.2, group: 1 },
  { id: 'h_fore', label: 'Forecastle', L: 2, x: 52.5, z: -4.0, group: 1 },
  { id: 'h_sick', label: 'Sick Bay', L: 1, x: 54.0, z: 2.2, group: 1 },
  { id: 'h_mag', label: 'Powder Magazine', L: 0, x: 46.6, z: -0.6, group: 1 },
];

export const SABS = {
  reactorA: ['Powder Magazine', 42.0, -2.0], reactorB: ['Powder Magazine', 46.8, 2.4],
  o2A: ['Bilge', 24.0, -3.4], o2B: ['Bilge', 38.0, 3.4],
  lights: ['Quarters', 7.6, 4.4], comms: ["Crow's Nest", 31.7, -0.9],
};
export const CAMS = [
  { id: 'cam1', name: 'Main Deck', L: 2, x: 30, z: -3 },
  { id: 'cam2', name: 'Gun Deck', L: 1, x: 37, z: 0 },
  { id: 'cam3', name: 'Cargo Hold', L: 0, x: 13, z: 0 },
  { id: 'cam4', name: 'Forecastle', L: 2, x: 53, z: 0 },
];
export const CONSOLES = { cams: ['Brig', 52.4, 2.2], admin: ["Captain's Cabin", 10.0, 0.0] };
export const BUTTON = { L: 2, x: 26.2, z: -0.1 };
export const SPAWN_CENTER = { L: 2, x: 27.5, z: 0.0 };

// helpers
export const zNav = (L, zl) => L * DZ + zl;
export const levelOf = (zNavVal) => Math.max(0, Math.min(4, Math.round(zNavVal / DZ)));
export function toLocal(x, z) { const L = levelOf(z); return { L, x, zl: z - L * DZ }; }
export const heightOf = (L) => LEVEL_Y[L];
