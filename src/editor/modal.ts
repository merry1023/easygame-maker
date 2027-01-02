// Blender風の操作: G移動 / R回転 / S拡大縮小 → X,Y,Zで軸指定 → 数字入力 → クリックで確定
import * as THREE from "three";
import { lengthUnit, toMeters } from "./units";

type Kind = "g" | "r" | "s";
type Axis = 0 | 1 | 2;
const LABEL = { g: "移動", r: "回転", s: "拡大縮小" };

export function createModal(camera: THREE.PerspectiveCamera, canvas: HTMLElement, info: (text: string) => void, onChange: () => void) {
  let state: {
    mesh: THREE.Object3D; kind: Kind; axis?: Axis; dir?: THREE.Vector3; typed: string;
    from: THREE.Vector2; to: THREE.Vector2;
    position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3;
  } | undefined;

  const toScreen = (v: THREE.Vector3) => {
    const p = v.clone().project(camera), r = canvas.getBoundingClientRect();
    return new THREE.Vector2(r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height);
  };

  function apply() {
    if (!state) return;
    const { mesh, kind, axis, typed, from, to, position } = state;
    mesh.position.copy(position);
    mesh.quaternion.copy(state.quaternion);
    mesh.scale.copy(state.scale);
    const n = (axis !== undefined || state.dir) && typed !== "" ? Number(typed) : NaN;
    // 移動の数値は、選んでいる長さの単位で受け取る
    const num = Number.isFinite(n) ? (kind === "g" ? toMeters(n) : n) : typed === "-" ? 0 : undefined;
    // 押し出し中は軸を指定しない限り面の向きに沿って動かす
    const unit = axis !== undefined ? new THREE.Vector3().setComponent(axis, 1) : kind === "g" ? state.dir : undefined;
    const center = toScreen(position);
    if (kind === "g") {
      // 1ピクセルがワールドで何単位か
      const depth = position.distanceTo(camera.position);
      const perPixel = (2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / canvas.clientHeight;
      const d = to.clone().sub(from);
      if (unit) {
        const axisScreen = toScreen(position.clone().add(unit)).sub(center);
        // 軸がカメラの方を向いているときは上下の動きを使う
        const depth2 = position.distanceTo(camera.position) * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
        const amount = num ?? (axisScreen.length() < 8 ? -d.y * depth2 / canvas.clientHeight : d.dot(axisScreen) / axisScreen.lengthSq());
        mesh.position.addScaledVector(unit, amount);
      } else {
        mesh.position.addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0), d.x * perPixel);
        mesh.position.addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1), -d.y * perPixel);
      }
    } else if (kind === "r") {
      const view = camera.position.clone().sub(position).normalize();
      const a = from.clone().sub(center), b = to.clone().sub(center);
      let angle = -Math.atan2(a.cross(b), a.dot(b));
      if (unit && unit.dot(view) < 0) angle = -angle;
      if (num !== undefined) angle = THREE.MathUtils.degToRad(num);
      mesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(unit ?? view, angle));
    } else {
      const factor = num ?? to.distanceTo(center) / Math.max(from.distanceTo(center), 1);
      if (axis === undefined) mesh.scale.multiplyScalar(factor || 0.01);
      else mesh.scale.setComponent(axis, state.scale.getComponent(axis) * factor || 0.01);
    }
    onChange();
    info(`${LABEL[kind]} ${axis === undefined ? "" : "XYZ"[axis] + "軸"} ${typed}${kind === "g" && typed ? lengthUnit() : ""}(クリック/Enterで確定、Esc/右クリックで取消)`);
  }

  return {
    get active() { return !!state; },
    start(mesh: THREE.Object3D, kind: Kind, mouse: THREE.Vector2, dir?: THREE.Vector3) {
      state = {
        mesh, kind, dir, typed: "", from: mouse.clone(), to: mouse.clone(),
        position: mesh.position.clone(), quaternion: mesh.quaternion.clone(), scale: mesh.scale.clone(),
      };
      apply();
    },
    move(mouse: THREE.Vector2) { if (state) { state.to.copy(mouse); apply(); } },
    key(e: KeyboardEvent) {
      if (!state) return;
      const axis = ["KeyX", "KeyY", "KeyZ"].indexOf(e.code);
      if (axis >= 0) state.axis = axis as Axis;
      else if (e.key === "Backspace") state.typed = state.typed.slice(0, -1);
      else if ((state.axis !== undefined || state.dir) && e.key === "-") state.typed = state.typed.startsWith("-") ? state.typed.slice(1) : "-" + state.typed;
      else if ((state.axis !== undefined || state.dir) && /^[\d.]$/.test(e.key)) state.typed += e.key;
      apply();
    },
    /** 確定ならそのmeshを返す。取消なら元に戻す */
    end(ok: boolean) {
      if (!state) return;
      const { mesh, position, quaternion, scale } = state;
      if (!ok) { mesh.position.copy(position); mesh.quaternion.copy(quaternion); mesh.scale.copy(scale); }
      state = undefined;
      onChange();
      info("");
      return ok ? mesh : undefined;
    },
  };
}
