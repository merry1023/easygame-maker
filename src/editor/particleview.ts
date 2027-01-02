// パーティクルエディタ。左でプレビューし、右で設定する
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mediaType, type ProjectFile } from "../core/files";
import { PARTICLE_GROUPS, PARTICLE_PRESETS } from "../core/particles";
import type { SceneObject } from "../core/scene";
import { createTemplate, type TemplateData } from "../core/templates";
import { createParticles } from "../runtime/particles";
import { button, h } from "./dom";
import { dataFields } from "./fields";

interface Options {
  object(): SceneObject | undefined;
  files(): ProjectFile[];
  change(template: TemplateData): void;
}

export function createParticleView(o: Options) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x2b313c);
  scene.add(new THREE.GridHelper(10, 10, 0x8892a6, 0x454d5e));
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
  camera.position.set(0, 3, 7);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1.5, 0);
  controls.update();
  const particles = createParticles((name) => o.files().find((f) => f.name === name && mediaType(f) === "image")?.data);
  scene.add(particles.points);
  // 源の位置は原点。向きはオブジェクトの回転を使う
  const matrix = new THREE.Matrix4();

  const info = h("span", { className: "note" });
  const stage = h("div", { className: "particle-stage" }, renderer.domElement);
  const form = h("div", { className: "particle-form" });
  const restart = () => { particles.clear(); };
  const element = h("div", { className: "preview particle" },
    h("div", { className: "particle-main" }, h("div", { className: "toolbar" }, button("最初から出し直す", restart), info), stage), form);

  let shown = "";
  // Tabで次の欄へ移った後に作り直す(先に作り直すと、入力位置が失われる)
  const update = () => void setTimeout(rebuild);
  function rebuild() {
    const object = o.object();
    if (!object?.template) return;
    const { data } = object.template;
    matrix.makeRotationFromEuler(new THREE.Euler(...(object.rotation.map(THREE.MathUtils.degToRad) as [number, number, number])));
    const images = o.files().filter((f) => mediaType(f) === "image").map((f) => f.name);
    const state = JSON.stringify([data, images]);
    if (state === shown) return;
    shown = state;
    const change = (next: TemplateData["data"]) => o.change({ type: "particle", data: next });
    const focusable = () => [...form.querySelectorAll<HTMLElement>("input, select, button")];
    const focused = focusable().indexOf(form.ownerDocument.activeElement as HTMLElement), top = form.scrollTop;
    const preset = h("select", {}, h("option", { value: "" }, "選ぶと設定を置き換え"), ...Object.keys(PARTICLE_PRESETS).map((name) => h("option", { value: name }, name)));
    preset.onchange = () => {
      if (!preset.value) return;
      change({ ...createTemplate("particle").data, enabled: data.enabled, ...PARTICLE_PRESETS[preset.value] });
      restart();
    };
    form.replaceChildren(h("label", {}, "プリセット", preset), ...PARTICLE_GROUPS.map(([title, fields]) => {
      const rows = dataFields(fields, data, change, () => { shown = ""; update(); });
      // 画像は名前を打たずに選べるようにする
      const at = fields.findIndex((f) => f.key === "image");
      if (at >= 0) {
        const select = h("select", {}, h("option", { value: "" }, "(なし)"), ...images.map((name) => h("option", { value: name }, name)));
        select.value = images.includes(String(data.image)) ? String(data.image) : "";
        select.onchange = () => change({ ...data, image: select.value });
        rows[at] = h("label", {}, "画像(形が画像のとき)", select);
      }
      return h("section", {}, h("h3", {}, title), ...rows);
    }));
    form.scrollTop = top;
    if (focused >= 0) focusable()[focused]?.focus({ preventScroll: true });
  }
  update();

  let last: number | undefined, width = 0, height = 0, stopped = 0;
  renderer.setAnimationLoop((time) => {
    const dt = last === undefined ? 0 : Math.min((time - last) / 1000, 0.1);
    last = time;
    const object = o.object();
    if (element.hidden || !object?.template) return;
    if (stage.clientWidth !== width || stage.clientHeight !== height) {
      width = stage.clientWidth;
      height = stage.clientHeight;
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    const d = object.template.data;
    // 一定時間だけ出す設定は、出し終わって消えたら繰り返して見せる
    const done = Number(d.duration) > 0 && !particles.count;
    stopped = done ? stopped + dt : 0;
    if (stopped > 1) { restart(); stopped = 0; }
    particles.update(dt, d, matrix, true);
    info.textContent = `粒の数: ${particles.count}`;
    renderer.render(scene, camera);
  });

  return {
    element,
    update,
    focus: () => {},
    destroy() {
      renderer.setAnimationLoop(null);
      controls.dispose();
      particles.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      element.remove();
    },
  };
}
