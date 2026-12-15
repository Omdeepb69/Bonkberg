// Client game: mirrors server room state into the 3D world, plays back resolved trajectories, handles slingshot input.
import * as THREE from 'three';
import { LAUNCH_SPEED, ICE_DECEL, FISH_MASS, PLAYER_COLORS, SAMPLE_DT, SNOWBALL_R } from '../shared/constants';
import { polyCentroid, pointInPoly, type Poly } from '../shared/floe';
import type { Aim, ReplayPayload, ResolvePayload, RoomView } from '../shared/protocol';
import type { SimEvent } from '../shared/sim';
import { sfx } from './audio';
import { FishActor, SeatActor } from './world/actors';
import { FloeView } from './world/floe';
import { deepClone, type Models } from './world/models';
import { Stage } from './world/stage';
import { Vfx } from './world/vfx';

interface Playback {
  data: { bodies: ResolvePayload['bodies']; frames: number[]; frameCount: number; events: SimEvent[]; aims: Aim[] };
  resolve: ResolvePayload | null; // null for replays
  playAt: number; // local performance.now() ms when frames start
  t: number;
  ev: number;
  started: boolean;
  speed: number;
  slow: number;
  hitstop: number;
  rush: boolean; // the next plan has started: hurry to the end, no hitstop/slow-mo
  done: boolean;
  fallen: Set<number>;
  snowHidden: Set<number>;
  onDone?: () => void;
}

const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpS = new THREE.Vector2();

export class Game {
  readonly stage: Stage;
  readonly floe = new FloeView();
  readonly vfx = new Vfx();
  private models: Models;
  private actors = new Map<number, SeatActor>();
  private actorList: SeatActor[] = []; // array mirror for allocation-free per-frame loops
  private fishList: FishActor[] = [];
  private fish = new Map<number, FishActor>();
  private snowballs: THREE.Mesh[] = [];
  room: RoomView | null = null;
  mySeat = -1;
  private pb: Playback | null = null;
  private time = 0;
  private lastTick = -1;
  private whale: { obj: THREE.Object3D; mixer: THREE.AnimationMixer | null; t: number; a: number } | null = null;
  // input
  private drag: { id: number; sx: number; sy: number; x: number; y: number; moved: boolean } | null = null;
  myAim: Aim | null = null;
  onAim: (a: { kind: 'slide' | 'snow' | 'bump'; x: number; y: number; ang: number }) => void = () => {};
  onEvent: (type: string, data?: unknown) => void = () => {};
  serverNow: () => number = () => Date.now();
  private aimPower = 0;
  private lastStretchSfx = 0;
  bumpMarker: THREE.Mesh;
  demo = false;

