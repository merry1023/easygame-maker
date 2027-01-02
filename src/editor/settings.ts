import { toMeters, toShown, unitMark } from "./units";
import { DEFAULT_LAST_ORDER, LAST_ORDERS, type Project } from "../core/project";
import { lodSettings } from "../core/lod";
import { ENGINES, type Engine } from "../core/physics";
import { engineNotes } from "./engineinfo";
import { confirmDialog } from "./dom";
import { instancingSettings, qualitySettings, QUALITY_LEVELS } from "../core/perf";
import { saveProject } from "../core/storage";
import { dialog, h, ruby } from "./dom";

const RESOLUTIONS = [
  ["720p (HD)", 1280, 720], ["HD+", 1600, 900], ["1080p (Full HD)", 1920, 1080],
  ["1440p (WQHD)", 2560, 1440], ["4K (UHD)", 3840, 2160],
] as const;

const field = (label: string, input: HTMLElement) => h("label", {}, h("span", {}, ...ruby(label)), input);

/** プロジェクト設定。保存したらtrue(pを直接書き換える) */
export async function updateProjectSettings(p: Project) {
  const name = h("input", { required: true, value: p.name, maxLength: 60 });
  const desc = h("textarea", { value: p.description, rows: 3 });
  const size = (v: number) => h("input", { type: "number", min: "160", max: "7680", required: true, value: String(v) });
  const w = size(p.screen.width), ht = size(p.screen.height);
  const preset = h("select", {}, h("option", { value: "" }, "カスタム"),
    ...RESOLUTIONS.map(([label, x, y]) => h("option", { value: `${x}x${y}` }, `${label} — ${x}×${y}`)));
  const match = () => {
    preset.value = `${w.value}x${ht.value}`;
    if (preset.selectedIndex < 0) preset.value = "";
  };
  preset.onchange = () => { if (preset.value) [w.value, ht.value] = preset.value.split("x"); };
  w.oninput = ht.oninput = match;
  match();
  const start = h("select", {}, ...p.levels.map((l) => h("option", { value: l.id }, l.name)));
  start.value = p.startLevelId;
  const last = h("select", {}, ...LAST_ORDERS.map((n) => h("option", { value: String(n) }, `${n}個`)));
  last.value = String(p.lastOrder ?? DEFAULT_LAST_ORDER);
  const engine = h("select", {}, ...Object.entries(ENGINES).map(([value, label]) => h("option", { value }, label)));
  engine.value = p.physics ?? "none";
  if (!(await dialog("常識改変", "保存", field("物理エンジン", engine), engineNotes(engine), field("名前", name), field("説明", desc),
    field("解像度", preset), field("画面の幅", w), field("画面の高さ", ht), field("開始レベル", start), field("打ち止め(ラストオーダー)", last)))) return false;
  const before = p.physics ?? "none";
  // エンジンを変えると再現できない設定があるので知らせる。オブジェクトの物理設定は消さない
  const notes = engine.value === "cannon" ? "Cannon-esでは、CCD・スライダージョイント・ジョイントの可動範囲が使えません。挙動も少し変わります。"
    : engine.value === "none" ? "物理が動かなくなり、game.physicsを使うスクリプトはエラーになります。" : "物体の動き方が少し変わることがあります。";
  if (engine.value !== before && before !== "none" && !(await confirmDialog(`物理エンジンを変更しても大丈夫か。${notes}設定は残ります。`))) engine.value = before;
  p.physics = engine.value as Engine;
  Object.assign(p, { name: name.value.trim() || p.name, description: desc.value,
    screen: { width: Number(w.value), height: Number(ht.value) }, startLevelId: start.value, lastOrder: Number(last.value) });
  await saveProject(p);
  return true;
}

/** 遠くの3Dモデルを軽くする設定(このプロジェクト全体)。pを直接書き換える */
export async function lodDialog(p: Project) {
  const now = lodSettings(p.lod);
  const number = (value: number, min: number, max?: number) =>
    h("input", { type: "number", step: "any", required: true, min: String(min), ...(max && { max: String(max) }), value: String(value) });
  const near = number(toShown(now.distances[0]), 0), nearRatio = number(now.ratios[0], 1, 100);
  const far = number(toShown(now.distances[1]), 0), farRatio = number(now.ratios[1], 1, 100);
  if (!(await dialog("LOD設定", "保存", field(`中距離になる距離(${unitMark()})`, near), field("中距離のポリゴン(%)", nearRatio),
    field(`遠距離になる距離(${unitMark()})`, far), field("遠距離のポリゴン(%)", farRatio)))) return;
  p.lod = lodSettings({ distances: [toMeters(near.valueAsNumber), toMeters(far.valueAsNumber)], ratios: [nearRatio.valueAsNumber, farRatio.valueAsNumber] });
  await saveProject(p);
}

/** 同じ見た目の物をまとめて描く設定(このプロジェクト全体)。pを直接書き換える */
export async function instancingDialog(p: Project) {
  const now = instancingSettings(p.instancing);
  const enabled = h("input", { type: "checkbox", checked: now.enabled });
  const min = h("input", { type: "number", required: true, min: "2", value: String(now.min) });
  if (!(await dialog("インスタンシング設定", "保存", field("同じ物をまとめて描く", enabled), field("まとめる個数(以上)", min)))) return;
  p.instancing = instancingSettings({ enabled: enabled.checked, min: min.valueAsNumber });
  await saveProject(p);
}

/** 画質の自動調整(このプロジェクト全体)。pを直接書き換える */
export async function qualityDialog(p: Project) {
  const now = qualitySettings(p.quality);
  const auto = h("input", { type: "checkbox", checked: now.auto });
  const number = (value: number) => h("input", { type: "number", required: true, min: "1", max: "240", value: String(value) });
  const low = number(now.low), high = number(now.high);
  const level = h("select", {}, ...QUALITY_LEVELS.map((q, i) => h("option", { value: String(i) }, q.name)));
  level.value = String(now.level);
  // 自動のときは下限、手動のときはその画質になるので、切り替えたら合う値にする
  auto.onchange = () => { level.value = String(auto.checked ? QUALITY_LEVELS.length - 1 : 0); };
  if (!(await dialog("画質の自動調整", "保存", field("自動で調整する", auto), field("下げるFPS(下回ったら)", low), field("戻すFPS(以上なら)", high),
    field("自動の下限 / 手動の画質", level)))) return;
  p.quality = qualitySettings({ auto: auto.checked, low: low.valueAsNumber, high: high.valueAsNumber, level: Number(level.value) });
  await saveProject(p);
}
