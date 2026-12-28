// Task mini-games. Each game: (root, api) => cleanup().
// api: done() success | msg(text) | near() still in range? | sfx | hold(on) | state() sabotage state
const rnd = (a, b) => a + Math.random() * (b - a);
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const h = (html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; };

function progressBar(root) { const w = h('<div class="tprog"><i></i></div>'); root.appendChild(w); return (v) => { w.firstChild.style.width = (v * 100) + '%'; }; }
function msgLine(root) { const m = h('<div class="tmsg"></div>'); root.appendChild(m); return (t) => { m.textContent = t; }; }

// ---------- download / upload: start, then stay in range until the bar fills ----------
function download(root, api, label = 'Download') {
  const set = progressBar(root), say = msgLine(root);
  const btn = h(`<button class="tbtn">Start ${label}</button>`); root.appendChild(btn);
  let t = 0, running = false, raf = 0, last = 0;
  const loop = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!api.near()) { running = false; t = 0; set(0); say('Connection lost — stay near the console!'); btn.disabled = false; return; }
    t += dt / 8; set(t); say(`${label}ing… ${Math.floor(t * 100)}%`);
    if (t >= 1) return api.done();
    raf = requestAnimationFrame(loop);
  };
  btn.onclick = () => { if (running) return; running = true; btn.disabled = true; api.sfx.click(); last = performance.now(); t = 0; raf = requestAnimationFrame(loop); };
  return () => cancelAnimationFrame(raf);
}

// ---------- hold button until full (fuel / scan) ----------
function hold(root, api, label, secs) {
  const set = progressBar(root), say = msgLine(root);
  const btn = h(`<button class="tbtn">Hold to ${label}</button>`); root.appendChild(btn);
  let v = 0, down = false, raf = 0, last = performance.now();
  const loop = (now) => {
    const dt = (now - last) / 1000; last = now;
    v = Math.max(0, Math.min(1, v + (down ? dt / secs : -dt / (secs * 2)))); set(v);
    say(down ? `${label}…` : v > 0 ? 'Keep holding!' : '');
    if (v >= 1) return api.done();
    raf = requestAnimationFrame(loop);
  };
  const dn = (e) => { e.preventDefault(); down = true; }, up = () => { down = false; };
  btn.addEventListener('pointerdown', dn); addEventListener('pointerup', up);
  raf = requestAnimationFrame(loop);
  return () => { cancelAnimationFrame(raf); removeEventListener('pointerup', up); };
}

// ---------- wires ----------
function wires(root, api) {
  let wiresT = 0;
  const colors = ['#e53935', '#1e88e5', '#fdd835', '#d81b9b'];
  const right = shuffle([0, 1, 2, 3]);
  const wrap = h('<div style="position:relative;height:250px"><svg width="100%" height="100%" style="position:absolute;inset:0"></svg></div>');
  root.appendChild(wrap); const svg = wrap.firstChild;
  const say = msgLine(root); say('Connect matching colours');
  let sel = null, done = 0; const L = [], R = [];
  const node = (side, i, c) => {
    const n = h(`<div style="position:absolute;${side}:6px;top:${12 + i * 58}px;width:40px;height:34px;border-radius:8px;background:${colors[c]};border:3px solid #fff;cursor:pointer"></div>`);
    wrap.appendChild(n); return n;
  };
  for (let i = 0; i < 4; i++) { L[i] = node('left', i, i); R[i] = node('right', i, right[i]); }
  const line = (i, j) => {
    const w = wrap.clientWidth; const ln = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    ln.setAttribute('x1', 46); ln.setAttribute('y1', 29 + i * 58); ln.setAttribute('x2', w - 46); ln.setAttribute('y2', 29 + j * 58);
    ln.setAttribute('stroke', colors[i]); ln.setAttribute('stroke-width', 10); ln.setAttribute('stroke-linecap', 'round'); svg.appendChild(ln);
  };
  L.forEach((n, i) => { n.onclick = () => { if (n.dataset.d) return; sel = i; api.sfx.click(); L.forEach((x) => { x.style.outline = ''; }); n.style.outline = '3px solid #fff'; }; });
  R.forEach((n, j) => { n.onclick = () => {
    if (sel == null || n.dataset.d) return;
    if (right[j] === sel) { line(sel, j); L[sel].dataset.d = 1; n.dataset.d = 1; L[sel].style.outline = ''; sel = null; api.sfx.good(); if (++done === 4 && !wiresT) wiresT = setTimeout(api.done, 250); }
    else { api.sfx.wrong(); say('Wrong colour'); setTimeout(() => say('Connect matching colours'), 700); }
  }; });
  return () => { clearTimeout(wiresT); };
}

