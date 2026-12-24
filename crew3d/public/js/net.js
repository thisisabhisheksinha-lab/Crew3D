// Thin WebSocket wrapper with typed message handlers.
export class Net {
  constructor() { this.h = {}; this.ws = null; this.onclose = null; }
  connect() {
    return new Promise((resolve, reject) => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const old = this.ws; this.ws = null; if (old) { try { old.close(); } catch {} }
      const ws = this.ws = new WebSocket(`${proto}://${location.host}/ws`);
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error('Could not reach the game server.'));
      ws.onclose = () => { if (this.ws === ws && this.onclose) this.onclose(); };
      ws.onmessage = (ev) => {
        let d; try { d = JSON.parse(ev.data); } catch { return; }
        const fns = this.h[d.t]; if (fns) for (const f of fns) f(d);
      };
    });
  }
  on(t, fn) { (this.h[t] ||= []).push(fn); }
  send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
}
