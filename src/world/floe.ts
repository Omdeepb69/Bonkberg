// The ice floe: thick snow-topped slab, foam collar, crack telegraph and sinking broken chunks.
import * as THREE from 'three';
import { clipPoly, polyCentroid, type Crack, type Poly } from '../../shared/floe';

const TOP = 0.36; // snow surface height above the sea
const DEPTH = 1.1;

let snowTex: THREE.CanvasTexture | null = null;
function snowTexture(): THREE.CanvasTexture {
  if (snowTex) return snowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 256, 256);
  // soft blue drifts
  for (let i = 0; i < 60; i++) {
    const x = Math.random() * 256, y = Math.random() * 256, r = 10 + Math.random() * 40;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, 'rgba(176,214,240,0.22)');
    grd.addColorStop(1, 'rgba(176,214,240,0)');
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  // wind ripples (sastrugi)
  g.strokeStyle = 'rgba(150,196,228,0.25)';
  g.lineWidth = 2;
  for (let i = 0; i < 26; i++) {
    const y = Math.random() * 256, x = Math.random() * 256;
    g.beginPath();
    g.moveTo(x, y);
    g.bezierCurveTo(x + 20, y - 6, x + 40, y + 6, x + 60 + Math.random() * 30, y);
    g.stroke();
  }
  // sparkles
  for (let i = 0; i < 220; i++) {
    g.fillStyle = `rgba(255,255,255,${0.6 + Math.random() * 0.4})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 1.5);
  }
  snowTex = new THREE.CanvasTexture(c);
  snowTex.wrapS = snowTex.wrapT = THREE.RepeatWrapping;
  snowTex.colorSpace = THREE.SRGBColorSpace;
  snowTex.anisotropy = 4;
  return snowTex;
}

const snowMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92, metalness: 0 });
const iceMat = new THREE.MeshStandardMaterial({ color: '#7fe3f5', roughness: 0.25, metalness: 0, vertexColors: true, emissive: '#1aa6c9', emissiveIntensity: 0.18 });

function slabGeometry(poly: Poly): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < poly.length; i += 2) {
    const x = poly[i], y = -poly[i + 1];
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: DEPTH, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.16, bevelOffset: -0.16, bevelSegments: 3, curveSegments: 1, steps: 1,
  });
  geo.rotateX(-Math.PI / 2); // shape (x, -y) -> world (x, z=y); extrusion goes up +y
  geo.translate(0, TOP - DEPTH - 0.14, 0);
  // planar UVs for the snow cap, vertical gradient colours for the ice walls
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const deep = new THREE.Color('#1e8fc0'), top = new THREE.Color('#bff6ff'), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    uv.setXY(i, x * 0.16, z * 0.16);
    const t = THREE.MathUtils.clamp((y - (TOP - DEPTH)) / DEPTH, 0, 1);
    c.copy(deep).lerp(top, t * t);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

function foamGeometry(poly: Poly, inner: number, outer: number): THREE.BufferGeometry {
  const n = poly.length / 2;
  const [cx, cy] = polyCentroid(poly);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const k = i % n;
    const x = poly[k * 2], y = poly[k * 2 + 1];
    const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1;
    pos.push(x + (dx / d) * inner, 0.02, y + (dy / d) * inner);
    pos.push(x + (dx / d) * outer, 0.02, y + (dy / d) * outer);
    uv.push(i / n, 0, i / n, 1);
    if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const foamUniforms = { uTime: { value: 0 } };
const foamMat = new THREE.ShaderMaterial({
  uniforms: foamUniforms,
  transparent: true,
  depthWrite: false,
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform float uTime; varying vec2 vUv;
    void main(){
      float w = vUv.y;
      float wob = sin(vUv.x * 90.0 + uTime * 2.0) * 0.08 + sin(vUv.x * 37.0 - uTime * 1.3) * 0.1;
      float band = smoothstep(0.0, 0.12, w) * (1.0 - smoothstep(0.35 + wob, 0.75 + wob, w));
      float dots = step(0.82, fract(sin(floor(vUv.x * 300.0) * 12.9898 + floor(w * 6.0) * 78.233) * 43758.5453)) * (1.0 - w);
      float a = max(band * 0.85, dots * 0.6);
      gl_FragColor = vec4(vec3(1.0), a);
    }`,
});

