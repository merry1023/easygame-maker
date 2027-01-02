// UIファイル(.ui)の形式と、配置・重なりの計算
import type { ProjectFile } from "./files";

export const NODE_TYPES = {
  text: "文字", image: "画像", button: "ボタン", input: "入力欄", message: "メッセージ欄", panel: "ウィンドウ",
  check: "チェックボックス", toggle: "スイッチ", slider: "スライダー", stepper: "数の増減", select: "プルダウン", radio: "ラジオボタン", color: "色選び", stars: "星の評価",
  gauge: "ゲージ", ring: "円ゲージ", time: "時間表示",
  messagearea: "メッセージエリア",
  rect: "正方形", circle: "円", triangle: "三角形", star: "星", line: "線",
  keybutton: "タッチボタン", stick: "タッチスティック", volume: "音量設定", lod: "LOD設定", instancing: "まとめ描き設定", quality: "画質設定",
} as const;
export type NodeType = keyof typeof NODE_TYPES;
export const ACTIONS = { "": "なし(スクリプトで使う)", change: "UIを切り替える", show: "UIを重ねて表示", close: "UIを閉じる", back: "前のUIに戻る", restart: "最初からやり直す", fullscreen: "全画面表示を切り替える" } as const;
/** プレイヤーが値を変えられる部品(onInputが呼ばれる) */
export const VALUE_TYPES: NodeType[] = ["input", "check", "toggle", "slider", "stepper", "select", "radio", "color", "stars"];
/** タッチ操作の部品に割り当てられるキー */
export const TOUCH_KEYS: [string, string][] = [["Space", "スペース"], ["Enter", "Enter"], ["ShiftLeft", "Shift"], ["KeyW", "W"], ["KeyA", "A"], ["KeyS", "S"], ["KeyD", "D"],
  ["ArrowUp", "↑"], ["ArrowDown", "↓"], ["ArrowLeft", "←"], ["ArrowRight", "→"], ["KeyZ", "Z"], ["KeyX", "X"], ["KeyE", "E"], ["KeyF", "F"], ["KeyR", "R"]];
export const STICK_MODES: [string, string][] = [["wasd", "WASDキー"], ["arrows", "矢印キー"]];

export interface UiNode {
  id: string; name: string; type: NodeType; parent?: string;
  ax: number; ay: number; // 基準点(0, 0.5, 1)
  x: number; y: number;   // 基準点から部品の中心まで
  w: number; h: number; rot: number;
  fill: string; color: string; stroke: string; strokeWidth: number; radius: number; opacity: number;
  text: string; size: number; bold: boolean; align: "left" | "center" | "right";
  asset?: string;
  off?: boolean; // ゲームでは表示しない
  scenario?: string; // メッセージエリアにアタッチした.sefのファイルID
  role?: "frame" | "name" | "portrait" | "body"; // メッセージエリア内の役割
  placeholder: string; multiline: boolean; maxLength: number; // 入力欄(maxLength 0は無制限)
  variable: string; value: number; max: number;
  min: number; step: number; // スライダーと数の増減
  options: string; choice: string; // 選択肢(1行に1つ)と、選んでいる値(色選びは色)
  key: string; // タッチ操作の部品が押すキー
  action: keyof typeof ACTIONS; target: string;
}
export interface Layer { id: string; name: string; pause: boolean; hidden: boolean; nodes: UiNode[] } // nodesは後ろほど手前
export interface UiDoc { order: number; startHidden: boolean; fit: boolean; layers: Layer[] } // layersは後ろほど手前。fitは画面の比率に合わせて広げる

/** {変数名}を値に置き換えた文字 */
export const fill = (text: string, vars: Record<string, unknown>) =>
  text.replace(/\{([^{}]+)\}/g, (all, key) => (Object.hasOwn(vars, key) ? String(vars[key]) : all));
/** 入力欄に表示している文字。変数名があれば変数の値 */
export const inputText = (n: UiNode, vars: Record<string, unknown>) => (n.variable && Object.hasOwn(vars, n.variable) ? String(vars[n.variable]) : n.text);

