// テンプレートの動き。毎フレーム、スクリプトの後で update を呼ぶ
import * as THREE from "three";
import { parseValue } from "../core/objectkinds";
import { templateOf } from "../core/templates";
import type { SceneObject } from "../core/scene";
import { applyLight } from "./lights";
import { createParticles, type Particles } from "./particles";

export interface TemplateHost {
  sources: Map<THREE.Object3D, SceneObject>;
  clone(obj: THREE.Object3D): THREE.Object3D;
  destroy(obj: THREE.Object3D): void;
  count(name: string, n: number): void;
  pressed(code: string): boolean;
  /** クリックした位置にあるか */
  clicked(obj: THREE.Object3D): boolean;
  error(text: string): void;
  scene: THREE.Scene;
  /** 画像の名前から中身を探す */
  image(name: string): string | undefined;
}

interface State {
  inside: Set<THREE.Object3D>;
  /** 経過時間。動く床とスポーンの間隔に使う */
  time: number;
  /** 非表示にしてからの残り秒数 */
  gone?: number;
  offset: THREE.Vector3;
  end: boolean;
  open: number;
  wanted: boolean;
  closed?: { position: THREE.Vector3; rotation: THREE.Quaternion };
  copies: Set<THREE.Object3D>;
  made: number;
  hp?: number;
  ghost?: boolean;
  /** パーティクルを出しているか。未指定は「最初から出す」の設定に従う */
  playing?: boolean;
}

type Callback = (other?: THREE.Object3D) => unknown;

