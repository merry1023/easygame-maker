// オブジェクトの種類を増やすための枠組み。
// OBJECT_KINDS に1件足すと、追加メニュー・インスペクタ・描画・保存の検査・
// js(obj.キー)・bp(値を決める/調べる)・game.create にそのまま反映される。
import type * as THREE from "three";

export type KindValue = number | string | boolean;
export type KindField = { key: string; label: string } & (
  | { type: "number"; default: number; min?: number; max?: number; length?: boolean } // lengthは長さ(画面の単位に合わせる)
  | { type: "text"; default: string }
  | { type: "color"; default: string }
  | { type: "boolean"; default: boolean }
  | { type: "choice"; default: string; options: Record<string, string> });

export interface ObjectKind {
  label: string;
  /** 種類ごとの設定。keyはスクリプトで obj.キー になる */
  fields: KindField[];
  /** 見た目を作る。色はインスペクタの「色」が渡される */
  build(data: Record<string, KindValue>, color: string): { geometry: THREE.BufferGeometry; material: THREE.Material };
}

/** 増やした種類はここに書く。キー(種類のID)は保存されるので、後から変えない */
export const OBJECT_KINDS: Record<string, ObjectKind> = {};

// オブジェクトがすでに持っている名前は、設定のキーにできない
const RESERVED = ["id", "name", "type", "position", "rotation", "scale", "color", "visible", "geometry", "material",
  "parent", "children", "userData", "fov", "ortho", "size", "muted", "falloff", "cameraNo"];

export const kindOf = (type: string): ObjectKind | undefined => (Object.hasOwn(OBJECT_KINDS, type) ? OBJECT_KINDS[type] : undefined);

/** 設定の欄に合う値にする。合わなければ undefined */
export function parseValue(field: KindField, value: unknown): KindValue | undefined {
  switch (field.type) {
    case "number": {
      const n = typeof value === "string" && value.trim() === "" ? NaN : Number(value);
      return Number.isFinite(n) ? Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, n)) : undefined;
    }
    case "boolean": return value === true || value === "true" ? true : value === false || value === "false" ? false : undefined;
    case "color": return /^#[0-9a-f]{6}$/i.test(String(value)) ? String(value) : undefined;
    case "choice": return Object.keys(field.options).find((k) => k === value || field.options[k] === value);
    default: return value === undefined || value === null ? undefined : String(value);
  }
}

/** 足りない・おかしい設定は初期値にする(欄を後から増やしても、古い保存データが読める) */
export function normalizeData(kind: ObjectKind, data: unknown): Record<string, KindValue> {
  const source = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
  return Object.fromEntries(kind.fields.map((f) => [f.key, parseValue(f, source[f.key]) ?? f.default]));
}

for (const [id, kind] of Object.entries(OBJECT_KINDS)) {
  const bad = kind.fields.find((f) => RESERVED.includes(f.key));
  if (bad) throw new Error(`種類「${id}」の設定キー「${bad.key}」は使えません`);
}
