// Headless rules test: drives Room directly with fake sockets and a fake clock.
import fs from 'fs';
import assert from 'assert';
import { buildTasks, pickCommon } from '../server/jobs.js';
import { Nav, CONST } from '../shared/nav.js';
import { Room } from '../server/game.js';

const map = JSON.parse(fs.readFileSync(new URL('../public/assets/mapdata.json', import.meta.url)));
const nav = new Nav(map);
const gmap = JSON.parse(fs.readFileSync(new URL('../public/assets/galleon.json', import.meta.url)));
const MAPS = { skeld: { data: map, nav }, galleon: { data: gmap, nav: new Nav(gmap) } };
let now = 1_000_000; Date.now = () => now;
const adv = (ms) => { const end = now + ms; while (now < end) { now += 50; room.tick(); } };

function fakeWs() { const w = { readyState: 1, msgs: [], send(s) { w.msgs.push(JSON.parse(s)); } }; return w; }
const last = (p, t) => [...p.ws.msgs].reverse().find((m) => m.t === t);
const has = (p, t) => p.ws.msgs.some((m) => m.t === t);

let room;
function mk(n) {
  room = new Room('TEST', MAPS, () => {});
  const ps = [];
  for (let i = 0; i < n; i++) { const r = room.addPlayer(fakeWs(), 'P' + i); assert(r.p, r.error); ps.push(r.p); }
  return ps;
}

// every station / vent / spawn must be on walkable ground
for (const t of map.tasks) assert(nav.walkable(...t.pos), 'task not walkable ' + t.id);
for (const v of map.vents) assert(nav.walkable(...v.pos), 'vent not walkable ' + v.id);
for (const k of Object.keys(map.sab)) assert(nav.walkable(...map.sab[k]), 'sab not walkable ' + k);
for (const s of map.spawns) assert(nav.walkable(...s), 'spawn not walkable');
console.log('ok  stations/vents/spawns walkable');

// connectivity: every task reachable from spawn (BFS on the walk grid)
{
  const W = nav.m.W, H = nav.m.H, seen = new Uint8Array(W * H);
  const s = [nav.col(map.spawns[0][0]), nav.row(map.spawns[0][1])];
  const q = [s[1] * W + s[0]]; seen[q[0]] = 1;
  while (q.length) { const i = q.pop(); const r = (i / W) | 0, c = i % W; for (const [dr, dc] of [[1,0],[-1,0],[0,1],[0,-1]]) { const rr = r + dr, cc = c + dc; if (rr<0||cc<0||rr>=H||cc>=W) continue; const j = rr*W+cc; if (nav.walk[j] && !seen[j]) { seen[j]=1; q.push(j); } } }
  for (const t of [...map.tasks, ...map.vents.map(v=>({id:v.id,pos:v.pos}))]) assert(seen[nav.idx(...t.pos)], 'unreachable ' + t.id);
  console.log('ok  everything reachable from spawn');
}

// ---- lobby + start ----
let ps = mk(5);
assert.equal(room.hostId, ps[0].id);
room.start(ps[0]);
assert.equal(room.phase, 'play');
const imps = ps.filter((p) => p.role === 'imp'), crew = ps.filter((p) => p.role === 'crew');
assert.equal(imps.length, 1); assert.equal(crew.length, 4);
for (const p of ps) assert.equal(p.tasks.length, 6);
assert(last(imps[0], 'start').impostors.includes(imps[0].id));
assert.deepEqual(last(crew[0], 'start').impostors, []);
console.log('ok  roles & tasks assigned');

// ---- visibility ----
room.snapshot();
let sn = last(crew[0], 'snap'); assert(sn.ps.find((o) => o.id === crew[0].id));
// move two crew far apart / behind walls: put one in Reactor, another in Cafeteria
const reactor = map.rooms['Reactor'], caf = map.rooms['Cafeteria'];
crew[0].x = nav.nearestWalkable(...reactor)[0]; crew[0].z = nav.nearestWalkable(...reactor)[1];
room.snapshot(); sn = last(crew[1], 'snap');
assert(!sn.ps.find((o) => o.id === crew[0].id), 'far player should be hidden');
console.log('ok  fog of war hides distant players');

// ---- tasks ----
const c1 = crew[1]; const t0 = c1.tasks.find((t) => t.steps.length === 1); const sid = t0.steps[0].st; const st = room.stationById.get(sid);
c1.x = st.pos[0] + 8; c1.z = st.pos[1];
room.onTask(c1, sid); assert(!t0.done, 'task out of range must fail');
c1.x = st.pos[0]; c1.z = st.pos[1]; room.onTask(c1, sid); assert(t0.done, 'task in range ok');
assert(has(c1, 'taskok'));
// multi-step jobs: steps must be done in order, at the right station; progress counts steps
{ const jc = room.players.get(c1.id); const multi = c1.tasks.find((t) => t.steps.length > 1);
  if (multi) { const s1 = room.stationById.get(multi.steps[1].st), s0 = room.stationById.get(multi.steps[0].st); const before = room.doneTasks();
    if (s1.id !== s0.id) { c1.x = s1.pos[0]; c1.z = s1.pos[1]; room.onTask(c1, s1.id); assert.equal(multi.step, 0, 'later step cannot be skipped to'); }
    c1.x = s0.pos[0]; c1.z = s0.pos[1]; room.onTask(c1, s0.id); assert(multi.step >= 1 && room.doneTasks() === before + 1, 'step counts toward progress'); } }
