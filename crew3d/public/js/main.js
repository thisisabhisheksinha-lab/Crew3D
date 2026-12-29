import { Nav, CONST } from '/shared/nav.js';
import { Net } from './net.js';
import { Sfx } from './audio.js';
import { Voice } from './voice.js';
import { World } from './world.js';
import { openGame } from './tasks.js';

const $ = (id) => document.getElementById(id);
const net = new Net(), sfx = new Sfx(), voice = new Voice(net, sfx);
const vretry = {};
voice.onFail = (id) => { vretry[id] = (vretry[id] || 0) + 1; if (vretry[id] > 4) return; if (S.id < id) setTimeout(() => { if (S.players.has(id) && !voice.peers.has(id)) voice.connectTo(id); }, 1500 * vretry[id]); };
let world, nav, map;
const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
const SETTING_DEFS = [
  ['maxPlayers', 'Max players', 3, 12, 1], ['impostors', 'Impostors', 1, 3, 1], ['speed', 'Player speed', 0.75, 1.5, 0.25],
  ['killCooldown', 'Kill cooldown (s)', 10, 60, 5], ['tasks', 'Tasks per player', 2, 12, 1], ['discuss', 'Discussion time (s)', 0, 60, 5],
  ['vote', 'Voting time (s)', 15, 120, 5], ['emergencies', 'Emergency meetings', 0, 3, 1],
  ['crewVision', 'Crewmate vision', 0.5, 1.5, 0.25], ['killRange', 'Kill distance', 1.5, 4.5, 0.5], ['taskBar', 'Task bar (0 live, 1 meetings, 2 hidden)', 0, 2, 1],
];
const DEFAULTS = { map: 'skeld', maxPlayers: 12, impostors: 1, speed: 1, killCooldown: 25, tasks: 6, discuss: 15, vote: 45, emergencies: 1, crewVision: 1, killRange: 2.8, taskBar: 0, confirmEjects: true, public: false };
const ROLE_INFO = {
  imp: ['IMPOSTOR', '#ff4d4d', 'Kill the crew without being caught.'],
  crew: ['CREWMATE', '#7ad9ff', 'Finish your tasks and find the impostors.'],
  engineer: ['ENGINEER', '#ffb347', 'You can use the vents (2 times each round, 25 s max). Press VENT near a vent.'],
  scientist: ['SCIENTIST', '#7dffb0', 'Press SCAN (Q) to see where everyone is, from anywhere. 2 scans each round.'],
  guardian: ['GUARDIAN ANGEL', '#c8b6ff', 'If you die, stay close to a living player and press SHIELD (Q) to protect them from one kill.'],
  detective: ['DETECTIVE', '#ffe066', 'Stand next to a body and press EXAMINE (Q) to learn when they died and who was nearby.'],
  tracker: ['TRACKER', '#6fe0ff', 'Press TRACK (Q) near someone you can see to follow their position on the map for 25 seconds. 2 times each round.'],
  noisemaker: ['NOISEMAKER', '#ffd0f0', 'If you are killed, everyone gets a distress signal showing where it happened.'],
  shapeshifter: ['SHAPESHIFTER', '#ff4d4d', 'Impostor. Press SHIFT (Q), then pick any living player from the list to look exactly like them for 25 seconds.'],
  phantom: ['PHANTOM', '#ff4d4d', 'Impostor. Press VANISH (Q) to turn invisible to the crew for 8 seconds. Attacking breaks it.'],
  cleaner: ['CLEANER', '#ff4d4d', 'Impostor. Press CLEAN (Q) next to a body to remove it before anyone reports it.'],
};
const ABILITY_SUBS = ['scientist', 'guardian', 'detective', 'tracker', 'shapeshifter', 'phantom', 'cleaner'];
const look = (p) => (p.as != null && S.players.get(p.as)) || p;
function fadeMesh(mesh, on) { if (!mesh) return; mesh.traverse((o) => { if (o.isMesh && o.material && !o.material.userData.keep) { o.material.transparent = on; o.material.opacity = on ? 0.4 : 1; } }); }
const roleKey = () => S.sub || (S.role === 'imp' ? 'imp' : 'crew');
const canVentNow = () => S.role === 'imp' || S.sub === 'engineer';
const VIEW_LABEL = { tpp: '👁 3rd person', fpp: '👁 1st person', top: '👁 Top view' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dist2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

const S = {
  phase: 'menu', id: 0, code: '', hostId: 0, settings: {}, players: new Map(), role: 'crew', imps: [], tasks: [],
  progress: 0, sab: null, sabInfo: null, alive: true, inVent: false, ventId: null, killCd: 0, sabCd: 0, em: 0, vr: 0,
  me: { x: 0, z: 0, ry: 0, mv: false }, bodies: new Map(), meeting: null, taskOpen: false, myVote: undefined, sel: null,
  keys: new Set(), joy: { x: 0, y: 0 }, lastSend: 0, lastSent: { x: 0, z: 0 }, use: null, doorsClosed: new Set(), doorReady: {},
  camsOn: false, camsList: [], adminOn: false, clockSkew: 0, lastRoom: 'Hallway', lobbyRoster: [],
};
['pointerdown', 'keydown', 'touchend'].forEach((ev) => addEventListener(ev, () => { try { sfx.init(); if (voice.ctx && voice.ctx.state === 'suspended') voice.ctx.resume(); if (sfx.ctx && sfx.ctx.state === 'suspended') sfx.ctx.resume(); } catch {} }, { passive: true }));
window.__crew = { S, net, voice, hud: () => setHudMode('play') };

// =====================================================================================
// boot
// =====================================================================================
(async function boot() {
  const q = new URLSearchParams(location.search); if (q.get('room')) $('code').value = q.get('room').toUpperCase().slice(0, 4);
  $('name').value = localStorage.getItem('crew3d.name') || '';
  map = await (await fetch('/assets/mapdata.json')).json(); mapCache.skeld = map; nav = new Nav(map);
  world = new World($('c')); window.__crew.world = world;
  try { await buildScene(true); }
  catch (e) { $('loadMsg').textContent = 'Failed to load the map: ' + e.message; return; }
  buildMinimap(); buildPreSettings(); buildLobbyStatic();
  $('btnGfx').textContent = 'Gfx: ' + world.quality; $('btnView').textContent = VIEW_LABEL[world.mode];
  if (!document.fullscreenEnabled && !document.webkitFullscreenEnabled) $('btnFs').classList.add('hidden');
  $('loading').classList.add('hidden');
  const c = map.rooms.Cafeteria; S.me.x = c[0]; S.me.z = c[1];
  bindUi(); requestAnimationFrame(loop);
  const sess = loadSess(); if (sess) { $('menuErr').textContent = 'Reconnecting to your game…'; attemptRejoin(); }
})();

// ---------- maps: the Skeld-style station and the Pirate Galleon can be swapped in the lobby ----------
const mapCache = {}; let mapId = 'skeld', mapLoading = false, mapWant = 'skeld';
const MAP_NAMES = { skeld: 'Space Station', galleon: 'Pirate Galleon' };
async function buildScene(first) {
  if (mapId === 'galleon') {
    world.deck = { DZ: map.meta.DZ, levelY: map.meta.levelY };
    const { buildGalleon } = await import('./galleon.js');
    world.ship = buildGalleon(world, map, nav); world.scene.add(world.ship.root); world.scene.background.set(0x060b18);
    world.ship.setActive(2, false);
  } else {
    await world.loadMap('/assets/map.glb', (p) => { $('loadMsg').textContent = `Loading map… ${Math.round(p * 100)}%`; });
  }
  world.addVentProps(map.vents); world.addButtonProp(map.button); world.buildDoors(map.doors);
  world.addConsole(map.consoles.cams, 0x44ddff, 'cams'); world.addConsole(map.consoles.admin, 0x66ffaa, 'admin');
  const mm = $('minimap'); if (mapId === 'galleon') { const w = mm.getBoundingClientRect().width || 240; mm.style.height = Math.round(w / 2.7) + 'px'; mm.height = Math.round(mm.width / 2.7); } else { mm.style.height = ''; mm.height = 140; mm.width = 240; }
  if (!first) { buildSabLabels(); $('doorBtns').dataset.built = ''; }
}
async function applyMap(id) {
  mapWant = id; if (id === mapId || mapLoading) return;
  mapLoading = true; $('loading').classList.remove('hidden'); $('loadMsg').textContent = 'Loading ' + (MAP_NAMES[id] || id) + '…';
  try {
    if (!mapCache[id]) mapCache[id] = await (await fetch(id === 'galleon' ? '/assets/galleon.json' : '/assets/mapdata.json')).json();
    world.clearMap(); map = mapCache[id]; nav = new Nav(map); mapId = id;
    await buildScene(false); buildMinimap(); S.doorsClosed = new Set(); world.camInit = false;
    for (const p of S.players.values()) { p.seenOnce = false; }
    clearBodies();
  } catch (e) { toast('Could not load the map: ' + e.message, 4000); }
  mapLoading = false; $('loading').classList.add('hidden');
  if (mapWant !== mapId) applyMap(mapWant);
}
const SAB_TXT = {
  skeld: { lights: ['LIGHTS OUT', 'Lights are out! Fix them in Electrical', 'LIGHTS SABOTAGED<br><small>Fix the switch panel in Electrical</small>', 'Fix Lights'], comms: ['COMMS DOWN', 'Communications are down! Fix them in Communications', 'COMMS SABOTAGED<br><small>Fix the panel in Communications</small>', 'Fix Comms'],
    reactor: ['REACTOR MELTDOWN', 'REACTOR MELTDOWN!', 'REACTOR MELTDOWN', 'Stabilize Reactor'], o2: ['OXYGEN DEPLETED', 'O₂ DEPLETED!', 'O₂ DEPLETED', 'Restore Oxygen'] },
  galleon: { lights: ['LANTERNS OUT', 'The lanterns are out! Relight them in the Quarters', 'LANTERNS OUT<br><small>Relight the lanterns in the Quarters (below deck)</small>', 'Relight the Lanterns'], comms: ['SIGNAL FLAGS TORN', 'The signal flags are torn! Mend them in the Crow\'s Nest', 'SIGNAL FLAGS TORN<br><small>Mend them in the Crow\'s Nest (climb the mast)</small>', 'Mend the Signal Flags'],
    reactor: ['POWDER FUSE LIT', 'THE POWDER FUSE IS LIT!', 'POWDER FUSE LIT', 'Snuff the Fuse'], o2: ['SHIP FLOODING', 'THE SHIP IS FLOODING!', 'SHIP FLOODING', 'Work the Bilge Pump'] },
};
const sabTxt = (k, i) => (SAB_TXT[mapId] || SAB_TXT.skeld)[k][i];
const SAB_BTN = { skeld: { lights: ['💡 Lights', 'Crew can barely see'], reactor: ['☢ Reactor meltdown', 'Two crew must hold both panels'], comms: ['📡 Comms', 'Crew lose tasks, cameras and admin'], o2: ['💨 O₂ depletion', 'Two codes must be entered'] },
  galleon: { lights: ['🕯 Snuff the lanterns', 'Crew can barely see'], reactor: ['💣 Light the powder fuse', 'Two crew must hold both fuses in the Magazine'], comms: ['🚩 Tear the signal flags', 'Crew lose tasks, spyglass and map table'], o2: ['🌊 Flood the hold', 'Two bilge pumps must be worked'] } };
function buildSabLabels() { $('sabMenu').querySelectorAll('button[data-k]').forEach((b) => { const t = SAB_BTN[mapId][b.dataset.k]; if (t) b.innerHTML = `${t[0]}<small>${t[1]}</small>`; }); }

const loadSess = () => { try { return JSON.parse(sessionStorage.getItem('crew3d.sess')); } catch { return null; } };
const saveSess = (o) => sessionStorage.setItem('crew3d.sess', JSON.stringify(o));
const clearSess = () => sessionStorage.removeItem('crew3d.sess');

// =====================================================================================
// networking
// =====================================================================================
function readPreSettings() {
  const o = { ...DEFAULTS }; o.map = ($('preMap') || {}).value || 'skeld'; document.querySelectorAll('#preGrid input').forEach((i) => { o[i.dataset.k] = i.type === 'checkbox' ? i.checked : +i.value; });
  localStorage.setItem('crew3d.pre', JSON.stringify(o)); return o;
}
function buildPreSettings() {
  let saved = {}; try { saved = JSON.parse(localStorage.getItem('crew3d.pre')) || {}; } catch {}
  const v = { ...DEFAULTS, ...saved }; setTimeout(() => { if ($('preMap')) $('preMap').value = v.map || 'skeld'; });
  $('preGrid').innerHTML = `<label>Map<select id="preMap"><option value="skeld">Space Station</option><option value="galleon">Pirate Galleon</option></select></label>` + SETTING_DEFS.map(([k, label, mn, mx, st]) => `<label>${label}<input data-k="${k}" type="number" min="${mn}" max="${mx}" step="${st}" value="${v[k]}"></label>`).join('')
    + `<label>Confirm ejects<input data-k="confirmEjects" type="checkbox" ${v.confirmEjects ? 'checked' : ''}></label><label>Public room (listed)<input data-k="public" type="checkbox" ${v.public ? 'checked' : ''}></label>`;
}
let entering = false;
function enterPractice(role) {
  const name = $('name').value.trim(); if (!name) { $('menuErr').textContent = 'Please type a name first.'; return; }
  S.practice = true; enter('create', role);
}
const HINTS = {
  crew: ['You are a CREWMATE. Walk with WASD (or the joystick) to a yellow marker and press USE (E).', 'Finish tasks to fill the green bar. Some tasks have several steps in different rooms.', 'Press REPORT (R) next to a body. Press the red button in the Cafeteria for an emergency meeting.', 'Tab opens the big map. C switches 3rd/1st person. The bots are harmless dummies.'],
  imp: ['You are the IMPOSTOR. Walk up to a bot and press KILL (F) when the cooldown is ready.', 'Press VENT (V) on a floor grate to travel between vents. Press SABOTAGE (T) for lights, comms, reactor, O₂ and doors.', 'Use your role ability with Q. Report-free kills are risky: a bot can find the body!', 'Your task list is fake. Tab opens the big map. The game never ends in practice.'],
};
let hintI = 0, hintT = 0;
function updateHint(now) {
  const el = $('hint'); if (!S.practice || S.phase !== 'play') { el.classList.add('hidden'); return; }
  if (now - hintT > 10) { hintT = now; hintI++; }
  const list = HINTS[S.role === 'imp' ? 'imp' : 'crew']; el.textContent = '🎓 ' + list[hintI % list.length]; el.classList.remove('hidden');
}
async function enter(mode, practiceRole) {
  if (entering) return; entering = true; try { await enter2(mode, practiceRole); } finally { entering = false; }
}
async function enter2(mode, practiceRole) {
  const name = $('name').value.trim(); if (!name) { $('menuErr').textContent = 'Please type a name first.'; return; }
  const code = $('code').value.trim().toUpperCase();
  if (mode === 'join' && code.length !== 4) { $('menuErr').textContent = 'Enter the 4-letter room code.'; return; }
  localStorage.setItem('crew3d.name', name); $('menuErr').textContent = 'Connecting…';
  sfx.init(); S.joinName = name;
  try { await net.connect(); } catch (e) { $('menuErr').textContent = e.message; return; }
  net.send({ t: mode, name, code, practice: practiceRole, settings: mode === 'create' ? readPreSettings() : undefined });
  if (!practiceRole) voice.start().then((ok) => { if (!ok) toast('Microphone unavailable — you can still hear others', 3500); updateMuteBtn(); });
}
let rejoining = false;
async function attemptRejoin() {
  if (rejoining) return; rejoining = true; const sess = loadSess(); if (!sess) { location.reload(); return; }
  if (S.phase !== 'menu') showBanner('Connection lost — reconnecting…');
  for (let i = 0; i < 45; i++) {
    try { await net.connect(); net.send({ t: 'rejoin', code: sess.code, token: sess.token }); rejoining = false; return; } catch { await sleep(2000); }
  }
  clearSess(); location.reload();
}
net.onclose = () => { if (S.phase !== 'menu' && loadSess()) attemptRejoin(); else if (S.phase !== 'menu') { toast('Disconnected from server', 4000); setTimeout(() => location.reload(), 3500); } };
function showBanner(t) { const b = $('toast'); b.textContent = t; }
net.on('err', (m) => { if (S.phase === 'menu') $('menuErr').textContent = m.msg; else toast(m.msg, 3000); });
net.on('norejoin', () => { clearSess(); rejoining = false; if (S.phase === 'menu') { $('menuErr').textContent = ''; } else location.reload(); });
net.on('kicked', () => { clearSess(); alert('The host removed you from the room.'); location.href = '/'; });

net.on('joined', (m) => {
  S.id = m.id; S.code = m.code; S.phase = 'lobby'; S.me.x = m.x; S.me.z = m.z; if (m.map) applyMap(m.map);
  saveSess({ code: m.code, token: m.token });
  $('menu').classList.add('hidden'); $('lobby').classList.remove('hidden'); $('hud').classList.remove('hidden');
  setHudMode('lobby'); $('roomCode').textContent = m.code; $('menuErr').textContent = '';
  history.replaceState(null, '', `/?room=${m.code}`);
  for (const id of m.peers) voice.connectTo(id);
  world.camInit = false;
});
net.on('rejoined', (m) => {
  rejoining = false; $('toast').textContent = ''; $('menu').classList.add('hidden'); $('lobby').classList.add('hidden'); $('hud').classList.remove('hidden');
  S.id = m.id; S.code = m.code; S.hostId = m.hostId; S.settings = m.settings; if (m.settings && m.settings.map) applyMap(m.settings.map); S.role = m.role; S.sub = m.sub || null; S.uses = m.uses || 0; S.imps = m.impostors; S.alive = m.alive; S.inVent = false;
  S.me.x = m.x; S.me.z = m.z; S.tasks = m.tasks.map((t) => ({ ...t }));
  const ids = new Set(m.players.map((p) => p.id));
  for (const id of [...S.players.keys()]) if (!ids.has(id)) removePlayer(id);
  for (const p of m.players) { const q = ensurePlayer(p.id, p); q.al = p.alive; q.seenOnce = false; }
  applyDoors(m.doors || []);
  voice.resetAll(); for (const p of m.players) if (p.id !== S.id) voice.connectTo(p.id);
  voice.start();
  if (m.sab) { S.sabInfo = m.sab; world.setMarkers('sab', Object.values(m.sab.stations), 0xff3b3b); }
  world.setMarkers('info', [map.consoles.cams, map.consoles.admin], 0x44ddff); refreshTaskMarkers(); renderTaskList();
  if (m.phase === 'meeting' && m.meeting) {
    startMeetingUi({ ...m.meeting, players: m.players }); S.meeting.voted = new Set(m.meeting.voted); S.meeting.sub = m.meeting.sub; renderMeeting();
  } else if (m.phase === 'ended') { S.phase = 'ended'; $('meeting').classList.add('hidden'); /* the server re-sends the end screen */ }
  else { $('meeting').classList.add('hidden'); S.meeting = null; S.phase = 'play'; setHudMode('play'); }
  if (!m.sab) { S.sabInfo = null; world.setMarkers('sab', [], 0xff3b3b); }
  if (!S.alive) setSelfGhost(); world.camInit = false; toast('Reconnected!', 2000);
});

net.on('lobby', (m) => {
  S.hostId = m.hostId; S.settings = m.settings; S.lobbyRoster = m.players; if (m.settings.map && m.settings.map !== mapWant) applyMap(m.settings.map);
  if (S.phase === 'ended') { const host = S.hostId === S.id; $('btnAgain').classList.toggle('hidden', !host); $('endWait').classList.toggle('hidden', host); }
  if (S.phase !== 'lobby') return;
  const ids = new Set(m.players.map((p) => p.id));
  for (const p of m.players) ensurePlayer(p.id, p);
  for (const [id] of S.players) if (!ids.has(id)) removePlayer(id);
  renderLobby(m);
});
net.on('left', (m) => { const p = S.players.get(m.id); if (p && S.phase !== 'lobby') { toast(`${p.name} left the game`); p.left = true; p.al = false; p.vis = false; if (p.mesh) p.mesh.visible = false; if (p.petMesh) p.petMesh.visible = false; } });
net.on('disc', (m) => { const p = S.players.get(m.id); if (p) toast(`${p.name} lost connection…`); });
net.on('tp', (m) => { S.me.x = m.x; S.me.z = m.z; world.camInit = false; if (m.fade) fadeFlash(); });
function fadeFlash() { let f = $('fadeFlash'); if (!f) { f = document.createElement('div'); f.id = 'fadeFlash'; f.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:40;transition:opacity .12s'; document.body.appendChild(f); } f.style.transition = 'none'; f.style.opacity = '0.85'; void f.offsetWidth; f.style.transition = 'opacity .45s'; f.style.opacity = '0'; }
net.on('tolobby', () => {
  S.phase = 'lobby'; S.alive = true; S.inVent = false; S.sab = null; S.sabInfo = null; S.role = 'crew'; S.sub = null; S.imps = [];
  for (const p of S.players.values()) { p.al = true; p.left = false; if (p.mesh) world.setGhost(p.mesh, false); refreshTag(p); }
  clearBodies(); world.setMarkers('task', [], 0); world.setMarkers('sab', [], 0); world.setMarkers('info', [], 0); applyDoors([]); sfx.stopSiren(); closeCams(); closeAdmin();
  $('end').classList.add('hidden'); $('lobby').classList.remove('hidden'); setHudMode('lobby'); $('redFlash').classList.remove('on'); $('sabBanner').classList.add('hidden');
});

net.on('start', (m) => {
  S.statsDone = false; S.phase = 'play'; S.role = m.role; S.sub = m.sub || null; S.uses = m.uses || 0; S.acd = 0; S.vl = 0; S.imps = m.impostors; S.tasks = m.tasks.map((t) => ({ ...t }));
  S.alive = true; S.inVent = false; S.me.x = m.x; S.me.z = m.z; S.killCd = m.killCooldown * 1000; S.settings = m.settings; S.sab = null; S.hostId = m.hostId;
  S.doorReady = {}; applyDoors([]);
  for (const p of m.players) ensurePlayer(p.id, p);
  for (const p of S.players.values()) { p.al = true; if (p.mesh) world.setGhost(p.mesh, false); refreshTag(p); }
  $('lobby').classList.add('hidden'); $('end').classList.add('hidden'); setHudMode('play');
  world.setMarkers('task', S.tasks.map(taskPos), 0xffd400); world.setMarkers('info', [map.consoles.cams, map.consoles.admin], 0x44ddff); world.camInit = false;
  renderTaskList(); reveal();
});
net.on('taskok', (m) => { const t = S.tasks.find((x) => x.uid === m.uid); if (t) { t.step = m.step; t.done = !!m.done; } sfx.done(); popCheck(); toast(m.done ? 'Task complete ✔' : 'Step done — next: ' + (t ? stOf(t).room : '')); renderTaskList(); refreshTaskMarkers(); });
net.on('dead', (m) => {
  { const k = S.players.get(m.by); $('killBy').textContent = k && k.color != null ? 'Killed by ' + CONST.COLORS[k.color][0] : 'You are now a ghost'; const ks = $('killScreen'); ks.classList.remove('hidden'); clearTimeout(S.ksT); S.ksT = setTimeout(() => ks.classList.add('hidden'), 2200); }
  S.alive = false; sfx.kill(); world.shake = 1.2; toast('You were killed!', 3000); flashRed(); world.burst(S.me.x, S.me.z, 0xffffff, 18); setSelfGhost(); closeCams(); closeAdmin();
});
net.on('ev', (m) => { if (m.k === 'kill') { sfx.kill(); world.burst(m.x, m.z, 0xd33a3a, 22); } else if (m.k === 'vent') { sfx.vent(); world.burst(m.x, m.z, 0x9aa4b5, 14); } });
net.on('vent', (m) => {
  S.inVent = m.on; S.ventId = m.id || null; S.me.x = m.x; S.me.z = m.z; buildVentMenu(); world.camInit = false; sfx.vent(); world.burst(m.x, m.z, 0x9aa4b5, 14);
  if (m.on) toast('In vent — pick a vent to travel to, or exit', 2500);
});
net.on('sab', (m) => {
  S.sabInfo = { kind: m.kind, stations: m.stations };
  slam('SABOTAGE: ' + (sabTxt(m.kind, 0) || m.kind.toUpperCase()), '#e65100', 1700);
  world.setMarkers('sab', Object.values(m.stations), 0xff3b3b);
  if (m.kind === 'lights') { sfx.startSiren(1800); toast(sabTxt('lights', 1), 3500); }
  else if (m.kind === 'comms') { sfx.startSiren(1800); toast(sabTxt('comms', 1), 3500); refreshTaskMarkers(); renderTaskList(); }
  else { sfx.startSiren(0); $('redFlash').classList.add('on'); toast(sabTxt(m.kind, 1), 3500); world.shake = 0.3; }
});
net.on('sabend', () => {
  S.sabInfo = null; S.sab = null; world.setMarkers('sab', [], 0); sfx.stopSiren(); $('redFlash').classList.remove('on'); $('sabBanner').classList.add('hidden');
  toast('Sabotage fixed', 2500); refreshTaskMarkers(); renderTaskList(); sfx.good(); if (S.taskOpen && S.taskKind === 'sab') closeTask();
});
net.on('doors', (m) => { applyDoors(m.closed || [], true); });
net.on('camson', (m) => { document.body.classList.add('cams'); S.camsOn = true; S.camsList = m.cams; $('camsView').classList.remove('hidden'); document.querySelectorAll('.camcell b').forEach((b, i) => { b.textContent = m.cams[i] ? m.cams[i].name : ''; }); sfx.click(); });
net.on('admin', (m) => {
  if (m.remote && !S.adminOn) {   // scientist: portable admin scan
    S.adminOn = true; $('adminView').classList.remove('hidden'); $('adminMsg').textContent = 'Scientist scan: where everyone is right now'; clearInterval(adminTimer);
    setTimeout(() => { if (S.adminOn) closeAdmin(); }, 9000);
  }
  drawAdmin(m);
});
net.on('uses', (m) => { S.uses = m.uses; });
net.on('alert', (m) => { (S.alerts ||= []).push({ x: m.x, z: m.z, until: Date.now() + m.ms }); toast('📢 Distress signal from ' + roomAt(m.x, m.z) + '!', 4000); sfx.kill(); });
function closeShift() { $('shiftPick').classList.add('hidden'); }
net.on('shiftpick', (m) => {
  if (S.phase !== 'play') return;
  const box = $('shiftList'); box.innerHTML = '';
  (m.list || []).forEach((q) => {
    const b = document.createElement('button'); b.className = 'ghost shiftopt';
    const sw = document.createElement('i'); sw.style.cssText = 'display:inline-block;width:16px;height:16px;border-radius:50%;margin-right:8px;vertical-align:middle;background:' + CONST.COLORS[q.color][1];
    b.appendChild(sw); b.appendChild(document.createTextNode(q.name));
    b.onclick = () => { closeShift(); net.send({ t: 'ability', target: q.id }); };
    box.appendChild(b);
  });
  $('shiftPick').classList.remove('hidden');
});
net.on('toast', (m) => toast(m.msg, 2600));
net.on('blocked', () => toast('Kill blocked — they had a shield!', 3000));
net.on('saved', (m) => toast(m.by ? 'Your shield saved someone!' : 'A guardian angel shield saved your life!', 3500));
net.on('shielded', () => toast('A guardian angel is protecting you for 12 seconds', 3500));
net.on('clue', (m) => {
  const nm = (c) => CONST.COLORS[c][0];
  toast(`${nm(m.color)} died ${m.secs}s ago. ` + (m.near.length ? 'Nearby at the time: ' + [...new Set(m.near)].map(nm).join(', ') + '.' : 'Nobody was nearby.'), 9000);
});
net.on('snap', onSnap);

net.on('meeting', (m) => startMeetingUi(m));
net.on('msub', (m) => { if (S.meeting) { S.meeting.sub = 'vote'; S.meeting.voteEnd = m.voteEnd; renderMeeting(); } });
net.on('voted', (m) => { if (S.meeting) { S.meeting.voted.add(m.id); sfx.vote(); renderMeeting(); } });
net.on('chat', (m) => addChat(m));
net.on('result', (m) => showResult(m));
net.on('resume', () => {
  S.phase = 'play'; S.meeting = null; $('meeting').classList.add('hidden'); $('mResult').classList.add('hidden'); stopEject(); setHudMode('play'); world.camInit = false;
  clearBodies(); for (const p of S.players.values()) p.seenOnce = false;
});
net.on('end', (m) => showEnd(m));

function applyDoors(ids, sound) {
  const set = new Set(ids); let newly = false;
  for (const d of map.doors) { const c = set.has(d.id); if (c && !S.doorsClosed.has(d.id)) newly = true; nav.setDoor(d.rect, c); }
  S.doorsClosed = set; world.setDoors(ids); if (newly) { sfx.door(); world.shake = 0.25; if (sound) toast('Doors are closing!', 2000); }
}
const camBlocked = (px, pz, x, z) => { const i = nav.idx(x, z); return i < 0 || nav.los[i] === 1 || !nav.losClear(px, pz, x, z); };
function placeMesh(mesh, x, z, yo = 0) { mesh.userData.nx = x; mesh.userData.nz = z; world.place(mesh, x, z, yo); }
const sameDeck = (z) => !world.ship || world.lobbyView || world.lvlOf(z) === world.activeLvl;
function onSnap(m) {
  const seen = new Set();
  for (const e of m.ps) {
    seen.add(e.id);
    if (e.id === S.id) { const mp = S.players.get(S.id); if (mp) { mp.as = e.as ?? null; ensurePlayer(S.id); if (S.cloaked !== !!e.cl) { S.cloaked = !!e.cl; if (!S.cloaked) { fadeMesh(mp.mesh, false); } } } world.setShield(S.players.get(S.id) && S.players.get(S.id).mesh, !!e.sh); const wasAlive = S.alive; S.alive = !!e.al; if (wasAlive && !S.alive) setSelfGhost(); S.inVent = !!e.v; continue; }
    const p0 = S.players.get(e.id); if (p0) p0.as = e.as ?? null;
    const p = ensurePlayer(e.id); if (!!p.cloaked !== !!e.cl) { p.cloaked = !!e.cl; fadeMesh(p.mesh, p.cloaked); }
    p.tx = e.x; p.tz = e.z; p.try = e.ry; p.mv = !!e.mv; p.vent = !!e.v; world.setShield(p.mesh, !!e.sh); world.setVisual(p.mesh, !!e.vt);
    if (p.al !== !!e.al || !p.seenOnce) { p.al = !!e.al; world.setGhost(p.mesh, !p.al); }
    if (!p.seenOnce) { p.cx = e.x; p.cz = e.z; placeMesh(p.mesh, e.x, e.z); p.seenOnce = true; }
    p.vis = true;
  }
  for (const p of S.players.values()) if (p.id !== S.id && !seen.has(p.id)) { p.vis = false; p.seenOnce = false; }
  S.uses = m.u ?? S.uses; S.acd = m.acd || 0; S.ad = m.ad || 0; S.vl = m.vl || 0; S.track = m.tr || null; S.progress = m.prog; S.vr = m.vr; S.killCd = m.kcd; S.sabCd = m.scd; S.em = m.em; S.sab = m.sab;
  if (m.dc === 0 ? S.doorsClosed.size > 0 : (m.dc && (m.dc.length !== S.doorsClosed.size || m.dc.some((i) => !S.doorsClosed.has(i))))) applyDoors(m.dc || []);
  const ids = new Set(m.bodies.map((b) => b.id));
  for (const b of m.bodies) if (!S.bodies.has(b.id)) { const mesh = world.makeBody(CONST.COLORS[b.c][1]); placeMesh(mesh, b.x, b.z); world.scene.add(mesh); S.bodies.set(b.id, { x: b.x, z: b.z, mesh }); }
  for (const [id, b] of [...S.bodies]) if (!ids.has(id)) { world.scene.remove(b.mesh); world.disposeTree(b.mesh); S.bodies.delete(id); }
}
function clearBodies() { for (const b of S.bodies.values()) { world.scene.remove(b.mesh); world.disposeTree(b.mesh); } S.bodies.clear(); }

// =====================================================================================
// players
// =====================================================================================
function ensurePlayer(id, info) {
  let p = S.players.get(id);
  if (!p) { p = { id, name: '?', color: 0, hat: 0, pet: 0, al: true, x: 0, z: 0, tx: 0, tz: 0, ry: 0, try: 0, mv: false, vis: false, mesh: null, tag: null, seenOnce: false, petMesh: null }; S.players.set(id, p); }
  if (info) { if (info.name != null) p.name = info.name; if (info.color != null) p.color = info.color; if (info.alive != null) p.al = info.alive; if (info.hat != null) p.hat = info.hat; if (info.pet != null) p.pet = info.pet; }
  if (!p.mesh) {
    p.mesh = world.makeCrew(CONST.COLORS[p.color][1]); world.scene.add(p.mesh); p.mesh.visible = false; p.builtColor = p.color;
    if (id === S.id) { placeMesh(p.mesh, S.me.x, S.me.z); p.vis = true; }
  }
  const LK = look(p);
  if (p.builtColor !== LK.color) { world.setCrewColor(p.mesh, CONST.COLORS[LK.color][1]); p.builtColor = LK.color; if (p.petMesh) { world.scene.remove(p.petMesh); p.petMesh = null; p.builtPet = -1; } }
  if (p.builtHat !== LK.hat) { world.setHat(p.mesh, LK.hat); p.builtHat = LK.hat; }
  if (p.builtPet !== p.pet) { if (p.petMesh) world.scene.remove(p.petMesh); p.petMesh = world.makePet(p.pet, CONST.COLORS[p.color][1]); if (p.petMesh) { world.scene.add(p.petMesh); placeMesh(p.petMesh, p.mesh.userData.nx ?? 0, p.mesh.userData.nz ?? 0, 0.4); } p.builtPet = p.pet; }
  refreshTag(p); return p;
}
function refreshTag(p) {
  const imp = S.imps.includes(p.id) && S.role === 'imp';
  const L = look(p), key = L.name + (imp ? '#imp' : '');
  if (p.tagKey === key) return; p.tagKey = key;
  if (p.tag) { p.mesh.remove(p.tag); p.tag.material.map.dispose(); p.tag.material.dispose(); }
  p.tag = world.makeNameTag(L.name, imp ? '#ff5b5b' : '#ffffff'); p.mesh.add(p.tag);
}
function removePlayer(id) { const p = S.players.get(id); if (!p) return; if (p.mesh) { world.scene.remove(p.mesh); world.disposeTree(p.mesh); } if (p.petMesh) { world.scene.remove(p.petMesh); world.disposeTree(p.petMesh); } S.players.delete(id); }
// ---------- spectating (ghosts) ----------
function specList() { return [...S.players.values()].filter((p) => p.id !== S.id && p.al && !p.left && p.mesh).map((p) => p.id); }
function cycleSpectate() {
  if (S.alive || S.phase !== 'play') { S.spec = null; return; }
  const l = specList(); if (!l.length) { S.spec = null; return; }
  const i = S.spec == null ? -1 : l.indexOf(S.spec); const n = i + 1;
  S.spec = n >= l.length ? null : l[n]; if (S.spec != null) toast('Watching ' + (S.players.get(S.spec)?.name || ''), 1200);
}
function specTarget() { if (S.spec == null || S.alive || S.phase !== 'play') return null; const p = S.players.get(S.spec); if (!p || !p.al || p.left || !p.mesh) { S.spec = null; return null; } return p; }
function updateSpecName() { const sp = specTarget(); let el = $('specName'); if (sp) { if (!el) { el = document.createElement('div'); el.id = 'specName'; $('hud').appendChild(el); } if (el.textContent !== '👁 ' + sp.name) el.textContent = '👁 ' + sp.name; } else if (el) el.remove(); }
function setSelfGhost() { $('specBtn').classList.remove('hidden'); const me = S.players.get(S.id); if (me && me.mesh) world.setGhost(me.mesh, true); $('ghostTag').classList.remove('hidden'); }
function updatePet(p, x, z, ry, t, show, dt) {
  const pm = p.petMesh; if (!pm) return; pm.visible = show && p.al && sameDeck(z);
  if (!pm.visible) return; const bx = x - Math.sin(ry) * 0.85 + Math.cos(ry) * 0.45, bz = z - Math.cos(ry) * 0.85 - Math.sin(ry) * 0.45;
  const k = 1 - Math.exp(-6 * dt); const u = pm.userData; if (u.nx == null || Math.hypot(u.nx - bx, u.nz - bz) > 6) { u.nx = bx; u.nz = bz; }
  u.nx += (bx - u.nx) * k; u.nz += (bz - u.nz) * k; world.place(pm, u.nx, u.nz, 0.38 + Math.sin(t * 3 + p.id) * 0.06); pm.rotation.y = t * (u.id === 5 ? 3 : 0.8);
}

// =====================================================================================
// local movement + main loop
// =====================================================================================
const speedNow = () => CONST.BASE_SPEED * (S.settings.speed || 1);
function inputDir() {
  let x = 0, y = 0; const k = S.keys;
  if (k.has('w') || k.has('arrowup')) y += 1; if (k.has('s') || k.has('arrowdown')) y -= 1;
  if (k.has('d') || k.has('arrowright')) x += 1; if (k.has('a') || k.has('arrowleft')) x -= 1;
  x += S.joy.x; y += S.joy.y; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } return [x, y];
}
const overlayOpen = () => S.taskOpen || S.camsOn || S.adminOn || !$('sabMenu').classList.contains('hidden');
const canMove = () => (S.phase === 'lobby' || S.phase === 'play') && !overlayOpen() && !S.inVent && !S.climb;

// ---------- climbing stairs and ladders between decks ----------
function portalInfo(po) {
  if (po._i) return po._i; const DZ = map.meta.DZ, e = po.ends.map((en) => { const l = world.lvlOf(en.pos[1]); return { l, x: en.pos[0], z: en.pos[1] - l * DZ }; });
  return (po._i = { stairs: Math.hypot(e[0].x - e[1].x, e[0].z - e[1].z) >= 2.2, up: [e[0].l > e[1].l ? 0 : 1] });
}
function startClimb(po, i) {
  if (S.climb) return; const en = po.ends[i], oth = po.ends[1 - i], info = portalInfo(po);
  const A = world.toWorld(S.me.x, S.me.z), B = world.toWorld(oth.pos[0], oth.pos[1]), C = world.toWorld(en.arrive[0], en.arrive[1]);
  const lenAB = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]), lenBC = Math.hypot(C[0] - B[0], C[2] - B[2]);
  const d1 = info.stairs ? Math.max(0.9, lenAB / 3.4) : Math.max(1.1, Math.abs(B[1] - A[1]) / 3.0), d2 = Math.max(0.25, lenBC / 3.4);
  S.climb = { t0: performance.now() / 1000, A, B, C, d1, d2, po, i, stairs: info.stairs, lvA: world.lvlOf(S.me.z), lvB: world.lvlOf(en.arrive[1]), ry: Math.atan2(B[0] - A[0], B[2] - A[2]) };
  sfx.click();
}
function climbPos() {
  const c = S.climb, t = performance.now() / 1000 - c.t0; let P, moving = true;
  if (t < c.d1) { const u = t / c.d1, e = c.stairs ? u : u * u * (3 - 2 * u); P = c.A.map((a, k) => a + (c.B[k] - a) * e); if (!c.stairs) P[0] += Math.sin(t * 9) * 0.02; }
  else if (t < c.d1 + c.d2) { const u = (t - c.d1) / c.d2; P = c.B.map((b, k) => b + (c.C[k] - b) * u); }
  else return null;
  return { P, lvl: t < c.d1 * 0.55 ? c.lvA : c.lvB, moving, t };
}
function updateLocal(dt, now) {
  const me = S.players.get(S.id); let moving = false; const fpp = world.mode === 'fpp';
  if (canMove()) {
    const [ix, iy] = inputDir();
    if ((ix || iy) && S.spec != null) S.spec = null;
    if (ix || iy) {
      const sy = Math.sin(world.yaw), cy = Math.cos(world.yaw);
      let dx = (-sy * iy + cy * ix), dz = (-cy * iy - sy * ix); const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const mag = Math.min(1, Math.hypot(ix, iy)) * speedNow() * dt; dx *= mag; dz *= mag;
      if (S.alive || S.phase === 'lobby') { const [nx, nz] = nav.move(S.me.x, S.me.z, dx, dz); moving = nx !== S.me.x || nz !== S.me.z; S.me.x = nx; S.me.z = nz; }
      else { const nx = S.me.x + dx, nz = S.me.z + dz; if (nav.inBounds(nx, nz)) { S.me.x = nx; S.me.z = nz; moving = true; } }
      S.me.ry = Math.atan2(dx, dz);
    }
    if (fpp) S.me.ry = world.yaw + Math.PI;
  }
  S.me.mv = moving; if (moving) sfx.step(now);
  if (world.ship && canMove() && !S.climb && (S.phase === 'play' || S.phase === 'lobby')) {   // walking onto a staircase climbs it
    for (const po of map.portals) { if (!portalInfo(po).stairs) continue; for (let i = 0; i < 2; i++) if (dist2(S.me.x, S.me.z, po.ends[i].pos[0], po.ends[i].pos[1]) < 0.85) { startClimb(po, i); break; } }
  }
  if (canMove() && (now - S.lastSend > 0.066) && (moving || now - S.lastSend > 0.6 || S.lastSent.x !== S.me.x)) {
    net.send({ t: 'pos', x: +S.me.x.toFixed(3), z: +S.me.z.toFixed(3), ry: +S.me.ry.toFixed(2), mv: moving ? 1 : 0 });
    S.lastSend = now; S.lastSent.x = S.me.x; S.lastSent.z = S.me.z;
  }
  if (S.climb) {
    const cp = climbPos(); world.indoor = 0;
    if (!cp) { const c = S.climb; S.climb = null; world.camWorld = null; S.me.x = c.po.ends[c.i].arrive[0]; S.me.z = c.po.ends[c.i].arrive[1]; net.send({ t: 'portal', id: c.po.id }); S.lastSend = 0; }
    else { world.camWorld = cp.P; S.climbLvl = cp.lvl; S.me.ry = S.climb.ry; }
  }
  if (me && me.mesh) {
    me.mesh.visible = !fpp; if (S.climb && world.camWorld) { const cp2 = world.camWorld; me.mesh.position.set(cp2[0], cp2[1], cp2[2]); me.mesh.userData.nx = S.me.x; me.mesh.userData.nz = S.me.z; } else placeMesh(me.mesh, S.me.x, S.me.z);
    let d = S.me.ry - me.mesh.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); me.mesh.rotation.y += d * Math.min(1, dt * 14);
    world.animateCrew(me.mesh, moving || !!S.climb, now);
    if (S.cloaked && S.alive && !S.inVent) { me.ventFaded = true; fadeMesh(me.mesh, true); }
    else if (S.inVent && S.alive) { me.ventFaded = true; me.mesh.traverse((o) => { if (o.isMesh && o.material && o.material.opacity !== undefined && !o.material.userData.keep) { o.material.transparent = true; o.material.opacity = 0.35; } }); }
    else if (me.ventFaded && S.alive) { me.ventFaded = false; me.mesh.traverse((o) => { if (o.isMesh && o.material && !o.material.userData.keep) { o.material.transparent = false; o.material.opacity = 1; } }); }
    updatePet(me, S.me.x, S.me.z, me.mesh.rotation.y, now, !fpp, dt);
  }
}
function updateRemotes(dt, now) {
  for (const p of S.players.values()) {
    if (p.id === S.id || !p.mesh) continue;
    const show = p.vis && !p.left && !p.vent;
    if (p.cx == null) { p.cx = p.tx; p.cz = p.tz; }
    const vis = show && sameDeck(p.cz); p.mesh.visible = vis; if (p.petMesh) p.petMesh.visible = vis && p.al; if (!vis) continue;
    const k = Math.hypot(p.tx - p.cx, p.tz - p.cz) > 8 ? 1 : 1 - Math.exp(-16 * dt);
    p.cx += (p.tx - p.cx) * k; p.cz += (p.tz - p.cz) * k; placeMesh(p.mesh, p.cx, p.cz);
    let d = p.try - p.mesh.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); p.mesh.rotation.y += d * Math.min(1, dt * 14);
    world.animateCrew(p.mesh, p.mv, now);
    updatePet(p, p.cx, p.cz, p.mesh.rotation.y, now, true, dt);
    const sp = voice.isSpeaking(p.id) && S.phase !== 'meeting'; if (p.tag) p.tag.scale.set(sp ? 2 : 1.5, sp ? 0.5 : 0.375, 1);
  }
  for (const b of S.bodies.values()) b.mesh.visible = S.phase !== 'meeting' && sameDeck(b.z);
}

