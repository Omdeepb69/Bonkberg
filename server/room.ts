/** What a room needs from a connection: a ws WebSocket on the server, or an in-page socket for offline play. */
export interface SeatSocket {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  terminate(): void;
}
type WebSocket = SeatSocket;
const newToken = (): string => {
  const b = new Uint8Array(12);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
};
import { CRACK_EARLY, CRACK_LATE_ROUND, CRACK_LATE, CRACK_SMALL, CRACK_SMALL_AREA, FISH_MAX, FISH_CHANCE, FISH_SPAWN_R, LIVENESS_MS, GONE_MS,
  FISH_MASS, FISH_R, floeRadiusFor, MATCH_WINS_TO_TAKE, MAX_MATCHES, MAX_PLAYERS, PENGUIN_R, T_MATCH_END, T_PLAN, PLAN_CHOICES, MAX_NAME, QUICK_MIN, QUICK_LOBBY_MS, QUICK_PODIUM_MS,
  T_PLAN_MIN, T_REVEAL,
} from '../shared/constants';
import {
  clipPoly, crackAngle, edgeDistance, makeFloe, onDoomedSide, planCrack, pointInPoly, polyArea, polyCentroid,
  rimPoint, type Crack, type Poly,
} from '../shared/floe';
import { makeRng } from '../shared/rng';
import { simulate, type SealAction, type SimSeal } from '../shared/sim';
import { planPenguin, planSeal, type Personality } from '../shared/bot';
import type {
  Aim, ClientMsg, FishView, Phase, PlayerView, ReplayPayload, ResolvePayload, RoomView, ServerMsg,
} from '../shared/protocol';

const BOT_NAMES = ['Pebble', 'Mochi', 'Biscuit', 'Noodle', 'Pickle', 'Gumdrop', 'Sprout', 'Waffle', 'Dumpling', 'Turnip'];
const PERSONALITIES: Personality[] = ['charger', 'dodger', 'camper'];

interface Seat {
  seat: number;
  name: string;
  color: number;
  bot: boolean;
  pers: Personality;
  token: string;
  ws: WebSocket | null;
  connected: boolean;
  lastSeen: number;
  joinOrder: number;
  wins: number;
  kos: number;
  state: 'penguin' | 'seal' | 'out';
  x: number; y: number;
  sealAng: number;
  heavy: boolean;
  nextHeavy: boolean;
  aim: Aim | null;
  aimAt: number;
  botTimer: NodeJS.Timeout | null;
}

export interface DecisionSample { seat: number; bot: boolean; gap: number }

let joinCounter = 0;
const EMPTY_ROOM_MS = Number((typeof process !== 'undefined' && process.env?.EMPTY_ROOM_MS) || 60000);

export class Room {
  readonly code: string;
  seats: Seat[] = [];
  phase: Phase = 'lobby';
  planMs = T_PLAN;
  /** Quick-play room (see QUICK_*). */
  isPublic = false;
  phaseEndsAt = 0;
  round = 0;
  match = 0;
  floe: Poly = [];
  crack: Crack | null = null;
  lastCrackAng: number | null = null;
  fish: FishView[] = [];
  fishId = 1;
  lastWinner = -1;
  seriesWinner = -1;
  timer: NodeJS.Timeout | null = null;
  rng: () => number;
  emptySince = 0;
  bestKO: { score: number; payload: ReplayPayload } | null = null;
  lastResolve: ResolvePayload | null = null;
  decisionLog: DecisionSample[] = [];
  /** Fast mode for automated tests: shrinks all phase timers. */
  speed = 1;
  onDestroy: () => void = () => {};
  /** Called whenever a new game (series) begins; the server counts them for /live. */
  onSeriesStart: () => void = () => {};

  constructor(code: string, seed = Date.now() & 0xffffffff) {
    this.code = code;
    this.rng = makeRng(seed);
  }