// ---------- swipe card ----------
function swipe(root, api) {
  const say = msgLine(root); say('Drag the card across the reader at a steady speed');
  const lane = h('<div style="position:relative;height:130px;background:#0c1428;border-radius:12px;margin-top:10px;overflow:hidden"><div style="position:absolute;left:0;right:0;top:50px;height:30px;background:#1e2b4d"></div></div>');
  const card = h('<div style="position:absolute;left:8px;top:28px;width:92px;height:70px;border-radius:8px;background:linear-gradient(#37b24d,#2b8a3e);border:2px solid #fff;touch-action:none;cursor:grab"></div>');
  lane.appendChild(card); root.appendChild(lane);
  let drag = false, sx = 0, t0 = 0, cx = 8;
  card.addEventListener('pointerdown', (e) => { drag = true; sx = e.clientX - cx; t0 = 0; card.setPointerCapture(e.pointerId); });
  card.addEventListener('pointermove', (e) => {
    if (!drag) return; const max = lane.clientWidth - 100; cx = Math.max(8, Math.min(max, e.clientX - sx)); card.style.left = cx + 'px';
    if (!t0 && cx > 20) t0 = performance.now();
    if (cx >= max - 4) { drag = false; const dt = performance.now() - t0;
      if (dt < 350) { say('Too fast — try again'); api.sfx.wrong(); } else if (dt > 1400) { say('Too slow — try again'); api.sfx.wrong(); } else { api.sfx.good(); return api.done(); }
      cx = 8; card.style.left = '8px'; t0 = 0; }
  });
  card.addEventListener('pointerup', () => { if (drag) { drag = false; cx = 8; card.style.left = '8px'; t0 = 0; say('Swipe all the way across'); } });
  return () => {};
}

// ---------- align engine output ----------
function align(root, api) {
  const say = msgLine(root); say('Drag the slider onto the centre line, then let go');
  const box = h('<div style="position:relative;height:220px;background:#0c1428;border-radius:12px;margin-top:10px"><div style="position:absolute;left:10%;right:10%;top:50%;height:4px;background:#5bd1ff;opacity:.8"></div><div style="position:absolute;left:10%;right:10%;top:50%;height:24px;margin-top:-12px;border:2px dashed #2a3a5f"></div></div>');
  const knob = h('<div style="position:absolute;left:50%;margin-left:-28px;top:10%;width:56px;height:30px;background:#ffb300;border:3px solid #fff;border-radius:8px;touch-action:none;cursor:grab"></div>');
  box.appendChild(knob); root.appendChild(box);
  let y = rnd(0.1, 0.25), drag = false; knob.style.top = (y * 100) + '%';
  const rect = () => box.getBoundingClientRect();
  knob.addEventListener('pointerdown', (e) => { drag = true; knob.setPointerCapture(e.pointerId); });
  knob.addEventListener('pointermove', (e) => { if (!drag) return; const r = rect(); y = Math.max(0.02, Math.min(0.9, (e.clientY - r.top) / r.height - 0.07)); knob.style.top = (y * 100) + '%'; });
  knob.addEventListener('pointerup', () => { drag = false; const err = Math.abs((y + 0.07) - 0.5); if (err < 0.05) { api.sfx.good(); api.done(); } else { api.sfx.wrong(); say('Not aligned — try again'); } });
  return () => {};
}

