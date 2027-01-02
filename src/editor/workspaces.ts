// パネルの配置(表示・左右・大きさ)に名前を付けて、このブラウザに保存する
import { button, confirmDialog, dialog, h } from "./dom";
import { activeDocument } from "./windows";

const STORE = "egm-workspaces";
export interface Layout { hidden: Record<string, boolean>; swap: boolean; sizes: Record<string, number> }

function load(): [string, Layout][] {
  try {
    const list = JSON.parse(localStorage.getItem(STORE) ?? "[]");
    return Array.isArray(list) ? list.filter((x) => typeof x?.[0] === "string" && x[1]?.hidden && x[1].sizes) : [];
  } catch {
    return [];
  }
}
const store = (list: [string, Layout][], report: (text: string) => void) => {
  try { localStorage.setItem(STORE, JSON.stringify(list)); } catch { report("配置を保存できませんでした"); }
};

export function workspaceItems(current: () => Layout, apply: (layout: Layout) => void, report: (text: string) => void): [string, () => void][] {
  const saveAs = async () => {
    const name = h("input", { maxLength: 30, placeholder: "例: BP編集用" });
    if (!(await dialog("今の配置を保存", "保存", h("label", {}, "名前(同じ名前は上書き)", name))) || !name.value.trim()) return;
    store([...load().filter(([n]) => n !== name.value.trim()), [name.value.trim(), current()]], report);
  };
  /** 一覧を開いて、配置ごとに読み込みか削除を選ぶ */
  const manage = () => {
    const d = h("dialog", { className: "asset-dialog" });
    const close = () => { d.close(); d.remove(); };
    const draw = () => {
      const list = load();
      d.replaceChildren(h("h2", {}, "保存した配置"),
        ...(list.length ? list.map(([name, layout]) => h("div", { className: "row layout-row" }, h("span", {}, name),
          button("読み込む", () => { close(); apply(layout); }, "primary"),
          button("削除", () => void confirmDialog(`配置「${name}」を削除しても大丈夫か。`).then((ok) => {
            if (!ok) return;
            store(load().filter(([n]) => n !== name), report);
            draw();
          })))) : [h("p", {}, "保存した配置はありません。")]),
        h("div", { className: "row" }, button("閉じる", close)));
    };
    draw();
    d.onclose = () => d.remove();
    activeDocument().body.append(d);
    d.showModal();
  };
  return [
    ["今の配置を保存…", () => void saveAs()],
    ["保存した配置の一覧…", manage],
  ];
}
