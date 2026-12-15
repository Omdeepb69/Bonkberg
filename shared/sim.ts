// Deterministic 2D disc physics for one resolve. Runs on the server (and inside bot planning).
// Clients never simulate: they play back the sampled frames + events.
import {
  BUMP_DELAY, BUMP_PULL, BUMP_RADIUS, FISH_R, ICE_DECEL, ICE_DRAG, LAUNCH_SPEED, PENGUIN_R,
  RESOLVE_MAX, RESOLVE_MIN, RESTITUTION, SAMPLE_EVERY, SIM_DT, SNOWBALL_MASS, SNOWBALL_R,
  SNOWBALL_RANGE, SNOWBALL_SPEED,
} from './constants';
import { pointInPoly, rimPoint, type Poly } from './floe';

export type SealAction = { kind: 'snow'; x: number; y: number } | { kind: 'bump'; ang: number };

export interface SimPenguin { seat: number; x: number; y: number; mass: number; aim: { x: number; y: number } | null }
export interface SimSeal { seat: number; x: number; y: number; action: SealAction | null }
export interface SimFish { id: number; x: number; y: number }

export interface SimInput {
  floe: Poly;
  penguins: SimPenguin[];
  seals: SimSeal[];
  fish: SimFish[];
}

export type SimEvent =
  | { t: number; type: 'hit'; a: number; b: number; x: number; y: number; power: number }
  | { t: number; type: 'splash'; a: number; by: number; x: number; y: number; power: number }
  | { t: number; type: 'fish'; a: number; fish: number; x: number; y: number }
  | { t: number; type: 'bump'; by: number; x: number; y: number }
  | { t: number; type: 'snowhit'; by: number; a: number; body: number; x: number; y: number; power: number }
  | { t: number; type: 'snowend'; by: number; body: number; x: number; y: number };

export interface SimBodyInfo { kind: 'p' | 's'; seat: number }

export interface SimResult {
  bodies: SimBodyInfo[];
  frames: number[]; // [frame][body] -> x, y (flat)
  frameCount: number;
  duration: number;
  events: SimEvent[];
  final: { seat: number; x: number; y: number; fallen: boolean; fallT: number; koBy: number; fish: boolean }[];
}

interface Body {
  kind: 'p' | 's';
  seat: number;
  x: number; y: number; vx: number; vy: number;
  r: number; m: number;
  fallen: boolean; fallT: number;
  alive: boolean; // snowballs: still flying
  travel: number; range: number;
  touch: number; // chain initiator seat or -1
  fish: boolean;
}

const pairCooldown = new Map<number, number>();