  constructor(canvas: HTMLCanvasElement, models: Models) {
    this.stage = new Stage(canvas);
    this.models = models;
    this.stage.scene.add(this.floe.group, this.vfx.group);
    const snowGeo = new THREE.IcosahedronGeometry(SNOWBALL_R * 1.3, 1);
    const snowMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true });
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(snowGeo, snowMat);
      m.castShadow = true;
      m.visible = false;
      this.snowballs.push(m);
      this.stage.scene.add(m);
    }
    this.bumpMarker = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.15, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthWrite: false }));
    this.bumpMarker.visible = false;
    this.bumpMarker.renderOrder = 7;
    this.stage.scene.add(this.bumpMarker);
    this.scenery();
    this.bindInput(canvas);
    window.addEventListener('resize', () => this.stage.resize());
  }

  /** Distant icebergs, a little island and a whale: the world beyond the floe. */
  private scenery(): void {
    const iceMat = new THREE.MeshStandardMaterial({ color: '#e9fbff', roughness: 0.5, flatShading: true, vertexColors: true });
    const rng = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
    const spots: [number, number, number][] = [[-16, -26, 3.2], [19, -30, 4.2], [-28, -12, 2.4], [27, -10, 2.2], [6, -44, 5.5], [-9, -40, 3], [-24, 14, 2], [25, 16, 2.6]];
    for (const [x, z, s] of spots) {
      const g = new THREE.IcosahedronGeometry(1, 1);
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      const col = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        const k = 0.75 + rng() * 0.5;
        p.setXYZ(i, p.getX(i) * k * 1.3, y > 0 ? y * (0.9 + rng() * 0.8) : y * 0.4, p.getZ(i) * k);
        const top = y > 0.3;
        col.set(top ? [1, 1, 1] : [0.62, 0.9, 1], i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, iceMat);
      m.position.set(x, -0.1, z);
      m.scale.setScalar(s);
      m.rotation.y = rng() * 6;
      this.stage.scene.add(m);
    }
    // a snowy islet with CC0 pines, bushes and rocks far behind
    const islet = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(5, 6.5, 1.2, 9), new THREE.MeshStandardMaterial({ color: '#f5fbff', roughness: 0.9, flatShading: true }));
    base.position.y = 0.2;
    islet.add(base);
    const put = (o: THREE.Object3D, x: number, z: number, s: number) => { const c = o.clone(); c.position.set(x, 0.8, z); c.scale.setScalar(s); c.rotation.y = rng() * 6; islet.add(c); };
    put(this.models.pine, -1.5, -0.5, 4.2); put(this.models.pine, 1.2, -1.4, 3.4); put(this.models.pine, 2.6, 0.6, 2.8);
    put(this.models.bush, -2.8, 1.5, 1.6); put(this.models.bush, 0.3, 1.8, 1.3);
    put(this.models.rock, 3.4, 2.2, 1.5); put(this.models.rock, -3.6, -1.6, 2);
    islet.position.set(-22, 0, -38);
    this.stage.scene.add(islet);
    const whale = deepClone(this.models.whale);
    whale.visible = false;
    this.stage.scene.add(whale);
    let mixer: THREE.AnimationMixer | null = null;
    if (this.models.whaleClip) {
      mixer = new THREE.AnimationMixer(whale);
      mixer.clipAction(this.models.whaleClip).play();
    }
    this.whale = { obj: whale, mixer, t: -6, a: 0 };
  }

  /** Compile every material up front (pooled VFX, arrows, seals start hidden) so the first splash doesn't hitch. */
  warmUp(): void {
    const temp = new SeatActor(99, '#ffffff', this.models);
    temp.addTo(this.stage.scene);
    temp.arrow.set(0, 0.4, 0, 1, 0, 1, 3);
    temp.seal.visible = true;
    const fish = new FishActor(this.models);
    this.stage.scene.add(fish.obj);
    const hidden: THREE.Object3D[] = [];
    this.stage.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    if (this.floe.poly.length < 6) this.floe.setPoly(demoFloe());
    this.floe.setCrack({ nx: 1, ny: 0, d: 2 });
    const piece = this.floe.breakOff([2, -2, 4, 0, 2, 2], { nx: 1, ny: 0, d: 2 });
    this.vfx.splash(0, 0, 3); this.vfx.impact(0, 0.3, 0, 3, '#fff'); this.vfx.shardsAlong(0, 0, 1, 1, 0.3);
    this.stage.renderer.compile(this.stage.scene, this.stage.camera);
    this.stage.render();
    for (const o of hidden) o.visible = false;
    piece.visible = false;
    this.floe.setCrack(null);
    temp.removeFrom(this.stage.scene);
    temp.dispose();
    this.stage.scene.remove(fish.obj);
  }

  // ---------------- room sync ----------------
  setRoom(room: RoomView): void {
    const t0 = performance.now();
    this.setRoomInner(room);
    const dt = performance.now() - t0;
    if (dt > 20) console.warn('long setRoom', dt.toFixed(0), 'ms', room.phase);
  }

  private setRoomInner(room: RoomView): void {
    const prevPhase = this.room?.phase;
    if (room.phase === 'plan' && this.pb && this.pb.resolve) {
      const behind = ((performance.now() - this.pb.playAt) / 1000) * this.pb.speed - this.pb.t;
      if (behind > 0.5) this.finishPlayback();
      else this.pb.rush = true;
    }
    this.room = room;
    // actors for every seat
    const seen = new Set<number>();
    for (const p of room.players) {
      seen.add(p.seat);
      let a = this.actors.get(p.seat);
      if (!a || a.color !== PLAYER_COLORS[p.color]) {
        if (a) { a.removeFrom(this.stage.scene); a.dispose(); }
        a = new SeatActor(p.seat, PLAYER_COLORS[p.color], this.models);
        a.addTo(this.stage.scene);
        this.actors.set(p.seat, a);
      }
      a.setName(p.seat === this.mySeat ? (p.name ? 'You' : '') : p.name, p.seat === this.mySeat);
      a.me = p.seat === this.mySeat;
      a.locked = p.locked && room.phase === 'plan';
    }
    for (const [seat, a] of this.actors) if (!seen.has(seat)) { a.removeFrom(this.stage.scene); a.dispose(); this.actors.delete(seat); }
    if (room.phase === 'plan' && prevPhase !== 'plan') { this.myAim = null; this.lastTick = -1; if (room.round === 1) this.floe.clearTracks(); }
    this.actorList = [...this.actors.values()];
    if (!this.pb) this.syncIdle(prevPhase !== room.phase);
  }

  /** Put everything where the room says (used whenever no playback is running). */
  private syncIdle(phaseChanged: boolean): void {
    const room = this.room;
    if (!room) return;
    const lobbyDemo = room.phase === 'lobby';
    if (room.floe.length >= 6) this.floe.setPoly(room.floe);
    else if (this.floe.poly.length < 6 || lobbyDemo) this.floe.setPoly(demoFloe());
    this.floe.setCrack(room.phase === 'plan' ? room.crack : null);
    const [cx, cy] = polyCentroid(this.floe.poly);
    let maxR = 0;
    for (let i = 0; i < this.floe.poly.length; i += 2) maxR = Math.max(maxR, Math.hypot(this.floe.poly[i] - cx, this.floe.poly[i + 1] - cy));
    this.stage.setFloeBounds(cx, cy, maxR, this.time < 0.1);
    const iceY = this.floe.topY;
    room.players.forEach((p, i) => {
      const a = this.actors.get(p.seat)!;
      a.heavy = p.heavy;
      if (lobbyDemo) {
        const ang = (i / Math.max(1, room.players.length)) * Math.PI * 2 + 0.4;
        a.root.visible = true;
        a.state = 'ice';
        a.place(Math.cos(ang) * 2.2, Math.sin(ang) * 2.2, iceY);
        a.faceToward(a.root.position.x * 0.3, a.root.position.z + 6, 10); // say hi to the camera
        return;
      }
      if (p.state === 'penguin') {
        if (a.state !== 'ice') {
          a.state = 'ice';
          a.root.visible = true;
          a.body.rotation.set(0, 0, 0);
          if (phaseChanged) a.hop = 1;
        }
        a.place(p.x, p.y, iceY);
        a.slide = 0;
      } else if (p.state === 'seal') {
        a.sealWant.set(p.x, 0, p.y);
        if (a.state === 'falling') return; // let the tumble + splash finish; the actor turns into a seal itself
        a.root.visible = false;
        if (a.state !== 'water') {
          a.state = 'water';
          a.sealPos.set(p.x, 0, p.y);
        }
      } else {
        a.state = 'hidden';
        a.root.visible = false;
      }
    });
    // fish
    const fishIds = new Set(room.fish.map((f) => f.id));
    for (const [id, f] of this.fish) if (!fishIds.has(id) && !f.gone) { this.stage.scene.remove(f.obj); this.fish.delete(id); }
    for (const fv of room.fish) {
      let f = this.fish.get(fv.id);
      if (!f) {
        f = new FishActor(this.models);
        f.id = fv.id;
        this.fish.set(fv.id, f);
        this.stage.scene.add(f.obj);
        this.vfx.snowPop(fv.x, iceY + 0.2, fv.y);
      }
      f.obj.position.set(fv.x, iceY, fv.y);
    }
  }

  // ---------------- reveal + playback ----------------
  reveal(data: ResolvePayload, playAtServer: number): void {
    const localPlay = performance.now() + (playAtServer - this.serverNow());
    if (this.pb) this.finishPlayback(); // never strand a previous playback (slow device / late tab)
    this.drag = null;
    this.bumpMarker.visible = false;
    this.floe.setCrack(data.crack);
    this.startPlayback({ data, resolve: data, playAt: localPlay, speed: 1 });
    // show everyone's aims at once
    this.showAims(data.aims);
    sfx.reveal();
    this.onEvent('reveal');
  }

  playReplay(r: ReplayPayload, onDone: () => void): void {
    if (this.pb) this.finishPlayback();
    this.floe.setPoly(r.floe);
    this.floe.setCrack(null);
    for (const a of this.actors.values()) { a.state = 'hidden'; a.root.visible = false; a.arrow.hide(); }
    for (const f of this.fish.values()) this.stage.scene.remove(f.obj);
    this.fish.clear();
    for (let i = 0; i < r.bodies.length; i++) {
      const b = r.bodies[i];
      const a = this.actors.get(b.seat);
      if (!a || b.kind !== 'p') continue;
      a.state = 'ice';
      a.root.visible = true;
      a.body.rotation.set(0, 0, 0);
      a.place(r.frames[i * 2], r.frames[i * 2 + 1], this.floe.topY);
    }
    const [cx, cy] = polyCentroid(r.floe);
    this.stage.setFloeBounds(cx, cy, 5.5);
    this.showAims(r.aims);
    this.startPlayback({ data: r, resolve: null, playAt: performance.now() + 700, speed: 0.6, onDone });
  }

  private startPlayback(o: { data: Playback['data']; resolve: ResolvePayload | null; playAt: number; speed: number; onDone?: () => void }): void {
    this.pb = { ...o, t: 0, ev: 0, started: false, slow: 0, hitstop: 0, rush: false, done: false, fallen: new Set(), snowHidden: new Set() };
    if (o.resolve) this.floe.fadeTracks(); else this.floe.clearTracks();
  }

  private showAims(aims: Aim[]): void {
    for (const a of this.actors.values()) a.arrow.hide();
    for (const aim of aims) {
      const actor = this.actors.get(aim.seat);
      if (!actor) continue;
      const p = this.room?.players.find((x) => x.seat === aim.seat);
      const y = this.floe.topY + 0.03;
      if (aim.kind === 'slide') {
        const len = Math.hypot(aim.x, aim.y);
        if (len < 0.04) continue;
        const v = (LAUNCH_SPEED * len) / (p?.heavy ? FISH_MASS : 1);
        actor.arrow.set(actor.root.position.x, y, actor.root.position.z, aim.x / len, aim.y / len, 0.5 + len * 1.9, (v * v) / (2 * ICE_DECEL));
        actor.windX = aim.x / len; actor.windZ = aim.y / len; actor.windP = len;
      } else if (aim.kind === 'snow') {
        const len = Math.hypot(aim.x, aim.y);
        if (len < 0.04) continue;
        actor.arrow.set(actor.sealPos.x, this.floe.topY + 0.06, actor.sealPos.z, aim.x / len, aim.y / len, 0.6 + len * 1.4, 3 + len * 6);
      } else {
        const [cx, cy] = polyCentroid(this.floe.poly);
        actor.sealWant.set(cx + Math.cos(aim.ang) * 20, 0, cy + Math.sin(aim.ang) * 20);
      }
      actor.arrow.pop = 1;
    }
  }

  private updatePlayback(dt: number): void {
    const pb = this.pb!;
    const now = performance.now();
    if (!pb.started) {
      if (now < pb.playAt) return;
      pb.started = true;
      for (const a of this.actors.values()) { a.arrow.hide(); if (a.windP > 0) { a.hit(a.windX, a.windZ, 1 + a.windP * 3); a.windP = 0; } }
      let n = 0;
      for (const aim of pb.data.aims) if (Math.hypot(aim.x, aim.y) > 0.04) n++;
      sfx.launch(n);
      if (pb.data.aims.some((a) => a.kind === 'snow')) sfx.snowThrow();
      this.stage.addTrauma(0.12);
      this.onEvent('launch');
    }
    // hitstop freezes the playback clock, then we catch up slightly faster
    if (pb.rush) {
      pb.hitstop = 0; pb.slow = 0;
      pb.t += dt * pb.speed * 3;
    } else if (pb.hitstop > 0) {
      pb.hitstop -= dt;
    } else if (pb.slow > 0) {
      pb.slow -= dt;
      pb.t += dt * pb.speed * 0.35;
    } else {
      const behind = ((now - pb.playAt) / 1000) * pb.speed - pb.t;
      pb.t += dt * pb.speed * (behind > 0.05 ? 1.35 : 1);
    }
    const d = pb.data;
    const nb = d.bodies.length;
    const maxT = (d.frameCount - 1) * SAMPLE_DT;
    const t = Math.min(pb.t, maxT);
    const f = t / SAMPLE_DT;
    const i0 = Math.min(d.frameCount - 1, Math.floor(f));
    const i1 = Math.min(d.frameCount - 1, i0 + 1);
    const a = f - i0;
    const iceY = this.floe.topY;
    // events
    while (pb.ev < d.events.length && d.events[pb.ev].t <= pb.t) this.fire(d.events[pb.ev++], pb);
    for (let b = 0; b < nb; b++) {
      const info = d.bodies[b];
      const x0 = d.frames[(i0 * nb + b) * 2], z0 = d.frames[(i0 * nb + b) * 2 + 1];
      const x1 = d.frames[(i1 * nb + b) * 2], z1 = d.frames[(i1 * nb + b) * 2 + 1];
      const x = x0 + (x1 - x0) * a, z = z0 + (z1 - z0) * a;
      const vx = (x1 - x0) / SAMPLE_DT, vz = (z1 - z0) / SAMPLE_DT;
      if (info.kind === 'p') {
        const actor = this.actors.get(info.seat);
        if (!actor || pb.fallen.has(info.seat)) continue;
        actor.drive(x, z, vx, vz, iceY, dt);
        const sp = Math.hypot(vx, vz);
        if (sp > 1.5 && Math.random() < sp * dt * 3) this.vfx.trail(x, iceY, z, vx, vz);
        if (sp > 0.6) this.floe.stamp(x, z, vx, vz);
      } else {
        const ball = this.snowballs[b % this.snowballs.length];
        if (pb.snowHidden.has(b)) { ball.visible = false; continue; }
        ball.visible = pb.started;
        // lobbed: a little arc over the first part of the flight
        const x0b = d.frames[b * 2], z0b = d.frames[b * 2 + 1];
        const flown = Math.hypot(x - x0b, z - z0b);
        ball.position.set(x, 0.35 + Math.sin(Math.min(1, flown / 6) * Math.PI) * 1.2 + (flown > 6 ? iceY : 0), z);
        ball.rotation.x += dt * 12;
      }
    }
    if (pb.t >= maxT + 0.05 && pb.hitstop <= 0) this.finishPlayback();
  }

  private fire(e: SimEvent, pb: Playback): void {
    const iceY = this.floe.topY;
    const replay = !pb.resolve;
    switch (e.type) {
      case 'hit': {
        const A = this.actors.get(e.a), B = this.actors.get(e.b);
        const nx = (B?.root.position.x ?? 0) - (A?.root.position.x ?? 0), nz = (B?.root.position.z ?? 0) - (A?.root.position.z ?? 0);
        const n = Math.hypot(nx, nz) || 1;
        A?.hit(nx / n, nz / n, e.power);
        B?.hit(nx / n, nz / n, e.power);
        if (B && e.power > 2) B.spinV += (Math.random() < 0.5 ? -1 : 1) * e.power * 3.5;
        this.vfx.impact(e.x, iceY, e.y, e.power, B?.color ?? '#ffffff');
        sfx.bonk(e.power);
        this.stage.addTrauma(Math.min(0.55, 0.12 + e.power * 0.06));
        if (e.power > 2.2) { pb.hitstop = Math.min(0.11, 0.04 + e.power * 0.012); this.stage.zoomPunch = Math.min(1, e.power / 6); }
        this.onEvent('hit', e);
        break;
      }
      case 'splash': {
        pb.fallen.add(e.a);
        const A = this.actors.get(e.a);
        if (A) {
          const d = pb.data;
          const bi = d.bodies.findIndex((b) => b.kind === 'p' && b.seat === e.a);
          const nb = d.bodies.length;
          const fi = Math.min(d.frameCount - 1, Math.floor(e.t / SAMPLE_DT));
          const fj = Math.max(0, fi - 1);
          const vx = (d.frames[(fi * nb + bi) * 2] - d.frames[(fj * nb + bi) * 2]) / SAMPLE_DT;
          const vz = (d.frames[(fi * nb + bi) * 2 + 1] - d.frames[(fj * nb + bi) * 2 + 1]) / SAMPLE_DT;
          A.startFall(vx, vz);
          window.setTimeout(() => { this.vfx.splash(e.x, e.y, e.power); }, 180 / pb.speed);
        }
        sfx.splash(e.power);
        this.stage.addTrauma(0.35);
        if (replay) pb.slow = 0.9;
        else {
          // match-deciding splash: brief slow-mo + punch-in
          let onIce = 0;
          for (const b of pb.data.bodies) if (b.kind === 'p' && !pb.fallen.has(b.seat)) onIce++;
          if (onIce <= 1 && pb.slow <= 0) { pb.slow = 0.55; this.stage.zoomPunch = 1; }
        }
        this.onEvent('splash', e);
        break;
      }
      case 'fish': {
        const f = this.fish.get(e.fish);
        if (f) { f.gone = true; f.goneT = 0; }
        this.vfx.sparkle(e.x, iceY + 0.4, e.y, '#ff8fb1');
        sfx.fish();
        const A = this.actors.get(e.a);
        if (A) { A.heavy = true; A.hit(0, 1, 2); }
        this.onEvent('fish', e);
        break;
      }
      case 'bump': {
        const A = this.actors.get(e.by);
        if (A) { A.sealSlap = 1; A.sealWant.set(e.x * 1.12, 0, e.y * 1.12); }
        this.vfx.ring(e.x, iceY + 0.03, e.y, 2.6, 0.5, '#ffffff');
        this.vfx.shardsAlong(e.x - 0.6, e.y, e.x + 0.6, e.y, iceY);
        sfx.slap();
        this.stage.addTrauma(0.3);
        break;
      }
      case 'snowhit': {
        pb.snowHidden.add(e.body);
        this.vfx.snowPop(e.x, iceY + 0.5, e.y);
        sfx.snowHit();
        const A = this.actors.get(e.a);
        A?.hit(1, 0, e.power * 0.6);
        this.stage.addTrauma(0.2);
        break;
      }
      case 'snowend': {
        pb.snowHidden.add(e.body);
        this.vfx.snowPop(e.x, 0.3, e.y);
        break;
      }
    }
  }

  private finishPlayback(): void {
    const t0 = performance.now();
    this.finishPlaybackInner();
    const d = performance.now() - t0;
    if (d > 20) console.warn('long finishPlayback', d.toFixed(0), 'ms');
  }

  private finishPlaybackInner(): void {
    const pb = this.pb!;
    this.pb = null;
    for (const s of this.snowballs) s.visible = false;
    const r = pb.resolve;
    if (r) {
      const iceY = this.floe.topY;
      if (r.crack && r.brokenPiece.length >= 6) {
        const piece = this.floe.breakOff(r.brokenPiece, r.crack);
        this.floe.setPoly(r.newFloe);
        // anyone standing on the doomed side rides it down
        for (const c of r.crackFalls) {
          const a = this.actors.get(c.seat);
          if (!a) continue;
          a.startFall(r.crack.nx * 1.5, r.crack.ny * 1.5);
          window.setTimeout(() => this.vfx.splash(c.x + r.crack!.nx, c.y + r.crack!.ny, 3), 500);
        }
        // crack shards along the chord
        const ch = chord(r.newFloe, r.brokenPiece);
        if (ch) this.vfx.shardsAlong(ch[0], ch[1], ch[2], ch[3], iceY + 0.1);
        sfx.crack();
        if (r.crackFalls.length) window.setTimeout(() => sfx.splash(3), 450);
        this.stage.addTrauma(0.45);
        void piece;
      }
      for (const rj of r.rejoin) {
        const a = this.actors.get(rj.seat);
        if (!a) continue;
        a.state = 'ice';
        a.root.visible = true;
        a.body.rotation.set(0, 0, 0);
        a.place(rj.x, rj.y, iceY);
        a.hop = 1;
        this.vfx.splash(rj.x, rj.y, 1);
        sfx.rejoin();
      }
      this.onEvent('resolved', r);
      this.syncIdle(true);
    } else {
      window.setTimeout(() => pb.onDone?.(), 900);
    }
  }

  // ---------------- input: slingshot ----------------
  private myActor(): SeatActor | undefined {
    return this.actors.get(this.mySeat);
  }

  private me(): RoomView['players'][number] | undefined {
    const ps = this.room?.players;
    if (!ps) return undefined;
    for (let i = 0; i < ps.length; i++) if (ps[i].seat === this.mySeat) return ps[i];
    return undefined;
  }

  private myState(): 'penguin' | 'seal' | 'out' | null {
    return this.me()?.state ?? null;
  }

  canAim(): boolean {
    const p = this.me();
    return !!p && this.room?.phase === 'plan' && !p.locked && !this.myAim && (p.state === 'penguin' || p.state === 'seal') && !this.pb;
  }

  private bindInput(el: HTMLCanvasElement): void {
    el.addEventListener('pointerdown', (e) => {
      sfx.unlock();
      if (!this.canAim() || this.drag) return;
      el.setPointerCapture(e.pointerId);
      this.drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false };
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.drag || e.pointerId !== this.drag.id) return;
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
      if (Math.hypot(e.clientX - this.drag.sx, e.clientY - this.drag.sy) > 10) this.drag.moved = true;
    });
    const end = (e: PointerEvent) => {
      if (!this.drag || e.pointerId !== this.drag.id) return;
      const d = this.drag;
      this.drag = null;
      const actor = this.myActor();
      if (actor) actor.arrow.hide();
      if (!this.canAim()) return;
      const st = this.myState();
      const aim = this.aimFrom(d);
      if (st === 'seal' && !d.moved) {
        // tap on the ice: tip the edge there
        if (this.stage.screenToGround(d.x, d.y, tmpV) && pointInPoly(this.floe.poly, tmpV.x, tmpV.z)) {
          const [cx, cy] = polyCentroid(this.floe.poly);
          const ang = Math.atan2(tmpV.z - cy, tmpV.x - cx);
          this.lock({ kind: 'bump', x: 0, y: 0, ang });
          this.bumpMarker.position.set(tmpV.x, this.floe.topY + 0.04, tmpV.z);
          this.bumpMarker.visible = true;
        }
        return;
      }
      if (!aim || aim.power < 0.1) return; // too short: cancelled, aim again
      this.lock({ kind: st === 'seal' ? 'snow' : 'slide', x: aim.dx * aim.power, y: aim.dz * aim.power, ang: 0 });
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', (e) => { if (this.drag?.id === e.pointerId) { this.drag = null; this.myActor()?.arrow.hide(); } });
  }

  /** Hold still: lock in with no movement. */
  holdStill(): void {
    if (!this.canAim()) return;
    if (this.myState() === 'penguin') this.lock({ kind: 'slide', x: 0, y: 0, ang: 0 });
  }

  private lock(a: { kind: 'slide' | 'snow' | 'bump'; x: number; y: number; ang: number }): void {
    this.myAim = { seat: this.mySeat, ...a };
    sfx.lock();
    this.onAim(a);
    const actor = this.myActor();
    if (actor && a.kind !== 'bump') {
      // keep my own arrow visible (only to me) until the reveal
      const len = Math.hypot(a.x, a.y);
      if (len > 0.04) this.drawMyArrow(a.x / len, a.y / len, len, a.kind === 'snow');
    }
  }

  private readonly aimOut = { dx: 0, dz: 0, power: 0 };

  private aimFrom(d: { sx: number; sy: number; x: number; y: number }): { dx: number; dz: number; power: number } | null {
    const px = d.sx - d.x, py = d.sy - d.y; // pull back -> fling forward
    const pix = Math.hypot(px, py);
    if (pix < 6) return null;
    const full = Math.min(this.stage.width, this.stage.height) * 0.3;
    const power = Math.min(1, pix / full);
    // map the screen direction to the ground via the actor's screen position
    const actor = this.myActor();
    const st = this.myState();
    const origin = st === 'seal' && actor ? tmpV2.set(actor.sealPos.x, 0, actor.sealPos.z) : actor ? tmpV2.copy(actor.root.position).setY(0) : tmpV2.set(0, 0, 0);
    this.stage.groundToScreen(origin, tmpS);
    const ox = tmpS.x, oy = tmpS.y;
    if (!this.stage.screenToGround(ox + (px / pix) * 80, oy + (py / pix) * 80, tmpV)) return null;
    const dx = tmpV.x - origin.x, dz = tmpV.z - origin.z;
    const n = Math.hypot(dx, dz) || 1;
    this.aimOut.dx = dx / n; this.aimOut.dz = dz / n; this.aimOut.power = power;
    return this.aimOut;
  }

  private drawMyArrow(dx: number, dz: number, power: number, snow: boolean): void {
    const actor = this.myActor();
    if (!actor) return;
    const heavy = this.me()?.heavy;
    if (snow) {
      actor.arrow.set(actor.sealPos.x, this.floe.topY + 0.06, actor.sealPos.z, dx, dz, 0.6 + power * 1.4, 3 + power * 6);
    } else {
      const v = (LAUNCH_SPEED * power) / (heavy ? FISH_MASS : 1);
      actor.arrow.set(actor.root.position.x, this.floe.topY + 0.03, actor.root.position.z, dx, dz, 0.5 + power * 1.9, (v * v) / (2 * ICE_DECEL));
    }
  }

  // ---------------- frame ----------------
  update(dt: number): void {
    this.time += dt;
    if (this.pb) this.updatePlayback(dt);
    // live drag preview
    if (this.drag && this.canAim()) {
      const aim = this.aimFrom(this.drag);
      if (aim) {
        this.drawMyArrow(aim.dx, aim.dz, aim.power, this.myState() === 'seal');
        this.myActor()?.faceToward(this.myActor()!.root.position.x + aim.dx, this.myActor()!.root.position.z + aim.dz, dt);
        const step = Math.floor(aim.power * 10);
        if (step !== this.lastStretchSfx) { this.lastStretchSfx = step; sfx.stretch(aim.power); }
        this.aimPower = aim.power;
      }
    }
    // countdown ticks in the last 3 seconds
    if (this.room?.phase === 'plan' && !this.pb) {
      const left = (this.room.phaseEndsAt - this.serverNow()) / 1000;
      const s = Math.ceil(left);
      if (s <= 3 && s >= 1 && s !== this.lastTick) { this.lastTick = s; sfx.tick(s === 1); }
    }
    const al = this.actorList;
    for (let i = 0; i < al.length; i++) al[i].update(dt, this.stage.camera);
    if (this.fishList.length !== this.fish.size) this.fishList = [...this.fish.values()];
    const fl = this.fishList;
    for (let i = 0; i < fl.length; i++) {
      const f = fl[i];
      f.update(dt, this.floe.topY);
      if (f.gone && f.goneT > 0.4) { this.stage.scene.remove(f.obj); this.fish.delete(f.id); }
    }
    if (this.bumpMarker.visible) {
      this.bumpMarker.scale.setScalar(1 + Math.sin(this.time * 8) * 0.08);
      if (this.room?.phase !== 'plan') this.bumpMarker.visible = false;
    }
    this.updateWhale(dt);
    this.floe.update(dt, this.time);
    this.vfx.update(dt);
    this.stage.update(dt, this.time);
  }

  private updateWhale(dt: number): void {
    const w = this.whale;
    if (!w) return;
    w.t += dt;
    if (w.t < 0) { w.obj.visible = false; return; }
    if (w.t === dt || !w.obj.visible) { w.a = Math.random() * Math.PI * 2; }
    const T = 9;
    const f = w.t / T;
    if (f >= 1) { w.t = -14 - Math.random() * 10; w.obj.visible = false; return; }
    w.obj.visible = true;
    w.mixer?.update(dt);
    const R = 30;
    const ang = w.a + f * 0.6;
    w.obj.position.set(Math.cos(ang) * R, -2.6 + Math.sin(f * Math.PI) * 2.4, Math.sin(ang) * R - 6);
    w.obj.rotation.set(Math.cos(f * Math.PI) * 0.35, -ang, 0);
    if (Math.abs(f - 0.5) < dt / T) this.vfx.splash(w.obj.position.x, w.obj.position.z, 6);
  }

  render(): void {
    this.stage.render();
  }

  get playing(): boolean {
    return !!this.pb;
  }

  get aimingPower(): number {
    return this.drag ? this.aimPower : 0;
  }

  screenPosOf(seat: number, out: THREE.Vector2): boolean {
    const a = this.actors.get(seat);
    if (!a) return false;
    const p = a.state === 'water' ? a.seal.position : a.root.position;
    this.stage.groundToScreen(p, out);
    return true;
  }
}

function demoFloe(): Poly {
  const out: number[] = [];
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const r = 5.2 * (1 + 0.05 * Math.sin(3 * a + 1) + 0.03 * Math.sin(5 * a));
    out.push(Math.cos(a) * r, Math.sin(a) * r);
  }
  return out;
}

/** Endpoints of the shared edge between the kept floe and the broken piece (approx: the two closest vertices pairs). */
function chord(kept: Poly, piece: Poly): [number, number, number, number] | null {
  const shared: [number, number][] = [];
  for (let i = 0; i < piece.length; i += 2) {
    for (let j = 0; j < kept.length; j += 2) {
      if (Math.abs(piece[i] - kept[j]) < 1e-3 && Math.abs(piece[i + 1] - kept[j + 1]) < 1e-3) { shared.push([piece[i], piece[i + 1]]); break; }
    }
  }
  if (shared.length < 2) return null;
  return [shared[0][0], shared[0][1], shared[shared.length - 1][0], shared[shared.length - 1][1]];
}