// ---------- canvas helper ----------
function cvs(root, w = 480, hh = 300) { const c = document.createElement('canvas'); c.width = w; c.height = hh; root.appendChild(c); return c; }

// ---------- clear asteroids ----------
function asteroids(root, api) {
  const c = cvs(root), ctx = c.getContext('2d'); const say = msgLine(root); let hits = 0; say('Destroy 10 asteroids: 0/10');
  const A = []; let raf = 0, last = performance.now(), spawn = 0;
  const loop = (now) => {
    const dt = (now - last) / 1000; last = now; spawn -= dt;
    if (spawn <= 0 && A.length < 8) { spawn = 0.45; A.push({ x: rnd(0, 480), y: -20, vx: rnd(-40, 40), vy: rnd(50, 110), r: rnd(16, 26) }); }
    ctx.fillStyle = '#05080f'; ctx.fillRect(0, 0, 480, 300);
    for (const a of A) { a.x += a.vx * dt; a.y += a.vy * dt; ctx.fillStyle = '#8a7f72'; ctx.beginPath(); ctx.arc(a.x, a.y, a.r, 0, 7); ctx.fill(); ctx.strokeStyle = '#d4c8b8'; ctx.lineWidth = 2; ctx.stroke(); }
    for (let i = A.length - 1; i >= 0; i--) if (A[i].y > 330) A.splice(i, 1);
    raf = requestAnimationFrame(loop);
  };
  c.onpointerdown = (e) => {
    const r = c.getBoundingClientRect(), x = (e.clientX - r.left) * 480 / r.width, y = (e.clientY - r.top) * 300 / r.height;
    for (let i = 0; i < A.length; i++) if (Math.hypot(A[i].x - x, A[i].y - y) < A[i].r + 6) { A.splice(i, 1); hits++; api.sfx.good(); say(`Destroy 10 asteroids: ${hits}/10`); if (hits >= 10) api.done(); break; }
  };
  raf = requestAnimationFrame(loop); return () => cancelAnimationFrame(raf);
}

// ---------- stabilize steering: click the moving target ----------
function steering(root, api) {
  const c = cvs(root), ctx = c.getContext('2d'); const say = msgLine(root); let hits = 0; say('Lock onto the target: 0/4');
  let tx = 240, ty = 150, vx = 90, vy = 60, raf = 0, last = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; tx += vx * dt; ty += vy * dt;
    if (tx < 30) { tx = 30; vx = Math.abs(vx); } else if (tx > 450) { tx = 450; vx = -Math.abs(vx); }
    if (ty < 30) { ty = 30; vy = Math.abs(vy); } else if (ty > 270) { ty = 270; vy = -Math.abs(vy); }
    ctx.fillStyle = '#05080f'; ctx.fillRect(0, 0, 480, 300); ctx.strokeStyle = '#1b2a4d'; ctx.lineWidth = 1;
    for (let i = 0; i < 480; i += 40) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 300); ctx.stroke(); }
    for (let i = 0; i < 300; i += 40) { ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(480, i); ctx.stroke(); }
    ctx.strokeStyle = '#ff5252'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(tx, ty, 26, 0, 7); ctx.moveTo(tx - 36, ty); ctx.lineTo(tx + 36, ty); ctx.moveTo(tx, ty - 36); ctx.lineTo(tx, ty + 36); ctx.stroke();
    raf = requestAnimationFrame(loop);
  };
  c.onpointerdown = (e) => {
    const r = c.getBoundingClientRect(), x = (e.clientX - r.left) * 480 / r.width, y = (e.clientY - r.top) * 300 / r.height;
    if (Math.hypot(tx - x, ty - y) < 30) { hits++; api.sfx.good(); say(`Lock onto the target: ${hits}/4`); vx = rnd(70, 140) * (Math.random() < .5 ? -1 : 1); vy = rnd(50, 110) * (Math.random() < .5 ? -1 : 1); if (hits >= 4) api.done(); }
    else api.sfx.wrong();
  };
  raf = requestAnimationFrame(loop); return () => cancelAnimationFrame(raf);
}

