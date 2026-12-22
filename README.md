# Crew3D

A 3D multiplayer social-deduction game for the browser (up to 12 players, voice chat included).
One Node.js process serves the website AND runs the game server, so you deploy it once and share a link.
Your own PC is never the server.

## Run locally
    npm install
    npm start          # http://localhost:3000

## Deploy free (no PC needed) - Render
1. Create a GitHub repo and upload this whole folder (not `node_modules`).
2. On render.com: New > Web Service > connect the repo. It reads `render.yaml`
   (Build: `npm install`, Start: `npm start`). Pick the Free plan.
3. Open the URL Render gives you (https, so the microphone works). Create a game, share the invite link.
Railway, Fly.io and Koyeb work the same way: build `npm install`, start `npm start`.
Free tiers sleep when idle, so the first visit after a while takes about 30 s to wake up.

## Voice chat
Audio is peer-to-peer (WebRTC); the server only relays the connection set-up.
Most networks work with the built-in STUN servers. If some players can't hear each other
(strict corporate/mobile NATs), add a TURN server: set the env var `ICE_SERVERS` to JSON, e.g.
`[{"urls":"stun:stun.l.google.com:19302"},{"urls":"turn:YOUR_HOST:443","username":"U","credential":"P"}]`
(free TURN accounts are available from e.g. metered.ca).
Rules: you hear nearby players while playing, all living players in meetings, ghosts only hear ghosts.

## Controls
WASD/arrows move, mouse drag or `[` `]` turn the camera, wheel zooms, E use, R report, F kill,
V vent, T sabotage, M mute, Tab map. Touch: left stick + drag the right side.

## Files
- `server/` game rules (authoritative) + web server
- `shared/nav.js` collision grid shared by server and client
- `public/` the 3D client; `public/assets/map.glb` is your map (converted from model.dae, compressed)
- `test/sim.mjs` rule tests: `node test/sim.mjs`

## Notes
Characters and sounds are original (synthesised), not Among Us assets.
Not included yet: door-closing sabotage, cameras/admin table, reconnecting mid-game, accounts.

## v2 features
- **Door sabotage** (impostors): close doors for 10 s (25 s cooldown); doors open during meetings.
- **Cameras** (Security console) and **Admin table** (see which rooms are occupied).
- **Rejoin**: reconnect within 90 s after a disconnect and keep your role/tasks (auto on refresh).
- **Cosmetics**: hats and pets, chosen in the lobby.
- **Views**: press `C` (or the 👁 button) to cycle 3rd person / 1st person / top view.
- **Settings before creating a room**: player speed, impostor count, max players, public/private.
- **Public games list**, host kick (IP ban), lobby chat, quick-chat chips in meetings.
- **All devices**: touch joystick + buttons on phones/tablets, ☰ Menu, graphics quality toggle, fullscreen.
- **Map**: tap/click the minimap to open the full map with room names.

Run the rules test with `node test/sim.mjs`.
