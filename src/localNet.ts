// Offline play: the authoritative Room runs inside the page and talks to the client through an
// in-memory socket. Used by the static (GitHub Pages) build when no game server is configured.
// Same rules, physics and bots as online; only friends-over-the-internet needs the real server.
import { Room, type SeatSocket } from '../server/room';
import type { ClientMsg, ServerMsg } from '../shared/protocol';
import type { NetLike } from './net';

class PageSocket implements SeatSocket {
  readyState = 1;
  constructor(private deliver: (m: ServerMsg) => void, private closed: (code?: number) => void) {}
  send(data: string): void {
    const m = JSON.parse(data) as ServerMsg;
    queueMicrotask(() => this.deliver(m)); // async like a network, never re-entrant
  }
  close(code?: number): void { this.readyState = 3; this.closed(code); }
  terminate(): void { this.close(); }
}

export class LocalNet implements NetLike {
  connected = false;
  onOpen: () => void = () => {};
  onStatus: (ok: boolean) => void = () => {};
  onReplaced: () => void = () => {};
  private handlers: ((m: ServerMsg) => void)[] = [];
  private room: Room | null = null;
  private sock: PageSocket = this.newSocket();

  private newSocket(): PageSocket {
    return new PageSocket((m) => { for (const h of this.handlers) h(m); }, () => {});
  }

  connect(): void {
    this.connected = true;
    setInterval(() => {
      if (this.room) this.room.touch(this.sock);
      if (this.room && !this.room.tick(Date.now())) { this.room.destroy(); this.room = null; }
    }, 1000);
    setTimeout(() => { this.onStatus(true); this.onOpen(); }, 0);
  }

  private emit(m: ServerMsg): void { queueMicrotask(() => { for (const h of this.handlers) h(m); }); }

  private welcome(room: Room, seat: { seat: number; token: string }): void {
    this.emit({ t: 'welcome', seat: seat.seat, token: seat.token, code: room.code, now: Date.now() });
    room.broadcast();
  }

  send(m: ClientMsg): void {
    switch (m.t) {
      case 'ping':
        this.emit({ t: 'pong', c: m.c, now: Date.now() });
        return;
      case 'quick':
      case 'create': {
        if (this.room) { this.room.leave(this.sock); this.room.destroy(); }
        this.sock = this.newSocket();
        const room = new Room('BOTS');
        this.room = room;
        const s = room.addHuman(String((m as { name?: string }).name ?? '').trim(), this.sock);
        if (s) this.welcome(room, s);
        return;
      }
      case 'join':
      case 'hello':
        // nobody else can be in an in-page room; a stale link or session just goes home
        this.emit({ t: 'error', msg: 'no-room' });
        return;
      case 'leave':
        if (this.room) { this.room.leave(this.sock); this.room.destroy(); this.room = null; }
        return;
      default:
        this.room?.handle(this.sock, m);
    }
  }

  on(h: (m: ServerMsg) => void): void { this.handlers.push(h); }
  serverNow(): number { return Date.now(); }
}