  // ---------- membership ----------
  private freeSeat(): number {
    for (let i = 0; i < MAX_PLAYERS; i++) if (!this.seats.some((s) => s.seat === i)) return i;
    return -1;
  }

  addHuman(name: string, ws: WebSocket): Seat | null {
    if (this.isPublic && this.freeSeat() < 0) this.dropBotForHuman();
    const seat = this.freeSeat();
    if (seat < 0) return null;
    const s = this.makeSeat(seat, name, false);
    s.ws = ws;
    s.connected = true;
    this.seats.push(s);
    this.joinMidGame(s);
    if (this.isPublic) this.publicLobbyTick();
    this.broadcast();
    return s;
  }

  /** Humans in this room, connected or briefly away. */
  humanCount(): number {
    return this.seats.filter((s) => !s.bot).length;
  }

  /** A public room is full: a bot (preferably one already in the water) makes way for a person. */
  private dropBotForHuman(): void {
    const bots = this.seats.filter((s) => s.bot);
    const b = bots.find((x) => x.state !== 'penguin') ?? bots[bots.length - 1];
    if (b) this.removeSeat(b);
  }

  /** Public rooms between games: bots top up to QUICK_MIN (and step aside for people), then a countdown starts the game. */
  private balanceBots(): void {
    while (this.seats.length < QUICK_MIN && this.addBotQuiet()) { /* top up */ }
    while (this.seats.length > QUICK_MIN && this.seats.some((s) => s.bot)) {
      const b = this.seats.filter((s) => s.bot).pop()!;
      this.removeSeat(b);
    }
  }

  private publicLobbyTick(): void {
    if (this.phase !== 'lobby') return;
    this.balanceBots();
    if (!this.timer) {
      this.phaseEndsAt = Date.now() + QUICK_LOBBY_MS / this.speed;
      this.setTimer(QUICK_LOBBY_MS / this.speed, () => this.startSeries());
    }
  }

  addBot(): boolean {
    const ok = this.addBotQuiet();
    if (ok) this.broadcast();
    return ok;
  }

  private addBotQuiet(): boolean {
    const seat = this.freeSeat();
    if (seat < 0) return false;
    const used = new Set(this.seats.map((s) => s.name));
    const name = BOT_NAMES.find((n) => !used.has(n)) ?? `Bot ${seat + 1}`;
    const s = this.makeSeat(seat, name, true);
    s.pers = PERSONALITIES[Math.floor(this.rng() * PERSONALITIES.length)];
    this.seats.push(s);
    this.joinMidGame(s);
    return true;
  }

  removeBot(): void {
    const bots = this.seats.filter((s) => s.bot);
    const b = bots[bots.length - 1];
    if (!b) return;
    this.removeSeat(b);
    this.broadcast();
  }

  private makeSeat(seat: number, name: string, bot: boolean): Seat {
    const usedColors = new Set(this.seats.map((s) => s.color));
    let color = seat;
    for (let c = 0; c < MAX_PLAYERS; c++) if (!usedColors.has(c)) { color = c; break; }
    return {
      seat, name: name.slice(0, MAX_NAME) || 'Penguin', color, bot, pers: 'charger',
      token: newToken(), ws: null, connected: bot, lastSeen: Date.now(), joinOrder: joinCounter++,
      wins: 0, kos: 0, state: 'out', x: 0, y: 0, sealAng: 0, heavy: false, nextHeavy: false, aim: null, aimAt: 0,
      botTimer: null,
    };
  }

  /** Someone joining an in-progress match starts as a seal: nobody spectates. */
  private joinMidGame(s: Seat): void {
    if (this.phase === 'lobby') return;
    s.state = 'seal';
    this.placeSeal(s, this.rng() * Math.PI * 2);
    if (this.phase === 'plan') this.scheduleBot(s);
  }

  private removeSeat(s: Seat): void {
    if (s.botTimer) clearTimeout(s.botTimer);
    this.seats = this.seats.filter((x) => x !== s);
  }