let lastT = performance.now(), clockT = 0, frame = 0;
function loop() {
  const nowMs = performance.now(); const dt = Math.min(0.05, (nowMs - lastT) / 1000); lastT = nowMs; clockT += dt; frame++;
  if (mapLoading) { requestAnimationFrame(loop); return; }
  if (S.phase === 'menu') {
    const c = map.rooms[map.spawnRoom || 'Cafeteria'], a = clockT * 0.12, [cw, cy, cz] = world.toWorld(c[0], c[1]);
    world.cam.position.set(cw + Math.sin(a) * 26, cy + 17, cz + Math.cos(a) * 26); world.cam.lookAt(cw, cy, cz); world.setVision(0);
  } else {
    updateLocal(dt, clockT); updateRemotes(dt, clockT);
    updateSpecName(); updateHint(clockT);
    { const sp = specTarget(); const fx = sp ? sp.cx : S.me.x, fz = sp ? sp.cz : S.me.z; if (world.ship) { world.setActive(S.climb && !sp ? S.climbLvl : world.lvlOf(fz), false); world.ship.update(clockT, fx, fz); world.indoor = S.climb ? 0 : world.ship.indoor(fx); world.camBlock = camBlocked; } else world.indoor = 0; world.updateCamera(fx, fz, dt); }
    world.setVision(S.phase === 'play' && S.alive ? S.vr : 0);
    if (S.phase === 'play' || S.phase === 'lobby') updateHud(dt);
  }
  world.animateMarkers(clockT); world.updateFx(dt, clockT);
  if (S.camsOn) world.renderCams([...document.querySelectorAll('.camcell')].map((e) => e.getBoundingClientRect()), S.camsList); else world.render();
  if (frame % 4 === 0) drawMinimap();
  if (S.phase === 'meeting' && ejectAnim) drawEject(nowMs);
  requestAnimationFrame(loop);
}