// ---------- clean O2 filter ----------
function filter(root, api) {
  const say = msgLine(root); say('Tap every leaf to clear the filter');
  const box = h('<div style="position:relative;height:260px;background:#0c1428;border-radius:12px;margin-top:8px;overflow:hidden"></div>'); root.appendChild(box);
  let left = 8;
  for (let i = 0; i < 8; i++) {
    const l = h(`<div style="position:absolute;left:${rnd(5, 85)}%;top:${rnd(5, 80)}%;width:44px;height:30px;border-radius:50% 0 50% 0;background:#3ddc6a;border:2px solid #b9f6ca;transform:rotate(${rnd(0, 180)}deg);cursor:pointer"></div>`);
    l.onpointerdown = () => { l.remove(); api.sfx.good(); if (--left === 0) api.done(); }; box.appendChild(l);
  }
  return () => {};
}

// ---------- prime shields ----------
function shields(root, api) {
  const say = msgLine(root); say('Switch off every red panel');
  const grid = h('<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:8px"></div>'); root.appendChild(grid);
  const on = Array.from({ length: 8 }, () => Math.random() < 0.6); if (!on.some(Boolean)) on[0] = true;
  const cells = on.map((v, i) => { const b = h('<div style="height:70px;border-radius:12px;border:3px solid #fff;cursor:pointer"></div>'); b.style.background = v ? '#e53935' : '#e9edf2'; b.onpointerdown = () => { if (!on[i]) return; on[i] = false; b.style.background = '#e9edf2'; api.sfx.good(); if (!on.some(Boolean)) api.done(); }; grid.appendChild(b); return b; });
  return () => {};
}

// ---------- unlock manifolds ----------
function manifolds(root, api) {
  const say = msgLine(root); say('Press 1 to 10 in order'); let next = 1;
  const grid = h('<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-top:8px"></div>'); root.appendChild(grid);
  for (const n of shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])) {
    const b = h(`<button style="height:64px;font-size:24px;font-weight:800">${n}</button>`);
    b.onclick = () => {
      if (n === next) { b.style.background = '#2e7d32'; b.disabled = true; api.sfx.good(); if (++next > 10) api.done(); }
      else { api.sfx.wrong(); next = 1; say('Wrong order — start again from 1'); grid.querySelectorAll('button').forEach((x) => { x.style.background = ''; x.disabled = false; }); }
    }; grid.appendChild(b);
  }
  return () => {};
}

// ---------- inspect sample ----------
function sample(root, api) {
  const set = progressBar(root), say = msgLine(root); say('Press start, wait for the analysis, then pick the odd one out');
  const vials = h('<div style="display:flex;gap:10px;justify-content:center;margin:12px 0;opacity:.4"></div>'); root.appendChild(vials);
  const odd = (Math.random() * 5) | 0;
  for (let i = 0; i < 5; i++) { const v = h(`<div style="width:50px;height:90px;border-radius:8px 8px 22px 22px;border:3px solid #fff;background:linear-gradient(#0c1428 25%,${i === odd ? '#ef5350' : '#42a5f5'} 25%)"></div>`); v.dataset.i = i; vials.appendChild(v); }
  const btn = h('<button class="tbtn">Start analysis</button>'); root.appendChild(btn);
  let raf = 0, ready = false;
  btn.onclick = () => { btn.disabled = true; api.sfx.click(); const t0 = performance.now(); const loop = (now) => { const t = (now - t0) / 5000; set(Math.min(1, t)); if (t >= 1) { ready = true; vials.style.opacity = 1; say('Pick the vial that is a different colour'); return; } raf = requestAnimationFrame(loop); }; raf = requestAnimationFrame(loop); };
  vials.onclick = (e) => { if (!ready) return; const i = e.target.dataset && e.target.dataset.i; if (i == null) return; if (+i === odd) { api.sfx.good(); api.done(); } else { api.sfx.wrong(); say('That one looks normal. Try again.'); } };
  return () => cancelAnimationFrame(raf);
}

