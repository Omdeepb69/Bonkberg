// WebSocket client with reconnect + server clock offset.
import type { ClientMsg, ServerMsg } from '../shared/protocol';

type Handler = (m: ServerMsg) => void;

/** What the game needs from a connection (a real server, or the in-page LocalNet for offline play). */
export interface NetLike {
  connected: boolean;
  onOpen: () => void;
  onStatus: (ok: boolean) => void;
  onReplaced: () => void;
  connect(): void;
  send(m: ClientMsg): void;
  on(h: Handler): void;
  serverNow(): number;
}

/** Game server URL: VITE_SERVER_URL at build time (e.g. wss://bonkberg.onrender.com/ws), else this host's /ws. */
export function serverUrl(): string {
  const env = import.meta.env.VITE_SERVER_URL;
  if (env) return env;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws`;
}

export class Net implements NetLike {
  private ws: WebSocket | null = null;
  private handlers: Handler[] = [];
  private queue: ClientMsg[] = [];
  private retry = 0;
  private pingTimer = 0;
  offset = 0; // serverNow - clientNow
  private bestRtt = Infinity;
  connected = false;
  onOpen: () => void = () => {};
  onStatus: (ok: boolean) => void = () => {};
  onReplaced: () => void = () => {};
  private lastPong = 0;

  connect(): void {
    const ws = new WebSocket(serverUrl());
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true;
      this.retry = 0;
      this.bestRtt = Infinity;
      this.onStatus(true);
      this.onOpen();
      for (const m of this.queue) ws.send(JSON.stringify(m));
      this.queue = [];
      this.lastPong = performance.now();
      this.ping();
      clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => this.ping(), 4000);
    };
    ws.onmessage = (ev) => {
      let m: ServerMsg;
      try { m = JSON.parse(ev.data); } catch { return; }
      this.lastPong = performance.now();
      if (m.t === 'pong') {
        const now = performance.now();
        const rtt = now - m.c;
        if (rtt < this.bestRtt * 1.5) {
          if (rtt < this.bestRtt) this.bestRtt = rtt;
          this.offset = m.now + rtt / 2 - (performance.timeOrigin + now);
        }
        return;
      }
      if ('now' in m && this.bestRtt === Infinity) this.offset = m.now - Date.now();
      for (const h of this.handlers) h(m);
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      if (ev.code === 4000) { // this seat was opened in another tab: stop here
        this.connected = false;
        clearInterval(this.pingTimer);
        this.ws = null;
        this.onReplaced();
        return;
      }
      this.dropped();
    };
    ws.onerror = () => { /* close follows */ };
  }

  private ping(): void {
    // a half-open socket (phone left Wi-Fi) never fires close: give up on it and reconnect
    if (this.ws && this.ws.readyState === 1 && performance.now() - this.lastPong > 10000) {
      const old = this.ws;
      old.onclose = null;
      try { old.close(); } catch { /* already gone */ }
      this.dropped();
      return;
    }
    this.send({ t: 'ping', c: performance.now() });
  }

  private dropped(): void {
    this.ws = null;
    this.connected = false;
    this.onStatus(false);
    clearInterval(this.pingTimer);
    const wait = Math.min(4000, 300 * 2 ** this.retry++);
    setTimeout(() => this.connect(), wait);
  }

  /** Server time in ms, estimated. */
  serverNow(): number {
    return Date.now() + this.offset;
  }

  send(m: ClientMsg): void {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m));
    else if (m.t === 'create' || m.t === 'quick' || m.t === 'join') this.queue = [m]; // only the latest room request; aims go stale
    else if (m.t === 'leave') this.queue = [m];
  }

  on(h: Handler): void {
    this.handlers.push(h);
  }
}
