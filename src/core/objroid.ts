// 人造物体(使い回せるオブジェクトのひな型)。置いたものは元と連動しないコピー
import { isSceneObject, type SceneObject, type Vec3 } from "./scene";

export const OBJROID_KINDS = { object: "人造物体", android: "人造人間", undroid: "人造人外" } as const;
export type ObjroidKind = keyof typeof OBJROID_KINDS;
export interface Objroid { id: string; name: string; kind: ObjroidKind; objects: SceneObject[] } // 先頭がroot、残りはmaid

/** 番号はレベルの中で、分類ごとに数える */
export const nextObjroidNo = (objects: SceneObject[], kind: ObjroidKind) =>
  Math.max(0, ...objects.map((o) => (o.objroid?.kind === kind ? o.objroid.no : 0))) + 1;
export const objroidName = (kind: ObjroidKind, no: number, name: string) => `${OBJROID_KINDS[kind]}${no}号 (${name})`;

export function createObjroid(name: string, kind: ObjroidKind, objects: SceneObject[], rootId: string): Objroid {
  const root = objects.find((o) => o.id === rootId)!;
  const copies = [root, ...objects.filter((o) => o !== root)].map((o) => structuredClone(o));
  delete copies[0].master;
  delete copies[0].objroid;
  for (const o of copies) { delete o.group; delete o.folder; }
  return { id: crypto.randomUUID(), name, kind, objects: copies };
}

/** 新しいIDのコピーを作る。positionを省くと登録した場所 */
export function instantiate(template: Objroid, no: number, position?: Vec3): SceneObject[] {
  const source = template.objects.filter(isSceneObject);
  const ids = new Map(source.map((o) => [o.id, crypto.randomUUID()]));
  return source.map((original, i) => {
    const o = structuredClone(original);
    o.id = ids.get(original.id)!;
    if (o.master) o.master = ids.get(o.master);
    if (i === 0) {
      o.name = objroidName(template.kind, no, template.name);
      o.objroid = { template: template.id, kind: template.kind, no };
      if (position) o.position = position;
    }
    return o;
  });
}
