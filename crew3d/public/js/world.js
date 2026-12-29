// Three.js scene: map, characters, markers, camera, fog-of-war.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export class World {
  constructor(canvas) {
    const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: !touch, powerPreference: 'high-performance' });
    this.quality = localStorage.getItem('crew3d.quality') || (touch ? 'low' : 'high'); this.applyQuality();
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x02040a);
    this.scene.fog = new THREE.Fog(0x000000, 500, 1000);
    this.cam = new THREE.PerspectiveCamera(55, 1, 0.1, 400);
    this.yaw = 0.0; this.pitch = 0.95; this.dist = 8.5; this.mode = 'tpp'; this.topDist = 10; this.fppPitch = 0; this.shake = 0;
    this.camPos = new THREE.Vector3(); this.camInit = false;
    this.hemi = new THREE.HemisphereLight(0xdfe9ff, 0x556070, 1.15); this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 1.0); sun.position.set(30, 60, 20); this.scene.add(sun); this.sun = sun;
    this.deck = null; this.ship = null; this.activeLvl = 0;
    this.addStars();
    this.markers = new Map();
    this.props = new THREE.Group(); this.scene.add(this.props);
    this.doorMeshes = new Map(); this.fx = []; this.pets = new Map();
    const sc = document.createElement('canvas'); sc.width = sc.height = 64; const sx = sc.getContext('2d'); const gr = sx.createRadialGradient(32, 32, 2, 32, 32, 30);
    gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); sx.fillStyle = gr; sx.fillRect(0, 0, 64, 64); this.shadowTex = new THREE.CanvasTexture(sc);
    this.clock = new THREE.Clock();
    this.resize(); addEventListener('resize', () => this.resize());
  }
  applyQuality() {
    const dpr = window.devicePixelRatio || 1;
    this.r.setPixelRatio(this.quality === 'low' ? Math.min(dpr, 1) * 0.8 : Math.min(dpr, 2));
    if (this.cam) this.resize();
  }
  setQuality(q) { this.quality = q; localStorage.setItem('crew3d.quality', q); this.applyQuality(); }
  cycleMode() { this.mode = this.mode === 'tpp' ? 'fpp' : 'tpp'; this.camInit = false; return this.mode; }
  // ---------- multi-deck maps: nav z -> stacked world position ----------
  lvlOf(z) { return this.deck ? Math.max(0, Math.min(this.deck.levelY.length - 1, Math.round(z / this.deck.DZ))) : 0; }
  toWorld(x, z) { if (!this.deck) return [x, 0, z]; const l = this.lvlOf(z); return [x, this.deck.levelY[l], z - l * this.deck.DZ]; }
  place(o, x, z, yo = 0) { const [wx, wy, wz] = this.toWorld(x, z); o.position.set(wx, wy + yo, wz); return o; }
  setActive(l, lobby = false) {
    if (!this.ship) return; if (l === this.activeLvl && lobby === this.lobbyView) return; this.activeLvl = l; this.lobbyView = lobby; this.ship.setActive(l, lobby);
    for (const arr of this.markers.values()) for (const g of arr) g.visible = lobby || g.userData.lvl === l;
  }
  clearMap() {
    if (this.mapRoot) { this.scene.remove(this.mapRoot); this.disposeTree(this.mapRoot); this.mapRoot = null; }
    for (const c of [...this.props.children]) { this.props.remove(c); this.disposeTree(c); }
    for (const arr of this.markers.values()) for (const m of arr) { this.scene.remove(m); this.disposeTree(m); } this.markers.clear();
    for (const [, d] of this.doorMeshes) { if (d.parent) d.parent.remove(d); } this.doorMeshes.clear();
    if (this.ship) { this.ship.dispose(); this.ship = null; }
    this.deck = null; this.activeLvl = 0; this.lobbyView = false; this.hemi.intensity = 1.15; this.sun.intensity = 1.0; this.scene.background.set(0x02040a);
  }
  resize() {
    const w = innerWidth, h = innerHeight; this.r.setSize(w, h, false);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
  }
  addStars() {
    const n = 1400, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = 120 + Math.random() * 80, a = Math.random() * Math.PI * 2, b = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(b) * Math.cos(a); pos[i * 3 + 1] = Math.abs(r * Math.cos(b)) * 0.7 - 10; pos[i * 3 + 2] = r * Math.sin(b) * Math.sin(a);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 0.5, sizeAttenuation: true, fog: false }));
    this.scene.add(this.stars);
  }

  async loadMap(url, onProgress) {
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(url, (e) => e.total && onProgress && onProgress(e.loaded / e.total));
    const root = gltf.scene;
    root.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      const nm = new THREE.MeshLambertMaterial({
        map: m.map || null, color: m.map ? 0xffffff : m.color, transparent: m.transparent, opacity: m.opacity,
        side: THREE.DoubleSide, depthWrite: !m.transparent,
      });
      if (m.map) { m.map.anisotropy = 4; }
      o.material = nm; o.matrixAutoUpdate = false; o.updateMatrix();
    });
    this.scene.add(root); this.mapRoot = root;
  }

  // ---------- static props ----------
  addVentProps(vents) {
    if (this.ship) return this.ship.addVents(vents);
    const mat = new THREE.MeshLambertMaterial({ color: 0x15171c }), bar = new THREE.MeshLambertMaterial({ color: 0x555b66 });
    for (const v of vents) {
      const g = new THREE.Group(); g.position.set(v.pos[0], 0.03, v.pos[1]);
      g.add(new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.06, 1.2), mat));
      for (let i = -2; i <= 2; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.04, 0.05), bar); b.position.set(0, 0.05, i * 0.22); g.add(b); }
      this.props.add(g);
    }
  }
  addButtonProp(pos) {
    if (this.ship) return this.ship.addBell(pos);
    const g = new THREE.Group(); g.position.set(pos[0], 0, pos[1]);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 0.12, 20), new THREE.MeshLambertMaterial({ color: 0x444a55 }));
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.32, 0.18, 20), new THREE.MeshLambertMaterial({ color: 0xd62828, emissive: 0x550000 }));
    btn.position.y = 0.14; g.add(base, btn); this.props.add(g);
  }

  // ---------- markers (task / sabotage pillars) ----------
  disposeTree(o) {
    if (!o) return;
    o.traverse((c) => {
      if (c.geometry) c.geometry.dispose();
      const mats = Array.isArray(c.material) ? c.material : c.material ? [c.material] : [];
      for (const m of mats) { if (m.map) m.map.dispose(); m.dispose(); }
    });
  }
  setMarkers(key, list, color) {
    for (const m of this.markers.get(key) || []) { this.scene.remove(m); this.disposeTree(m); }
    const arr = [];
    for (const p of list) {
      const g = new THREE.Group(); this.place(g, p[0], p[1]); g.userData.lvl = this.lvlOf(p[1]); g.visible = !this.ship || g.userData.lvl === this.activeLvl || this.lobbyView;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 3.2, 14, 1, true),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, fog: false }));
      beam.position.y = 1.6;
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.28), new THREE.MeshBasicMaterial({ color, fog: false }));
      gem.position.y = 1.5; gem.userData.gem = true;
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 28), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.8, fog: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05;
      g.add(beam, gem, ring); this.scene.add(g); arr.push(g);
    }
    this.markers.set(key, arr);
  }
  animateMarkers(t) {
    for (const arr of this.markers.values()) for (const g of arr) {
      const gem = g.children[1]; gem.rotation.y = t * 2; gem.position.y = 1.5 + Math.sin(t * 3 + g.position.x) * 0.12;
    }
  }

  // ---------- characters ----------
  // An original "crew pod" character: capsule body, big eyes, antenna, tool belt, stubby limbs.
  makeCrew(colorHex) {
    const g = new THREE.Group();
    const col = new THREE.Color(colorHex);
    const body = new THREE.MeshLambertMaterial({ color: col });
    const dark = new THREE.MeshLambertMaterial({ color: col.clone().multiplyScalar(0.62) });
    const parts = {};
    const mk = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
    parts.legL = mk(new THREE.CapsuleGeometry(0.075, 0.12, 4, 8), dark, -0.12, 0.17, 0);
    parts.legR = mk(new THREE.CapsuleGeometry(0.075, 0.12, 4, 8), dark, 0.12, 0.17, 0);
    parts.torso = mk(new THREE.CapsuleGeometry(0.26, 0.3, 6, 16), body, 0, 0.55, 0);
    parts.belt = mk(new THREE.TorusGeometry(0.265, 0.035, 8, 20), new THREE.MeshLambertMaterial({ color: 0xf2d16b }), 0, 0.43, 0);
    parts.belt.rotation.x = Math.PI / 2;
    parts.armL = mk(new THREE.CapsuleGeometry(0.06, 0.16, 4, 8), dark, -0.3, 0.58, 0);
    parts.armR = mk(new THREE.CapsuleGeometry(0.06, 0.16, 4, 8), dark, 0.3, 0.58, 0);
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff }), black = new THREE.MeshBasicMaterial({ color: 0x0a0a12 });
    const eyes = new THREE.Group(); eyes.position.set(0, 0.72, 0.2);
    for (const sx of [-0.1, 0.1]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), white); e.position.set(sx, 0, 0.06); e.scale.set(1, 1.15, 0.6);
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), black); p.position.set(sx * 1.05, 0, 0.115);
      eyes.add(e, p);
    }
    g.add(eyes); parts.eyes = eyes;
    const ant = mk(new THREE.CylinderGeometry(0.015, 0.015, 0.2, 6), dark, 0, 0.98, 0);
    const tip = mk(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe066 }), 0, 1.1, 0);
    parts.ant = ant; parts.tip = tip;
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false }));
    sh.material.userData.keep = true; sh.rotation.x = -Math.PI / 2; sh.position.y = 0.025; sh.renderOrder = 1; g.add(sh); parts.shadow = sh;
    g.userData.parts = parts; g.userData.mats = [body, dark]; g.userData.hatId = 0;
    return g;
  }
  setCrewColor(g, colorHex) {
    const c = new THREE.Color(colorHex); const [b, d] = g.userData.mats; b.color.copy(c); d.color.copy(c).multiplyScalar(0.62);
  }
  makeNameTag(text, color = '#ffffff') {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const ctx = cv.getContext('2d');
    ctx.font = 'bold 34px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.strokeText(text, 128, 34); ctx.fillStyle = color; ctx.fillText(text, 128, 34);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    s.scale.set(1.5, 0.375, 1); s.position.y = 1.45; return s;
  }
  makeBody(colorHex) {
    const g = this.makeCrew(colorHex);
    g.userData.parts.eyes.visible = false; g.rotation.z = Math.PI / 2; g.position.y = 0.3;
    const holder = new THREE.Group(); holder.add(g);
    // little "bone" marker so bodies are easy to spot
    const bone = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.5, 8), new THREE.MeshLambertMaterial({ color: 0xf4f1e6 }));
    bone.rotation.z = Math.PI / 2; bone.position.set(0, 0.62, 0.0); holder.add(bone);
    return holder;
  }
  animateCrew(g, moving, t, speedFactor = 1) {
    const p = g.userData.parts; const s = moving ? Math.sin(t * 11 * speedFactor) : 0;
    p.legL.rotation.x = s * 0.7; p.legR.rotation.x = -s * 0.7;
    p.armL.rotation.x = -s * 0.7; p.armR.rotation.x = s * 0.7;
    const bob = moving ? Math.abs(Math.sin(t * 11 * speedFactor)) * 0.05 : Math.sin(t * 2.2) * 0.012;
    p.torso.position.y = 0.55 + bob; p.eyes.position.y = 0.72 + bob; p.belt.position.y = 0.43 + bob;
    p.tip.position.y = 1.1 + bob + Math.sin(t * 5) * 0.015;
    const hat = g.userData.hat; if (hat) { hat.position.y = 0.93 + bob; if (hat.userData.spin) hat.userData.spin.rotation.y = t * 25; }
  }
  setGhost(g, on) {
    g.traverse((o) => { if (o.isMesh && o.material && !o.material.userData.keep) { o.material.transparent = on; o.material.opacity = on ? 0.45 : 1; } });
  }

  // ---------- camera / fog ----------
  updateCamera(tx, tz, dt) {
    const [wx, wy, wz] = this.camWorld || this.toWorld(tx, tz); this.zBase = this.camWorld ? 0 : this.deck ? tz - wz : 0; tx = wx; tz = wz;
    const target = new THREE.Vector3(tx, wy + 0.7, tz);
    let want;
    if (this.mode === 'fpp') {
      const cp = Math.cos(this.fppPitch);
      this.cam.position.set(tx, wy + 0.85, tz);
      this.cam.lookAt(tx - Math.sin(this.yaw) * cp, wy + 0.85 + Math.sin(this.fppPitch), tz - Math.cos(this.yaw) * cp);
      this.camPos.copy(this.cam.position); this.camInit = true; this.applyShake(dt); return;
    }
    // inside a roofed room the camera drops under the ceiling and is pulled in so it never goes through walls
    const ind = this.indoor || 0; let pitch = ind ? 0.42 : this.pitch; let dist = ind ? Math.min(this.dist, 4.6) : this.dist;
    if (ind && this.camBlock) {
      const base = this.zBase || 0, d0 = dist; let k = 1;
      for (; k > 0.3; k -= 0.07) { const hx = tx + Math.sin(this.yaw) * Math.cos(pitch) * d0 * k, hz = tz + Math.cos(this.yaw) * Math.cos(pitch) * d0 * k; if (!this.camBlock(tx, tz + base, hx, hz + base)) break; }
      dist = Math.max(2.0, d0 * Math.max(k, 0.3)); if (dist < 3.8) pitch = 0.42 + (3.8 - dist) / 1.8 * 0.55;   // squeezed against a wall: look down from higher up
    }
    this.effDist = dist;
    const off = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(this.yaw) * Math.cos(pitch)).multiplyScalar(dist);
    want = target.clone().add(off); if (ind) want.y = Math.min(want.y, wy + ind - 0.3);
    if (!this.camInit) { this.camPos.copy(want); this.camInit = true; }
    this.camPos.lerp(want, 1 - Math.exp(-14 * dt));
    this.cam.position.copy(this.camPos); this.cam.lookAt(target); this.applyShake(dt);
  }
  applyShake(dt) {
    if (this.shake > 0.001) { this.cam.position.x += (Math.random() - 0.5) * this.shake; this.cam.position.y += (Math.random() - 0.5) * this.shake; this.shake *= Math.exp(-5 * dt); }
  }
  viewDist() { return this.mode === 'fpp' ? 0.5 : (this.effDist || this.dist); }
  setVision(vr) {
    // vr = 0 -> unlimited (ghost / lobby)
    if (!vr) { this.scene.fog.near = 500; this.scene.fog.far = 1000; return; }
    const vd = this.viewDist(); const near = vd + vr * 0.45, far = vd + vr * 1.05;
    this.scene.fog.near += (near - this.scene.fog.near) * 0.12; this.scene.fog.far += (far - this.scene.fog.far) * 0.12;
  }
  // ---------- hats / pets ----------
  setVisual(g, on) {
    if (!g) return; let r = g.userData.vis;
    if (on && !r) {
      r = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.05, 32), new THREE.MeshBasicMaterial({ color: 0x55ff77, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
      r.material.userData.keep = true; r.rotation.x = -Math.PI / 2; r.position.y = 0.06; g.add(r); g.userData.vis = r;
    } else if (!on && r) { g.remove(r); r.geometry.dispose(); r.material.dispose(); g.userData.vis = null; }
    if (r) r.scale.setScalar(1 + 0.12 * Math.sin(performance.now() / 120));
  }
  setShield(g, on) {
    if (!g) return; let s = g.userData.shield;
    if (on && !s) {
      s = new THREE.Mesh(new THREE.SphereGeometry(0.95, 20, 14), new THREE.MeshBasicMaterial({ color: 0x66ccff, transparent: true, opacity: 0.28, depthWrite: false }));
      s.material.userData.keep = true; s.position.y = 0.7; g.add(s); g.userData.shield = s;
    } else if (!on && s) { g.remove(s); s.geometry.dispose(); s.material.dispose(); g.userData.shield = null; }
  }
  setHat(g, id) {
    if (g.userData.hat) { g.remove(g.userData.hat); g.userData.hat = null; }
    g.userData.hatId = id; const p = g.userData.parts; p.ant.visible = p.tip.visible = id === 0;
    if (!id) return;
    const h = new THREE.Group(); h.position.y = 0.93; const M = (c, e) => new THREE.MeshLambertMaterial({ color: c, emissive: e || 0 });
    const add = (geo, mat, x = 0, y = 0, z = 0, rx = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; m.rotation.z = rz; h.add(m); return m; };
    if (id === 1) { add(new THREE.SphereGeometry(0.27, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), M(0xd32f2f)); add(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 14, 1, false, -0.9, 1.8), M(0xb71c1c), 0, 0.01, 0.25); }
    else if (id === 2) { add(new THREE.CylinderGeometry(0.17, 0.17, 0.32, 16), M(0x15151c), 0, 0.16); add(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 18), M(0x15151c)); add(new THREE.CylinderGeometry(0.175, 0.175, 0.06, 16), M(0xc62828), 0, 0.06); }
    else if (id === 3) { add(new THREE.CylinderGeometry(0.2, 0.17, 0.14, 12, 1, true), M(0xffc107, 0x553a00), 0, 0.07); for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; add(new THREE.ConeGeometry(0.05, 0.14, 6), M(0xffc107, 0x553a00), Math.sin(a) * 0.19, 0.2, Math.cos(a) * 0.19); } }
    else if (id === 4) { add(new THREE.ConeGeometry(0.17, 0.4, 14), M(0x8e24aa), 0, 0.2); add(new THREE.SphereGeometry(0.05, 8, 8), M(0xffeb3b), 0, 0.42); }
    else if (id === 5) { add(new THREE.SphereGeometry(0.22, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), M(0x1e88e5)); const pr = new THREE.Group(); pr.position.y = 0.25; pr.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.012, 0.06), M(0xeeeeee)), new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.012, 0.5), M(0xeeeeee))); h.add(pr); h.userData.spin = pr; }
    else if (id === 6) { add(new THREE.CylinderGeometry(0.4, 0.4, 0.02, 20), M(0x8d5a2b)); add(new THREE.SphereGeometry(0.2, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), M(0x8d5a2b), 0, 0.01); }
    else if (id === 7) { add(new THREE.ConeGeometry(0.06, 0.3, 8), M(0xf3e9d2), -0.18, 0.12, 0, 0, 0.5); add(new THREE.ConeGeometry(0.06, 0.3, 8), M(0xf3e9d2), 0.18, 0.12, 0, 0, -0.5); }
    else if (id === 8) { add(new THREE.TorusGeometry(0.2, 0.025, 8, 24), new THREE.MeshBasicMaterial({ color: 0xfff176 }), 0, 0.22, 0, Math.PI / 2); }
    g.add(h); g.userData.hat = h;
  }
  makePet(id, colorHex) {
    if (!id) return null; const g = new THREE.Group(); const L = (c, e) => new THREE.MeshLambertMaterial({ color: c, emissive: e || 0 });
    const col = new THREE.Color(colorHex); const B = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
    if (id === 1) { B(new THREE.SphereGeometry(0.13, 14, 12), new THREE.MeshBasicMaterial({ color: col.clone().lerp(new THREE.Color(0xffffff), 0.5) })); }
    else if (id === 2) { B(new THREE.BoxGeometry(0.22, 0.1, 0.22), L(0x90a4ae)); B(new THREE.CylinderGeometry(0.07, 0.07, 0.015, 10), L(0x37474f), 0.14, 0.07, 0.14); B(new THREE.CylinderGeometry(0.07, 0.07, 0.015, 10), L(0x37474f), -0.14, 0.07, -0.14); B(new THREE.SphereGeometry(0.035, 8, 8), new THREE.MeshBasicMaterial({ color: 0xff5252 }), 0, 0, 0.12); }
    else if (id === 3) { const b = B(new THREE.SphereGeometry(0.14, 12, 10), L(0x66bb6a)); b.scale.set(1.2, 0.8, 1.2); B(new THREE.SphereGeometry(0.03, 6, 6), new THREE.MeshBasicMaterial({ color: 0x111111 }), -0.05, 0.03, 0.12); B(new THREE.SphereGeometry(0.03, 6, 6), new THREE.MeshBasicMaterial({ color: 0x111111 }), 0.05, 0.03, 0.12); }
    else if (id === 4) { B(new THREE.BoxGeometry(0.18, 0.16, 0.14), L(0xb0bec5)); B(new THREE.BoxGeometry(0.12, 0.09, 0.1), L(0xcfd8dc), 0, 0.14, 0); B(new THREE.SphereGeometry(0.02, 6, 6), new THREE.MeshBasicMaterial({ color: 0x4fc3f7 }), -0.03, 0.15, 0.06); B(new THREE.SphereGeometry(0.02, 6, 6), new THREE.MeshBasicMaterial({ color: 0x4fc3f7 }), 0.03, 0.15, 0.06); }
    else if (id === 5) { B(new THREE.OctahedronGeometry(0.14), new THREE.MeshBasicMaterial({ color: 0xffe066 })); }
    g.userData.id = id; return g;
  }

  // ---------- doors ----------
  buildDoors(doors) {
    if (this.ship) { this.ship.buildDoors(doors); for (const [id, m] of this.ship.doorMeshes) this.doorMeshes.set(id, m); return; }
    const mat = new THREE.MeshLambertMaterial({ color: 0xb71c1c, emissive: 0x330000, transparent: true, opacity: 0.88, side: THREE.DoubleSide });
    for (const d of doors) { const m = new THREE.Mesh(new THREE.BoxGeometry(d.rect[2] * 2, 1.5, d.rect[3] * 2), mat); m.position.set(d.rect[0], -0.8, d.rect[1]); m.visible = false; m.userData.t = 0; m.userData.closed = false; this.scene.add(m); this.doorMeshes.set(d.id, m); }
  }
  setDoors(closed) { const set = new Set(closed); for (const [id, m] of this.doorMeshes) { m.userData.closed = set.has(id); if (m.userData.closed) m.visible = true; } }
  addConsole(pos, color, kind) {
    if (this.ship) return kind === 'cams' ? this.ship.addSpyglass(pos) : this.ship.addMapStand(pos);
    const g = new THREE.Group(); g.position.set(pos[0], 0, pos[1]);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.5), new THREE.MeshLambertMaterial({ color: 0x37414f })); base.position.y = 0.35;
    const scr = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.45, 0.05), new THREE.MeshBasicMaterial({ color })); scr.position.set(0, 0.95, 0.1); scr.rotation.x = -0.3;
    g.add(base, scr); this.props.add(g);
  }

  // ---------- effects ----------
  burst(x, z, colorHex, n = 26) {
    const [bx, by, bz] = this.toWorld(x, z); x = bx; z = bz;
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.06 + Math.random() * 0.05, 6, 6), new THREE.MeshBasicMaterial({ color: i % 3 ? colorHex : 0xff2a2a, transparent: true, fog: false }));
      m.position.set(x, by + 0.5, z); const a = Math.random() * 6.28, s = 1.5 + Math.random() * 3;
      m.userData = { floor: by, vx: Math.cos(a) * s, vy: 2 + Math.random() * 3, vz: Math.sin(a) * s, life: 0.7 + Math.random() * 0.3 }; this.scene.add(m); this.fx.push(m);
    }
    this.shake = Math.max(this.shake, 0.35);
  }
  updateFx(dt, t) {
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const m = this.fx[i], u = m.userData; u.life -= dt; u.vy -= 9 * dt;
      m.position.x += u.vx * dt; m.position.y = Math.max((u.floor || 0) + 0.05, m.position.y + u.vy * dt); m.position.z += u.vz * dt; m.material.opacity = Math.max(0, u.life * 1.5);
      if (u.life <= 0) { this.scene.remove(m); m.material.dispose(); m.geometry.dispose(); this.fx.splice(i, 1); }
    }
    for (const [, d] of this.doorMeshes) {
      const u = d.userData, goal = u.closed ? 1 : 0; u.t += (goal - u.t) * Math.min(1, dt * 9);
      d.position.y = (u.y0 ?? -0.8) + (u.rise ?? 1.55) * u.t; if (!u.closed && u.t < 0.02) d.visible = false;
    }
  }

  // ---------- security camera feeds ----------
  renderCams(rects, cams) {
    if (this.ship) this.ship.setRoofsVisible(false);
    const keepL = this.activeLvl, keepLobby = this.lobbyView; const r = this.r, fog = this.scene.fog, n = fog.near, f = fog.far; fog.near = 1e4; fog.far = 2e4;
    const H = r.domElement.clientHeight; r.setScissorTest(true); r.autoClear = true;
    r.setClearColor(0x000000, 1); r.setViewport(0, 0, r.domElement.clientWidth, H); r.setScissor(0, 0, r.domElement.clientWidth, H); r.clear();
    if (!this.feedCam) this.feedCam = new THREE.PerspectiveCamera(55, 1, 0.1, 200);
    rects.forEach((rc, i) => {
      if (!cams[i]) return; const [px, pz] = cams[i].pos;
      this.feedCam.aspect = rc.width / rc.height; this.feedCam.updateProjectionMatrix();
      const [wx, wy, wz] = this.toWorld(px, pz); if (this.ship) this.setActive(this.lvlOf(pz), false);
      this.feedCam.position.set(wx, wy + 9.5, wz + 4.5); this.feedCam.lookAt(wx, wy, wz);
      const y = H - rc.bottom; r.setViewport(rc.left, y, rc.width, rc.height); r.setScissor(rc.left, y, rc.width, rc.height); r.render(this.scene, this.feedCam);
    });
    r.setScissorTest(false); r.setViewport(0, 0, r.domElement.clientWidth, H); fog.near = n; fog.far = f; if (this.ship) { this.setActive(keepL, keepLobby); this.ship.setRoofsVisible(true); }
  }
  render() { this.r.render(this.scene, this.cam); }
}
