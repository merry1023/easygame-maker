import { shortcutLabel } from "./shortcuts";
import * as THREE from "three";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import type { ProjectFile } from "../core/files";
import { extrude, primitive } from "../core/mesh";
import { isShape, type MeshData, type SceneObject, type Vec3 } from "../core/scene";
import { applyObject, buildGeometry, createMesh, disposeMesh, faceNormal } from "../runtime/shapes";
import { FILE_DRAG } from "./content";
import { dialog, h } from "./dom";
import { createModal } from "./modal";
import { parseUi, type Size } from "../core/ui";
import { collidersOf, physicsOf, scaled } from "../core/physics";
import { renderLayer } from "../runtime/ui";
import { listenAll } from "./windows";
import { createPolyEdit, ELEMENTS, type ElementKind } from "./polyedit";

const KEY_STORE = "egm-camera-keys";
const ACTIONS = { forward: "前へ", back: "後ろへ", left: "左へ", right: "右へ", down: "下へ", up: "上へ" } as const;
type Action = keyof typeof ACTIONS;
const DEFAULT_KEYS: Record<Action, string> = {
  forward: "KeyW", back: "KeyS", left: "KeyA", right: "KeyD", down: "KeyQ", up: "KeyE",
};

function loadKeys(): Record<Action, string> {
  try { return { ...DEFAULT_KEYS, ...JSON.parse(localStorage.getItem(KEY_STORE) ?? "{}") }; }
  catch { return { ...DEFAULT_KEYS }; }
}

/** 3Dビューを作る。戻り値の dispose は画面を離れるときに呼ぶ */
export type Mode = "translate" | "rotate" | "scale";
export type Transform = { id: string; position: Vec3; rotation: Vec3; scale: Vec3 };
interface Events {
  pickable(id: string): boolean; // 種類による選択制限
  onPick(id: string | undefined, additive: boolean): void;
  onBox(ids: string[], additive: boolean): void;
  onTransform(changes: Transform[]): void;
  onGeometry(id: string, geometry: MeshData): void;
  /** ポリゴン編集の状態が変わった */
  onEditChange(): void;
  onContext(id: string | undefined, x: number, y: number): void;
  onDropFile(fileId: string, position: Vec3): void;
  /** 毎フレーム、カメラの位置を知らせる */
  onFrame(camera: THREE.Camera, meshOf: (id: string) => THREE.Object3D | undefined): void;
}

