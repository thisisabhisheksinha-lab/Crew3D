// Headless rules test: drives Room directly with fake sockets and a fake clock.
import fs from 'fs';
import assert from 'assert';
import { Nav } from '../shared/nav.js';
import { Room } from '../server/game.js';

const map = JSON.parse(fs.readFileSync(new URL('../public/assets/mapdata.json', import.meta.url)));
const nav = new Nav(map);
let now = 1_000_000; Date.now = () => now;
const adv = (ms) => { const end = now + ms; while (now < end) { now += 50; room.tick(); } };

function fakeWs() { const w = { readyState: 1, msgs: [], send(s) { w.msgs.push(JSON.parse(s)); } }; return w; }
const last = (p, t) => [...p.ws.msgs].reverse().find((m) => m.t === t);
const has = (p, t) => p.ws.msgs.some((m) => m.t === t);

let room;
function mk(n) {
  room = new Room('TEST', nav, map, () => {});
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
const c1 = crew[1]; const t0 = c1.tasks[0]; const st = room.stationById.get(t0.id);
c1.x = st.pos[0] + 8; c1.z = st.pos[1];
room.onTask(c1, t0.id); assert(!t0.done, 'task out of range must fail');
c1.x = st.pos[0]; c1.z = st.pos[1]; room.onTask(c1, t0.id); assert(t0.done, 'task in range ok');
assert(has(c1, 'taskok'));
console.log('ok  task range validation');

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
  for (const p of ps.filter((q) => q.role === 'crew')) for (const t of p.tasks) { const s = room.stationById.get(t.id); p.x = s.pos[0]; p.z = s.pos[1]; room.onTask(p, t.id); }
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
  console.log('ok  lights sabotage + fix');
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
  const crewVent = ps.find((p) => p.role === 'crew'); crewVent.x = v.pos[0]; crewVent.z = v.pos[1]; room.onVent(crewVent, v.id); assert(!crewVent.inVent, 'crew cannot vent');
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
  room = new Room('SET', nav, map, () => {}); room.applySettings({ impostors: 2, speed: 1.25, maxPlayers: 5, public: true, bogus: 1, killCooldown: 9999 });
  assert.equal(room.settings.impostors, 2); assert.equal(room.settings.speed, 1.25); assert.equal(room.settings.killCooldown, 60); assert(room.public);
  const a = room.addPlayer(fakeWs(), 'A', '1.1.1.1').p, b = room.addPlayer(fakeWs(), 'B', '2.2.2.2').p;
  room.setCosmetic(b, 3, 2); assert.equal(b.hat, 3); room.setCosmetic(b, 99, -4); assert.equal(b.hat, 3);
  room.kick(b, a.id); assert.equal(room.players.size, 2, 'non-host cannot kick');
  room.kick(a, b.id); assert.equal(room.players.size, 1); assert(room.addPlayer(fakeWs(), 'B2', '2.2.2.2').error, 'kicked ip is banned');
  console.log('ok  creation settings, cosmetics, kick+ban');
}
console.log('\nALL RULE TESTS PASSED');
