// Per-seat visuals: penguin (procedurally animated), seal, ground ring, name tag and aim arrow.
import * as THREE from 'three';
import { clonePenguin, deepClone, type Models } from './models';

const arrowShape = (() => {
  const s = new THREE.Shape();
  // unit arrow pointing +x, length 1 (shaft is stretched separately)
  s.moveTo(0, -0.13);
  s.lineTo(0.62, -0.13);
  s.lineTo(0.62, -0.3);
  s.lineTo(1, 0);
  s.lineTo(0.62, 0.3);
  s.lineTo(0.62, 0.13);
  s.lineTo(0, 0.13);
  s.closePath();
  return s;
})();

export class AimArrow {
  readonly group = new THREE.Group();
  private fill: THREE.Mesh;
  private outline: THREE.Mesh;
  private dots: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  pop = 0;

  constructor(color: string) {
    const geo = new THREE.ShapeGeometry(arrowShape).rotateX(-Math.PI / 2);
    this.fill = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false, depthTest: false }));
    this.outline = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false, depthTest: false }));
    this.outline.scale.set(1.08, 1, 1.5);
    this.outline.position.x = -0.04;
    this.fill.renderOrder = 16;
    this.outline.renderOrder = 15;
    this.group.add(this.outline, this.fill);
    this.dots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.09, 10).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false, depthTest: false }), 14);
    this.dots.renderOrder = 15;
    this.dots.count = 0;
    this.group.add(this.dots);
    this.group.visible = false;
  }

  /** Point along (dx, dz) with given length in metres; trail dots up to `travel` metres. */
  set(x: number, y: number, z: number, dx: number, dz: number, len: number, travel: number): void {
    this.group.visible = true;
    this.group.position.set(x, y, z);
    this.group.rotation.y = Math.atan2(-dz, dx);
    const L = Math.max(0.35, len);
    const w = 0.85 + Math.min(1, len / 2) * 0.5;
    this.fill.scale.set(L, 1, w);
    this.fill.position.x = 0.5;
    this.outline.scale.set(L + 0.12, 1, w * 1.35);
    this.outline.position.x = 0.44;
    const n = Math.min(14, Math.floor(Math.max(0, travel - L - 0.5) / 0.45));
    this.dots.count = n;
    for (let i = 0; i < n; i++) {
      this.m.makeTranslation(0.5 + L + 0.35 + i * 0.45, 0, 0);
      this.dots.setMatrixAt(i, this.m);
    }
    this.dots.instanceMatrix.needsUpdate = true;
  }

  hide(): void {
    this.group.visible = false;
  }

  dispose(): void {
    this.fill.geometry.dispose();
    (this.fill.material as THREE.Material).dispose();
    (this.outline.material as THREE.Material).dispose();
    this.dots.geometry.dispose();
    (this.dots.material as THREE.Material).dispose();
    this.dots.dispose();
  }
}

