// 3Dオブジェクト・UIの部品・コンテンツを、ジャンル別に追加するメニュー
import { createAddMenu } from "../bp/addmenu";
import type { Entry } from "../bp/catalog";

export type Genre = [label: string, keys: string[]];
export interface AddItem { key: string; label: string; run(): void }

/** どのジャンルにも入れていないものは「その他」にまとめる(種類が増えても消えないように) */
export function byGenre(genres: Genre[], items: AddItem[]): Entry[] {
  const entry = (i: AddItem): Entry => ({ label: i.label, action: i.run });
  const used = new Set(genres.flatMap(([, keys]) => keys));
  const rest = items.filter((i) => !used.has(i.key));
  return [...genres.map(([label, keys]): [string, AddItem[]] => [label, items.filter((i) => keys.includes(i.key))]), ["その他", rest] as [string, AddItem[]]]
    .filter(([, list]) => list.length)
    .map(([label, list]) => ({ label, children: () => list.map(entry) }));
}

export const createItemMenu = (what: string, root: () => Entry[]) =>
  createAddMenu(root, (e) => { if ("action" in e) e.action(); }, what);
