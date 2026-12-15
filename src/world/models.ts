// Loads the CC0 GLBs once and hands out prepared clones.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as skClone } from 'three/addons/utils/SkeletonUtils.js';

/** Clone that also rebinds skinned meshes to their own skeleton. */
export function deepClone<T extends THREE.Object3D>(o: T): T {
  return skClone(o) as T;
}

export interface Models {
  penguin: THREE.Object3D;
  fish: THREE.Object3D;
  seal: THREE.Object3D;
  whale: THREE.Object3D;
  whaleClip: THREE.AnimationClip | null;
  rock: THREE.Object3D;
  bush: THREE.Object3D;
  pine: THREE.Object3D;
}

const BASE = import.meta.env.BASE_URL + 'models/';

function normalize(obj: THREE.Object3D, size: number, axis: 'x' | 'y' | 'z' | 'max' = 'max'): THREE.Object3D {
  const box = new THREE.Box3().setFromObject(obj);
  const s = box.getSize(new THREE.Vector3());
  const cur = axis === 'max' ? Math.max(s.x, s.y, s.z) : s[axis];
  const k = size / (cur || 1);
  const c = box.getCenter(new THREE.Vector3());
  const wrap = new THREE.Group();
  obj.position.set(-c.x, -box.min.y, -c.z);
  const inner = new THREE.Group();
  inner.add(obj);
  inner.scale.setScalar(k);
  wrap.add(inner);
  return wrap;
}

function shadows(o: THREE.Object3D, cast: boolean, receive: boolean): void {
  o.traverse((m) => {
    const mesh = m as THREE.Mesh;
    if (mesh.isMesh) { mesh.castShadow = cast; mesh.receiveShadow = receive; }
  });
}

export async function loadModels(onProgress: (f: number) => void): Promise<Models> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const names = ['penguin', 'fish', 'dolphin', 'whale', 'rock-snow', 'bush-snow', 'pine-snow'];
  let done = 0;
  const gl = await Promise.all(names.map((n) => loader.loadAsync(BASE + n + '.glb').then((g) => { onProgress(++done / names.length); return g; })));
  const [pen, fish, dolphin, whale, rock, bush, pine] = gl;

  // penguin: 0.95 m wide, the body material gets a touch of sheen; the "Scarf" material is per player
  pen.scene.traverse((m) => {
    const mesh = m as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    mat.roughness = mat.name === 'Scarf' ? 0.7 : 0.55;
    mat.metalness = 0;
  });
  const penguin = normalize(pen.scene, 1.2, 'x');
  shadows(penguin, true, false);

  const fishObj = normalize(fish.scene, 0.62);
  shadows(fishObj, true, false);

  // Seal stand-in (CC0 dolphin, repainted seal-grey). Pending: dedicated seal model.
  dolphin.scene.traverse((m) => {
    const mesh = m as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
    mat.color.set('#8d9eac');
    mat.roughness = 0.45;
    mesh.material = mat;
  });
  const seal = normalize(dolphin.scene, 2.6);
  shadows(seal, false, false);

  const whaleObj = normalize(whale.scene, 7);
  return {
    penguin,
    fish: fishObj,
    seal,
    whale: whaleObj,
    whaleClip: whale.animations[0] ?? null,
    rock: normalize(rock.scene, 1),
    bush: normalize(bush.scene, 1),
    pine: normalize(pine.scene, 1, 'y'),
  };
}

/** Clone a penguin with its own Scarf (flipper/cap) colour. */
export function clonePenguin(models: Models, color: string): THREE.Object3D {
  const o = models.penguin.clone(true);
  o.traverse((m) => {
    const mesh = m as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (mat.name === 'Scarf') {
      const c = mat.clone();
      c.color.set(color);
      mesh.material = c;
    }
  });
  return o;
}
