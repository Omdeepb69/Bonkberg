// Repaints the CC0 round bird (Isa Lousberg, poly.pizza/m/5gurZ5QVlE) as a penguin.
// - every triangle's UVs are remapped to cells of the model's own palette atlas (black back, white
//   belly + face mask by azimuth around the body axis, orange beak/feet)
// - cartoon eyes (white dome, black pupil, highlight) and a pompom are added as geometry into the
//   body primitive, so they cost no extra draw calls
// - a beanie cap and the flippers go into a separate "Scarf" primitive that the game tints per player
// usage: node tools/make-penguin.mjs assets-src/penguin-body/source.glb assets-src/penguin-body/penguin.glb
import { NodeIO } from '@gltf-transform/core';
import { unweld } from '@gltf-transform/functions';
const [src, out] = process.argv.slice(2);
const io = new NodeIO();
const doc = await io.read(src);
await doc.transform(unweld());
const mesh = doc.getRoot().listMeshes()[0];
const prim = mesh.listPrimitives()[0];
const pos = prim.getAttribute('POSITION'), uv = prim.getAttribute('TEXCOORD_0'), nor = prim.getAttribute('NORMAL');
const n = pos.getCount();
const P = [], U = [], N = [];
for (let i = 0; i < n; i++) { P.push(pos.getElement(i, [])); U.push(uv.getElement(i, [])); N.push(nor.getElement(i, [])); }
let minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity, maxX = 0;
for (const p of P) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); minZ = Math.min(minZ, p[2]); maxZ = Math.max(maxZ, p[2]); maxX = Math.max(maxX, Math.abs(p[0])); }
const H = maxY - minY, W = maxX * 2, zc = (minZ + maxZ) / 2;
const cellOf = (u, v) => [Math.min(7, Math.floor(u * 8)), Math.min(3, Math.floor(v * 4))];
const tri = (t) => {
  const c = [0, 0, 0], nn = [0, 0, 0];
  for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) { c[j] += P[t + k][j] / 3; nn[j] += N[t + k][j] / 3; }
  const u = (U[t][0] + U[t + 1][0] + U[t + 2][0]) / 3, v = (U[t][1] + U[t + 1][1] + U[t + 2][1]) / 3;
  return { c, nn, cell: cellOf(u, v) };
};
// front = side of the beak/eyes
let ez = 0, ec = 0;
for (let t = 0; t < n; t += 3) { const { c, cell } = tri(t); if (cell[0] === 0 && cell[1] === 0) { ez += c[2]; ec++; } }
const front = ez / ec > zc ? 1 : -1;
const BLACK = [0, 0], WHITE = [3, 0], ORANGE = [0, 2];
const cellUV = (cell) => [(cell[0] + 0.5) / 8, (cell[1] + 0.5) / 4];
const remap = (t, cell) => {
  for (let k = 0; k < 3; k++) {
    const [u, v] = U[t + k];
    const fu = u * 8 - Math.floor(u * 8), fv = v * 4 - Math.floor(v * 4);
    U[t + k] = [(cell[0] + Math.min(0.98, Math.max(0.02, fu))) / 8, (cell[1] + Math.min(0.98, Math.max(0.02, fv))) / 4];
  }
};

// --- eye anchors from the original eye triangles (cell 0,0) ---
const eyes = { L: { c: [0, 0, 0], n: [0, 0, 0], k: 0 }, R: { c: [0, 0, 0], n: [0, 0, 0], k: 0 } };
const BEANIE_H = 0.8, FACE_TOP = 0.77;
const scarfTris = [];
for (let t = 0; t < n; t += 3) {
  const { c, nn, cell } = tri(t);
  const h = (c[1] - minY) / H;
  const az = Math.abs(Math.atan2(c[0], (c[2] - zc) * front)) * 180 / Math.PI; // 0 = straight ahead
  if (cell[0] === 0 && cell[1] === 0) {
    const e = c[0] > 0 ? eyes.R : eyes.L;
    for (let j = 0; j < 3; j++) { e.c[j] += c[j]; e.n[j] += nn[j]; }
    e.k++;
    remap(t, WHITE); // the new cartoon eye sits on top
    continue;
  }
  if (cell[0] === 1 && cell[1] === 2) {
    const ax = Math.abs(c[0]) / maxX;
    if (h > BEANIE_H || (ax > 0.86 && h < 0.62)) { scarfTris.push(t); remap(t, WHITE); continue; }
    // belly wide and round, face mask a bit narrower, black forehead band under the beanie
    const lim = h < 0.6 ? 64 : h < FACE_TOP ? 52 : -1;
    remap(t, az < lim ? WHITE : BLACK);
  } else if ((cell[0] === 0 || cell[0] === 2) && cell[1] === 2) {
    remap(t, ORANGE);
  }
}

