// Bot brains: sample candidate aims, simulate against a few guesses of what others do, pick a good one.
import { edgeDistance, onDoomedSide, polyCentroid, type Crack, type Poly } from './floe';
import { simulate, type SealAction, type SimFish, type SimPenguin, type SimSeal } from './sim';

export type Personality = 'charger' | 'dodger' | 'camper';

export interface BotWorld {
  floe: Poly;
  crack: Crack | null;
  penguins: SimPenguin[]; // aims ignored
  seals: { seat: number; x: number; y: number }[];
  fish: SimFish[];
}

const TAU = Math.PI * 2;

function opponentGuess(world: BotWorld, me: number, mode: number, rng: () => number): SimPenguin[] {
  const [cx, cy] = polyCentroid(world.floe);
  return world.penguins.map((p) => {
    if (p.seat === me) return { ...p, aim: null };
    if (mode === 0) return { ...p, aim: null };
    if (mode === 1) {
      const a = rng() * TAU, pw = 0.3 + rng() * 0.7;
      return { ...p, aim: { x: Math.cos(a) * pw, y: Math.sin(a) * pw } };
    }
    // mode 2: charge at the nearest other penguin (often me), or back to centre if near the edge
    let best: SimPenguin | null = null, bd = Infinity;
    for (const q of world.penguins) {
      if (q.seat === p.seat) continue;
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < bd) { bd = d; best = q; }
    }
    if (edgeDistance(world.floe, p.x, p.y) < 1.1 || !best) {
      const dx = cx - p.x, dy = cy - p.y, d = Math.hypot(dx, dy) || 1;
      return { ...p, aim: { x: (dx / d) * 0.45, y: (dy / d) * 0.45 } };
    }
    const dx = best.x - p.x, dy = best.y - p.y, d = Math.hypot(dx, dy) || 1;
    return { ...p, aim: { x: (dx / d) * 0.9, y: (dy / d) * 0.9 } };
  });
}

export function planPenguin(world: BotWorld, me: number, pers: Personality, rng: () => number, skill = 0.75): { x: number; y: number } | null {
  const mine = world.penguins.find((p) => p.seat === me);
  if (!mine) return null;
  const cands: ({ x: number; y: number } | null)[] = [null];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + rng() * 0.3;
    for (const pw of [0.3, 0.65, 1]) cands.push({ x: Math.cos(a) * pw, y: Math.sin(a) * pw });
  }
  for (const q of world.penguins) {
    if (q.seat === me) continue;
    const dx = q.x - mine.x, dy = q.y - mine.y, d = Math.hypot(dx, dy) || 1;
    for (const pw of [0.75, 1]) cands.push({ x: (dx / d) * pw, y: (dy / d) * pw });
  }
  const scenarios: SimPenguin[][] = [opponentGuess(world, me, 0, rng), opponentGuess(world, me, 1, rng), opponentGuess(world, me, 2, rng)];
  const wKO = pers === 'charger' ? 7 : pers === 'dodger' ? 3 : 4;
  const wSafe = pers === 'dodger' ? 2.2 : 1.2;
  let best = cands[0], bestScore = -Infinity;
  for (const c of cands) {
    let score = 0;
    for (const sc of scenarios) {
      const pens = sc.map((p) => (p.seat === me ? { ...p, aim: c } : p));
      const r = simulate({ floe: world.floe, penguins: pens, seals: [], fish: world.fish }, false);
      for (const f of r.final) {
        if (f.seat === me) {
          if (f.fallen) score -= 14;
          else {
            if (world.crack && onDoomedSide(world.crack, f.x, f.y)) score -= 11;
            const ed = edgeDistance(world.floe, f.x, f.y);
            score += wSafe * Math.min(ed, 2.2);
            if (pers === 'camper') score += ed > 0.8 && ed < 1.6 ? 1.5 : 0;
            if (f.fish) score += 2.5;
          }
        } else if (f.fallen && f.koBy === me) score += wKO;
      }
    }
    if (pers === 'camper' && c && Math.hypot(c.x, c.y) > 0.7) score -= 2;
    score += (rng() - 0.5) * 10 * (1 - skill);
    if (score > bestScore) { bestScore = score; best = c; }
  }
  return best;
}

export function planSeal(world: BotWorld, me: number, rng: () => number, skill = 0.75): SealAction | null {
  const seal = world.seals.find((s) => s.seat === me);
  if (!seal || world.penguins.length === 0) return null;
  const cands: SealAction[] = [];
  for (const p of world.penguins) {
    const dx = p.x - seal.x, dy = p.y - seal.y, d = Math.hypot(dx, dy) || 1;
    for (const pw of [0.7, 1]) {
      const jitter = (rng() - 0.5) * 0.12;
      const ca = Math.cos(jitter), sa = Math.sin(jitter);
      cands.push({ kind: 'snow', x: ((dx * ca - dy * sa) / d) * pw, y: ((dx * sa + dy * ca) / d) * pw });
    }
    const [cx, cy] = polyCentroid(world.floe);
    cands.push({ kind: 'bump', ang: Math.atan2(p.y - cy, p.x - cx) + (rng() - 0.5) * 0.2 });
  }
  let best = cands[0], bestScore = -Infinity;
  const pens = world.penguins.map((p) => ({ ...p, aim: null }));
  for (const c of cands) {
    const seals: SimSeal[] = [{ seat: me, x: seal.x, y: seal.y, action: c }];
    const r = simulate({ floe: world.floe, penguins: pens, seals, fish: [] }, false);
    let score = 0;
    for (const f of r.final) {
      if (f.fallen && f.koBy === me) score += 10;
      else score += Math.max(0, 2 - edgeDistance(world.floe, f.x, f.y));
    }
    score += (rng() - 0.5) * 8 * (1 - skill);
    if (score > bestScore) { bestScore = score; best = c; }
  }
  return best;
}