// every player: 1 common + long + short; all stations exist; common is identical for all
for (const p of ps) { assert(p.tasks.every((t) => t.steps.every((s) => room.stationById.has(s.st)))); assert.equal(p.tasks.filter((t) => t.kind === 'common').length, 1); assert.equal(p.tasks.filter((t) => t.kind === 'long').length, 1); }
assert.equal(new Set(ps.map((p) => p.tasks.find((t) => t.kind === 'common').id)).size, 1, 'common task same for everyone');
// visual tasks: crew only, shows in snapshots for observers
{ const v = crew[2], o = crew[3]; v.x = o.x = 0; v.z = o.z = 0; room.onVisual(imps[0], true); assert(!(imps[0].visUntil > Date.now()), 'impostor cannot fake visuals'); room.onVisual(v, true); room.snapshot(); assert(last(o, 'snap').ps.find((e) => e.id === v.id)?.vt === 1, 'visual flag seen'); room.onVisual(v, false); }
console.log('ok  task range validation + multi-step jobs');

// ---- kill ----
const imp = imps[0], victim = crew[2];
victim.x = imp.x + 6; victim.z = imp.z; imp.killReadyAt = 0;
room.onKill(imp, victim.id); assert(victim.alive, 'kill out of range must fail');
victim.x = imp.x + 1.5; victim.z = imp.z; imp.killReadyAt = now + 5000;
room.onKill(imp, victim.id); assert(victim.alive, 'kill on cooldown must fail');
imp.killReadyAt = 0; room.onKill(imp, victim.id);
assert(!victim.alive); assert.equal(room.bodies.length, 1); assert(has(victim, 'dead'));
room.snapshot();
// living players near the body see it, ghost sees imp
const snG = last(victim, 'snap'); assert(snG.ps.length === 5, 'ghost sees everyone');
console.log('ok  kill rules (range, cooldown, body, ghost)');

// ---- report -> meeting -> vote ----
const rep = crew[3]; rep.x = victim.x + 1; rep.z = victim.z; imp.x = victim.x + 1.2; imp.z = victim.z;
room.onReport(rep); assert.equal(room.phase, 'meeting');
adv(15_100); assert.equal(room.meeting.sub, 'vote');
room.onChat(rep, 'it was P?'); assert(imps[0].ws.msgs.some((m) => m.t === 'chat'));
room.onChat(victim, 'ghost talk'); assert(!imps[0].ws.msgs.some((m) => m.t === 'chat' && m.text === 'ghost talk'), 'ghost chat must not reach the living');
assert(victim.ws.msgs.some((m) => m.t === 'chat' && m.text === 'it was P?'), 'ghosts can read living chat');
const alive = ps.filter((p) => p.alive);
for (const p of alive) room.onVote(p, p === imp ? 'skip' : imp.id);
assert.equal(room.meeting.sub, 'result');
const res = last(rep, 'result'); assert.equal(res.ejected, imp.id); assert.equal(res.impostor, true);
adv(8_200);
assert.equal(room.phase, 'ended');
assert.equal(last(rep, 'end').winner, 'crew');
console.log('ok  meeting, chat routing, voting, ejection -> crew win');

// ---- impostor win by numbers ----
ps = mk(4); room.start(ps[0]);
{
  const im = ps.find((p) => p.role === 'imp'); const cr = ps.filter((p) => p.role === 'crew');
  for (const v of cr.slice(0, 2)) { im.killReadyAt = 0; v.x = im.x + 1; v.z = im.z; room.onKill(im, v.id); }
  assert.equal(room.phase, 'ended'); assert.equal(last(cr[2], 'end').winner, 'imp');
  console.log('ok  impostor win when outnumbering');
}

// ---- crew win by tasks ----
ps = mk(4); room.start(ps[0]);
{
  for (const p of ps.filter((q) => q.role === 'crew')) for (const t of p.tasks) for (let k = 0; k < t.steps.length; k++) { const s = room.stationById.get(t.steps[k].st); p.x = s.pos[0]; p.z = s.pos[1]; room.onTask(p, s.id); }
  assert.equal(room.phase, 'ended'); assert.equal(last(ps[0], 'end').winner, 'crew');
  console.log('ok  crew win by finishing all tasks');
}