const doomUniforms = { uTime: { value: 0 }, uAlpha: { value: 0 } };
const doomMat = new THREE.ShaderMaterial({
  uniforms: doomUniforms,
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `
    uniform float uTime; uniform float uAlpha; varying vec3 vW;
    void main(){
      float stripes = step(0.5, fract((vW.x + vW.z) * 1.1 - uTime * 0.6));
      float pulse = 0.55 + 0.45 * sin(uTime * 5.0);
      vec3 col = mix(vec3(0.35, 0.78, 1.0), vec3(0.2, 0.55, 0.95), stripes);
      gl_FragColor = vec4(col, (0.32 + 0.16 * pulse) * uAlpha);
    }`,
});

const crackMat = new THREE.MeshBasicMaterial({ color: '#1b6f9c', transparent: true, opacity: 0.95, depthWrite: false });

const TRACK_EXTENT = 8; // metres from origin covered by the track canvas
const TRACK_RES = 512;

export class FloeView {
  private trackCanvas: HTMLCanvasElement;
  private trackCtx: CanvasRenderingContext2D;
  private trackTex: THREE.CanvasTexture;
  private trackMesh: THREE.Mesh;
  private trackDirty = 0;
  private drifts: THREE.InstancedMesh;
  private driftData: Float32Array;
  private readonly m4 = new THREE.Matrix4();
  private readonly q4 = new THREE.Quaternion();
  private readonly e4 = new THREE.Euler();
  private readonly s4 = new THREE.Vector3();
  private readonly p4 = new THREE.Vector3();
  readonly group = new THREE.Group();
  private slab: THREE.Mesh;
  private foam: THREE.Mesh;
  private doom: THREE.Mesh | null = null;
  private crackLine: THREE.Mesh | null = null;
  private sinking: { mesh: THREE.Group; t: number; dir: THREE.Vector3; spin: number }[] = [];
  poly: Poly = [];
  crack: Crack | null = null;
  private doomTarget = 0;

  constructor() {
    const snow = snowMat.clone();
    snow.map = snowTexture();
    this.slab = new THREE.Mesh(new THREE.BufferGeometry(), [snow, iceMat]);
    this.slab.receiveShadow = true;
    this.foam = new THREE.Mesh(new THREE.BufferGeometry(), foamMat);
    this.foam.renderOrder = 1;
    this.group.add(this.slab, this.foam);
    // belly-slide tracks drawn into a canvas that is projected onto the snow
    this.trackCanvas = document.createElement('canvas');
    this.trackCanvas.width = this.trackCanvas.height = TRACK_RES;
    this.trackCtx = this.trackCanvas.getContext('2d')!;
    this.trackTex = new THREE.CanvasTexture(this.trackCanvas);
    this.trackTex.colorSpace = THREE.SRGBColorSpace;
    this.trackMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ map: this.trackTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
    this.trackMesh.position.y = TOP + 0.008;
    this.trackMesh.renderOrder = 1;
    this.group.add(this.trackMesh);
    // drifting ice chunks around the floe (midground depth + scale cue)
    const chunkGeo = new THREE.DodecahedronGeometry(1, 0);
    chunkGeo.scale(1, 0.32, 1);
    const n = 26;
    this.drifts = new THREE.InstancedMesh(chunkGeo, new THREE.MeshStandardMaterial({ color: '#f4fcff', roughness: 0.55, flatShading: true }), n);
    this.drifts.receiveShadow = true;
    this.driftData = new Float32Array(n * 5); // angle, radius, size, phase, spin
    for (let i = 0; i < n; i++) {
      this.driftData[i * 5] = Math.random() * Math.PI * 2;
      this.driftData[i * 5 + 1] = 7.5 + Math.random() * 9;
      this.driftData[i * 5 + 2] = 0.18 + Math.random() * Math.random() * 0.55;
      this.driftData[i * 5 + 3] = Math.random() * 10;
      this.driftData[i * 5 + 4] = (Math.random() - 0.5) * 0.4;
    }
    this.group.add(this.drifts);
  }