export function createTemplates(host: TemplateHost) {
  const states = new WeakMap<THREE.Object3D, State>();
  const events = new WeakMap<THREE.Object3D, Map<string, Callback[]>>();
  const copied = new WeakSet<THREE.Object3D>(); // スポーン地点が出したもの
  const stateOf = (obj: THREE.Object3D) => {
    let s = states.get(obj);
    if (!s) states.set(obj, s = { inside: new Set(), time: 0, offset: new THREE.Vector3(), end: false, open: 0, wanted: false, copies: new Set(), made: 0 });
    return s;
  };
  const emit = (obj: THREE.Object3D, name: string, other?: THREE.Object3D) => {
    const fail = (e: unknown) => host.error(`${obj.name} の「${name}」: ${e}`);
    for (const fn of events.get(obj)?.get(name) ?? []) {
      try {
        const result = fn(other);
        if (result instanceof Promise) result.catch(fail);
      } catch (e) { fail(e); }
    }
  };
  const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent));
  const boxOf = (obj: THREE.Object3D) => {
    obj.updateWorldMatrix(true, true);
    return new THREE.Box3().setFromObject(obj);
  };
  const named = (name: unknown, except?: THREE.Object3D) =>
    [...host.sources.keys()].filter((m) => m !== except && m.name === String(name) && shown(m));
  const worldPosition = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
  const moveTo = (obj: THREE.Object3D, world: THREE.Vector3) => {
    obj.parent?.updateWorldMatrix(true, false);
    obj.position.copy(obj.parent ? obj.parent.worldToLocal(world.clone()) : world);
  };
  const required = (obj: THREE.Object3D) => {
    const o = host.sources.get(obj);
    if (!o?.template) throw new Error(`「${obj?.name}」にはテンプレートが付いていません`);
    return o.template;
  };

  /** ゲーム中は見せない(子のオブジェクトは見せる) */
  const ghost = (mesh: THREE.Object3D, on: boolean) => {
    const walk = (o: THREE.Object3D) => {
      o.layers.set(on ? 1 : 0);
      o.children.filter((c) => !c.userData.isObject).forEach(walk);
    };
    walk(mesh);
  };

  const systems = new Map<THREE.Object3D, Particles>();
  const systemOf = (mesh: THREE.Object3D) => {
    let system = systems.get(mesh);
    if (!system) {
      systems.set(mesh, system = createParticles(host.image));
      host.scene.add(system.points);
    }
    return system;
  };
  const particleState = (obj: THREE.Object3D) => {
    if (required(obj).type !== "particle") throw new Error(`「${obj.name}」はパーティクル源ではありません`);
    return stateOf(obj);
  };
  const updateParticles = (dt: number) => {
    for (const [mesh, system] of systems) {
      if (host.sources.get(mesh)?.template?.type === "particle") continue;
      system.dispose(); // 消されたオブジェクトの分
      systems.delete(mesh);
    }
    for (const [mesh, o] of host.sources) {
      if (o.template?.type !== "particle") continue;
      const d = o.template.data, playing = stateOf(mesh).playing ?? !!d.autoPlay;
      mesh.updateWorldMatrix(true, false);
      systemOf(mesh).update(dt, d, mesh.matrixWorld, playing && !!d.enabled && shown(mesh));
    }
  };

  const hurt = (obj: THREE.Object3D, amount: number, other?: THREE.Object3D) => {
    const t = required(obj);
    if (t.type !== "breakable" || !t.data.enabled || !obj.visible) return;
    const s = stateOf(obj);
    s.hp = (s.hp ?? Number(t.data.hp)) - amount;
    emit(obj, "damage", other);
    if (s.hp > 0) return;
    obj.visible = false;
    s.gone = Number(t.data.respawn);
    emit(obj, "break", other);
  };

  const api = {
    on(obj: THREE.Object3D, name: string, fn: Callback) {
      const template = templateOf(required(obj).type)!;
      const key = Object.keys(template.events).find((k) => k === name || template.events[k] === name);
      if (!key) throw new Error(`「${template.label}」に出来事「${name}」はありません`);
      let map = events.get(obj);
      if (!map) events.set(obj, map = new Map());
      map.set(key, [...(map.get(key) ?? []), fn]);
    },
    get: (obj: THREE.Object3D, key: string) => required(obj).data[key],
    set(obj: THREE.Object3D, key: string, value: unknown) {
      const t = required(obj), o = host.sources.get(obj)!;
      const field = templateOf(t.type)!.fields.find((f) => f.key === key || f.label === key);
      const next = field && parseValue(field, value);
      if (!field || next === undefined) throw new Error(`テンプレートの設定が違います: ${key} = ${value}`);
      o.template = { ...t, data: { ...t.data, [field.key]: next } }; // 複製元と共有しないように作り直す
      applyLight(obj, o);
    },
    open(obj: THREE.Object3D) { required(obj); stateOf(obj).wanted = true; },
    close(obj: THREE.Object3D) { required(obj); stateOf(obj).wanted = false; },
    damage: (obj: THREE.Object3D, amount: unknown = 1) => hurt(obj, Number(amount) || 0),
    /** パーティクルを出し始める。出し終わったものは、もう一度最初から */
    play(obj: THREE.Object3D) {
      const s = particleState(obj), system = systemOf(obj);
      if (Number(required(obj).data.duration)) system.restart();
      s.playing = true;
    },
    stop(obj: THREE.Object3D) { particleState(obj).playing = false; },
    /** 一度に n 個出す */
    emit(obj: THREE.Object3D, n: unknown = 10) { particleState(obj); systemOf(obj).emit(Number(n) || 0); },
  };

  /** 相手が触れ始めたら enter、離れたら exit */
  const touching = (mesh: THREE.Object3D, s: State, name: unknown, enter: (m: THREE.Object3D) => unknown, exit?: (m: THREE.Object3D) => unknown) => {
    const box = boxOf(mesh);
    const now = new Set(name ? named(name, mesh).filter((m) => box.intersectsBox(boxOf(m))) : []);
    const before = s.inside;
    s.inside = now;
    for (const m of now) if (!before.has(m)) enter(m);
    for (const m of before) if (!now.has(m)) exit?.(m);
  };

  function step(mesh: THREE.Object3D, o: SceneObject, dt: number, remove: Set<THREE.Object3D>) {
    const t = o.template!, d = t.data, s = stateOf(mesh);
    // 隠れている間(取られた・壊れた)は、また出る時間だけを数える
    if (s.gone !== undefined) {
      if (s.gone <= 0) { // 0は出ない
        if (mesh.visible) s.gone = undefined; // スクリプトが出し直した
        else return;
      } else if ((s.gone -= dt) > 0 && !mesh.visible) return;
      s.gone = undefined;
      s.hp = undefined;
      s.inside.clear();
      mesh.visible = true;
      if (t.type === "item") emit(mesh, "respawn");
    }
    if (!d.enabled || !shown(mesh)) return;
    s.time += dt;

    if (t.type === "trigger") touching(mesh, s, d.target, (m) => emit(mesh, "enter", m), (m) => emit(mesh, "exit", m));
    else if (t.type === "item") {
      if (d.spin) mesh.rotation.y += dt * 2;
      touching(mesh, s, d.target, (m) => {
        if (!mesh.visible) return;
        mesh.visible = false;
        s.gone = Number(d.respawn);
        if (d.counter) host.count(String(d.counter), Number(d.amount));
        emit(mesh, "collect", m);
      });
    } else if (t.type === "warp") {
      touching(mesh, s, d.target, (m) => {
        const to = named(d.destination, mesh)[0] ?? [...host.sources.keys()].find((x) => x.name === d.destination);
        if (!to) { host.error(`${mesh.name}: 行き先「${d.destination}」がありません`); return; }
        moveTo(m, worldPosition(to));
        // 行き先もワープ装置なら、いったん離れるまで送り返さない
        if (host.sources.get(to)?.template?.type === "warp") stateOf(to).inside.add(m);
        emit(mesh, "warp", m);
      });
    } else if (t.type === "platform") {
      const move = Math.max(0.1, Number(d.seconds)), rest = Number(d.rest), cycle = (move + rest) * 2;
      const at = s.time % cycle;
      const ratio = at < move ? at / move : at < move + rest ? 1 : at < move * 2 + rest ? 1 - (at - move - rest) / move : 0;
      const end = ratio === 0 || ratio === 1;
      const offset = new THREE.Vector3(Number(d.x), Number(d.y), Number(d.z)).multiplyScalar((1 - Math.cos(Math.PI * ratio)) / 2);
      const delta = offset.clone().sub(s.offset);
      const top = boxOf(mesh), before = worldPosition(mesh);
      // 上に乗っているもの: 下の面が床の上の面の近くにあって、横の位置が重なる
      const riders = !d.platformCarriesRiders ? [] : [...host.sources].filter(([m, x]) => {
        if (m === mesh || m.parent?.userData.isObject || x.type === "camera" || x.type === "sound" || x.template?.type === "platform" || !shown(m)) return false;
        const b = boxOf(m);
        return Math.abs(b.min.y - top.max.y) < 0.15 && b.max.x > top.min.x && b.min.x < top.max.x && b.max.z > top.min.z && b.min.z < top.max.z;
      }).map(([m]) => m);
      mesh.position.add(delta); // 差分で動かすので、スクリプトで移した分は残る
      s.offset.copy(offset);
      mesh.updateWorldMatrix(true, false);
      const moved = worldPosition(mesh).sub(before);
      for (const r of riders) moveTo(r, worldPosition(r).add(moved));
      if (end && !s.end && s.time > dt) emit(mesh, "arrive");
      s.end = end;
    } else if (t.type === "spawner") {
      const source = [...host.sources.keys()].find((m) => m !== mesh && m.name === d.source && !copied.has(m));
      if (!source) return;
      if (d.hideSource) source.visible = false;
      for (const c of s.copies) if (!host.sources.has(c)) s.copies.delete(c);
      // 最初の1個はすぐに出す
      if ((s.made && s.time < Number(d.interval)) || s.copies.size >= Number(d.max) || (Number(d.total) && s.made >= Number(d.total))) return;
      s.time = 0;
      s.made++;
      const copy = host.clone(source);
      copied.add(copy);
      s.copies.add(copy);
      copy.visible = true;
      mesh.updateWorldMatrix(true, false);
      moveTo(copy, worldPosition(mesh));
      mesh.getWorldQuaternion(copy.quaternion);
      emit(mesh, "spawn", copy);
    } else if (t.type === "projectile") {
      mesh.translateZ(Number(d.speed) * dt); // +Zが前
      touching(mesh, s, d.target, (m) => {
        emit(mesh, "hit", m);
        if (d.vanish) remove.add(mesh);
      });
      if (Number(d.life) && s.time >= Number(d.life)) remove.add(mesh);
    } else if (t.type === "door") {
      s.closed ??= { position: mesh.position.clone(), rotation: mesh.quaternion.clone() };
      if (d.open === "near") {
        const at = mesh.parent!.localToWorld(s.closed.position.clone());
        s.wanted = named(d.target, mesh).some((m) => worldPosition(m).distanceTo(at) <= Number(d.distance));
      }
      const before = s.open;
      s.open = THREE.MathUtils.clamp(s.open + (s.wanted ? dt : -dt) / Number(d.seconds), 0, 1);
      if (s.open === before) return;
      const geometry = (mesh as THREE.Mesh).geometry;
      geometry.computeBoundingBox();
      // モデルは本体の形が空なので、中身の大きさを使う
      const size = geometry.boundingBox && !geometry.boundingBox.isEmpty() ? geometry.boundingBox.max.x - geometry.boundingBox.min.x : 1;
      const half = (d.hinge === "center" ? 0 : d.hinge === "left" ? -0.5 : 0.5) * size * mesh.scale.x;
      const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(Number(d.angle)) * s.open);
      const pivot = new THREE.Vector3(half, 0, 0);
      const local = pivot.clone().sub(pivot.clone().applyQuaternion(turn)).applyQuaternion(s.closed.rotation);
      mesh.position.copy(s.closed.position).add(local);
      mesh.quaternion.copy(s.closed.rotation).multiply(turn);
      if (s.open === 1) emit(mesh, "open");
      if (s.open === 0) emit(mesh, "close");
    } else if (t.type === "breakable") {
      touching(mesh, s, d.target, (m) => hurt(mesh, Number(d.damage), m));
    } else if (t.type === "interaction") {
      const near = named(d.target, mesh).find((m) => worldPosition(m).distanceTo(worldPosition(mesh)) <= Number(d.distance));
      // クリックは、相手がいなくても(距離を問わず)反応する
      if (d.key === "click" ? host.clicked(mesh) : near && host.pressed(String(d.key))) emit(mesh, "interact", near);
    }
  }

  return {
    api,
    update(dt: number) {
      const remove = new Set<THREE.Object3D>(); // 当たった相手の判定が済んでから消す
      for (const [mesh, o] of [...host.sources]) if (o.template && host.sources.has(mesh)) step(mesh, o, dt, remove);
      updateParticles(dt);
      for (const mesh of remove) {
        if (copied.has(mesh)) host.destroy(mesh);
        else { mesh.visible = false; stateOf(mesh).gone = 0; }
      }
    },
    /** 描く前に呼ぶ(まとめ描きの後) */
    draw() {
      for (const [mesh, o] of host.sources) {
        const hidden = !!o.template?.data.hidden;
        if (hidden) ghost(mesh, true);
        else if (stateOf(mesh).ghost) ghost(mesh, false);
        if (o.template) stateOf(mesh).ghost = hidden;
      }
    },
  };
}