// =====================================================================================
// HUD
// =====================================================================================
function setHudMode(mode) {
  const play = mode === 'play';
  $('progWrap').style.visibility = play ? 'visible' : 'hidden'; $('taskList').classList.toggle('hidden', !play); $('locTag').classList.toggle('hidden', !play);
  $('roleTag').classList.toggle('hidden', !play); $('hud').classList.remove('hidden');
  if (play) { { const ri = ROLE_INFO[roleKey()]; $('roleTag').textContent = ri[0]; $('roleTag').style.color = ri[1]; $('roleTag').className = S.role === 'imp' ? 'imp' : 'crew'; } if (touch && !$('taskList').dataset.init) { $('taskList').classList.add('collapsed'); $('taskList').dataset.init = 1; } }
  for (const id of ['aSabotage', 'aVent', 'aKill', 'aReport', 'aUse', 'aAbility']) {
    let hide = !play;
    if (id === 'aSabotage' || id === 'aKill') hide = hide || S.role !== 'imp';
    if (id === 'aVent') hide = hide || !canVentNow();
    if (id === 'aAbility') hide = hide || !ABILITY_SUBS.includes(S.sub);
    if (id === 'aUse' && mode === 'lobby' && world.ship) hide = false;
    $(id).classList.toggle('hidden', hide);
  }
  $('ghostTag').classList.toggle('hidden', !(play && !S.alive)); $('specBtn').classList.toggle('hidden', !(play && !S.alive));  $('joy').classList.toggle('hidden', !touch);
}
const stOf = (t) => map.tasks.find((x) => x.id === t.steps[Math.min(t.step, t.steps.length - 1)].st);
function taskPos(t) { return stOf(t).pos; }
function renderTaskList() {
  if (commsDown()) { $('taskList').innerHTML = '<div><b>📡 COMMS DOWN</b></div><div><small>Tasks unavailable until Communications is fixed</small></div>'; return; }
  const KIND = { common: 'Common', long: 'Long', short: 'Short' };
  const list = S.tasks.map((t) => { const n = t.steps.length, cur = stOf(t); return `<div class="${t.done ? 'done' : ''}">${t.done ? '✔' : '☐'} ${esc(t.name)} ${n > 1 ? `<small>(${t.done ? n : t.step}/${n})</small>` : ''} <small>${t.done ? '' : esc(cur.room)} · ${KIND[t.kind] || ''}</small></div>`; }).join('');
  const done = S.tasks.filter((t) => t.done).length;
  $('taskList').innerHTML = `<div><b>${S.role === 'imp' ? 'Fake tasks' : 'Tasks'}</b> <small>${done}/${S.tasks.length} ▾</small></div>${list}`;
}
const commsDown = () => S.sabInfo && S.sabInfo.kind === 'comms' && S.role !== 'imp';
const critSab = (k) => k === 'reactor' || k === 'o2';
function refreshTaskMarkers() { world.setMarkers('task', commsDown() ? [] : S.tasks.filter((t) => !t.done).map(taskPos), 0xffd400); }
function roomAt(x, z) {
  if (map.roomRects) { for (const [k, rs] of Object.entries(map.roomRects)) for (const r of rs) if (x >= r[0] && x <= r[1] && z >= r[2] && z <= r[3]) return k; return 'Passage'; }
  let best = 'Hallway', bd = 1e9; for (const [k, p] of Object.entries(map.rooms)) { const d = dist2(x, z, p[0], p[1]); if (d < bd) { bd = d; best = k; } }
  return bd <= map.roomSpread ? best : 'Hallway';
}
function findUsable() {
  const { x, z } = S.me; let best = null;
  const consider = (kind, id, pos, range, extra = {}) => { const d = dist2(x, z, pos[0], pos[1]); if (d <= range && (!best || d < best.d)) best = { kind, id, pos, d, ...extra }; };
  if (S.inVent) return { kind: 'ventexit' };
  for (const t of S.tasks) if (!t.done) consider('task', t.uid, taskPos(t), CONST.USE_RANGE, { t });
  if (S.alive && S.sabInfo) for (const [k, pos] of Object.entries(S.sabInfo.stations)) consider('sab', S.sabInfo.kind, pos, CONST.USE_RANGE, { station: k });
  if (world.ship && !S.climb && (S.phase === 'play' || S.phase === 'lobby')) for (const po of map.portals) { if (portalInfo(po).stairs) continue; po.ends.forEach((en, i) => consider('ladder', po.id, en.pos, 2.0, { po, i, up: world.lvlOf(en.arrive[1]) > world.lvlOf(en.pos[1]) })); }
  if (S.alive && S.em > 0 && !(S.sab && critSab(S.sab.kind)) && S.phase === 'play') consider('button', 'button', map.button, CONST.BUTTON_RANGE);
  if (S.alive && S.phase === 'play') { consider('cams', 'cams', map.consoles.cams, CONST.USE_RANGE); consider('admin', 'admin', map.consoles.admin, CONST.USE_RANGE); }
  return best;
}
function findKillTarget() {
  if (S.role !== 'imp' || !S.alive || S.inVent) return null; let best = null;
  for (const p of S.players.values()) {
    if (p.id === S.id || !p.vis || !p.al || p.vent || S.imps.includes(p.id)) continue;
    const d = dist2(S.me.x, S.me.z, p.tx, p.tz); if (d <= ((S.settings && S.settings.killRange) || CONST.KILL_RANGE) && (!best || d < best.d)) best = { p, d };
  }
  return best && best.p;
}
const findBody = () => { if (!S.alive || S.inVent) return null; for (const b of S.bodies.values()) if (dist2(S.me.x, S.me.z, b.x, b.z) <= CONST.REPORT_RANGE) return b; return null; };
function findVent() { let best = null; for (const v of map.vents) { const d = dist2(S.me.x, S.me.z, v.pos[0], v.pos[1]); if (d <= CONST.USE_RANGE && (!best || d < best.d)) best = { v, d }; } return best && best.v; }
const USE_LABEL = { ladder: 'CLIMB', button: 'MEETING', ventexit: 'EXIT', cams: 'CAMERAS', admin: 'ADMIN MAP' };

