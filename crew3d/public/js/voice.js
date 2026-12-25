// WebRTC mesh voice chat. Signalling is relayed by the game server; audio is peer-to-peer.
// Per-player volume is controlled from game rules (proximity / meeting / ghost) via setGain().
export class Voice {
  constructor(net, sfx) {
    this.net = net; this.sfx = sfx; this.peers = new Map(); this.stream = null; this.muted = false;
    this.iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
    this.micOk = false; this.speaking = new Map(); this.ctx = null;
    net.on('rtc', (m) => this.onSignal(m.from, m.data));
    net.on('left', (m) => this.drop(m.id));
    net.on('peerback', (m) => this.drop(m.id));
  }
  start() { if (!this.ready) this.ready = this._start(); return this.ready; }
  async _start() {
    try { const r = await fetch('/api/ice'); const j = await r.json(); if (j.iceServers) this.iceServers = j.iceServers; } catch {}
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      this.micOk = true;
    } catch { this.micOk = false; }
    this.ctx = this.sfx.ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (this.micOk) this.watch(0, this.stream);
    setInterval(() => this.poll(), 120);
    return this.micOk;
  }
  setMuted(m) { this.muted = m; if (this.stream) this.stream.getAudioTracks().forEach((t) => { t.enabled = !m; }); }
  watch(id, stream) {
    const an = this.ctx.createAnalyser(); an.fftSize = 512;
    this.ctx.createMediaStreamSource(stream).connect(an);
    this.speaking.set(id, { an, buf: new Uint8Array(an.fftSize), lvl: 0 });
  }
  poll() {
    for (const s of this.speaking.values()) {
      s.an.getByteTimeDomainData(s.buf); let m = 0;
      for (let i = 0; i < s.buf.length; i++) m = Math.max(m, Math.abs(s.buf[i] - 128));
      s.lvl = m / 128;
    }
  }
  isSpeaking(id) { const s = this.speaking.get(id); return !!s && s.lvl > 0.07 && (id !== 0 || !this.muted); }
  // initiator = the player who just joined; they call everyone already in the room
  connectTo(id) { this.start().then(() => this.makePeer(id, true)); }
  makePeer(id, initiator) {
    if (this.peers.has(id)) return this.peers.get(id);
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const peer = { pc, gain: null, audio: null, id, pending: [], remoteSet: false };
    this.peers.set(id, peer);
    if (this.stream) this.stream.getAudioTracks().forEach((t) => pc.addTrack(t, this.stream));
    else pc.addTransceiver('audio', { direction: 'recvonly' });
    pc.onicecandidate = (e) => { if (e.candidate) this.net.send({ t: 'rtc', to: id, data: { ice: e.candidate } }); };
    pc.ontrack = (e) => {
      const stream = e.streams[0] || new MediaStream([e.track]);
      const a = new Audio(); a.srcObject = stream; a.muted = true; a.play().catch(() => {}); peer.audio = a; // keeps the stream flowing in Chrome
      const src = this.ctx.createMediaStreamSource(stream); const g = this.ctx.createGain(); g.gain.value = 0;
      src.connect(g).connect(this.ctx.destination); peer.gain = g;
      this.watch(id, stream);
    };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'disconnected') { clearTimeout(peer.dt); peer.dt = setTimeout(() => { if (pc.connectionState === 'disconnected') { try { pc.restartIce(); } catch {} } }, 3000); }
      if (st === 'failed') { this.drop(id); if (this.onFail) this.onFail(id); }
      if (st === 'closed') this.drop(id);
    };
    if (initiator) {
      pc.createOffer().then((o) => pc.setLocalDescription(o)).then(() => this.net.send({ t: 'rtc', to: id, data: { sdp: pc.localDescription } })).catch(() => {});
    }
    return peer;
  }
  async onSignal(from, data) {
    await this.start();
    let peer = this.peers.get(from);
    try {
      if (data.sdp) {
        if (data.sdp.type === 'offer') {
          peer = peer || this.makePeer(from, false);
          await peer.pc.setRemoteDescription(data.sdp); peer.remoteSet = true;
          for (const c of peer.pending) await peer.pc.addIceCandidate(c).catch(() => {}); peer.pending = [];
          const ans = await peer.pc.createAnswer(); await peer.pc.setLocalDescription(ans);
          this.net.send({ t: 'rtc', to: from, data: { sdp: peer.pc.localDescription } });
        } else if (peer) {
          await peer.pc.setRemoteDescription(data.sdp); peer.remoteSet = true;
          for (const c of peer.pending) await peer.pc.addIceCandidate(c).catch(() => {}); peer.pending = [];
        }
      } else if (data.ice) {
        peer = peer || this.makePeer(from, false);
        if (peer.remoteSet) await peer.pc.addIceCandidate(data.ice).catch(() => {}); else peer.pending.push(data.ice);
      }
    } catch (e) { console.warn('rtc', e); }
  }
  setGain(id, v) { const p = this.peers.get(id); if (p && p.gain) p.gain.gain.value = v; }
  resetAll() { for (const id of [...this.peers.keys()]) this.drop(id); }
  drop(id) { const p = this.peers.get(id); if (!p) return; try { p.pc.close(); } catch {} this.peers.delete(id); this.speaking.delete(id); }
}