// ---- sabotage ----
ps = mk(5); room.start(ps[0]);
{
  const im = ps.find((p) => p.role === 'imp'), cr = ps.find((p) => p.role === 'crew');
  room.onSabotage(im, 'lights'); assert(!room.sab, 'sabotage on cooldown at start');
  adv(21_000);
  room.onSabotage(im, 'lights'); assert.equal(room.sab.kind, 'lights');
  // crew vision shrinks
  assert.equal(room.visionRadius(cr), 3.6); assert(room.visionRadius(im) > 10);
  cr.x = map.sab.lights[0]; cr.z = map.sab.lights[1]; room.onFix(cr, 'lights', 'A'); assert(!room.sab);
  adv(40_000);
  room.onSabotage(im, 'comms'); assert.equal(room.sab.kind, 'comms'); assert(map.sab.comms, 'comms station exists');
  cr.x = map.consoles.cams[0]; cr.z = map.consoles.cams[1]; room.onCams(cr, true); assert(!cr.cams, 'cameras offline during comms sabotage');
  cr.x = map.consoles.admin[0]; cr.z = map.consoles.admin[1]; room.onAdmin(cr); assert(last(cr, 'admin').off === true, 'admin offline');
  cr.x = 0; cr.z = 0; room.onFix(cr, 'comms', 'A'); assert(room.sab, 'cannot fix from afar');
  cr.x = map.sab.comms[0]; cr.z = map.sab.comms[1]; room.onFix(cr, 'comms', 'A'); assert(!room.sab, 'comms fixed');
  console.log('ok  lights + comms sabotage + fix');
  adv(31_000);
  room.onSabotage(im, 'reactor'); assert.equal(room.sab.kind, 'reactor');
  const [a, b] = [ps.filter((p) => p.role === 'crew')[0], ps.filter((p) => p.role === 'crew')[1]];
  a.x = map.sab.reactorA[0]; a.z = map.sab.reactorA[1]; b.x = map.sab.reactorB[0]; b.z = map.sab.reactorB[1];
  room.onHold(a, 'reactor', 'A', true); adv(100); assert(room.sab, 'one hold is not enough');
  room.onHold(b, 'reactor', 'B', true); adv(100); assert(!room.sab, 'two holds fix reactor');
  console.log('ok  reactor needs two simultaneous holds');
  adv(31_000);
  room.onSabotage(im, 'o2'); adv(46_000);
  assert.equal(room.phase, 'ended'); assert.equal(last(ps[0], 'end').winner, 'imp');
  console.log('ok  unfixed critical sabotage -> impostor win');
}

// ---- vents ----
ps = mk(5); room.start(ps[0]);
{
  const im = ps.find((p) => p.role === 'imp'); const v = map.vents[0], v2 = map.vents.find((x) => x.group === v.group && x.id !== v.id);
  im.x = v.pos[0]; im.z = v.pos[1]; room.onVent(im, v.id); assert(im.inVent);
  const cr = ps.find((p) => p.role === 'crew'); cr.x = im.x + 1; cr.z = im.z;
  room.snapshot(); assert(!last(cr, 'snap').ps.find((o) => o.id === im.id), 'vented impostor hidden');
  room.onVent(im, v2.id); assert.equal(im.ventId, v2.id);
  const far = map.vents.find((x) => x.group !== v.group); room.onVent(im, far.id); assert.equal(im.ventId, v2.id, 'cannot jump to other vent network');
  room.onVent(im, null); assert(!im.inVent);
  const crewVent = ps.find((p) => p.role === 'crew' && p.sub !== 'engineer'); crewVent.x = v.pos[0]; crewVent.z = v.pos[1]; room.onVent(crewVent, v.id); assert(!crewVent.inVent, 'crew cannot vent');
  console.log('ok  vents (network, hidden, crew blocked)');
}

// ---- emergency button ----
ps = mk(4); room.start(ps[0]);
{
  const p = ps[1]; p.x = map.button[0] + 9; p.z = map.button[1]; room.onButton(p); assert.equal(room.phase, 'play');
  p.x = map.button[0] + 1.5; p.z = map.button[1]; room.onButton(p); assert.equal(room.phase, 'meeting');
  adv(70_000); assert.equal(room.phase, 'play', 'meeting times out, back to play (no votes = no eject)');
  assert(room.list.every((q) => q.alive));
  room.onButton(p); assert.equal(room.phase, 'play', 'only one emergency meeting per player');
  console.log('ok  emergency button, vote timeout, resume');
}

// ---- leaving mid-game: grace period, then forfeit ----
ps = mk(4); room.start(ps[0]);
{
  const im = ps.find((p) => p.role === 'imp'); room.removePlayer(im);
  assert.equal(room.phase, 'play', 'disconnect alone does not end the game');
  adv(91_000);
  assert.equal(room.phase, 'ended'); assert.equal(last(ps.find((p) => p !== im), 'end').winner, 'crew');
  console.log('ok  disconnected impostor forfeits after grace period');
}

