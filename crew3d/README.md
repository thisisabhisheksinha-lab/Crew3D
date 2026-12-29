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
- **Views**: press `C` (or the 👁 button) to switch between 3rd and 1st person.
- **Settings before creating a room**: player speed, impostor count, max players, public/private.
- **Public games list**, host kick (IP ban), lobby chat, quick-chat chips in meetings.
- **All devices**: touch joystick + buttons on phones/tablets, ☰ Menu, graphics quality toggle, fullscreen.
- **Map**: tap/click the minimap to open the full map with room names.

Run the rules test with `node test/sim.mjs`.

## v3: special crewmate roles and fixes
- **Engineer** (vents, 2 times per round, 25 s max), **Scientist** (remote admin scan, 2 per round), **Detective** (examine a body: time of death and who was nearby), **Guardian angel** (a dead guardian shields a living player from one kill). Key `Q` / ABILITY button. Roles are given out randomly at the start of every game: every crewmate gets a crew role and every impostor gets an impostor role, dealt like cards so nobody repeats until all roles are used. There is nothing to configure.
- Vent networks: players choose any vent in the network from a panel.
- Minimum 3 players. Server hardening: movement budget, message rate limit, whitelisted setting keys, host transfer, phantom-player cleanup.
- Testing aid: start the server with `CREW3D_TEST=1` to enable a debug message used by browser tests. Never set it in production.

## v3.1: more roles
- Crew: **Tracker** (follow a player on the map for 25 s, 2 per round), **Noisemaker** (everyone gets a distress signal if you are killed).
- Impostor: **Shapeshifter** (copy a crewmate's look for 25 s), **Phantom** (invisible for 8 s, attacking breaks it), **Cleaner** (remove a body).
- Impostor roles go only to impostors, crew roles only to crew. All random, no settings.

## v3.3
- Every crewmate and impostor now gets a random role (dealt like cards).
- Fixed the Admin area: the walkable grid now excludes the thick wall ring around Admin (players could stand and teleport inside a wall there). The Admin vent, Upload Data, Empty Chute and one O2 sabotage panel moved to the nearest open floor.

## v3.4
- Shapeshifter: pressing SHIFT (Q) opens a dialog listing every living player; pick whose appearance to copy (25 s).

## v3.5
- Top view limited to roughly one room (zoom 8-18).
- Multi-step common/long/short tasks, new mini-games, visual tasks.

## v3.8
- Task system: common/long/short, multi-step jobs, Chart Course, Calibrate Distributor, Divert Power, visual task ring. Top view removed.

## v4.0
- New host settings: crewmate vision, kill distance, task bar mode (live / only after meetings / hidden).
- Kill screen ("YOU WERE KILLED, killed by <colour>") with camera shake; voice volume and sound volume sliders on the menu; local win record on the menu.
- Voice: automatic retry when a connection fails and ICE restart on drops. For players behind strict networks add a TURN server: set env `ICE_SERVERS` on Render, e.g. `[{"urls":"stun:stun.l.google.com:19302"},{"urls":"turn:YOUR_HOST:3478","username":"U","credential":"P"}]` (free tiers exist at metered.ca / Open Relay).
- Keep-alive: on Render the server pings its own public URL every 10 minutes (uses `RENDER_EXTERNAL_URL`, set automatically; set `KEEPALIVE=0` to turn off). Render's free tier can still sleep if the service restarts.
- Animations: slam banners (emergency meeting, dead body reported, sabotage), animated role reveal with crew silhouettes, task-complete pop, vent dust puffs, win confetti, staggered voting cards.

## v4.1
- More real tasks: Start Reactor (memory pattern, long), Buy Beverage, Reboot Wifi, Clean Vent.

## v4.3
- Comms sabotage: crew lose task list/markers, cameras and admin until someone fixes the panel in Communications (tune 3 dials).
- Spectating: dead players press B or tap Spectate to follow a living player; moving cancels.

## v4.4
- Practice mode: menu button "Practice solo (with bots)". Pick Crewmate / Impostor / Random; 4 wandering bots, hints on screen, the game never ends, bots vote skip in meetings. No voice in practice.

## v5.0 - Pirate Galleon (second map)
- New map: a multi-deck pirate ship built entirely in code (no model file): Hold, Gun Deck, Main Deck, Quarterdeck and Crow's Nest, 13 rooms,
  black sails, skull flag, masts, cannons, rigging, night sea. Same rules as the station map.
- Pick the map in the lobby (host) or in the pre-create game settings ("Map"). Decks are linked by stairs/ladders: walk onto the glowing pad.
- Stairs: just walk onto them and your character climbs. Ladders and the rope ladder show a CLIMB UP or CLIMB DOWN button when you are close.
- Pirate tasks (Load the Cannons, Copy the Treasure Map, Trim the Sails, Aim the Cannons, Ring the Ship's Bells, Mend the Rigging, ...).
- Sabotages are re-themed: lanterns out, signal flags torn, powder fuse lit, ship flooding. Hatch grates are the vents.
- Rooms below deck and the Captain's Cabin have roofs (deck planks and beams); inside them the camera drops under the roof and pulls in at walls.
- Mini-map shows the deck you are on; the full map shows all decks.
- Files: shared/galleon_shape.js (layout), scripts/build_galleon.mjs (rebuilds public/assets/galleon.json), public/js/galleon.js (3D builder).
