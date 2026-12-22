import { Nav, CONST } from '/shared/nav.js';
import { Net } from './net.js';
import { Sfx } from './audio.js';
import { Voice } from './voice.js';
import { World } from './world.js';
import { openGame } from './tasks.js';

const $ = (id) => document.getElementById(id);
const net = new Net(), sfx = new Sfx(), voice = new Voice(net, sfx);
let world, nav, map;
const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
const SETTING_DEFS = [
  ['impostors', 'Impostors', 1, 3, 1], ['killCooldown', 'Kill cooldown (s)', 10, 60, 5], ['speed', 'Player speed', 0.75, 1.5, 0.25],
  ['tasks', 'Tasks per player', 2, 12, 1], ['discuss', 'Discussion time (s)', 0, 60, 5], ['vote', 'Voting time (s)', 15, 120, 5],
  ['emergencies', 'Emergency meetings', 0, 3, 1], ['impostorVision', 'Impostor vision', 1, 2.5, 0.25],
];

const S = {
  phase: 'menu', id: 0, code: '', hostId: 0, settings: {}, players: new Map(), role: 'crew', imps: [], tasks: [],
  progress: 0, sab: null, sabInfo: null, alive: true, inVent: false, ventId: null, killCd: 0, sabCd: 0, em: 0, vr: 0,
  me: { x: 0, z: 0, ry: 0, mv: false }, bodies: new Map(), meeting: null, taskOpen: false, myVote: undefined, sel: null,
  keys: new Set(), joy: { x: 0, y: 0 }, lastSend: 0, lastSent: { x: 0, z: 0 }, use: null,
};
window.__crew = { S, net, voice }; // handy for debugging

// =====================================================================================
// boot
// =====================================================================================
(async function boot() {
  const q = new URLSearchParams(location.search); if (q.get('room')) $('code').value = q.get('room').toUpperCase().slice(0, 4);
  $('name').value = localStorage.getItem('crew3d.name') || '';
  map = await (await fetch('/assets/mapdata.json')).json(); nav = new Nav(map);
  world = new World($('c')); window.__crew.world = world;
  try {
    await world.loadMap('/assets/map.glb', (p) => { $('loadMsg').textContent = `Loading map… ${Math.round(p * 100)}%`; });
  } catch (e) { $('loadMsg').textContent = 'Failed to load the map: ' + e.message; return; }
  world.addVentProps(map.vents); world.addButtonProp(map.button);
  buildMinimap();
  $('loading').classList.add('hidden');
  const c = map.rooms.Cafeteria; S.me.x = c[0]; S.me.z = c[1];
  bindUi(); requestAnimationFrame(loop);
})();

// =====================================================================================
// networking
// =====================================================================================
async function enter(mode) {
  const name = $('name').value.trim(); if (!name) { $('menuErr').textContent = 'Please type a name first.'; return; }
  const code = $('code').value.trim().toUpperCase();
  if (mode === 'join' && code.length !== 4) { $('menuErr').textContent = 'Enter the 4-letter room code.'; return; }
  localStorage.setItem('crew3d.name', name); $('menuErr').textContent = 'Connecting…';
  sfx.init();
  try { await net.connect(); } catch (e) { $('menuErr').textContent = e.message; return; }
  net.send({ t: mode, name, code });
  voice.start().then((ok) => { if (!ok) toast('Microphone unavailable — you can still hear others', 3500); updateMuteBtn(); });
}

net.onclose = () => { if (S.phase !== 'menu') { toast('Disconnected from server. Reloading…', 4000); setTimeout(() => location.reload(), 3500); } };
net.on('err', (m) => { if (S.phase === 'menu') $('menuErr').textContent = m.msg; else toast(m.msg, 3000); });

net.on('joined', (m) => {
  S.id = m.id; S.code = m.code; S.phase = 'lobby'; S.me.x = m.x; S.me.z = m.z;
  $('menu').classList.add('hidden'); $('lobby').classList.remove('hidden'); $('hud').classList.remove('hidden');
  setHudMode('lobby'); $('roomCode').textContent = m.code;
  history.replaceState(null, '', `/?room=${m.code}`);
  for (const id of m.peers) voice.connectTo(id);
  world.camInit = false;
});

net.on('lobby', (m) => {
  S.hostId = m.hostId; S.settings = m.settings;
  const ids = new Set(m.players.map((p) => p.id));
  for (const p of m.players) ensurePlayer(p.id, p);
  for (const [id, p] of S.players) if (!ids.has(id)) removePlayer(id);
  renderLobby(m);
});
net.on('left', (m) => { const p = S.players.get(m.id); if (p && S.phase !== 'lobby') { toast(`${p.name} left the game`); p.left = true; p.al = false; p.vis = false; if (p.mesh) p.mesh.visible = false; } });
net.on('tp', (m) => { S.me.x = m.x; S.me.z = m.z; world.camInit = false; });
net.on('tolobby', () => {
  S.phase = 'lobby'; S.alive = true; S.inVent = false; S.sab = null; S.sabInfo = null; S.role = 'crew'; S.imps = [];
  for (const p of S.players.values()) { p.al = true; p.left = false; if (p.mesh) world.setGhost(p.mesh, false); }
  clearBodies(); world.setMarkers('task', [], 0); world.setMarkers('sab', [], 0); sfx.stopSiren();
  $('end').classList.add('hidden'); $('lobby').classList.remove('hidden'); setHudMode('lobby'); $('redFlash').classList.remove('on'); $('sabBanner').classList.add('hidden');
});