// --- added geometry (all in the body primitive, palette-cell UVs) ---
const addTri = (a, b, c, cell) => {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
  const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
  const uvc = cellUV(cell);
  for (const p of [a, b, c]) { P.push(p); N.push([nx, ny, nz]); U.push(uvc); }
};
const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
/** A shallow dome facing `nrm`, centred at `c`. Front-facing winding (counter-clockwise seen from nrm). */
const dome = (c, nrm, r, height, seg, cell) => {
  const up0 = Math.abs(nrm[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const t1 = norm(cross(up0, nrm)), t2 = cross(nrm, t1);
  const apex = add(c, nrm, height);
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const p0 = add(add(c, t1, Math.cos(a0) * r), t2, Math.sin(a0) * r);
    const p1 = add(add(c, t1, Math.cos(a1) * r), t2, Math.sin(a1) * r);
    addTri(apex, p0, p1, cell);
  }
};
const unit = W; // the bird is ~0.0044 wide in source units
for (const side of ['L', 'R']) {
  const e = eyes[side];
  if (!e.k) continue;
  const c = e.c.map((x) => x / e.k);
  const nrm = norm(e.n);
  // nudge outward and slightly up/apart so the eyes read big and friendly from the tilted camera
  const base = add(add(c, nrm, unit * 0.012), [0, 1, 0], unit * 0.02);
  dome(base, nrm, unit * 0.13, unit * 0.035, 12, WHITE);
  // pupil looks a touch inward + down (cute), sits in front of the white
  const inward = norm([-Math.sign(c[0]) * 1, -0.6, 0]);
  const pc = add(add(base, nrm, unit * 0.035), inward, unit * 0.03);
  dome(pc, nrm, unit * 0.078, unit * 0.026, 10, BLACK);
  const hl = add(add(pc, nrm, unit * 0.028), norm([Math.sign(c[0]) * 0.4, 1, 0]), unit * 0.032);
  dome(hl, nrm, unit * 0.026, unit * 0.008, 6, WHITE);
}
// pompom on top of the beanie: a little icosphere
{
  const top = [0, maxY + unit * 0.035, zc - front * unit * 0.04];
  const r = unit * 0.085;
  const t = (1 + Math.sqrt(5)) / 2;
  let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(norm);
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  // one subdivision, slightly lumpy for a fluffy look
  const mid = {};
  const m = (a, b) => { const k = a < b ? a + '_' + b : b + '_' + a; if (mid[k] === undefined) { mid[k] = V.length; V.push(norm(add(V[a], V[b]))); } return mid[k]; };
  const F2 = [];
  for (const [a, b, c] of F) { const ab = m(a, b), bc = m(b, c), ca = m(c, a); F2.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
  V = V.map((v, i) => v.map((x) => x * (1 + ((i * 37) % 7) / 7 * 0.14)));
  for (const [a, b, c] of F2) addTri(add(top, V[a], r), add(top, V[b], r), add(top, V[c], r), WHITE);
}

// --- write back ---
const total = P.length;
pos.setArray(new Float32Array(P.flat()));
nor.setArray(new Float32Array(N.flat()));
uv.setArray(new Float32Array(U.flat()));
const scarfSet = new Set(scarfTris);
const bodyIdx = [], scarfIdx = [];
for (let t = 0; t < total; t += 3) (scarfSet.has(t) ? scarfIdx : bodyIdx).push(t, t + 1, t + 2);
const acc = (arr) => doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(arr)).setBuffer(doc.getRoot().listBuffers()[0]);
prim.setIndices(acc(bodyIdx));
const scarf = doc.createPrimitive().setIndices(acc(scarfIdx)).setMaterial(doc.createMaterial('Scarf').setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(0.85));
for (const s of prim.listSemantics()) scarf.setAttribute(s, prim.getAttribute(s));
mesh.addPrimitive(scarf);
prim.getMaterial().setName('PenguinBody');
console.log('front', front, 'eyes', eyes.L.k, eyes.R.k, 'triangles', total / 3, 'scarf', scarfIdx.length / 3);
await io.write(out, doc);