  resume(token: string, ws: WebSocket): Seat | null {
    const s = this.seats.find((x) => x.token === token && !x.bot);
    if (!s) return null;
    if (s.ws && s.ws !== ws) { try { s.ws.close(4000, 'replaced'); } catch { /* ignore */ } }
    s.ws = ws;
    s.connected = true;
    s.lastSeen = Date.now();
    this.broadcast();
    // a late joiner mid-reveal needs the trajectories too
    if ((this.phase === 'reveal' || this.phase === 'resolve') && this.lastResolve) {
      this.send(s, { t: 'reveal', data: this.lastResolve, now: Date.now(), playAt: this.phaseStartedAt + T_REVEAL / this.speed });
    }
    return s;
  }

  disconnect(ws: WebSocket): void {
    let any = false;
    for (const s of this.seats) {
      if (s.ws !== ws) continue;
      // a dropped player keeps their seat for a grace period (reconnect), see tick()
      s.ws = null;
      s.connected = false;
      s.lastSeen = Date.now();
      any = true;
    }
    if (any) { this.broadcast(); this.maybeEndEarly(); }
  }

  /** A second join from a socket already seated here: re-send its welcome instead of adding a seat. */
  rewelcome(ws: WebSocket): void {
    const s = this.seats.find((x) => x.ws === ws);
    if (s) this.send(s, { t: 'welcome', seat: s.seat, token: s.token, code: this.code, now: Date.now() });
  }

  /** Heartbeat from a connected socket. */
  touch(ws: WebSocket): void {
    const s = this.seats.find((x) => x.ws === ws);
    if (s) s.lastSeen = Date.now();
  }

  leave(ws: WebSocket): void {
    const s = this.seats.find((x) => x.ws === ws);
    if (!s) return;
    this.removeSeat(s);
    this.broadcast();
    this.maybeEndEarly();
  }

  get host(): Seat | undefined {
    return this.seats.filter((s) => !s.bot && s.connected).sort((a, b) => a.joinOrder - b.joinOrder)[0];
  }

  humansConnected(): number {
    return this.seats.filter((s) => !s.bot && s.connected).length;
  }

  /** Called every second by the server. Returns false when the room should be destroyed. */
  tick(now: number): boolean {
    // drop long-gone humans from the lobby so seats free up
    // half-open sockets (phone left Wi-Fi without a close) stop pinging: cut them so host can migrate
    for (const s of this.seats) {
      if (!s.bot && s.connected && s.ws && now - s.lastSeen > LIVENESS_MS) {
        const ws = s.ws;
        try { ws.terminate(); } catch { /* already gone */ }
        this.disconnect(ws);
      }
    }
    if (this.phase === 'lobby' || this.phase === 'seriesEnd') {
      for (const s of [...this.seats]) if (!s.bot && !s.connected && now - s.lastSeen > 45000) { this.removeSeat(s); this.broadcast(); }
    }
    if (this.humansConnected() === 0) {
      if (!this.emptySince) this.emptySince = now;
      if (now - this.emptySince > EMPTY_ROOM_MS) return false;
    } else this.emptySince = 0;
    return true;
  }

  destroy(): void {
    if (this.timer) clearTimeout(this.timer);
    for (const s of this.seats) if (s.botTimer) clearTimeout(s.botTimer);
    this.timer = null;
  }