// ---------- empty chute / garbage: drag the lever down ----------
function lever(root, api) {
  const say = msgLine(root); say('Pull the lever all the way down');
  const track = h('<div style="position:relative;height:240px;width:90px;margin:8px auto;background:#0c1428;border:3px solid #2a3a5f;border-radius:14px"></div>');
  const knob = h('<div style="position:absolute;left:8px;top:8px;width:66px;height:40px;background:#e53935;border:3px solid #fff;border-radius:10px;touch-action:none;cursor:grab"></div>');
  track.appendChild(knob); root.appendChild(track); let drag = false, y = 8;
  knob.addEventListener('pointerdown', (e) => { drag = true; knob.setPointerCapture(e.pointerId); });
  knob.addEventListener('pointermove', (e) => { if (!drag) return; const r = track.getBoundingClientRect(); y = Math.max(8, Math.min(r.height - 54, e.clientY - r.top - 20)); knob.style.top = y + 'px'; if (y >= r.height - 58) { drag = false; api.sfx.good(); api.done(); } });
  knob.addEventListener('pointerup', () => { drag = false; y = 8; knob.style.top = '8px'; });
  return () => {};
}

// ---------- sabotage fixes ----------
function lights(root, api) {
  let fired = false, lt = 0;
  const say = msgLine(root); say('Flip every switch on');
  const row = h('<div style="display:flex;gap:12px;justify-content:center;margin:14px 0"></div>'); root.appendChild(row);
  const st = Array.from({ length: 5 }, () => Math.random() < 0.4); if (st.every(Boolean)) st[2] = false;
  const sw = st.map((v, i) => { const b = h('<div style="width:48px;height:110px;border-radius:10px;border:3px solid #fff;background:#0c1428;position:relative;cursor:pointer"><i style="position:absolute;left:4px;right:4px;height:46px;border-radius:7px"></i></div>'); const draw = () => { const k = b.firstChild; k.style.top = st[i] ? '4px' : '54px'; k.style.background = st[i] ? '#43a047' : '#c62828'; }; draw(); b.onclick = () => { st[i] = !st[i]; api.sfx.click(); draw(); if (st.every(Boolean)) (fired || (fired = true, lt = setTimeout(api.done, 200))); }; row.appendChild(b); return b; });
  return () => { clearTimeout(lt); };
}
function reactor(root, api) {
  const say = msgLine(root); say('Hold this panel. A second crewmate must hold the other panel at the same time!');
  const btn = h('<button class="tbtn" style="height:140px;font-size:28px;background:#7b1fa2">HOLD</button>'); root.appendChild(btn);
  let timer = 0, down = false;
  const set = (on) => { down = on; api.hold(on); };
  btn.addEventListener('pointerdown', (e) => { e.preventDefault(); set(true); }); const up = () => { if (down) set(false); }; addEventListener('pointerup', up); addEventListener('pointercancel', up);
  timer = setInterval(() => { if (down) api.hold(true); const s = api.state(); say(s && s.other ? 'Other panel is held — keep going!' : 'Waiting for the other panel…'); }, 250);
  return () => { clearInterval(timer); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); if (down) api.hold(false); };
}
function o2(root, api) {
  const code = String(((Math.random() * 90000) | 0) + 10000); let typed = '';
  root.appendChild(h(`<div style="text-align:center;font-size:36px;letter-spacing:8px;color:#ffd54f;margin:8px 0;font-family:monospace">${code}</div>`));
  const disp = h('<div style="text-align:center;font-size:32px;letter-spacing:8px;margin:6px 0;min-height:44px;font-family:monospace">&nbsp;</div>'); root.appendChild(disp);
  const grid = h('<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px"></div>'); root.appendChild(grid);
  for (const k of ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '✔']) {
    const b = h(`<button style="height:54px;font-size:22px">${k}</button>`);
    b.onclick = () => { api.sfx.click(); if (k === 'C') typed = ''; else if (k === '✔') { if (typed === code) api.done(); else { typed = ''; api.sfx.wrong(); } } else if (typed.length < 5) typed += k; disp.textContent = typed || '\u00a0'; };
    grid.appendChild(b);
  }
  return () => {};
}

