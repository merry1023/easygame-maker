import RAPIER from "@dimforge/rapier3d-compat";
import type { Backend, Contact } from "./types";
import type { Vec3 } from "../core/scene";

const v = (a: Vec3) => ({ x: a[0], y: a[1], z: a[2] });
const a = (p: { x: number; y: number; z: number }): Vec3 => [p.x, p.y, p.z];
const q = (r: number[]) => ({ x: r[0], y: r[1], z: r[2], w: r[3] });

async function create(): Promise<Backend> {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const bodies = new Map<number, RAPIER.RigidBody>();
  const owner = new Map<number, number>(); // コライダー→ボディ
  let next = 0;
  const body = (id: number) => bodies.get(id)!;
  const each = (id: number, run: (c: RAPIER.Collider) => void) => { for (let i = 0; i < body(id).numColliders(); i++) run(body(id).collider(i)); };

  return {
    name: "rapier",
    add({ data, colliders, position, rotation }) {
      const desc = data.type === "static" ? RAPIER.RigidBodyDesc.fixed()
        : data.type === "kinematic" ? RAPIER.RigidBodyDesc.kinematicPositionBased() : RAPIER.RigidBodyDesc.dynamic();
      const rb = world.createRigidBody(desc.setTranslation(...position).setRotation(q(rotation))
        .setLinearDamping(data.linearDamping).setAngularDamping(data.angularDamping)
        .setGravityScale(data.gravity ? data.gravityScale : 0).setCcdEnabled(data.ccd));
      const id = ++next;
      bodies.set(id, rb);
      const ignored = data.ignore.split(",").map(Number).filter((n) => n >= 1 && n <= 16);
      const filter = ignored.reduce((mask, n) => mask & ~(1 << (n - 1)), 0xffff);
      for (const c of colliders) {
        const [x, y, z] = c.size.map((s) => s / 2);
        const shape = c.shape === "sphere" ? RAPIER.ColliderDesc.ball(x)
          : c.shape === "cylinder" ? RAPIER.ColliderDesc.cylinder(y, x) : RAPIER.ColliderDesc.cuboid(x, y, z);
        const made = world.createCollider(shape.setTranslation(...c.position).setMass(data.mass / colliders.length)
          .setFriction(data.dynamicFriction).setRestitution(data.restitution)
          .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max)
          .setCollisionGroups((((1 << (data.group - 1)) & 0xffff) << 16 | filter) >>> 0), rb);
        if (!data.collision) made.setEnabled(false);
        owner.set(made.handle, id);
      }
      return id;
    },
    remove(id) {
      each(id, (c) => owner.delete(c.handle));
      world.removeRigidBody(body(id));
      bodies.delete(id);
    },
    get(id) {
      const b = body(id), r = b.rotation();
      return { position: a(b.translation()), rotation: [r.x, r.y, r.z, r.w], velocity: a(b.linvel()), angular: a(b.angvel()), sleeping: b.isSleeping() };
    },
    move(id, position, rotation) {
      const b = body(id);
      if (b.isKinematic()) { b.setNextKinematicTranslation(v(position)); b.setNextKinematicRotation(q(rotation)); }
      else { b.setTranslation(v(position), true); b.setRotation(q(rotation), true); }
    },
    setVelocity: (id, value) => body(id).setLinvel(v(value), true),
    setAngular: (id, value) => body(id).setAngvel(v(value), true),
    impulse: (id, value) => body(id).applyImpulse(v(value), true),
    torqueImpulse: (id, value) => body(id).applyTorqueImpulse(v(value), true),
    setFriction: (id, f) => each(id, (c) => c.setFriction(f)),
    sleep: (id, on) => (on ? body(id).sleep() : body(id).wakeUp()),
    step(dt) { world.timestep = dt; world.step(); },
    contacts() {
      const found: Contact[] = [];
      for (const [handle, id] of owner) {
        const first = world.getCollider(handle);
        world.contactPairsWith(first, (other) => {
          const b = owner.get(other.handle);
          if (b === undefined || b <= id) return; // 同じ組は1回だけ
          world.contactPair(first, other, (m, flipped) => {
            if (!m.numContacts()) return;
            const n = m.normal(), sign = flipped ? -1 : 1;
            const p = (m.numSolverContacts() && m.solverContactPoint(0)) || first.translation();
            found.push({ a: id, b, point: a(p), normal: [n.x * sign, n.y * sign, n.z * sign] });
          });
        });
      }
      return found;
    },
    raycast(from, dir, max) {
      const ray = new RAPIER.Ray(v(from), v(dir));
      const hit = world.castRayAndGetNormal(ray, max, true);
      const id = hit && owner.get(hit.collider.handle);
      return hit && id !== undefined && id !== null
        ? { id, distance: hit.timeOfImpact, point: a(ray.pointAt(hit.timeOfImpact)), normal: a(hit.normal) } : undefined;
    },
    joint(type, first, second, anchorA, anchorB, axis, distance) {
      const identity = { x: 0, y: 0, z: 0, w: 1 };
      const data = type === "fixed" ? RAPIER.JointData.fixed(v(anchorA), identity, v(anchorB), identity)
        : type === "hinge" ? RAPIER.JointData.revolute(v(anchorA), v(anchorB), v(axis))
        : type === "slider" ? RAPIER.JointData.prismatic(v(anchorA), v(anchorB), v(axis))
        : RAPIER.JointData.rope(distance, v(anchorA), v(anchorB));
      const made = world.createImpulseJoint(data, body(first), body(second), true);
      return {
        remove: () => { if (made.isValid()) world.removeImpulseJoint(made, true); },
        limits(min, max) {
          if (type !== "hinge" && type !== "slider") throw new Error("可動範囲はヒンジとスライダーだけです");
          (made as RAPIER.RevoluteImpulseJoint).setLimits(min, max);
        },
      };
    },
  };
}
(window as any).egmPhysics = create;
