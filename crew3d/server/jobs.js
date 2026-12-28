// Task jobs: common (everyone), long (several steps in different rooms) and short.
// Each job is a chain of steps; a step is done at one station. Stations come from mapdata.tasks.
const pick = (a) => a[(Math.random() * a.length) | 0];
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const S = (st, title, type, opts) => ({ st, title, ...(type ? { type } : {}), ...(opts ? { opts } : {}) });

const DIV_TARGETS = { div_wep: 'Weapons', div_nav: 'Navigation', div_o2: 'O2', div_shd: 'Shields', div_com: 'Communications', div_sec: 'Security', div_upe: 'Upper Engine', div_loe: 'Lower Engine' };
const DL_SRC = ['caf_dl', 'wep_dl', 'nav_dl', 'com_dl', 'ele_dl'];

// ---------- Pirate Galleon jobs ----------
const SAILS = { sail_main: 'Main Deck', sail_fore: 'Forecastle', sail_gun: 'Gun Deck', sail_cab: "Captain's Cabin", sail_hold: 'Cargo Hold', sail_bilge: 'Bilge', sail_mag: 'Powder Magazine' };
const SAIL_NAMES = Object.values(SAILS);
const MAP_SRC = ['map_copy_q', 'map_copy_g', 'map_copy_c', 'map_copy_s', 'map_copy_f'];
const G = {
  COMMON: [
    () => ({ id: 'stamp', name: "Stamp the Ship's Papers", steps: [S('stamp', "Stamp the Ship's Papers", 'swipe')] }),
    () => ({ id: 'rig', name: 'Mend the Rigging', steps: shuffle(['rig_main', 'rig_fore', 'rig_helm']).map((s, i) => S(s, `Mend the Rigging (${i + 1}/3)`, 'wires')) }),
  ],
  LONG: [
    () => ({ id: 'cannons', name: 'Load the Cannons', steps: [S('pw_mag', 'Grab Gunpowder', 'hold', { label: 'scoop powder' }), S('pw_load1', 'Load Cannon (1/2)', 'hold', { label: 'ram it in' }), S('pw_mag', 'Grab Gunpowder', 'hold', { label: 'scoop powder' }), S('pw_load2', 'Load Cannon (2/2)', 'hold', { label: 'ram it in' })] }),
    () => { const src = pick(MAP_SRC); return { id: 'treasure', name: 'Copy the Treasure Map', steps: [S(src, 'Copy the Treasure Map', 'download'), S('map_give', 'Deliver the Map', 'upload')] }; },
    () => { const t = pick(Object.keys(SAILS)); return { id: 'sails', name: 'Trim the Sails (' + SAILS[t] + ')', steps: [S('sail_helm', 'Trim the Sails: ' + SAILS[t], 'divert', { target: SAILS[t], names: SAIL_NAMES }), S(t, 'Secure the Sheet in ' + SAILS[t], 'lever')] }; },
    () => ({ id: 'aim', name: 'Aim the Cannons', steps: [S('aim_port', 'Aim the Port Cannons', 'align'), S('aim_star', 'Aim the Starboard Cannons', 'align')] }),
    () => ({ id: 'bells', name: "Ring the Ship's Bells", steps: [S('bells', "Ring the Ship's Bells", 'simon')] }),
  ],
  SHORT: [
    () => ({ id: 'grog', name: 'Pour a Mug of Grog', steps: [S('grog', 'Pour a Mug of Grog', 'beverage')] }),
    () => ({ id: 'flags', name: 'Hoist the Signal Flags', steps: [S('flags', 'Hoist the Signal Flags', 'wifi')] }),
    () => ({ id: 'hatch', name: 'Clear the Hatch Grate', steps: [S(pick(['hatch_a', 'hatch_b']), 'Clear the Hatch Grate', 'cleanvent')] }),
    () => ({ id: 'fire', name: 'Fire at the Enemy Ship', visual: true, steps: [S('fire_guns', 'Fire at the Enemy Ship', 'asteroids')] }),
    () => ({ id: 'steady', name: 'Steady the Helm', steps: [S('steady', 'Steady the Helm', 'steering')] }),
    () => ({ id: 'chart', name: 'Chart the Course', steps: [S('chart', 'Chart the Course', 'chart')] }),
    () => ({ id: 'scrub', name: 'Scrub the Deck', steps: [S('scrub', 'Scrub the Deck', 'filter')] }),
    () => ({ id: 'slop', name: 'Empty the Slop Bucket', visual: true, steps: [S('slop', 'Empty the Slop Bucket', 'lever'), S('slop_rail', 'Tip it Overboard', 'lever')] }),
    () => ({ id: 'bail', name: 'Bail the Bilge', visual: true, steps: [S('bail', 'Bail the Bilge', 'lever')] }),
    () => ({ id: 'patch', name: 'Patch the Hull Planks', steps: [S('patch', 'Patch the Hull Planks', 'shields')] }),
    () => ({ id: 'medicine', name: 'Mix the Medicine', steps: [S('medicine', 'Mix the Medicine', 'sample')] }),
    () => ({ id: 'checkup', name: "Surgeon's Check-up", visual: true, steps: [S('checkup', "Surgeon's Check-up", 'scan')] }),
    () => ({ id: 'balls', name: 'Sort the Cannonballs', steps: [S('balls', 'Sort the Cannonballs', 'manifolds')] }),
    () => ({ id: 'compass', name: 'Calibrate the Compass', steps: [S('compass', 'Calibrate the Compass', 'distributor')] }),
  ],
};