// ---------- chart course: tap the waypoints in order ----------
function chart(root, api) {
  const say = msgLine(root); say('Tap the waypoints 1 → 5 to plot the course');
  const box = h('<div style="position:relative;height:250px;margin:8px 0;background:radial-gradient(#10224a,#060b1a);border:2px solid #2a3a5f;border-radius:12px;overflow:hidden"></div>'); root.appendChild(box);
  const pts = []; for (let i = 0; i < 5; i++) { let p, tries = 0; do { p = [rnd(8, 88), rnd(10, 82)]; } while (tries++ < 50 && pts.some((q) => Math.hypot(q[0] - p[0], (q[1] - p[1]) * 1.4) < 22)); pts.push(p); }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none'); svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'; box.appendChild(svg);
  let next = 0;
  pts.forEach((p, i) => {
    const b = h(`<button style="position:absolute;left:${p[0]}%;top:${p[1]}%;transform:translate(-50%,-50%);width:44px;height:44px;border-radius:50%;font-size:18px;font-weight:700;background:#16305f;border:2px solid #7fb0ff;color:#fff">${i + 1}</button>`);
    b.onclick = () => {
      if (i !== next) { api.sfx.wrong(); say('Wrong order — start from ' + (next + 1)); return; }
      api.sfx.click(); b.style.background = '#2e9e57'; b.disabled = true;
      if (next > 0) { const l = document.createElementNS('http://www.w3.org/2000/svg', 'line'); l.setAttribute('x1', pts[next - 1][0]); l.setAttribute('y1', pts[next - 1][1]); l.setAttribute('x2', p[0]); l.setAttribute('y2', p[1]); l.setAttribute('stroke', '#6dff9c'); l.setAttribute('stroke-width', '1.2'); svg.appendChild(l); }
      next++; if (next >= pts.length) { say('Course locked in!'); setTimeout(() => api.done(), 350); }
    };
    box.appendChild(b);
  });
  return () => {};
}

// ---------- calibrate distributor: stop each needle inside the green zone ----------
function distributor(root, api) {
  const say = msgLine(root); say('Press STOP when the needle is in the green zone');
  const rows = []; let cur = 0, raf = 0, last = performance.now();
  for (let i = 0; i < 3; i++) {
    const zone = rnd(0.15, 0.7), w = 0.14, speed = rnd(0.7, 1.1) + i * 0.15;
    const row = h(`<div style="position:relative;height:34px;margin:10px 0;background:#0c1428;border:2px solid #2a3a5f;border-radius:8px;opacity:${i ? 0.45 : 1}"><i style="position:absolute;left:${zone * 100}%;width:${w * 100}%;top:0;bottom:0;background:#2e9e57aa"></i><b style="position:absolute;top:-2px;bottom:-2px;width:6px;background:#ffd400;left:0"></b></div>`);
    root.appendChild(row); rows.push({ row, needle: row.querySelector('b'), zone, w, speed, x: 0, dir: 1, ok: false });
  }
  const btn = h('<button class="tbtn">STOP</button>'); root.appendChild(btn);
  btn.onclick = () => {
    const r = rows[cur]; if (!r) return;
    if (r.x >= r.zone && r.x <= r.zone + r.w) { r.ok = true; r.needle.style.background = '#6dff9c'; api.sfx.click(); cur++; if (cur < 3) rows[cur].row.style.opacity = 1; else { say('Calibrated!'); setTimeout(() => api.done(), 350); } }
    else { api.sfx.wrong(); say('Missed — try again'); rows.forEach((q) => { q.ok = false; q.needle.style.background = '#ffd400'; }); cur = 0; rows.forEach((q, i) => (q.row.style.opacity = i ? 0.45 : 1)); }
  };
  const loop = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    rows.forEach((r, i) => { if (r.ok) return; if (i > cur) return; r.x += r.dir * r.speed * dt; if (r.x > 1) { r.x = 1; r.dir = -1; } if (r.x < 0) { r.x = 0; r.dir = 1; } r.needle.style.left = `calc(${r.x * 100}% - 3px)`; });
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(raf);
}