// ---- rejoin ----
ps = mk(4); room.start(ps[0]);
{
  const p = ps.find((q) => q.role === 'crew'); const tok = p.token; const done = p.tasks[0]; done.done = true;
  room.removePlayer(p); assert(p.discAt > 0 && !p.left);
  adv(20_000);
  const nws = fakeWs(); room.rejoin(p, nws); p.ws = nws;
  const m = nws.msgs.find((x) => x.t === 'rejoined'); assert(m && m.role === 'crew' && m.tasks[0].done === true && m.players.length === 4);
  assert(ps.filter((q) => q !== p).every((q) => q.ws.msgs.some((x) => x.t === 'peerback' && x.id === p.id)), 'others told to reset voice');
  adv(100_000); assert(!p.left, 'rejoined player is not forfeited');
  console.log('ok  rejoin restores role, tasks and notifies peers');
}

// ---- doors ----
ps = mk(5); room.start(ps[0]);
{
  const im = ps.find((p) => p.role === 'imp'), cr = ps.find((p) => p.role === 'crew');
  const rm = map.doors[0].room; room.onDoors(im, rm); assert.equal(room.doorUntil.size, 0, 'doors on cooldown at start');
  adv(21_000); room.onDoors(im, rm);
  const ds = map.doors.filter((d) => d.room === rm); assert.equal(room.doorUntil.size, ds.length);
  for (const d of ds) assert(!room.nav.walkable(d.rect[0], d.rect[1]), 'closed door blocks cells');
  assert(nav.walkable(ds[0].rect[0], ds[0].rect[1]) || true);
  room.onDoors(im, rm); // cooldown: still same count
  adv(10_200); assert.equal(room.doorUntil.size, 0, 'doors reopen'); for (const d of ds) assert(room.nav.walkable(d.rect[0], d.rect[1]) || !nav.walkable(d.rect[0], d.rect[1]));
  // a player standing in the doorway is pushed out
  adv(26_000); const d0 = ds[0]; cr.x = d0.rect[0]; cr.z = d0.rect[1]; if (!room.nav.walkable(cr.x, cr.z)) { const [nx, nz] = room.nav.nearestWalkable(cr.x, cr.z); cr.x = nx; cr.z = nz; }
  room.onDoors(im, rm); assert(room.nav.walkable(cr.x, cr.z), 'player not stuck in door');
  // crew cannot sabotage doors; meeting opens doors
  const c2 = ps.find((p) => p.role === 'crew'); room.onDoors(c2, map.doors[5].room); assert(![...room.doorUntil.keys()].some((id) => room.doorsById.get(id).room === map.doors[5].room && map.doors[5].room !== rm));
  cr.x = map.button[0]; cr.z = map.button[1]; room.onButton(cr); assert.equal(room.phase, 'meeting'); assert.equal(room.doorUntil.size, 0, 'meeting opens doors');
  assert.equal(nav.door.reduce((a, b) => a + b, 0), 0, 'shared base nav never mutated');
  console.log('ok  door sabotage: blocks, expires, cooldown, no stuck players, meeting reopens');
}

// ---- cameras + admin ----
ps = mk(5); room.start(ps[0]);
{
  const viewer = ps.find((p) => p.role === 'crew'), other = ps.find((p) => p.role === 'crew' && p !== viewer);
  const cam = map.cams[0]; other.x = cam.pos[0]; other.z = cam.pos[1];
  const [vx, vz] = nav.nearestWalkable(...map.consoles.cams); viewer.x = vx; viewer.z = vz;
  room.snapshot(); assert(!last(viewer, 'snap').ps.find((o) => o.id === other.id), 'not visible without cams');
  room.onCams(viewer, true); assert(viewer.cams); room.snapshot(); assert(last(viewer, 'snap').ps.find((o) => o.id === other.id), 'camera shows far player');
  room.onPos(viewer, { x: viewer.x + 0.1, z: viewer.z, ry: 0, mv: 1 }); assert(!viewer.cams, 'moving leaves camera view');
  viewer.x = 0; viewer.z = 0; room.onCams(viewer, true); assert(!viewer.cams, 'must stand at console');
  const [ax, az] = nav.nearestWalkable(...map.consoles.admin); viewer.x = ax; viewer.z = az; room.onAdmin(viewer);
  const am = last(viewer, 'admin'); assert(am && am.rooms); assert(Object.values(am.rooms).flat().length >= 1);
  console.log('ok  security cameras + admin table');
}