net.on('start', (m) => {
  S.phase = 'play'; S.role = m.role; S.imps = m.impostors; S.tasks = m.tasks.map((t) => ({ ...t, info: map.tasks.find((x) => x.id === t.id) }));
  S.alive = true; S.inVent = false; S.me.x = m.x; S.me.z = m.z; S.killCd = m.killCooldown * 1000; S.settings = m.settings; S.sab = null;
  for (const p of m.players) ensurePlayer(p.id, p);
  for (const p of S.players.values()) { p.al = true; if (p.mesh) world.setGhost(p.mesh, false); refreshTag(p); }
  $('lobby').classList.add('hidden'); $('end').classList.add('hidden'); setHudMode('play');
  world.setMarkers('task', S.tasks.map((t) => t.info.pos), 0xffd400); world.camInit = false;
  renderTaskList(); reveal();
});
net.on('taskok', (m) => { const t = S.tasks.find((x) => x.id === m.id); if (t) t.done = true; sfx.done(); toast('Task complete ✔'); renderTaskList(); refreshTaskMarkers(); });
net.on('dead', () => {
  S.alive = false; sfx.kill(); toast('You were killed!', 3000); flashRed(); $('ghostTag').classList.remove('hidden'); setSelfGhost();
});
net.on('ev', (m) => { if (m.k === 'kill') sfx.kill(); else if (m.k === 'vent') sfx.vent(); });
net.on('vent', (m) => {
  S.inVent = m.on; S.ventId = m.id || null; S.me.x = m.x; S.me.z = m.z; world.camInit = false; sfx.vent();
  if (m.on) toast('In vent — V: next vent · E: exit', 2500);
});
net.on('sab', (m) => {
  S.sabInfo = { kind: m.kind, stations: m.stations };
  world.setMarkers('sab', Object.values(m.stations), 0xff3b3b);
  if (m.kind === 'lights') { sfx.startSiren(1800); toast('Lights are out! Fix them in Electrical', 3500); }
  else { sfx.startSiren(0); $('redFlash').classList.add('on'); toast(m.kind === 'reactor' ? 'REACTOR MELTDOWN!' : 'O₂ DEPLETED!', 3500); }
});
net.on('sabend', () => {
  S.sabInfo = null; S.sab = null; world.setMarkers('sab', [], 0); sfx.stopSiren(); $('redFlash').classList.remove('on'); $('sabBanner').classList.add('hidden');
  toast('Sabotage fixed', 2500); sfx.good(); if (S.taskOpen && S.taskKind === 'sab') closeTask();
});
net.on('snap', onSnap);

net.on('meeting', (m) => startMeetingUi(m));
net.on('msub', (m) => { if (S.meeting) { S.meeting.sub = 'vote'; S.meeting.voteEnd = m.voteEnd; renderMeeting(); } });
net.on('voted', (m) => { if (S.meeting) { S.meeting.voted.add(m.id); sfx.vote(); renderMeeting(); } });
net.on('chat', (m) => addChat(m));
net.on('result', (m) => showResult(m));
net.on('resume', () => {
  S.phase = 'play'; S.meeting = null; $('meeting').classList.add('hidden'); $('mResult').classList.add('hidden'); setHudMode('play'); world.camInit = false;
  clearBodies(); for (const p of S.players.values()) { p.seenOnce = false; }
});
net.on('end', (m) => showEnd(m));

function onSnap(m) {
  const seen = new Set();
  for (const e of m.ps) {
    seen.add(e.id);
    if (e.id === S.id) { const wasAlive = S.alive; S.alive = !!e.al; if (wasAlive && !S.alive) setSelfGhost(); S.inVent = !!e.v; continue; }
    const p = ensurePlayer(e.id);
    p.tx = e.x; p.tz = e.z; p.try = e.ry; p.mv = !!e.mv; p.vent = !!e.v;
    if (p.al !== !!e.al || !p.seenOnce) { p.al = !!e.al; world.setGhost(p.mesh, !p.al); }
    if (!p.seenOnce) { p.mesh.position.set(e.x, 0, e.z); p.seenOnce = true; }
    p.vis = true;
  }
  for (const p of S.players.values()) if (p.id !== S.id && !seen.has(p.id)) { p.vis = false; p.seenOnce = false; }
  S.progress = m.prog; S.vr = m.vr; S.killCd = m.kcd; S.sabCd = m.scd; S.em = m.em; S.sab = m.sab;
  // bodies
  const ids = new Set(m.bodies.map((b) => b.id));
  for (const b of m.bodies) if (!S.bodies.has(b.id)) { const mesh = world.makeBody(CONST.COLORS[b.c][1]); mesh.position.set(b.x, 0, b.z); world.scene.add(mesh); S.bodies.set(b.id, { x: b.x, z: b.z, mesh }); }
  for (const [id, b] of [...S.bodies]) if (!ids.has(id)) { world.scene.remove(b.mesh); S.bodies.delete(id); }
}
function clearBodies() { for (const b of S.bodies.values()) world.scene.remove(b.mesh); S.bodies.clear(); }

