// Pooled, instanced particle bursts: splash droplets, snow puffs, impact stars, ice shards, ripple rings.
// No allocations per frame: all state lives in preallocated typed arrays.
import * as THREE from 'three';

class Burst {
  readonly mesh: THREE.InstancedMesh;
  private readonly n: number;
  private next = 0;
  private p: Float32Array; // x y z
  private v: Float32Array; // vx vy vz
  private life: Float32Array; // remaining, total
  private size: Float32Array;
  private rot: Float32Array; // angle, spin
  private gravity: number;
  private drag: number;
  private floorY: number;
  private grow: number; // >0: grows over life (puffs), 0: shrinks
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly s = new THREE.Vector3();
  private readonly t = new THREE.Vector3();
  private readonly c = new THREE.Color();

  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, n: number, gravity: number, drag: number, floorY: number, grow: number) {
    this.n = n;
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.p = new Float32Array(n * 3);
    this.v = new Float32Array(n * 3);
    this.life = new Float32Array(n * 2);
    this.size = new Float32Array(n);
    this.rot = new Float32Array(n * 2);
    this.gravity = gravity;
    this.drag = drag;
    this.floorY = floorY;
    this.grow = grow;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < n; i++) {
      this.mesh.setMatrixAt(i, zero);
      this.mesh.setColorAt(i, this.c.set('#ffffff'));
    }
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, color: THREE.ColorRepresentation): void {
    const i = this.next;
    this.next = (this.next + 1) % this.n;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
    this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    this.life[i * 2] = life; this.life[i * 2 + 1] = life;
    this.size[i] = size;
    this.rot[i * 2] = Math.random() * 6.28;
    this.rot[i * 2 + 1] = (Math.random() - 0.5) * 10;
    this.mesh.setColorAt(i, this.c.set(color));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt: number): void {
    let any = false;
    const damp = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.n; i++) {
      let l = this.life[i * 2];
      if (l <= 0) continue;
      any = true;
      l -= dt;
      this.life[i * 2] = l;
      if (l <= 0) {
        this.m.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, this.m);
        continue;
      }
      const k = i * 3;
      this.v[k + 1] -= this.gravity * dt;
      this.v[k] *= damp; this.v[k + 1] *= damp; this.v[k + 2] *= damp;
      this.p[k] += this.v[k] * dt; this.p[k + 1] += this.v[k + 1] * dt; this.p[k + 2] += this.v[k + 2] * dt;
      if (this.p[k + 1] < this.floorY) { this.p[k + 1] = this.floorY; this.v[k + 1] *= -0.25; this.v[k] *= 0.6; this.v[k + 2] *= 0.6; }
      this.rot[i * 2] += this.rot[i * 2 + 1] * dt;
      const f = l / this.life[i * 2 + 1]; // 1 -> 0
      const sc = this.grow > 0 ? this.size[i] * (1 + this.grow * (1 - f)) * Math.min(1, f * 3) : this.size[i] * Math.min(1, f * 2.2);
      this.e.set(this.rot[i * 2], this.rot[i * 2] * 0.7, 0);
      this.q.setFromEuler(this.e);
      this.s.setScalar(sc);
      this.t.set(this.p[k], this.p[k + 1], this.p[k + 2]);
      this.m.compose(this.t, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

function starGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 ? 0.42 : 1;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ExtrudeGeometry(s, { depth: 0.35, bevelEnabled: false }).center();
}

interface Ring { mesh: THREE.Mesh; t: number; dur: number; max: number; mat: THREE.MeshBasicMaterial }
interface Crown { mesh: THREE.Mesh; t: number; size: number; mat: THREE.MeshStandardMaterial }

/** Open water-crown shell with a jagged, cresting rim. */
function crownGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 0.55, 1, 18, 2, true);
  g.translate(0, 0.5, 0);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y > 0.99) {
      const a = Math.atan2(p.getZ(i), p.getX(i));
      const spike = 0.75 + 0.45 * Math.abs(Math.sin(a * 4.5)) + 0.2 * Math.sin(a * 11);
      p.setY(i, spike);
      p.setX(i, p.getX(i) * 1.25);
      p.setZ(i, p.getZ(i) * 1.25);
    }
  }
  g.computeVertexNormals();
  return g;
}

