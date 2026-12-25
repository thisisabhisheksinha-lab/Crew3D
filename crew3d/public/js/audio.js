// All game sounds are synthesised with WebAudio - no audio files, nothing copyrighted.
export class Sfx {
  constructor() { this.ctx = null; this.on = true; this.master = null; this.sirenTimer = null; this.lastStep = 0; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = this.ctx.createGain(); this.master.gain.value = 0.5 * (this.vol ?? 1); this.master.connect(this.ctx.destination);
  }
  toggle() { this.on = !this.on; if (this.master) this.master.gain.value = this.on ? 0.5 * (this.vol ?? 1) : 0; return this.on; }
  setVol(v) { this.vol = v; if (this.master && this.on) this.master.gain.value = 0.5 * v; }
  tone(f, dur, type = 'sine', vol = 0.3, slideTo = null, delay = 0) {
    if (!this.ctx) return; const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }
  noise(dur, vol = 0.3, freq = 1000, q = 1, delay = 0) {
    if (!this.ctx) return; const t = this.ctx.currentTime + delay;
    const buf = this.ctx.createBuffer(1, Math.max(1, this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = this.ctx.createBufferSource(); s.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master); s.start(t);
  }
  click() { this.tone(700, 0.06, 'square', 0.12); }
  wrong() { this.tone(160, 0.25, 'sawtooth', 0.2); }
  good() { this.tone(660, 0.1, 'triangle', 0.2); this.tone(990, 0.14, 'triangle', 0.2, null, 0.09); }
  done() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.25, null, i * 0.08)); }
  kill() { this.noise(0.25, 0.7, 500, 0.7); this.tone(140, 0.35, 'sine', 0.6, 45); this.tone(900, 0.08, 'square', 0.15, 200); }
  vent() { this.noise(0.35, 0.35, 380, 4); this.tone(220, 0.3, 'square', 0.1, 120); }
  door() { this.noise(0.25, 0.5, 180, 1.2); this.tone(90, 0.3, 'square', 0.35, 50); }
  meeting() { for (let i = 0; i < 6; i++) { this.tone(880, 0.16, 'square', 0.22, null, i * 0.28); this.tone(660, 0.16, 'square', 0.22, null, i * 0.28 + 0.14); } }
  report() { this.tone(300, 0.5, 'sawtooth', 0.3, 900); this.tone(300, 0.5, 'sawtooth', 0.3, 900, 0.5); }
  eject() { this.tone(500, 1.4, 'sine', 0.35, 60); this.noise(1.2, 0.25, 800, 0.8); }
  vote() { this.tone(520, 0.07, 'square', 0.15); this.tone(780, 0.09, 'square', 0.15, null, 0.07); }
  sabotage() { this.startSiren(2200); }
  startSiren(ms = 2500) {
    this.stopSiren(); if (!this.ctx) return;
    const once = () => { this.tone(520, 0.45, 'sawtooth', 0.22, 880); this.tone(880, 0.45, 'sawtooth', 0.22, 520, 0.45); };
    once(); this.sirenTimer = setInterval(once, 900);
    if (ms) this.sirenStop = setTimeout(() => this.stopSiren(), ms);
  }
  stopSiren() { clearInterval(this.sirenTimer); clearTimeout(this.sirenStop); this.sirenTimer = null; }
  step(now) { if (now - this.lastStep > 0.3) { this.lastStep = now; this.noise(0.05, 0.08, 250 + Math.random() * 120, 2); } }
  win() { [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.3, null, i * 0.12)); }
  lose() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.4, 'sawtooth', 0.22, null, i * 0.2)); }
  role() { this.tone(110, 1.2, 'sawtooth', 0.25, 70); this.noise(0.9, 0.18, 300, 1); }
}
