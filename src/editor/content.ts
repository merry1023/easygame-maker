import { byGenre, createItemMenu } from "./addgenres";
import { shortcutOf } from "./shortcuts";
import { createLogView } from "./logview";
import { mediaType, newScript, uniqueName, type ProjectFile } from "../core/files";
import { button, confirmDialog, dialog, h } from "./dom";
import { listenAll } from "./windows";

interface Options {
  files(): ProjectFile[];
  save(): void;
  travel(redo: boolean): void;
  open(file: ProjectFile): void;
  jump(place: import("../runtime/player").ErrorPlace): void;
  usage(id: string): string;
  removed(): void;
  place(file: ProjectFile): void;
  inspect(file: ProjectFile): void;
}

export const FILE_DRAG = "application/x-egm-file";
const MAX_IMPORT = 50 * 1024 * 1024;
const ICONS = { image: "🖼️", audio: "🎵", video: "🎬", model: "🧊", text: "📄" };
const icon = (f: ProjectFile) => {
  if (f.kind !== "asset") return f.kind === "folder" ? "📁" : f.kind === "bp" ? "🧩" : f.kind === "struct" ? "🧱" : f.kind === "ui" ? "🪟" : f.kind === "sef" ? "📖" : "📜";
  const media = mediaType(f);
  return media ? ICONS[media] : "📄";
};

const VIEW_STORE = "egm-content-view";
export type TileView = "below" | "beside";
export function loadTileView(): TileView {
  try { return localStorage.getItem(VIEW_STORE) === "beside" ? "beside" : "below"; }
  catch { return "below"; }
}

