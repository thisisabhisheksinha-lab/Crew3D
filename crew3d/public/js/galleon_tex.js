// Procedural canvas textures for the Pirate Galleon (no image files needed).
import * as THREE from 'three';

let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export function toTex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
const hsl = (h, s, l, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;

// Wooden planks. Rows run along +u. `vertical` swaps the direction. tone: [hue, sat, light]
export function plankCanvas(tone = [28, 38, 30], { vertical = false, rows = 8, size = 256, wear = 0.5, seam = 0.55 } = {}) {
  const c = mk(size, size), x = c.getContext('2d'); const rh = size / rows;
  x.fillStyle = hsl(tone[0], tone[1], tone[2] * 0.6); x.fillRect(0, 0, size, size);
  for (let r = 0; r < rows; r++) {
    const y0 = r * rh; let px = -rnd() * size * 0.5;
    while (px < size) {
      const len = size * (0.45 + rnd() * 0.5), lj = (rnd() - 0.5) * 9, hj = (rnd() - 0.5) * 7;
      const x0 = Math.max(0, px), x1 = Math.min(size, px + len);
      const g = x.createLinearGradient(0, y0, 0, y0 + rh);
      g.addColorStop(0, hsl(tone[0] + hj, tone[1], tone[2] + lj + 3)); g.addColorStop(1, hsl(tone[0] + hj, tone[1], tone[2] + lj - 3));
      x.fillStyle = g; x.fillRect(x0, y0, x1 - x0, rh);
      // grain
      for (let k = 0; k < 9; k++) {
        const gy = y0 + 2 + rnd() * (rh - 4); x.strokeStyle = hsl(tone[0], tone[1], tone[2] * (0.45 + rnd() * 0.3), 0.14 + wear * 0.2); x.lineWidth = 0.6 + rnd() * 0.9; x.beginPath();
        x.moveTo(x0, gy); const amp = rnd() * 1.6, ph = rnd() * 6; for (let t = x0; t <= x1; t += 8) x.lineTo(t, gy + Math.sin(t * 0.05 + ph) * amp); x.stroke();
      }
      // knot
      if (rnd() < 0.18) { const kx = x0 + rnd() * (x1 - x0), ky = y0 + rh * 0.5; x.fillStyle = hsl(tone[0], tone[1], tone[2] * 0.45, 0.6); x.beginPath(); x.ellipse(kx, ky, 3 + rnd() * 3, 2 + rnd() * 1.5, 0, 0, 7); x.fill(); }
      // butt joint + nails
      x.fillStyle = hsl(tone[0], 30, 6, 0.85); x.fillRect(x1 - 1, y0, 2, rh);
      x.fillStyle = hsl(40, 10, 12, 0.9); for (const nx of [x1 - 5, x0 + 5]) for (const ny of [y0 + 5, y0 + rh - 5]) if (nx > 2 && nx < size - 2) { x.beginPath(); x.arc(nx, ny, 1.2, 0, 7); x.fill(); }
      px += len;
    }
    x.fillStyle = hsl(tone[0], 35, 5, seam); x.fillRect(0, y0 + rh - 1.5, size, 1.5);
  }
  // dirt / wear
  for (let i = 0; i < 160 * wear; i++) { x.fillStyle = `rgba(0,0,0,${0.02 + rnd() * 0.05})`; x.beginPath(); x.ellipse(rnd() * size, rnd() * size, 4 + rnd() * 22, 2 + rnd() * 8, 0, 0, 7); x.fill(); }
  if (!vertical) return c;
  const v = mk(size, size), vx = v.getContext('2d'); vx.translate(size, 0); vx.rotate(Math.PI / 2); vx.drawImage(c, 0, 0); return v;
}

export function sailCanvas() {
  const c = mk(512, 512), x = c.getContext('2d');
  x.fillStyle = '#15151b'; x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(${40 + rnd() * 30},${40 + rnd() * 30},${48 + rnd() * 30},${0.05 + rnd() * 0.08})`; x.fillRect(rnd() * 512, rnd() * 512, 1 + rnd() * 22, 1); }
  for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(0,0,0,${0.06 + rnd() * 0.08})`; x.fillRect(rnd() * 512, rnd() * 512, 1, 1 + rnd() * 18); }
  for (let s = 0; s < 8; s++) {                           // cloth panels
    const y = s * 64; x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(0, y, 512, 2); x.fillStyle = 'rgba(70,70,84,.28)'; x.fillRect(0, y + 2, 512, 1);
    x.strokeStyle = 'rgba(95,90,80,.35)'; x.setLineDash([5, 4]); x.beginPath(); x.moveTo(0, y + 5); x.lineTo(512, y + 5); x.stroke(); x.setLineDash([]);
  }
  for (let i = 0; i < 26; i++) { x.fillStyle = `rgba(70,60,45,${0.05 + rnd() * 0.07})`; x.beginPath(); x.ellipse(rnd() * 512, rnd() * 512, 10 + rnd() * 50, 6 + rnd() * 24, 0, 0, 7); x.fill(); }
  for (let i = 0; i < 7; i++) {                           // stitched patches
    const px = rnd() * 440 + 20, py = rnd() * 440 + 20, pw = 36 + rnd() * 40, ph = 30 + rnd() * 36; x.fillStyle = 'rgba(58,56,66,.55)'; x.fillRect(px, py, pw, ph);
    x.strokeStyle = 'rgba(140,130,110,.55)'; x.setLineDash([3, 3]); x.strokeRect(px + 2, py + 2, pw - 4, ph - 4); x.setLineDash([]);
  }
  const g = x.createLinearGradient(0, 0, 0, 512); g.addColorStop(0, 'rgba(0,0,0,.0)'); g.addColorStop(1, 'rgba(0,0,0,.28)'); x.fillStyle = g; x.fillRect(0, 0, 512, 512);
  return c;
}