const useLabel = () => (S.use ? (S.use.kind === 'ladder' ? (S.use.up ? 'CLIMB UP' : 'CLIMB DOWN') : (USE_LABEL[S.use.kind] || 'USE')) : 'USE');
function updateHud() {
  $('progBar').style.width = (Math.max(0, S.progress) * 100).toFixed(1) + '%'; $('progWrap').style.opacity = S.progress < 0 ? 0.35 : 1; if (S.progress < 0) $('progBar').style.width = '0%';
  if (S.phase !== 'play') { S.use = S.phase === 'lobby' && world.ship ? findUsable() : null; $('aUse').classList.toggle('hidden', !S.use); $('aUse').classList.toggle('on', !!S.use); $('aUse').classList.toggle('off', !S.use); $('aUse').firstChild.textContent = useLabel(); return; }
  S.lastRoom = roomAt(S.me.x, S.me.z); $('locTag').textContent = '📍 ' + S.lastRoom + (S.track ? (S.track.lost ? '  ·  🎯 signal lost (vent)' : '  ·  🎯 ' + CONST.COLORS[S.track.c][0] + ' in ' + roomAt(S.track.x, S.track.z) + ' (' + Math.ceil(S.track.left / 1000) + 's)') : '');
  S.use = findUsable();
  $('aUse').classList.toggle('on', !!S.use); $('aUse').classList.toggle('off', !S.use);
  $('aUse').firstChild.textContent = useLabel();
  const body = findBody(); $('aReport').classList.toggle('off', !body);
  if (S.sub) {
    const a = $('aAbility');
    const label = { scientist: 'SCAN', guardian: 'SHIELD', detective: 'EXAMINE', tracker: 'TRACK', shapeshifter: 'SHIFT', phantom: 'VANISH', cleaner: 'CLEAN' }[S.sub];
    if (label) {
      let off = false, extra = '';
      if (S.sub === 'scientist') { off = !S.alive || S.uses <= 0 || S.inVent; extra = S.uses + ' left'; }
      if (S.sub === 'guardian') { off = S.alive || S.uses <= 0; extra = S.alive ? 'when dead' : S.uses + ' left'; }
      if (S.sub === 'detective') { off = !S.alive || !findBody() || S.acd > 0; extra = S.acd > 0 ? Math.ceil(S.acd / 1000) + 's' : 'Q'; }
      if (S.sub === 'tracker') { off = !S.alive || S.uses <= 0 || S.inVent; extra = S.uses + ' left'; }
      if (S.sub === 'shapeshifter' || S.sub === 'phantom') { off = !S.alive || S.inVent || S.acd > 0; extra = S.ad > 0 ? 'ON ' + Math.ceil(S.ad / 1000) + 's' : S.acd > 0 ? Math.ceil(S.acd / 1000) + 's' : 'Q'; }
      if (S.sub === 'cleaner') { off = !S.alive || S.inVent || S.acd > 0 || ![...S.bodies.values()].some((b) => dist2(S.me.x, S.me.z, b.x, b.z) <= CONST.REPORT_RANGE + 1.5); extra = S.acd > 0 ? Math.ceil(S.acd / 1000) + 's' : 'Q'; }
      a.classList.toggle('off', off); a.firstChild.textContent = label; a.querySelector('small').textContent = extra;
    }
    if (S.sub === 'engineer') {
      const vent = S.inVent ? true : findVent(); $('aVent').classList.toggle('off', !vent || !S.alive || (!S.inVent && S.uses <= 0));
      $('aVent').querySelector('small').textContent = S.inVent ? Math.ceil((S.vl || 0) / 1000) + 's' : S.uses + ' left';
      if (!S.inVent) $('ventMenu').classList.add('hidden');
    }
  }
  if (S.role === 'imp') {
    const tgt = findKillTarget(); const ready = S.killCd <= 0;
    $('aKill').classList.toggle('off', !(tgt && ready && S.alive)); $('aKill').classList.toggle('cd', !ready);
    $('aKill').firstChild.textContent = ready ? 'KILL' : Math.ceil(S.killCd / 1000) + 's';
    if (!S.inVent) $('ventMenu').classList.add('hidden'); const vent = S.inVent ? true : findVent(); $('aVent').classList.toggle('off', !vent || !S.alive);
    const canSab = S.alive; $('aSabotage').classList.toggle('off', !canSab);
    $('aSabotage').firstChild.textContent = S.sab ? 'DOORS' : S.sabCd > 0 ? 'SABOTAGE' : 'SABOTAGE';
  }
  if (S.sab && critSab(S.sab.kind)) {
    const s = Math.ceil(S.sab.left / 1000); const name = sabTxt(S.sab.kind, 2);
    $('sabBanner').classList.remove('hidden'); $('sabBanner').innerHTML = `${name} — ${s}s<br><small>${S.sab.kind === 'reactor' ? (mapId === 'galleon' ? 'Two players must hold both fuses' : 'Two players must hold both panels') : (mapId === 'galleon' ? 'Work both bilge pumps' : 'Enter the codes at both panels')}</small>`;
  } else if (S.sab) { $('sabBanner').classList.remove('hidden'); $('sabBanner').innerHTML = sabTxt(S.sab.kind, 2); }
  else $('sabBanner').classList.add('hidden');
}
let toastTimer = 0;
function toast(t, ms = 2000) { const el = $('toast'); el.textContent = t; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.textContent = ''; }, ms); }
function flashRed() { const el = $('redFlash'); el.classList.add('on'); setTimeout(() => { if (!S.sab || !critSab(S.sab.kind)) el.classList.remove('on'); }, 900); }