  /** Draw a soft belly-slide mark at world (x, z). */
  stamp(x: number, z: number, vx: number, vz: number): void {
    const k = TRACK_RES / (TRACK_EXTENT * 2);
    const px = (x + TRACK_EXTENT) * k, py = (z + TRACK_EXTENT) * k;
    const g = this.trackCtx;
    const ang = Math.atan2(vz, vx);
    g.save();
    g.translate(px, py);
    g.rotate(ang);
    g.fillStyle = 'rgba(120, 178, 214, 0.16)';
    g.beginPath();
    g.ellipse(0, 0, 0.34 * k, 0.24 * k, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
    this.trackDirty = 2;
  }

  /** Old tracks fade a little each round. */
  fadeTracks(): void {
    const g = this.trackCtx;
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(0, 0, TRACK_RES, TRACK_RES);
    g.globalCompositeOperation = 'source-over';
    this.trackDirty = 1;
  }

  clearTracks(): void {
    this.trackCtx.clearRect(0, 0, TRACK_RES, TRACK_RES);
    this.trackDirty = 1;
  }

  get topY(): number { return TOP; }

  setPoly(poly: Poly): void {
    if (poly.length === this.poly.length && poly.every((v, i) => v === this.poly[i])) return;
    this.poly = poly.slice();
    this.slab.geometry.dispose();
    this.slab.geometry = slabGeometry(poly);
    this.foam.geometry.dispose();
    this.foam.geometry = foamGeometry(poly, -0.05, 0.85);
    // track decal follows the floe outline, UVs map world -> canvas
    const shape = new THREE.Shape();
    for (let i = 0; i < poly.length; i += 2) {
      if (i === 0) shape.moveTo(poly[i], -poly[i + 1]); else shape.lineTo(poly[i], -poly[i + 1]);
    }
    const tg = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
    const tp = tg.getAttribute('position') as THREE.BufferAttribute;
    const tuv = tg.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < tp.count; i++) tuv.setXY(i, (tp.getX(i) + TRACK_EXTENT) / (TRACK_EXTENT * 2), 1 - (tp.getZ(i) + TRACK_EXTENT) / (TRACK_EXTENT * 2));
    this.trackMesh.geometry.dispose();
    this.trackMesh.geometry = tg;
  }

  /** Show the crack that will happen at the end of this round. */
  setCrack(c: Crack | null): void {
    const same = c && this.crack && c.nx === this.crack.nx && c.ny === this.crack.ny && c.d === this.crack.d;
    if (same || (!c && !this.crack)) return;
    this.crack = c;
    if (this.doom) { this.group.remove(this.doom); this.doom.geometry.dispose(); this.doom = null; }
    if (this.crackLine) { this.group.remove(this.crackLine); this.crackLine.geometry.dispose(); this.crackLine = null; }
    if (!c || this.poly.length < 6) { this.doomTarget = 0; return; }
    const piece = clipPoly(this.poly, c, -1);
    if (piece.length >= 6) {
      const shape = new THREE.Shape();
      for (let i = 0; i < piece.length; i += 2) {
        if (i === 0) shape.moveTo(piece[i], -piece[i + 1]); else shape.lineTo(piece[i], -piece[i + 1]);
      }
      const g = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
      this.doom = new THREE.Mesh(g, doomMat);
      this.doom.position.y = TOP + 0.015;
      this.doom.renderOrder = 2;
      this.group.add(this.doom);
    }
    this.crackLine = new THREE.Mesh(crackGeometry(this.poly, c), crackMat);
    this.crackLine.position.y = TOP + 0.025;
    this.crackLine.renderOrder = 3;
    this.group.add(this.crackLine);
    doomUniforms.uAlpha.value = 0;
    this.doomTarget = 1;
  }

