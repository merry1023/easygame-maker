// bpファイルの編集画面
import { timeFx } from "../editor/timefx";
import * as Blockly from "blockly/core";
import type { ProjectFile } from "../core/files";
import { button, dialog, h } from "../editor/dom";
import { createAddMenu } from "./addmenu";
import { catalog, type Assets } from "./catalog";
import { generate, UNUSABLE_MESSAGE, unusableName } from "./compile";
import { createMultiSelect, DISABLED_BY_USER } from "./multiselect";
import { javascriptGenerator as gen } from "blockly/javascript";
import { setUiFiles } from "./uiblocks";

// 変数名の入力は、ブラウザ標準の入力欄ではなくエディタのダイアログを使う
Blockly.dialog.setPrompt((message, initial, done) => {
  const input = h("input", { value: initial, maxLength: 60 });
  const warning = h("p", { className: "name-warning", role: "alert", hidden: true }, `⚠️ ${UNUSABLE_MESSAGE}`);
  const check = () => {
    const bad = unusableName(input.value);
    warning.hidden = !bad;
    input.setCustomValidity(bad ? UNUSABLE_MESSAGE : ""); // 決定できないようにする
  };
  input.oninput = check;
  check();
  void dialog(message, "決定", h("label", {}, "名前", input), warning).then((ok) => done(ok ? input.value : null));
});

// 無効化は「幻想殺し」。標準の項目はツールボックスがないと出ないので、作り直す
const registry = Blockly.ContextMenuRegistry.registry;
if (registry.getItem("blockDisable")) registry.unregister("blockDisable");
registry.register({
  id: "egm_disable",
  scopeType: Blockly.ContextMenuRegistry.ScopeType.BLOCK,
  weight: 0, // 一番上に出す
  displayText: (scope: Blockly.ContextMenuRegistry.Scope) =>
    ((scope as { block: Blockly.BlockSvg }).block.hasDisabledReason(DISABLED_BY_USER) ? "有効化" : "幻想殺し(無効化)"),
  preconditionFn: () => "enabled",
  callback: (scope: Blockly.ContextMenuRegistry.Scope) => {
    const { block } = scope as { block: Blockly.BlockSvg };
    Blockly.Events.setGroup(true);
    block.setDisabledReason(!block.hasDisabledReason(DISABLED_BY_USER), DISABLED_BY_USER);
    Blockly.Events.setGroup(false);
  },
});

registry.register({
  id: "egm_help",
  scopeType: Blockly.ContextMenuRegistry.ScopeType.BLOCK,
  weight: 100,
  displayText: "このブロックの説明",
  preconditionFn: () => "enabled",
  callback: (scope: Blockly.ContextMenuRegistry.Scope) => void explain((scope as { block: Blockly.BlockSvg }).block),
});

/** ブロックの説明と、そのブロックから作られるJavaScript */
function explain(block: Blockly.BlockSvg) {
  let code = "";
  try {
    gen.STATEMENT_PREFIX = null;
    gen.init(block.workspace);
    const made = gen.blockToCode(block, true);
    code = gen.finish(Array.isArray(made) ? made[0] : made).trim();
  } catch { /* 単体では変換できないブロックは、説明だけ出す */ }
  return dialog("このブロックの説明", "閉じる",
    h("p", {}, h("strong", {}, block.toString())),
    h("p", {}, block.getTooltip() || "ブロックに書かれた言葉のとおりに動きます。"),
    ...(code ? [h("p", { className: "note" }, "作られるJavaScript:"), h("pre", { className: "block-code" }, code)] : []));
}

// 文字の連結とリストは、右クリックで入力欄を増減できる(歯車を開かなくてよい)
for (const [id, step, label] of [["egm_add_input", 1, "入力欄を増やす"], ["egm_remove_input", -1, "入力欄を減らす"]] as const) {
  type Joint = Blockly.BlockSvg & { itemCount_: number; saveExtraState(): object; loadExtraState(state: object): void };
  const joint = (scope: Blockly.ContextMenuRegistry.Scope) => (scope as { block: Joint }).block;
  registry.register({
    id,
    scopeType: Blockly.ContextMenuRegistry.ScopeType.BLOCK,
    weight: 1,
    displayText: label,
    preconditionFn: (scope: Blockly.ContextMenuRegistry.Scope) => {
      const b = joint(scope);
      if (b.type !== "text_join" && b.type !== "lists_create_with") return "hidden";
      return b.itemCount_ + step >= 1 ? "enabled" : "disabled";
    },
    callback: (scope: Blockly.ContextMenuRegistry.Scope) => {
      const block = joint(scope);
      const before = JSON.stringify(block.saveExtraState());
      Blockly.Events.setGroup(true);
      // 消える欄につながっているブロックは、先に外して残す
      if (step < 0) block.getInput(`ADD${block.itemCount_ - 1}`)?.connection?.disconnect();
      block.loadExtraState({ itemCount: block.itemCount_ + step });
      block.initSvg();
      block.render();
      Blockly.Events.fire(new (Blockly.Events.get(Blockly.Events.BLOCK_CHANGE))(block, "mutation", null, before, JSON.stringify(block.saveExtraState())));
      Blockly.Events.setGroup(false);
    },
  });
}

// テーマは同じ名前で2回登録できないので、ここで1回だけ作る
const DARK = Blockly.Theme.defineTheme("egm-dark", {
  name: "egm-dark",
  base: Blockly.Themes.Classic,
  componentStyles: { workspaceBackgroundColour: "#1b2028", scrollbarColour: "#414b5a" },
});

