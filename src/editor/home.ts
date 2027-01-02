import { readBackup, removeProjectFolder, supported } from "../core/backup";
import { ENGINES, type Engine } from "../core/physics";
import { engineNotes } from "./engineinfo";
import { createProject, parseProject, type Project } from "../core/project";
import { deleteProject, getProject, listProjects, saveProject } from "../core/storage";
import { button, confirmDialog, dialog, h } from "./dom";
import { updateProjectSettings } from "./settings";

const field = (label: string, input: HTMLElement) => h("label", {}, label, input);

export async function renderHome(root: HTMLElement) {
  const projects = await listProjects();
  const refresh = () => renderHome(root);

  const create = async () => {
    const name = h("input", { required: true, value: "新しいゲーム", maxLength: 60 });
    const engine = h("select", {}, ...Object.entries(ENGINES).map(([value, label]) => h("option", { value }, label)));
    if (!(await dialog("新規プロジェクト", "作成", field("名前", name), field("物理エンジン", engine), engineNotes(engine)))) return;
    const p = createProject(name.value.trim() || "新しいゲーム", engine.value as Engine);
    await saveProject(p);
    location.hash = `edit-${p.id}`;
  };

  const file = h("input", { type: "file", accept: ".json", hidden: true });
  file.onchange = async () => {
    try {
      await saveProject(parseProject(await file.files![0].text()));
      refresh();
    } catch {
      alert("読み込めませんでした。🐾STAND Engine-零で書き出したファイルを選んでください。");
    }
    file.value = ""; // 同じファイルをもう一度選べるように
  };

  const download = (p: Project) => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(p)], { type: "application/json" }));
    h("a", { href: url, download: `${p.name.replace(/[\\/:*?"<>|]/g, "_")}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const row = (p: Project) => h("li", {},
    h("a", { href: `#edit-${p.id}`, className: "title" }, p.name),
    h("p", {}, p.description || `更新 ${new Date(p.updatedAt).toLocaleString("ja-JP")}`),
    h("div", { className: "actions" },
      button("常識改変", async () => { if (await updateProjectSettings(p)) refresh(); }),
      button("複製", async () => {
        await saveProject({ ...structuredClone(p), id: crypto.randomUUID(), name: `${p.name} のコピー` });
        refresh();
      }),
      button("ファイルに保存", async () => {
        const full = (await getProject(p.id))!;
        download({ ...full, files: full.files?.map(({ blob, ...f }) => f) });
      }),
      button("削除", async () => {
        if (!(await confirmDialog(`「${p.name}」を削除しても大丈夫か。`, h("p", {}, "保存先フォルダに書き出したファイルも削除します。元に戻せません。")))) return;
        try { await removeProjectFolder(p.id); } catch { alert("フォルダ内のファイルは削除できませんでした。"); }
        await deleteProject(p.id);
        refresh();
      }, "danger")));

  root.replaceChildren(
    h("header", {}, h("h1", {}, "🐾STAND Engine-零"),
      button("アカウント", () => void dialog("アカウント", "閉じる",
        h("p", {}, "ログインは今後対応します。今はプロジェクトがこのブラウザ内に保存されます。")))),
    h("main", { className: "home" },
      h("div", { className: "bar" }, h("h2", {}, "プロジェクト"),
        button("ファイルを読み込む", () => file.click()),
        ...(supported ? [button("フォルダから復元", async () => {
          try {
            await saveProject(parseProject(await readBackup()));
            refresh();
          } catch (error) {
            if ((error as Error).name !== "AbortError") alert("復元できませんでした。project.jsonがあるプロジェクトのフォルダを選んでください。");
          }
        })] : []), button("新規プロジェクト", create, "primary"), file),
      projects.length
        ? h("ul", {}, ...projects.map(row))
        : h("p", { className: "empty" }, "まだプロジェクトがありません。「新規プロジェクト」から始めましょう。")));
}