// =====================================================================================
// players
// =====================================================================================
function ensurePlayer(id, info) {
  let p = S.players.get(id);
  if (!p) { p = { id, name: '?', color: 0, al: true, x: 0, z: 0, tx: 0, tz: 0, ry: 0, try: 0, mv: false, vis: false, mesh: null, tag: null, seenOnce: false }; S.players.set(id, p); }
  if (info) { if (info.name != null) p.name = info.name; if (info.color != null) p.color = info.color; if (info.alive != null) p.al = info.alive; }
  if (!p.mesh) {
    p.mesh = world.makeCrew(CONST.COLORS[p.color][1]); world.scene.add(p.mesh); p.mesh.visible = false; p.builtColor = p.color;
    if (id === S.id) { p.mesh.position.set(S.me.x, 0, S.me.z); p.vis = true; }
  }
  if (p.builtColor !== p.color) { world.setCrewColor(p.mesh, CONST.COLORS[p.color][1]); p.builtColor = p.color; }
  refreshTag(p); return p;
}
function refreshTag(p) {
  const imp = S.imps.includes(p.id) && S.role === 'imp';
  const key = p.name + (imp ? '#imp' : '');
  if (p.tagKey === key) return; p.tagKey = key;
  if (p.tag) { p.mesh.remove(p.tag); p.tag.material.map.dispose(); p.tag.material.dispose(); }
  p.tag = world.makeNameTag(p.name, imp ? '#ff5b5b' : '#ffffff'); p.mesh.add(p.tag);
}
function removePlayer(id) { const p = S.players.get(id); if (!p) return; if (p.mesh) world.scene.remove(p.mesh); S.players.delete(id); }
function setSelfGhost() { const me = S.players.get(S.id); if (me && me.mesh) world.setGhost(me.mesh, true); $('ghostTag').classList.remove('hidden'); }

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
const canMove = () => (S.phase === 'lobby' || S.phase === 'play') && !S.taskOpen && !S.inVent && !$('sabMenu').offsetParent;

function updateLocal(dt, now) {
  const me = S.players.get(S.id);
  let moving = false;
  if (canMove()) {
    const [ix, iy] = inputDir();
    if (ix || iy) {
      const sy = Math.sin(world.yaw), cy = Math.cos(world.yaw);
      // forward = (-sin, -cos), right = (cos, -sin)
      let dx = (-sy * iy + cy * ix), dz = (-cy * iy - sy * ix); const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const mag = Math.min(1, Math.hypot(ix, iy)) * speedNow() * dt; dx *= mag; dz *= mag;
      if (S.alive || S.phase === 'lobby') { const [nx, nz] = nav.move(S.me.x, S.me.z, dx, dz); moving = nx !== S.me.x || nz !== S.me.z; S.me.x = nx; S.me.z = nz; }
      else { const nx = S.me.x + dx, nz = S.me.z + dz; if (nav.inBounds(nx, nz)) { S.me.x = nx; S.me.z = nz; moving = true; } }
      S.me.ry = Math.atan2(dx, dz);
    }
  }
  S.me.mv = moving;
  if (moving) sfx.step(now);
  // network send
  if (canMove() && (now - S.lastSend > 0.066) && (moving || now - S.lastSend > 0.6 || S.lastSent.x !== S.me.x)) {
    net.send({ t: 'pos', x: +S.me.x.toFixed(3), z: +S.me.z.toFixed(3), ry: +S.me.ry.toFixed(2), mv: moving ? 1 : 0 });
    S.lastSend = now; S.lastSent.x = S.me.x; S.lastSent.z = S.me.z;
  }
  if (me && me.mesh) {
    me.mesh.visible = true; me.mesh.position.set(S.me.x, 0, S.me.z);
    let d = S.me.ry - me.mesh.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); me.mesh.rotation.y += d * Math.min(1, dt * 14);
    world.animateCrew(me.mesh, moving, now);
    me.mesh.traverse((o) => { if (o.isMesh && S.inVent && S.alive) { o.material.transparent = true; o.material.opacity = 0.35; } });
    if (me.tag) me.tag.visible = true;
  }
}
function updateRemotes(dt, now) {
  for (const p of S.players.values()) {
    if (p.id === S.id || !p.mesh) continue;
    const show = p.vis && !p.left && !p.vent && (S.phase === 'play' || S.phase === 'lobby' || S.phase === 'meeting' || S.phase === 'ended');
    p.mesh.visible = show; if (!show) continue;
    const k = 1 - Math.exp(-16 * dt);
    p.mesh.position.x += (p.tx - p.mesh.position.x) * k; p.mesh.position.z += (p.tz - p.mesh.position.z) * k;
    let d = p.try - p.mesh.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); p.mesh.rotation.y += d * Math.min(1, dt * 14);
    world.animateCrew(p.mesh, p.mv, now);
    const sp = voice.isSpeaking(p.id) && S.phase !== 'meeting'; if (p.tag) p.tag.scale.set(sp ? 2 : 1.5, sp ? 0.5 : 0.375, 1);
  }
  for (const b of S.bodies.values()) b.mesh.visible = S.phase !== 'meeting';
}