export function createContent(o: Options) {
  let folder: string | undefined;
  // 複数選択。anchorはShift+クリックの起点
  const picked = new Set<string>();
  let anchor: string | undefined;
  const path = h("nav", { className: "crumbs" });
  const grid = h("div", { className: "tiles" });
  const search = h("input", { type: "search", placeholder: "検索" });
  search.oninput = () => render();
  const menu = h("div", { className: "menu", hidden: true });

  const changed = () => { o.save(); render(); };

  const ask = async (title: string, value: string) => {
    const input = h("input", { value, required: true, maxLength: 60 });
    return (await dialog(title, "決定", h("label", {}, "名前", input))) ? input.value.trim() : "";
  };
  const unique = (name: string, self?: string) => uniqueName(o.files(), name, folder, self);
  const create = async (kind: ProjectFile["kind"]) => {
    const [title, initial] = kind === "folder" ? ["新しいフォルダ", "新しいフォルダ"] : kind === "ui" ? ["新しいUIファイル", "HUD.ui"] : kind === "struct" ? ["新しい構造体ファイル", "Data.struct"] : kind === "sef" ? ["新しいシナリオファイル", "story.sef"] : [`新しい${kind}ファイル`, `script.${kind}`];
    let name = await ask(title, initial);
    if (!name) return;
    if (kind !== "folder" && !name.endsWith(`.${kind}`)) name += `.${kind}`;
    o.files().push({ id: crypto.randomUUID(), name: unique(name), kind, parent: folder, ...(kind === "js" && { code: newScript() }), ...(kind === "bp" && { code: "" }) });
    changed();
  };
  const importFiles = async (list: FileList) => {
    const skipped: string[] = [];
    const target = folder;
    for (const file of list) {
      if (file.size > MAX_IMPORT) { skipped.push(file.name); continue; }
      try {
        const script = file.name.endsWith(".js") ? "js" : file.name.endsWith(".bp") ? "bp" : file.name.endsWith(".struct") ? "struct" : file.name.endsWith(".ui") ? "ui" : file.name.endsWith(".sef") ? "sef" : undefined;
        const body = script ? { code: await file.text() } : { data: await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(r.result as string);
          r.onerror = () => reject(r.error);
          r.readAsDataURL(file);
        }) };
        o.files().push({ id: crypto.randomUUID(), name: uniqueName(o.files(), file.name, target), kind: script ?? "asset", parent: target, ...body });
      } catch { skipped.push(file.name); }
    }
    changed();
    if (skipped.length) alert(`読み込めませんでした(1ファイル50MBまで): ${skipped.join(", ")}`);
  };
  const picker = h("input", { type: "file", multiple: true, hidden: true });
  picker.onchange = () => { void importFiles(picker.files!).then(() => (picker.value = "")); };

  const rename = async (f: ProjectFile) => {
    let name = await ask("名前を変更", f.name);
    if (!name) return;
    if (f.kind !== "asset" && f.kind !== "folder" && !name.endsWith(`.${f.kind}`)) name += `.${f.kind}`;
    f.name = unique(name, f.id);
    changed();
  };
  const remove = async (targets: ProjectFile[]) => {
    if (!targets.length) return;
    const ids = new Set(targets.map((f) => f.id));
    for (let size = 0; size !== ids.size; ) {
      size = ids.size;
      o.files().forEach((x) => x.parent && ids.has(x.parent) && ids.add(x.id));
    }
    const used = [...ids].map(o.usage).filter((u) => u !== "なし").join("、");
    if (!(await confirmDialog(`${targets.length > 1 ? `${targets.length}件` : `「${targets[0].name}」`}を削除しても大丈夫か。`,
      h("p", {}, (targets.some((f) => f.kind === "folder") ? "中のファイルも削除します。" : "") + (used ? `使用中: ${used}。` : ""))))) return;
    const files = o.files();
    for (let i = files.length - 1; i >= 0; i--) if (ids.has(files[i].id)) files.splice(i, 1);
    picked.clear();
    o.removed();
    render();
  };

  const showMenu = (e: MouseEvent, items: [string, () => void][]) => {
    e.preventDefault();
    e.stopPropagation();
    menu.replaceChildren(...items.map(([label, run]) => button(label, () => { menu.hidden = true; run(); })));
    menu.hidden = false;
    const win = e.view ?? window;
    menu.style.left = `${Math.min(e.clientX, win.innerWidth - 170)}px`;
    menu.style.top = `${Math.min(e.clientY, win.innerHeight - menu.offsetHeight - 8)}px`;
  };
  const newMenu = createItemMenu("追加するもの", () => byGenre([
    ["取り込み", ["import"]], ["スクリプト", ["js", "bp"]], ["画面・物語", ["ui", "sef"]], ["データ", ["struct"]], ["整理", ["folder"]],
  ], [
    { key: "import", label: "インポート", run: () => picker.click() },
    { key: "js", label: "新しいjsファイル", run: () => create("js") },
    { key: "bp", label: "新しいbpファイル", run: () => create("bp") },
    { key: "struct", label: "新しい構造体ファイル", run: () => create("struct") },
    { key: "ui", label: "新しいUIファイル", run: () => create("ui") },
    { key: "sef", label: "新しいシナリオファイル(.sef)", run: () => create("sef") },
    { key: "folder", label: "新しいフォルダ", run: () => create("folder") },
  ]));
  const openNew = (e: MouseEvent) => { e.preventDefault(); newMenu.open(e.clientX, e.clientY); };

  const dropInto = (el: HTMLElement, parent?: string) => {
    el.ondragover = (e) => e.dataTransfer?.types.includes(FILE_DRAG) && e.preventDefault();
    el.ondrop = (e) => {
      const id = e.dataTransfer?.getData(FILE_DRAG);
      // 選択中のものを動かすと、選択全体を移す
      const moving = o.files().filter((x) => (id && picked.has(id) ? picked.has(x.id) : x.id === id));
      if (!moving.length) return;
      e.preventDefault();
      // フォルダを自分の中へは移動しない
      const path = new Set<string>();
      for (let p = parent; p; p = o.files().find((x) => x.id === p)?.parent) path.add(p);
      for (const f of moving) {
        if (path.has(f.id) || f.parent === parent) continue;
        f.name = uniqueName(o.files(), f.name, parent, f.id);
        f.parent = parent;
      }
      picked.clear();
      changed();
    };
  };
  const go = (id?: string) => { folder = id; search.value = ""; picked.clear(); render(); };
  const chosen = () => o.files().filter((f) => picked.has(f.id));
  /** ダブルクリックが効くように、作り直さずに見た目だけ変える */
  const mark = () => grid.querySelectorAll<HTMLButtonElement>("button[data-id]").forEach((b) => (b.ariaPressed = String(picked.has(b.dataset.id!))));
  const pick = (id: string, e: MouseEvent) => {
    const ids = [...grid.querySelectorAll<HTMLButtonElement>("button[data-id]")].map((b) => b.dataset.id!);
    if (e.shiftKey && anchor && ids.includes(anchor)) {
      const [a, b] = [ids.indexOf(anchor), ids.indexOf(id)].sort((x, y) => x - y);
      if (!e.ctrlKey && !e.metaKey) picked.clear();
      ids.slice(a, b + 1).forEach((x) => picked.add(x));
    } else if (e.ctrlKey || e.metaKey) {
      picked.has(id) ? picked.delete(id) : picked.add(id);
      anchor = id;
    } else {
      picked.clear();
      picked.add(id);
      anchor = id;
    }
    mark();
  };

  function render() {
    const files = o.files();
    const trail: ProjectFile[] = [];
    for (let p = folder; p; ) {
      const f = files.find((x) => x.id === p);
      if (!f) break;
      trail.unshift(f);
      p = f.parent;
    }
    path.replaceChildren(...[undefined, ...trail].map((f) => {
      const b = button(f?.name ?? "アセット", () => go(f?.id));
      dropInto(b, f?.id);
      return b;
    }));
    const q = search.value.toLowerCase();
    const shown = files.filter((f) => (q ? f.name.toLowerCase().includes(q) : f.parent === folder))
      .sort((a, b) => Number(b.kind === "folder") - Number(a.kind === "folder") || a.name.localeCompare(b.name, "ja"));
    grid.replaceChildren(...shown.map((f) => {
      const open = () => (f.kind === "folder" ? go(f.id) : o.open(f));
      const b = button("", () => {});
      b.dataset.id = f.id;
      b.onclick = (e) => pick(f.id, e);
      b.append(h("span", { className: "tile-icon", ariaHidden: "true" }, icon(f)), h("span", { className: "tile-name" }, f.name));
      b.title = f.name;
      b.ondblclick = open;
      b.onkeydown = (e) => e.key === "Enter" && (e.preventDefault(), open());
      b.draggable = true;
      b.ondragstart = (e) => e.dataTransfer!.setData(FILE_DRAG, f.id);
      b.oncontextmenu = (e) => {
        if (!picked.has(f.id)) { picked.clear(); picked.add(f.id); anchor = f.id; mark(); }
        const many = chosen();
        if (many.length > 1) {
          const liked = many.every((x) => x.favorite);
          return showMenu(e, [[liked ? "お気に入りから外す" : "お気に入りに追加", () => { many.forEach((x) => (x.favorite = !liked || undefined)); o.save(); }], [`${many.length}件を削除`, () => void remove(many)]]);
        }
        showMenu(e, [["開く", open], ...(["image", "audio", "model"].includes(mediaType(f) ?? "") ? [["シーンに配置", () => o.place(f)] as [string, () => void]] : []), ...(f.kind !== "folder" ? [["使用状況を確認", () => o.inspect(f)] as [string, () => void]] : []), [f.favorite ? "お気に入りから外す" : "お気に入りに追加", () => { f.favorite = !f.favorite || undefined; o.save(); }], ["名前を変更", () => rename(f)], ["削除", () => remove([f])]]);
      };
      if (f.kind === "folder") dropInto(b, f.id);
      return b;
    }));
    // 表示していないものは、選択から外す
    for (const id of picked) if (!shown.some((f) => f.id === id)) picked.delete(id);
    mark();
    if (!shown.length) grid.append(h("p", {}, q ? "見つかりません。" : "右クリックか＋で作成、ファイルはここにD&Dできます。"));
  }

  const setView = (view: TileView) => {
    grid.classList.toggle("below", view === "below");
    try { localStorage.setItem(VIEW_STORE, view); } catch { /* 保存できなくても今の画面では使える */ }
  };
  grid.classList.toggle("below", loadTileView() === "below");

  grid.oncontextmenu = openNew;
  grid.onclick = (e) => { if (e.target === grid) { picked.clear(); mark(); } };
  const files = h("div", { className: "content-files" },
    h("div", { className: "toolbar" }, button("＋", () => {}), button("インポート", () => picker.click()), path), grid);
  const logs = createLogView((place) => o.jump(place));
  const select = (log: boolean) => {
    files.hidden = log;
    search.hidden = log;
    logs.element.hidden = !log;
    filesTab.classList.toggle("primary", !log);
    logTab.classList.toggle("primary", log);
  };
  const filesTab = button("コンテンツ", () => select(false));
  const logTab = button("ログ", () => select(true));
  const element = h("div", { className: "content" }, h("div", { className: "tabs" }, filesTab, logTab, search), files, logs.element, menu, picker);
  select(false);
  element.ondragover = (e) => e.dataTransfer?.types.includes("Files") && e.preventDefault();
  element.ondrop = (e) => {
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault();
    void importFiles(e.dataTransfer.files);
  };
  const plus = files.querySelector("button")!; // タブではなく、ツールバーの「＋」
  plus.ariaLabel = "新規作成";
  plus.onclick = openNew;
  element.onkeydown = (e) => {
    e.stopPropagation(); // Deleteなどでオブジェクトが消えないように
    if (e.target instanceof HTMLInputElement || files.hidden) return;
    const action = shortcutOf(e);
    if (action === "undo" || action === "redo") {
      e.preventDefault();
      return o.travel(action === "redo");
    }
    if ((e.ctrlKey || e.metaKey) && e.code === "KeyA") {
      e.preventDefault();
      grid.querySelectorAll<HTMLButtonElement>("button[data-id]").forEach((b) => picked.add(b.dataset.id!));
      mark();
    } else if (e.code === "Delete") void remove(chosen());
    else if (e.code === "Escape") { picked.clear(); mark(); }
  };
  const abort = new AbortController();
  listenAll("pointerdown", (e) => { if (!menu.contains(e.target as Node)) menu.hidden = true; }, { signal: abort.signal });
  return { element, render, setView, createUi: () => void create("ui"), log: logs.add, dispose: () => abort.abort() };
}