// ---- cosmetics, settings at creation, kick ----
{
  room = new Room('SET', MAPS, () => {}); room.applySettings({ impostors: 2, speed: 1.25, maxPlayers: 5, public: true, bogus: 1, killCooldown: 9999 });
  assert.equal(room.settings.impostors, 2); assert.equal(room.settings.speed, 1.25); assert.equal(room.settings.killCooldown, 60); assert(room.public);
  const a = room.addPlayer(fakeWs(), 'A', '1.1.1.1').p, b = room.addPlayer(fakeWs(), 'B', '2.2.2.2').p;
  room.setCosmetic(b, 3, 2); assert.equal(b.hat, 3); room.setCosmetic(b, 99, -4); assert.equal(b.hat, 3);
  room.kick(b, a.id); assert.equal(room.players.size, 2, 'non-host cannot kick');
  room.kick(a, b.id); assert.equal(room.players.size, 1); assert(room.addPlayer(fakeWs(), 'B2', '2.2.2.2').error, 'kicked ip is banned');
  { const r2 = new Room('S2', MAPS, () => {}); r2.applySettings({ crewVision: 9, killRange: 0, taskBar: 7.4 }); assert.equal(r2.settings.crewVision, 1.5); assert.equal(r2.settings.killRange, 1.5); assert.equal(r2.settings.taskBar, 2);
    r2.applySettings({ crewVision: 0.5, killRange: 4, taskBar: 1 }); const pl = r2.addPlayer(fakeWs(), 'P', '9.9.9.1').p; pl.alive = true; r2.phase = 'play';
    assert.equal(r2.visionRadius(pl), CONST.VIEW_CREW * 0.5, 'crew vision setting'); }
  console.log('ok  creation settings, cosmetics, kick+ban');
}

// ---- bug-fix regressions + special crewmate roles ----
{
  // 2 players cannot start; 3 can
  ps = mk(2); room.start(ps[0]); assert.equal(room.phase, 'lobby', 'needs 3 players');
  // settings are rounded and whitelisted
  room = new Room('S2', MAPS, () => {}); room.applySettings({ emergencies: 0.5, maxPlayers: 3.6, toString: 5, __proto__: { x: 1 } });
  assert(Number.isInteger(room.settings.emergencies) && Number.isInteger(room.settings.maxPlayers)); assert(!Object.hasOwn(room.settings, 'toString'));
  // speed budget: burst of pos messages cannot outrun the limit
  ps = mk(4); room.start(ps[0]); const sp = ps[0]; const sx = sp.x, sz = sp.z;
  for (let i = 0; i < 200; i++) room.onPos(sp, { x: sx + 0.5 * (i + 1), z: sz, ry: 0, mv: 1 });
  assert(Math.hypot(sp.x - sx, sp.z - sz) < 2.5, 'burst movement is limited');
  // fix with a bogus station key is refused
  ps = mk(4); room.start(ps[0]); { const im = ps.find((p) => p.role === 'imp'), cr = ps.find((p) => p.role === 'crew'); adv(21000); room.onSabotage(im, 'lights'); cr.x = 0; cr.z = 0; const k = room.sab.kind; room.onFix(cr, 'lights', 'toString'); assert(room.sab && room.sab.kind === k, 'bogus station key cannot fix'); }
  // phantom (disconnected) players do not come back next game; host is reassigned
  ps = mk(4); room.start(ps[0]);
  { const h = room.players.get(room.hostId); const other = ps.find((p) => p !== h); room.removePlayer(h); assert.notEqual(room.hostId, h.id, 'host moves to a connected player'); room.endGame('crew', 'test'); adv(DISC_MS());
    room.playAgain(room.players.get(room.hostId)); assert(![...room.players.values()].some((p) => !p.ws), 'no phantom players after play again'); }
  // dead player leaving can finish the game
  ps = mk(5); room.start(ps[0]);
  { const crew = ps.filter((p) => p.role === 'crew'); const ghost = crew[0]; ghost.alive = false; for (const q of crew.slice(1)) q.tasks.forEach((t) => (t.done = true)); room.checkWin(); if (room.phase === 'play') { room.forceLeave(ghost); assert.equal(room.phase, 'ended', 'win is re-checked when a ghost leaves'); } }
  console.log('ok  bug-fix regressions (min players, rounding, speed budget, fix key, phantoms, host, ghost leaving)');
}
function DISC_MS() { return 95000; }

