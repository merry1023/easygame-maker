// 同じ形・材質のものがたくさんあるときは、InstancedMeshにまとめて描画命令を減らす。
// 元のオブジェクトはそのまま残し(スクリプトから動かせる)、描かないレイヤーに移すだけにする
import * as THREE from "three";
import type { InstancingControl } from "../core/perf";
import { isShape, type SceneObject } from "../core/scene";

const HIDDEN_LAYER = 1; // カメラは0だけを写す
type Mesh = THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
interface Batch { mesh: THREE.InstancedMesh; capacity: number }

const visible = (o: THREE.Object3D | null): boolean => !o || (o.visible && visible(o.parent));

/** 基本図形の材質が、色のほかは作ったときのままか(スクリプトで変えていればまとめない) */
const plain = (m: THREE.Material): m is THREE.MeshStandardMaterial =>
  m instanceof THREE.MeshStandardMaterial && m.visible && !m.map && !m.vertexColors && !m.transparent && m.opacity === 1 &&
  !m.wireframe && m.emissive.getHex() === 0 && m.metalness === 0 && m.roughness === 1;

export function createInstancing(scene: THREE.Scene) {
  const batches = new Map<string, Batch>();
  let hidden: Mesh[] = [];
  const white = new Map<THREE.Side, THREE.MeshStandardMaterial>();
  const whiteOf = (side: THREE.Side) => {
    let m = white.get(side);
    if (!m) white.set(side, m = new THREE.MeshStandardMaterial({ side }));
    return m;
  };
  const drop = (key: string, batch: Batch) => {
    scene.remove(batch.mesh);
    batch.mesh.dispose(); // 形と材質は元のオブジェクトと共有しているので残る
    batches.delete(key);
  };

  return {
    /** 描く直前に毎フレーム呼ぶ */
    update(objects: Map<THREE.Object3D, SceneObject>, { enabled, min }: InstancingControl) {
      for (const m of hidden) m.layers.set(0);
      hidden = [];
      const groups = new Map<string, { tinted: boolean; meshes: Mesh[] }>();
      const add = (key: string, tinted: boolean, mesh: Mesh) => {
        let g = groups.get(key);
        if (!g) groups.set(key, g = { tinted, meshes: [] });
        g.meshes.push(mesh);
      };
      if (enabled) {
        scene.updateMatrixWorld();
        objects.forEach((o, object) => {
          if (o.instancing === false || o.template?.data.hidden || !visible(object)) return;
          const mesh = object as Mesh;
          if (isShape(o.type) && !o.geometry) {
            const m = mesh.material;
            // 形を直接書き換えたもの(versionが増える)と、裏返し(拡大率が負)はまとめない
            if (!Array.isArray(m) && plain(m) && (mesh.geometry.attributes.position as THREE.BufferAttribute).version === 0 && mesh.matrixWorld.determinant() > 0)
              add(`shape:${o.type}:${m.side}`, true, mesh);
          } else if (o.type === "model") {
            const walk = (child: THREE.Object3D) => {
              if (child.userData.isObject || !child.visible) return; // maidは別のオブジェクトとして扱う
              if (child instanceof THREE.Mesh && !(child instanceof THREE.SkinnedMesh) && !child.geometry.morphAttributes.position &&
                child.matrixWorld.determinant() > 0) {
                const materials: THREE.Material[] = [child.material].flat();
                if (materials.every((m) => m.visible && !m.transparent)) add(`model:${child.geometry.uuid}:${materials.map((m) => m.uuid).join()}`, false, child as Mesh);
              }
              child.children.forEach(walk);
            };
            object.children.forEach(walk);
          }
        });
      }
      for (const [key, batch] of batches) if ((groups.get(key)?.meshes.length ?? 0) < min) drop(key, batch);
      for (const [key, { tinted, meshes }] of groups) {
        if (meshes.length < min) continue;
        let batch = batches.get(key);
        if (batch && batch.capacity < meshes.length) { drop(key, batch); batch = undefined; }
        if (!batch) {
          const capacity = Math.ceil(meshes.length * 1.5);
          const first = meshes[0];
          const material = tinted ? whiteOf((first.material as THREE.Material).side) : first.material;
          const mesh = new THREE.InstancedMesh(first.geometry, material, capacity);
          mesh.frustumCulled = false; // 位置がばらばらなので、まとめた全体は常に描く
          scene.add(mesh);
          batches.set(key, batch = { mesh, capacity });
        }
        meshes.forEach((m, i) => {
          batch.mesh.setMatrixAt(i, m.matrixWorld);
          if (tinted) batch.mesh.setColorAt(i, (m.material as THREE.MeshStandardMaterial).color);
          m.layers.set(HIDDEN_LAYER);
          hidden.push(m);
        });
        batch.mesh.count = meshes.length;
        batch.mesh.instanceMatrix.needsUpdate = true;
        if (batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true;
      }
    },
  };
}