const COMMON = [
  () => ({ id: 'swipe', name: 'Swipe Card', steps: [S('adm_swipe', 'Swipe Card', 'swipe')] }),
  () => ({ id: 'wires', name: 'Fix Wiring', steps: shuffle(['ele_wire', 'sec_wire', 'nav_wire']).map((s, i) => S(s, `Fix Wiring (${i + 1}/3)`, 'wires')) }),
];
const LONG = [
  () => ({ id: 'reactor', name: 'Start Reactor', steps: [S('reactor_start', 'Start Reactor', 'simon')] }),
  () => ({ id: 'fuel', name: 'Fuel Engines', steps: [S('sto_fuel', 'Grab Fuel', 'hold', { label: 'fuel up' }), S('upe_fuel', 'Fuel Upper Engine', 'hold', { label: 'fuel' }), S('sto_fuel', 'Grab Fuel', 'hold', { label: 'fuel up' }), S('loe_fuel', 'Fuel Lower Engine', 'hold', { label: 'fuel' })] }),
  () => { const src = pick(DL_SRC); return { id: 'data', name: 'Download then Upload Data', steps: [S(src, 'Download Data', 'download'), S('adm_up', 'Upload Data', 'upload')] }; },
  () => { const t = pick(Object.keys(DIV_TARGETS)); return { id: 'divert', name: 'Divert Power to ' + DIV_TARGETS[t], steps: [S('ele_div', 'Divert Power to ' + DIV_TARGETS[t], 'divert', { target: DIV_TARGETS[t] }), S(t, 'Accept Diverted Power', 'lever')] }; },
  () => ({ id: 'align', name: 'Align Engine Output', steps: [S('upe_align', 'Align Upper Engine', 'align'), S('loe_align', 'Align Lower Engine', 'align')] }),
];
const SHORT = [
  () => ({ id: 'beverage', name: 'Buy Beverage', steps: [S('caf_bev', 'Buy Beverage', 'beverage')] }),
  () => ({ id: 'wifi', name: 'Reboot Wifi', steps: [S('com_wifi', 'Reboot Wifi', 'wifi')] }),
  () => ({ id: 'cleanvent', name: 'Clean Vent', steps: [S(pick(['vent_caf', 'vent_med']), 'Clean Vent', 'cleanvent')] }),
  () => ({ id: 'asteroids', name: 'Clear Asteroids', visual: true, steps: [S('wep_ast', 'Clear Asteroids', 'asteroids')] }),
  () => ({ id: 'steer', name: 'Stabilize Steering', steps: [S('nav_steer', 'Stabilize Steering', 'steering')] }),
  () => ({ id: 'chart', name: 'Chart Course', steps: [S('nav_chart', 'Chart Course', 'chart')] }),
  () => ({ id: 'filter', name: 'Clean O2 Filter', steps: [S('o2_filter', 'Clean O2 Filter', 'filter')] }),
  () => ({ id: 'garbage', name: 'Empty Garbage', visual: true, steps: [S('caf_garb', 'Empty Garbage', 'lever'), S('sto_chute', 'Empty Garbage Chute', 'lever')] }),
  () => ({ id: 'chute', name: 'Empty Chute', visual: true, steps: [S('o2_garb', 'Empty Chute', 'lever')] }),
  () => ({ id: 'shields', name: 'Prime Shields', steps: [S('shd_prime', 'Prime Shields', 'shields')] }),
  () => ({ id: 'sample', name: 'Inspect Sample', steps: [S('med_sample', 'Inspect Sample', 'sample')] }),
  () => ({ id: 'scan', name: 'Submit Scan', visual: true, steps: [S('med_scan', 'Submit Scan', 'scan')] }),
  () => ({ id: 'manifolds', name: 'Unlock Manifolds', steps: [S('rea_manif', 'Unlock Manifolds', 'manifolds')] }),
  () => ({ id: 'dist', name: 'Calibrate Distributor', steps: [S('ele_dist', 'Calibrate Distributor', 'distributor')] }),
];

const tables = (map) => (map && map.jobs === 'galleon' ? G : { COMMON, LONG, SHORT });
// Common tasks are picked once per game (same for all). Returns the common job list.
export function pickCommon(n, map) { const T = tables(map); return shuffle([...T.COMMON]).slice(0, n).map((f) => f()); }

// Per-player list: common jobs + long + short, `n` jobs in total.
export function buildTasks(map, n, common) {
  const { LONG, SHORT } = tables(map);
  const have = new Set(map.tasks.map((t) => t.id));
  const ok = (j) => j.steps.every((s) => have.has(s.st));
  const nc = Math.min(common.length, n >= 3 ? 1 : 0);
  const nl = Math.min(LONG.length, Math.floor((n - nc) / 3));
  const ns = Math.max(0, n - nc - nl);
  const jobs = [...common.slice(0, nc)];
  const longs = shuffle(LONG.map((f) => f()).filter(ok)).slice(0, nl); jobs.push(...longs);
  jobs.push(...shuffle(SHORT.map((f) => f()).filter(ok)).slice(0, ns));
  return shuffle(jobs).map((j, i) => ({ ...j, id: j.id, uid: i, kind: nc && common.some((c) => c.id === j.id) ? 'common' : LONG.length && longs.includes(j) ? 'long' : 'short', step: 0, done: false }));
}