export function flagCanvas() {
  const c = mk(256, 170), x = c.getContext('2d'); x.fillStyle = '#0b0b0e'; x.fillRect(0, 0, 256, 170);
  for (let i = 0; i < 500; i++) { x.fillStyle = `rgba(255,255,255,${rnd() * 0.04})`; x.fillRect(rnd() * 256, rnd() * 170, 2, 1); }
  x.fillStyle = '#eee9dc'; x.strokeStyle = '#eee9dc'; x.lineCap = 'round';
  x.lineWidth = 13; for (const s of [-1, 1]) { x.beginPath(); x.moveTo(128 - s * 56, 40); x.lineTo(128 + s * 56, 140); x.stroke(); }   // bones
  for (const s of [-1, 1]) for (const yy of [38, 142]) for (const dx of [-7, 7]) { x.beginPath(); x.arc(128 - s * 56 * (yy < 100 ? 1 : -1) + dx, yy, 8, 0, 7); x.fill(); }
  x.beginPath(); x.ellipse(128, 78, 36, 33, 0, 0, 7); x.fill(); x.fillRect(110, 96, 36, 24);                                          // skull + jaw
  x.fillStyle = '#0b0b0e'; for (const s of [-1, 1]) { x.beginPath(); x.ellipse(128 + s * 14, 76, 10, 12, 0, 0, 7); x.fill(); }
  x.beginPath(); x.moveTo(128, 88); x.lineTo(122, 102); x.lineTo(134, 102); x.fill();
  x.fillRect(116, 108, 2, 12); x.fillRect(124, 108, 2, 12); x.fillRect(132, 108, 2, 12); x.fillRect(140, 108, 2, 12);
  return c;
}

export function barrelCanvas(tone = [27, 45, 30]) {
  const c = mk(256, 256), x = c.getContext('2d');
  for (let i = 0; i < 14; i++) { const l = tone[2] + (rnd() - 0.5) * 9; x.fillStyle = hsl(tone[0], tone[1], l); x.fillRect(i * 256 / 14, 0, 256 / 14 + 1, 256); x.fillStyle = 'rgba(0,0,0,.5)'; x.fillRect(i * 256 / 14, 0, 1.6, 256);
    for (let k = 0; k < 5; k++) { x.strokeStyle = `rgba(0,0,0,${0.1 + rnd() * 0.12})`; x.lineWidth = 1; const gx = i * 256 / 14 + 2 + rnd() * 14; x.beginPath(); x.moveTo(gx, 0); x.lineTo(gx + (rnd() - .5) * 3, 256); x.stroke(); } }
  for (const y of [38, 218]) { x.fillStyle = '#2b2d33'; x.fillRect(0, y, 256, 14); x.fillStyle = 'rgba(255,255,255,.12)'; x.fillRect(0, y, 256, 2); }
  return c;
}