// 値を持つ部品は、変数名があれば変数が優先
const raw = (n: UiNode, vars: Record<string, unknown>) => (n.variable && Object.hasOwn(vars, n.variable) ? vars[n.variable] : undefined);
export const numberOf = (n: UiNode, vars: Record<string, unknown>) => Number(raw(n, vars) ?? n.value) || 0;
export const isOn = (n: UiNode, vars: Record<string, unknown>) => {
  const v = raw(n, vars);
  return v === undefined ? n.value > 0 : !!v && v !== "false" && v !== "0";
};
export const optionsOf = (n: UiNode) => n.options.split("\n").map((o) => o.trim()).filter(Boolean);
export const choiceOf = (n: UiNode, vars: Record<string, unknown>) => String(raw(n, vars) ?? (n.choice || (n.type === "color" ? "#ffffff" : optionsOf(n)[0] ?? "")));

export interface Size { width: number; height: number }
export const uiName = (f: ProjectFile) => f.name.replace(/\.ui$/i, "");
export const newLayer = (name: string): Layer => ({ id: crypto.randomUUID(), name, pause: false, hidden: false, nodes: [] });
export const emptyUi = (): UiDoc => ({ order: 0, startHidden: false, fit: false, layers: [newLayer("レイヤー1")] });

// 部品ごとの初期値。ここにない項目は下の共通の値になる
const DEFAULTS: Partial<Record<NodeType, Partial<UiNode>>> = {
  text: { w: 320, h: 64, text: "テキスト", size: 40 },
  image: { w: 200, h: 200 },
  button: { w: 240, h: 72, fill: "#2563eb", radius: 12, text: "ボタン" },
  gauge: { w: 320, h: 32, fill: "#22c55e" },
  rect: { w: 200, h: 200, fill: "#1e293b" },
  circle: { w: 200, h: 200, fill: "#1e293b" },
  input: { w: 320, h: 56, fill: "#ffffff", color: "#111827", stroke: "#2563eb", strokeWidth: 2, radius: 8, bold: false, align: "left", placeholder: "文字を入力" },
  message: { w: 900, h: 200, fill: "#1e293b", radius: 12, text: "ここにメッセージが表示されます。", bold: false, value: 30, stroke: "#ffffff", strokeWidth: 2 },
  messagearea: { w: 1100, h: 260 },
  panel: { w: 500, h: 360, fill: "#1e293b", radius: 12, text: "ウィンドウ" },
  check: { w: 320, h: 48, fill: "#2563eb", text: "チェックボックス", value: 0 },
  toggle: { w: 320, h: 56, fill: "#22c55e", text: "スイッチ", value: 0 },
  slider: { w: 420, h: 48, fill: "#2563eb", text: "スライダー" },
  stepper: { w: 360, h: 64, fill: "#2563eb", text: "数", value: 1, max: 10 },
  select: { w: 320, h: 56, fill: "#1e293b", radius: 8 },
  radio: { w: 320, h: 160, fill: "#2563eb" },
  color: { w: 320, h: 56, fill: "#2563eb", text: "色", choice: "#ff0000" },
  stars: { w: 320, h: 64, fill: "#facc15", size: 48, value: 3, max: 5 },
  ring: { w: 160, h: 160, fill: "#22c55e" },
  time: { w: 240, h: 64, size: 40, value: 0 },
  triangle: { w: 200, h: 180, fill: "#1e293b" },
  star: { w: 200, h: 200, fill: "#facc15" },
  line: { w: 320, h: 24, fill: "#ffffff", strokeWidth: 4 },
  keybutton: { w: 120, h: 120, fill: "#0f172a", radius: 60, text: "ジャンプ", size: 24, opacity: 0.8 },
  stick: { w: 200, h: 200, fill: "#94a3b8", key: "wasd", opacity: 0.8 },
  volume: { w: 420, h: 280, fill: "#2563eb", radius: 12, size: 24 },
  lod: { w: 420, h: 200, fill: "#1e293b", radius: 12, size: 24 },
  instancing: { w: 420, h: 140, fill: "#1e293b", radius: 12, size: 24 },
  quality: { w: 420, h: 140, fill: "#1e293b", radius: 12, size: 24 },
};

export function newNode(type: NodeType, name: string): UiNode {
  return {
    id: crypto.randomUUID(), name, type, ax: 0.5, ay: 0.5, x: 0, y: 0, w: 200, h: 200, rot: 0,
    placeholder: "", multiline: false, maxLength: 0,
    fill: "", color: "#ffffff", stroke: "#000000", strokeWidth: 0, radius: 0, opacity: 1,
    text: "", size: 28, bold: true, align: "center",
    variable: "", value: 50, max: 100, min: 0, step: 1, options: "選択肢1\n選択肢2\n選択肢3", choice: "", key: "Space", action: "", target: "",
    ...DEFAULTS[type],
  };
}

