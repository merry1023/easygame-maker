// BPやJavaScriptが使う共通の物理API。エンジン固有の処理はここに書かない
import * as THREE from "three";
import { collidersOf, defaultPhysics, physicsOf, scaled, type PhysicsData } from "../core/physics";
import type { SceneObject, Vec3 } from "../core/scene";
import type { Backend, Quat } from "../physics/types";

const STEP = 1 / 60;
type Obj = THREE.Object3D;
interface Entry {
  id: number; obj: Obj; data: PhysicsData; key: string;
  position: THREE.Vector3; rotation: THREE.Quaternion; // 最後に物理が書いた値(違えばスクリプトが動かした)
  force: THREE.Vector3; torque: THREE.Vector3;
}
interface Hit { other: Obj; point: Vec3; normal: THREE.Vector3 } // normalは自分から相手へ

const xyz = (v: Vec3 | THREE.Vector3) => (Array.isArray(v) ? { x: v[0], y: v[1], z: v[2] } : { x: v.x, y: v.y, z: v.z });
const vec = (x: unknown, y?: unknown, z?: unknown): Vec3 => {
  const p = typeof x === "object" && x ? (x as { x: number; y: number; z: number }) : { x, y, z };
  return [Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0];
};
const DEG = Math.PI / 180;

/** 図形でないもの(結合した図形・3Dモデルなど)の外形を、オブジェクト内の座標で調べる */
function boundsOf(obj: Obj) {
  const box = new THREE.Box3(), inverse = new THREE.Matrix4();
  obj.updateWorldMatrix(true, true);
  inverse.copy(obj.matrixWorld).invert();
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || (child !== obj && child.userData.isObject) || !mesh.geometry.attributes.position) return;
    mesh.geometry.computeBoundingBox();
    box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(inverse.clone().multiply(mesh.matrixWorld)));
  });
  if (box.isEmpty()) return;
  return { center: box.getCenter(new THREE.Vector3()).toArray(), size: box.getSize(new THREE.Vector3()).toArray() };
}

