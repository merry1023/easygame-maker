import * as CANNON from "cannon-es";
import type { Backend } from "./types";
import type { Vec3 } from "../core/scene";

const v = (a: Vec3) => new CANNON.Vec3(...a);
const a = (p: CANNON.Vec3): Vec3 => [p.x, p.y, p.z];

async function create(): Promise<Backend> {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.81, 0) });
  world.allowSleep = true;
  const bodies = new Map<number, CANNON.Body>();
  const ids = new Map<CANNON.Body, number>();
  const scales = new Map<CANNON.Body, number>();
  const materials = new Map<string, CANNON.Material>();
  const values = new Map<CANNON.Material, [number, number]>();
  let next = 0;
  /** 摩擦と反発の組ごとに素材を作る。2つが触れたときは摩擦は平均、反発は大きい方 */
  const material = (friction: number, restitution: number) => {
    const key = `${friction},${restitution}`;
    let m = materials.get(key);
    if (!m) {
      m = new CANNON.Material(key);
      materials.set(key, m);
      values.set(m, [friction, restitution]);
      for (const [other, [f, r]] of values)
        world.addContactMaterial(new CANNON.ContactMaterial(m, other, { friction: (friction + f) / 2, restitution: Math.max(restitution, r) }));
    }
    return m;
  };
  const restitutions = new Map<CANNON.Body, number>();
  const body = (id: number) => bodies.get(id)!;

  return {
    name: "cannon",
    add({ data, colliders, position, rotation }) {
      const dynamic = data.type === "dynamic";
      const ignored = data.ignore.split(",").map(Number).filter((n) => n >= 1 && n <= 16);
      const b = new CANNON.Body({
        mass: dynamic ? data.mass : 0, position: v(position), quaternion: new CANNON.Quaternion(...rotation),
        type: dynamic ? CANNON.Body.DYNAMIC : data.type === "kinematic" ? CANNON.Body.KINEMATIC : CANNON.Body.STATIC,
        linearDamping: Math.min(0.99, data.linearDamping), angularDamping: Math.min(0.99, data.angularDamping),
        material: material(data.dynamicFriction, data.restitution),
        collisionFilterGroup: 1 << (data.group - 1),
        collisionFilterMask: data.collision ? ignored.reduce((mask, n) => mask & ~(1 << (n - 1)), 0xffff) : 0,
      });
      for (const c of colliders) {
        const [x, y, z] = c.size.map((s) => s / 2);
        const shape = c.shape === "sphere" ? new CANNON.Sphere(x)
          : c.shape === "cylinder" ? new CANNON.Cylinder(x, x, y * 2, 16) : new CANNON.Box(new CANNON.Vec3(x, y, z));
        b.addShape(shape, v(c.position));
      }
      b.collisionResponse = data.collision;
      world.addBody(b);
      const id = ++next;
      bodies.set(id, b);
      ids.set(b, id);
      restitutions.set(b, data.restitution);
      scales.set(b, data.gravity ? data.gravityScale : 0);
      return id;
    },
    remove(id) {
      const b = body(id);
      world.removeBody(b);
      bodies.delete(id);
      ids.delete(b);
      scales.delete(b);
    },
    get(id) {
      const b = body(id), r = b.quaternion;
      return { position: a(b.position), rotation: [r.x, r.y, r.z, r.w], velocity: a(b.velocity), angular: a(b.angularVelocity), sleeping: b.sleepState === CANNON.Body.SLEEPING };
    },
    move(id, position, rotation) {
      const b = body(id);
      // Kinematicは移動量を速度にして、乗っている物体を押せるようにする
      if (b.type === CANNON.Body.KINEMATIC) b.velocity.set((position[0] - b.position.x) * 60, (position[1] - b.position.y) * 60, (position[2] - b.position.z) * 60);
      else b.position.set(...position);
      b.quaternion.set(...rotation);
      b.aabbNeedsUpdate = true;
      b.wakeUp();
    },
    setVelocity(id, value) { body(id).wakeUp(); body(id).velocity.set(...value); },
    setAngular(id, value) { body(id).wakeUp(); body(id).angularVelocity.set(...value); },
    impulse(id, value) { body(id).wakeUp(); body(id).applyImpulse(v(value)); },
    torqueImpulse(id, value) {
      const b = body(id);
      b.wakeUp();
      b.angularVelocity.vadd(b.invInertiaWorld.vmult(v(value)), b.angularVelocity);
    },
    setFriction(id, f) { body(id).material = material(f, restitutions.get(body(id))!); },
    sleep: (id, on) => (on ? body(id).sleep() : body(id).wakeUp()),
    step(dt) {
      // 重力倍率は、差の分を力で足す
      for (const [b, scale] of scales)
        if (b.type === CANNON.Body.DYNAMIC && scale !== 1 && b.sleepState !== CANNON.Body.SLEEPING)
          b.force.y += b.mass * world.gravity.y * (scale - 1);
      world.step(dt);
    },
    contacts: () => world.contacts.flatMap((c) => {
      const first = ids.get(c.bi), second = ids.get(c.bj);
      return first === undefined || second === undefined ? []
        : [{ a: first, b: second, point: a(c.bi.position.vadd(c.ri)), normal: a(c.ni) }];
    }),
    raycast(from, dir, max) {
      const result = new CANNON.RaycastResult();
      const start = v(from), end = start.vadd(v(dir).scale(max));
      world.raycastClosest(start, end, { skipBackfaces: true }, result);
      const id = result.body && ids.get(result.body);
      return result.hasHit && id ? { id, distance: result.distance, point: a(result.hitPointWorld), normal: a(result.hitNormalWorld) } : undefined;
    },
    joint(type, first, second, anchorA, anchorB, axis, distance) {
      const one = body(first), two = body(second);
      if (type === "slider") throw new Error("Cannon-esはスライダージョイントに対応していません(Rapierを選んでください)");
      const c = type === "fixed" ? new CANNON.LockConstraint(one, two)
        : type === "hinge" ? new CANNON.HingeConstraint(one, two, { pivotA: v(anchorA), pivotB: v(anchorB), axisA: v(axis), axisB: v(axis) })
        : new CANNON.DistanceConstraint(one, two, distance);
      world.addConstraint(c);
      return {
        remove: () => world.removeConstraint(c),
        limits() { throw new Error("Cannon-esはジョイントの可動範囲に対応していません"); },
      };
    },
  };
}
(window as any).egmPhysics = create;
