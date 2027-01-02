// 物理エンジンごとの差はBackendの中に閉じ込める
import type { Collider, PhysicsData } from "../core/physics";
import type { Vec3 } from "../core/scene";

export type Quat = [number, number, number, number];
export interface BodySpec { data: PhysicsData; colliders: Collider[]; position: Vec3; rotation: Quat }
export interface Contact { a: number; b: number; point: Vec3; normal: Vec3 } // normalはaからbへ
export interface Backend {
  name: string;
  add(spec: BodySpec): number;
  remove(id: number): void;
  get(id: number): { position: Vec3; rotation: Quat; velocity: Vec3; angular: Vec3; sleeping: boolean };
  /** Kinematicはこれで動かす。それ以外は瞬間移動 */
  move(id: number, position: Vec3, rotation: Quat): void;
  setVelocity(id: number, v: Vec3): void;
  setAngular(id: number, v: Vec3): void;
  impulse(id: number, v: Vec3): void;
  torqueImpulse(id: number, v: Vec3): void;
  setFriction(id: number, friction: number): void;
  sleep(id: number, on: boolean): void;
  step(dt: number): void;
  contacts(): Contact[];
  raycast(from: Vec3, dir: Vec3, max: number): { id: number; point: Vec3; normal: Vec3; distance: number } | undefined;
  joint(type: string, a: number, b: number, anchorA: Vec3, anchorB: Vec3, axis: Vec3, distance: number): { remove(): void; limits(min: number, max: number): void };
}
