// ファイル(素材・スクリプト・UI)がどこで使われているかを調べる・差し替える
import { mediaType, type ProjectFile } from "./files";
import type { Project } from "./project";
import { isSceneObject, type Face, type SceneObject } from "./scene";

export interface Ref {
  id: string; // 参照しているファイルのID
  where: string;
  levelId?: string;
  objectId?: string;
  fileId?: string; // UIファイルの中から参照している場合
}

/** UIの部品などが持つ asset を、深さを問わず調べる。戻り値は置き換えた数 */
function walkAssets(value: unknown, visit: (id: string) => string | void): number {
  if (typeof value !== "object" || value === null) return 0;
  let changed = 0;
  for (const [key, v] of Object.entries(value)) {
    if (key === "asset" && typeof v === "string") {
      const next = visit(v);
      if (next !== undefined) { (value as Record<string, unknown>)[key] = next; changed++; }
    } else changed += walkAssets(v, visit);
  }
  return changed;
}
const parse = (code?: string) => {
  try { return JSON.parse(code ?? "") as unknown; }
  catch { return undefined; }
};

export function references(project: Project): Ref[] {
  const refs: Ref[] = [];
  const add = (ids: (string | undefined)[] | undefined, where: string, extra: Partial<Ref> = {}) =>
    ids?.forEach((id) => id && refs.push({ id, where, ...extra }));
  add(project.globalScripts, "ゲーム全体");
  add(project.globalUi, "ゲーム全体のUI");
  for (const level of project.levels) {
    add(level.scripts, `レベル「${level.name}」`, { levelId: level.id });
    add(level.ui, `レベル「${level.name}」のUI`, { levelId: level.id });
    for (const o of level.objects.filter(isSceneObject)) {
      add([o.asset, ...Object.values(o.faces ?? {}), ...(o.scripts ?? [])], `レベル「${level.name}」の${o.name}`, { levelId: level.id, objectId: o.id });
    }
  }
  for (const o of (project.stash ?? []).filter(isSceneObject)) {
    add([o.asset, ...Object.values(o.faces ?? {}), ...(o.scripts ?? [])], `退避スペースの${o.name}`);
  }
  for (const t of project.objroids ?? []) for (const o of t.objects.filter(isSceneObject)) {
    add([o.asset, ...Object.values(o.faces ?? {}), ...(o.scripts ?? [])], `人造物体「${t.name}」`);
  }
  for (const f of project.files ?? []) {
    if (f.lrc) add([f.lrc], `「${f.name}」の歌詞`, { fileId: f.id });
    if (f.kind === "ui") walkAssets(parse(f.code), (id) => void add([id], f.name, { fileId: f.id }));
  }
  return refs;
}

/** スクリプトの中に名前が書かれているファイル。IDでの参照と違い、推測になる */
export function namedIn(files: ProjectFile[], target: ProjectFile) {
  const stem = target.name.replace(/\.\w+$/, "");
  return files.filter((f) => f !== target && (f.kind === "js" || f.kind === "bp" || f.kind === "struct" || f.kind === "ui") && f.code &&
    (f.code.includes(target.name) || [`"${stem}"`, `'${stem}'`, `\`${stem}\``].some((q) => f.code!.includes(q))));
}

export function checkAssets(project: Project) {
  const files = project.files ?? [];
  const refs = references(project);
  const used = new Set(refs.map((r) => r.id));
  const assets = files.filter((f) => f.kind === "asset");
  const inUse = (f: ProjectFile) => used.has(f.id) || namedIn(files, f).length > 0;
  const modelFolders = new Set(assets.filter((f) => mediaType(f) === "model" && inUse(f)).map((f) => f.parent));
  const unused = assets.filter((f) => !inUse(f)).map((file) => ({
    file,
    // 3Dモデルは同じフォルダの画像などを読むので、消すと崩れるかもしれない
    companion: modelFolders.has(file.parent) && !["audio", "video", "model"].includes(mediaType(file) ?? ""),
  }));
  const broken = refs.filter((r) => !files.some((f) => f.id === r.id));
  return { unused, broken };
}

/** IDでの参照を差し替える。位置や大きさなど、ほかの設定は変えない */
export function replaceAsset(project: Project, from: string, to: string) {
  let count = 0;
  const swap = (id?: string) => (id === from ? (count++, to) : id);
  const holders: { objects: unknown[] }[] = [...project.levels, ...(project.stash ? [{ get objects() { return project.stash!; }, set objects(v) { project.stash = v as SceneObject[]; } }] : []), ...(project.objroids ?? [])];
  for (const level of holders) {
    level.objects = level.objects.map((raw) => {
      if (!isSceneObject(raw)) return raw;
      const o: SceneObject = { ...raw };
      if (o.asset) o.asset = swap(o.asset);
      if (o.faces) o.faces = Object.fromEntries(Object.entries(o.faces).map(([k, v]) => [k as Face, swap(v)!]));
      return o;
    });
  }
  const changedFiles: string[] = [];
  for (const f of project.files ?? []) {
    if (f.kind !== "ui") continue;
    const doc = parse(f.code);
    const n = walkAssets(doc, (id) => (id === from ? to : undefined));
    if (n) { f.code = JSON.stringify(doc); count += n; changedFiles.push(f.id); }
  }
  return { count, changedFiles };
}