// ---------- small animations ----------
function slam(text, color, ms = 1900) {
  const old = document.getElementById('slam'); if (old) old.remove();
  const el = document.createElement('div'); el.id = 'slam'; el.style.setProperty('--c', color || '#c62828'); el.innerHTML = '<div>' + esc(text) + '</div>';
  document.body.appendChild(el); setTimeout(() => el.remove(), ms);
}
function popCheck() {
  const el = document.createElement('div'); el.className = 'taskpop'; el.textContent = '✔'; document.body.appendChild(el); setTimeout(() => el.remove(), 1000);
  const w = $('progWrap'); w.classList.remove('flash'); void w.offsetWidth; w.classList.add('flash');
}
function confetti() {
  const cols = ['#ffd400', '#3ddc84', '#4fc3f7', '#ff6b6b', '#ba68c8', '#fff'];
  for (let i = 0; i < 70; i++) { const c = document.createElement('i'); c.className = 'confetti'; c.style.left = Math.random() * 100 + 'vw'; c.style.background = cols[i % cols.length]; c.style.animationDuration = (2.2 + Math.random() * 2.2) + 's'; c.style.animationDelay = Math.random() * 0.8 + 's'; document.body.appendChild(c); setTimeout(() => c.remove(), 6000); }
}
function reveal() {
  const el = document.createElement('div'); const imp = S.role === 'imp'; sfx.role();
  const ri = ROLE_INFO[roleKey()];
  const partners = imp ? [...S.players.values()].filter((p) => S.imps.includes(p.id) && p.id !== S.id).map((p) => p.name) : [];
  const n = (S.settings && S.settings.impostors) || 1;
  const base = imp ? (partners.length ? 'Your partner: ' + partners.join(', ') : 'You work alone') : (S.sub ? ri[2] : `There ${n > 1 ? 'are impostors' : 'is an impostor'} among us`);
  const sub = imp && S.sub ? ri[2] + ' ' + base : base;
  el.style.cssText = 'position:fixed;inset:0;z-index:60;display:flex;flex-direction:column;align-items:center;justify-content:center;background:radial-gradient(#0a1230,#000);pointer-events:none;animation:fadeOut 5s forwards;text-align:center;padding:0 24px';
  el.innerHTML = `<div class="rv-title" style="font-size:clamp(28px,8vw,80px);font-weight:900;letter-spacing:6px;color:${ri[1]}">${ri[0]}</div><div class="rv-sub" style="margin-top:12px;font-size:20px;opacity:.9;max-width:640px">${esc(sub)}</div><div class="rv-dots">${[...S.players.values()].filter((p) => imp ? (p.id === S.id || S.imps.includes(p.id)) : true).slice(0, 12).map((p, i) => `<i style="background:${CONST.COLORS[p.color][1]};animation-delay:${0.9 + i * 0.12}s"></i>`).join('')}</div>` + (S.sub ? '<div style="margin-top:10px;font-size:14px;opacity:.6">You are still a crewmate: finish your tasks too</div>' : '');
  if (!document.getElementById('fadeStyle')) { const st = document.createElement('style'); st.id = 'fadeStyle'; st.textContent = '@keyframes fadeOut{0%,75%{opacity:1}100%{opacity:0}}'; document.head.appendChild(st); }
  document.body.appendChild(el); setTimeout(() => el.remove(), 5000);
}

// =====================================================================================
// maps (minimap, full map with room names, admin table)
// =====================================================================================
let mapCanvas;
function buildMinimap() {
  const { W, H } = nav.m; mapCanvas = document.createElement('canvas'); mapCanvas.width = W; mapCanvas.height = H;
  const ctx = mapCanvas.getContext('2d'); const img = ctx.createImageData(W, H);
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const on = nav.walk[r * W + c]; const o = ((H - 1 - r) * W + c) * 4;
    img.data[o] = on ? 70 : 12; img.data[o + 1] = on ? 96 : 16; img.data[o + 2] = on ? 140 : 28; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}
let mapView = null;
const mapP = (w, h, x, z) => { if (mapView) { const v = mapView; return [(x - v.xa) / (v.xb - v.xa) * w, (v.zb - z) / (v.zb - v.za) * h]; }
  return mapPFull(w, h, x, z); };