// ---------- divert power: pick the right breaker in Electrical ----------
function divert(root, api, opts) {
  const target = opts.target || 'Weapons';
  const say = msgLine(root); say('Route power to ' + target + '. Flip the right breaker.');
  const names = opts.names || ['Weapons', 'Navigation', 'O2', 'Shields', 'Communications', 'Security', 'Upper Engine', 'Lower Engine'];
  const grid = h('<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px"></div>'); root.appendChild(grid);
  for (const n of names) {
    const b = h(`<button style="height:48px;font-size:15px">⚡ ${n}</button>`);
    b.onclick = () => { if (n === target) { api.sfx.click(); b.style.background = '#2e9e57'; say('Power diverted! Now accept it in ' + target + '.'); setTimeout(() => api.done(), 450); } else { api.sfx.wrong(); say('That is ' + n + '. You need ' + target + '.'); } };
    grid.appendChild(b);
  }
  return () => {};
}

// ---------- start reactor: repeat the growing light pattern ----------
function simon(root, api) {
  const say = msgLine(root); const rounds = 5; const seq = Array.from({ length: rounds }, () => (Math.random() * 9) | 0);
  const lvl = h('<div class="tmsg" style="font-weight:700"></div>'); root.appendChild(lvl);
  const grid = h('<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-width:260px;margin:8px auto"></div>'); root.appendChild(grid);
  const cells = []; for (let i = 0; i < 9; i++) { const c = h('<button style="height:72px;background:#16305f;border:2px solid #4a6fb5;transition:background .12s"></button>'); c.disabled = true; cells.push(c); grid.appendChild(c); }
  let round = 1, pos = 0, accept = false, dead = false; const timers = [];
  const flash = (i, col = '#ffd400') => { cells[i].style.background = col; setTimeout(() => { cells[i].style.background = '#16305f'; }, 380); };
  const play = () => {
    accept = false; pos = 0; cells.forEach((c) => (c.disabled = true)); lvl.textContent = `Round ${round}/${rounds} — watch`; say('Memorise the pattern');
    for (let k = 0; k < round; k++) timers.push(setTimeout(() => { if (!dead) { flash(seq[k]); api.sfx.click(); } }, 700 + k * 650));
    timers.push(setTimeout(() => { if (dead) return; accept = true; cells.forEach((c) => (c.disabled = false)); lvl.textContent = `Round ${round}/${rounds} — your turn`; say('Repeat it'); }, 700 + round * 650));
  };
  cells.forEach((c, i) => { c.onclick = () => {
    if (!accept) return; flash(i, '#6dff9c');
    if (i !== seq[pos]) { api.sfx.wrong(); say('Wrong! Starting again'); round = 1; accept = false; timers.push(setTimeout(play, 900)); return; }
    api.sfx.click(); pos++;
    if (pos >= round) { accept = false; if (round >= rounds) { say('Reactor started!'); timers.push(setTimeout(() => api.done(), 400)); } else { round++; timers.push(setTimeout(play, 700)); } }
  }; });
  play();
  return () => { dead = true; timers.forEach(clearTimeout); };
}

// ---------- buy beverage ----------
function beverage(root, api) {
  const set = progressBar(root), say = msgLine(root); say('Press the button to dispense your drink');
  const btn = h('<button class="tbtn">Dispense</button>'); root.appendChild(btn); let t = 0, state = 0, iv = 0;
  btn.onclick = () => {
    if (state === 0) { state = 1; btn.disabled = true; api.sfx.click(); say('Filling…'); const t0 = Date.now(); iv = setInterval(() => { t = (Date.now() - t0) / 3000; set(Math.min(1, t)); if (t >= 1) { clearInterval(iv); state = 2; btn.disabled = false; btn.textContent = '🥤 Take the cup'; say('Done! Grab it'); api.sfx.good(); } }, 100); }
    else if (state === 2) { api.done(); }
  };
  return () => clearInterval(iv);
}