export function parseUi(code = ""): UiDoc {
  if (!code) return emptyUi();
  const d = JSON.parse(code);
  if (!Array.isArray(d?.layers)) throw new Error("UIファイルの形式が違います");
  const layers = d.layers.map((l: any) => ({
    ...newLayer(String(l.name ?? "レイヤー")), ...l,
    nodes: (Array.isArray(l.nodes) ? l.nodes : []).filter((n: any) => Object.hasOwn(NODE_TYPES, n?.type))
      .map((n: any) => ({ ...newNode(n.type, String(n.name ?? "部品")), ...n })),
  }));
  return { order: Number(d.order) || 0, startHidden: d.startHidden === true, fit: d.fit === true, layers: layers.length ? layers : [newLayer("レイヤー1")] };
}

export function containerOf(layer: Layer, n: UiNode, screen: Size): Size {
  const p = layer.nodes.find((x) => x.id === n.parent);
  return p ? { width: p.w, height: p.h } : screen;
}
export const centerOf = (n: UiNode, c: Size) => ({ x: n.ax * c.width + n.x, y: n.ay * c.height + n.y });

/**
 * 設計より広い(高い)画面に合わせた部品の位置と大きさ。
 * 端いっぱいの部品は伸ばし、基準点が中央のままでも端の1/3にある部品は端に寄せる
 */
export function fitRect(n: UiNode, design: Size, actual: Size) {
  const axis = (anchor: number, offset: number, size: number, from: number, to: number) => {
    const center = anchor * from + offset, extra = to - from;
    if (size >= from * 0.9) return { start: center - size / 2, size: size + extra };
    const a = anchor !== 0.5 ? anchor : center < from / 3 ? 0 : center > (from * 2) / 3 ? 1 : 0.5;
    return { start: center - size / 2 + a * extra, size };
  };
  const h = axis(n.ax, n.x, n.w, design.width, actual.width), v = axis(n.ay, n.y, n.h, design.height, actual.height);
  return { left: h.start, top: v.start, width: h.size, height: v.size };
}

export function cornersOf(n: UiNode, c: Size) {
  const center = centerOf(n, c), a = (n.rot * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
    const x = (sx * n.w) / 2, y = (sy * n.h) / 2;
    return { x: center.x + x * cos - y * sin, y: center.y + x * sin + y * cos };
  });
}

/** 指定した部品を、同じレイヤーの兄弟の中で一番手前にする(選んだ部品どうしの順番は保つ) */
export function raise(layer: Layer, ids: Set<string>) {
  layer.nodes = [...layer.nodes.filter((n) => !ids.has(n.id)), ...layer.nodes.filter((n) => ids.has(n.id))];
}

export function descendants(layer: Layer, ids: Set<string>) {
  for (let size = -1; size !== ids.size; ) {
    size = ids.size;
    for (const n of layer.nodes) if (n.parent && ids.has(n.parent)) ids.add(n.id);
  }
  return ids;
}

/** 非表示の部品と、その中の部品を除く。skipAreaならメッセージエリア(シナリオが表示する)も除く */
export function playable(nodes: UiNode[], skipArea = false) {
  const gone = new Set(nodes.filter((n) => n.off || (skipArea && n.type === "messagearea")).map((n) => n.id));
  for (let size = -1; size !== gone.size; ) {
    size = gone.size;
    for (const n of nodes) if (n.parent && gone.has(n.parent)) gone.add(n.id);
  }
  return nodes.filter((n) => !gone.has(n.id));
}

/** メッセージエリアと、付属の部品をまとめて作る */
export function messageArea(): UiNode[] {
  const area = { ...newNode("messagearea", "メッセージエリア"), ay: 1, y: -160 };
  const part = (type: NodeType, name: string, role: UiNode["role"], more: Partial<UiNode>): UiNode =>
    ({ ...newNode(type, name), parent: area.id, role, ...more });
  return [area,
    part("rect", "セリフエリア画像", "frame", { w: 1100, h: 200, y: 30, fill: "#000000", opacity: 0.8, radius: 14, stroke: "#ffffff", strokeWidth: 2 }),
    part("image", "キャラクター画像", "portrait", { ax: 0, x: 120, y: -200, w: 220, h: 320 }),
    part("text", "キャラクター名", "name", { ax: 0, x: 180, y: -48, w: 300, h: 44, size: 28, text: "名前", align: "left" }),
    part("text", "セリフ本文", "body", { y: 50, w: 1040, h: 140, size: 30, bold: false, text: "セリフ本文", align: "left" }),
  ];
}
