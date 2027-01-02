// パーティクル源の設定とプリセット。液体は担当しない(オブジェクト系.md)。数値はどれも仮
import type { KindValue } from "./objectkinds";
import type { TemplateField } from "./templates";

const num = (key: string, label: string, value: number, min = 0, max = 100000): TemplateField => ({ key, label, type: "number", default: value, min, max });
const len = (...args: Parameters<typeof num>): TemplateField => ({ ...num(...args), length: true }) as TemplateField;
const flag = (key: string, label: string, value: boolean): TemplateField => ({ key, label, type: "boolean", default: value });
const color = (key: string, label: string, value: string): TemplateField => ({ key, label, type: "color", default: value });
const choice = (key: string, label: string, value: string, options: Record<string, string>): TemplateField => ({ key, label, type: "choice", default: value, options });

export const MAX_PARTICLES = 5000;

export const PARTICLE_GROUPS: [string, TemplateField[]][] = [
  ["出し方", [
    flag("autoPlay", "最初から出す", true),
    num("rate", "1秒に出す数", 20, 0, 2000),
    num("burst", "出し始めに一度に出す数", 0, 0, MAX_PARTICLES),
    num("duration", "出し続ける秒数(0はずっと)", 0),
    num("maxCount", "同時に存在できる数", 500, 1, MAX_PARTICLES),
    choice("area", "出る場所の形", "point", { point: "1点", sphere: "球の中", box: "箱の中", circle: "円の上" }),
    len("areaSize", "出る場所の大きさ", 1),
    flag("local", "出た後もオブジェクトについてくる", false),
    flag("hidden", "ゲーム中は見えない", true),
  ]],
  ["動き", [
    num("dirX", "向き X", 0, -100, 100), num("dirY", "向き Y", 1, -100, 100), num("dirZ", "向き Z", 0, -100, 100),
    num("spread", "広がる角度(度)", 25, 0, 180),
    num("emitSpeed", "飛び出す速さ", 1.5, -1000, 1000),
    num("speedRandom", "速さのばらつき(%)", 30, 0, 100),
    num("gravity", "重力(下向きがマイナス)", 0, -1000, 1000),
    num("drag", "空気抵抗", 0, 0, 100),
    num("windX", "風 X", 0, -1000, 1000), num("windZ", "風 Z", 0, -1000, 1000),
    num("turbulence", "ゆらぎ", 0, 0, 100),
  ]],
  ["見た目", [
    choice("texture", "粒の形", "soft", { soft: "ぼんやりした丸", circle: "くっきりした丸", square: "四角", star: "星", image: "画像" }),
    { key: "image", label: "画像の名前(形が画像のとき)", type: "text", default: "" },
    choice("blend", "重ね方", "normal", { normal: "ふつう", add: "光る(加算)" }),
    num("lifetime", "粒が消えるまでの秒数", 2, 0.05, 600),
    num("lifeRandom", "秒数のばらつき(%)", 20, 0, 100),
    len("sizeStart", "最初の大きさ", 0.4, 0, 100),
    len("sizeEnd", "最後の大きさ", 0.8, 0, 100),
    num("sizeRandom", "大きさのばらつき(%)", 20, 0, 100),
    color("colorStart", "最初の色", "#ffffff"),
    color("colorEnd", "最後の色", "#ffffff"),
    num("alphaStart", "最初の濃さ(0〜1)", 0.8, 0, 1),
    num("alphaEnd", "最後の濃さ(0〜1)", 0, 0, 1),
    num("fadeIn", "現れるのにかける割合(0〜1)", 0.1, 0, 1),
    num("spin", "回る速さ(度/秒)", 0, -3600, 3600),
  ]],
];

export const PARTICLE_FIELDS = PARTICLE_GROUPS.flatMap(([, fields]) => fields);

/** 名前と、初期値から変える項目 */
export const PARTICLE_PRESETS: Record<string, Record<string, KindValue>> = {
  "煙": { rate: 12, emitSpeed: 1, spread: 20, lifetime: 3.5, sizeStart: 0.4, sizeEnd: 1.8, colorStart: "#777777", colorEnd: "#bbbbbb", alphaStart: 0.6, turbulence: 0.6, spin: 20 },
  "炎": { rate: 60, emitSpeed: 1.6, spread: 12, lifetime: 0.9, sizeStart: 0.7, sizeEnd: 0.1, colorStart: "#ffd040", colorEnd: "#d01000", alphaStart: 0.9, blend: "add", area: "circle", areaSize: 0.6, turbulence: 1 },
  "火花": { rate: 0, burst: 120, duration: 0.1, emitSpeed: 5, speedRandom: 70, spread: 180, gravity: -9.8, lifetime: 1.2, sizeStart: 0.12, sizeEnd: 0.02, colorStart: "#fff2a0", colorEnd: "#ff6000", alphaStart: 1, fadeIn: 0, blend: "add" },
  "霧": { rate: 8, maxCount: 200, emitSpeed: 0.2, spread: 180, lifetime: 6, sizeStart: 2, sizeEnd: 3, colorStart: "#cfd8e0", colorEnd: "#cfd8e0", alphaStart: 0.25, fadeIn: 0.3, area: "box", areaSize: 5, windX: 0.2 },
  "粉塵": { rate: 0, burst: 60, duration: 0.1, emitSpeed: 2, spread: 80, drag: 2.5, gravity: -0.8, lifetime: 2, sizeStart: 0.25, sizeEnd: 0.6, colorStart: "#a89070", colorEnd: "#a89070", alphaStart: 0.7, area: "circle", areaSize: 0.8 },
  "雨": { rate: 300, maxCount: 1500, area: "box", areaSize: 10, dirY: -1, spread: 0, emitSpeed: 10, lifetime: 1, sizeStart: 0.08, sizeEnd: 0.08, colorStart: "#9ec4ff", colorEnd: "#9ec4ff", alphaStart: 0.8, alphaEnd: 0.6, fadeIn: 0 },
  "雪": { rate: 60, maxCount: 800, area: "box", areaSize: 10, dirY: -1, spread: 10, emitSpeed: 0.8, lifetime: 8, sizeStart: 0.12, sizeEnd: 0.12, alphaStart: 0.9, alphaEnd: 0.8, turbulence: 0.5 },
};