const mapPFull = (w, h, x, z) => { const { W, H, CX, CY, X0, Y0, CELL, S: sc } = nav.m; return [((x / sc + CX - X0) / CELL) * (w / W), (H - (CY - z / sc - Y0) / CELL) * (h / H)]; };
function roomLabels(ctx, w, h, size) {
  ctx.font = `bold ${size}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const [n, p] of Object.entries(map.rooms)) {
    const [px, py] = mapP(w, h, p[0], p[1]); const tw = ctx.measureText(n).width + 12;
    ctx.fillStyle = 'rgba(5,8,15,.72)'; ctx.beginPath(); ctx.roundRect(px - tw / 2, py - size * 0.75, tw, size * 1.5, size * 0.5); ctx.fill();
    ctx.strokeStyle = 'rgba(120,170,255,.6)'; ctx.lineWidth = 1; ctx.stroke(); ctx.fillStyle = '#fff'; ctx.fillText(n, px, py + 1);
  }
}
function drawMap(ctx, w, h, big) { try { drawMap0(ctx, w, h, big); } finally { mapView = null; } }
function drawMap0(ctx, w, h, big) {
  mapView = null; ctx.clearRect(0, 0, w, h);
  if (mapId === 'galleon' && !big) {   // mini-map shows only the deck you are on
    const L = world.lvlOf(S.me.z), DZ = map.meta.DZ, xa = -0.5, xb = 62.5, za = L * DZ - 11.5, zb = L * DZ + 11.5;
    const [x0, y0] = mapPFull(nav.m.W, nav.m.H, xa, zb), [x1, y1] = mapPFull(nav.m.W, nav.m.H, xb, za); ctx.drawImage(mapCanvas, x0, y0, x1 - x0, y1 - y0, 0, 0, w, h); mapView = { xa, xb, za, zb };
    ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(0, 0, w, 15); ctx.fillStyle = '#ffd89a'; ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'left'; ctx.fillText(map.meta.levelNames[L], 6, 11);
  } else ctx.drawImage(mapCanvas, 0, 0, w, h);
  const P = (x, z) => mapP(w, h, x, z);
  const dot = (pos, col, r, shape) => { const [px, py] = P(pos[0], pos[1]); ctx.fillStyle = col; ctx.beginPath(); if (shape === 'sq') ctx.rect(px - r, py - r, r * 2, r * 2); else ctx.arc(px, py, r, 0, 7); if (shape === 'ring') { ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.5, r * 0.28); ctx.stroke(); } else ctx.fill(); };
  const k = big ? Math.max(1.6, w / 520) : 1;
  for (const t of S.tasks) if (!t.done) dot(taskPos(t), '#ffd400', 3.5 * k);
  dot(map.consoles.cams, '#44ddff', 3 * k, 'sq'); dot(map.consoles.admin, '#44ddff', 3 * k, 'sq');
  if (S.sabInfo) for (const p of Object.values(S.sabInfo.stations)) dot(p, '#ff3b3b', 4 * k, 'sq');
  if (canVentNow()) for (const v of map.vents) dot(v.pos, '#ff8a65', 2.2 * k, 'sq');
  for (const d of map.doors) if (S.doorsClosed.has(d.id)) dot([d.rect[0], d.rect[1]], '#ff1744', 3 * k, 'sq');
  for (const b of S.bodies.values()) dot([b.x, b.z], '#ff2d2d', 3 * k);
  for (const p of S.players.values()) if (p.id !== S.id && p.vis && !p.left && !p.vent && S.phase !== 'menu') dot([p.tx, p.tz], CONST.COLORS[look(p).color][1], 3 * k);
  if (S.track && !S.track.lost) { dot([S.track.x, S.track.z], CONST.COLORS[S.track.c][1], 4.5 * k); dot([S.track.x, S.track.z], '#6fe0ff', 7 * k, 'ring'); }
  S.alerts = (S.alerts || []).filter((a) => a.until > Date.now()); for (const a of S.alerts) { dot([a.x, a.z], '#ff2d2d', 7 * k, 'ring'); dot([a.x, a.z], '#ff2d2d', 3 * k); }
  const [mx, my] = P(S.me.x, S.me.z); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(mx, my, 4.5 * k, 0, 7); ctx.fill(); ctx.stroke();
  if (big) roomLabels(ctx, w, h, Math.max(11, Math.round(w / 62)));
  if (big && mapId === 'galleon') { ctx.font = `bold ${Math.max(12, Math.round(w / 40))}px system-ui`; ctx.textAlign = 'left'; ctx.fillStyle = '#ffd89a'; map.meta.levelNames.forEach((n, i) => { const [px, py] = mapP(w, h, -1.5, i * map.meta.DZ + 10); ctx.fillText('⚓ ' + n, Math.max(4, px), py); }); }
}
function drawMinimap() {
  mapView = null;
  if (S.phase === 'menu' || $('hud').classList.contains('hidden')) return;
  const mm = $('minimap'); drawMap(mm.getContext('2d'), mm.width, mm.height, false);
  if (!$('fullmap').classList.contains('hidden')) drawMap(sizedCtx($('fullmapCanvas'), 1100, 0.74), ...cssSize($('fullmapCanvas')), true);
}
function sizedCtx(cv, maxW, maxHFrac) {
  const ratio = nav.m.W / nav.m.H, dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.floor(Math.min(innerWidth * 0.92, innerHeight * maxHFrac * ratio, maxW)), h = Math.floor(w / ratio);
  if (cv.dataset.w != w + 'x' + dpr) { cv.width = w * dpr; cv.height = h * dpr; cv.style.width = w + 'px'; cv.style.height = h + 'px'; cv.dataset.w = w + 'x' + dpr; }
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return ctx;
}
const cssSize = (cv) => [parseFloat(cv.style.width), parseFloat(cv.style.height)];
function toggleMap(force) { const el = $('fullmap'); const open = force ?? el.classList.contains('hidden'); el.classList.toggle('hidden', !open); if (open) drawMinimap(); }

let adminTimer = 0;
function openAdmin() { S.adminOn = true; $('adminView').classList.remove('hidden'); $('adminMsg').textContent = 'Live positions of living crew, by room'; net.send({ t: 'admin' });
  clearInterval(adminTimer); adminTimer = setInterval(() => { if (dist2(S.me.x, S.me.z, map.consoles.admin[0], map.consoles.admin[1]) > CONST.USE_RANGE + 1 || S.phase !== 'play') return closeAdmin(); net.send({ t: 'admin' }); }, 1000); drawAdmin({ rooms: {} }); }
function closeAdmin() { S.adminOn = false; clearInterval(adminTimer); $('adminView').classList.add('hidden'); }
function drawAdmin(m) {
  mapView = null;
  if (!S.adminOn) return; const cv = $('adminCanvas'); const ctx = sizedCtx(cv, 900, 0.6); const [w, h] = cssSize(cv);
  ctx.clearRect(0, 0, w, h); ctx.globalAlpha = 0.55; ctx.drawImage(mapCanvas, 0, 0, w, h); ctx.globalAlpha = 1; roomLabels(ctx, w, h, Math.max(11, Math.round(w / 62)));
  if (m.off) { $('adminMsg').textContent = 'Admin is offline during this sabotage'; return; }
  for (const [name, cols] of Object.entries(m.rooms || {})) {
    const p = map.rooms[name]; const [px, py] = mapP(w, h, p[0], p[1]);
    cols.forEach((c, i) => { ctx.fillStyle = CONST.COLORS[c][1]; ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(px - (cols.length - 1) * 9 + i * 18, py + 20, 8, 0, 7); ctx.fill(); ctx.stroke(); });
  }
}
function closeCams() { if (!S.camsOn) return; document.body.classList.remove('cams'); S.camsOn = false; $('camsView').classList.add('hidden'); net.send({ t: 'cams', on: false }); world.resize(); }

// =====================================================================================
// lobby UI
// =====================================================================================
function buildLobbyStatic() {
  $('selHat').innerHTML = CONST.HATS.map((h, i) => `<option value="${i}">${h}</option>`).join(''); $('selPet').innerHTML = CONST.PETS.map((h, i) => `<option value="${i}">${h}</option>`).join('');
  const send = () => net.send({ t: 'cosmetic', hat: +$('selHat').value, pet: +$('selPet').value }); $('selHat').onchange = send; $('selPet').onchange = send;
}
function renderLobby(m) {
  const host = S.hostId === S.id; $('lobbyCount').textContent = `${m.players.length}/${m.settings.maxPlayers} players${m.public ? ' · public' : ''}`;
  const colors = $('colors'); colors.innerHTML = ''; const taken = new Map(m.players.map((p) => [p.color, p.id]));
  CONST.COLORS.forEach(([name, hex], i) => {
    const d = document.createElement('i'); d.style.background = hex; d.title = name; const t = taken.get(i);
    if (t === S.id) d.classList.add('me'); else if (t != null) d.classList.add('taken'); d.onclick = () => { if (t == null) net.send({ t: 'color', c: i }); }; colors.appendChild(d);
  });
  const me = m.players.find((p) => p.id === S.id); if (me) { $('selHat').value = me.hat; $('selPet').value = me.pet; }
  $('plist').innerHTML = m.players.map((p) => `<div class="pr" data-id="${p.id}"><span class="dot" style="background:${CONST.COLORS[p.color][1]}"></span><span class="nm">${esc(p.name)}${p.id === S.id ? ' (you)' : ''}</span>${p.id === m.hostId ? '👑' : ''}${host && p.id !== S.id ? `<button class="mini" data-kick="${p.id}">Kick</button>` : ''}</div>`).join('');
  $('plist').querySelectorAll('[data-kick]').forEach((b) => { b.onclick = () => { if (confirm('Remove this player from the room?')) net.send({ t: 'kick', id: +b.dataset.kick }); }; });
  const st = $('settings');
  if (!st.dataset.built || st.dataset.host !== String(host)) {
    st.dataset.built = 1; st.dataset.host = String(host);
    st.innerHTML = `<label>Map<select data-k="map" ${host ? '' : 'disabled'}><option value="skeld">Space Station</option><option value="galleon">Pirate Galleon</option></select></label>` + SETTING_DEFS.map(([k, label, mn, mx, step]) => `<label>${label}<input data-k="${k}" type="number" min="${mn}" max="${mx}" step="${step}" ${host ? '' : 'disabled'}></label>`).join('')
      + `<label>Confirm ejects<input data-k="confirmEjects" type="checkbox" ${host ? '' : 'disabled'}></label><label>Public room<input data-k="public" type="checkbox" ${host ? '' : 'disabled'}></label>`;
    st.querySelectorAll('input,select').forEach((inp) => { inp.onchange = () => net.send({ t: 'setting', key: inp.dataset.k, value: inp.type === 'checkbox' ? inp.checked : inp.tagName === 'SELECT' ? inp.value : +inp.value }); });
  }
  st.querySelectorAll('input,select').forEach((inp) => { if (inp.tagName === 'SELECT') { inp.value = m.settings.map || 'skeld'; return; } const v = inp.dataset.k === 'public' ? m.public : m.settings[inp.dataset.k]; if (inp.type === 'checkbox') inp.checked = !!v; else if (document.activeElement !== inp) inp.value = v; });
  $('btnStart').classList.toggle('hidden', !host); $('btnStartTop').classList.toggle('hidden', !host); $('waitHost').classList.toggle('hidden', host);
}

// =====================================================================================
// tasks / interaction
// =====================================================================================
let taskPoll = 0;
function closeTask() {
  if (S.taskCleanup) { try { S.taskCleanup(); } catch {} S.taskCleanup = null; }
  clearInterval(taskPoll); clearInterval(S.visTimer); if (S.visOn) { net.send({ t: 'visual', on: false }); S.visOn = false; } S.taskOpen = false; S.taskKind = null; $('task').classList.add('hidden'); $('taskBody').innerHTML = '';
}
function openTask(title, type, pos, opts, onDone, kind = 'task', station = 'A', visual = false) {
  closeTask(); S.taskOpen = true; S.taskKind = kind; $('taskTitle').textContent = title; $('task').classList.remove('hidden');
  const api = {
    sfx, done: () => { closeTask(); onDone(); }, near: () => dist2(S.me.x, S.me.z, pos[0], pos[1]) <= CONST.USE_RANGE + 1,
    hold: (on) => net.send({ t: 'hold', k: 'reactor', s: station, on }), state: () => ({ other: S.sab && (station === 'A' ? S.sab.holdB : S.sab.holdA) }),
  };
  S.taskCleanup = openGame(type, $('taskBody'), api, opts);
  if (visual) { S.visOn = true; net.send({ t: 'visual', on: true }); S.visTimer = setInterval(() => net.send({ t: 'visual', on: true }), 1000); }
  taskPoll = setInterval(() => { if (!api.near()) { closeTask(); toast('You moved away'); } else if (S.phase !== 'play') closeTask(); }, 250);
}
function doUse() {
  if ((S.phase !== 'play' && !(S.phase === 'lobby' && world.ship)) || S.taskOpen || S.camsOn || S.adminOn) return; const u = S.use || findUsable(); if (!u) return; sfx.click();
  if (u.kind === 'ventexit') return net.send({ t: 'vent', id: null });
  if (u.kind === 'ladder') return startClimb(u.po, u.i);
  if (u.kind === 'button') return net.send({ t: 'button' });
  if (u.kind === 'cams') return net.send({ t: 'cams', on: true });
  if (u.kind === 'admin') return openAdmin();
  if (u.kind === 'task') {
    const t = u.t, step = t.steps[t.step], i = stOf(t);
    return openTask(step.title + ' — ' + i.room, step.type || i.type, i.pos, step.opts || {}, () => net.send({ t: 'task', id: i.id }), 'task', 'A', !!t.visual && S.role === 'crew' && S.alive);
  }
  if (u.kind === 'sab') {
    const kind = u.id;
    if (kind === 'lights') return openTask(sabTxt('lights', 3), 'lights', u.pos, {}, () => net.send({ t: 'fix', k: 'lights', s: 'A' }), 'sab', 'A');
    if (kind === 'comms') return openTask(sabTxt('comms', 3), 'comms', u.pos, {}, () => net.send({ t: 'fix', k: 'comms', s: 'A' }), 'sab', 'A');
    if (kind === 'reactor') return openTask(sabTxt('reactor', 3), 'reactor', u.pos, {}, () => {}, 'sab', u.station);
    if (kind === 'o2') return openTask(sabTxt('o2', 3), 'o2', u.pos, {}, () => net.send({ t: 'fix', k: 'o2', s: u.station }), 'sab', u.station);
  }
}
function doAbility() {
  if (!$('shiftPick').classList.contains('hidden')) return;
  if (S.phase !== 'play' || S.taskOpen || !S.sub) return;
  if (ABILITY_SUBS.includes(S.sub)) { sfx.click(); net.send({ t: 'ability' }); }
}
function doKill() { if (S.phase !== 'play' || S.killCd > 0) return; const t = findKillTarget(); if (t) { net.send({ t: 'kill', target: t.id }); world.burst(t.tx, t.tz, 0xd33a3a, 18); } }
function doReport() { if (S.phase !== 'play') return; if (findBody()) net.send({ t: 'report' }); }
function doVent() {
  if (S.phase !== 'play' || !canVentNow() || !S.alive) return;
  if (S.inVent) return net.send({ t: 'vent', id: null });
  const v = findVent(); if (v) net.send({ t: 'vent', id: v.id });
}
function buildVentMenu() {
  const box = $('ventMenu'); if (!box) return;
  if (!S.inVent || !S.ventId) { box.classList.add('hidden'); return; }
  const cur = map.vents.find((v) => v.id === S.ventId); if (!cur) return;
  const others = map.vents.filter((v) => v.group === cur.group && v.id !== cur.id);
  box.innerHTML = '<div class="vt">In vent: ' + cur.label + ' · go to</div>' + others.map((v) => '<button data-v="' + v.id + '">' + v.label + '</button>').join('') + '<button data-v="" class="exit">Exit vent</button>';
  box.querySelectorAll('button').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); net.send({ t: 'vent', id: b.dataset.v || null }); }; });
  box.classList.remove('hidden');
}
function doSabotage() { if (S.phase !== 'play' || S.role !== 'imp' || !S.alive) return; buildDoorBtns(); $('sabMenu').classList.remove('hidden'); }
let doorRefresh = 0;
function buildDoorBtns() {
  const rooms = [...new Set(map.doors.map((d) => d.room))];
  const box = $('doorBtns');
  if (box.dataset.built !== '1') {
    box.innerHTML = rooms.map((r) => '<button class="doorbtn" data-r="' + r + '"></button>').join(''); box.dataset.built = '1';
    box.querySelectorAll('button').forEach((b) => { b.onclick = () => { net.send({ t: 'doors', room: b.dataset.r }); S.doorReady[b.dataset.r] = Date.now() + 38000; $('sabMenu').classList.add('hidden'); clearInterval(doorRefresh); }; });
  }
  const render = () => {  // update labels in place: rebuilding the buttons every second broke touch scrolling
    const now = Date.now();
    box.querySelectorAll('button').forEach((b) => { const r = b.dataset.r, left = Math.ceil(((S.doorReady[r] || 0) - now) / 1000); const t = '🚪 ' + r + (left > 0 ? ' (' + left + 's)' : ''); if (b.textContent !== t) b.textContent = t; b.disabled = left > 0; });
  };
  render(); clearInterval(doorRefresh); doorRefresh = setInterval(() => { if ($('sabMenu').classList.contains('hidden')) clearInterval(doorRefresh); else render(); }, 1000);
  $('sabMenu').querySelectorAll('button[data-k]').forEach((b) => { b.disabled = !!S.sab || S.sabCd > 0; });
}

// =====================================================================================
// meeting
// =====================================================================================
function startMeetingUi(m) {
  S.phase = 'meeting'; closeTask(); closeCams(); closeAdmin(); $('sabMenu').classList.add('hidden'); toggleMap(false);
  S.clockSkew = m.now ? Date.now() - m.now : S.clockSkew;
  S.meeting = { ...m, voted: new Set(), caller: m.caller }; S.myVote = undefined; S.sel = null;
  for (const p of m.players) { const q = ensurePlayer(p.id, p); q.al = p.alive; }
  $('hud').classList.add('hidden'); $('meeting').classList.remove('hidden'); $('mResult').classList.add('hidden'); $('chatLog').innerHTML = '';
  const caller = S.players.get(m.caller);
  $('mTitle').textContent = m.bodyId != null ? `${caller ? caller.name : '?'} found a body!` : `${caller ? caller.name : '?'} called an emergency meeting`;
  sfx.stopSiren(); if (m.bodyId != null) { sfx.report(); slam('DEAD BODY REPORTED', '#b71c1c'); } else { sfx.meeting(); slam('EMERGENCY MEETING', '#c62828'); }
  const room = S.lastRoom; const chips = ['Where was it?', `I was in ${room}`, "Who's sus?", 'I saw nothing', 'Skip?', 'Not me!'];
  $('quick').innerHTML = chips.map((c) => `<button type="button">${esc(c)}</button>`).join('');
  $('quick').querySelectorAll('button').forEach((b) => { b.onclick = () => net.send({ t: 'chat', text: b.textContent }); });
  renderMeeting();
}
function renderMeeting() {
  const m = S.meeting; if (!m) return; const voting = m.sub === 'vote' && S.alive && S.myVote === undefined;
  const box = $('mPlayers'); box.innerHTML = '';
  for (const pl of m.players) {
    const p = S.players.get(pl.id); if (!p || p.left) continue;
    const d = document.createElement('div'); d.className = 'pl' + (p.al ? '' : ' dead') + (S.sel === p.id ? ' sel' : ''); d.dataset.id = p.id;
    d.innerHTML = `<span class="dot" style="background:${CONST.COLORS[p.color][1]}"></span><span class="nm">${esc(p.name)}${p.id === S.id ? ' (you)' : ''}</span><span class="tag">${p.al ? '' : '☠'}${S.imps.includes(p.id) && S.role === 'imp' ? ' 🔪' : ''}</span>${m.voted.has(p.id) ? '<span class="voted">✔</span>' : ''}`;
    d.onclick = () => { if (!voting || !p.al) return; sfx.click(); S.sel = S.sel === p.id ? null : p.id; renderMeeting(); };
    box.appendChild(d);
  }
  const btn = $('btnSkip'); btn.disabled = !voting;
  if (S.myVote !== undefined) btn.textContent = 'Vote cast ✔'; else if (!S.alive) btn.textContent = 'You are dead — ghosts cannot vote'; else if (m.sub === 'discuss') btn.textContent = 'Discussion… voting opens soon';
  else if (S.sel != null) btn.textContent = `Confirm vote: ${S.players.get(S.sel).name}`; else btn.textContent = 'Skip vote';
}
function tickMeeting() {
  const m = S.meeting; if (!m) return;
  const end = m.sub === 'discuss' ? m.discussEnd : m.voteEnd; const left = Math.max(0, Math.round((end - (Date.now() - S.clockSkew)) / 1000));
  $('mTimer').textContent = (m.sub === 'discuss' ? 'Discuss ' : 'Vote ') + left + 's';
  document.querySelectorAll('#mPlayers .pl').forEach((el) => { el.classList.toggle('speaking', el.dataset.id == S.id ? voice.isSpeaking(0) : voice.isSpeaking(+el.dataset.id)); });
}
function addChat(m) {
  const target = S.phase === 'meeting' ? $('chatLog') : S.phase === 'lobby' ? $('lobbyLog') : null; if (!target) return;
  const d = document.createElement('div'); if (m.ghost) d.className = 'gh';
  d.innerHTML = `<b style="color:${CONST.COLORS[m.color][1]}">${esc(m.name)}${m.ghost ? ' ☠' : ''}:</b>${esc(m.text)}`; target.appendChild(d); target.scrollTop = target.scrollHeight;
}

// ----- ejection cinematic -----
let ejectAnim = null;
function stopEject() { ejectAnim = null; }
function drawChar(ctx, x, y, s, rot, color) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.fillStyle = color; ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = s * 0.04;
  ctx.beginPath(); ctx.roundRect(-0.26 * s, -0.42 * s, 0.52 * s, 0.84 * s, 0.26 * s); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(-0.12 * s, 0.34 * s, 0.09 * s, 0.2 * s); ctx.fillRect(0.03 * s, 0.34 * s, 0.09 * s, 0.2 * s);
  ctx.fillStyle = '#fff'; for (const ex of [-0.1, 0.1]) { ctx.beginPath(); ctx.ellipse(ex * s, -0.18 * s, 0.075 * s, 0.09 * s, 0, 0, 7); ctx.fill(); ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(ex * s + 0.02 * s, -0.17 * s, 0.035 * s, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; }
  ctx.restore();
}
function drawEject(nowMs) {
  const a = ejectAnim; if (!a) return; const cv = $('ejectCanvas'); const w = cv.clientWidth, h = cv.clientHeight; if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const ctx = cv.getContext('2d'), t = (nowMs - a.t0) / 1000;
  ctx.fillStyle = '#02040a'; ctx.fillRect(0, 0, w, h);
  for (const st of a.stars) { const x = ((st.x - t * st.v * 120) % w + w) % w; ctx.fillStyle = `rgba(255,255,255,${st.a})`; ctx.fillRect(x, st.y * h, st.s, st.s); }
  if (a.color) { const p = Math.min(1, t / 3.6); const x = -0.1 * w + p * 1.2 * w, y = h * 0.42 + Math.sin(t * 1.6) * h * 0.05 - p * h * 0.08; drawChar(ctx, x, y, Math.min(w, h) * 0.22 * (1 - p * 0.35), t * 4.2, a.color); }
}
function showResult(m) {
  if (!S.meeting) return; S.meeting.sub = 'result'; sfx.eject();
  const tally = {}; for (const v of m.votes) tally[v.target] = (tally[v.target] || 0) + 1;
  const parts = Object.entries(tally).map(([k, n]) => `${k === 'skip' ? 'Skip' : esc((S.players.get(+k) || { name: '?' }).name)}: ${n}`).join(' · ');
  let head;
  if (m.ejected == null) head = m.tie ? 'Tie — no one was ejected.' : 'No one was ejected.';
  else head = `${esc(m.name)} was ejected.` + (m.impostor === true ? '<br><span style="color:#ff5b5b">They WERE an Impostor.</span>' : m.impostor === false ? '<br><span style="color:#7ad9ff">They were NOT an Impostor.</span>' : '');
  const el = $('mResult'); el.classList.remove('hidden'); $('ejectText').innerHTML = `<div>${head}</div><div class="votes">${parts || 'No votes were cast'}</div>`;
  $('ejectText').style.opacity = 0; setTimeout(() => { $('ejectText').style.transition = 'opacity .8s'; $('ejectText').style.opacity = 1; }, m.ejected != null ? 2600 : 200);
  ejectAnim = { t0: performance.now(), color: m.ejected != null ? CONST.COLORS[m.color][1] : null, stars: Array.from({ length: 140 }, () => ({ x: Math.random() * 2000, y: Math.random(), v: 0.3 + Math.random(), s: 1 + Math.random() * 2, a: 0.4 + Math.random() * 0.6 })) };
  const p = S.players.get(m.ejected); if (p) p.al = false;
}

// =====================================================================================
// end
// =====================================================================================
const STATS_KEY = 'crew3d_stats';
function loadStats() { try { return JSON.parse(localStorage.getItem(STATS_KEY)) || { games: 0, wins: 0, imp: 0, kills: 0 }; } catch { return { games: 0, wins: 0, imp: 0, kills: 0 }; } }
function showStats() { const st = loadStats(); const el = $('stats'); if (el) el.textContent = st.games ? `Your record: ${st.wins}/${st.games} wins · ${st.imp} games as impostor` : ''; }
function recordStats(m) { if (S.statsDone) return; S.statsDone = true; try { const st = loadStats(); const mine = m.roles && m.roles.find((r) => r.id === S.id); const wasImp = S.role === 'imp'; st.games++; st.imp += wasImp ? 1 : 0; if ((m.winner === 'imp') === wasImp) st.wins++; localStorage.setItem(STATS_KEY, JSON.stringify(st)); showStats(); } catch {} }
function showEnd(m) {
  recordStats(m);
  if (m.hostId != null) S.hostId = m.hostId;
  S.phase = 'ended'; closeTask(); closeCams(); closeAdmin(); sfx.stopSiren(); $('redFlash').classList.remove('on'); $('meeting').classList.add('hidden'); $('hud').classList.add('hidden'); $('sabMenu').classList.add('hidden'); stopEject();
  const crewWon = m.winner === 'crew'; $('end').classList.remove('hidden');
  if ((m.winner === 'crew') === (S.role !== 'imp')) confetti();
  $('endTitle').textContent = crewWon ? 'CREWMATES WIN' : 'IMPOSTORS WIN'; $('endTitle').className = crewWon ? 'win-crew' : 'win-imp'; $('endReason').textContent = m.reason;
  $('endRoles').innerHTML = m.roles.map((r) => `<div class="${r.role === 'imp' ? 'imp' : ''}"><span style="color:${CONST.COLORS[r.color][1]}">●</span> ${esc(r.name)} — ${r.role === 'imp' ? 'Impostor' + (r.sub ? ' (' + r.sub[0].toUpperCase() + r.sub.slice(1) + ')' : '') : r.sub ? ({ engineer: 'Engineer', scientist: 'Scientist', guardian: 'Guardian angel', detective: 'Detective', tracker: 'Tracker', noisemaker: 'Noisemaker' })[r.sub] : 'Crewmate'}${r.alive ? '' : ' ☠'}</div>`).join('');
  const host = S.hostId === S.id; $('btnAgain').classList.toggle('hidden', !host); $('endWait').classList.toggle('hidden', host);
  (crewWon === (S.role === 'crew')) ? sfx.win() : sfx.lose();
}

// =====================================================================================
// voice gating (who can I hear right now?)
// =====================================================================================
function gainFor(id) {
  const p = S.players.get(id); if (!p || p.left) return 0;
  if (S.phase === 'lobby' || S.phase === 'ended' || S.phase === 'menu') return 1;
  if (S.phase === 'meeting') return !p.al && S.alive ? 0 : 1;
  if (!p.al) return S.alive ? 0 : 1;
  if (!p.vis) return 0;
  if (S.inVent && canVentNow()) return 0.5;
  const d = dist2(S.me.x, S.me.z, p.tx, p.tz); return Math.max(0, Math.min(1, 1 - (d - 3) / 11));
}
setInterval(() => {
  for (const id of voice.peers.keys()) voice.setGain(id, gainFor(id) * (S.volVoice ?? 1));
  if (S.phase === 'meeting') tickMeeting();
  if (S.phase === 'lobby') document.querySelectorAll('#plist .pr').forEach((el) => el.classList.toggle('speaking', el.dataset.id == S.id ? voice.isSpeaking(0) : voice.isSpeaking(+el.dataset.id)));
}, 100);
function updateMuteBtn() { $('btnMute').textContent = !voice.micOk ? '🎤✕ No mic' : voice.muted ? '🔇 Muted' : '🎤 Mic on'; }

// =====================================================================================
// input bindings
// =====================================================================================
function cycleView() { const m = world.cycleMode(); $('btnView').textContent = VIEW_LABEL[m]; if (m === 'fpp') world.fppPitch = 0; document.body.classList.toggle('topview', m === 'top'); toast(VIEW_LABEL[m].slice(3), 1200); }
function bindUi() {
  $('btnPractice').onclick = () => { if (!$('name').value.trim()) { $('menuErr').textContent = 'Please type a name first.'; return; } $('practiceMenu').classList.remove('hidden'); };
  $('practiceCancel').onclick = () => $('practiceMenu').classList.add('hidden');
  $('practiceMenu').querySelectorAll('button[data-r]').forEach((b) => (b.onclick = () => { $('practiceMenu').classList.add('hidden'); enterPractice(b.dataset.r); }));
  $('btnCreate').onclick = () => { S.practice = false; enter('create'); }; $('btnJoin').onclick = () => enter('join');
  $('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') enter('join'); }); $('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') enter($('code').value ? 'join' : 'create'); });
  $('btnBrowse').onclick = async () => {
    $('publicList').innerHTML = '<div class="tiny">Looking…</div>';
    try { const list = await (await fetch('/api/rooms')).json();
      $('publicList').innerHTML = list.length ? list.map((r) => `<div class="pub"><span>${esc(r.host)}'s game · ${r.players}/${r.max}</span><button class="mini" data-c="${r.code}">Join</button></div>`).join('') : '<div class="tiny">No public games right now. Create one and tick “Public room”.</div>';
      $('publicList').querySelectorAll('button').forEach((b) => { b.onclick = () => { $('code').value = b.dataset.c; enter('join'); }; });
    } catch { $('publicList').innerHTML = '<div class="tiny">Could not load the list.</div>'; }
  };
  $('howto').onclick = (e) => { e.preventDefault(); $('howtoBox').classList.remove('hidden'); }; $('howtoClose').onclick = () => $('howtoBox').classList.add('hidden');
  $('btnStart').onclick = $('btnStartTop').onclick = () => { sfx.init(); net.send({ t: 'start' }); }; $('btnAgain').onclick = () => net.send({ t: 'again' });
  $('copyLink').onclick = () => { const url = `${location.origin}/?room=${S.code}`; navigator.clipboard && navigator.clipboard.writeText(url); $('copyLink').textContent = 'Copied!'; setTimeout(() => { $('copyLink').textContent = 'Copy invite link'; }, 1500); };
  $('lobbyToggle').onclick = () => $('lobbySide').classList.toggle('open');
  $('lobbyChatForm').onsubmit = (e) => { e.preventDefault(); const v = $('lobbyChatInput').value.trim(); if (v) net.send({ t: 'chat', text: v }); $('lobbyChatInput').value = ''; };
  $('btnMute').onclick = () => { voice.setMuted(!voice.muted); updateMuteBtn(); };
  try { const pv = JSON.parse(localStorage.getItem('crew3d_vol') || '{}'); S.volVoice = pv.v ?? 1; S.volSfx = pv.s ?? 1; } catch { S.volVoice = 1; S.volSfx = 1; }
  $('volVoice').value = S.volVoice * 100; $('volSfx').value = S.volSfx * 100; sfx.vol = S.volSfx; showStats();
  const saveVol = () => { try { localStorage.setItem('crew3d_vol', JSON.stringify({ v: S.volVoice, s: S.volSfx })); } catch {} };
  $('volVoice').oninput = () => { S.volVoice = $('volVoice').value / 100; saveVol(); }; $('volSfx').oninput = () => { S.volSfx = $('volSfx').value / 100; sfx.setVol(S.volSfx); saveVol(); };
  $('btnSfx').onclick = () => { $('btnSfx').textContent = sfx.toggle() ? '🔊' : '🔇'; };
  $('btnGfx').onclick = () => { const q = world.quality === 'high' ? 'low' : 'high'; world.setQuality(q); $('btnGfx').textContent = 'Gfx: ' + q; };
  $('btnView').onclick = cycleView; $('btnHudMenu').onclick = () => $('voiceBar').classList.toggle('open');
  $('btnFs').onclick = () => { const d = document, el = d.documentElement; if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d); else { const p = (el.requestFullscreen || el.webkitRequestFullscreen).call(el); if (p && p.then) p.then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {})).catch(() => {}); } };
  $('btnMap').onclick = () => toggleMap(); $('minimap').onclick = () => toggleMap(); $('fullmap').onclick = () => toggleMap(false);
  $('mapClose').onclick = () => toggleMap(false); $('adminClose').onclick = closeAdmin; $('camsClose').onclick = closeCams;
  $('taskClose').onclick = closeTask; $('sabClose').onclick = () => $('sabMenu').classList.add('hidden');
  $('taskList').onclick = () => $('taskList').classList.toggle('collapsed');
  $('sabMenu').querySelectorAll('button[data-k]').forEach((b) => { b.onclick = () => { net.send({ t: 'sabotage', kind: b.dataset.k }); $('sabMenu').classList.add('hidden'); }; });
  $('shiftCancel').onclick = closeShift;
  $('specBtn').onclick = cycleSpectate;
  $('aUse').onclick = doUse; $('aKill').onclick = doKill; $('aReport').onclick = doReport; $('aVent').onclick = doVent; $('aAbility').onclick = doAbility; $('aSabotage').onclick = doSabotage;
  $('btnSkip').onclick = () => { if (S.meeting && S.meeting.sub === 'vote' && S.alive && S.myVote === undefined) { S.myVote = S.sel == null ? 'skip' : S.sel; net.send({ t: 'vote', target: S.myVote }); renderMeeting(); } };
  $('chatForm').onsubmit = (e) => { e.preventDefault(); const v = $('chatInput').value.trim(); if (v) net.send({ t: 'chat', text: v }); $('chatInput').value = ''; };

  addEventListener('keydown', (e) => {
    if ((e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = /^Key[A-Z]$/.test(e.code) ? e.code[3].toLowerCase() : e.key.toLowerCase();
    if (k === 'tab') { e.preventDefault(); if (S.phase === 'play') toggleMap(); return; }
    if (k === 'escape') { closeShift(); closeTask(); closeCams(); closeAdmin(); $('sabMenu').classList.add('hidden'); toggleMap(false); return; }
    if ('wasd'.includes(k) || k.startsWith('arrow')) { S.keys.add(k); e.preventDefault(); return; }
    if (k === 'e' || k === ' ') { e.preventDefault(); doUse(); } else if (k === 'r') doReport(); else if (k === 'f') doKill(); else if (k === 'v') doVent(); else if (k === 'q') doAbility();
    else if (k === 't') doSabotage(); else if (k === 'c') cycleView(); else if (k === 'b') cycleSpectate(); else if (k === 'm') { voice.setMuted(!voice.muted); updateMuteBtn(); }
    else if (k === '[') world.yaw -= 0.25; else if (k === ']') world.yaw += 0.25;
  });
  addEventListener('keyup', (e) => S.keys.delete(/^Key[A-Z]$/.test(e.code) ? e.code[3].toLowerCase() : e.key.toLowerCase())); addEventListener('blur', () => S.keys.clear());
  for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault());

  const cv = $('c'); let drag = null;
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('pointerdown', (e) => { sfx.init(); drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
    world.yaw -= dx * 0.006;
    if (world.mode === 'fpp') world.fppPitch = Math.max(-0.9, Math.min(0.9, world.fppPitch - dy * 0.004));
    else if (world.mode === 'tpp') world.pitch = Math.max(0.45, Math.min(1.3, world.pitch + dy * 0.004));
  });
  cv.addEventListener('pointerup', () => { drag = null; }); cv.addEventListener('pointercancel', () => { drag = null; });
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const s = Math.sign(e.deltaY); if (world.mode === 'top') world.topDist = Math.max(7, Math.min(13, world.topDist + s * 1)); else world.dist = Math.max(5, Math.min(15, world.dist + s * 0.8)); }, { passive: false });
  // pinch zoom (touch)
  const pts = new Map(); let pinch = 0;
  cv.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, e); }); cv.addEventListener('pointerup', (e) => { pts.delete(e.pointerId); pinch = 0; });
  cv.addEventListener('pointermove', (e) => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e); if (pts.size === 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (pinch) { const k = pinch / d; if (world.mode === 'top') world.topDist = Math.max(7, Math.min(13, world.topDist * k)); else world.dist = Math.max(5, Math.min(15, world.dist * k)); } pinch = d; } });

  // virtual joystick
  const joy = $('joy'), knob = $('joyKnob'); let jid = null;
  const jmove = (e) => { const r = joy.getBoundingClientRect(); let x = (e.clientX - r.left - r.width / 2) / (r.width / 2), y = (e.clientY - r.top - r.height / 2) / (r.height / 2); const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } S.joy.x = x; S.joy.y = -y; knob.style.left = (40 + x * 40) + 'px'; knob.style.top = (40 + y * 40) + 'px'; };
  joy.addEventListener('pointerdown', (e) => { jid = e.pointerId; joy.setPointerCapture(jid); jmove(e); sfx.init(); });
  joy.addEventListener('pointermove', (e) => { if (e.pointerId === jid) jmove(e); });
  const jend = (e) => { if (e.pointerId !== jid) return; jid = null; S.joy.x = S.joy.y = 0; knob.style.left = '40px'; knob.style.top = '40px'; };
  joy.addEventListener('pointerup', jend); joy.addEventListener('pointercancel', jend);

  // portrait hint on phones
  const hint = () => $('rotateHint').classList.toggle('hidden', !(touch && innerHeight > innerWidth && innerWidth < 700 && !sessionStorage.getItem('crew3d.hint')));
  $('rotateOk').onclick = () => { sessionStorage.setItem('crew3d.hint', 1); hint(); }; addEventListener('resize', hint); hint();
  updateMuteBtn();
}
