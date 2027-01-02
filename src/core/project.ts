import type { SceneObject } from "./scene";
import type { Variable } from "./variables";
import { createObject } from "./scene";
import type { LodSettings } from "./lod";
import type { Engine } from "./physics";
import type { InstancingSettings, QualitySettings } from "./perf";

import type { ProjectFile } from "./files";

export interface Folder { id: string; name: string; parent?: string }
export interface Level {
  variables?: Variable[]; // ローカル変数(このレベル)
  folders?: Folder[]; // 樹形図の整理用フォルダ(ゲームには影響しない)
  id: string; name: string; objects: unknown[]; scripts?: string[]; ui?: string[]; memo?: string }

/** 打ち止め(ラストオーダー)の選択肢と初期値 */
export const LAST_ORDERS = [100, 1000, 2000, 5000, 10000, 20001];
export const DEFAULT_LAST_ORDER = 20001;

export interface Project {
  formatVersion: 1;
  id: string;
  name: string;
  description: string;
  screen: { width: number; height: number };
  startLevelId: string;
  levels: Level[];
  files?: ProjectFile[];
  globalScripts?: string[];
  globalUi?: string[];
  variables?: Variable[]; // グローバル変数
  lastOrder?: number; // 打ち止め: 再生中のオブジェクト数の上限
  lod?: LodSettings; // 省略時は初期値
  instancing?: InstancingSettings;
  quality?: QualitySettings;
  updatedAt: number;
  memo?: string; // 制作メモ(ゲームには表示しない)
  objroids?: import("./objroid").Objroid[]; // 人造物体
  physics?: Engine; // 省略時は使わない(以前のプロジェクト)
  palette?: string[]; // 登録した色
  commands?: string[]; // 登録した指令の名前
  stash?: SceneObject[]; // 一時退避スペース(ゲームには出さない)
}

export function createProject(name: string, physics: Engine = "rapier"): Project {
  const level: Level = { id: crypto.randomUUID(), name: "レベル1", objects: [createObject("box")] };
  return {
    formatVersion: 1, id: crypto.randomUUID(), name, description: "",
    screen: { width: 1280, height: 720 }, physics,
    startLevelId: level.id, levels: [level], updatedAt: Date.now(),
  };
}

/** ファイルから読み込んだ内容を検査し、新しいIDのプロジェクトにする */
export function parseProject(text: string): Project {
  const p = JSON.parse(text);
  const ok = p?.formatVersion === 1 && typeof p.name === "string" &&
    typeof p.description === "string" &&
    Number.isFinite(p.screen?.width) && Number.isFinite(p.screen?.height) &&
    Array.isArray(p.levels) && p.levels.length > 0 &&
    p.levels.every((l: Level) => typeof l?.id === "string" && typeof l.name === "string" && Array.isArray(l.objects));
  if (!ok) throw new Error("invalid project");
  if (!p.levels.some((l: Level) => l.id === p.startLevelId)) p.startLevelId = p.levels[0].id;
  return { ...p, id: crypto.randomUUID(), updatedAt: Date.now() };
}
