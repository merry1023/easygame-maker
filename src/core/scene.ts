import { EXTRA_FONTS } from "./fonts";
import { normalizeTemplate, type TemplateData } from "./templates";
import { kindOf, normalizeData, type KindValue } from "./objectkinds";
export const SHAPES = {
  box: "立方体", sphere: "球", cylinder: "円柱", cone: "円錐", pyramid: "三角錐", plane: "平面",
} as const;
export type Shape = keyof typeof SHAPES;
export type Vec3 = [number, number, number];
export type ObjectType = Shape | "mesh" | "image" | "sound" | "model" | "camera" | "text" // mesh=結合したオブジェクト
  | (string & {}); // objectkinds.ts で増やした種類

export const FONTS: Record<string, string> = { gothic: "ゴシック", mincho: "明朝", mono: "等幅",
  ...Object.fromEntries(EXTRA_FONTS.map((f) => [f.id, f.label])) };
export const ALIGNS = { left: "左揃え", center: "中央揃え", right: "右揃え" } as const;
/** テキストオブジェクトの中身。sizeは文字の大きさ(100で高さ約1マス) */
export interface TextData {
  content: string; size: number; color: string; background: string; showBackground: boolean;
  bold: boolean; align: keyof typeof ALIGNS; font: keyof typeof FONTS;
  // 後から増やした項目。古いデータにはないので省略できる
  outline?: number; outlineColor?: string; lineHeight?: number; italic?: boolean;
}
export const TEXT_DEFAULTS = { outline: 0, outlineColor: "#000000", lineHeight: 1.3, italic: false };

/** 画像・動画を表示できる面。indexは形状の面グループの番号(undefinedは全体) */
export const FACES = { all: "すべての面", front: "前", back: "後ろ", right: "右", left: "左", top: "上", bottom: "下", side: "側面" } as const;
export type Face = keyof typeof FACES;
export const SHAPE_FACES: Record<Shape, Partial<Record<Face, number>>> = {
  box: { right: 0, left: 1, top: 2, bottom: 3, front: 4, back: 5 },
  cylinder: { side: 0, top: 1, bottom: 2 },
  cone: { side: 0, bottom: 2 },
  pyramid: { side: 0, bottom: 2 },
  sphere: {},
  plane: {},
};
export const isShape = (type: ObjectType): type is Shape => Object.hasOwn(SHAPES, type);

/** noは番号、fovは縦の視野角(度)、orthoは平行投影、sizeは平行投影で映る縦の長さ */
export interface CameraData { no: number; fov: number; ortho: boolean; size: number }

/** ポリゴン編集・結合で作る形状。fは頂点番号の並び(外から見て反時計回り)、cは面ごとの色 */
export interface MeshData { v: Vec3[]; f: number[][]; c?: string[] }

export interface SceneObject {
  id: string;
  name: string;
  type: ObjectType;
  position: Vec3;
  rotation: Vec3; // 度
  scale: Vec3;
  color: string;
  scripts?: string[];
  geometry?: MeshData;
  asset?: string; // 画像・音声の素材ID
  muted?: boolean;
  falloff?: boolean; // 音の距離減衰
  group?: string;
  folder?: string; // 樹形図のフォルダ
  master?: string; // 親オブジェクトのID
  favorite?: boolean;
  locked?: boolean; // クラフトワーク(固定)
  memo?: string; // 制作メモ(ゲームには表示しない)
  camera?: CameraData;
  objroid?: { template: string; kind: import("./objroid").ObjroidKind; no: number }; // 人造物体から置いたもの
  physics?: import("./physics").PhysicsData;
  text?: TextData;
  data?: Record<string, KindValue>; // 増やした種類の設定
  faces?: Partial<Record<Face, string>>; // 面に表示する画像・動画の素材ID
  faceTurns?: Partial<Record<Face, number>>; // 面ごとの向き(時計回りの角度。0・90・180・270)
  videoMuted?: boolean;
  videoLoop?: boolean; // 省略時はループする
  lod?: boolean; // 3Dモデル: 遠いときに軽くする。省略時はする
  instancing?: boolean; // 基本図形と3Dモデル: 同じ見た目をまとめて描く。省略時はする
  template?: TemplateData; // 付けた機能(core/templates.ts)
}

export function createObject(type: Shape): SceneObject {
  return {
    id: crypto.randomUUID(), name: SHAPES[type], type,
    position: [0, type === "plane" ? 0 : 0.5, 0], rotation: [0, 0, 0], scale: [1, 1, 1], color: "#4a90d9",
  };
}

export function createText(): SceneObject {
  return { ...createObject("plane"), name: "テキスト", type: "text", position: [0, 1, 0], color: "#ffffff",
    text: { content: "テキスト", size: 48, color: "#ffffff", background: "#1c2430", showBackground: true, bold: false, align: "center", font: "gothic" } };
}

// 削除したフォントを使っていた文字が消えないように、ゴシックに置き換える
const REMOVED_FONTS = ["shigoto", "asobi", "crayon"];
const isText = (t: any) => (REMOVED_FONTS.includes(t?.font) && (t.font = "gothic"), true) && typeof t?.content === "string" && Number.isFinite(t.size) && typeof t.color === "string" &&
  typeof t.background === "string" && Object.hasOwn(ALIGNS, t.align) && Object.hasOwn(FONTS, t.font);

export const nextCameraNo = (objects: SceneObject[]) => Math.max(0, ...objects.map((o) => o.camera?.no ?? 0)) + 1;
export function createKindObject(type: string): SceneObject {
  const kind = kindOf(type)!;
  return { ...createObject("box"), name: kind.label, type, data: normalizeData(kind, {}) };
}

export function createCamera(no: number): SceneObject {
  return { ...createObject("box"), name: `カメラ${no}`, type: "camera", position: [0, 5, 8], rotation: [-32, 0, 0], color: "#ffd24a",
    camera: { no, fov: 60, ortho: false, size: 10 } };
}

const isVec3 = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

const isMeshData = (g: any) => Array.isArray(g?.v) && g.v.every(isVec3) && Array.isArray(g.f) &&
  g.f.every((f: unknown) => Array.isArray(f) && f.length >= 3 && f.every((i) => Number.isInteger(i) && i >= 0 && i < g.v.length));

export function isSceneObject(o: any): o is SceneObject {
  const kind = typeof o?.type === "string" ? kindOf(o.type) : undefined;
  if (kind) o.data = normalizeData(kind, o.data);
  if (o?.template !== undefined) o.template = normalizeTemplate(o.template);
  return typeof o?.id === "string" && typeof o.name === "string" && (!!kind || Object.hasOwn(SHAPES, o.type) || (o.type === "mesh" && !!o.geometry) || o.type === "image" || o.type === "model" || o.type === "sound" || (o.type === "text" && isText(o.text)) || (o.type === "camera" && [o.camera?.no, o.camera?.fov, o.camera?.size].every(Number.isFinite))) &&
    (o.geometry === undefined || isMeshData(o.geometry)) && (o.faces === undefined || (typeof o.faces === "object" && o.faces !== null)) &&
    (o.master === undefined || typeof o.master === "string") &&
    (o.locked === undefined || typeof o.locked === "boolean") &&
    (o.memo === undefined || typeof o.memo === "string") &&
    (o.favorite === undefined || typeof o.favorite === "boolean") &&
    typeof o.color === "string" && isVec3(o.position) && isVec3(o.rotation) && isVec3(o.scale);
}