export function simulate(input: SimInput, record = true): SimResult {
  const bodies: Body[] = [];
  for (const p of input.penguins) {
    const b: Body = {
      kind: 'p', seat: p.seat, x: p.x, y: p.y, vx: 0, vy: 0, r: PENGUIN_R, m: p.mass,
      fallen: false, fallT: -1, alive: true, travel: 0, range: 0, touch: -1, fish: false,
    };
    if (p.aim) {
      const s = LAUNCH_SPEED / p.mass;
      b.vx = p.aim.x * s;
      b.vy = p.aim.y * s;
    }
    bodies.push(b);
  }
  const penguinCount = bodies.length;
  const bumps: { seat: number; x: number; y: number; done: boolean }[] = [];
  for (const s of input.seals) {
    if (!s.action) continue;
    if (s.action.kind === 'snow') {
      const len = Math.hypot(s.action.x, s.action.y);
      if (len < 0.05) continue;
      const p = Math.min(1, len);
      const sp = SNOWBALL_SPEED * (0.55 + 0.45 * p);
      bodies.push({
        kind: 's', seat: s.seat, x: s.x, y: s.y, vx: (s.action.x / len) * sp, vy: (s.action.y / len) * sp,
        r: SNOWBALL_R, m: SNOWBALL_MASS * (0.6 + 0.6 * p), fallen: false, fallT: -1, alive: true,
        travel: 0, range: 2.5 + SNOWBALL_RANGE * p, touch: s.seat, fish: false,
      });
    } else {
      const [x, y] = rimPoint(input.floe, s.action.ang);
      bumps.push({ seat: s.seat, x, y, done: false });
    }
  }

  const fish = input.fish.map((f) => ({ ...f, taken: false }));
  const events: SimEvent[] = [];
  const frames: number[] = [];
  const nb = bodies.length;
  let step = 0;
  let t = 0;
  pairCooldown.clear();

  const sample = () => {
    if (!record) return;
    for (let i = 0; i < nb; i++) frames.push(Math.round(bodies[i].x * 100) / 100, Math.round(bodies[i].y * 100) / 100);
  };
  sample();

  const maxSteps = Math.ceil(RESOLVE_MAX / SIM_DT);
  for (step = 1; step <= maxSteps; step++) {
    t = step * SIM_DT;

    // bumps (seal tips the edge)
    for (const bp of bumps) {
      if (bp.done || t < BUMP_DELAY) continue;
      bp.done = true;
      events.push({ t, type: 'bump', by: bp.seat, x: bp.x, y: bp.y });
      for (let i = 0; i < penguinCount; i++) {
        const b = bodies[i];
        if (b.fallen) continue;
        const dx = bp.x - b.x, dy = bp.y - b.y;
        const d = Math.hypot(dx, dy);
        if (d > BUMP_RADIUS || d < 1e-4) continue;
        const k = (BUMP_PULL * (1 - d / BUMP_RADIUS)) / Math.sqrt(b.m);
        b.vx += (dx / d) * k;
        b.vy += (dy / d) * k;
        if (b.touch < 0) b.touch = bp.seat;
      }
    }

    // integrate
    for (let i = 0; i < nb; i++) {
      const b = bodies[i];
      if (b.kind === 's') {
        if (!b.alive) continue;
        b.x += b.vx * SIM_DT;
        b.y += b.vy * SIM_DT;
        b.travel += Math.hypot(b.vx, b.vy) * SIM_DT;
        if (b.travel > b.range) {
          b.alive = false;
          events.push({ t, type: 'snowend', by: b.seat, body: i, x: b.x, y: b.y });
        }
        continue;
      }
      const sp = Math.hypot(b.vx, b.vy);
      if (sp > 0) {
        let ns: number;
        if (b.fallen) ns = sp * Math.max(0, 1 - 7 * SIM_DT);
        else ns = Math.max(0, sp - ICE_DECEL * SIM_DT) * (1 - ICE_DRAG * SIM_DT);
        if (ns < 0.01) ns = 0;
        const k = ns / sp;
        b.vx *= k;
        b.vy *= k;
      }
      b.x += b.vx * SIM_DT;
      b.y += b.vy * SIM_DT;
      if (!b.fallen && !pointInPoly(input.floe, b.x, b.y)) {
        b.fallen = true;
        b.fallT = t;
        events.push({ t, type: 'splash', a: b.seat, by: b.touch, x: b.x, y: b.y, power: Math.hypot(b.vx, b.vy) });
      }
    }

    // penguin-penguin collisions
    for (let i = 0; i < penguinCount; i++) {
      const a = bodies[i];
      if (a.fallen) continue;
      for (let j = i + 1; j < penguinCount; j++) {
        const b = bodies[j];
        if (b.fallen) continue;
        let dx = b.x - a.x, dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        const rr = a.r + b.r;
        if (d2 >= rr * rr) continue;
        let d = Math.sqrt(d2);
        if (d < 1e-6) { dx = 1; dy = 0; d = 1; d2 = 1; }
        const nx = dx / d, ny = dy / d;
        const ima = 1 / a.m, imb = 1 / b.m;
        const overlap = rr - d;
        a.x -= nx * overlap * (ima / (ima + imb));
        a.y -= ny * overlap * (ima / (ima + imb));
        b.x += nx * overlap * (imb / (ima + imb));
        b.y += ny * overlap * (imb / (ima + imb));
        const van = a.vx * nx + a.vy * ny; // a toward b
        const vbn = b.vx * nx + b.vy * ny;
        const vn = vbn - van;
        if (vn >= 0) continue;
        const jimp = (-(1 + RESTITUTION) * vn) / (ima + imb);
        a.vx -= jimp * ima * nx; a.vy -= jimp * ima * ny;
        b.vx += jimp * imb * nx; b.vy += jimp * imb * ny;
        // credit: the faster closer is the aggressor
        const aggA = van > -vbn;
        const agg = aggA ? a : b, vic = aggA ? b : a;
        vic.touch = agg.touch >= 0 ? agg.touch : agg.seat;
        const key = i * 64 + j;
        const last = pairCooldown.get(key) ?? -1;
        if (t - last > 0.12 && -vn > 0.35) {
          pairCooldown.set(key, t);
          events.push({ t, type: 'hit', a: agg.seat, b: vic.seat, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, power: -vn });
        }
      }
    }

    // snowball-penguin
    for (let i = penguinCount; i < nb; i++) {
      const s = bodies[i];
      if (!s.alive) continue;
      for (let j = 0; j < penguinCount; j++) {
        const p = bodies[j];
        if (p.fallen) continue;
        const dx = p.x - s.x, dy = p.y - s.y;
        const rr = p.r + s.r;
        if (dx * dx + dy * dy >= rr * rr) continue;
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        const nx = dx / d, ny = dy / d;
        const vn = (s.vx - p.vx) * nx + (s.vy - p.vy) * ny;
        if (vn <= 0) continue;
        const jimp = (2 * vn) / (1 / s.m + 1 / p.m);
        p.vx += (jimp / p.m) * nx;
        p.vy += (jimp / p.m) * ny;
        p.touch = s.seat;
        s.alive = false;
        events.push({ t, type: 'snowhit', by: s.seat, a: p.seat, body: i, x: s.x, y: s.y, power: vn });
        break;
      }
    }

    // fish pickups
    for (const f of fish) {
      if (f.taken) continue;
      for (let i = 0; i < penguinCount; i++) {
        const b = bodies[i];
        if (b.fallen || b.fish) continue;
        const dx = b.x - f.x, dy = b.y - f.y;
        const rr = b.r + FISH_R;
        if (dx * dx + dy * dy < rr * rr) {
          f.taken = true;
          b.fish = true;
          events.push({ t, type: 'fish', a: b.seat, fish: f.id, x: f.x, y: f.y });
          break;
        }
      }
    }

    if (step % SAMPLE_EVERY === 0) sample();

    if (t >= RESOLVE_MIN && (bumps.length === 0 || t > BUMP_DELAY + 0.1)) {
      let moving = false;
      for (let i = 0; i < nb && !moving; i++) {
        const b = bodies[i];
        if (b.kind === 's' ? b.alive : !b.fallen && (Math.abs(b.vx) > 0.03 || Math.abs(b.vy) > 0.03)) moving = true;
        // fallen penguins keep drifting a moment; let them settle too
        if (b.kind === 'p' && b.fallen && t - b.fallT < 0.4) moving = true;
      }
      if (!moving) break;
    }
  }
  // make sure the last state is sampled
  if (record && step % SAMPLE_EVERY !== 0) sample();

  const frameCount = record ? frames.length / (nb * 2) : 0;
  return {
    bodies: bodies.map((b) => ({ kind: b.kind, seat: b.seat })),
    frames,
    frameCount,
    duration: Math.min(t, RESOLVE_MAX),
    events,
    final: bodies.slice(0, penguinCount).map((b) => ({
      seat: b.seat, x: b.x, y: b.y, fallen: b.fallen, fallT: b.fallT, koBy: b.fallen ? b.touch : -1, fish: b.fish,
    })),
  };
}
