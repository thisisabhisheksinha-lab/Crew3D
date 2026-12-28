// Crew3D server: serves the web client AND runs the multiplayer game over WebSockets.
// One process, one port - deploys to any Node host (Render, Railway, Fly.io, Koyeb, ...).
import express from 'express';
import compression from 'compression';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import { Nav } from '../shared/nav.js';
import { Room } from './game.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const loadMap = (f) => { const data = JSON.parse(fs.readFileSync(path.join(root, 'public/assets', f), 'utf8')); return { data, nav: new Nav(data) }; };
const MAPS = { skeld: loadMap('mapdata.json'), galleon: loadMap('galleon.json') };
const PORT = process.env.PORT || 3000;

const app = express();
app.disable('x-powered-by');
app.use(compression());
app.use('/vendor/three', express.static(path.join(root, 'node_modules/three'), { maxAge: '7d' }));
app.use('/shared', express.static(path.join(root, 'shared'), { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
app.use(express.static(path.join(root, 'public'), {
  maxAge: '1h',
  // code and pages are always revalidated, so players never run an old script after an update (big assets stay cached)
  setHeaders: (res, file) => { if (/\.(js|css|html|json)$/.test(file)) res.setHeader('Cache-Control', 'no-cache'); },
}));
app.get('/healthz', (_q, r) => r.send('ok'));
app.get('/api/ice', (_q, r) => {
  let ice = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
  try { if (process.env.ICE_SERVERS) ice = JSON.parse(process.env.ICE_SERVERS); } catch { /* keep default */ }
  r.json({ iceServers: ice });
});
app.get('/api/rooms', (_q, r) => r.json([...rooms.values()].filter((x) => x.public && x.phase === 'lobby' && x.players.size < x.settings.maxPlayers).slice(0, 30).map((x) => ({ code: x.code, players: x.players.size, max: x.settings.maxPlayers, host: (x.players.get(x.hostId) || {}).name || '?' }))));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
const rooms = new Map();

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let c = ''; for (let i = 0; i < 4; i++) c += letters[(Math.random() * letters.length) | 0];
    if (!rooms.has(c)) return c;
  }
}

wss.on('connection', (ws, req) => {
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  let room = null, me = null;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  const err = (msg) => ws.readyState === 1 && ws.send(JSON.stringify({ t: 'err', msg }));

  let bucket = 60, bucketAt = Date.now();
  ws.on('message', (raw) => {
    const nowMs = Date.now(); bucket = Math.min(60, bucket + (nowMs - bucketAt) / 1000 * 80); bucketAt = nowMs;   // ~80 msgs/s sustained
    if (bucket < 1) return; bucket -= 1;
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    try { handle(m); } catch (e) { console.error('message error', m && m.t, e); }
  });
  const handle = (m) => {

    if (!room) {
      if (m.t === 'rejoin') {
        const r = rooms.get(String(m.code || '').toUpperCase());
        const p = r && [...r.players.values()].find((q) => q.token === m.token && !q.left);
        if (!p) return ws.send(JSON.stringify({ t: 'norejoin' }));
        if (p.ws && p.ws.readyState === 1) { const old = p.ws; p.ws = null; try { old.close(); } catch {} }
        room = r; me = p; r.rejoin(p, ws); return;
      }
      if (m.t === 'create' || m.t === 'join') {
        let r;
        if (m.t === 'create') {
          if (rooms.size > 300) return err('Server is busy, try again later.');
          const code = newCode();
          r = new Room(code, MAPS, (rm) => rooms.delete(rm.code));
          r.applySettings(m.settings);
          rooms.set(code, r);
        } else {
          r = rooms.get(String(m.code || '').toUpperCase().trim());
          if (!r) return err('Room not found. Check the code.');
        }
        const res = r.addPlayer(ws, m.name, ip);
        if (res.error) { if (m.t === 'create') rooms.delete(r.code); return err(res.error); }
        room = r; me = res.p;
        if (m.t === 'create' && m.practice) { r.setupPractice(m.practice); }
        const peers = m.t === 'create' && m.practice ? [] : room.list.filter((q) => q.id !== me.id && !q.bot).map((q) => q.id);
        ws.send(JSON.stringify({ t: 'joined', map: room.mapId, id: me.id, code: room.code, token: me.token, peers, x: me.x, z: me.z }));
        room.broadcast(room.lobbyMsg());
        if (m.t === 'create' && m.practice) { r.settings.tasks = Math.min(r.settings.tasks, 6); r.start(me); }
      }
      return;
    }

    switch (m.t) {
      case 'pos': room.onPos(me, m); break;
      case 'color': room.setColor(me, m.c); break;
      case 'setting': room.setSetting(me, m.key, m.value); break;
      case 'start': room.start(me); break;
      case 'again': room.playAgain(me); break;
      case 'task': room.onTask(me, m.id); break;
      case 'visual': room.onVisual(me, !!m.on); break;
      case 'kill': room.onKill(me, m.target); break;
      case 'report': room.onReport(me); break;
      case 'button': room.onButton(me); break;
      case 'vent': room.onVent(me, m.id ?? null); break;
      case 'sabotage': room.onSabotage(me, m.kind); break;
      case 'fix': room.onFix(me, m.k, m.s); break;
      case 'hold': room.onHold(me, m.k, m.s, !!m.on); break;
      case 'vote': room.onVote(me, m.target); break;
      case 'cosmetic': room.setCosmetic(me, m.hat, m.pet); break;
      case 'kick': room.kick(me, m.id); break;
      case 'portal': room.onPortal(me, m.id); break;
      case 'doors': room.onDoors(me, m.room); break;
      case 'cams': room.onCams(me, !!m.on); break;
      case 'admin': room.onAdmin(me); break;
      case 'dbg':   // test hook, only when the server is started with CREW3D_TEST=1
        if (process.env.CREW3D_TEST === '1') {
          if (m.op === 'tp') { me.x = m.x; me.z = m.z; me.lastPos = Date.now(); me.budget = 1; ws.send(JSON.stringify({ t: 'tp', x: m.x, z: m.z })); }
          if (m.op === 'role') { me.role = m.role; me.sub = m.sub || null; room.refill(me); ws.send(JSON.stringify({ t: 'uses', uses: me.uses })); }
          if (m.op === 'alive') { me.alive = !!m.on; }
          if (m.op === 'cd') { me.killReadyAt = 0; me.abilityAt = 0; }
        } break;
      case 'ability': room.onAbility(me, m.target); break;
      case 'chat': room.onChat(me, m.text); break;
      case 'rtc': room.relay(me, m.to, m.data); break;
      default: break;
    }
  };

  ws.on('close', () => { if (room && me && me.ws === ws) room.removePlayer(me); });
  ws.on('error', () => {});
});

// game tick (20 Hz) + snapshots (15 Hz)
let n = 0;
setInterval(() => {
  n++;
  for (const r of rooms.values()) {
    try { r.tick(); if (n % 4 !== 3) r.snapshot(); } catch (e) { console.error('room error', r.code, e); }
  }
}, 50);

// keep-alive / drop dead sockets
setInterval(() => {
  for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); }
}, 25000);

server.listen(PORT, () => console.log(`Crew3D listening on :${PORT}`));
// Keep a free Render instance awake: ping our own public URL every 10 minutes while anyone is connected or recently was.
const SELF = process.env.RENDER_EXTERNAL_URL || process.env.KEEPALIVE_URL;
if (SELF && process.env.KEEPALIVE !== '0') {
  setInterval(() => { fetch(SELF.replace(/\/$/, '') + '/healthz').catch(() => {}); }, 10 * 60 * 1000).unref();
  console.log('keep-alive ping on for', SELF);
}