export function createPhysics(backend: Backend | undefined, sources: Map<Obj, SceneObject>, report: (text: string) => void) {
  const entries = new Map<Obj, Entry>();
  const byId = new Map<number, Obj>();
  let touching = new Map<Obj, Map<Obj, Hit>>();
  const starts = new WeakMap<Obj, ((other: Obj) => unknown)[]>(), ends = new WeakMap<Obj, ((other: Obj) => unknown)[]>();
  const joints = new Map<number, { a: Obj; b: Obj; remove(): void; limits(min: number, max: number): void }>();
  let joint = 0, rest = 0;

  const need = (): Backend => {
    if (!backend) throw new Error("物理エンジンを使わない設定です(常識改変で選べます)");
    return backend;
  };
  const source = (obj: Obj) => {
    const o = obj && sources.get(obj);
    if (!o) throw new Error("対象のオブジェクトがありません");
    return o;
  };
  const world = (obj: Obj) => {
    obj.updateWorldMatrix(true, false);
    const position = new THREE.Vector3(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3();
    obj.matrixWorld.decompose(position, rotation, scale);
    return { position, rotation, scale };
  };

  const remove = (obj: Obj) => {
    const e = entries.get(obj);
    if (!e) return;
    for (const [key, j] of joints) if (j.a === obj || j.b === obj) { j.remove(); joints.delete(key); }
    backend!.remove(e.id);
    byId.delete(e.id);
    entries.delete(obj);
  };
  /** 設定や大きさが変わったら作り直し、速度は引き継ぐ */
  const ensure = (obj: Obj) => {
    const o = source(obj), data = physicsOf(o), old = entries.get(obj);
    if (!data) { remove(obj); return; }
    const { position, rotation, scale } = world(obj);
    const key = JSON.stringify([data, scale.toArray().map((n) => Math.round(n * 1000))]);
    if (old?.key === key) return old;
    const motion = old && need().get(old.id);
    if (old) remove(obj);
    const bounds = o.type === "mesh" || o.type === "model" || o.type === "image" || o.type === "text" ? boundsOf(obj) : undefined;
    const colliders = collidersOf(o.type, data, bounds).map((c) => scaled(c, scale.toArray()));
    const id = need().add({ data, colliders, position: position.toArray(), rotation: rotation.toArray() as Quat });
    const entry: Entry = { id, obj, data, key, position, rotation, force: new THREE.Vector3(), torque: new THREE.Vector3() };
    entries.set(obj, entry);
    byId.set(id, obj);
    if (motion && data.type === "dynamic") { backend!.setVelocity(id, motion.velocity); backend!.setAngular(id, motion.angular); }
    return entry;
  };
  const entry = (obj: Obj) => {
    need();
    const e = ensure(obj);
    if (!e) throw new Error(`「${obj.name}」は物理が無効です(インスペクタか「物理を有効にする」で有効にしてください)`);
    return e;
  };
  const change = (obj: Obj, values: Partial<PhysicsData>) => {
    const o = source(obj);
    o.physics = { ...(physicsOf(o) ?? defaultPhysics()), ...values };
    need();
    ensure(obj);
  };

  const sync = () => {
    for (const obj of entries.keys()) if (!sources.has(obj)) remove(obj);
    for (const obj of sources.keys()) {
      const e = ensure(obj);
      if (!e) continue;
      const now = world(obj);
      if (now.position.distanceToSquared(e.position) > 1e-8 || now.rotation.angleTo(e.rotation) > 1e-3) {
        backend!.move(e.id, now.position.toArray(), now.rotation.toArray() as Quat);
        e.position.copy(now.position);
        e.rotation.copy(now.rotation);
      }
    }
  };

  const write = () => {
    // 親から順に書くと、子の座標の変換がずれない
    for (const e of [...entries.values()].sort((a, b) => depth(a.obj) - depth(b.obj))) {
      if (e.data.type !== "dynamic") { const now = world(e.obj); e.position.copy(now.position); e.rotation.copy(now.rotation); continue; }
      const s = backend!.get(e.id);
      e.position.fromArray(s.position);
      e.rotation.fromArray(s.rotation);
      const parent = e.obj.parent!;
      parent.updateWorldMatrix(true, false);
      e.obj.position.copy(parent.worldToLocal(e.position.clone()));
      e.obj.quaternion.copy(parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(e.rotation));
    }
  };
  const depth = (o: Obj) => { let n = 0; for (let p = o.parent; p; p = p.parent) n++; return n; };

  /** 磁石: 同じ極は反発し、違う極は引き合う。力は距離に比例して弱くなり、範囲の外は0 */
  const magnetism = () => {
    const magnets = [...entries.values()].filter((e) => e.data.magnet);
    magnets.forEach((a, i) => magnets.slice(i + 1).forEach((b) => {
      const ma = a.data.magnet!, mb = b.data.magnet!;
      const between = b.position.clone().sub(a.position), d = between.length(), range = Math.max(ma.range, mb.range);
      if (!d || d >= range) return;
      // 本物風は距離の2乗に反比例。くっついたときに飛ばないように、近さには下限を付ける
      const shape = ma.falloff === "real" || mb.falloff === "real" ? 1 / Math.max(d, 0.5) ** 2 : 1 - d / range;
      const power = Math.sqrt(Math.max(0, ma.strength * mb.strength)) * shape * (ma.pole === mb.pole ? -1 : 1);
      const impulse = between.multiplyScalar((power * STEP) / d);
      if (a.data.type === "dynamic") backend!.impulse(a.id, impulse.toArray());
      if (b.data.type === "dynamic") backend!.impulse(b.id, impulse.clone().negate().toArray());
    }));
  };

  const emit = (map: typeof starts, obj: Obj, other: Obj) => {
    for (const fn of map.get(obj) ?? []) {
      const fail = (e: unknown) => report(`衝突イベント(${obj.name}): ${e}`);
      try { (fn(other) as Promise<unknown> | undefined)?.catch?.(fail); } catch (e) { fail(e); }
    }
  };
  const detect = () => {
    const now = new Map<Obj, Map<Obj, Hit>>();
    const add = (self: Obj, other: Obj, point: Vec3, normal: THREE.Vector3) => {
      if (!now.has(self)) now.set(self, new Map());
      now.get(self)!.set(other, { other, point, normal });
    };
    for (const c of backend!.contacts()) {
      const a = byId.get(c.a), b = byId.get(c.b);
      if (!a || !b) continue;
      const n = new THREE.Vector3(...c.normal);
      add(a, b, c.point, n);
      add(b, a, c.point, n.clone().negate());
    }
    // 眠っている物体どうしは接触が消えるので、続いているとみなす
    for (const [self, others] of touching) for (const [other, hit] of others) {
      const a = entries.get(self), b = entries.get(other);
      if (a && b && !now.get(self)?.has(other) && [a, b].every((e) => e.data.type === "static" || backend!.get(e.id).sleeping)) add(self, other, hit.point, hit.normal);
    }
    const before = touching;
    touching = now;
    for (const [self, others] of now) for (const other of others.keys()) if (!before.get(self)?.has(other)) emit(starts, self, other);
    for (const [self, others] of before) for (const other of others.keys()) if (entries.has(self) && !now.get(self)?.has(other)) emit(ends, self, other);
  };

  /** 経過時間を固定の刻みに分けて進める */
  const step = (dt: number) => {
    if (!backend) return;
    sync();
    rest = Math.min(rest + dt, STEP * 5);
    let stepped = false;
    while (rest >= STEP - 1e-6) {
      rest -= STEP;
      stepped = true;
      for (const e of entries.values()) {
        if (e.data.type !== "dynamic") continue;
        if (e.force.lengthSq()) backend.impulse(e.id, e.force.clone().multiplyScalar(STEP).toArray());
        if (e.torque.lengthSq()) backend.torqueImpulse(e.id, e.torque.clone().multiplyScalar(STEP).toArray());
        const speed = Math.hypot(...backend.get(e.id).velocity);
        if (e.data.staticFriction !== e.data.dynamicFriction) backend.setFriction(e.id, speed < 0.05 ? e.data.staticFriction : e.data.dynamicFriction);
      }
      magnetism();
      backend.step(STEP);
      detect();
    }
    if (!stepped) return;
    for (const e of entries.values()) { e.force.set(0, 0, 0); e.torque.set(0, 0, 0); }
    write();
  };

  const add = (map: typeof starts, obj: Obj, fn: (other: Obj) => unknown) => {
    source(obj);
    map.set(obj, [...(map.get(obj) ?? []), fn]);
  };
  const motion = (obj: Obj) => need().get(entry(obj).id);

  const api = {
    setEnabled(obj: Obj, on: boolean) {
      const o = source(obj);
      o.physics = on ? physicsOf(o) ?? defaultPhysics() : undefined;
      need();
      ensure(obj);
    },
    setType: (obj: Obj, type: PhysicsData["type"]) => change(obj, { type }),
    setMass: (obj: Obj, mass: number) => change(obj, { mass: Number(mass) || 1 }),
    setGravity: (obj: Obj, on: boolean) => change(obj, { gravity: !!on }),
    setGravityScale: (obj: Obj, scale: number) => change(obj, { gravityScale: Number(scale) || 0 }),
    sleep: (obj: Obj) => need().sleep(entry(obj).id, true),
    wake: (obj: Obj) => need().sleep(entry(obj).id, false),
    // 力は次の更新まで働く。毎フレーム呼ぶと押し続ける
    addForce: (obj: Obj, x: number, y: number, z: number) => void entry(obj).force.add(new THREE.Vector3(...vec(x, y, z))),
    addTorque: (obj: Obj, x: number, y: number, z: number) => void entry(obj).torque.add(new THREE.Vector3(...vec(x, y, z))),
    addImpulse: (obj: Obj, x: number, y: number, z: number) => need().impulse(entry(obj).id, vec(x, y, z)),
    addTorqueImpulse: (obj: Obj, x: number, y: number, z: number) => need().torqueImpulse(entry(obj).id, vec(x, y, z)),
    setVelocity: (obj: Obj, x: number, y: number, z: number) => need().setVelocity(entry(obj).id, vec(x, y, z)),
    /** 角速度は度/秒 */
    setAngularVelocity: (obj: Obj, x: number, y: number, z: number) => need().setAngular(entry(obj).id, vec(x, y, z).map((n) => n * DEG) as Vec3),
    velocity: (obj: Obj) => xyz(motion(obj).velocity),
    angularVelocity: (obj: Obj) => xyz(motion(obj).angular.map((n) => n / DEG) as Vec3),
    setCollision: (obj: Obj, on: boolean) => change(obj, { collision: !!on }),
    setFriction: (obj: Obj, staticFriction: number, dynamicFriction = staticFriction) =>
      change(obj, { staticFriction: Number(staticFriction) || 0, dynamicFriction: Number(dynamicFriction) || 0 }),
    setRestitution: (obj: Obj, value: number) => change(obj, { restitution: Number(value) || 0 }),
    setDamping: (obj: Obj, linear: number, angular = linear) => change(obj, { linearDamping: Number(linear) || 0, angularDamping: Number(angular) || 0 }),
    setShape: (obj: Obj, shape: PhysicsData["shape"]) => change(obj, { shape }),
    setGroup: (obj: Obj, group: number, ignore = "") => change(obj, { group: Math.min(16, Math.max(1, Math.round(Number(group) || 1))), ignore: String(ignore) }),
    setCCD: (obj: Obj, on: boolean) => change(obj, { ccd: !!on }),
    /** falloff: "linear"(距離に比例)か "real"(距離の2乗に反比例) */
    setMagnet(obj: Obj, pole: string, strength = 10, range = 5, falloff = "linear") {
      change(obj, { magnet: pole === "N" || pole === "S" ? { pole, strength: Number(strength) || 0, range: Number(range) || 0, falloff: falloff === "real" ? "real" : "linear" } : undefined });
    },
    contacts: (obj: Obj) => { source(obj); return [...(touching.get(obj)?.keys() ?? [])]; },
    isTouching: (obj: Obj, other?: Obj) => (other ? !!touching.get(obj)?.has(other) : !!touching.get(obj)?.size),
    contactPoint(obj: Obj) { const hit = [...(touching.get(obj)?.values() ?? [])][0]; return hit ? xyz(hit.point) : null; },
    /** 接触している相手の面の向き(相手から自分へ) */
    contactNormal(obj: Obj) { const hit = [...(touching.get(obj)?.values() ?? [])][0]; return hit ? xyz(hit.normal.clone().negate()) : null; },
    isGrounded: (obj: Obj) => [...(touching.get(obj)?.values() ?? [])].some((h) => h.normal.y < -0.5),
    onStart: (obj: Obj, fn: (other: Obj) => unknown) => add(starts, obj, fn),
    onEnd: (obj: Obj, fn: (other: Obj) => unknown) => add(ends, obj, fn),
    raycast(from: unknown, direction: unknown, max = 100) {
      const start = from instanceof THREE.Object3D ? from.getWorldPosition(new THREE.Vector3()).toArray() : vec(from);
      const dir = new THREE.Vector3(...vec(direction)).normalize();
      if (!dir.lengthSq()) return null;
      // 自分自身には当たらないように、中から出るまで進める
      let origin = new THREE.Vector3(...start), travelled = 0;
      for (let i = 0; i < 8; i++) {
        const hit = need().raycast(origin.toArray(), dir.toArray(), Number(max) - travelled);
        if (!hit) return null;
        const object = byId.get(hit.id)!;
        if (object !== from) return { object, point: xyz(hit.point), normal: xyz(hit.normal), distance: travelled + hit.distance };
        travelled += hit.distance + 0.05;
        origin = new THREE.Vector3(...hit.point).addScaledVector(dir, 0.05);
      }
      return null;
    },
    /** 球の範囲にある物体(中心との距離で調べる。大きさは外形の箱で考える) */
    overlapSphere(center: unknown, radius: number) {
      need();
      const c = center instanceof THREE.Object3D ? center.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(...vec(center));
      return [...entries.keys()].filter((obj) => obj !== center && new THREE.Box3().setFromObject(obj).distanceToPoint(c) <= Number(radius));
    },
    info(obj: Obj) {
      const e = entry(obj), m = motion(obj);
      return { type: e.data.type, mass: e.data.mass, gravityScale: e.data.gravity ? e.data.gravityScale : 0, sleeping: m.sleeping, velocity: xyz(m.velocity), collision: e.data.collision };
    },
    /** type: fixed・hinge・slider・distance。接続位置は今の位置から自動で決める */
    createJoint(type: string, a: Obj, b: Obj, axis: unknown = { x: 0, y: 1, z: 0 }) {
      const first = entry(a), second = entry(b);
      if (!["fixed", "hinge", "slider", "distance"].includes(type)) throw new Error(`ジョイント「${type}」はありません`);
      const pa = world(a), pb = world(b);
      // 固定とヒンジは2つの中間、距離は中心どうしをつなぐ
      const middle = pa.position.clone().add(pb.position).multiplyScalar(0.5);
      const local = (w: ReturnType<typeof world>) => (type === "distance" ? [0, 0, 0] : middle.clone().sub(w.position).applyQuaternion(w.rotation.clone().invert()).toArray()) as Vec3;
      const made = need().joint(type, first.id, second.id, local(pa), local(pb), new THREE.Vector3(...vec(axis)).normalize().toArray(), pa.position.distanceTo(pb.position));
      joints.set(++joint, { a, b, ...made });
      return joint;
    },
    removeJoint(id: number) { joints.get(id)?.remove(); joints.delete(id); },
    /** ヒンジは度、スライダーは㍍ */
    setJointLimits(id: number, min: number, max: number) {
      const j = joints.get(id);
      if (!j) throw new Error("ジョイントがありません");
      const hinge = [Number(min), Number(max)];
      j.limits(hinge[0], hinge[1]);
    },
  };
  return { api, step, sync: () => { if (backend) sync(); } };
}