export function createViewport(events: Events) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x2b313c);
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(3, 6, 4);
  const grid = new THREE.GridHelper(20, 20, 0x8892a6, 0x485164), axes = new THREE.AxesHelper(2);
  scene.add(grid, axes,
    new THREE.HemisphereLight(0xffffff, 0x333844, 1.5), sun);

  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
  const target_ = new THREE.Vector3(0, 0.5, 0);
  let yaw = Math.PI / 4, pitch = 0.5, distance = 6;

  let keys = loadKeys();
  const held = new Set<string>();
  let active = false;
  let objectMode = false;

  const meshes = new Map<string, THREE.Mesh>();
  let objects: SceneObject[] = [];
  let selected: string[] = [];
  const gizmo = new TransformControls(camera, canvas); // 自前のpointer処理より先に登録する
  const pivot = new THREE.Object3D();
  const poly = createPolyEdit(camera, canvas);
  scene.add(gizmo.getHelper(), pivot, poly.overlay);
  let editId: string | undefined;
  let gizmoUsed = false;
  let press: { x: number; y: number } | undefined;
  let proxy: THREE.Object3D | undefined; // 移動・回転・拡大の対象

  // pivotの動きを、複数のオブジェクトや頂点に反映する
  let applyPivot = () => {};
  let commitPivot = () => {};
  const inverse = new THREE.Matrix4();
  const delta = () => { pivot.updateMatrix(); return pivot.matrix.clone().multiply(inverse); };
  const rememberPivot = () => { pivot.updateMatrix(); inverse.copy(pivot.matrix).invert(); };

  const toTransform = (m: THREE.Object3D): Transform => {
    const deg = (r: number) => +THREE.MathUtils.radToDeg(r).toFixed(3);
    return {
      id: m.name, position: m.position.toArray(), scale: m.scale.toArray(),
      rotation: [deg(m.rotation.x), deg(m.rotation.y), deg(m.rotation.z)],
    };
  };

  function target() {
    proxy = undefined;
    applyPivot = commitPivot = () => {};
    pivot.quaternion.identity();
    pivot.scale.set(1, 1, 1);
    const mesh = editId ? meshes.get(editId) : undefined;
    if (mesh) {
      const chosen = [...poly.selected];
      if (chosen.length) {
        mesh.updateMatrixWorld();
        const start = poly.geometry;
        const world = chosen.map((i) => new THREE.Vector3(...start.v[i]).applyMatrix4(mesh.matrixWorld));
        pivot.position.set(0, 0, 0);
        world.forEach((p) => pivot.position.add(p));
        pivot.position.divideScalar(world.length);
        mesh.getWorldQuaternion(pivot.quaternion); // 拡大はオブジェクトの軸
        rememberPivot();
        proxy = pivot;
        let moved = start;
        applyPivot = () => {
          const d = delta();
          const toLocal = mesh.matrixWorld.clone().invert();
          const v = start.v.slice();
          chosen.forEach((i, k) => (v[i] = world[k].clone().applyMatrix4(d).applyMatrix4(toLocal).toArray()));
          moved = { ...start, v };
          mesh.geometry.dispose();
          mesh.geometry = buildGeometry(moved);
          poly.set(mesh, moved);
        };
        commitPivot = () => {
          mesh.userData.geometry = moved;
          events.onGeometry(editId!, moved);
        };
      }
    } else if (selected.length === 1 && !meshes.get(selected[0])?.userData.locked && !meshes.get(selected[0])?.parent?.userData.isObject) {
      proxy = meshes.get(selected[0]);
      commitPivot = () => proxy && events.onTransform([toTransform(proxy)]);
    } else if (selected.some((id) => meshes.get(id) && !meshes.get(id)!.userData.locked)) {
      // masterも選ばれているmaidは、masterと一緒に動くので除く
      // 固定中のものは動かさない
      const movable = selected.flatMap((id) => meshes.get(id) ?? []).filter((m) => !m.userData.locked);
      const chosen = movable.filter((m) => {
        for (let p = m.parent; p; p = p.parent) if (movable.includes(p as typeof m)) return false;
        return true;
      });
      const starts = chosen.map((m) => { m.updateWorldMatrix(true, false); return m.matrixWorld.clone(); });
      pivot.position.set(0, 0, 0);
      starts.forEach((s) => pivot.position.add(new THREE.Vector3().setFromMatrixPosition(s)));
      pivot.position.divideScalar(chosen.length);
      if (chosen.length === 1) chosen[0].getWorldQuaternion(pivot.quaternion); // 拡大はオブジェクトの軸
      rememberPivot();
      proxy = pivot;
      applyPivot = () => {
        const d = delta();
        chosen.forEach((m, i) => {
          // ワールドで動かしてから、master基準の値に戻す
          const next = d.clone().multiply(starts[i]);
          if (m.parent) next.premultiply(m.parent.matrixWorld.clone().invert());
          next.decompose(m.position, m.quaternion, m.scale);
        });
      };
      commitPivot = () => events.onTransform(chosen.map(toTransform));
    }
    if (proxy) gizmo.attach(proxy); else gizmo.detach();
  }
  let gizmoMoved = false;
  gizmo.addEventListener("mouseDown", () => { gizmoUsed = true; gizmoMoved = false; });
  gizmo.addEventListener("objectChange", () => { gizmoMoved = true; applyPivot(); });
  gizmo.addEventListener("mouseUp", () => { if (gizmoMoved) { commitPivot(); target(); } });

  const remove = (id: string, m: THREE.Mesh) => {
    m.removeFromParent();
    disposeMesh(m);
    meshes.delete(id);
  };
  const ndc = (e: { clientX: number; clientY: number }) => {
    const r = canvas.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  };
  const objectAt = (e: { clientX: number; clientY: number }) => {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc(e), camera);
    // 非表示や選択対象外のものは通り抜けて、後ろのものを選ぶ
    for (const { object } of ray.intersectObjects([...meshes.values()], true)) {
      let hit: THREE.Object3D | null = object;
      while (hit && meshes.get(hit.name) !== hit) hit = hit.parent;
      if (hit && shownObject(hit) && events.pickable(hit.name)) return hit.name;
    }
  };
  /** 非表示のmasterに付いているmaidも、見えない扱い */
  const shownObject = (m: THREE.Object3D): boolean => m.visible && (!m.parent || shownObject(m.parent));
  /** 中心か角が四角の中にあるオブジェクト */
  const objectsIn = (inside: (x: number, y: number) => boolean) => {
    const r = canvas.getBoundingClientRect();
    return [...meshes].filter(([, m]) => {
      if (!shownObject(m)) return false;
      m.updateMatrixWorld(true);
      const points = [new THREE.Vector3().setFromMatrixPosition(m.matrixWorld)];
      const p = m.geometry.getAttribute("position");
      if (p) for (let i = 0; i < p.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld));
      else { // 3Dモデルは本体が空なので、中身を囲む箱の角で調べる
        const b = new THREE.Box3(); // maidは別のオブジェクトなので含めない
        for (const child of m.children) if (!child.userData.isObject) b.expandByObject(child);
        if (!b.isEmpty()) for (let i = 0; i < 8; i++) points.push(new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z));
      }
      return points.some((v) => {
        v.project(camera);
        return v.z < 1 && inside(r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height);
      });
    }).map(([id]) => id);
  };

  const hint = h("p", { className: "hint" });
  const setActive = (on: boolean) => {
    active = on;
    if (!on) held.clear();
    wrap.classList.toggle("active", on);
    updateHint();
  };
  /** 今の状態でできる操作を左下に出す */
  function updateHint() {
    const moveKeys = [keys.forward, keys.left, keys.back, keys.right, keys.down, keys.up].map((c) => c.replace(/^(Key|Digit)/, "")).join(" ");
    const view = "ホイール押し込み: 回転 (+Shift: 移動) / ホイール: ズーム / Space+ドラッグ: 回転";
    const mode = objectMode ? "1: カメラ操作へ" : active ? `${moveKeys}: カメラ移動 / Esc: 解除 / 2: オブジェクト操作へ` : "クリック: カメラ移動を有効化 / 2: オブジェクト操作へ";
    let lines: string[];
    if (modal.active) lines = ["マウス: 調整 / X・Y・Z: 軸を指定 / 数値(-可): 入力", "クリック・Enter: 確定 / Esc・右クリック: 取消"];
    else if (editId) lines = [
      `ポリゴン編集(${ELEMENTS[poly.kind]}) 3: 頂点 / 4: 辺 / 5: 面 / Tab・Esc: 終了`,
      "クリック: 選択 / Shift+クリック: 追加・解除 / ドラッグ: 四角で選択",
      ...(poly.selected.size ? [objectMode ? "G: 移動 / R: 回転 / S: 拡大縮小 / E: 押し出し" : "2を押すと G・R・S・E が使えます / ハンドルをドラッグ: 変形"] : []),
      mode, view,
    ];
    else lines = [
      selected.length ? `${selected.length}個を選択中 / 右クリック: メニュー${objects.some((o) => o.type === "sound" && selected.includes(o.id)) ? "(ミュート・距離減衰)" : ""}` : "",
      "クリック: 選択 / Shift+クリック: 複数選択 / ドラッグ: 四角で選択",
      ...(selected.length ? [objectMode ? `G: 移動 / R: 回転 / S: 拡大縮小 / ${shortcutLabel("duplicate")}: 複製 / ${shortcutLabel("delete")}: 削除` : `ハンドルをドラッグ: 変形 / ${shortcutLabel("duplicate")}: 複製 / ${shortcutLabel("delete")}: 削除`] : []),
      mode, view,
    ];
    hint.textContent = lines.filter(Boolean).join("\n");
  }

  const settings = async () => {
    setActive(false);
    const next = { ...keys };
    const name = (code: string) => code.replace(/^(Key|Digit)/, "");
    const rows = (Object.keys(ACTIONS) as Action[]).map((a) => {
      const input = h("input", { readOnly: true, value: name(next[a]) });
      input.onkeydown = (e) => {
        if (["Tab", "Escape", "Enter", "Space", "ShiftLeft", "ShiftRight"].includes(e.code)) return;
        e.preventDefault();
        next[a] = e.code;
        input.value = name(e.code);
      };
      return h("label", {}, ACTIONS[a], input);
    });
    const reset = h("input", { type: "checkbox" });
    if (!(await dialog("キー設定", "保存", ...rows, h("label", {}, "初期設定に戻す", reset)))) return;
    const result = reset.checked ? DEFAULT_KEYS : next;
    if (Object.values(result).some((c) => /^Digit[1-5]$/.test(c))) {
      alert("1〜5はモードや要素の切り替えに使うため、設定できません。");
      return;
    }
    if (new Set(Object.values(result)).size < Object.keys(ACTIONS).length) {
      alert("同じキーが重複しているため、保存しませんでした。");
      return;
    }
    keys = { ...result };
    try { localStorage.setItem(KEY_STORE, JSON.stringify(keys)); } catch { /* 保存できなくても今の画面では使える */ }
    updateHint();
  };

  const info = h("p", { className: "info", role: "status" });
  const wrap = h("div", { className: "viewport" }, canvas, hint, info);
  const mouse = new THREE.Vector2();
  const modal = createModal(camera, canvas, (text) => (info.textContent = text), () => applyPivot());
  let cancelExtrude: (() => void) | undefined;
  const finish = (ok: boolean) => {
    if (!modal.active) return;
    const moved = modal.end(ok);
    gizmo.enabled = true;
    if (moved) commitPivot();
    else cancelExtrude?.();
    cancelExtrude = undefined;
    target();
    updateHint();
  };
  const startModal = (kind: "g" | "r" | "s", dir?: THREE.Vector3) => {
    if (!proxy) return;
    gizmo.enabled = false;
    modal.start(proxy, kind, mouse, dir);
    updateHint();
  };

  function doExtrude() {
    const mesh = editId ? meshes.get(editId) : undefined;
    if (!mesh || modal.active) return;
    const before = poly.geometry, chosen = new Set(poly.selected);
    const result = extrude(before, chosen);
    if (!result) return void (info.textContent = "押し出すには面か辺を選んでください");
    const show = (g: MeshData, selection: Set<number>) => {
      mesh.geometry.dispose();
      mesh.geometry = buildGeometry(g);
      poly.set(mesh, g, selection);
    };
    show(result.geometry, result.selected);
    target();
    // 面の向き(ワールド)
    const dir = new THREE.Vector3();
    for (const i of result.faces) dir.add(faceNormal(before.f[i].map((v) => new THREE.Vector3(...before.v[v]))));
    dir.applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld));
    cancelExtrude = () => show(before, chosen);
    startModal("g", dir.lengthSq() > 0.5 ? dir.normalize() : undefined);
  }

  function startEdit(id: string) {
    const o = objects.find((x) => x.id === id), mesh = meshes.get(id);
    if (!o || o.locked || !mesh || !(isShape(o.type) || o.type === "mesh")) return;
    finish(false);
    editId = id;
    objectMode = true;
    held.clear();
    const data = o.geometry ?? primitive(o.type as Parameters<typeof primitive>[0]);
    // 面を選べるようにポリゴンから作り直す。編集中は画像・動画を貼らない
    mesh.userData.key = undefined;
    applyObject(mesh, { ...o, geometry: data }, files, true);
    mesh.userData.geometry = o.geometry;
    poly.set(mesh, data, new Set());
    target();
    updateHint();
    events.onEditChange();
  }
  function stopEdit() {
    if (!editId) return;
    finish(false);
    const mesh = meshes.get(editId), o = objects.find((x) => x.id === editId);
    editId = undefined;
    poly.stop();
    info.textContent = "";
    if (mesh && o) { mesh.userData.key = undefined; applyObject(mesh, o, files, true); }
    target();
    updateHint();
    events.onEditChange();
  }
  let files: ProjectFile[] = [];
  const setElement = (kind: ElementKind) => {
    finish(false);
    poly.setKind(kind);
    updateHint();
    events.onEditChange();
  };

  const marquee = h("div", { className: "marquee", hidden: true });
  wrap.append(marquee);
  setActive(false);

  const abort = new AbortController();
  const { signal } = abort;
  let space = false;
  let hover = false;
  let drag: { x: number; y: number; id: number } | undefined;

  canvas.addEventListener("pointerenter", () => (hover = true), { signal });
  canvas.addEventListener("pointerleave", () => (hover = false), { signal });
  canvas.addEventListener("mousedown", (e) => e.button === 1 && e.preventDefault(), { signal });
  let menuPress = false;
  canvas.addEventListener("pointerdown", (e) => {
    menuPress = e.button === 2;
    if (e.button === 0) {
      canvas.focus();
      setActive(true);
      press = !space && !gizmoUsed ? { x: e.clientX, y: e.clientY } : undefined;
      if (press) canvas.setPointerCapture(e.pointerId);
    }
    if (e.button === 1 || (e.button === 0 && space)) {
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
    }
  }, { signal });
  const dragged = (e: PointerEvent) => !!press && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= 5;
  canvas.addEventListener("pointermove", (e) => {
    if (press && !gizmoUsed && (dragged(e) || !marquee.hidden)) {
      const r = wrap.getBoundingClientRect();
      marquee.hidden = false;
      Object.assign(marquee.style, {
        left: `${Math.min(press.x, e.clientX) - r.left - 2}px`, top: `${Math.min(press.y, e.clientY) - r.top - 2}px`,
        width: `${Math.abs(e.clientX - press.x)}px`, height: `${Math.abs(e.clientY - press.y)}px`,
      });
    }
  }, { signal });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    if (e.shiftKey) {
      const step = distance * 0.0016;
      target_.addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0), -dx * step);
      target_.addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1), dy * step);
    } else {
      yaw -= dx * 0.006;
      pitch = THREE.MathUtils.clamp(pitch + dy * 0.006, -1.5, 1.5);
    }
  }, { signal });
  const endPress = () => { marquee.hidden = true; press = undefined; gizmoUsed = false; };
  const release = (e: PointerEvent) => {
    if (press && !gizmoUsed) {
      const from = press;
      const box = !marquee.hidden;
      const inside = (x: number, y: number) => x >= Math.min(from.x, e.clientX) && x <= Math.max(from.x, e.clientX) &&
        y >= Math.min(from.y, e.clientY) && y <= Math.max(from.y, e.clientY);
      if (editId) {
        if (box) poly.box(inside, e.shiftKey || e.ctrlKey || e.metaKey);
        else poly.pick(e.clientX, e.clientY, e.shiftKey || e.ctrlKey || e.metaKey);
        target();
        updateHint();
      } else if (box) events.onBox(objectsIn(inside), e.shiftKey || e.ctrlKey || e.metaKey);
      else events.onPick(objectAt(e), e.shiftKey || e.ctrlKey || e.metaKey);
    }
  };
  // 選択の処理で失敗しても、四角が残らないようにする
  const finishPress = (e: PointerEvent) => { try { release(e); } finally { endPress(); } };
  canvas.addEventListener("pointerup", (e) => { if (e.button === 0) finishPress(e); }, { signal });
  // 画面の外で離すなどでpointerupが来なかった場合も確定する
  canvas.addEventListener("pointermove", (e) => { if (press && !(e.buttons & 1)) finishPress(e); }, { signal });
  canvas.addEventListener("pointercancel", endPress, { signal });
  canvas.addEventListener("contextmenu", (e) => {
    // 変形の取消に使った右クリックではメニューを出さない
    if (menuPress) events.onContext(editId ? undefined : objectAt(e), e.clientX, e.clientY);
    menuPress = false;
  }, { signal });
  wrap.addEventListener("dragover", (e) => e.dataTransfer?.types.includes(FILE_DRAG) && e.preventDefault(), { signal });
  wrap.addEventListener("drop", (e) => {
    const id = e.dataTransfer?.getData(FILE_DRAG);
    if (!id) return;
    e.preventDefault();
    // 落とした場所の地面に置く。地面が見えない場所なら注視点
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc(e), camera);
    const point = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    const at = point && point.distanceTo(camera.position) < 100 ? point : target_.clone().setY(0);
    events.onDropFile(id, [+at.x.toFixed(2), 0, +at.z.toFixed(2)]);
  }, { signal });
  canvas.addEventListener("lostpointercapture", () => (drag = undefined), { signal });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const delta = e.deltaY * (e.deltaMode === 1 ? 32 : 1);
    distance = THREE.MathUtils.clamp(distance * Math.exp(delta * 0.001), 0.5, 200);
  }, { signal, passive: false });
  canvas.addEventListener("blur", () => setActive(false), { signal });

  listenAll("pointermove", (e) => { mouse.set(e.clientX, e.clientY); modal.move(mouse); }, { signal });
  listenAll("pointerdown", (e) => {
    if (!modal.active) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.button !== 1) finish(e.button === 0);
  }, { signal, capture: true });

  listenAll("keydown", (e) => {
    const t = e.target as HTMLElement;
    if (e.view !== wrap.ownerDocument.defaultView || !wrap.offsetParent || t.matches("input, textarea, select") || t.closest(".cm-editor") || wrap.ownerDocument.querySelector("dialog[open]")) return;
    if (modal.active) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === "Escape") finish(false);
      else if (e.key === "Enter") finish(true);
      else modal.key(e);
      return;
    }
    if (editId && (e.code === "Tab" || e.code === "Escape") && (t === canvas || t === wrap.ownerDocument.body)) {
      e.preventDefault();
      stopEdit();
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.code === "Digit1" || e.code === "Digit2") {
        objectMode = e.code === "Digit2";
        held.clear();
        setActive(active);
        return;
      }
      const element = ({ Digit3: "vertex", Digit4: "edge", Digit5: "face" } as const)[e.code as "Digit3"];
      if (editId && element) return setElement(element);
      if (editId && objectMode && e.code === "KeyE") {
        e.preventDefault();
        doExtrude();
        return;
      }
      const kind = ({ KeyG: "g", KeyR: "r", KeyS: "s" } as const)[e.code as "KeyG"];
      if (objectMode && kind) {
        e.preventDefault();
        startModal(kind);
        return;
      }
    }
    if (e.code === "Space" && (hover || active) && t.tagName !== "BUTTON") { space = true; gizmo.enabled = false; e.preventDefault(); }
    if (!active || objectMode) {
      if (e.code === "Escape") setActive(false);
      return;
    }
    if (e.code === "Escape") return setActive(false);
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (Object.values(keys).includes(e.code)) { held.add(e.code); e.preventDefault(); }
  }, { signal });
  listenAll("keyup", (e) => {
    if (e.code === "Space") { space = false; gizmo.enabled = true; }
    held.delete(e.code);
  }, { signal });
  listenAll("blur", () => { space = false; gizmo.enabled = true; held.clear(); }, { signal });

  // 別ウィンドウでも動くように、表示しているウィンドウの描画タイミングを使う
  let frame = 0, frameWindow: Window = window, size = "";
  const fitSize = () => {
    const { clientWidth: w, clientHeight: ht } = wrap;
    const ratio = Math.min(frameWindow.devicePixelRatio, 2);
    if (!w || !ht || size === `${w},${ht},${ratio}`) return;
    size = `${w},${ht},${ratio}`;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, ht, false);
    camera.aspect = w / ht;
    camera.updateProjectionMatrix();
  };

  // UIの重ね表示と、ゲームと同じカメラでの確認
  const overlay = h("div", { className: "ui-overlay", hidden: true });
  const frameBox = h("div", { className: "ui-overlay-frame" });
  overlay.append(frameBox);
  wrap.append(overlay);
  const gameCamera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
  const flatCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
  /** 再生と同じく、番号が一番小さいカメラ。なければ固定の視点 */
  function levelCamera() {
    const found = objects.filter((o) => o.camera).sort((a, b) => a.camera!.no - b.camera!.no)[0];
    const lens = found?.camera, mesh = found && meshes.get(found.id);
    const view = lens?.ortho ? flatCamera : gameCamera;
    const aspect = screenSize.width / screenSize.height, half = (lens?.size ?? 10) / 2;
    Object.assign(flatCamera, { left: -half * aspect, right: half * aspect, top: half, bottom: -half });
    gameCamera.fov = lens?.fov ?? 60;
    gameCamera.aspect = aspect;
    view.updateProjectionMatrix();
    if (mesh) {
      mesh.updateWorldMatrix(true, false);
      mesh.matrixWorld.decompose(view.position, view.quaternion, new THREE.Vector3());
    } else {
      view.position.set(0, 5, 8);
      view.lookAt(0, 0, 0);
    }
    return view;
  }
  let screenSize: Size = { width: 16, height: 9 }, gameView = false;
  const fitted = () => {
    const w = wrap.clientWidth, ht = wrap.clientHeight;
    const scale = Math.min(w / screenSize.width, ht / screenSize.height);
    const width = screenSize.width * scale, height = screenSize.height * scale;
    return { x: (w - width) / 2, y: (ht - height) / 2, width, height, scale };
  };
  function setOverlay(file: ProjectFile | undefined, all: ProjectFile[], screen: Size, game: boolean) {
    screenSize = screen;
    gameView = game;
    overlay.hidden = !file && !game;
    overlay.classList.toggle("game", game); // ゲームカメラ中は確認専用
    Object.assign(frameBox.style, { width: `${screen.width}px`, height: `${screen.height}px` });
    let layers: HTMLElement[] = [];
    try { if (file) layers = parseUi(file.code).layers.filter((l) => !l.hidden).map((l) => renderLayer(l, screen, all)); } catch { /* 読めないUIは出さない */ }
    layers.forEach((l) => l.querySelectorAll<HTMLElement>("button, input, textarea").forEach((b) => { b.style.pointerEvents = "none"; b.tabIndex = -1; }));
    frameBox.replaceChildren(...layers);
  }
  function draw() {
    if (!overlay.hidden) {
      const r = fitted();
      Object.assign(frameBox.style, { left: `${r.x}px`, top: `${r.y}px`, transform: `scale(${r.scale})` });
    }
    if (!gameView) return renderer.render(scene, camera);
    const r = fitted();
    const icons = objects.flatMap((o) => (o.type === "sound" || o.type === "camera" ? meshes.get(o.id) ?? [] : []));
    const helpers = [grid, axes, gizmo.getHelper(), poly.overlay, wires, ...icons];
    const shown = helpers.map((x) => x.visible);
    helpers.forEach((x) => (x.visible = false));
    const view = levelCamera();
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.setViewport(r.x, wrap.clientHeight - r.y - r.height, r.width, r.height);
    renderer.setScissor(r.x, wrap.clientHeight - r.y - r.height, r.width, r.height);
    renderer.setScissorTest(true);
    renderer.render(scene, view);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, wrap.clientWidth, wrap.clientHeight);
    helpers.forEach((x, i) => (x.visible = shown[i]));
  }

  // 当たり判定の表示(見た目とは別の緑の線)
  const wires = new THREE.Group();
  scene.add(wires);
  let showWires = false;
  function drawColliders() {
    for (const line of [...wires.children] as THREE.LineSegments[]) { line.geometry.dispose(); wires.remove(line); }
    if (!showWires) return;
    for (const o of objects) {
      const p = physicsOf(o), mesh = meshes.get(o.id);
      if (!p || !mesh?.visible) continue;
      mesh.updateWorldMatrix(true, false);
      const position = new THREE.Vector3(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3();
      mesh.matrixWorld.decompose(position, rotation, scale);
      let bounds;
      if (["mesh", "model", "image", "text"].includes(o.type)) {
        mesh.geometry.computeBoundingBox();
        const box = o.type === "model" ? new THREE.Box3().setFromObject(mesh).applyMatrix4(mesh.matrixWorld.clone().invert()) : mesh.geometry.boundingBox!;
        bounds = { center: box.getCenter(new THREE.Vector3()).toArray(), size: box.getSize(new THREE.Vector3()).toArray() };
      }
      for (const c of collidersOf(o.type, p, bounds).map((x) => scaled(x, scale.toArray()))) {
        const [w, ht, d] = c.size;
        const shape = c.shape === "sphere" ? new THREE.SphereGeometry(w / 2, 12, 8)
          : c.shape === "cylinder" ? new THREE.CylinderGeometry(w / 2, w / 2, ht, 16) : new THREE.BoxGeometry(w, ht, d);
        const line = new THREE.LineSegments(c.shape === "sphere" ? new THREE.WireframeGeometry(shape) : new THREE.EdgesGeometry(shape),
          new THREE.LineBasicMaterial({ color: 0x35ff6b, depthTest: false }));
        shape.dispose();
        line.position.copy(new THREE.Vector3(...c.position).applyQuaternion(rotation).add(position));
        line.quaternion.copy(rotation);
        wires.add(line);
      }
    }
  }

  const clock = new THREE.Timer();
  const loop = (time: number) => {
    frame = frameWindow.requestAnimationFrame(loop);
    fitSize();
    clock.update(time);
    const step = Math.min(clock.getDelta(), 0.1) * Math.max(distance, 3) * 0.8;
    const axis = (plus: Action, minus: Action) => Number(held.has(keys[plus])) - Number(held.has(keys[minus]));
    const f = axis("forward", "back"), r = axis("right", "left");
    target_.x += (-Math.sin(yaw) * f + Math.cos(yaw) * r) * step;
    target_.z += (-Math.cos(yaw) * f - Math.sin(yaw) * r) * step;
    target_.y += axis("up", "down") * step;
    camera.position.setFromSphericalCoords(distance, Math.PI / 2 - pitch, yaw).add(target_);
    camera.lookAt(target_);
    camera.updateMatrix();
    events.onFrame(camera, (id) => meshes.get(id));
    draw();
  };
  /** ウィンドウを移したあとに呼ぶ */
  const restart = () => {
    frameWindow.cancelAnimationFrame(frame);
    frameWindow = wrap.ownerDocument.defaultView ?? window;
    frame = frameWindow.requestAnimationFrame(loop);
  };
  frame = requestAnimationFrame(loop);

  return {
    element: wrap,
    setMode: (mode: Mode) => gizmo.setMode(mode),
    openKeySettings: settings,
    setOverlay,
    setColliders(show: boolean) { showWires = show; drawColliders(); },
    startEdit,
    stopEdit,
    restart,
    setElement,
    extrude: doExtrude,
    get editing() { return editId; },
    get elementKind() { return poly.kind; },
    sync(next: SceneObject[], nextSelected: string[], nextFiles: ProjectFile[], concealed: ReadonlySet<string> = new Set()) {
      finish(false);
      objects = next;
      selected = nextSelected;
      files = nextFiles;
      for (const [id, m] of meshes) if (!objects.some((o) => o.id === id)) remove(id, m);
      for (const o of objects) {
        let m = meshes.get(o.id);
        if (!m) { m = createMesh(); meshes.set(o.id, m); scene.add(m); }
        if (o.id !== editId) applyObject(m, o, files, true);
        m.visible = !concealed.has(o.id);
        m.userData.locked = o.locked || !m.visible; // 見えないものは動かさない
      }
      for (const o of objects) {
        const m = meshes.get(o.id)!, parent = (o.master && meshes.get(o.master)) || scene;
        if (m.parent !== parent) parent.add(m);
      }
      scene.updateMatrixWorld();
      const edited = editId ? objects.find((o) => o.id === editId) : undefined;
      if (editId && (!edited || edited.locked || concealed.has(editId) || selected.length !== 1 || selected[0] !== editId)) return stopEdit();
      if (edited) {
        const mesh = meshes.get(edited.id)!;
        // 自分の確定以外で形が変わった(元に戻すなど)ときは選択を解除する
        const external = mesh.userData.geometry !== edited.geometry;
        const data = edited.geometry ?? primitive(edited.type as Parameters<typeof primitive>[0]);
        mesh.userData.key = undefined;
        applyObject(mesh, { ...edited, geometry: data }, files, true);
        mesh.userData.geometry = edited.geometry;
        poly.set(mesh, data, external ? new Set() : poly.selected);
      }
      drawColliders();
      target();
      updateHint();
    },
    dispose() {
      gizmo.dispose();
      abort.abort();
      frameWindow.cancelAnimationFrame(frame);
      poly.stop();
      meshes.forEach((m, id) => remove(id, m));
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