let lastT = performance.now(), clockT = 0, frame = 0;
function loop() {
  const nowMs = performance.now(); const dt = Math.min(0.05, (nowMs - lastT) / 1000); lastT = nowMs; clockT += dt; frame++;
  if (S.phase === 'menu') {
    const c = map.rooms.Cafeteria, a = clockT * 0.12;
    world.cam.position.set(c[0] + Math.sin(a) * 26, 17, c[1] + Math.cos(a) * 26); world.cam.lookAt(c[0], 0, c[1]); world.setVision(0);
  } else {
    updateLocal(dt, clockT); updateRemotes(dt, clockT);
    world.updateCamera(S.me.x, S.me.z, dt);
    world.setVision(S.phase === 'play' && S.alive ? S.vr : 0);
    if (S.phase === 'play' || S.phase === 'lobby') updateHud(dt);
  }
  world.animateMarkers(clockT);
  world.render();
  if (frame % 4 === 0) drawMinimap();
  requestAnimationFrame(loop);
}

// =====================================================================================
// HUD
// =====================================================================================
function setHudMode(mode) {
  const play = mode === 'play';
  $('progWrap').style.visibility = play ? 'visible' : 'hidden'; $('taskList').classList.toggle('hidden', !play);
  $('roleTag').classList.toggle('hidden', !play); $('hud').classList.remove('hidden');
  if (play) { $('roleTag').textContent = S.role === 'imp' ? 'IMPOSTOR' : 'CREWMATE'; $('roleTag').className = S.role === 'imp' ? 'imp' : 'crew'; }
  for (const id of ['aSabotage', 'aVent', 'aKill', 'aReport', 'aUse']) $(id).classList.toggle('hidden', !play || ((id === 'aSabotage' || id === 'aVent' || id === 'aKill') && S.role !== 'imp'));
  $('ghostTag').classList.toggle('hidden', !(play && !S.alive));
  $('joy').classList.toggle('hidden', !touch);
}
function renderTaskList() {
  const list = S.tasks.map((t) => `<div class="${t.done ? 'done' : ''}">${t.done ? '✔' : '☐'} ${t.info.name} <small>${t.info.room}</small></div>`).join('');
  $('taskList').innerHTML = `<b>${S.role === 'imp' ? 'Fake tasks' : 'Tasks'}</b>${list}`;
}
function refreshTaskMarkers() { world.setMarkers('task', S.tasks.filter((t) => !t.done).map((t) => t.info.pos), 0xffd400); }

const dist2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
function findUsable() {
  const { x, z } = S.me; let best = null;
  const consider = (kind, id, pos, range, extra = {}) => { const d = dist2(x, z, pos[0], pos[1]); if (d <= range && (!best || d < best.d)) best = { kind, id, pos, d, ...extra }; };
  if (S.inVent) return { kind: 'ventexit' };
  for (const t of S.tasks) if (!t.done) consider('task', t.id, t.info.pos, CONST.USE_RANGE, { t });
  if (S.alive && S.sabInfo) for (const [k, pos] of Object.entries(S.sabInfo.stations)) consider('sab', S.sabInfo.kind, pos, CONST.USE_RANGE, { station: k });
  if (S.alive && S.em > 0 && !(S.sab && S.sab.kind !== 'lights') && S.phase === 'play') consider('button', 'button', map.button, CONST.BUTTON_RANGE);
  return best;
}
function findKillTarget() {
  if (S.role !== 'imp' || !S.alive || S.inVent) return null; let best = null;
  for (const p of S.players.values()) {
    if (p.id === S.id || !p.vis || !p.al || p.vent || S.imps.includes(p.id)) continue;
    const d = dist2(S.me.x, S.me.z, p.tx, p.tz); if (d <= CONST.KILL_RANGE && (!best || d < best.d)) best = { p, d };
  }
  return best && best.p;
}
const findBody = () => { if (!S.alive || S.inVent) return null; for (const b of S.bodies.values()) if (dist2(S.me.x, S.me.z, b.x, b.z) <= CONST.REPORT_RANGE) return b; return null; };
function findVent() { let best = null; for (const v of map.vents) { const d = dist2(S.me.x, S.me.z, v.pos[0], v.pos[1]); if (d <= CONST.USE_RANGE && (!best || d < best.d)) best = { v, d }; } return best && best.v; }

