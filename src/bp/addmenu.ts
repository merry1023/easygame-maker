// ブロックの追加メニュー(検索と、ジャンル別の階層)
import { activeDocument, listenAll } from "../editor/windows";
import { button, h, ruby } from "../editor/dom";
import type { Entry } from "./catalog";

const STORE = "egm-bp-favorites";
const load = (): string[] => {
  try { return JSON.parse(localStorage.getItem(STORE) ?? "[]"); } catch { return []; }
};

// 使った回数(よく使う順に並べるため)
const COUNTS = "egm-add-counts", SORT = "egm-add-sort";
const read = <T>(key: string, empty: T): T => {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") ?? empty; } catch { return empty; }
};
const write = (key: string, value: unknown) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 保存できない環境 */ }
};

export function createAddMenu(root: () => Entry[], choose: (entry: Entry, x: number, y: number) => void, what = "ブロック") {
  const search = h("input", { type: "search", placeholder: `${what}を検索`, ariaLabel: `${what}を検索` });
  const crumbs = h("nav", { className: "crumbs" });
  const list = h("div", { className: "add-list" });
  const sort = h("input", { type: "checkbox" });
  const element = h("div", { className: "add-menu", hidden: true }, search, h("label", { className: "check" }, sort, "よく使う順"), crumbs, list);
  let trail: Extract<Entry, { children: unknown }>[] = [];
  let at = { x: 0, y: 0 };

  const close = () => (element.hidden = true);
  const keyOf = (e: Entry) => ("block" in e ? `${e.block.type}:${e.label}` : "");
  /** ☆を付けたブロックを集めたジャンル */
  const top = (): Entry[] => {
    const liked = load();
    const mine = () => flatten(root(), []).map(([e]) => e).filter((e, i, all) => liked.includes(keyOf(e)) && all.findIndex((x) => keyOf(x) === keyOf(e)) === i);
    return liked.length ? [{ label: "★お気に入り", children: mine }, ...root()] : root();
  };
  const useKey = (e: Entry) => `${what}:${"block" in e ? e.block.type : ""}:${e.label}`;
  const row = (entry: Entry, path = ""): HTMLElement => {
    const b = button("", () => {
      if ("children" in entry) {
        trail.push(entry);
        search.value = "";
        render();
        search.focus();
      } else {
        close();
        const counts = read<Record<string, number>>(COUNTS, {});
        counts[useKey(entry)] = (counts[useKey(entry)] ?? 0) + 1;
        write(COUNTS, counts);
        choose(entry, at.x, at.y);
      }
    });
    b.append(h("span", {}, ...ruby(entry.label)), h("small", {}, "children" in entry ? "▸" : path));
    if (!("block" in entry)) return b; // お気に入りはブロックだけ
    const liked = load().includes(keyOf(entry));
    const star = button(liked ? "★" : "☆", () => {
      const rest = load().filter((k) => k !== keyOf(entry));
      try { localStorage.setItem(STORE, JSON.stringify(liked ? rest : [...rest, keyOf(entry)])); } catch { /* 保存できない環境 */ }
      render();
      search.focus();
    });
    star.ariaLabel = `${entry.label}を${liked ? "お気に入りから外す" : "お気に入りに追加"}`;
    return h("div", { className: "add-row" }, b, star);
  };
  /** 検索用に、全部の階層をたどる */
  const flatten = (entries: Entry[], path: string[]): [Entry, string][] => entries.flatMap((e) =>
    "children" in e ? flatten(e.children(), [...path, e.label]) : [[e, path.join(" / ")] as [Entry, string]]);

  function render() {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    const counts = read<Record<string, number>>(COUNTS, {});
    const flat = words.length || sort.checked
      ? flatten(root(), []).filter(([e, path]) => words.every((w) => `${path} ${e.label}`.toLowerCase().includes(w))) : undefined;
    // 回数が同じものは、ジャンルの順のまま
    if (sort.checked) flat!.sort(([a], [b]) => (counts[useKey(b)] ?? 0) - (counts[useKey(a)] ?? 0));
    const rows = flat ? flat.map(([e, path]) => row(e, path)) : (trail.at(-1)?.children() ?? top()).map((e) => row(e));
    list.replaceChildren(...(rows.length ? rows : [h("p", { className: "note" }, "見つかりません")]));
    crumbs.replaceChildren(...[undefined, ...trail].map((t, i) => button(t?.label ?? "すべて", () => {
      trail = trail.slice(0, i);
      search.value = "";
      render();
    })));
    crumbs.hidden = !trail.length || !!words.length || sort.checked;
  }

  search.oninput = render;
  sort.onchange = () => { write(SORT, sort.checked); render(); };
  element.onkeydown = (e) => {
    e.stopPropagation();
    const items = [...list.querySelectorAll<HTMLButtonElement>("button:first-child")];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") close();
    else if (e.key === "Enter" && e.target === search) items[0]?.click();
    else if (e.key === "ArrowDown") items[Math.min(i + 1, items.length - 1)]?.focus();
    else if (e.key === "ArrowUp") (i > 0 ? items[i - 1] : search).focus();
    else return;
    e.preventDefault();
  };
  const off = listenAll("pointerdown", (e) => { if (!element.contains(e.target as Node)) close(); });

  return {
    element,
    close,
    /** ブロックを置く位置を、メニューの位置と別にする */
    center(x: number, y: number) { at = { x, y }; },
    open(x: number, y: number) {
      // 画面に置いていなければ、操作中のウィンドウに出す
      const doc = activeDocument();
      if (!element.isConnected || element.ownerDocument !== doc) doc.body.append(element);
      const win = element.ownerDocument.defaultView!;
      at = { x, y };
      trail = [];
      search.value = "";
      sort.checked = read(SORT, false);
      element.hidden = false;
      render();
      element.style.left = `${Math.max(4, Math.min(x, win.innerWidth - element.offsetWidth - 4))}px`;
      element.style.top = `${Math.max(4, Math.min(y, win.innerHeight - element.offsetHeight - 4))}px`;
      search.focus();
    },
    dispose() { off(); element.remove(); },
  };
}