// ---------- reboot wifi ----------
function wifi(root, api) {
  const set = progressBar(root), say = msgLine(root); say('Switch the router off, wait, then switch it on');
  const btn = h('<button class="tbtn">Switch OFF</button>'); root.appendChild(btn); let state = 0, iv = 0, t = 0;
  btn.onclick = () => {
    if (state === 0) { state = 1; btn.disabled = true; api.sfx.click(); say('Rebooting… 📡'); const t0 = Date.now(); iv = setInterval(() => { t = (Date.now() - t0) / 4000; set(Math.min(1, t)); if (t >= 1) { clearInterval(iv); state = 2; btn.disabled = false; btn.textContent = 'Switch ON'; say('Ready'); } }, 100); }
    else if (state === 2) { api.sfx.good(); say('Wifi restored!'); btn.disabled = true; setTimeout(() => api.done(), 350); }
  };
  return () => clearInterval(iv);
}

// ---------- clean vent: clear all the leaves ----------
function cleanvent(root, api) {
  const say = msgLine(root); const n = 9; let left = n; say(`Tap the leaves to clear the vent (${left} left)`);
  const box = h('<div style="position:relative;height:230px;margin:8px 0;border:3px solid #555;border-radius:10px;overflow:hidden;background:repeating-linear-gradient(0deg,#222 0 12px,#2b2b2b 12px 24px)"></div>'); root.appendChild(box);
  for (let i = 0; i < n; i++) {
    const l = h(`<button style="position:absolute;left:${rnd(4, 84)}%;top:${rnd(4, 78)}%;width:44px;height:44px;border:0;border-radius:50% 0 50% 0;background:${['#3a8f3a', '#7ba33a', '#b5832a'][i % 3]};transform:rotate(${rnd(0, 360)}deg);font-size:0"></button>`);
    l.onclick = () => { api.sfx.click(); l.style.transition = 'all .3s'; l.style.transform += ' translateY(-80px) scale(.1)'; l.style.opacity = 0; l.disabled = true; left--; say(left ? `Tap the leaves to clear the vent (${left} left)` : 'Vent is clean!'); if (!left) setTimeout(() => api.done(), 400); };
    box.appendChild(l);
  }
  return () => {};
}

// ---------- fix comms: tune three dials to the signal ----------
function comms(root, api) {
  const say = msgLine(root); say('Tune each dial into the green band');
  const rows = []; let fired = false, raf = 0;
  for (let i = 0; i < 3; i++) {
    const target = rnd(10, 80), w = 12;
    const wrap = h(`<div style="margin:12px 0"><div style="position:relative;height:14px;border-radius:7px;background:#0c1428;border:2px solid #2a3a5f"><i style="position:absolute;left:${target}%;width:${w}%;top:0;bottom:0;background:#2e9e57aa"></i></div><input type="range" min="0" max="100" value="${rnd(0, 100) | 0}" style="width:100%"></div>`);
    root.appendChild(wrap); rows.push({ inp: wrap.querySelector('input'), target, w });
  }
  const check = () => {
    if (fired) return;
    if (rows.every((r) => { const v = +r.inp.value; return v >= r.target && v <= r.target + r.w; })) { fired = true; api.sfx.good(); say('Signal restored!'); setTimeout(() => api.done(), 350); }
  };
  rows.forEach((r) => r.inp.addEventListener('input', check));
  return () => {};
}

const GAMES = {
  download: (r, a) => download(r, a, 'Download'), upload: (r, a) => download(r, a, 'Upload'),
  hold: (r, a, o) => hold(r, a, o.label || 'fuel', 4), scan: (r, a) => hold(r, a, 'scan', 5),
  wires, swipe, align, chart, distributor, divert, simon, comms, beverage, wifi, cleanvent, asteroids, steering, filter, shields, manifolds, sample, lever, lights, reactor, o2,
};
export function openGame(type, root, api, opts = {}) { root.innerHTML = ''; return (GAMES[type] || GAMES.download)(root, api, opts); }
