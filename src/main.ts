import { lockTextSelection } from "./editor/textlock";
import { blockContextMenu } from "./editor/windows";
import { showTooltips } from "./editor/tooltips";
import { sweepBlobs } from "./core/storage";
import { getProject, saveProject } from "./core/storage";
import { allowFolder, folderState, getSource, openFromFolder, setSource, supported } from "./core/backup";
import { button, confirmDialog, h } from "./editor/dom";
import { renderHome } from "./editor/home";
import { createEditor } from "./editor/editor";
import { loadFonts } from "./core/fonts";
import "./style.css";

const root = document.getElementById("app")!;

let editor: ReturnType<typeof createEditor> | undefined;

let shownHash = location.hash;
const homeTitle = document.title;

async function route() {
  // 編集中の画像があるまま画面を移ると失われるので確認する
  if (location.hash !== shownHash && editor?.unsaved() && !(await confirmDialog("保存していない画像の編集を破棄して移動しても大丈夫か。"))) {
    history.replaceState(null, "", shownHash || location.pathname);
    return;
  }
  shownHash = location.hash;
  editor?.dispose();
  editor = undefined;
  document.title = homeTitle;
  try {
    const id = location.hash.match(/^#edit-(.+)$/)?.[1];
    let project = id && (await getProject(id));
    if (!project) return await renderHome(root);
    if (supported && getSource() === "folder") {
      const state = await folderState();
      if (state !== "ok") {
        // 許可なしにブラウザ側を開くと古い内容を編集してしまうので、ここで確認する
        root.replaceChildren(h("div", { className: "empty" },
          h("p", {}, state === "denied" ? "保存先フォルダの許可が必要です。" : "保存先フォルダが指定されていません。"),
          ...(state === "denied" ? [button("フォルダを許可して開く", () => void allowFolder().then(route), "primary")] : []),
          button("ブラウザから読み込むに切り替える", () => { setSource("browser"); void route(); }),
          h("p", {}, h("a", { href: "#" }, "ホームへ戻る"))));
        return;
      }
      try {
        const loaded = await openFromFolder(project);
        if (loaded) {
          await saveProject(loaded);
          project = loaded;
        }
      } catch {
        alert("フォルダから読み込めませんでした。ブラウザの内容を開きます。");
      }
    }
    document.title = project.name;
    try {
      await loadFonts(JSON.stringify(project.levels)); // 使っている追加フォントを先にそろえる
      editor = createEditor(project);
      root.replaceChildren(editor.element);
    } catch {
      root.replaceChildren(h("p", { className: "empty" },
        "3D表示を開始できませんでした。ブラウザのWebGL(ハードウェアアクセラレーション)を確認してください。", h("a", { href: "#" }, "ホームへ戻る")));
    }
  } catch {
    root.replaceChildren(h("p", { className: "empty" },
      "ブラウザの保存領域を開けませんでした。シークレットモードを解除して再読み込みしてください。"));
  }
}

addEventListener("hashchange", route);
route();

blockContextMenu();
showTooltips();
lockTextSelection();
void sweepBlobs();
