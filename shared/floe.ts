// Floe polygon helpers. Polygons are flat arrays [x0,y0,x1,y1,...] (counter-clockwise).
import { FLOE_R0 } from './constants';

export type Poly = number[];

export function makeFloe(rng: () => number, radius = FLOE_R0, n = 36): Poly {
  const out: Poly = [];
  const p1 = rng() * Math.PI * 2;
  const p2 = rng() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = radius * (1 + 0.05 * Math.sin(3 * a + p1) + 0.035 * Math.sin(5 * a + p2) + (rng() - 0.5) * 0.035);
    out.push(Math.cos(a) * r, Math.sin(a) * r);
  }
  return out;
}

export function pointInPoly(poly: Poly, x: number, y: number): boolean {
  let inside = false;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2], yi = poly[i * 2 + 1];
    const xj = poly[j * 2], yj = poly[j * 2 + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function polyArea(poly: Poly): number {
  let a = 0;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) a += poly[j * 2] * poly[i * 2 + 1] - poly[i * 2] * poly[j * 2 + 1];
  return Math.abs(a) / 2;
}

export function polyCentroid(poly: Poly): [number, number] {
  let cx = 0, cy = 0, a = 0;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const f = poly[j * 2] * poly[i * 2 + 1] - poly[i * 2] * poly[j * 2 + 1];
    a += f;
    cx += (poly[j * 2] + poly[i * 2]) * f;
    cy += (poly[j * 2 + 1] + poly[i * 2 + 1]) * f;
  }
  if (Math.abs(a) < 1e-9) return [0, 0];
  return [cx / (3 * a), cy / (3 * a)];
}

/** Distance from point to nearest polygon edge (positive). */
export function edgeDistance(poly: Poly, x: number, y: number): number {
  let best = Infinity;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = poly[j * 2], ay = poly[j * 2 + 1], bx = poly[i * 2], by = poly[i * 2 + 1];
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    const ex = ax + dx * t - x, ey = ay + dy * t - y;
    const d = Math.sqrt(ex * ex + ey * ey);
    if (d < best) best = d;
  }
  return best;
}

/** Point where a ray from the centroid at angle `ang` exits the polygon. */
export function rimPoint(poly: Poly, ang: number): [number, number] {
  const [cx, cy] = polyCentroid(poly);
  const dx = Math.cos(ang), dy = Math.sin(ang);
  let bestT = 0;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ax = poly[j * 2] - cx, ay = poly[j * 2 + 1] - cy, bx = poly[i * 2] - cx, by = poly[i * 2 + 1] - cy;
    const ex = bx - ax, ey = by - ay;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = (ax * ey - ay * ex) / den;
    const u = (ax * dy - ay * dx) / den;
    if (t > 0 && u >= 0 && u <= 1 && t > bestT) bestT = t;
  }
  return [cx + dx * bestT, cy + dy * bestT];
}

/** A crack: the half-plane nx*x+ny*y > d breaks off. */
export interface Crack { nx: number; ny: number; d: number }

/** Keep the side nx*x+ny*y <= d (sign=1) or the other side (sign=-1). */
export function clipPoly(poly: Poly, c: Crack, sign = 1): Poly {
  const out: Poly = [];
  const n = poly.length / 2;
  const side = (i: number) => sign * (c.nx * poly[i * 2] + c.ny * poly[i * 2 + 1] - c.d);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const si = side(i), sj = side(j);
    if (si <= 0) out.push(poly[i * 2], poly[i * 2 + 1]);
    if (si <= 0 !== sj <= 0) {
      const t = si / (si - sj);
      out.push(poly[i * 2] + (poly[j * 2] - poly[i * 2]) * t, poly[i * 2 + 1] + (poly[j * 2 + 1] - poly[i * 2 + 1]) * t);
    }
  }
  return out;
}

export function onDoomedSide(c: Crack, x: number, y: number): boolean {
  return c.nx * x + c.ny * y > c.d;
}

/**
 * Plan the next crack so that roughly `frac` of the area breaks off.
 * Biased away from where the previous crack was so the floe stays roughly round.
 */
export function planCrack(poly: Poly, rng: () => number, frac: number, avoidAngle: number | null): Crack {
  const area = polyArea(poly);
  let ang = rng() * Math.PI * 2;
  if (avoidAngle !== null) {
    // pick from the half-circle opposite-ish to the last crack
    ang = avoidAngle + Math.PI * (0.55 + rng() * 0.9);
  }
  const nx = Math.cos(ang), ny = Math.sin(ang);
  // project vertices to find extent along the normal
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < poly.length; i += 2) {
    const p = nx * poly[i] + ny * poly[i + 1];
    if (p < lo) lo = p;
    if (p > hi) hi = p;
  }
  // binary search d so that removed area ~= frac*area
  let a = lo, b = hi;
  for (let k = 0; k < 24; k++) {
    const m = (a + b) / 2;
    const kept = polyArea(clipPoly(poly, { nx, ny, d: m }, 1));
    if ((area - kept) / area > frac) a = m; else b = m;
  }
  return { nx, ny, d: (a + b) / 2 };
}

export function crackAngle(c: Crack): number {
  return Math.atan2(c.ny, c.nx);
}