function updateHud() {
  $('progBar').style.width = (S.progress * 100).toFixed(1) + '%';
  if (S.phase !== 'play') { S.use = null; return; }
  S.use = findUsable();
  $('aUse').classList.toggle('on', !!S.use); $('aUse').classList.toggle('off', !S.use);
  $('aUse').firstChild.textContent = S.use && S.use.kind === 'button' ? 'MEETING' : S.use && S.use.kind === 'ventexit' ? 'EXIT' : 'USE';
  const body = findBody(); $('aReport').classList.toggle('off', !body);
  if (S.role === 'imp') {
    const tgt = findKillTarget(); const ready = S.killCd <= 0;
    $('aKill').classList.toggle('off', !(tgt && ready && S.alive)); $('aKill').classList.toggle('cd', !ready);
    $('aKill').firstChild.textContent = ready ? 'KILL' : Math.ceil(S.killCd / 1000) + 's';
    const vent = S.inVent ? true : findVent(); $('aVent').classList.toggle('off', !vent || !S.alive);
    const canSab = S.alive && !S.sab && S.sabCd <= 0; $('aSabotage').classList.toggle('off', !canSab);
    $('aSabotage').firstChild.textContent = S.sab ? 'ACTIVE' : S.sabCd > 0 ? Math.ceil(S.sabCd / 1000) + 's' : 'SABOTAGE';
  }
  // sabotage banner
  if (S.sab && S.sab.kind !== 'lights') {
    const s = Math.ceil(S.sab.left / 1000); const name = S.sab.kind === 'reactor' ? 'REACTOR MELTDOWN' : 'O₂ DEPLETED';
    $('sabBanner').classList.remove('hidden'); $('sabBanner').innerHTML = `${name} — ${s}s<br><small>${S.sab.kind === 'reactor' ? 'Two players must hold both panels' : 'Enter the codes at both panels'}</small>`;
  } else if (S.sab) { $('sabBanner').classList.remove('hidden'); $('sabBanner').innerHTML = 'LIGHTS SABOTAGED<br><small>Fix the switch panel in Electrical</small>'; }
  else $('sabBanner').classList.add('hidden');
}
let toastTimer = 0;
function toast(t, ms = 2000) { const el = $('toast'); el.textContent = t; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.textContent = ''; }, ms); }
function flashRed() { const el = $('redFlash'); el.classList.add('on'); setTimeout(() => { if (!S.sab || S.sab.kind === 'lights') el.classList.remove('on'); }, 900); }
function reveal() {
  const el = document.createElement('div');
  const imp = S.role === 'imp'; sfx.role();
  const partners = imp ? [...S.players.values()].filter((p) => S.imps.includes(p.id) && p.id !== S.id).map((p) => p.name) : [];
  el.style.cssText = 'position:fixed;inset:0;z-index:60;display:flex;flex-direction:column;align-items:center;justify-content:center;background:radial-gradient(#0a1230,#000);pointer-events:none;animation:fadeOut 4s forwards;text-align:center';
  el.innerHTML = `<div style="font-size:clamp(30px,8vw,80px);font-weight:900;letter-spacing:6px;color:${imp ? '#ff4d4d' : '#7ad9ff'}">${imp ? 'IMPOSTOR' : 'CREWMATE'}</div>
    <div style="margin-top:12px;font-size:20px;opacity:.85">${imp ? (partners.length ? 'Your partner: ' + partners.join(', ') : 'You work alone') : `${S.imps.length || '?'} impostor${(S.settings.impostors || 1) > 1 ? 's' : ''} among us`}</div>`;
  if (!document.getElementById('fadeStyle')) { const st = document.createElement('style'); st.id = 'fadeStyle'; st.textContent = '@keyframes fadeOut{0%,70%{opacity:1}100%{opacity:0}}'; document.head.appendChild(st); }
  document.body.appendChild(el); setTimeout(() => el.remove(), 4000);
  if (!imp) { const n = (S.settings && S.settings.impostors) || 1; const t = el.lastElementChild; t.textContent = `There ${n > 1 ? 'are' : 'is'} ${n > 1 ? 'some' : 'an'} impostor${n > 1 ? 's' : ''} among us`; }
}

