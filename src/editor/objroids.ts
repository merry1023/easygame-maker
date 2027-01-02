// 人造物体の登録と一覧
import { OBJROID_KINDS, type Objroid, type ObjroidKind } from "../core/objroid";
import { button, confirmDialog, dialog, h } from "./dom";
import { activeDocument } from "./windows";

export async function askObjroid(defaultName: string) {
  const name = h("input", { value: defaultName, maxLength: 40, required: true });
  const kind = h("select", {}, ...Object.entries(OBJROID_KINDS).map(([value, label]) => h("option", { value }, label)));
  if (!(await dialog("人造物体として登録", "登録", h("label", {}, "名前(同じ名前は上書き)", name), h("label", {}, "分類", kind)))) return;
  const value = name.value.trim();
  return value ? { name: value, kind: kind.value as ObjroidKind } : undefined;
}

export function showObjroids(list: Objroid[], place: (id: string) => void, remove: (id: string) => void) {
  const d = h("dialog", { className: "asset-dialog" });
  const close = () => { d.close(); d.remove(); };
  const rows = list.map((t) => h("div", { className: "row" },
    h("span", {}, `${t.name}(${OBJROID_KINDS[t.kind]}${t.objects.length > 1 ? `・maid ${t.objects.length - 1}体` : ""})`),
    button("このレベルに置く", () => { close(); place(t.id); }),
    button("削除", () => void confirmDialog(`人造物体「${t.name}」を削除しても大丈夫か。置いたものは残ります。`).then((ok) => { if (ok) { close(); remove(t.id); } }), "danger")));
  d.append(h("h2", {}, "人造物体"), ...(rows.length ? rows : [h("p", {}, "オブジェクトを右クリックして「人造物体として登録」すると、ここに並びます。")]),
    h("div", { className: "row" }, button("閉じる", close)));
  d.onclose = () => d.remove();
  activeDocument().body.append(d);
  d.showModal();
}