export function crateCanvas() {
  const c = mk(256, 256), x = c.getContext('2d'); x.drawImage(plankCanvas([32, 40, 44], { rows: 6, wear: 0.6 }), 0, 0);
  x.fillStyle = 'rgba(30,20,10,.92)'; x.fillRect(0, 0, 256, 18); x.fillRect(0, 238, 256, 18); x.fillRect(0, 0, 18, 256); x.fillRect(238, 0, 18, 256);
  x.strokeStyle = 'rgba(30,20,10,.92)'; x.lineWidth = 16; x.beginPath(); x.moveTo(10, 10); x.lineTo(246, 246); x.moveTo(246, 10); x.lineTo(10, 246); x.stroke();
  x.fillStyle = '#9aa0a8'; for (const [a, b] of [[9, 9], [247, 9], [9, 247], [247, 247], [128, 128]]) { x.beginPath(); x.arc(a, b, 2.6, 0, 7); x.fill(); }
  return c;
}

export function parchmentCanvas() {
  const c = mk(256, 256), x = c.getContext('2d'); const g = x.createRadialGradient(128, 128, 20, 128, 128, 190); g.addColorStop(0, '#e7d3a1'); g.addColorStop(1, '#b08c52'); x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(90,60,20,${0.04 + rnd() * 0.07})`; x.beginPath(); x.arc(rnd() * 256, rnd() * 256, 3 + rnd() * 20, 0, 7); x.fill(); }
  x.strokeStyle = '#5b3a17'; x.lineWidth = 2; x.beginPath(); x.moveTo(54, 150); x.bezierCurveTo(60, 80, 120, 70, 150, 100); x.bezierCurveTo(190, 120, 200, 170, 150, 190); x.bezierCurveTo(110, 205, 60, 195, 54, 150); x.stroke();
  x.setLineDash([5, 4]); x.beginPath(); x.moveTo(30, 220); x.bezierCurveTo(80, 160, 120, 210, 170, 140); x.stroke(); x.setLineDash([]);
  x.strokeStyle = '#a01a1a'; x.lineWidth = 4; x.beginPath(); x.moveTo(160, 130); x.lineTo(178, 148); x.moveTo(178, 130); x.lineTo(160, 148); x.stroke();
  x.strokeStyle = '#5b3a17'; x.lineWidth = 1.5; x.beginPath(); x.arc(212, 44, 18, 0, 7); x.moveTo(212, 22); x.lineTo(212, 66); x.moveTo(190, 44); x.lineTo(234, 44); x.stroke();
  return c;
}

// tileable ripple normal map for the sea
export function seaNormalCanvas() {
  const N = 256, h = new Float32Array(N * N); const waves = [];
  for (let i = 0; i < 9; i++) waves.push({ kx: Math.round((rnd() - 0.5) * 10) || 2, ky: Math.round((rnd() - 0.5) * 10) || 3, ph: rnd() * 6.28, a: 0.5 + rnd() });
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let v = 0; for (const w of waves) v += Math.sin(((w.kx * x + w.ky * y) / N) * Math.PI * 2 + w.ph) * w.a; h[y * N + x] = v; }
  const c = mk(N, N), cx = c.getContext('2d'), img = cx.createImageData(N, N); const at = (x, y) => h[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * 0.5, dy = (at(x, y + 1) - at(x, y - 1)) * 0.5; const l = Math.hypot(dx, dy, 1);
    const o = (y * N + x) * 4; img.data[o] = (-dx / l * 0.5 + 0.5) * 255; img.data[o + 1] = (-dy / l * 0.5 + 0.5) * 255; img.data[o + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[o + 3] = 255;
  }
  cx.putImageData(img, 0, 0); return c;
}

export function arrowCanvas(up) {
  const c = mk(128, 128), x = c.getContext('2d'); x.translate(64, 64); if (!up) x.scale(1, -1);
  x.fillStyle = 'rgba(255,190,70,.95)'; x.strokeStyle = 'rgba(40,20,0,.9)'; x.lineWidth = 6; x.lineJoin = 'round';
  x.beginPath(); x.moveTo(0, -48); x.lineTo(40, 6); x.lineTo(16, 6); x.lineTo(16, 46); x.lineTo(-16, 46); x.lineTo(-16, 6); x.lineTo(-40, 6); x.closePath(); x.stroke(); x.fill(); return c;
}
export function moonCanvas() {
  const c = mk(256, 256), x = c.getContext('2d'); const g = x.createRadialGradient(128, 128, 10, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,252,235,1)'); g.addColorStop(0.2, 'rgba(255,250,225,1)'); g.addColorStop(0.24, 'rgba(210,225,255,.35)'); g.addColorStop(1, 'rgba(120,150,230,0)'); x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  x.fillStyle = 'rgba(190,190,170,.35)'; for (const [a, b, r] of [[112, 112, 8], [140, 126, 6], [120, 140, 5]]) { x.beginPath(); x.arc(a, b, r, 0, 7); x.fill(); } return c;
}