// =====================================================================================
// minimap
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
function drawMap(ctx, w, h, big) {
  const { W, H, CX, CY, X0, Y0, CELL, S: sc } = nav.m; const sx = w / W, sy = h / H;
  const P = (x, z) => [((x / sc + CX - X0) / CELL) * sx, (H - (CY - z / sc - Y0) / CELL) * sy];
  ctx.clearRect(0, 0, w, h); ctx.drawImage(mapCanvas, 0, 0, w, h);
  const dot = (pos, col, r, shape) => { const [px, py] = P(pos[0], pos[1]); ctx.fillStyle = col; ctx.beginPath(); if (shape === 'sq') ctx.rect(px - r, py - r, r * 2, r * 2); else ctx.arc(px, py, r, 0, 7); ctx.fill(); };
  if (big) { ctx.fillStyle = '#fff'; ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center'; for (const [n, p] of Object.entries(map.rooms)) { const [px, py] = P(p[0], p[1]); ctx.fillText(n, px, py - 14); } }
  for (const t of S.tasks) if (!t.done) dot(t.info.pos, '#ffd400', big ? 6 : 3.5);
  if (S.sabInfo) for (const p of Object.values(S.sabInfo.stations)) dot(p, '#ff3b3b', big ? 7 : 4, 'sq');
  if (S.role === 'imp') for (const v of map.vents) dot(v.pos, '#ff8a65', big ? 4 : 2.2, 'sq');
  for (const b of S.bodies.values()) dot([b.x, b.z], '#ff2d2d', big ? 5 : 3);
  for (const p of S.players.values()) if (p.id !== S.id && p.vis && !p.left && !p.vent && S.phase !== 'menu') dot([p.tx, p.tz], CONST.COLORS[p.color][1], big ? 5 : 3);
  const [mx, my] = P(S.me.x, S.me.z); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(mx, my, big ? 7 : 4.5, 0, 7); ctx.fill(); ctx.stroke();
}
function drawMinimap() {
  if (S.phase === 'menu' || !$('hud') || $('hud').classList.contains('hidden')) return;
  drawMap($('minimap').getContext('2d'), 240, 140, false);
  if (!$('fullmap').classList.contains('hidden')) drawMap($('fullmapCanvas').getContext('2d'), 900, 520, true);
}

// =====================================================================================
// lobby UI
// =====================================================================================
function renderLobby(m) {
  const host = S.hostId === S.id; $('lobbyCount').textContent = `${m.players.length}/12 players`;
  const colors = $('colors'); colors.innerHTML = '';
  const taken = new Map(m.players.map((p) => [p.color, p.id]));
  CONST.COLORS.forEach(([name, hex], i) => {
    const d = document.createElement('i'); d.style.background = hex; d.title = name;
    const t = taken.get(i); if (t === S.id) d.classList.add('me'); else if (t != null) d.classList.add('taken');
    d.onclick = () => { if (t == null) net.send({ t: 'color', c: i }); }; colors.appendChild(d);
  });
  const st = $('settings');
  if (!st.dataset.built || st.dataset.host !== String(host)) {
    st.dataset.built = 1; st.dataset.host = String(host);
    st.innerHTML = '<h3>Game settings</h3>' + SETTING_DEFS.map(([k, label, mn, mx, step]) => `<label>${label}<input data-k="${k}" type="number" min="${mn}" max="${mx}" step="${step}" ${host ? '' : 'disabled'}></label>`).join('')
      + `<label>Confirm ejects<input data-k="confirmEjects" type="checkbox" ${host ? '' : 'disabled'}></label>`;
    st.querySelectorAll('input').forEach((inp) => { inp.onchange = () => net.send({ t: 'setting', key: inp.dataset.k, value: inp.type === 'checkbox' ? inp.checked : +inp.value }); });
  }
  st.querySelectorAll('input').forEach((inp) => { const v = m.settings[inp.dataset.k]; if (inp.type === 'checkbox') inp.checked = !!v; else if (document.activeElement !== inp) inp.value = v; });
  $('btnStart').classList.toggle('hidden', !host); $('waitHost').classList.toggle('hidden', host);
}

// =====================================================================================
// tasks / interaction
// =====================================================================================
let taskPoll = 0;
function closeTask() {
  if (S.taskCleanup) { try { S.taskCleanup(); } catch {} S.taskCleanup = null; }
  clearInterval(taskPoll); S.taskOpen = false; S.taskKind = null; $('task').classList.add('hidden'); $('taskBody').innerHTML = '';
}
function openTask(title, type, pos, opts, onDone, kind = 'task', station = 'A') {
  closeTask(); S.taskOpen = true; S.taskKind = kind; $('taskTitle').textContent = title; $('task').classList.remove('hidden');
  const api = {
    sfx, done: () => { closeTask(); onDone(); },
    near: () => dist2(S.me.x, S.me.z, pos[0], pos[1]) <= CONST.USE_RANGE + 1,
    hold: (on) => net.send({ t: 'hold', k: 'reactor', s: station, on }),
    state: () => ({ other: S.sab && (station === 'A' ? S.sab.holdB : S.sab.holdA) }),
  };
  S.taskCleanup = openGame(type, $('taskBody'), api, opts);
  taskPoll = setInterval(() => { if (!api.near()) { closeTask(); toast('You moved away'); } else if (S.phase !== 'play') closeTask(); }, 250);
}
function doUse() {
  if (S.phase !== 'play' || S.taskOpen) return; const u = S.use || findUsable(); if (!u) return;
  sfx.click();
  if (u.kind === 'ventexit') return net.send({ t: 'vent', id: null });
  if (u.kind === 'button') return net.send({ t: 'button' });
  if (u.kind === 'task') {
    const i = u.t.info; const opts = { label: /Fuel/.test(i.name) ? 'fuel' : 'scan' };
    let type = i.type; if (type === 'download' && /Upload/.test(i.name)) type = 'upload'; if (type === 'hold' && /Scan/.test(i.name)) type = 'scan';
    return openTask(i.name + ' — ' + i.room, type, i.pos, opts, () => net.send({ t: 'task', id: i.id }));
  }
  if (u.kind === 'sab') {
    const kind = u.id;
    if (kind === 'lights') return openTask('Fix Lights', 'lights', u.pos, {}, () => net.send({ t: 'fix', k: 'lights', s: 'A' }), 'sab', 'A');
    if (kind === 'reactor') return openTask('Stabilize Reactor', 'reactor', u.pos, {}, () => {}, 'sab', u.station);
    if (kind === 'o2') return openTask('Restore Oxygen', 'o2', u.pos, {}, () => net.send({ t: 'fix', k: 'o2', s: u.station }), 'sab', u.station);
  }
}
function doKill() { if (S.phase !== 'play' || S.killCd > 0) return; const t = findKillTarget(); if (t) net.send({ t: 'kill', target: t.id }); }
function doReport() { if (S.phase !== 'play') return; if (findBody()) net.send({ t: 'report' }); }
function doVent() {
  if (S.phase !== 'play' || S.role !== 'imp' || !S.alive) return;
  if (S.inVent) { const cur = map.vents.find((v) => v.id === S.ventId); const grp = map.vents.filter((v) => v.group === cur.group); const nxt = grp[(grp.indexOf(cur) + 1) % grp.length]; if (nxt !== cur) net.send({ t: 'vent', id: nxt.id }); return; }
  const v = findVent(); if (v) net.send({ t: 'vent', id: v.id });
}
function doSabotage() { if (S.phase !== 'play' || S.role !== 'imp' || !S.alive || S.sab || S.sabCd > 0) return; $('sabMenu').classList.remove('hidden'); }

// =====================================================================================
// meeting
// =====================================================================================
function startMeetingUi(m) {
  S.phase = 'meeting'; closeTask(); $('sabMenu').classList.add('hidden'); $('fullmap').classList.add('hidden');
  S.meeting = { ...m, voted: new Set(), caller: m.caller }; S.myVote = undefined; S.sel = null;
  for (const p of m.players) { const q = ensurePlayer(p.id, p); q.al = p.alive; }
  $('hud').classList.add('hidden'); $('meeting').classList.remove('hidden'); $('mResult').classList.add('hidden'); $('chatLog').innerHTML = '';
  const caller = S.players.get(m.caller);
  $('mTitle').textContent = m.bodyId != null ? `${caller ? caller.name : '?'} found a body!` : `${caller ? caller.name : '?'} called an emergency meeting`;
  sfx.stopSiren(); if (m.bodyId != null) sfx.report(); else sfx.meeting();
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
  const end = m.sub === 'discuss' ? m.discussEnd : m.voteEnd; const left = Math.max(0, Math.round((end - Date.now() - (S.clockSkew || 0)) / 1000));
  $('mTimer').textContent = (m.sub === 'discuss' ? 'Discuss ' : 'Vote ') + left + 's';
  document.querySelectorAll('#mPlayers .pl').forEach((el) => { el.classList.toggle('speaking', el.dataset.id == S.id ? (voice.isSpeaking(0)) : voice.isSpeaking(+el.dataset.id)); });
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function addChat(m) {
  if (S.phase === 'lobby' || S.phase === 'play') return;
  const d = document.createElement('div'); if (m.ghost) d.className = 'gh';
  d.innerHTML = `<b style="color:${CONST.COLORS[m.color][1]}">${esc(m.name)}${m.ghost ? ' ☠' : ''}:</b>${esc(m.text)}`;
  const log = $('chatLog'); log.appendChild(d); log.scrollTop = log.scrollHeight;
}
function showResult(m) {
  if (!S.meeting) return; S.meeting.sub = 'result'; sfx.eject();
  const tally = {}; for (const v of m.votes) tally[v.target] = (tally[v.target] || 0) + 1;
  const parts = Object.entries(tally).map(([k, n]) => `${k === 'skip' ? 'Skip' : (S.players.get(+k) || { name: '?' }).name}: ${n}`).join(' · ');
  let head;
  if (m.ejected == null) head = m.tie ? 'Tie — no one was ejected.' : 'No one was ejected.';
  else head = `${esc(m.name)} was ejected.` + (m.impostor === true ? '<br><span style="color:#ff5b5b">They WERE an Impostor.</span>' : m.impostor === false ? '<br><span style="color:#7ad9ff">They were NOT an Impostor.</span>' : '');
  const el = $('mResult'); el.classList.remove('hidden'); el.innerHTML = `<div>${head}</div><div class="votes">${parts || 'No votes were cast'}</div>`;
  const p = S.players.get(m.ejected); if (p) { p.al = false; }
}

// =====================================================================================
// end
// =====================================================================================
function showEnd(m) {
  S.phase = 'ended'; closeTask(); sfx.stopSiren(); $('redFlash').classList.remove('on'); $('meeting').classList.add('hidden'); $('hud').classList.add('hidden'); $('sabMenu').classList.add('hidden');
  const crewWon = m.winner === 'crew'; $('end').classList.remove('hidden');
  $('endTitle').textContent = crewWon ? 'CREWMATES WIN' : 'IMPOSTORS WIN'; $('endTitle').className = crewWon ? 'win-crew' : 'win-imp';
  $('endReason').textContent = m.reason;
  $('endRoles').innerHTML = m.roles.map((r) => `<div class="${r.role === 'imp' ? 'imp' : ''}"><span style="color:${CONST.COLORS[r.color][1]}">●</span> ${esc(r.name)} — ${r.role === 'imp' ? 'Impostor' : 'Crewmate'}${r.alive ? '' : ' ☠'}</div>`).join('');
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
  if (!p.al) return S.alive ? 0 : 1;      // ghosts talk to ghosts only
  if (!S.alive && !p.vis) return 0;
  if (S.alive && !p.vis) return 0;        // can't hear people you can't see
  if (S.inVent && S.role === 'imp') return 0.5;
  const d = dist2(S.me.x, S.me.z, p.tx, p.tz); return Math.max(0, Math.min(1, 1 - (d - 3) / 11));
}
setInterval(() => { for (const id of voice.peers.keys()) voice.setGain(id, gainFor(id)); if (S.phase === 'meeting') tickMeeting(); }, 100);
function updateMuteBtn() { $('btnMute').textContent = !voice.micOk ? '🎤 No mic' : voice.muted ? '🔇 Muted (M)' : '🎤 Mic on (M)'; }

// =====================================================================================
// input bindings
// =====================================================================================
function bindUi() {
  $('btnCreate').onclick = () => enter('create'); $('btnJoin').onclick = () => enter('join');
  $('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') enter('join'); }); $('name').addEventListener('keydown', (e) => { if (e.key === 'Enter') enter($('code').value ? 'join' : 'create'); });
  $('howto').onclick = (e) => { e.preventDefault(); $('howtoBox').classList.remove('hidden'); }; $('howtoClose').onclick = () => $('howtoBox').classList.add('hidden');
  $('btnStart').onclick = () => { sfx.init(); net.send({ t: 'start' }); };
  $('btnAgain').onclick = () => net.send({ t: 'again' });
  $('copyLink').onclick = () => { const url = `${location.origin}/?room=${S.code}`; navigator.clipboard && navigator.clipboard.writeText(url); $('copyLink').textContent = 'Copied!'; setTimeout(() => { $('copyLink').textContent = 'Copy invite link'; }, 1500); };
  $('btnMute').onclick = () => { voice.setMuted(!voice.muted); updateMuteBtn(); };
  $('btnSfx').onclick = () => { $('btnSfx').textContent = sfx.toggle() ? '🔊' : '🔇'; };
  $('btnMap').onclick = () => $('fullmap').classList.toggle('hidden'); $('fullmap').onclick = () => $('fullmap').classList.add('hidden');
  $('taskClose').onclick = closeTask; $('sabClose').onclick = () => $('sabMenu').classList.add('hidden');
  $('sabMenu').querySelectorAll('button[data-k]').forEach((b) => { b.onclick = () => { net.send({ t: 'sabotage', kind: b.dataset.k }); $('sabMenu').classList.add('hidden'); }; });
  $('aUse').onclick = doUse; $('aKill').onclick = doKill; $('aReport').onclick = doReport; $('aVent').onclick = doVent; $('aSabotage').onclick = doSabotage;
  $('btnSkip').onclick = () => { if (S.meeting && S.meeting.sub === 'vote' && S.alive && S.myVote === undefined) { S.myVote = S.sel == null ? 'skip' : S.sel; net.send({ t: 'vote', target: S.myVote }); renderMeeting(); } };
  $('chatForm').onsubmit = (e) => { e.preventDefault(); const v = $('chatInput').value.trim(); if (v) net.send({ t: 'chat', text: v }); $('chatInput').value = ''; };

  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') return;
    const k = e.key.toLowerCase();
    if (k === 'tab') { e.preventDefault(); if (S.phase === 'play') $('fullmap').classList.toggle('hidden'); return; }
    if (k === 'escape') { closeTask(); $('sabMenu').classList.add('hidden'); $('fullmap').classList.add('hidden'); return; }
    if ('wasd'.includes(k) || k.startsWith('arrow')) { S.keys.add(k); e.preventDefault(); return; }
    if (k === 'e' || k === ' ') { e.preventDefault(); doUse(); } else if (k === 'r') doReport(); else if (k === 'f') doKill(); else if (k === 'v') doVent();
    else if (k === 't') doSabotage(); else if (k === 'm') { voice.setMuted(!voice.muted); updateMuteBtn(); }
    else if (k === '[') world.yaw -= 0.25; else if (k === ']') world.yaw += 0.25;
  });
  addEventListener('keyup', (e) => S.keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => S.keys.clear());

  const cv = $('c'); let drag = null;
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('pointerdown', (e) => { sfx.init(); if (e.button === 2 || e.button === 1 || (e.pointerType === 'touch' && e.clientX > innerWidth * 0.4) || e.button === 0) { drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; cv.setPointerCapture(e.pointerId); } });
  cv.addEventListener('pointermove', (e) => { if (!drag || drag.id !== e.pointerId) return; world.yaw -= (e.clientX - drag.x) * 0.006; world.pitch = Math.max(0.45, Math.min(1.3, world.pitch + (e.clientY - drag.y) * 0.004)); drag.x = e.clientX; drag.y = e.clientY; });
  cv.addEventListener('pointerup', () => { drag = null; });
  cv.addEventListener('wheel', (e) => { e.preventDefault(); world.dist = Math.max(5, Math.min(15, world.dist + Math.sign(e.deltaY) * 0.8)); }, { passive: false });

  // virtual joystick
  const joy = $('joy'), knob = $('joyKnob'); let jid = null;
  const jmove = (e) => { const r = joy.getBoundingClientRect(); let x = (e.clientX - r.left - r.width / 2) / (r.width / 2), y = (e.clientY - r.top - r.height / 2) / (r.height / 2); const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } S.joy.x = x; S.joy.y = -y; knob.style.left = (40 + x * 40) + 'px'; knob.style.top = (40 + y * 40) + 'px'; };
  joy.addEventListener('pointerdown', (e) => { jid = e.pointerId; joy.setPointerCapture(jid); jmove(e); });
  joy.addEventListener('pointermove', (e) => { if (e.pointerId === jid) jmove(e); });
  const jend = (e) => { if (e.pointerId !== jid) return; jid = null; S.joy.x = S.joy.y = 0; knob.style.left = '40px'; knob.style.top = '40px'; };
  joy.addEventListener('pointerup', jend); joy.addEventListener('pointercancel', jend);
}
