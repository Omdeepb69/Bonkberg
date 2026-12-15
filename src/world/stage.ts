// Renderer, camera rig, lights, sea, sky and distant scenery.
import * as THREE from 'three';

const SEA_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const SEA_FRAG = /* glsl */ `
uniform float uTime;
uniform vec2 uCenter;
uniform float uRadius;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uHorizon;
uniform vec3 uCam;
varying vec3 vWorld;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
void main() {
  vec2 p = vWorld.xz;
  float d = length(p - uCenter) - uRadius;
  float shallow = 1.0 - smoothstep(-0.5, 6.0, d);
  vec3 col = mix(uDeep, uShallow, shallow * 0.8);
  // slow, large swells shade the water in soft bands
  float n = noise(p * 0.09 + vec2(uTime * 0.03, uTime * 0.02)) * 0.65 + noise(p * 0.21 - vec2(uTime * 0.04, 0.0)) * 0.35;
  col *= 0.94 + 0.1 * smoothstep(0.35, 0.75, n);
  // toon contour lines drifting on the swell
  float iso = fract(n * 6.0 - uTime * 0.06);
  float line = smoothstep(0.44, 0.49, abs(iso - 0.5));
  col = mix(col, vec3(0.85, 0.98, 1.0), line * 0.3 * (0.4 + 0.6 * shallow));
  // a few crisp sun glints
  float g = noise(p * 1.6 + vec2(uTime * 0.35, -uTime * 0.2));
  col += smoothstep(0.86, 0.95, g) * 0.25;
  // ripple rings hugging the floe
  float ring = sin(d * 3.0 - uTime * 2.0) * 0.5 + 0.5;
  col = mix(col, vec3(0.9, 1.0, 1.0), smoothstep(0.85, 1.0, ring) * smoothstep(2.6, 0.3, d) * 0.3);
  // horizon fade
  float dist = length(vWorld - uCam);
  col = mix(col, uHorizon, smoothstep(55.0, 120.0, dist));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.5, 220);
  readonly sun: THREE.DirectionalLight;
  readonly seaUniforms = {
    uTime: { value: 0 },
    uCenter: { value: new THREE.Vector2() },
    uRadius: { value: 5 },
    uDeep: { value: new THREE.Color('#0d84b4') },
    uShallow: { value: new THREE.Color('#3fe0e8') },
    uHorizon: { value: new THREE.Color('#bfeefa') },
    uCam: { value: new THREE.Vector3() },
  };
  private camTarget = new THREE.Vector3();
  private camDist = 26;
  private wantTarget = new THREE.Vector3();
  private wantDist = 26;
  private trauma = 0;
  private shakeT = 0;
  private dir = new THREE.Vector3(0, Math.sin((54 * Math.PI) / 180), Math.cos((54 * Math.PI) / 180));
  private fitR = 6;
  zoomPunch = 0;
  maxPixelRatio = 2;
  width = 1;
  height = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.background = new THREE.Color('#bfeefa');
    this.scene.fog = new THREE.Fog('#bfeefa', 45, 110);

    const hemi = new THREE.HemisphereLight('#f2fbff', '#5fb3cf', 1.7);
    this.scene.add(hemi);
    this.sun = new THREE.DirectionalLight('#fff1d6', 2.4);
    this.sun.position.set(-6, 14, 5);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -9; sc.right = 9; sc.top = 9; sc.bottom = -9; sc.near = 1; sc.far = 40;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);

    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(260, 260, 1, 1).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({ uniforms: this.seaUniforms, vertexShader: SEA_VERT, fragmentShader: SEA_FRAG, fog: false }),
    );
    sea.position.y = -0.05;
    sea.renderOrder = -1;
    this.scene.add(sea);

    this.resize();
  }

  setFloeBounds(cx: number, cz: number, r: number, instant = false): void {
    this.seaUniforms.uCenter.value.set(cx, cz);
    this.seaUniforms.uRadius.value = r * 0.9;
    this.fitR = r + 1.05;
    this.wantTarget.set(cx, 0, cz + 0.35);
    this.wantDist = this.distFor(this.fitR);
    if (instant) {
      this.camTarget.copy(this.wantTarget);
      this.camDist = this.wantDist;
    }
  }

  private distFor(r: number): number {
    const vfov = (this.camera.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    // a circle of radius r on the tilted ground: vertical extent is foreshortened by sin(tilt)
    const tilt = Math.asin(this.dir.y);
    const dv = (r * (0.55 + 0.45 * Math.sin(tilt))) / Math.tan(vfov / 2);
    const dh = r / Math.tan(hfov / 2);
    // leave room for the HUD at top/bottom in portrait
    const portrait = this.camera.aspect < 1;
    return Math.max(dv * (portrait ? 1.18 : 1.12), dh * 1.04);
  }

  readonly reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  addTrauma(t: number): void {
    this.trauma = Math.min(this.reducedMotion ? 0.25 : 1, this.trauma + t * (this.reducedMotion ? 0.3 : 1));
  }

  resize(): void {
    const w = window.innerWidth, h = window.innerHeight;
    this.width = w; this.height = h;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.maxPixelRatio));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.75 ? 46 : 40;
    this.camera.updateProjectionMatrix();
    this.framingDirty = true;
    this.wantDist = this.distFor(this.fitR);
  }

  /** Screen framing: move the scene up/left by a fraction of the screen (home/lobby panels cover parts of it). */
  framingX = 0;
  framingY = 0;
  private curFX = 0;
  private curFY = 0;
  private framingDirty = true;
  private applyFraming(dt: number): void {
    const k = 1 - Math.exp(-dt * 4);
    let nx = this.curFX + (this.framingX - this.curFX) * k;
    let ny = this.curFY + (this.framingY - this.curFY) * k;
    if (Math.abs(nx - this.framingX) < 1e-4) nx = this.framingX;
    if (Math.abs(ny - this.framingY) < 1e-4) ny = this.framingY;
    const changed = nx !== this.curFX || ny !== this.curFY || this.framingDirty;
    this.curFX = nx;
    this.curFY = ny;
    if (!changed) return;
    this.framingDirty = false;
    if (nx === 0 && ny === 0) this.camera.clearViewOffset();
    else this.camera.setViewOffset(this.width, this.height, nx * this.width, ny * this.height, this.width, this.height);
  }

  update(dt: number, time: number): void {
    this.applyFraming(dt);
    const k = 1 - Math.exp(-dt * 2.5);
    this.camTarget.lerp(this.wantTarget, k);
    this.camDist += (this.wantDist - this.camDist) * k;
    this.zoomPunch *= Math.exp(-dt * 6);
    const d = this.camDist * (1 - this.zoomPunch * 0.06);
    const cam = this.camera;
    cam.position.copy(this.camTarget).addScaledVector(this.dir, d);
    cam.lookAt(this.camTarget);
    // trauma-based shake (trauma^2)
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    if (this.trauma > 0) {
      this.shakeT += dt;
      const s = this.trauma * this.trauma;
      const f = this.shakeT * 30;
      cam.position.x += Math.sin(f * 1.31 + 0.3) * Math.sin(f * 0.71) * 0.5 * s;
      cam.position.y += Math.sin(f * 1.73 + 1.1) * Math.sin(f * 0.53) * 0.35 * s;
      cam.rotation.z += Math.sin(f * 1.19 + 2.0) * 0.035 * s;
    }
    this.seaUniforms.uTime.value = time;
    this.seaUniforms.uCam.value.copy(cam.position);
    this.sun.target.position.copy(this.camTarget);
    this.sun.position.set(this.camTarget.x - 6, 14, this.camTarget.z + 5);
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  /** Project a screen point onto the ground plane (y=0). Returns false if it misses. */
  screenToGround(sx: number, sy: number, out: THREE.Vector3): boolean {
    ndc.set((sx / this.width) * 2 - 1, -(sy / this.height) * 2 + 1);
    ray.setFromCamera(ndc, this.camera);
    return ray.ray.intersectPlane(ground, out) !== null;
  }

  groundToScreen(p: THREE.Vector3, out: THREE.Vector2): void {
    tmpV.copy(p).project(this.camera);
    out.set((tmpV.x * 0.5 + 0.5) * this.width, (-tmpV.y * 0.5 + 0.5) * this.height);
  }
}

const ndc = new THREE.Vector2();
const ray = new THREE.Raycaster();
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const tmpV = new THREE.Vector3();
