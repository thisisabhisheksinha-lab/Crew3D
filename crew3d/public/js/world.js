// Three.js scene: map, characters, markers, camera, fog-of-war.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export class World {
  constructor(canvas) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x02040a);
    this.scene.fog = new THREE.Fog(0x000000, 500, 1000);
    this.cam = new THREE.PerspectiveCamera(55, 1, 0.1, 400);
    this.yaw = 0.0; this.pitch = 0.95; this.dist = 8.5;
    this.camPos = new THREE.Vector3(); this.camInit = false;
    this.scene.add(new THREE.HemisphereLight(0xdfe9ff, 0x556070, 1.15));
    const sun = new THREE.DirectionalLight(0xffffff, 1.0); sun.position.set(30, 60, 20); this.scene.add(sun);
    this.addStars();
    this.markers = new Map();
    this.props = new THREE.Group(); this.scene.add(this.props);
    this.clock = new THREE.Clock();
    this.resize(); addEventListener('resize', () => this.resize());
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
    const mat = new THREE.MeshLambertMaterial({ color: 0x15171c }), bar = new THREE.MeshLambertMaterial({ color: 0x555b66 });
    for (const v of vents) {
      const g = new THREE.Group(); g.position.set(v.pos[0], 0.03, v.pos[1]);
      g.add(new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.06, 1.2), mat));
      for (let i = -2; i <= 2; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.04, 0.05), bar); b.position.set(0, 0.05, i * 0.22); g.add(b); }
      this.props.add(g);
    }
  }
  addButtonProp(pos) {
    const g = new THREE.Group(); g.position.set(pos[0], 0, pos[1]);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 0.12, 20), new THREE.MeshLambertMaterial({ color: 0x444a55 }));
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.32, 0.18, 20), new THREE.MeshLambertMaterial({ color: 0xd62828, emissive: 0x550000 }));
    btn.position.y = 0.14; g.add(base, btn); this.props.add(g);
  }

  // ---------- markers (task / sabotage pillars) ----------
  setMarkers(key, list, color) {
    for (const m of this.markers.get(key) || []) { this.scene.remove(m); }
    const arr = [];
    for (const p of list) {
      const g = new THREE.Group(); g.position.set(p[0], 0, p[1]);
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
    g.userData.parts = parts; g.userData.mats = [body, dark];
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
  }
  setGhost(g, on) {
    g.traverse((o) => { if (o.isMesh && o.material) { o.material.transparent = on; o.material.opacity = on ? 0.45 : 1; } });
  }

  // ---------- camera / fog ----------
  updateCamera(tx, tz, dt) {
    const target = new THREE.Vector3(tx, 0.7, tz);
    const off = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch)).multiplyScalar(this.dist);
    const want = target.clone().add(off);
    if (!this.camInit) { this.camPos.copy(want); this.camInit = true; }
    this.camPos.lerp(want, 1 - Math.exp(-14 * dt));
    this.cam.position.copy(this.camPos); this.cam.lookAt(target);
  }
  setVision(vr) {
    // vr = 0 -> unlimited (ghost / lobby)
    if (!vr) { this.scene.fog.near = 500; this.scene.fog.far = 1000; return; }
    const near = this.dist + vr * 0.45, far = this.dist + vr * 1.05;
    this.scene.fog.near += (near - this.scene.fog.near) * 0.12; this.scene.fog.far += (far - this.scene.fog.far) * 0.12;
  }
  render() { this.r.render(this.scene, this.cam); }
}
