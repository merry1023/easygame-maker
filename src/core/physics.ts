// 物理の設定。エンジン(Rapier・Cannon-es)に依存しない形で保存する
import type { SceneObject, Vec3 } from "./scene";

export const ENGINES = { rapier: "Rapier(高性能・高機能)", cannon: "Cannon-es(軽量・素直)", none: "物理エンジンを使わない" } as const;
export type Engine = keyof typeof ENGINES;
export const BODY_TYPES = { dynamic: "動く(Dynamic)", static: "動かない(Static)", kinematic: "スクリプトで動かす(Kinematic)" } as const;
export const COLLIDER_SHAPES = { box: "箱", sphere: "球", cylinder: "円柱" } as const;
export const FALLOFFS = { linear: "なめらか(距離に比例して弱まる)", real: "本物風(近いほど急に強い)" } as const;
export interface Collider { shape: keyof typeof COLLIDER_SHAPES; position: Vec3; size: Vec3 } // オブジェクト内の座標

/** 選ぶときに出す説明 */
export const ENGINE_NOTES: Record<Engine, string[]> = {
  rapier: ["Rust製をWebAssemblyで動かすエンジン。物体が多い場面や、速い物体に向いています。",
    "使える: すり抜け対策(CCD)、固定・ヒンジ・スライダー・距離のジョイント、ヒンジとスライダーの可動範囲。",
    "注意: 本体が約4.3MB(圧縮して約1.7MB)あり、最初の読み込みが少し重くなります。距離ジョイントは「最大の長さ」(近づくのは自由)です。",
    "おすすめ: 車両、仕掛け、たくさん積むゲーム。迷ったらこちら。"],
  cannon: ["JavaScriptだけで書かれた小さなエンジン(約90KB)。読み込みが速いです。",
    "使える: 固定・ヒンジ・距離のジョイント(距離は一定に保ちます)。",
    "使えない: すり抜け対策(CCD)、スライダージョイント、ジョイントの可動範囲。",
    "注意: 速い物体や、たくさん積み重ねた物は不安定になりやすい傾向があります。円柱は多角形で近似します。",
    "おすすめ: 玉転がしや簡単な落下など、小さなゲーム。"],
  none: ["物理演算をしません。読み込みは最も軽くなります。", "game.physicsと物理ブロックは使えません。物体はスクリプトで動かします。"],
};
export interface PhysicsData {
  type: keyof typeof BODY_TYPES;
  mass: number; staticFriction: number; dynamicFriction: number; restitution: number;
  gravity: boolean; gravityScale: number; collision: boolean; ccd: boolean;
  linearDamping: number; angularDamping: number;
  group: number; ignore: string; // 衝突グループ(1〜16)と、当たらないグループ("2,3")
  shape: "auto" | Collider["shape"] | "custom";
  colliders?: Collider[];
  magnet?: { pole: "N" | "S"; strength: number; range: number; falloff?: keyof typeof FALLOFFS };
}

export const defaultPhysics = (): PhysicsData => ({
  type: "dynamic", mass: 1, staticFriction: 0.6, dynamicFriction: 0.5, restitution: 0.1, gravity: true, gravityScale: 1,
  collision: true, ccd: false, linearDamping: 0, angularDamping: 0.05, group: 1, ignore: "", shape: "auto",
});

export const PRESETS: Record<string, Partial<PhysicsData>> = {
  木箱: { type: "dynamic", mass: 10, staticFriction: 0.7, dynamicFriction: 0.5, restitution: 0.1 },
  ゴムボール: { type: "dynamic", mass: 0.5, staticFriction: 0.9, dynamicFriction: 0.8, restitution: 0.85, shape: "sphere" },
  "地面・壁": { type: "static", staticFriction: 0.8, dynamicFriction: 0.6, restitution: 0 },
  車両の車体: { type: "dynamic", mass: 1000, staticFriction: 0.8, dynamicFriction: 0.6, restitution: 0.05, angularDamping: 0.5, ccd: true },
};

/** 壊れた値や古いデータを補う */
export function physicsOf(o: Pick<SceneObject, "physics">): PhysicsData | undefined {
  if (!o.physics || typeof o.physics !== "object") return;
  const base = defaultPhysics();
  const p = { ...base, ...o.physics };
  for (const key of Object.keys(base) as (keyof PhysicsData)[])
    if (typeof base[key] === "number" && !Number.isFinite(p[key])) (p as any)[key] = base[key];
  p.mass = Math.max(0.001, p.mass);
  return p;
}

/** 当たり判定の形(大きさは拡大率を掛ける前)。boundsは図形でないものの外形 */
export function collidersOf(type: string, p: PhysicsData, bounds?: { center: Vec3; size: Vec3 }): Collider[] {
  if (p.shape === "custom" && p.colliders?.length) return p.colliders;
  const one = (shape: Collider["shape"], size: Vec3, position: Vec3 = [0, 0, 0]): Collider[] => [{ shape, size, position }];
  const auto = p.shape === "auto" || p.shape === "custom";
  // 平面は薄い箱。すり抜けないように下へ厚みを持たせる
  if (auto && type === "plane") return one("box", [1, 0.1, 1], [0, -0.05, 0]);
  const size = bounds?.size ?? (type === "pyramid" ? [1.04, 1, 0.9] : [1, 1, 1]), center = bounds?.center ?? [0, 0, 0];
  const shape = p.shape === "box" || p.shape === "sphere" || p.shape === "cylinder" ? p.shape
    : type === "sphere" ? "sphere" : type === "cylinder" || type === "cone" ? "cylinder" : "box";
  return one(shape, [...size] as Vec3, [...center] as Vec3);
}

/** 拡大率を掛けた実際の大きさ。球と円柱は長い方の辺に合わせる */
export function scaled(c: Collider, scale: Vec3): Collider {
  const size = c.size.map((v, i) => Math.max(0.01, Math.abs(v * scale[i]))) as Vec3;
  const position = c.position.map((v, i) => v * scale[i]) as Vec3;
  if (c.shape === "sphere") { const d = Math.max(...size); return { shape: c.shape, position, size: [d, d, d] }; }
  if (c.shape === "cylinder") { const d = Math.max(size[0], size[2]); return { shape: c.shape, position, size: [d, size[1], d] }; }
  return { shape: c.shape, position, size };
}