  // ---------- messages ----------
  handle(ws: WebSocket, msg: ClientMsg): void {
    const s = this.seats.find((x) => x.ws === ws);
    if (!s) return;
    s.lastSeen = Date.now();
    switch (msg.t) {
      case 'addBot':
        if (s === this.host && !this.isPublic) this.addBot();
        break;
      case 'removeBot':
        if (s === this.host && !this.isPublic) this.removeBot();
        break;
      case 'settings':
        // host only, and only between series so a round's clock never changes under anyone
        if (s === this.host && !this.isPublic && (this.phase === 'lobby' || this.phase === 'seriesEnd') && PLAN_CHOICES.includes(Number(msg.planMs))) {
          this.planMs = Number(msg.planMs);
          this.broadcast();
        }
        break;
      case 'start':
        if (s === this.host && !this.isPublic && this.phase === 'lobby' && this.seats.length >= 2) this.startSeries();
        break;
      case 'aim':
        this.takeAim(s, msg.kind, msg.x, msg.y, msg.ang);
        break;
      case 'playAgain':
        if (this.phase === 'seriesEnd' && !this.isPublic) this.startSeries();
        break;
      case 'leave':
        this.leave(ws);
        break;
    }
  }

  private takeAim(s: Seat, kind: 'slide' | 'snow' | 'bump', x: number, y: number, ang: number): void {
    if (this.phase !== 'plan' || s.aim) return;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(ang)) return;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    if (s.state === 'penguin') {
      if (kind !== 'slide') return;
    } else if (s.state === 'seal') {
      if (kind === 'slide') return;
    } else return;
    s.aim = { seat: s.seat, kind, x, y, ang };
    s.aimAt = Date.now();
    this.broadcast();
    this.maybeEndEarly();
  }

  private actors(): Seat[] {
    return this.seats.filter((s) => s.state === 'penguin' || s.state === 'seal');
  }

  private maybeEndEarly(): void {
    if (this.phase !== 'plan') return;
    const waiting = this.actors().filter((s) => !s.aim && (s.bot || s.connected));
    if (waiting.length > 0) return;
    const minEnd = this.phaseStartedAt + T_PLAN_MIN / this.speed;
    const at = Math.max(Date.now() + 250 / this.speed, minEnd);
    if (at < this.phaseEndsAt) {
      this.phaseEndsAt = at;
      this.setTimer(at - Date.now(), () => this.resolve());
      this.broadcast();
    }
  }

  // ---------- flow ----------
  phaseStartedAt = 0;

  private setPhase(p: Phase, durMs: number): void {
    this.phase = p;
    this.phaseStartedAt = Date.now();
    this.phaseEndsAt = Date.now() + durMs;
  }

  private setTimer(ms: number, fn: () => void): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      try { fn(); } catch (e) {
        console.error('room flow error', this.code, e);
        // never leave a room stuck mid-phase: abandon this match and start a fresh one
        if (this.phase !== 'lobby' && this.phase !== 'seriesEnd') this.setTimer(1500, () => this.startMatch());
      }
    }, Math.max(0, ms));
  }

  startSeries(): void {
    const now = Date.now();
    for (const s of [...this.seats]) if (!s.bot && !s.connected && now - s.lastSeen > GONE_MS) this.removeSeat(s);
    if (this.isPublic) this.balanceBots();
    this.onSeriesStart();
    for (const s of this.seats) { s.wins = 0; s.kos = 0; }
    this.match = 0;
    this.bestKO = null;
    this.seriesWinner = -1;
    this.decisionLog = [];
    this.pendingGaps = [];
    this.startMatch();
  }

  private startMatch(): void {
    this.match++;
    this.round = 0;
    this.lastWinner = -1;
    // players who left without pressing Leave don't get a frozen penguin on the ice
    const now = Date.now();
    const active = this.seats.filter((s) => s.bot || s.connected || now - s.lastSeen < GONE_MS);
    for (const s of this.seats) if (!active.includes(s)) s.state = 'out';
    const R = floeRadiusFor(active.length);
    this.floe = makeFloe(this.rng, R);
    this.crack = null;
    this.lastCrackAng = null;
    this.fish = [];
    const n = active.length;
    const off = this.rng() * Math.PI * 2;
    const ringR = R * (n <= 2 ? 0.45 : 0.56);
    active.forEach((s, i) => {
      const a = off + (i / n) * Math.PI * 2;
      s.state = 'penguin';
      s.x = Math.cos(a) * ringR;
      s.y = Math.sin(a) * ringR;
      s.heavy = false;
      s.nextHeavy = false;
    });
    this.startPlan();
  }

  private startPlan(): void {
    this.recordGaps();
    this.round++;
    for (const s of this.seats) {
      s.aim = null;
      s.heavy = s.nextHeavy;
      s.nextHeavy = false;
    }
    // telegraph the crack that will happen at the end of this round
    if (this.round >= 2) {
      const area = polyArea(this.floe);
      const frac = area < CRACK_SMALL_AREA ? CRACK_SMALL : this.round >= CRACK_LATE_ROUND ? CRACK_LATE : CRACK_EARLY;
      this.crack = planCrack(this.floe, this.rng, frac, this.lastCrackAng);
      // don't strand everybody: if the kept side has nobody, flip it
      const pens = this.seats.filter((s) => s.state === 'penguin');
      if (pens.length > 0 && pens.every((p) => onDoomedSide(this.crack!, p.x, p.y))) {
        this.crack = { nx: -this.crack.nx, ny: -this.crack.ny, d: -this.crack.d };
        const kept = polyArea(clipPoly(this.floe, this.crack, 1));
        if (kept / area < 0.5) this.crack = null;
      }
    } else this.crack = null;
    this.spawnFish();
    this.setPhase('plan', this.planMs / this.speed);
    this.setTimer(this.planMs / this.speed, () => this.resolve());
    for (const s of this.seats) this.scheduleBot(s);
    this.broadcast();
  }

  private spawnFish(): void {
    // fish that ended up off the ice are gone
    this.fish = this.fish.filter((f) => pointInPoly(this.floe, f.x, f.y) && edgeDistance(this.floe, f.x, f.y) > 0.4);
    if (this.fish.length >= FISH_MAX || this.round < 2 || this.rng() > FISH_CHANCE) return;
    for (let tries = 0; tries < 30; tries++) {
      const [cx, cy] = polyCentroid(this.floe);
      const a = this.rng() * Math.PI * 2, r = this.rng() * FISH_SPAWN_R;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (!pointInPoly(this.floe, x, y) || edgeDistance(this.floe, x, y) < 0.8) continue;
      if (this.crack && onDoomedSide(this.crack, x, y)) continue;
      if (this.seats.some((s) => s.state === 'penguin' && Math.hypot(s.x - x, s.y - y) < PENGUIN_R + FISH_R + 0.5)) continue;
      this.fish.push({ id: this.fishId++, x, y });
      return;
    }
  }

  private scheduleBot(s: Seat): void {
    if (!s.bot || this.phase !== 'plan' || (s.state !== 'penguin' && s.state !== 'seal')) return;
    if (s.botTimer) clearTimeout(s.botTimer);
    const delay = (500 + this.rng() * 1000) / this.speed;
    s.botTimer = setTimeout(() => {
      s.botTimer = null;
      try { this.botPlan(s); } catch (e) { console.error('bot plan error', this.code, e); }
    }, delay);
  }

  private botPlan(s: Seat): void {
    {
      if (this.phase !== 'plan' || s.aim) return;
      const world = {
        floe: this.floe,
        crack: this.crack,
        penguins: this.seats.filter((p) => p.state === 'penguin').map((p) => ({ seat: p.seat, x: p.x, y: p.y, mass: p.heavy ? FISH_MASS : 1, aim: null })),
        seals: this.seats.filter((p) => p.state === 'seal').map((p) => ({ seat: p.seat, x: p.x, y: p.y })),
        fish: this.fish,
      };
      const brng = makeRng((this.rng() * 1e9) | 0);
      if (s.state === 'penguin') {
        const aim = planPenguin(world, s.seat, s.pers, brng);
        if (aim) this.takeAim(s, 'slide', aim.x, aim.y, 0);
        else this.takeAim(s, 'slide', 0, 0, 0);
      } else {
        const act = planSeal(world, s.seat, brng);
        if (act?.kind === 'snow') this.takeAim(s, 'snow', act.x, act.y, 0);
        else if (act?.kind === 'bump') this.takeAim(s, 'bump', 0, 0, act.ang);
      }
    }
  }

  private placeSeal(s: Seat, ang: number): void {
    const [cx, cy] = polyCentroid(this.floe.length ? this.floe : [0, 0, 1, 0, 0, 1]);
    const [rx, ry] = this.floe.length ? rimPoint(this.floe, ang) : [Math.cos(ang) * 5, Math.sin(ang) * 5];
    const dx = rx - cx, dy = ry - cy, d = Math.hypot(dx, dy) || 1;
    s.sealAng = ang;
    s.x = rx + (dx / d) * 0.75;
    s.y = ry + (dy / d) * 0.75;
  }

  private resolve(): void {
    if (this.phase !== 'plan') return;
    for (const s of this.seats) if (s.botTimer) { clearTimeout(s.botTimer); s.botTimer = null; }
    const now = Date.now();
    const pens = this.seats.filter((s) => s.state === 'penguin');
    const seals = this.seats.filter((s) => s.state === 'seal');
    // bump seals swim to their spot first
    const simSeals: SimSeal[] = [];
    for (const s of seals) {
      let action: SealAction | null = null;
      if (s.aim?.kind === 'snow') action = { kind: 'snow', x: s.aim.x, y: s.aim.y };
      if (s.aim?.kind === 'bump') {
        action = { kind: 'bump', ang: s.aim.ang };
        this.placeSeal(s, s.aim.ang);
      }
      simSeals.push({ seat: s.seat, x: s.x, y: s.y, action });
    }
    const simFloe = this.floe;
    const result = simulate({
      floe: this.floe,
      penguins: pens.map((s) => ({
        seat: s.seat, x: s.x, y: s.y, mass: s.heavy ? FISH_MASS : 1,
        aim: s.aim && s.aim.kind === 'slide' && Math.hypot(s.aim.x, s.aim.y) > 0.04 ? { x: s.aim.x, y: s.aim.y } : null,
      })),
      seals: simSeals,
      fish: this.fish,
    });

    // decision-gap bookkeeping (time from my lock-in to my next decision opportunity) is finished in startPlan
    for (const s of this.actors()) if (s.aim) this.pendingGaps.push({ seat: s.seat, bot: s.bot, at: s.aimAt });

    const aims: Aim[] = this.seats.filter((s) => s.aim).map((s) => s.aim!);

    // apply outcomes
    const takenFish = new Set<number>();
    const koBySeal = new Set<number>();
    for (const e of result.events) if (e.type === 'fish') takenFish.add(e.fish);
    for (const f of result.final) {
      const s = this.seats.find((x) => x.seat === f.seat)!;
      s.x = f.x; s.y = f.y;
      if (f.fish) s.nextHeavy = true;
      if (f.fallen) {
        s.state = 'seal';
        s.nextHeavy = false;
        const [cx, cy] = polyCentroid(this.floe);
        this.placeSeal(s, Math.atan2(f.y - cy, f.x - cx));
        if (f.koBy >= 0 && f.koBy !== f.seat) {
          const k = this.seats.find((x) => x.seat === f.koBy);
          if (k) {
            k.kos++;
            if (k.state === 'seal') koBySeal.add(k.seat);
          }
        }
      }
    }
    this.fish = this.fish.filter((f) => !takenFish.has(f.id));

    // apply the telegraphed crack
    let newFloe = this.floe, broken: Poly = [];
    const crackFalls: { seat: number; x: number; y: number }[] = [];
    if (this.crack) {
      newFloe = clipPoly(this.floe, this.crack, 1);
      broken = clipPoly(this.floe, this.crack, -1);
      this.lastCrackAng = crackAngle(this.crack);
      for (const s of this.seats) {
        if (s.state === 'penguin' && (onDoomedSide(this.crack, s.x, s.y) || !pointInPoly(newFloe, s.x, s.y))) {
          s.state = 'seal';
          crackFalls.push({ seat: s.seat, x: s.x, y: s.y });
          const [cx, cy] = polyCentroid(newFloe);
          this.placeSeal(s, Math.atan2(s.y - cy, s.x - cx));
        }
      }
    }
    const appliedCrack = this.crack;
    this.floe = newFloe;
    this.crack = null;
    // seals pushed around by the new shape
    for (const s of this.seats) if (s.state === 'seal' && !crackFalls.some((c) => c.seat === s.seat)) this.placeSeal(s, s.sealAng);

    // seals that scored climb back on
    const rejoin: { seat: number; x: number; y: number }[] = [];
    for (const seat of koBySeal) {
      const s = this.seats.find((x) => x.seat === seat)!;
      const spot = this.findSpot(s.sealAng);
      if (spot) {
        s.state = 'penguin';
        s.x = spot[0]; s.y = spot[1];
        rejoin.push({ seat, x: spot[0], y: spot[1] });
      }
    }

    const payload: ResolvePayload = {
      round: this.round, aims, bodies: result.bodies, frames: result.frames, frameCount: result.frameCount,
      duration: result.duration, events: result.events, crack: appliedCrack, newFloe, brokenPiece: broken, crackFalls, rejoin,
    };
    this.lastResolve = payload;
    this.scoreReplay(payload, simFloe);

    const revealMs = T_REVEAL / this.speed;
    const playMs = (result.duration * 1000 + 250) / this.speed;
    this.setPhase('reveal', revealMs + playMs);
    this.broadcastMsg({ t: 'reveal', data: payload, now, playAt: now + revealMs });
    this.broadcast();
    this.setTimer(revealMs + playMs, () => this.checkMatchEnd());
  }

  private pendingGaps: { seat: number; bot: boolean; at: number }[] = [];

  private findSpot(ang: number): [number, number] | null {
    const [cx, cy] = polyCentroid(this.floe);
    for (let k = 0; k < 24; k++) {
      const a = ang + (k % 2 ? 1 : -1) * Math.floor((k + 1) / 2) * 0.35;
      for (const inset of [1.0, 1.5, 2.0, 0.7]) {
        const [rx, ry] = rimPoint(this.floe, a);
        const dx = cx - rx, dy = cy - ry, d = Math.hypot(dx, dy) || 1;
        if (d < inset + 0.3) continue;
        const x = rx + (dx / d) * inset, y = ry + (dy / d) * inset;
        if (!pointInPoly(this.floe, x, y) || edgeDistance(this.floe, x, y) < 0.55) continue;
        if (this.seats.some((s) => s.state === 'penguin' && Math.hypot(s.x - x, s.y - y) < PENGUIN_R * 2.3)) continue;
        return [x, y];
      }
    }
    return null;
  }

  private scoreReplay(p: ResolvePayload, simFloe: Poly): void {
    for (const e of p.events) {
      if (e.type !== 'splash') continue;
      const chain = p.events.filter((h) => h.type === 'hit' && h.t <= e.t).length;
      const score = e.power * 1.5 + chain * 0.8 + (e.by >= 0 && e.by !== e.a ? 3 : 0) + p.crackFalls.length * 0.2;
      if (!this.bestKO || score > this.bestKO.score) {
        const victim = this.seats.find((s) => s.seat === e.a);
        const by = this.seats.find((s) => s.seat === e.by);
        const title = by && by !== victim ? `${by.name} sends ${victim?.name ?? '?'} swimming` : `${victim?.name ?? '?'} takes a dip`;
        this.bestKO = {
          score,
          payload: {
            victim: e.a, by: e.by, floe: simFloe, bodies: p.bodies, frames: p.frames, frameCount: p.frameCount,
            events: p.events, aims: p.aims, title,
          },
        };
      }
    }
  }

  private checkMatchEnd(): void {
    const pens = this.seats.filter((s) => s.state === 'penguin');
    if (pens.length <= 1 || this.floe.length < 6 || polyArea(this.floe) < 2) {
      const winner = this.pickWinner(pens);
      if (winner) winner.wins++;
      this.lastWinner = winner ? winner.seat : -1;
      const top = Math.max(0, ...this.seats.map((s) => s.wins));
      if (top >= MATCH_WINS_TO_TAKE || this.match >= MAX_MATCHES) {
        const ranked = [...this.seats].sort((a, b) => b.wins - a.wins || b.kos - a.kos);
        this.seriesWinner = ranked[0]?.seat ?? -1;
        this.setPhase('seriesEnd', this.isPublic ? QUICK_PODIUM_MS / this.speed : 0);
        if (this.isPublic) this.setTimer(QUICK_PODIUM_MS / this.speed, () => this.startSeries());
        this.broadcastMsg({ t: 'replay', data: this.bestKO?.payload ?? null, now: Date.now() });
        this.broadcast();
        return;
      }
      this.setPhase('matchEnd', T_MATCH_END / this.speed);
      this.broadcast();
      this.setTimer(T_MATCH_END / this.speed, () => this.startMatch());
      return;
    }
    this.startPlan();
  }

  /**
   * Last penguin standing wins. If the floe is too small with several left, the one with the most bonks
   * (then nearest the middle) wins. If nobody is left, whoever fell last wins: penguins that went down
   * with the crack fell after every splash of that round.
   */
  private pickWinner(pens: Seat[]): Seat | undefined {
    if (pens.length === 1) return pens[0];
    const [cx, cy] = this.floe.length >= 3 ? polyCentroid(this.floe) : [0, 0];
    const best = (list: Seat[]) => [...list].sort((a, b) => b.kos - a.kos || Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))[0];
    if (pens.length > 1) return best(pens);
    const r = this.lastResolve;
    if (!r) return undefined;
    if (r.crackFalls.length) return best(r.crackFalls.map((c) => this.seats.find((x) => x.seat === c.seat)).filter((x): x is Seat => !!x));
    let bestT = -1;
    let winner: Seat | undefined;
    for (const e of r.events) if (e.type === 'splash' && e.t > bestT) { bestT = e.t; winner = this.seats.find((x) => x.seat === e.a); }
    return winner;
  }

  private recordGaps(): void {
    const next = Date.now();
    for (const g of this.pendingGaps) this.decisionLog.push({ seat: g.seat, bot: g.bot, gap: (next - g.at) / 1000 });
    this.pendingGaps = [];
  }

  // ---------- views ----------
  view(): RoomView {
    const host = this.host;
    return {
      code: this.code,
      phase: this.phase,
      phaseEndsAt: this.phaseEndsAt,
      round: this.round,
      match: this.match,
      players: this.seats.map<PlayerView>((s) => ({
        seat: s.seat, name: s.name, color: s.color, bot: s.bot, connected: s.connected, host: s === host,
        wins: s.wins, kos: s.kos, state: s.state, x: s.x, y: s.y, heavy: s.heavy,
        locked: !!s.aim, // only *whether* they locked — never the aim itself
      })),
      floe: this.floe,
      crack: this.crack,
      fish: this.fish,
      lastWinner: this.lastWinner,
      seriesWinner: this.seriesWinner,
      planMs: this.planMs,
      public: this.isPublic,
    };
  }

  send(s: Seat, m: ServerMsg): void {
    if (s.ws && s.ws.readyState === 1) s.ws.send(JSON.stringify(m));
  }

  broadcastMsg(m: ServerMsg): void {
    const str = JSON.stringify(m);
    for (const s of this.seats) if (s.ws && s.ws.readyState === 1) s.ws.send(str);
  }

  broadcast(): void {
    this.broadcastMsg({ t: 'room', room: this.view(), now: Date.now() });
  }
}