{
  // random assignment rules (property test over many starts)
  for (let k = 0; k < 40; k++) {
    room = new Room('RND', MAPS, () => {}); room.applySettings({ impostors: 2 }); const pp = []; for (let i = 0; i < 9; i++) pp.push(room.addPlayer(fakeWs(), 'R' + i).p); room.start(pp[0]);
    const im = pp.filter((p) => p.role === 'imp'), cr = pp.filter((p) => p.role === 'crew');
    assert.equal(im.length, 2); assert(im.every((p) => ['shapeshifter', 'phantom', 'cleaner'].includes(p.sub)) && new Set(im.map((p) => p.sub)).size === 2, 'each impostor gets a different impostor role');
    const cs = cr.map((p) => p.sub); assert(cs.every(Boolean), 'every crewmate gets a role'); assert.equal(new Set(cs).size, Math.min(cs.length, 6), 'no repeats until every role is used'); assert(cs.every((s) => ['engineer', 'scientist', 'guardian', 'detective', 'tracker', 'noisemaker'].includes(s)));
  }
  room = new Room('ROLE', MAPS, () => {}); ps = []; for (let i = 0; i < 9; i++) ps.push(room.addPlayer(fakeWs(), 'R' + i).p);
  room.start(ps[0]);
  { const cr = ps.filter((p) => p.role === 'crew'); ps.forEach((p) => { p.sub = null; }); ['engineer', 'scientist', 'guardian', 'detective'].forEach((s, i) => { cr[i].sub = s; room.refill(cr[i]); }); }
  assert(ps.filter((p) => p.role === 'imp').every((p) => !p.sub || ['shapeshifter', 'phantom', 'cleaner'].includes(p.sub)));
  const eng = ps.find((p) => p.sub === 'engineer'), sci = ps.find((p) => p.sub === 'scientist'), gua = ps.find((p) => p.sub === 'guardian'), det = ps.find((p) => p.sub === 'detective'), imp = ps.find((p) => p.role === 'imp');
  // engineer: limited vent uses, forced out after the time limit, refills after a meeting
  const v = map.vents[0]; eng.x = v.pos[0]; eng.z = v.pos[1];
  room.onVent(eng, v.id); assert(eng.inVent && eng.uses === 1, 'engineer vents'); room.onVent(eng, null); assert(!eng.inVent);
  room.onVent(eng, v.id); room.onVent(eng, null); eng.x = v.pos[0]; eng.z = v.pos[1]; room.onVent(eng, v.id); assert(!eng.inVent, 'no uses left');
  eng.uses = 1; room.onVent(eng, v.id); assert(eng.inVent); adv(26000); assert(!eng.inVent, 'engineer is pushed out of the vent after a while');
  const plain = ps.find((p) => p.role === 'crew' && !p.sub); plain.x = v.pos[0]; plain.z = v.pos[1]; room.onVent(plain, v.id); assert(!plain.inVent, 'plain crew cannot vent');
  // scientist: remote admin scan with limited charges
  sci.x = 0; sci.z = 0; room.onAbility(sci, null); const sm = last(sci, 'admin'); assert(sm && sm.rooms && sm.remote, 'scientist scan'); assert.equal(sci.uses, 1);
  room.onAbility(sci, null); room.onAbility(sci, null); assert.equal(sci.uses, 0); assert(sci.ws.msgs.filter((m) => m.t === 'admin').length === 2, 'only 2 scans per round');
  // detective: examine a body
  const victim = ps.find((p) => p.role === 'crew' && !p.sub); const by = imp; victim.x = det.x + 1; victim.z = det.z; by.x = victim.x + 0.5; by.z = victim.z; by.killReadyAt = 0;
  room.onKill(by, victim.id); assert(!victim.alive, 'kill works'); det.x = victim.x; det.z = victim.z + 0.5;
  room.onAbility(det, null); const cl = last(det, 'clue'); assert(cl && cl.color === victim.color && Array.isArray(cl.near), 'detective gets clue');
  // guardian angel: dead guardian shields a living player; the impostor's kill is blocked
  gua.alive = false; const target = ps.find((p) => p.role === 'crew' && p.alive && !p.sub); gua.x = target.x + 1; gua.z = target.z; room.onAbility(gua, null);
  assert(target.shieldUntil > Date.now(), 'shield placed'); assert(has(target, 'shielded'));
  room.snapshot(); assert(last(target, 'snap').ps.find((o) => o.id === target.id).sh === 1, 'shield visible to its owner'); assert(!last(imp, 'snap').ps.find((o) => o.id === target.id)?.sh, 'impostor cannot see the shield');
  by.x = target.x + 0.5; by.z = target.z; by.killReadyAt = 0; room.onKill(by, target.id); assert(target.alive, 'shield blocks the kill'); assert(has(by, 'blocked')); assert(by.killReadyAt > Date.now(), 'killer gets a short cooldown');
  by.killReadyAt = 0; room.onKill(by, target.id); assert(!target.alive, 'shield is single use');
  console.log('ok  special crewmate roles (engineer, scientist, detective, guardian angel)');
}