  /** Break off a piece: it tilts, slides away and sinks. Returns the group so riders can be parented. */
  breakOff(piece: Poly, crack: Crack): THREE.Group {
    const g = new THREE.Group();
    if (piece.length >= 6) {
      const [cx, cy] = polyCentroid(piece);
      const mesh = new THREE.Mesh(slabGeometry(piece), this.slab.material);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.position.set(-cx, 0, -cy);
      g.position.set(cx, 0, cy);
      g.add(mesh);
      this.group.add(g);
      this.sinking.push({ mesh: g, t: 0, dir: new THREE.Vector3(crack.nx, 0, crack.ny), spin: (Math.random() - 0.5) * 0.6 });
    }
    this.setCrack(null);
    return g;
  }

  update(dt: number, time: number): void {
    foamUniforms.uTime.value = time;
    if (this.trackDirty > 0) { this.trackTex.needsUpdate = true; this.trackDirty--; }
    const d = this.driftData;
    for (let i = 0; i < this.drifts.count; i++) {
      d[i * 5] += dt * 0.012 * (i % 2 ? 1 : -1);
      const a = d[i * 5], r = d[i * 5 + 1], sz = d[i * 5 + 2], ph = d[i * 5 + 3];
      this.p4.set(Math.cos(a) * r, Math.sin(time * 1.3 + ph) * 0.04, Math.sin(a) * r);
      this.e4.set(Math.sin(time * 0.9 + ph) * 0.06, ph + time * d[i * 5 + 4], Math.cos(time * 1.1 + ph) * 0.06);
      this.q4.setFromEuler(this.e4);
      this.s4.set(sz * (1.2 + (i % 3) * 0.25), sz, sz);
      this.m4.compose(this.p4, this.q4, this.s4);
      this.drifts.setMatrixAt(i, this.m4);
    }
    this.drifts.instanceMatrix.needsUpdate = true;
    doomUniforms.uTime.value = time;
    doomUniforms.uAlpha.value += (this.doomTarget - doomUniforms.uAlpha.value) * Math.min(1, dt * 4);
    for (let i = this.sinking.length - 1; i >= 0; i--) {
      const s = this.sinking[i];
      s.t += dt;
      const t = s.t;
      s.mesh.position.addScaledVector(s.dir, dt * (0.9 + t * 0.6));
      s.mesh.rotation.z = -s.dir.x * Math.min(0.6, t * 0.5);
      s.mesh.rotation.x = s.dir.z * Math.min(0.6, t * 0.5);
      s.mesh.rotation.y += s.spin * dt;
      s.mesh.position.y = -(Math.max(0, t - 0.15) ** 2) * 0.9;
      if (t > 3.2) {
        this.group.remove(s.mesh);
        s.mesh.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m !== this.slab) m.geometry.dispose(); });
        this.sinking.splice(i, 1);
      }
    }
  }
}

/** A jagged crack strip along the chord where the crack plane meets the polygon. */
function crackGeometry(poly: Poly, c: Crack): THREE.BufferGeometry {
  // find the chord endpoints
  const pts: [number, number][] = [];
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const si = c.nx * poly[i * 2] + c.ny * poly[i * 2 + 1] - c.d;
    const sj = c.nx * poly[j * 2] + c.ny * poly[j * 2 + 1] - c.d;
    if (si <= 0 !== sj <= 0) {
      const t = si / (si - sj);
      pts.push([poly[i * 2] + (poly[j * 2] - poly[i * 2]) * t, poly[i * 2 + 1] + (poly[j * 2 + 1] - poly[i * 2 + 1]) * t]);
    }
  }
  const g = new THREE.BufferGeometry();
  if (pts.length < 2) return g;
  const [a, b] = pts;
  const segs = 22;
  const tx = b[0] - a[0], ty = b[1] - a[1];
  const len = Math.hypot(tx, ty) || 1;
  const px = -ty / len, py = tx / len;
  const pos: number[] = [], idx: number[] = [];
  let seed = Math.abs(Math.floor(c.d * 1000 + c.nx * 77));
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i <= segs; i++) {
    const f = i / segs;
    const j = i === 0 || i === segs ? 0 : (rnd() - 0.5) * 0.35;
    const w = 0.05 + 0.06 * Math.sin(f * Math.PI);
    const x = a[0] + tx * f + px * j, y = a[1] + ty * f + py * j;
    pos.push(x - px * w, 0, y - py * w, x + px * w, 0, y + py * w);
    if (i < segs) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}