export function createBpView(element: HTMLElement, file: ProjectFile, onChange: () => void, onCompile: () => void, assets: () => Assets, uiFiles: () => ProjectFile[]) {
  setUiFiles(uiFiles()); // 読み込む前に、UIの名前を引けるようにする
  const stage = h("div", { className: "bp-stage" });
  const menu = createAddMenu(() => (setUiFiles(uiFiles()), catalog(ws, assets())), (entry, x, y) => {
    if ("action" in entry) return entry.action();
    if (!("block" in entry)) return;
    Blockly.Events.setGroup(true);
    const block = Blockly.serialization.blocks.append(entry.block, ws) as Blockly.BlockSvg;
    const at = Blockly.utils.svgMath.screenToWsCoordinates(ws, new Blockly.utils.Coordinate(x, y));
    const now = block.getRelativeToSurfaceXY();
    block.moveBy(at.x - now.x, at.y - now.y);
    Blockly.Events.setGroup(false);
  });

  const add = button("＋ ブロックを追加", () => {
    const r = add.getBoundingClientRect();
    menu.open(r.left, r.bottom + 4);
    // ボタンから追加した場合は、画面の中央に置く
    const s = stage.getBoundingClientRect();
    menu.center(s.left + s.width / 3, s.top + s.height / 3);
  }, "primary");
  // 変換後のJavaScript(読むだけ)。ボタンを押すと右から出る
  const preview = h("pre", { className: "bp-preview" });
  const showCode = () => {
    if (!preview.classList.contains("open")) return;
    try { preview.textContent = generate(ws); }
    catch (e) { preview.textContent = `変換できませんでした: ${e}`; }
  };
  const toggle = button("コードを見る", () => {
    toggle.ariaPressed = String(preview.classList.toggle("open"));
    showCode();
  });
  toggle.ariaPressed = "false";

  const bar = h("div", { className: "toolbar" }, add, toggle,
    button("整頓", () => ws.cleanUp()), button("コンパイル(jsを書き出す)", onCompile),
    h("span", { className: "note" }, "背景の右クリックで追加、ブロックの右クリックで無効化などができます。イベントにつないだブロックが動きます。"));
  element.replaceChildren(bar, stage, menu.element);

  const ws = Blockly.inject(stage, {
    media: "/blockly-media/",
    sounds: false,
    trashcan: true,
    theme: matchMedia("(prefers-color-scheme: dark)").matches ? DARK : Blockly.Themes.Classic,
    grid: { spacing: 24, length: 2, colour: "#8892a6", snap: true },
    zoom: { controls: true, wheel: true, startScale: 0.7 },
    move: { scrollbars: true, drag: true, wheel: false },
  });
  // キー操作もメニューもws.undoを通る
  const undo = ws.undo.bind(ws);
  ws.undo = (redo: boolean) => {
    if ((redo ? ws.getRedoStack() : ws.getUndoStack()).length) timeFx(redo ? "redo" : "undo");
    undo(redo);
  };
  stage.append(preview);
  // プルダウンや入力欄は標準だと描画領域の中に作られ、狭いと切れたり他の欄の下に隠れたりするので、ページ直下に出す
  Blockly.setParentContainer(document.body);
  ws.showContextMenu = (e: Event) => {
    const { clientX, clientY } = e as PointerEvent;
    menu.open(clientX, clientY);
  };

  let timer = 0;
  let pending = false;
  const flush = () => {
    if (!pending) return;
    clearTimeout(timer);
    pending = false;
    onChange();
  };
  let broken = false;
  try {
    if (file.code) Blockly.serialization.workspaces.load(JSON.parse(file.code), ws);
  } catch {
    // 読めない内容を空で上書きしないように、保存を止める
    broken = true;
    bar.replaceChildren(h("span", { className: "note" }, "このbpファイルは読み込めませんでした(内容は変更しません)。"));
  }
  /** 使えない名前の変数があるブロックには、警告マークを付ける(前に作ったファイル向け) */
  const warnNames = () => {
    for (const block of ws.getAllBlocks(false)) {
      const names = block.getVarModels().map((v) => v.getName());
      if (names.length) block.setWarningText(names.some(unusableName) ? UNUSABLE_MESSAGE : null);
    }
  };
  warnNames();
  const multi = createMultiSelect(ws, stage);
  ws.clearUndo();
  ws.addChangeListener(Blockly.Events.disableOrphans);
  // コメントはどこに置いてもよいので、つながっていなくても灰色にしない
  ws.addChangeListener(() => {
    for (const b of ws.getBlocksByType("egm_comment", false)) {
      if (b.hasDisabledReason("ORPHANED_BLOCK")) b.setDisabledReason(false, "ORPHANED_BLOCK");
    }
  });
  ws.addChangeListener((e) => {
    if (broken || e.isUiEvent) return;
    showCode();
    warnNames();
    const next = JSON.stringify(Blockly.serialization.workspaces.save(ws));
    if (next === file.code) return;
    file.code = next; // 再生にすぐ反映する
    pending = true;
    clearTimeout(timer);
    timer = window.setTimeout(flush, 400);
  });
  const observer = new ResizeObserver(() => { if (stage.clientWidth) Blockly.svgResize(ws); });
  observer.observe(stage);

  return {
    focus: () => Blockly.svgResize(ws),
    reveal({ block }: { block?: string }) {
      const found = block ? ws.getBlockById(block) : null;
      if (!found) return;
      Blockly.svgResize(ws);
      ws.centerOnBlock(found.id);
      found.select();
    },
    hide() { menu.close(); Blockly.hideChaff(); },
    destroy() {
      flush();
      multi.dispose();
      observer.disconnect();
      menu.dispose();
      Blockly.hideChaff();
      ws.dispose();
    },
  };
}