export class Vfx {
  readonly group = new THREE.Group();
  private drops: Burst;
  private puffs: Burst;
  private stars: Burst;
  private shards: Burst;
  private rings: Ring[] = [];
  private ringNext = 0;
  private crowns: Crown[] = [];
  private crownNext = 0;

  constructor() {
    const lit = (c: string, flat = true) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, flatShading: flat });
    this.drops = new Burst(new THREE.IcosahedronGeometry(1, 0), lit('#ffffff'), 220, 14, 0.4, -0.2, 0);
    this.puffs = new Burst(new THREE.IcosahedronGeometry(1, 0), lit('#ffffff'), 160, -0.4, 2.2, 0.0, 1.6);
    this.stars = new Burst(starGeometry(), new THREE.MeshBasicMaterial({ color: '#ffffff' }), 60, 6, 1.2, 0.2, 0);
    this.shards = new Burst(new THREE.TetrahedronGeometry(1, 0), lit('#bdf3ff'), 90, 12, 0.3, -0.3, 0);
    this.group.add(this.drops.mesh, this.puffs.mesh, this.stars.mesh, this.shards.mesh);
    const ringGeo = new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2);
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 4;
      this.group.add(mesh);
      this.rings.push({ mesh, t: 0, dur: 1, max: 1, mat });
    }
    const cg = crownGeometry();
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: '#e9fdff', roughness: 0.25, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, flatShading: true, emissive: '#7fe3f5', emissiveIntensity: 0.25 });
      const mesh = new THREE.Mesh(cg, mat);
      mesh.visible = false;
      mesh.renderOrder = 4;
      this.group.add(mesh);
      this.crowns.push({ mesh, t: 0, size: 1, mat });
    }
  }

  private crown(x: number, z: number, size: number): void {
    const c = this.crowns[this.crownNext];
    this.crownNext = (this.crownNext + 1) % this.crowns.length;
    c.mesh.position.set(x, -0.05, z);
    c.mesh.rotation.y = Math.random() * 6.28;
    c.mesh.visible = true;
    c.t = 0;
    c.size = size;
  }

  ring(x: number, y: number, z: number, max: number, dur: number, color: THREE.ColorRepresentation = '#ffffff'): void {
    const r = this.rings[this.ringNext];
    this.ringNext = (this.ringNext + 1) % this.rings.length;
    r.mesh.position.set(x, y, z);
    r.mesh.visible = true;
    r.t = 0; r.dur = dur; r.max = max;
    r.mat.color.set(color);
  }

  splash(x: number, z: number, power: number): void {
    const n = Math.min(40, 18 + Math.floor(power * 4));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1 + Math.random() * 2.5 + power * 0.25;
      const up = 4 + Math.random() * 4 + power * 0.4;
      const c = Math.random() < 0.5 ? '#ffffff' : '#bdf6ff';
      this.drops.emit(x, 0.1, z, Math.cos(a) * sp, up, Math.sin(a) * sp, 0.7 + Math.random() * 0.5, 0.07 + Math.random() * 0.07, c);
    }
    // a tall central plume
    for (let i = 0; i < 10; i++) this.drops.emit(x + (Math.random() - 0.5) * 0.3, 0.1, z + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.8, 7 + Math.random() * 3, (Math.random() - 0.5) * 0.8, 0.9, 0.12, '#ffffff');
    this.crown(x, z, 0.8 + Math.min(1, power / 6) * 0.6);
    this.ring(x, 0.04, z, 1.6 + power * 0.15, 0.7);
    this.ring(x, 0.04, z, 2.6 + power * 0.2, 1.1, '#dff9ff');
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2;
      this.puffs.emit(x + Math.cos(a) * 0.4, 0.15, z + Math.sin(a) * 0.4, Math.cos(a) * 0.8, 0.6, Math.sin(a) * 0.8, 0.9, 0.22, '#ffffff');
    }
  }

  impact(x: number, y: number, z: number, power: number, color: THREE.ColorRepresentation): void {
    const n = Math.min(9, 3 + Math.floor(power));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2 + Math.random() * 2 + power * 0.3;
      this.stars.emit(x, y + 0.4, z, Math.cos(a) * sp, 2 + Math.random() * 2.5, Math.sin(a) * sp, 0.45 + Math.random() * 0.2, 0.13 + Math.random() * 0.08, i % 3 === 0 ? color : '#ffe066');
    }
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * Math.PI * 2;
      this.puffs.emit(x, y + 0.15, z, Math.cos(a) * 1.4, 0.5, Math.sin(a) * 1.4, 0.5, 0.14, '#ffffff');
    }
    this.ring(x, y + 0.03, z, 1.2 + power * 0.12, 0.35, '#fff7c2');
  }

  /** Snow kicked up behind a sliding penguin. */
  trail(x: number, y: number, z: number, vx: number, vz: number): void {
    this.puffs.emit(x + (Math.random() - 0.5) * 0.4, y + 0.05, z + (Math.random() - 0.5) * 0.4, -vx * 0.15 + (Math.random() - 0.5) * 0.4, 0.5 + Math.random() * 0.5, -vz * 0.15 + (Math.random() - 0.5) * 0.4, 0.45, 0.06 + Math.random() * 0.06, '#ffffff');
  }

  shardsAlong(x0: number, z0: number, x1: number, z1: number, y: number): void {
    for (let i = 0; i < 26; i++) {
      const f = Math.random();
      const x = x0 + (x1 - x0) * f, z = z0 + (z1 - z0) * f;
      this.shards.emit(x, y, z, (Math.random() - 0.5) * 2, 2 + Math.random() * 3, (Math.random() - 0.5) * 2, 0.8 + Math.random() * 0.4, 0.05 + Math.random() * 0.07, Math.random() < 0.5 ? '#ffffff' : '#9fe6ff');
      if (i % 3 === 0) this.puffs.emit(x, y, z, 0, 0.6, 0, 0.7, 0.16, '#ffffff');
    }
  }

  snowPop(x: number, y: number, z: number): void {
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      this.puffs.emit(x, y, z, Math.cos(a) * 1.6, 1 + Math.random() * 1.5, Math.sin(a) * 1.6, 0.6, 0.1 + Math.random() * 0.08, '#ffffff');
    }
  }

  sparkle(x: number, y: number, z: number, color: THREE.ColorRepresentation): void {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      this.stars.emit(x, y, z, Math.cos(a) * 2, 3, Math.sin(a) * 2, 0.6, 0.1, color);
    }
  }

  update(dt: number): void {
    this.drops.update(dt);
    this.puffs.update(dt);
    this.stars.update(dt);
    this.shards.update(dt);
    for (const c of this.crowns) {
      if (!c.mesh.visible) continue;
      c.t += dt;
      const f = c.t / 0.75;
      if (f >= 1) { c.mesh.visible = false; continue; }
      // rise fast, crest, then collapse back into the sea
      const up = f < 0.35 ? 1 - (1 - f / 0.35) ** 3 : 1 - ((f - 0.35) / 0.65) ** 2;
      const spread = 0.5 + (1 - (1 - f) ** 2) * 0.9;
      c.mesh.scale.set(c.size * spread, Math.max(0.01, c.size * 1.5 * up), c.size * spread);
      c.mat.opacity = f < 0.6 ? 0.85 : 0.85 * (1 - (f - 0.6) / 0.4);
    }
    for (const r of this.rings) {
      if (!r.mesh.visible) continue;
      r.t += dt;
      const f = r.t / r.dur;
      if (f >= 1) { r.mesh.visible = false; continue; }
      const e = 1 - (1 - f) ** 3;
      r.mesh.scale.setScalar(0.2 + e * r.max);
      r.mat.opacity = (1 - f) * 0.9;
    }
  }
}