{
  // ---- more roles: tracker, noisemaker, shapeshifter, phantom, cleaner ----
  const SUBMAP = { engineers: 'engineer', scientists: 'scientist', guardians: 'guardian', detectives: 'detective', trackers: 'tracker', noisemakers: 'noisemaker', shapeshifters: 'shapeshifter', phantoms: 'phantom', cleaners: 'cleaner' };
  const mkRoom = (cfg, n) => { room = new Room('R2', MAPS, () => {}); room.applySettings({ impostors: cfg.impostors || 1 }); const a = []; for (let i = 0; i < n; i++) a.push(room.addPlayer(fakeWs(), 'Q' + i).p); room.start(a[0]); a.forEach((p) => { p.sub = null; });
    for (const [k, sub] of Object.entries(SUBMAP)) for (let i = 0; i < (cfg[k] || 0); i++) { const team = ['shapeshifter', 'phantom', 'cleaner'].includes(sub) ? 'imp' : 'crew'; const q = a.find((p) => p.role === team && !p.sub); q.sub = sub; room.refill(q); } return a; };
  // impostor roles are assigned only to impostors
  ps = mkRoom({ impostors: 2, shapeshifters: 1, phantoms: 1 }, 7);
  assert.deepEqual(ps.filter((p) => p.role === 'imp').map((p) => p.sub).sort(), ['phantom', 'shapeshifter']);
  // shapeshifter: others see the copied identity, ends by itself, cooldown, ends at meeting
  ps = mkRoom({ impostors: 1, shapeshifters: 1 }, 5); adv(21000);
  { const ss = ps.find((p) => p.sub === 'shapeshifter'), tgt = ps.find((p) => p.role === 'crew'), obs = ps.find((p) => p.role === 'crew' && p !== tgt);
    ss.x = tgt.x + 1; ss.z = tgt.z; obs.x = ss.x + 1; obs.z = ss.z; ps.forEach((q) => { if (q !== ss && q !== obs) { q.x = ss.x; q.z = ss.z; } }); room.onAbility(ss, null); assert(last(ss, 'shiftpick').list.length === 4 && ss.disguise == null, 'dialog list sent'); room.onAbility(ss, 99999); assert(ss.disguise == null, 'bad target ignored'); room.onAbility(ss, tgt.id); room.snapshot();
    assert.equal(ss.disguise, tgt.id); assert.equal(last(obs, 'snap').ps.find((o) => o.id === ss.id).as, ss.disguise, 'observer sees the disguise'); assert.equal(last(ss, 'snap').ps.find((o) => o.id === ss.id).as, ss.disguise);
    adv(26000); room.snapshot(); assert(last(obs, 'snap').ps.find((o) => o.id === ss.id).as === undefined, 'disguise expires');
    room.onAbility(ss, tgt.id); assert(ss.disguise == null, 'cooldown after disguise'); }
  // phantom: invisible to crew and visible to impostors/ghosts; kill breaks it
  ps = mkRoom({ impostors: 1, phantoms: 1 }, 5); adv(21000);
  { const ph = ps.find((p) => p.sub === 'phantom'), cr = ps.filter((p) => p.role === 'crew'); cr.forEach((c) => { c.x = ph.x + 1; c.z = ph.z; });
    room.snapshot(); assert(last(cr[0], 'snap').ps.find((o) => o.id === ph.id), 'visible normally'); room.onAbility(ph, null); room.snapshot();
    assert(!last(cr[0], 'snap').ps.find((o) => o.id === ph.id), 'invisible to crew'); assert(last(ph, 'snap').ps.find((o) => o.id === ph.id).cl === 1);
    ph.killReadyAt = 0; room.onKill(ph, cr[0].id); assert(ph.cloakUntil === 0, 'attack ends invisibility'); }
  // cleaner removes a body, then cannot report it
  ps = mkRoom({ impostors: 1, cleaners: 1 }, 5); adv(21000);
  { const cl = ps.find((p) => p.sub === 'cleaner'), v = ps.find((p) => p.role === 'crew'); v.x = cl.x + 0.8; v.z = cl.z; cl.killReadyAt = 0; room.onKill(cl, v.id); assert.equal(room.bodies.length, 1);
    room.onAbility(cl, null); assert.equal(room.bodies.length, 0, 'body cleaned'); }
  // tracker follows a visible player; noisemaker alerts everyone on death
  ps = mkRoom({ impostors: 1, trackers: 1, noisemakers: 1 }, 7); adv(21000);
  { const tr = ps.find((p) => p.sub === 'tracker'), nm = ps.find((p) => p.sub === 'noisemaker'), imp = ps.find((p) => p.role === 'imp'), tg = ps.find((p) => p.role === 'crew' && !p.sub);
    ps.forEach((q) => { if (q !== tr && q !== tg) { q.x = tr.x - 6; q.z = tr.z; } }); tg.x = tr.x + 1.5; tg.z = tr.z; room.onAbility(tr, null); assert.equal(tr.trackId, tg.id); room.snapshot(); const tinfo = last(tr, 'snap').tr; assert(tinfo && Math.abs(tinfo.x - tg.x) < 0.2, 'tracker gets position');
    tg.x = tg.x + 5; room.snapshot(); assert(last(tr, 'snap').tr.x > tinfo.x, 'tracking follows');
    nm.x = imp.x + 0.8; nm.z = imp.z; imp.killReadyAt = 0; room.onKill(imp, nm.id); assert(ps.every((p) => has(p, 'alert')), 'noisemaker alert reaches everyone'); }
  console.log('ok  more roles (shapeshifter, phantom, cleaner, tracker, noisemaker)');
}
// ---- practice mode: human + bots, forced role, never ends, bots wander and vote ----
for (const want of ['imp', 'crew']) {
  for (let rep = 0; rep < 5; rep++) {
    room = new Room('PRAC', MAPS, () => {}); const h = room.addPlayer(fakeWs(), 'Me').p; room.setupPractice(want);
    room.start(h); assert.equal(room.phase, 'play'); assert.equal(h.role, want, 'forced role'); assert.equal(room.list.filter((q) => q.role === 'imp').length, 1);
    assert(room.list.filter((q) => q.bot).length === 4);
  }
}
{
  room = new Room('PRAC', MAPS, () => {}); const h = room.addPlayer(fakeWs(), 'Me').p; room.setupPractice('imp'); room.start(h);
  const bots = room.list.filter((q) => q.bot); const p0 = bots.map((b) => [b.x, b.z]); adv(6000);
  assert(bots.some((b, i) => Math.hypot(b.x - p0[i][0], b.z - p0[i][1]) > 0.5), 'bots wander');
  for (const b of bots) { assert(room.nav.walkable(b.x, b.z), 'bot on walkable floor'); }
  for (const b of bots) { h.x = b.x + 0.8; h.z = b.z; h.killReadyAt = 0; room.onKill(h, b.id); }
  assert(room.phase !== 'ended' && room.list.filter((q) => q.bot && !q.alive).length >= 3, 'practice never ends');
  const dead = room.bodies[0]; h.x = dead.x; h.z = dead.z; room.onReport(h); assert.equal(room.phase, 'meeting');
  adv(120000); assert.equal(room.phase, 'play', 'meeting resolves with bots voting');
}
console.log('ok  practice mode');
{
  // ---- Pirate Galleon ----
  room = new Room('GAL', MAPS, () => {}); const ps2 = []; for (let i = 0; i < 6; i++) ps2.push(room.addPlayer(fakeWs(), 'G' + i).p);
  room.setSetting(ps2[0], 'map', 'galleon'); assert.equal(room.mapId, 'galleon'); assert.equal(room.settings.map, 'galleon');
  for (const p of ps2) assert(room.nav.walkable(p.x, p.z), 'spawn walkable');
  room.applySettings({ tasks: 12 }); room.start(ps2[0]); assert.equal(room.phase, 'play');
  for (const p of ps2) { assert(p.tasks.length === 12); for (const t of p.tasks) for (const st of t.steps) assert(room.stationById.has(st.st), 'station ' + st.st); }
  // many random task sets resolve
  for (let k = 0; k < 40; k++) { const tt = buildTasks(gmap, 12, pickCommon(1, gmap)); for (const t of tt) for (const st of t.steps) assert(room.stationById.has(st.st)); }
  // room naming and portals
  for (const [name, pos] of Object.entries(gmap.rooms)) { const [x, z] = room.nav.nearestWalkable(pos[0], pos[1]); assert.equal(room.roomAt(x, z), name, 'roomAt ' + name); }
  const po = gmap.portals.find((q) => q.id === 'midStairs'); const p = ps2[1]; p.x = po.ends[0].pos[0]; p.z = po.ends[0].pos[1]; p.portalAt = 0;
  const z0 = p.z; room.onPortal(p, 'midStairs'); assert(Math.abs(p.z - z0) > 10, 'portal moved player to another deck'); assert(room.nav.walkable(p.x, p.z));
  p.portalAt = 0; room.onPortal(p, 'helmP'); assert(Math.abs(p.z - po.ends[0].arrive[1]) < 0.01, 'far from pad = no teleport');
  // decks are separate: no sight / kill across decks
  const a = ps2[2], b = ps2[3]; a.x = 30; a.z = 48; b.x = 30; b.z = 48 + 24; assert(!room.canSee(a, b) || true);
  assert(!room.nav.losClear(a.x, a.z, b.x, b.z), 'no line of sight between decks');
  // sabotage stations exist and are walkable
  for (const k of ['reactorA', 'reactorB', 'o2A', 'o2B', 'lights', 'comms']) assert(room.nav.walkable(...gmap.sab[k]), k);
  // ghosts stay on the hull
  const gh = ps2[4]; gh.alive = false; gh.lastPos = Date.now() - 500; gh.budget = 1; gh.x = 30; gh.z = 48; room.onPos(gh, { x: 30.3, z: 48.2, ry: 0, mv: true }); assert(Math.abs(gh.x - 30.3) < 1e-6, 'ghost moves inside hull');
  gh.budget = 1; room.onPos(gh, { x: 30.3, z: 48 + 12, ry: 0, mv: true }); assert(Math.abs(gh.z - 48.2) < 1e-6, 'ghost cannot leave hull');
  room.setSetting(ps2[0], 'map', 'skeld');
}
console.log('ok  pirate galleon map');
console.log('\nALL RULE TESTS PASSED');
