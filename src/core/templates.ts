// オブジェクトテンプレート(オブジェクト系.md)。見た目とは分けて、どの形やモデルにも機能だけを付ける。
// 1つのオブジェクトに付けられるのは1つ。設定の初期値はどれも仮の値
import { PARTICLE_FIELDS } from "./particles";
import { normalizeData, type KindField, type KindValue } from "./objectkinds";

export type TemplateField = KindField & { /** チェックの意味を画面では逆にする */ inverted?: boolean };
export interface Template {
  label: string;
  fields: TemplateField[];
  /** スクリプトで受け取れる出来事 */
  events: Record<string, string>;
  /** 設定は専用のエディタで行う(インスペクタには有効のチェックだけを出す) */
  editor?: boolean;
}
export interface TemplateData { type: string; data: Record<string, KindValue> }

const num = (key: string, label: string, value: number, min = 0, max = 100000): TemplateField => ({ key, label, type: "number", default: value, min, max });
/** 長さの欄。保存はmで、画面では選んでいる単位になる */
const len = (...args: Parameters<typeof num>): TemplateField => ({ ...num(...args), length: true }) as TemplateField;
const text = (key: string, label: string, value = ""): TemplateField => ({ key, label, type: "text", default: value });
const flag = (key: string, label: string, value: boolean): TemplateField => ({ key, label, type: "boolean", default: value });
const choice = (key: string, label: string, value: string, options: Record<string, string>): TemplateField => ({ key, label, type: "choice", default: value, options });
const target = (label = "反応する相手の名前") => text("target", label, "プレイヤー");
const common = [flag("enabled", "機能を使う", true)];

export const TEMPLATES: Record<string, Template> = {
  trigger: { label: "トリガー・判定領域", events: { enter: "入った", exit: "出た" },
    fields: [...common, target(), flag("hidden", "ゲーム中は見えない", true)] },
  item: { label: "アイテム・取得物", events: { collect: "取られた", respawn: "また出た" },
    fields: [...common, target("取る相手の名前"), text("counter", "増やすカウンター名", "アイテム"), num("amount", "増やす数", 1, -100000),
      num("respawn", "また出るまでの秒数(0は出ない)", 0), flag("spin", "回して目立たせる", true)] },
  warp: { label: "ワープ装置", events: { warp: "ワープさせた" },
    fields: [...common, target("ワープさせる相手の名前"), text("destination", "行き先のオブジェクト名")] },
  platform: { label: "動く床", events: { arrive: "端に着いた" },
    fields: [...common, len("x", "動く幅 X", 3, -1000), len("y", "動く幅 Y", 0, -1000), len("z", "動く幅 Z", 0, -1000),
      num("seconds", "片道の秒数", 2, 0.1), num("rest", "端で待つ秒数", 0.5),
      { ...flag("platformCarriesRiders", "床だけ動くんかい", true), inverted: true }] },
  spawner: { label: "スポーン地点", events: { spawn: "出現させた" },
    fields: [...common, text("source", "出すオブジェクトの名前"), num("interval", "出す間隔(秒)", 3, 0.05), num("max", "同時に出せる数", 5, 1, 1000),
      num("total", "合計で出す数(0は無限)", 0), flag("hideSource", "元のオブジェクトは隠す", true)] },
  projectile: { label: "飛翔体・弾丸", events: { hit: "当たった" },
    fields: [...common, len("speed", "速さ(毎秒)", 10, -1000), num("life", "消えるまでの秒数(0は消えない)", 3), text("target", "当たる相手の名前"),
      flag("vanish", "当たったら消える", true)] },
  door: { label: "ドア・開閉", events: { open: "開いた", close: "閉じた" },
    fields: [...common, choice("open", "開き方", "near", { near: "相手が近づいたら", script: "スクリプトからだけ" }), target(), len("distance", "近づく距離", 2),
      choice("hinge", "軸の位置", "left", { left: "左端", center: "中心", right: "右端" }), num("angle", "開く角度", 90, -360, 360), num("seconds", "開くのにかかる秒数", 0.5, 0.01)] },
  breakable: { label: "破壊可能", events: { damage: "ダメージを受けた", break: "壊れた" },
    fields: [...common, num("hp", "耐久値", 3, 1), text("target", "ぶつかるとダメージを与える相手の名前"), num("damage", "ぶつかったときのダメージ", 1),
      num("respawn", "直るまでの秒数(0は直らない)", 0)] },
  interaction: { label: "調べる・操作する", events: { interact: "調べた" },
    fields: [...common, target("調べる側の名前"), len("distance", "調べられる距離", 2), choice("key", "操作", "KeyE",
      { KeyE: "Eキー", KeyF: "Fキー", Enter: "Enterキー", Space: "スペースキー", click: "クリック・タップ" })] },
  particle: { label: "パーティクル源", events: {}, editor: true, fields: [...common, ...PARTICLE_FIELDS] },
  light: { label: "照明", events: {},
    fields: [...common, choice("kind", "光の種類", "point", { point: "点光源", spot: "スポットライト(下向き)", directional: "平行光源(下向き)" }),
      { key: "lightColor", label: "光の色", type: "color", default: "#ffd9a0" }, num("intensity", "明るさ", 10, 0, 1000), len("distance", "届く距離(0は無限)", 10),
      num("angle", "スポットの広がり(度)", 30, 1, 89)] },
};

export const templateOf = (type: unknown): Template | undefined =>
  (typeof type === "string" && Object.hasOwn(TEMPLATES, type) ? TEMPLATES[type] : undefined);

/** 足りない・おかしい設定は初期値にする。知らない種類は外す */
export function normalizeTemplate(value: unknown): TemplateData | undefined {
  const source = value as TemplateData | undefined;
  const template = templateOf(source?.type);
  return template && { type: source!.type, data: normalizeData({ label: "", build: null as never, fields: template.fields }, source!.data) };
}

export const createTemplate = (type: string): TemplateData => normalizeTemplate({ type, data: {} })!;