function makeLabel(text: string, color: string, me = false): THREE.Sprite {
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  const font = '900 46px "Nunito Variable", system-ui, sans-serif';
  g.font = font;
  const w = Math.max(96, Math.ceil(g.measureText(text).width) + (me ? 40 : 58));
  c.width = w; c.height = 92;
  g.font = font;
  // snow-block tag with an ice-coloured lip and a little pointer
  const body = me ? color : 'rgba(255,255,255,0.97)';
  g.fillStyle = me ? 'rgba(0,0,0,0.25)' : '#8fd9ee';
  g.beginPath(); g.roundRect(3, 10, w - 6, 64, 30); g.fill();
  g.fillStyle = body;
  g.beginPath(); g.roundRect(3, 4, w - 6, 64, 30); g.fill();
  g.beginPath(); g.moveTo(w / 2 - 12, 66); g.lineTo(w / 2 + 12, 66); g.lineTo(w / 2, 86); g.closePath(); g.fill();
  if (!me) {
    g.fillStyle = color;
    g.beginPath(); g.arc(32, 36, 13, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = me ? '#ffffff' : '#16303a';
  g.textBaseline = 'middle';
  if (me) { g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,0.22)'; g.lineJoin = 'round'; g.strokeText(text, 20, 38); }
  g.fillText(text, me ? 20 : 52, 38);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sp.renderOrder = 20;
  const h = LABEL_H;
  sp.scale.set((w / 92) * h, h, 1);
  sp.center.set(0.5, 0);
  return sp;
}
const LABEL_H = 0.5;
/** Short screens (landscape phones) shrink the world: name tags get a boost to stay readable. Set on resize. */
export const labelOpts = { boost: 1 };

export type VisState = 'ice' | 'falling' | 'water' | 'hidden';

export class SeatActor {
  readonly seat: number;
  readonly root = new THREE.Group(); // ground position of the penguin
  readonly body = new THREE.Group(); // tilt / squash pivot
  readonly penguin: THREE.Object3D;
  readonly seal: THREE.Group;
  readonly ring: THREE.Mesh;
  readonly arrow: AimArrow;
  label: THREE.Sprite;
  private labelText = '';
  readonly color: string;
  state: VisState = 'hidden';
  // animation state
  yaw = 0;
  slide = 0; // 0 upright .. 1 belly-sliding
  squash = 0;
  squashDir = new THREE.Vector2(1, 0);
  fallT = 0;
  fallVel = new THREE.Vector3();
  heavy = false;
  heavyScale = 1;
  hop = 0;
  sealT = Math.random() * 10;
  sealPos = new THREE.Vector3();
  sealWant = new THREE.Vector3();
  sealSlap = 0;
  locked = false;
  me = false;
  windX = 0;
  windZ = 0;
  windP = 0;
  windT = 0;
  spinV = 0;
  private idleT = Math.random() * 10;

  constructor(seat: number, color: string, models: Models) {
    this.seat = seat;
    this.color = color;
    this.penguin = clonePenguin(models, color);
    this.body.add(this.penguin);
    this.root.add(this.body);
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.76, 36).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    this.ring.position.y = 0.012;
    this.ring.renderOrder = 2;
    this.root.add(this.ring);
    this.seal = new THREE.Group();
    const s = deepClone(models.seal);
    s.rotation.x = -0.62; // nose up, most of the back out of the water so it reads at game zoom
    s.position.set(0, -0.12, 0.42);
    this.seal.add(s);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.1, 8, 20).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color, roughness: 0.6 }));
    collar.position.set(0, 0.16, 0.14);
    this.seal.add(collar);
    this.seal.visible = false;
    this.arrow = new AimArrow(color);
    this.label = makeLabel('', color);
  }

  setName(name: string, me = false): void {
    if (name === this.labelText) return;
    this.labelText = name;
    const old = this.label;
    this.label = makeLabel(name, this.color, me);
    if (old.parent) { old.parent.add(this.label); old.parent.remove(old); }
    (old.material as THREE.SpriteMaterial).map?.dispose();
    old.material.dispose();
  }

  addTo(scene: THREE.Object3D): void {
    scene.add(this.root, this.seal, this.arrow.group, this.label);
  }

  removeFrom(scene: THREE.Object3D): void {
    scene.remove(this.root, this.seal, this.arrow.group, this.label);
  }

  /** Free GPU resources owned by this actor (shared model geometry is left alone). */
  dispose(): void {
    this.ring.geometry.dispose();
    (this.ring.material as THREE.Material).dispose();
    this.arrow.dispose();
    (this.label.material as THREE.SpriteMaterial).map?.dispose();
    this.label.material.dispose();
    this.penguin.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && (m.material as THREE.Material).name === 'Scarf') (m.material as THREE.Material).dispose(); });
    this.seal.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.geometry.type === 'TorusGeometry') { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
  }

  /** Called with a planar velocity when driven by playback. */
  drive(x: number, z: number, vx: number, vz: number, iceY: number, dt: number): void {
    this.root.position.set(x, iceY, z);
    const sp = Math.hypot(vx, vz);
    if (sp > 0.25) {
      const want = Math.atan2(vx, vz);
      let d = want - this.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.yaw += d * Math.min(1, dt * 14);
    }
    const slideWant = sp > 1.1 ? 1 : sp < 0.5 ? 0 : (sp - 0.5) / 0.6;
    this.slide += (slideWant - this.slide) * Math.min(1, dt * (slideWant > this.slide ? 16 : 5));
  }

  place(x: number, z: number, iceY: number): void {
    this.root.position.set(x, iceY, z);
  }

  faceToward(x: number, z: number, dt: number): void {
    const want = Math.atan2(x - this.root.position.x, z - this.root.position.z);
    let d = want - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.yaw += d * Math.min(1, dt * 6);
  }

  hit(nx: number, nz: number, power: number): void {
    this.squash = Math.min(1, 0.35 + power * 0.12);
    this.squashDir.set(nx, nz);
  }

  startFall(vx: number, vz: number): void {
    this.state = 'falling';
    this.fallT = 0;
    // until the server's seal position arrives, surface roughly where we went in
    this.sealWant.set(this.root.position.x + vx * 0.25, 0, this.root.position.z + vz * 0.25);
    this.fallVel.set(vx * 0.6, 3.2, vz * 0.6);
  }

  update(dt: number, camera: THREE.Camera): void {
    this.idleT += dt;
    this.sealT += dt;
    const pen = this.root.visible;
    if (this.state === 'falling') {
      this.fallT += dt;
      this.fallVel.y -= 16 * dt;
      this.root.position.addScaledVector(this.fallVel, dt);
      if (this.root.position.y < -0.2) {
        this.fallVel.multiplyScalar(0.85);
        this.fallVel.y = Math.max(this.fallVel.y, -2.5);
      }
      this.body.rotation.x += dt * 9;
      this.body.rotation.z += dt * 4;
      if (this.fallT > 0.9) {
        this.root.visible = false;
        // surface as a seal where the server put us
        this.state = 'water';
        this.sealPos.copy(this.sealWant);
        this.body.rotation.set(0, 0, 0);
      }
    } else if (pen) {
      // squash & stretch + belly slide + idle bob
      this.squash *= Math.exp(-dt * 9);
      const breathe = Math.sin(this.idleT * 3.1) * 0.025 * (1 - this.slide);
      const ready = this.locked ? 0.06 : 0;
      const sq = this.squash * Math.cos(this.idleT * 40) ;
      const hs = this.heavyScale += ((this.heavy ? 1.22 : 1) - this.heavyScale) * Math.min(1, dt * 6);
      this.body.scale.set(hs * (1 + sq * 0.35), (1 + breathe - ready) * (1 - sq * 0.3), hs * (1 + sq * 0.35));
      // anticipation: lean back against the aim while arrows are revealed
      this.windT += ((this.windP > 0 ? 1 : 0) - this.windT) * Math.min(1, dt * 10);
      if (this.windP > 0) this.faceToward(this.root.position.x + this.windX, this.root.position.z + this.windZ, dt * 3);
      this.spinV *= Math.exp(-dt * 2.5);
      this.yaw += this.spinV * dt;
      const lean = -this.windT * (0.25 + this.windP * 0.3);
      this.body.rotation.set(this.slide * 1.35 + lean, this.yaw, Math.sin(this.idleT * 2.2) * 0.04 * (1 - this.slide), 'YXZ');
      if (this.windT > 0.01) this.body.scale.y *= 1 - this.windT * this.windP * 0.18;
      this.body.position.set(-this.windX * this.windT * this.windP * 0.22, this.slide * 0.18 + Math.max(0, Math.sin(this.hop * Math.PI)) * 0.8, -this.windZ * this.windT * this.windP * 0.22);
      if (this.hop > 0) this.hop = Math.max(0, this.hop - dt * 2.2);
    }
    this.ring.visible = this.state === 'ice';
    (this.ring.material as THREE.MeshBasicMaterial).opacity = this.me ? 0.95 : 0.7;
    // seal bobbing in the water
    if (this.state === 'water') {
      this.seal.visible = true;
      this.sealPos.lerp(this.sealWant, Math.min(1, dt * 2));
      this.seal.position.set(this.sealPos.x, Math.sin(this.sealT * 2.4) * 0.07 + this.sealSlap * 0.5, this.sealPos.z);
      this.sealSlap *= Math.exp(-dt * 5);
      this.seal.rotation.set(0, Math.atan2(-this.sealPos.x, -this.sealPos.z) + Math.sin(this.sealT * 0.9) * 0.2, Math.sin(this.sealT * 1.7) * 0.08);
    } else this.seal.visible = false;
    // label floats above whichever body is visible
    const lp = this.state === 'water' ? this.seal.position : this.root.position;
    this.label.visible = this.labelText !== '' && (this.state === 'ice' || this.state === 'water');
    this.label.position.set(lp.x, lp.y + (this.state === 'water' ? 1.35 : 1.5 + this.body.position.y), lp.z);
    // keep the tag a constant on-screen size-ish
    const dist = camera.position.distanceTo(this.label.position);
    const k = (dist / 22) * labelOpts.boost;
    this.label.scale.y = LABEL_H * k;
    const map = (this.label.material as THREE.SpriteMaterial).map;
    if (map) this.label.scale.x = ((map.image as HTMLCanvasElement).width / 92) * LABEL_H * k;
  }
}

export class FishActor {
  readonly obj: THREE.Object3D;
  id = 0;
  t = Math.random() * 10;
  gone = false;
  goneT = 0;
  constructor(models: Models) {
    this.obj = deepClone(models.fish);
  }
  update(dt: number, iceY: number): void {
    this.t += dt;
    if (this.gone) {
      this.goneT += dt;
      this.obj.position.y += dt * 3;
      this.obj.scale.setScalar(Math.max(0, 1 - this.goneT * 3));
      this.obj.visible = this.goneT < 0.35;
      return;
    }
    // flop!
    const flop = Math.max(0, Math.sin(this.t * 5)) ;
    this.obj.position.y = iceY + 0.05 + flop * 0.12;
    this.obj.rotation.set(0, this.t * 0.4, Math.PI / 2 + Math.sin(this.t * 10) * 0.25 * flop);
  }
}
