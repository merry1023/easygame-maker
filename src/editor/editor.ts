import { commandUses } from "../core/commands";
import { byGenre, createItemMenu } from "./addgenres";
import type { ScenarioView } from "./scenarioview";
import { createScenarioWorkspace } from "./scenarioworkspace";
import { createScenarioView } from "./scenarioview";
import { createHistory, type Step } from "./history";
import { lodSettings, type MeshLod } from "../core/lod";
import { kindOf, OBJECT_KINDS } from "../core/objectkinds";
import { createTemplate, templateOf, TEMPLATES } from "../core/templates";
import { renameInBp, renameInJs, renameInUi } from "../core/rename";
import { createOutliner } from "./outliner";
import { showStash } from "./stash";
import { effectSettings, timeFx } from "./timefx";
import { createManager } from "./manager";
import { showFavorites } from "./favorites";
import { createCamera, createObject, createText, createKindObject, nextCameraNo, isSceneObject, isShape, SHAPES, type SceneObject, type Shape, type Vec3 } from "../core/scene";
import { ancestors, canBeMaster, cleanMasters, generation, setMaster, withMaids } from "../core/hierarchy";
import { faceFields, textFields, kindFields, dataFields } from "./fields";
import { createParticleView } from "./particleview";
import { showAssetCheck, showUsage, type AssetContext } from "./assets";
import { applySettings } from "./pastesettings";
import { references, replaceAsset } from "../core/refs";
import type { Project } from "../core/project";
import { saveProject } from "../core/storage";
import { attachBox } from "./attach";
import { createCodeView } from "./code";
import { createMenubar, setCompact, type MenuItem } from "./menubar";
import { shortcutLabel, shortcutOf, shortcutSettings } from "./shortcuts";
import { lengthUnit, setLengthUnit, toMeters, toShown, unitMark, type LengthUnit } from "./units";
import { guideSeen, startGuide, type GuideStep } from "./guide";
import { updateProjectSettings, lodDialog, instancingDialog, qualityDialog } from "./settings";
import { codeStyleSettings } from "./codestyle";
import { restoreDialog } from "./restore";
import { openSearch } from "./search";
import { createContent, loadTileView, type TileView } from "./content";
import { createPreview } from "./preview";
import { createSplitters, createRowSplitter } from "./splitter";
import { createTextView } from "./textview";
import { createStructView } from "./structview";
import { activeDocument, allDocuments, closeWindow, listenAll, openWindow } from "./windows";
import { structName } from "../core/struct";
import { uiName } from "../core/ui";
import { createUiView } from "./uiview";
import { askObjroid, showObjroids } from "./objroids";
import { createObjroid, instantiate, nextObjroidNo, objroidName } from "../core/objroid";
import { colliderEditor, physicsSection } from "./physicspanel";
import { workspaceItems, type Layout } from "./workspaces";
import { mediaType, uniqueName, type ProjectFile } from "../core/files";
import { createSounds, mergeObjects } from "../runtime/shapes";
import type { AudioInfo } from "../runtime/audio";
import { allowFolder, chooseFolder, clearFolder, flushBackup, getSource, scheduleBackup, setSource, supported } from "../core/backup";
import { ELEMENTS, type ElementKind } from "./polyedit";
import { button, confirmDialog, createPopup, dialog, h, ruby } from "./dom";
import { openPlayWindow, play } from "./play";
import { createViewport, type Mode } from "./viewport";

export function createEditor(project: Project) {
  let level = project.levels.find((l) => l.id === project.startLevelId)!;
  let objects = cleanMasters(level.objects.filter(isSceneObject));
  let selected: string[] = [];
  const status = h("span", { role: "status" });

  const files = (project.files ??= []);
  const setShared = (key: "level" | "global", ids: string[]) => {
    if (key === "level") level.scripts = ids;
    else project.globalScripts = ids;
    save();
    render();
  };
  const usage = (id: string) => {
    level.objects = objects;
    return [...new Set(references(project).filter((r) => r.id === id).map((r) => r.where))].join("、") || "なし";
  };

  const report = (text: string) => (status.textContent = text);
  const backup = () => scheduleBackup(project, report);
  const folderAction = (run: () => Promise<unknown>) => () =>
    void run().then(backup, (error) => { if (error?.name !== "AbortError") report("フォルダを設定できませんでした"); });
  const saveState = h("span", { className: "save-state", role: "status" });
  const clock = (at: number) => {
    const d = new Date(at);
    return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString("ja-JP") : d.toLocaleString("ja-JP");
  };
  saveState.textContent = `最終保存 ${clock(project.updatedAt)}`;
  const unsaved = () => (saveState.textContent = "未保存の変更あり");
  // 選んでいるレベルの中身を、projectに反映してから履歴を始める
  level.objects = objects;
  const history = createHistory(project);
  const save = (withCode = false) => {
    level.objects = objects;
    history.record(withCode);
    persist();
    manager.renderFile();
  };
  const persist = () => {
    status.textContent = ""; // 前の操作のお知らせを消す
    saveState.textContent = "保存中…";
    backup();
    saveProject(project).then(
      () => (saveState.textContent = `保存済み ${clock(Date.now())}`),
      () => (saveState.textContent = "⚠ 保存できませんでした"));
  };

  /** 変更はすべてここを通す(元に戻す・保存のため) */
  const commit = (next: SceneObject[], select = selected) => {
    objects = next;
    selected = select;
    save();
    render();
  };
  const patch = (id: string, change: Partial<SceneObject>) =>
    commit(objects.map((o) => (o.id === id ? { ...o, ...change } : o)));

  const travel = (redo: boolean) => {
    // 開いているタブは、古い中身を書き戻さないように、変わったものを閉じて開き直す
    const look = () => new Map(files.map((f) => [f.id, JSON.stringify([f.kind, f.kind === "js" || f.kind === "bp" || f.kind === "ui" ? "" : f.code, f.data?.length, f.data?.slice(-64)])]));
    const levelsBefore = new Map(project.levels.map((l) => [l.id, JSON.stringify(l)]));
    const seen = look();
    level.objects = objects;
    const step = history.travel(redo);
    if (!step) return;
    timeFx(redo ? "redo" : "undo");
    // 変わったレベルを開く
    const changed = project.levels.find((l) => l.id === level.id && levelsBefore.get(l.id) !== JSON.stringify(l))
      ?? project.levels.find((l) => levelsBefore.get(l.id) !== JSON.stringify(l))
      ?? project.levels.find((l) => l.id === level.id) ?? project.levels[0];
    if (changed.id !== level.id && viewport.editing) viewport.stopEdit();
    level = changed;
    objects = cleanMasters(level.objects.filter(isSceneObject));
    level.objects = objects;
    selected = selected.filter((id) => objects.some((o) => o.id === id));
    const now = look();
    const stale = [...open.keys()].filter((id) => now.get(id) !== seen.get(id) || (redo ? step.neu : step.old)[id] !== undefined);
    const active = current;
    for (const id of stale) {
      open.get(id)!.destroy();
      open.delete(id);
    }
    if (stale.length) show(active && stale.includes(active) ? undefined : active);
    const reopen = files.find((f) => f.id === active && stale.includes(f.id));
    if (reopen) openFile(reopen);
    document.title = project.name;
    persist();
    renderTabs();
    render();
    content.render();
  };

  const chosen = () => objects.filter((o) => selected.includes(o.id));

  /** 編集画面だけの非表示。保存せず、ゲームにも影響しない */
  const concealed = new Set<string>();
  const conceal = (ids: string[], hide: boolean) => {
    ids.forEach((id) => (hide ? concealed.add(id) : concealed.delete(id)));
    render();
  };
  const revealAll = () => conceal([...concealed], false);
  const concealBox = (targets: SceneObject[]) => {
    const ids = targets.map((o) => o.id);
    const box = h("input", { type: "checkbox", checked: ids.every((id) => concealed.has(id)) });
    box.onchange = () => conceal(ids, box.checked);
    return h("label", { className: "check" }, box, "一時的に非表示");
  };

  let copied: SceneObject | undefined;
  const copySettings = () => {
    const [o] = chosen();
    if (!o) return;
    copied = structuredClone(o);
    render();
    report(`「${o.name}」の設定をコピーしました`);
  };
  const pasteSettings = () => {
    if (!copied) return;
    const source = copied;
    const targets = chosen().filter((o) => !o.locked).map((o) => o.id);
    if (!targets.length) return report("貼り付け先がありません(固定中のものには貼れません)");
    commit(objects.map((o) => (targets.includes(o.id) ? applySettings(o, source) : o)));
    report(`${targets.length}個に貼り付けました`);
  };
  const memoField = (label: string, value: string | undefined, change: (memo: string | undefined) => void) => {
    const input = h("textarea", { value: value ?? "", rows: 3, maxLength: 4000, placeholder: "ゲームには表示されません" });
    input.onchange = () => change(input.value || undefined);
    return h("label", {}, label, input);
  };
  /** グループの一員を選んだら、全員を対象にする */
  const withGroup = (ids: string[]) => {
    const groups = new Set(objects.filter((o) => o.group && ids.includes(o.id)).map((o) => o.group));
    return objects.filter((o) => ids.includes(o.id) || (o.group && groups.has(o.group))).map((o) => o.id);
  };
  const select = (ids: string[]) => { selected = ids; render(); };
  /** additive(Ctrl)なら、選択済みは外し、未選択は足す */
  const pick = (ids: string[], additive: boolean, toggle: boolean) => {
    if (!additive) return select(ids);
    if (toggle && ids.every((id) => selected.includes(id))) return select(selected.filter((id) => !ids.includes(id)));
    select([...new Set([...selected, ...ids])]);
  };
  const numbered = (o: SceneObject) => {
    let name = o.name;
    for (let n = 2; objects.some((x) => x.name === name); n++) name = `${o.name} ${n}`;
    o.name = name;
    return o;
  };
  const add = (type: Shape) => {
    const o = numbered(createObject(type));
    commit([...objects, o], [o.id]);
  };
  const addCamera = () => {
    const o = createCamera(nextCameraNo(objects));
    commit([...objects, o], [o.id]);
  };
  const addKind = (type: string) => {
    const o = numbered(createKindObject(type));
    commit([...objects, o], [o.id]);
  };
  const addTemplate = (type: string) => {
    const o = numbered({ ...createObject("box"), name: TEMPLATES[type].label, template: createTemplate(type) });
    commit([...objects, o], [o.id]);
  };
  const addText = () => {
    const o = numbered(createText());
    commit([...objects, o], [o.id]);
  };
  /** maidも一緒に削除する */
  const remove = () => {
    if (!selected.length) return;
    const ids = withMaids(objects, selected);
    commit(objects.filter((o) => !ids.includes(o.id)), []);
  };
  const duplicate = () => {
    const groups = new Map<string, string>();
    const all = withMaids(objects, selected); // maidも一緒に複製する
    const ids = new Map(all.map((id) => [id, crypto.randomUUID()]));
    const copies = objects.filter((o) => ids.has(o.id)).map((src) => {
      const copy = structuredClone(src);
      copy.id = ids.get(src.id)!;
      copy.name += " のコピー";
      // masterごと複製するmaidは、位置をずらさない
      if (copy.master && ids.has(copy.master)) copy.master = ids.get(copy.master);
      else copy.position[0] += 1;
      if (copy.group) {
        if (!groups.has(copy.group)) groups.set(copy.group, crypto.randomUUID());
        copy.group = groups.get(copy.group);
      }
      return copy;
    });
    // 名前が重ならないように番号を付ける
    const used = new Set(objects.map((o) => o.name));
    for (const c of copies) {
      const base = c.name;
      for (let n = 2; used.has(c.name); n++) c.name = `${base} ${n}`;
      used.add(c.name);
    }
    // 人造物体の複製は、新しい号にする
    const numberedSoFar = [...objects];
    for (const c of copies) {
      if (c.objroid) {
        const template = project.objroids?.find((t) => t.id === c.objroid!.template);
        c.objroid = { ...c.objroid, no: nextObjroidNo(numberedSoFar, c.objroid.kind) };
        if (template) c.name = objroidName(c.objroid.kind, c.objroid.no, template.name);
      }
      numberedSoFar.push(c);
    }
    // 複製したカメラには新しい番号を付ける
    let no = nextCameraNo(objects);
    for (const c of copies) if (c.camera) c.camera.no = no++;
    if (copies.length) commit([...objects, ...copies], copies.map((o) => o.id));
  };
  const setGroup = (group?: string) => {
    // 解除はグループ全体が対象
    const ids = group ? selected : withGroup(selected);
    commit(objects.map((o) => (ids.includes(o.id) ? { ...o, group } : o)));
  };
  const editable = (o: SceneObject) => isShape(o.type) || o.type === "mesh";
  const mergeable = () => chosen().length > 1 && chosen().every((o) => editable(o) && !o.locked && !o.master && !objects.some((x) => x.master === o.id));
  const merge = () => {
    const parts = chosen();
    const merged: SceneObject = {
      id: crypto.randomUUID(), name: `${parts[0].name} (結合)`, type: "mesh", rotation: [0, 0, 0], scale: [1, 1, 1],
      ...mergeObjects(parts), scripts: [...new Set(parts.flatMap((o) => o.scripts ?? []))],
    };
    commit([...objects.filter((o) => !selected.includes(o.id)), merged], [merged.id]);
  };
  /** ids を master の子にする(masterがundefinedなら解雇) */
  const assign = (ids: string[], master?: string) => {
    if (master) {
      const target = objects.find((o) => o.id === master);
      if (!target || !canBeMaster(target)) return report("音はmasterにできません");
      const chain = [master, ...ancestors(objects, master).map((o) => o.id)];
      if (ids.some((id) => chain.includes(id))) return report("自分や自分のmaidの子にはできません");
    }
    // 親子で選んでいる場合は、上の方だけを移す
    const top = ids.filter((id) => !ancestors(objects, id).some((a) => ids.includes(a.id)));
    let next = objects, distorted = false, moved = 0;
    for (const id of top) {
      if (next.find((o) => o.id === id)?.master === master) continue;
      const result = setMaster(next, id, master);
      next = result.objects;
      distorted ||= result.distorted;
      moved++;
    }
    if (!moved) return;
    commit(next, ids);
    if (distorted) report("斜めの歪みは保てないので、近い形にしました");
    else report(master ? "親子にしました" : "解雇しました");
  };
  const dismiss = () => assign(chosen().filter((o) => o.master).map((o) => o.id));
  /** 孕めオラァ！: maidとの子を増やす。子はmasterの子になる(maidと同じ世代) */
  const breed = (maid: SceneObject) => {
    const child = structuredClone(maid);
    child.id = crypto.randomUUID();
    child.position[0] += 1; // masterは同じなので、maidの隣に置く
    delete child.group;
    if (child.camera) child.camera.no = nextCameraNo(objects);
    commit([...objects, numbered(child)], [child.id]);
    report(`ご懐妊: gen${generation(objects, child.id)}の子が生まれました`);
  };

  /** クラフトワーク: 固定のオンオフ */
  const craftwork = (targets: SceneObject[]) => {
    const ids = targets.map((o) => o.id);
    const box = h("input", { type: "checkbox", checked: targets.every((o) => o.locked) });
    box.onchange = () => commit(objects.map((o) => (ids.includes(o.id) ? { ...o, locked: box.checked || undefined } : o)));
    return h("label", { className: "check" }, box, "クラフトワーク(固定)");
  };

  const favorites = () => {
    level.objects = objects;
    showFavorites(
      project.levels.flatMap((l) => l.objects.filter(isSceneObject).filter((o) => o.favorite).map((o) => ({
        label: `${l.name} / ${o.name}`,
        open: () => { show(); if (l !== level) openLevel(l); select([o.id]); },
      }))),
      files.filter((f) => f.favorite).map((f) => ({ label: f.name, open: () => (f.kind === "folder" ? report("フォルダはコンテンツで開いてください") : openFile(f)) })),
    );
  };

  /** 色の欄と、登録した色。右クリックで登録を消す */
  const palette = (color: HTMLInputElement, o: SceneObject) => {
    const set = (next: string[]) => { project.palette = next; save(); render(); };
    return h("div", { className: "palette" }, ...(project.palette ?? []).map((c) => {
      const b = button("", () => patch(o.id, { color: c, ...(o.geometry?.c && { geometry: { v: o.geometry.v, f: o.geometry.f } }) }));
      b.style.background = b.ariaLabel = c;
      b.title = `${c}(右クリックで削除)`;
      b.oncontextmenu = (e) => { e.preventDefault(); set(project.palette!.filter((x) => x !== c)); };
      return b;
    }), button("＋色を登録", () => set([...new Set([...(project.palette ?? []), color.value])])));
  };

  /** 1手の内容を、短い言葉にする */
  const describe = (step: Step) => {
    const a = JSON.parse(step.before) as Project, b = JSON.parse(step.after) as Project;
    const names = (list: { name: string }[]) => (list.length > 2 ? `${list[0].name} ほか${list.length - 1}件` : list.map((x) => x.name).join("、"));
    const diff = (label: string, before: { id: string; name: string }[], after: { id: string; name: string }[]) => {
      const old = new Map(before.map((x) => [x.id, x])), next = new Map(after.map((x) => [x.id, x]));
      const added = after.filter((x) => !old.has(x.id)), removed = before.filter((x) => !next.has(x.id));
      const changed = after.filter((x) => old.has(x.id) && JSON.stringify(x) !== JSON.stringify(old.get(x.id)));
      return added.length ? `${label}の追加: ${names(added)}` : removed.length ? `${label}の削除: ${names(removed)}` : changed.length ? `${label}の変更: ${names(changed)}` : "";
    };
    const objectsOf = (p: Project) => p.levels.flatMap((l) => l.objects.filter(isSceneObject));
    if ((a.stash?.length ?? 0) !== (b.stash?.length ?? 0) && objectsOf(a).length !== objectsOf(b).length) return (a.stash?.length ?? 0) < (b.stash?.length ?? 0) ? "一時退避" : "退避スペースから戻す";
    return diff("オブジェクト", objectsOf(a), objectsOf(b))
      || diff("ファイル", a.files ?? [], b.files ?? [])
      || diff("レベル", a.levels.map((l) => ({ ...l, objects: [] })), b.levels.map((l) => ({ ...l, objects: [] })))
      || "設定などの変更";
  };

  /** 操作履歴。選んだ時点まで、戻る・進む */
  const showHistory = () => {
    const steps = [...history.past, ...[...history.future].reverse()], now = history.past.length;
    const d = h("dialog", { className: "asset-dialog" });
    const close = () => { d.close(); d.remove(); };
    const rows = [undefined, ...steps].map((step, i) => {
      const b = button(step ? describe(step) : "(最初の状態)", () => {
        close();
        for (let n = now; n > i; n--) travel(false);
        for (let n = now; n < i; n++) travel(true);
      });
      b.ariaPressed = String(i === now);
      return b;
    });
    d.append(h("h2", {}, "操作履歴"), h("div", { className: "search-list" }, ...rows.reverse()), h("div", { className: "row" }, button("閉じる", close)));
    d.onclose = () => d.remove();
    activeDocument().body.append(d);
    d.showModal();
  };

  /** 選んだものを、maidと一緒にシーンの外へ移す */
  const stashSelected = () => {
    const ids = withMaids(objects, selected);
    // masterを残していく場合は、見た目の位置を保って切り離す
    let next = objects;
    for (const id of ids) {
      const master = next.find((o) => o.id === id)!.master;
      if (master && !ids.includes(master)) next = setMaster(next, id, undefined).objects;
    }
    project.stash = [...(project.stash ?? []), ...next.filter((o) => ids.includes(o.id))];
    objects = next.filter((o) => !ids.includes(o.id));
    selected = [];
    save();
    render();
    report("一時退避しました(編集メニューから戻せます)");
  };
  const stashSpace = () => {
    const family = (id: string) => withMaids(project.stash ?? [], [id]);
    showStash(project.stash ?? [], (id) => {
      const ids = family(id);
      for (const o of (project.stash ?? []).filter((o) => ids.includes(o.id))) {
        const copy = structuredClone(o);
        if (copy.camera && objects.some((x) => x.camera?.no === copy.camera!.no)) copy.camera.no = nextCameraNo(objects);
        objects = [...objects, copy];
      }
      project.stash = project.stash!.filter((o) => !ids.includes(o.id));
      selected = [id];
      show();
      save();
      render();
    }, (id) => void confirmDialog("退避中のオブジェクトを削除しても大丈夫か。").then((ok) => {
      if (!ok) return;
      const ids = family(id);
      project.stash = project.stash!.filter((o) => !ids.includes(o.id));
      save();
      render();
    }));
  };

  const registerObjroid = async (root: SceneObject) => {
    const answer = await askObjroid(root.name);
    if (!answer) return;
    const ids = withMaids(objects, [root.id]);
    const made = createObjroid(answer.name, answer.kind, objects.filter((o) => ids.includes(o.id)), root.id);
    const list = project.objroids ?? [];
    const old = list.find((t) => t.name === answer.name);
    if (old) made.id = old.id; // 置いたものとの対応を保つ
    project.objroids = [...list.filter((t) => t !== old), made];
    save();
    report(`人造物体「${made.name}」を登録しました`);
  };
  const objroidList = () => showObjroids(project.objroids ?? [], (id) => {
    const template = project.objroids!.find((t) => t.id === id)!;
    const [root, ...maids] = instantiate(template, nextObjroidNo(objects, template.kind));
    // 元と重ならないように少しずらす
    root.position = [root.position[0] + 1, root.position[1], root.position[2]];
    if (root.camera) root.camera.no = nextCameraNo(objects);
    show();
    commit([...objects, root, ...maids], [root.id]);
  }, (id) => {
    project.objroids = project.objroids!.filter((t) => t.id !== id);
    save();
  });

  const toggleMute = () => {
    const muted = !chosen().filter((o) => o.type === "sound").every((o) => o.muted);
    commit(objects.map((o) => (selected.includes(o.id) && o.type === "sound" ? { ...o, muted } : o)));
  };

  const sounds = createSounds();
  const allFalloff = () => chosen().filter((o) => o.type === "sound").every((o) => o.falloff);
  const toggleFalloff = () => {
    const falloff = !allFalloff();
    commit(objects.map((o) => (selected.includes(o.id) && o.type === "sound" ? { ...o, falloff } : o)));
  };
  /** 画像は平面、音は環境音としてシーンに置く */
  const place = async (id: string, position?: Vec3) => {
    const file = files.find((f) => f.id === id);
    const media = file && mediaType(file);
    if (!file?.data || (media !== "image" && media !== "audio" && media !== "model")) return;
    const base = { ...createObject("plane"), name: file.name, asset: file.id, color: "#ffffff" };
    const [x, , z] = position ?? [0, 0, 0];
    let o: SceneObject;
    if (media === "model") o = { ...base, name: file.name.replace(/\.\w+$/, ""), type: "model", position: [x, 0, z] };
    else if (media === "audio") o = { ...base, type: "sound", position: [x, 0.5, z] };
    else {
      const image = new Image();
      image.src = file.data;
      try { await image.decode(); } catch { return void alert("この画像は読み込めませんでした。"); }
      const w = image.naturalWidth || 1, ht = image.naturalHeight || 1;
      const unit = 2 / Math.max(w, ht); // 長い辺を2にする
      const size = (v: number) => +(v * unit).toFixed(3) || 0.01;
      o = { ...base, type: "image", position: [x, size(ht) / 2, z], scale: [size(w), size(ht), 1] };
    }
    show();
    o = numbered(o);
    commit([...objects, o], [o.id]);
  };

  const popup = createPopup();
  const objectMenu = (x: number, y: number) => {
    const list = chosen();
    if (viewport.editing) return popup.open(x, y, [
      ...(Object.entries(ELEMENTS) as [ElementKind, string][]).map(([k, label]): MenuItem => [`${label}を選択`, () => viewport.setElement(k)]),
      ["押し出し (E)", viewport.extrude], ["ポリゴン編集を終了", viewport.stopEdit],
    ]);
    if (!list.length) return;
    const items: MenuItem[] = [];
    if (list.length > 1) items.push(["グループ化", () => setGroup(crypto.randomUUID())], ["1つのオブジェクトに結合", mergeable() ? merge : undefined]);
    if (list.some((o) => o.group)) items.push(["グループ解除", () => setGroup(undefined)]);
    if (list.length === 1 && list[0].master && canBeMaster(list[0])) items.push(["孕めオラァ！", () => breed(list[0])]);
    if (list.some((o) => o.master)) items.push(["解雇", dismiss]);
    items.push(["一時退避", stashSelected]);
    if (list.length === 1) items.push(["人造物体として登録", () => void registerObjroid(list[0])]);
    // 画像・音(インポートしたファイル)は編集できない
    if (list.length === 1) items.push(["ポリゴン編集", editable(list[0]) && !list[0].locked ? () => { show(); viewport.startEdit(list[0].id); } : undefined]);
    const audio = list.filter((o) => o.type === "sound");
    if (audio.length) items.push([audio.every((o) => o.muted) ? "ミュート解除" : "ミュート", toggleMute]);
    if (audio.length) items.push([`${allFalloff() ? "☑" : "☐"} 距離減衰`, toggleFalloff]);
    const hidden = list.every((o) => concealed.has(o.id));
    const liked = list.every((o) => o.favorite);
    items.push([liked ? "お気に入りから外す" : "お気に入りに追加", () => commit(objects.map((o) => (selected.includes(o.id) ? { ...o, favorite: !liked || undefined } : o)))]);
    items.push([hidden ? "表示する" : "一時的に非表示", () => conceal(list.map((o) => o.id), !hidden)]);
    if (list.length === 1) items.push(["設定をコピー", copySettings]);
    items.push(["設定を貼り付け", copied ? pasteSettings : undefined]);
    items.push(["複製", duplicate], ["削除", remove]);
    popup.open(x, y, items);
  };
  const pointer = { x: 0, y: 0 };
  const context = (id: string | undefined, x: number, y: number) => {
    if (!id && !viewport.editing) return objectMenuAdd.open(x, y);
    if (id && !selected.includes(id)) select(withGroup([id]));
    objectMenu(x, y);
  };

  const viewport = createViewport({
    onPick: (id, additive) => pick(id ? withGroup([id]).filter(pickable) : [], additive, true),
    onBox: (ids, additive) => pick(withGroup(ids).filter(pickable), additive, false),
    pickable: (id) => pickable(id),
    onTransform: (changes) => commit(objects.map((o) => ({ ...o, ...changes.find((c) => c.id === o.id) }))),
    onGeometry: (id, geometry) => patch(id, { geometry }),
    onEditChange: () => { renderInspector(); },
    onContext: context,
    onFrame: (camera, meshOf) => sounds.update(camera, meshOf),
    onDropFile: (id, position) => void place(id, position),
  });

  const objectMenuAdd = createItemMenu("オブジェクト", () => byGenre([
    ["図形", Object.keys(SHAPES)], ["表示", ["text"]], ["カメラ", ["camera"]],
    ["テンプレート", Object.keys(TEMPLATES).map((id) => `template:${id}`)],
  ], [
    ...Object.entries(SHAPES).map(([key, label]) => ({ key, label, run: () => add(key as Shape) })),
    { key: "text", label: "テキスト", run: () => addText() },
    { key: "camera", label: "カメラ", run: () => addCamera() },
    ...Object.entries(OBJECT_KINDS).map(([key, kind]) => ({ key, label: kind.label, run: () => addKind(key) })),
    ...Object.entries(TEMPLATES).map(([id, t]) => ({ key: `template:${id}`, label: t.label, run: () => addTemplate(id) })),
  ]));
  const adder = button("＋ 追加", () => {
    const r = adder.getBoundingClientRect();
    objectMenuAdd.open(r.left, r.bottom + 2);
  });
  adder.ariaLabel = "オブジェクトを追加";

  /** 付けてあるbpをjsに変換する。失敗した場合は、再生画面のログにエラーを出す */
  const setUi = (key: "level" | "global", ids: string[]) => {
    if (key === "level") level.ui = ids;
    else project.globalUi = ids;
    save();
    render();
  };
  // 生成される人造物体の素材やスクリプトも、再生データに入れる
  const everything = () => [...project.levels.flatMap((l) => (l === level ? objects : l.objects.filter(isSceneObject))),
    ...(project.objroids ?? []).flatMap((t) => t.objects.filter(isSceneObject))];
  const compiled = async (list: ProjectFile[]) => {
    const attached = new Set([...(project.globalScripts ?? []), ...project.levels.flatMap((l) => l.scripts ?? []), ...everything().flatMap((o) => o.scripts ?? [])]);
    const needed = list.some((f) => f.kind === "bp" && attached.has(f.id));
    const compile = needed ? (await import("../bp/compile")).compile : undefined;
    return list.flatMap((f): ProjectFile[] => {
      if (f.kind !== "bp") return [f];
      if (!compile || !attached.has(f.id)) return [];
      try { return [{ ...f, kind: "js", code: compile(f.code ?? "", true) }]; }
      catch (error) { return [{ ...f, kind: "js", code: `throw new Error(${JSON.stringify(`コンパイルできません: ${error}`)});` }]; }
    });
  };
  let starting = false;
  let stopPlay: (() => void) | undefined;
  const startPlay = async (fromStart = false, showLog = false, fullscreen = false, size = project.screen) => {
    if (starting) return;
    stopPlay?.();
    playedInGuide = true;
    const win = openPlayWindow();
    if (!win) {
      const note = h("p", {}, "ブラウザのアドレスバーで、このサイトのポップアップを「常に許可」にしてください。");
      // ボタンを押した直後なら、ウィンドウを開ける
      if (await dialog("許可を頼むこのとおりだorz", "許可して再生", note)) void startPlay(fromStart, showLog, fullscreen, size);
      return;
    }
    starting = true;
    const used = new Set(everything().flatMap((o) => [o.asset, ...Object.values(o.faces ?? {})]));
    const folders = new Set(files.filter((f) => used.has(f.id) && mediaType(f) === "model").map((f) => f.parent));
    let list: ProjectFile[];
    const info: Record<string, AudioInfo> = {};
    const lod = { settings: lodSettings(project.lod), models: {} as Record<string, MeshLod[]> };
    // スクリプトがあれば、どの音・画像・動画も使えるように入れておく
    const scripted = !!(project.globalScripts?.length || project.levels.some((l) => l.scripts?.length) || everything().some((o) => o.scripts?.length) || files.some((f) => f.kind === "ui" && f.code?.includes('"scenario":')));
    // UIが使う画像は、スクリプトがなくても入れる
    const uiCode = files.filter((f) => f.kind === "ui").map((f) => f.code ?? "").join("");
    try {
      list = await compiled(files.filter((f) => f.kind === "js" || f.kind === "bp" || f.kind === "struct" || f.kind === "ui" || f.kind === "sef" || used.has(f.id) || (f.kind === "asset" && uiCode.includes(f.id)) ||
        (scripted && ["audio", "image", "video"].includes(mediaType(f) ?? "")) || (f.kind === "asset" && folders.has(f.parent))));
      const sound = list.filter((f) => mediaType(f) === "audio" && f.data);
      if (scripted && sound.length) {
        const { audioInfo } = await import("./audiometa");
        for (const f of sound) await audioInfo(f.data!, files.find((x) => x.id === f.lrc)?.data).then((x) => (info[f.id] = x), () => {});
      }
      // LODを使うモデルだけ、軽い版を用意する。作れないモデルは元のまま再生する
      const wanted = new Set(everything().flatMap((o) => (o.type === "model" && o.lod !== false ? [o.asset] : [])));
      const targets = list.filter((f) => wanted.has(f.id) && f.data);
      if (targets.length) {
        const { buildLod } = await import("./lodbuild");
        for (const f of targets) {
          await buildLod(f, list.filter((x) => x.parent === f.parent), lod.settings.ratios)
            .then((x) => (lod.models[f.id] = x), (e) => console.warn(f.name, e));
        }
      }
    } catch {
      win.close();
      return report("再生の準備ができませんでした。ページを再読み込みしてください。");
    } finally {
      starting = false;
    }
    sounds.setPaused(true);
    const first = (fromStart && project.levels.find((l) => l.id === project.startLevelId)) || level;
    const objectsOf = (l: typeof level) => (l === level ? objects : cleanMasters(l.objects.filter(isSceneObject)));
    stopPlay = play(win, structuredClone({ objects: objectsOf(first), files: list, levelId: first.id,
      variables: project.variables, objroids: project.objroids,
      levels: project.levels.map((l) => ({ id: l.id, name: l.name, variables: l.variables, scripts: l.scripts, ui: l.ui, objects: objectsOf(l) })), audioInfo: info,
      screen: project.screen, physics: project.physics, lod, instancing: project.instancing, quality: project.quality, ui: first.ui ?? [], globalUi: project.globalUi ?? [],
      levelScripts: first.scripts ?? [], lastOrder: project.lastOrder, globalScripts: project.globalScripts ?? [] }),
      () => sounds.setPaused(!!current && !detached.has("scene")), (text, error, place) => content.log(text, error, place), showLog, fullscreen);
  };
  const KINDS: Record<string, [string, (o: SceneObject) => boolean]> = {
    all: ["すべて選択可", () => true],
    shape: ["図形だけ", (o) => isShape(o.type) || o.type === "mesh"],
    text: ["テキストだけ", (o) => o.type === "text"],
    image: ["画像だけ", (o) => o.type === "image"],
    model: ["3Dモデルだけ", (o) => o.type === "model"],
    sound: ["音だけ", (o) => o.type === "sound"],
    camera: ["カメラだけ", (o) => o.type === "camera"],
  };
  let pickKind = "all";
  const pickable = (id: string) => {
    const o = objects.find((x) => x.id === id);
    return !!o && KINDS[pickKind][1](o);
  };

  // レベル欄(追加・名前・順番・削除)。順番は「次のレベル」の順
  const levelList = h("ul", { className: "level-list", ariaLabel: "レベル" });
  const openLevel = (next: typeof level) => {
    if (viewport.editing) viewport.stopEdit();
    level = next;
    objects = cleanMasters(level.objects.filter(isSceneObject));
    selected = [];
    render();
  };
  const renderLevels = () => levelList.replaceChildren(...project.levels.map((l) => {
    const b = button(`${l.id === project.startLevelId ? "▶ " : ""}${l.name}`, () => { if (l !== level) openLevel(l); }, l === level ? "primary" : "");
    b.title = "クリックで開く・ドラッグで並べ替え";
    b.draggable = true;
    b.ondragstart = (e) => e.dataTransfer!.setData("application/x-egm-level", l.id);
    b.ondragover = (e) => e.dataTransfer?.types.includes("application/x-egm-level") && e.preventDefault();
    b.ondrop = (e) => {
      const moved = project.levels.find((x) => x.id === e.dataTransfer?.getData("application/x-egm-level"));
      if (!moved || moved === l) return;
      e.preventDefault();
      const to = project.levels.indexOf(l);
      project.levels.splice(project.levels.indexOf(moved), 1);
      project.levels.splice(to, 0, moved);
      save();
      render();
    };
    return h("li", {}, b);
  }));
  const askName = async (title: string, value: string) => {
    const input = h("input", { required: true, maxLength: 40, value });
    if (!(await dialog(title, "決定", h("label", {}, "レベル名", input)))) return;
    const name = input.value.trim();
    if (!name) return;
    if (project.levels.some((l) => l !== level && l.name === name) || (title === "レベルを追加" && level.name === name)) {
      report("同じ名前のレベルがあります");
      return;
    }
    return name;
  };
  const addLevel = async () => {
    let n = project.levels.length + 1;
    while (project.levels.some((l) => l.name === `レベル${n}`)) n++;
    const name = await askName("レベルを追加", `レベル${n}`);
    if (!name) return;
    const added = { id: crypto.randomUUID(), name, objects: [] };
    project.levels.push(added);
    openLevel(added);
    save();
  };
  const renameLevel = async () => {
    const name = await askName("レベル名を変更", level.name);
    if (!name) return;
    level.name = name;
    save();
    render();
  };
  const moveLevel = (step: number) => {
    const from = project.levels.indexOf(level), to = from + step;
    if (to < 0 || to >= project.levels.length) return;
    project.levels.splice(to, 0, ...project.levels.splice(from, 1));
    save();
    render();
  };
  const removeLevel = async () => {
    if (project.levels.length < 2) return report("最後のレベルは削除できません");
    const target = level;
    if (!(await confirmDialog(`レベル「${target.name}」を削除しても大丈夫か。`))) return;
    project.levels.splice(project.levels.indexOf(target), 1);
    if (project.startLevelId === target.id) project.startLevelId = project.levels[0].id;
    openLevel(project.levels[0]);
    save();
  };
  const levelBar = h("div", { className: "toolbar" }, levelList, button("追加", () => void addLevel()), button("名前", () => void renameLevel()),
    button("↑", () => moveLevel(-1)), button("↓", () => moveLevel(1)), button("削除", () => void removeLevel()));
  const manager = createManager({
    globals: () => (project.variables ??= []),
    locals: () => (level.variables ??= []),
    save: () => save(),
    report: (message) => void report(message),
    rename: (scope, from, to) => renameVariable(scope === "globals" ? "vars" : "local", from, to),
    file: () => files.find((f) => f.id === current),
    commands: {
      registered: () => project.commands ?? [],
      set: (names) => { project.commands = names; save(); },
      uses: () => commandUses(files),
      go: (use) => {
        const f = files.find((x) => x.id === use.file);
        if (!f) return;
        openFile(f);
        open.get(f.id)?.reveal?.({ line: use.line, block: use.block });
      },
    },
    async edit(change) {
      const f = files.find((x) => x.id === current);
      if (!f) return;
      await close(f.id, true); // 入力中の内容を保存してから書き換える
      f.code = change(f.code ?? "");
      save(true);
      openFile(f);
    },
  }, levelBar);
  /** スクリプトとUI内の変数名を書き換える。開いているタブは、書き戻されないように先に閉じる */
  async function renameVariable(root: "vars" | "local", from: string, to: string) {
    const active = files.find((f) => f.id === current);
    for (const id of [...open.keys()]) {
      if (["js", "bp", "ui"].includes(files.find((f) => f.id === id)?.kind ?? "")) await close(id, true);
    }
    const attached = (l: typeof level) => [...(l.scripts ?? []), ...(l === level ? objects : l.objects.filter(isSceneObject)).flatMap((o) => o.scripts ?? [])];
    const own = new Set([...attached(level), ...(project.globalScripts ?? [])]);
    // 別のレベルの同じ名前のローカル変数を使うファイルは、書き換えない
    const shared = new Set(project.levels.filter((l) => l !== level && l.variables?.some((v) => v.name === from)).flatMap(attached));
    const skipped: string[] = [];
    for (const f of files) {
      if (f.code === undefined) continue;
      if (root === "local" && (!own.has(f.id) || shared.has(f.id))) {
        if (own.has(f.id)) skipped.push(f.name);
        continue;
      }
      if (f.kind === "js") f.code = renameInJs(f.code, root, from, to);
      else if (f.kind === "bp") f.code = renameInBp(f.code, root, from, to);
      else if (f.kind === "ui" && root === "vars") f.code = renameInUi(f.code, from, to);
    }
    if (active && !open.has(active.id)) queueMicrotask(() => openFile(active)); // 保存の後で開き直す
    if (skipped.length) report(`別のレベルでも使うため書き換えていません: ${skipped.join("、")}`);
  }
  let overlayId = "", gameView = false;
  const applyOverlay = () => {
    const file = files.find((f) => f.id === overlayId && f.kind === "ui");
    if (!file) overlayId = "";
    viewport.setOverlay(file, files, project.screen, gameView);
  };
  let colliderId = "", showColliders = false;
  const mark = (on: boolean, label: string) => `${on ? "✓" : "　"} ${label}`;
  /** ☰の「シーン」。3Dビューの上にあった操作 */
  const sceneItems = (): MenuItem[] => {
    if (current && !detached.has("scene")) return [["3Dビューを表示", () => show()]];
    const editing = viewport.editing;
    return [
      ...([["translate", "移動(G)"], ["rotate", "回転(R)"], ["scale", "拡大(S)"]] as [Mode, string][])
        .map(([m, label]): MenuItem => [`${label}ハンドル`, () => viewport.setMode(m)]),
      ...(editing ? [
        ...(Object.entries(ELEMENTS) as [ElementKind, string][]).map(([k, label]): MenuItem => [mark(viewport.elementKind === k, label), () => viewport.setElement(k)]),
        ["押し出し(E)", () => viewport.extrude()], ["編集を終了(Tab)", () => viewport.stopEdit()],
      ] as MenuItem[] : []),
      ...Object.entries(KINDS).map(([value, [label]]): MenuItem => [mark(pickKind === value, label), () => { pickKind = value; }]),
      ...((project.physics ?? "none") === "none" ? [] : [[mark(showColliders, "当たり判定を表示"), () => { showColliders = !showColliders; viewport.setColliders(showColliders); }] as MenuItem]),
      ...(files.some((f) => f.kind === "ui") ? [
        [mark(!overlayId, "UI表示なし"), () => { overlayId = ""; applyOverlay(); }] as MenuItem,
        ...files.filter((f) => f.kind === "ui").map((f): MenuItem => [mark(overlayId === f.id, `UI: ${uiName(f)}を重ねる`), () => { overlayId = f.id; applyOverlay(); }]),
        [mark(gameView, "ゲームカメラで見る"), () => { gameView = !gameView; applyOverlay(); }] as MenuItem,
      ] : []),
    ];
  };
  const inspector = h("aside");

  const panels = () => (current ? open.get(current)?.panels : undefined);
  /** 選択中の色を持つオブジェクトを、まとめて同じ色にする */
  const colorAll = (many: SceneObject[]) => {
    const targets = many.filter((o) => o.type !== "sound" && !o.camera);
    if (!targets.length) return [];
    const ids = new Set(targets.map((o) => o.id));
    const input = h("input", { type: "color", value: targets[0].text?.color ?? targets[0].color });
    input.onchange = () => commit(objects.map((o) => (!ids.has(o.id) ? o
      : o.text ? { ...o, text: { ...o.text, color: input.value } } // テキストは文字色を変える
      : { ...o, color: input.value, ...(o.geometry?.c && { geometry: { v: o.geometry.v, f: o.geometry.f } }) })));
    return [h("label", {}, `色(${targets.length}個まとめて)`, input)];
  };
  /** 全部がテキスト、または全部が音のときに、まとめて変えられる項目 */
  /** 全部に付いているスクリプトを表示し、追加と取り外しを全部に反映する */
  const sharedScripts = (many: SceneObject[]) => {
    const ids = new Set(many.map((o) => o.id));
    const common = (many[0].scripts ?? []).filter((id) => many.every((o) => o.scripts?.includes(id)));
    return attachBox("共通のスクリプト", common, files, (next) => {
      const removed = common.filter((id) => !next.includes(id)), added = next.filter((id) => !common.includes(id));
      commit(objects.map((o) => (ids.has(o.id)
        ? { ...o, scripts: [...new Set([...(o.scripts ?? []).filter((id) => !removed.includes(id)), ...added])] } : o)));
    });
  };
  const typeAll = (many: SceneObject[]) => {
    const ids = new Set(many.map((o) => o.id));
    const each = (change: (o: SceneObject) => Partial<SceneObject>) =>
      commit(objects.map((o) => (ids.has(o.id) ? { ...o, ...change(o) } : o)));
    if (many.every((o) => o.text)) {
      const size = h("input", { type: "number", min: "1", max: "500", placeholder: String(many[0].text!.size) });
      size.onchange = () => {
        if (Number.isFinite(size.valueAsNumber)) each((o) => ({ text: { ...o.text!, size: Math.min(500, Math.max(1, size.valueAsNumber)) } }));
      };
      return [h("label", {}, "フォントサイズ(まとめて)", size)];
    }
    if (!many.every((o) => o.type === "sound")) return [];
    return ([["muted", "ミュート"], ["falloff", "距離減衰"]] as const).map(([key, label]) => {
      const box = h("input", { type: "checkbox", checked: many.every((o) => o[key]) });
      box.onchange = () => each(() => ({ [key]: box.checked }));
      return h("label", { className: "check" }, box, label);
    });
  };
  function renderInspector() {
    const ui = panels();
    if (ui) return inspector.replaceChildren(ui.props);
    const many = chosen();
    const editing = many.length === 1 && many[0].id === colliderId ? many[0] : undefined;
    if (editing) return inspector.replaceChildren(...colliderEditor(editing, (physics) => patch(editing.id, { physics }), () => { colliderId = ""; render(); }));
    colliderId = "";
    if (viewport.editing) return inspector.replaceChildren(h("h3", {}, "ポリゴン編集中"),
      h("p", {}, "面・辺・頂点を選んで、G/R/S やハンドルで変形します。E で押し出します。"), button("編集を終了", viewport.stopEdit));
    if (!many.length) return inspector.replaceChildren(h("p", {}, "オブジェクトを選ぶと、ここで編集できます。"),
      attachBox(`レベル「${level.name}」`, level.scripts ?? [], files, (ids) => setShared("level", ids)),
      attachBox("ゲーム全体", project.globalScripts ?? [], files, (ids) => setShared("global", ids)),
      memoField(`レベル「${level.name}」の制作メモ`, level.memo, (memo) => { level.memo = memo; save(); }),
      memoField("プロジェクトの制作メモ", project.memo, (memo) => { project.memo = memo; save(); }),
      attachBox(`レベル「${level.name}」のUI`, level.ui ?? [], files, (ids) => setUi("level", ids), ["ui"]),
      attachBox("ゲーム全体のUI", project.globalUi ?? [], files, (ids) => setUi("global", ids), ["ui"]));
    const actions = h("div", { className: "row" }, button("複製", duplicate), ...(many.some((o) => o.master) ? [button("解雇", dismiss)] : []), button("削除", remove, "danger"));
    if (many.length > 1) {
      const join = button("1つに結合", merge);
      join.disabled = !mergeable();
      return inspector.replaceChildren(h("h3", {}, `${many.length}個を選択中`),
        h("div", { className: "row" }, button("グループ化", () => setGroup(crypto.randomUUID())), join), craftwork(many), concealBox(many), ...colorAll(many), ...typeAll(many), sharedScripts(many),
        h("div", { className: "row" }, ...(copied ? [button("設定を貼り付け", pasteSettings)] : [])), actions);
    }
    const o = many[0];
    const name = h("input", { value: o.name, maxLength: 60 });
    name.onchange = () => patch(o.id, { name: name.value.trim() || o.name });
    const color = h("input", { type: "color", value: o.color });
    // 色を選んだら、結合で付いた面ごとの色は消して全体をその色にする
    color.onchange = () => patch(o.id, { color: color.value, ...(o.geometry?.c && { geometry: { v: o.geometry.v, f: o.geometry.f } }) });
    const muted = h("input", { type: "checkbox", checked: !!o.muted, onchange: toggleMute });
    const vector = (key: "position" | "rotation" | "scale", label: string) =>
      h("fieldset", {}, h("legend", {}, o.master ? `${label}(master基準)` : label), ...["X", "Y", "Z"].map((axis, i) => {
        const length = key === "position"; // 長さは選んでいる単位で表示・入力する
        const input = h("input", { type: "number", step: key === "rotation" ? "15" : length ? String(toShown(0.1)) : "0.1", value: String(length ? toShown(o[key][i]) : +o[key][i].toFixed(3)) });
        input.onchange = () => {
          let v = input.valueAsNumber;
          if (!Number.isFinite(v)) return render();
          if (length) v = toMeters(v);
          if (key === "scale" && v === 0) v = 0.01;
          const next = [...o[key]] as Vec3;
          next[i] = v;
          patch(o.id, { [key]: next });
        };
        input.disabled = !!o.locked;
        return h("label", {}, axis, length ? h("span", { className: "unit" }, input, unitButton()) : input);
      }));
    const lensFields = (c: NonNullable<SceneObject["camera"]>) => {
      const change = (next: Partial<typeof c>) => patch(o.id, { camera: { ...c, ...next } });
      const field = (key: "fov" | "size", label: string, min: number, max: number) => {
        const length = key === "size";
        const shown = (v: number) => (length ? toShown(v) : v);
        const input = h("input", { type: "number", step: "any", min: String(shown(min)), max: String(shown(max)), value: String(shown(c[key])) });
        input.onchange = () => {
          if (!Number.isFinite(input.valueAsNumber)) return render();
          const v = length ? toMeters(input.valueAsNumber) : input.valueAsNumber;
          change({ [key]: Math.min(max, Math.max(min, v)) });
        };
        return h("label", {}, label, length ? h("span", { className: "unit" }, input, unitButton()) : input);
      };
      const mode = h("select", {}, h("option", { value: "" }, "パースペクティブ"), h("option", { value: "ortho" }, "平行投影"));
      mode.value = c.ortho ? "ortho" : "";
      mode.onchange = () => change({ ortho: mode.value === "ortho" });
      return [h("p", {}, `カメラ番号: ${c.no}`), h("label", {}, "投影", mode),
        c.ortho ? field("size", "映る縦の長さ", 0.1, 1000) : field("fov", "視野角(度)", 1, 179)];
    };
    inspector.replaceChildren(h("label", {}, "名前", name), craftwork([o]), concealBox([o]),
      ...(o.camera ? [vector("position", "位置"), vector("rotation", "回転(度)"), ...lensFields(o.camera)]
        : o.type === "sound" ? [vector("position", "位置"), h("label", { className: "check" }, muted, "ミュート"),
        h("label", { className: "check" }, h("input", { type: "checkbox", checked: !!o.falloff, onchange: toggleFalloff }), "距離減衰")]
        : kindOf(o.type) ? [...kindFields(o, kindOf(o.type)!, (change) => patch(o.id, change), render), vector("position", "位置"), vector("rotation", "回転(度)"), vector("scale", "拡大率"),
          h("label", {}, "色", color), palette(color, o)]
        : o.type === "text" ? [...textFields(o, (change) => patch(o.id, change), render), vector("position", "位置"), vector("rotation", "回転(度)"), vector("scale", "拡大率")]
        : [vector("position", "位置"), vector("rotation", "回転(度)"), vector("scale", "拡大率"), h("label", {}, "色", color), palette(color, o),
          ...(o.type === "model" ? [h("label", { className: "check" },
            h("input", { type: "checkbox", checked: o.lod !== false, onchange: () => patch(o.id, { lod: o.lod === false ? undefined : false }) }),
            "LODを適用する")] : []),
          ...(o.type === "model" || (isShape(o.type) && !o.geometry) ? [h("label", { className: "check" },
            h("input", { type: "checkbox", checked: o.instancing !== false, onchange: () => patch(o.id, { instancing: o.instancing === false ? undefined : false }) }),
            "インスタンシングを適用する")] : []),
          ...(isShape(o.type) ? [faceFields(o, files, (change) => patch(o.id, change))] : [])]),
      ...(o.type === "camera" || o.type === "sound" ? [] : [templateFields(o)]),
      ...((project.physics ?? "none") !== "none" && !o.camera && o.type !== "sound"
        ? [physicsSection(o, (physics) => patch(o.id, { physics }), () => { colliderId = o.id; showColliders = true; render(); })] : []),
      attachBox("スクリプト", o.scripts ?? [], files, (scripts) => patch(o.id, { scripts })),
      memoField("制作メモ", o.memo, (memo) => patch(o.id, { memo })),
      h("div", { className: "row" }, button("設定をコピー", copySettings), ...(copied ? [button("設定を貼り付け", pasteSettings)] : [])), actions);
  }

  /** テンプレートの選択と、その設定 */
  function templateFields(o: SceneObject) {
    const select = h("select", {}, h("option", { value: "" }, "なし"), ...Object.entries(TEMPLATES).map(([id, t]) => h("option", { value: id }, t.label)));
    select.value = o.template?.type ?? "";
    select.onchange = () => patch(o.id, { template: select.value ? createTemplate(select.value) : undefined });
    const template = templateOf(o.template?.type);
    return h("fieldset", { className: "template" }, h("legend", {}, "テンプレート"), h("label", {}, "機能", select),
      ...(template ? dataFields(template.editor ? template.fields.slice(0, 1) : template.fields, o.template!.data, (data) => patch(o.id, { template: { type: o.template!.type, data } }), render) : []),
      ...(template?.editor ? [button("パーティクルを編集", () => openParticle(o.id), "primary")] : []));
  }

  const outliner = createOutliner({
    objects: () => objects,
    selected: () => selected,
    concealed,
    conceal,
    pick: (ids, additive) => pick(ids, additive, true),
    select: (ids) => select(ids),
    menu: (id, x, y) => context(id, x, y),
    groupMenu: (ids, x, y) => { select(ids); objectMenu(x, y); },
    assign: (ids, master) => assign(ids, master),
    folders: () => level.folders ?? [],
    addFolder: (parent) => void addFolder(parent),
    folderMenu: (id, x, y) => popup.open(x, y, [
      ["サブフォルダを作成", () => void addFolder(id)],
      ["名前を変更", () => void renameFolder(id)],
      ["削除(中身は残す)", () => removeFolder(id)],
    ]),
    toFolder: (ids, folder) => {
      // maidはmasterと一緒に表示するので、フォルダに入れるのは解雇してから
      if (ids.some((id) => objects.find((o) => o.id === id)?.master)) assign(ids.filter((id) => objects.find((o) => o.id === id)?.master));
      commit(objects.map((o) => (ids.includes(o.id) ? { ...o, folder } : o)));
    },
    moveFolder: (id, parent) => {
      for (let p = parent; p; p = level.folders?.find((f) => f.id === p)?.parent) if (p === id) return;
      changeFolders((level.folders ?? []).map((f) => (f.id === id ? { ...f, parent } : f)));
    },
  });
  function changeFolders(next: NonNullable<typeof level.folders>) {
    level.folders = next;
    save();
    render();
  }
  async function folderName(title: string, value: string) {
    const input = h("input", { required: true, maxLength: 40, value });
    return (await dialog(title, "決定", h("label", {}, "フォルダ名", input))) ? input.value.trim() : "";
  }
  async function addFolder(parent?: string) {
    const name = await folderName("フォルダを作成", "新しいフォルダ");
    if (name) changeFolders([...(level.folders ?? []), { id: crypto.randomUUID(), name, parent }]);
  }
  async function renameFolder(id: string) {
    const name = await folderName("フォルダ名を変更", level.folders?.find((f) => f.id === id)?.name ?? "");
    if (name) changeFolders((level.folders ?? []).map((f) => (f.id === id ? { ...f, name } : f)));
  }
  /** 中のオブジェクトとフォルダは、1つ上の階層に移す */
  function removeFolder(id: string) {
    const parent = level.folders?.find((f) => f.id === id)?.parent;
    level.folders = (level.folders ?? []).filter((f) => f.id !== id).map((f) => (f.parent === id ? { ...f, parent } : f));
    objects = objects.map((o) => (o.folder === id ? { ...o, folder: parent } : o));
    save();
    render();
  }
  const navTitle = h("div", { className: "nav-title" }, ...ruby("樹形図の設計者(ツリーダイアグラム)"));

  function render() {
    renderLevels();
    manager.render();
    selected = selected.filter((id) => objects.some((o) => o.id === id));
    viewport.sync(objects, selected, files, concealed);
    sounds.sync(objects, files);
    outliner.render();
    applyOverlay();
    viewport.setColliders(showColliders && (project.physics ?? "none") !== "none");
    
    renderInspector();
    syncParticles();
  }

  // タブ: シーンと開いているファイル(コード・素材)
  const tabs = h("div", { className: "tabs" });
  const scenePane = h("div", { className: "pane" }, viewport.element);
  viewport.element.addEventListener("pointermove", (e) => { pointer.x = e.clientX; pointer.y = e.clientY; });
  const codePane = h("div", { className: "pane", hidden: true });
  const main = h("section");
  let workspace: ReturnType<typeof createScenarioWorkspace> | undefined;
  main.dataset.title = "3Dビュー";
  interface View { panels?: { list: HTMLElement; props: HTMLElement }; element: HTMLElement; focus(): void; destroy(): void; hide?(): void; show?(): void; reveal?(place: { line?: number; block?: string }): void; unsaved?(): boolean; update?(): void }
  const open = new Map<string, View>();
  let current: string | undefined;
  const show = (id?: string) => {
    current = id;
    main.dataset.title = id ? "エディタ" : "3Dビュー";
    const inScene = !id || detached.has("scene"); // 別ウィンドウの3Dビューは常に表示
    sounds.setPaused(!inScene);
    if (!inScene) viewport.stopEdit();
    scenePane.hidden = !inScene;
    if (inScene) { applyOverlay(); }
    placeholder.hidden = !!id || !detached.has("scene");
    codePane.hidden = !id;
    for (const [key, view] of open) {
      view.element.hidden = key !== id;
      if (key !== id) view.hide?.();
      else view.show?.();
    }
    renderTabs();
    const ui = panels();
    nav.dataset.title = ui ? "レイヤー" : "";
    ui?.list.classList.add("outliner-pane");
    nav.replaceChildren(...(ui ? [ui.list] : [navTitle, adder, outliner.element]), navSplit, manager.element);
    manager.renderFile();
    renderInspector();
    const sef = files.find((f) => f.id === id)?.kind === "sef";
    workspace?.set(sef ? (open.get(id!) as unknown as ScenarioView) : undefined);
    if (id) open.get(id)!.focus();
  };
  const close = async (id: string, force = false) => {
    if (!force && open.get(id)?.unsaved?.() &&
      !(await confirmDialog("保存していない編集を破棄して閉じても大丈夫か。", h("p", {}, "この画像の編集内容は失われます。")))) return;
    open.get(id)?.destroy();
    open.delete(id);
    show(current === id ? undefined : current);
  };
  const PARTICLE = "particle:";
  const particleOf = (tab: string) => objects.find((o) => o.id === tab.slice(PARTICLE.length) && o.template?.type === "particle");
  const tabName = (id: string) => (id.startsWith(PARTICLE) ? `${particleOf(id)?.name ?? ""} (パーティクル)` : files.find((f) => f.id === id)!.name);
  const openParticle = (objectId: string) => {
    const id = PARTICLE + objectId;
    if (!open.has(id)) {
      const view = createParticleView({ object: () => particleOf(id), files: () => files, change: (template) => patch(objectId, { template }) });
      open.set(id, view);
      codePane.append(view.element);
    }
    show(id);
  };
  /** オブジェクトが消えたタブは閉じ、残りは最新の設定にする */
  const syncParticles = () => {
    let closed = false;
    for (const [id, view] of open) {
      if (!id.startsWith(PARTICLE)) continue;
      if (particleOf(id)) { view.update?.(); continue; }
      view.destroy();
      open.delete(id);
      closed = true;
    }
    if (closed) show(current && open.has(current) ? current : undefined);
    else if ([...open.keys()].some((id) => id.startsWith(PARTICLE))) renderTabs(); // 名前の変更
  };
  function renderTabs() {
    const tab = (label: string, id?: string) => {
      const b = button(label, () => show(id));
      b.ariaPressed = String(current === id);
      return b;
    };
    tabs.replaceChildren(tab("シーン"), ...[...open.keys()].map((id) => {
      const x = button("✕", () => void close(id));
      x.ariaLabel = "タブを閉じる";
      return h("span", {}, tab(tabName(id), id), x);
    }));
  }
  /** 手動コンパイル。同じフォルダの「名前.js」に書き出す */
  const exportJs = async (bp: ProjectFile) => {
    try {
      const { compile } = await import("../bp/compile");
      const code = compile(bp.code ?? "");
      const name = bp.name.replace(/\.bp$/i, "") + ".js";
      const existing = files.find((f) => f.kind === "js" && f.parent === bp.parent && f.name === name);
      if (existing) {
        if (!(await confirmDialog(`「${name}」を上書きしても大丈夫か。`, h("p", {}, "このjsを直接直した内容は失われます。")))) return;
        if (open.has(existing.id)) await close(existing.id, true); // 開いている古い内容で戻さない
        existing.code = code;
      } else {
        files.push({ id: crypto.randomUUID(), name: uniqueName(files, name, bp.parent), kind: "js", parent: bp.parent, code });
      }
      save();
      content.render();
      renderInspector();
      report(`「${name}」に書き出しました`);
    } catch (error) {
      report(`コンパイルできませんでした: ${error}`);
    }
  };
  // Blocklyは大きいので、bpを開くときに読み込む
  const bpView = (f: ProjectFile): View => {
    const element = h("div", { className: "preview bp" }, h("p", { className: "note" }, "読み込み中…"));
    let inner: Omit<View, "element"> | undefined, closed = false;
    let wanted: { block?: string } | undefined; // 読み込み中に頼まれたエラーの場所
    import("../bp/view").then(({ createBpView }) => {
      if (closed) return;
      inner = createBpView(element, f, () => { save(); content.render(); }, () => void exportJs(f), () => ({
        structs: files.filter((x) => x.kind === "struct"),
        sounds: files.filter((x) => mediaType(x) === "audio").map((x) => x.name),
        media: files.filter((x) => mediaType(x) === "image" || mediaType(x) === "video").map((x) => x.name),
        objroids: (project.objroids ?? []).map((t) => t.name),
        objects: [...new Set(objects.map((x) => x.name))],
        levels: project.levels.map((x) => x.name),
        commands: [...new Set([...(project.commands ?? []), ...commandUses(files).map((u) => u.name)])],
      }), () => files);
      if (wanted) inner.reveal?.(wanted);
    }).catch(() => element.replaceChildren(h("p", { className: "note" }, "読み込めませんでした。ページを再読み込みしてください。")));
    return {
      element,
      reveal: (place) => { if (inner) inner.reveal?.(place); else wanted = place; },
      focus: () => inner?.focus(),
      hide: () => inner?.hide?.(),
      destroy() { closed = true; inner?.destroy(); element.remove(); },
    };
  };
  // 3Dファイルの読み込み処理は大きいので、開くときに読み込む
  const modelView = (f: ProjectFile): View => {
    const element = h("div", { className: "preview" }, h("p", { className: "note" }, "読み込み中…"));
    let inner: View | undefined, closed = false;
    import("./modelview").then(({ createModelView }) => {
      if (closed) return;
      inner = createModelView(f, files.filter((x) => x.parent === f.parent && x !== f));
      element.replaceChildren(inner.element);
    }).catch(() => element.replaceChildren(h("p", { className: "note" }, "読み込めませんでした。ページを再読み込みしてください。")));
    return {
      element,
      // 中の描画はelementのhiddenを見て止める
      focus: () => inner?.focus(),
      hide: () => { if (inner) inner.element.hidden = true; },
      show: () => { if (inner) inner.element.hidden = false; },
      destroy() { closed = true; inner?.destroy(); element.remove(); },
    };
  };
  const assets: AssetContext = {
    project,
    jump(ref) {
      if (ref.fileId) return void openFile(files.find((f) => f.id === ref.fileId)!);
      const next = project.levels.find((l) => l.id === ref.levelId);
      if (next && next !== level) openLevel(next);
      show();
      select(ref.objectId ? [ref.objectId] : []);
    },
    open: (f) => openFile(f),
    async replace(from, to) {
      if (!(await confirmDialog(`「${from.name}」の参照を「${to.name}」に置き換えても大丈夫か。`, h("p", {}, "全レベルとUIが対象です。")))) return;
      level.objects = objects;
      const { count, changedFiles } = replaceAsset(project, from.id, to.id);
      for (const id of changedFiles) if (open.has(id)) await close(id, true); // 開いている古い内容で戻さない
      objects = cleanMasters(level.objects.filter(isSceneObject));
      save();
      render();
      report(`${count}か所を置き換えました`);
    },
  };
  const inspectAssets = () => { level.objects = objects; showAssetCheck(assets); };
  const content = createContent({
    files: () => files, usage,
    relinked: (f) => void (open.has(f.id) && close(f.id, true).then(() => openFile(f))),
    inspect: (f) => { level.objects = objects; showUsage(f, assets); },
    save: () => { save(); renderTabs(); render(); },
    travel: (redo) => travel(redo),
    place: (f: ProjectFile) => void place(f.id),
    removed: () => {
      // 1つずつ閉じると、残りの消えたタブを描こうとして失敗するので、まとめて外す
      const gone = [...open.keys()].filter((id) => !id.startsWith(PARTICLE) && !files.some((f) => f.id === id));
      for (const id of gone) {
        open.get(id)!.destroy();
        open.delete(id);
      }
      if (gone.length) show(current && gone.includes(current) ? undefined : current);
      save();
      render();
    },
    open: (f) => openFile(f),
    jump: (place) => {
      const f = files.find((x) => x.id === place.file);
      if (!f) return;
      openFile(f);
      open.get(f.id)?.reveal?.(place);
    },
  });
  const openFile = (f: ProjectFile) => {
    const media = mediaType(f);
    if (f.kind !== "js" && f.kind !== "bp" && f.kind !== "struct" && f.kind !== "ui" && f.kind !== "sef" && !(media && f.data !== undefined)) return;
    if (!open.has(f.id)) {
      const changed = () => { save(); content.render(); };
      const view: View = f.kind === "bp" ? bpView(f)
        : f.kind === "ui" ? createUiView(f, { files: () => files, screen: () => project.screen, save: () => save() })
        : f.kind === "sef" ? createScenarioView(f, () => files, () => save())
        : f.kind === "struct" ? createStructView(f, () => files, changed)
        : media === "text" ? createTextView(f, changed)
        : media === "model" ? modelView(f)
        : media ? createPreview(f, media, {
        lrc: () => files.find((x) => x.id === f.lrc)?.data,
        overwrite: (data) => { f.data = data; save(); content.render(); },
        copy: (data, name) => {
          const copy = { ...f, id: crypto.randomUUID(), name: uniqueName(files, name, f.parent), data };
          files.push(copy);
          save();
          content.render();
          return copy.name;
        },
      }) : createCodeView(f.code ?? "", (code) => { f.code = code; unsaved(); }, changed);
      open.set(f.id, view);
      codePane.append(view.element);
    }
    show(f.id);
  };
  const abort = new AbortController();
  const TYPE_NAMES: Record<string, string> = { ...SHAPES, mesh: "結合した図形", image: "画像", sound: "音", model: "3Dモデル", camera: "カメラ", text: "テキスト",
    ...Object.fromEntries(Object.entries(OBJECT_KINDS).map(([id, kind]) => [id, kind.label])) };
  const commands = (): [string, () => void][] => [
    ...menus.flatMap(([title, items]) => items().flatMap(([label, run]): [string, () => void][] =>
      run && run !== search ? [[`${title} > ${label}`, run]] : [])),
    ...playItems.map(([label, run]): [string, () => void] => [`再生 > ${label}`, run]),
    ...Object.entries(SHAPES).map(([type, label]): [string, () => void] => [`追加 > ${label}`, () => { show(); add(type as Shape); }]),
    ["追加 > カメラ", () => { show(); addCamera(); }],
    ["追加 > テキスト", () => { show(); addText(); }],
    ...Object.entries(TEMPLATES).map(([id, t]): [string, () => void] => [`追加 > テンプレート > ${t.label}`, () => { show(); addTemplate(id); }]),
    ...Object.entries(OBJECT_KINDS).map(([id, kind]): [string, () => void] => [`追加 > ${kind.label}`, () => { show(); addKind(id); }]),
    ["レベル > 追加", () => void addLevel()],
    ...project.levels.filter((l) => l !== level).map((l): [string, () => void] => [`レベル > 「${l.name}」を開く`, () => { openLevel(l); show(); }]),
    ...(selected.length ? [["選択中を一時的に非表示", () => conceal(selected, true)], ["選択中の設定をコピー", copySettings]] as [string, () => void][] : []),
    ...(selected.length && copied ? [["設定を貼り付け", pasteSettings]] as [string, () => void][] : []),
  ];
  const search = (): void => openSearch([
    ...files.filter((f) => f.kind !== "folder").map((f) => ({ label: f.name, kind: "ファイル", run: () => openFile(f) })),
    ...objects.map((o) => ({ label: o.name, kind: `オブジェクト・${TYPE_NAMES[o.type]}`, run: () => { show(); select([o.id]); } })),
    ...commands().map(([label, run]) => ({ label, kind: "コマンド", run })),
  ]);
  // 入力中やコードエディタ内でも開けるように、先に受け取る
  listenAll("keydown", (e) => {
    if (shortcutOf(e) !== "search") return;
    e.preventDefault(); // ブラウザの印刷を出さない
    if (!(e.target as HTMLElement).ownerDocument.querySelector("dialog[open]")) search();
  }, { capture: true, signal: abort.signal });
  listenAll("keydown", (e) => {
    const t = e.target as HTMLElement;
    const action = shortcutOf(e);
    // Shift+A: 3Dビューで追加メニュー(カメラ移動中は左移動のまま)
    if (e.code === "KeyA" && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !current && !viewport.editing && !viewport.element.classList.contains("active")
      && !t.matches("input, textarea, select") && !t.closest(".cm-editor, .injectionDiv, .content") && !t.ownerDocument.querySelector("dialog[open]")) {
      e.preventDefault();
      const r = viewport.element.getBoundingClientRect();
      objectMenuAdd.open(pointer.x || r.left + r.width / 2, pointer.y || r.top + r.height / 2);
      return;
    }
    if (t.closest(".cm-editor") || t.ownerDocument.querySelector("dialog[open]")) return;
    // 文字の入力中は、入力欄の元に戻すに任せる(チェックボックスや選択欄では全体を戻す)
    if (t.matches("textarea, input:not([type=checkbox], [type=radio], [type=color], [type=range])")) return;
    if (action === "undo" || action === "redo") {
      // UIエディタとブロックエディタは、自分の元に戻すを使う
      const kind = files.find((f) => f.id === current)?.kind;
      if (e.defaultPrevented || kind === "ui" || t.closest(".injectionDiv, .blocklyWidgetDiv, .blocklyDropDownDiv, .bp-stage")) return;
      e.preventDefault();
      return travel(action === "redo");
    }
    // ファイルのタブを開いているウィンドウでは、オブジェクトを操作しない
    if (current && (e.view === window || !detached.has("scene"))) return;
    if (t.matches("input, select")) return;
    // ポリゴン編集中はオブジェクトの複製・削除をしない
    if (viewport.editing && (action === "delete" || action === "duplicate")) return e.preventDefault();
    if (action === "duplicate") duplicate();
    else if (action === "selectAll" && !viewport.editing) select(objects.map((o) => o.id).filter(pickable));
    else if (action === "delete") remove();
    else return;
    e.preventDefault();
  }, { signal: abort.signal });

  const navSplit = createRowSplitter(manager.element);
  const nav = h("nav", { className: "tree" }, navTitle, adder, outliner.element, navSplit, manager.element);
  const shown = (label: string, el: HTMLElement, key: PanelKey): [string, (() => void)?] =>
    [`${el.hidden ? "　" : "✓"} ${label}`, detached.has(key) ? undefined : () => { el.hidden = !el.hidden; element.classList.toggle(`no-${key}`, el.hidden); }];
  // パネルを別ウィンドウに分ける
  type PanelKey = "scene" | "nav" | "aside" | "content";
  const PANELS: Record<PanelKey, string> = { scene: "3Dビュー", nav: "樹形図の設計者(ツリーダイアグラム)", aside: "インスペクタ", content: "コンテンツ" };
  const detached = new Map<PanelKey, { win: Window; restore(): void }>();
  const placeholder = h("div", { className: "pane detached-note", hidden: true },
    h("p", {}, "3Dビューは別ウィンドウで表示中です。"), button("ここに戻す", () => dock("scene")));
  const dock = (key: PanelKey) => {
    const entry = detached.get(key);
    if (!entry) return;
    detached.delete(key);
    entry.restore();
    closeWindow(entry.win);
  };
  const detach = (key: PanelKey) => {
    const panel = { scene: scenePane, nav, aside: inspector, content: content.element }[key];
    if (key === "scene") show();
    else panel.hidden = false;
    const win = openWindow(`${PANELS[key]} - ${project.name}`, Math.max(panel.offsetWidth, 360), Math.max(panel.offsetHeight, 320));
    if (!win) return report("別ウィンドウを開けませんでした。ポップアップを許可してください。");
    const mark = document.createComment(key);
    panel.replaceWith(mark);
    const holder = h("div", { className: "editor detached" }, panel);
    win.document.body.append(holder);
    if (key !== "scene") element.classList.add(`no-${key}`);
    detached.set(key, {
      win,
      restore() {
        mark.replaceWith(panel);
        if (key === "scene") { placeholder.hidden = true; show(current); viewport.restart(); }
        else element.classList.remove(`no-${key}`);
      },
    });
    win.addEventListener("pagehide", () => dock(key));
    if (key === "scene") { show(current); viewport.restart(); }
  };
  const dockAll = () => [...detached.keys()].forEach(dock);
  addEventListener("pagehide", dockAll, { signal: abort.signal });
  const windowItem = (key: PanelKey): [string, () => void] =>
    detached.has(key) ? [`${PANELS[key]}を元に戻す`, () => dock(key)] : [`${PANELS[key]}を別ウィンドウに`, () => detach(key)];

  const showGuide = () => {
    let count = 0, places = "", scripts = 0;
    const where = () => JSON.stringify(objects.map((o) => o.position));
    const scriptCount = () => files.filter((f) => f.kind === "js" || f.kind === "bp").length;
    const steps: GuideStep[] = [
      { title: "オブジェクトを置く", text: "左の「＋ 追加」から、好きな図形を1つ追加してください。",
        begin: () => (count = objects.length), done: () => objects.length > count },
      { title: "動かす", text: "3Dビューでオブジェクトを選び、矢印のハンドルをドラッグして動かしてください。",
        begin: () => (places = where()), done: () => where() !== places },
      { title: "処理を作る", text: "下の「コンテンツ」の＋から、js か bp のファイルを作ってください。",
        begin: () => (scripts = scriptCount()), done: () => scriptCount() > scripts },
      { title: "再生する", text: "右上の「▶ 再生」を押して、ゲームを動かしてください。", done: () => playedInGuide },
    ];
    playedInGuide = false;
    startGuide(steps, abort.signal);
  };
  let playedInGuide = false;

  const useUnit = (unit: LengthUnit) => { setLengthUnit(unit); render(); };
  /** 単位の表示。押すとmとcmが切り替わる */
  function unitButton() {
    const b = button(unitMark(), () => useUnit(lengthUnit() === "m" ? "cm" : "m"), "unit-switch");
    b.title = "クリックで m と cm を切り替え";
    b.ariaLabel = `長さの単位: ${lengthUnit()}`;
    return b;
  }

  const help = () => dialog("操作一覧", "閉じる", ...[
    "1: カメラ操作 / 2: オブジェクト操作",
    "ドラッグで四角選択 / Shift+クリックで複数選択 / 右クリックでメニュー",
    "ポリゴン編集: 3 頂点 / 4 辺 / 5 面 / E 押し出し / Tab・Esc 終了",
    "G 移動 / R 回転 / S 拡大縮小 → X・Y・Zで軸(Yが上) → 数値(-可)",
    "クリック・Enterで確定 / Esc・右クリックで取消",
    "カメラ: ホイール押し込みドラッグで回転、Shift併用で移動",
    `${shortcutLabel("search")} 検索・コマンド(名前や種類で絞り込み)`,
    `${shortcutLabel("undo")} MANDAM / ${shortcutLabel("redo")} キング・クリムゾン / ${shortcutLabel("duplicate")} 複製 / ${shortcutLabel("delete")} 削除`,
  ].map((t) => h("p", {}, t)));
  const displaySettings = async () => {
    const view = h("select", {}, h("option", { value: "below" }, "アイコンの下に名前"),
      h("option", { value: "beside" }, "アイコンの横に名前"));
    view.value = loadTileView();
    if (await dialog("表示設定", "保存", h("label", {}, "コンテンツウィンドウの表示", view))) content.setView(view.value as TileView);
  };
  /** 幻想殺し: 画面に出ているチェックボックスをすべてOFFにする */
  const imagineBreaker = async () => {
    if (!(await confirmDialog("表示中のチェックボックスをすべてOFFにしても大丈夫か。"))) return;
    // 1つ外すと画面が作り直されることがあるので、毎回探し直す
    for (let i = 0; i < 500; i++) {
      const box = allDocuments().flatMap((d) => [...d.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:checked')])
        .find((x) => x.checkVisibility());
      if (!box) break;
      box.click();
    }
  };
  const currentLayout = (): Layout => ({
    hidden: { nav: !!nav.hidden, aside: !!inspector.hidden, content: !!content.element.hidden },
    swap: element.classList.contains("swap"), sizes: splitters.get(),
  });
  const applyLayout = (layout: Layout) => {
    dockAll(); // 別ウィンドウのパネルは戻してから並べる
    for (const [key, panel] of [["nav", nav], ["aside", inspector], ["content", content.element]] as const) {
      panel.hidden = !!layout.hidden[key];
      element.classList.toggle(`no-${key}`, panel.hidden);
    }
    element.classList.toggle("swap", !!layout.swap);
    splitters.set(layout.sizes);
  };
  const menus: Parameters<typeof createMenubar>[0] = [
    ["ファイル", () => [[project.name], ["ホームへ戻る", () => { location.hash = ""; }]]],
    ["シーン", sceneItems],
    ["UIエディタ", () => (current ? (open.get(current) as { commands?: () => MenuItem[] } | undefined)?.commands?.() : undefined) ?? [["uiファイルを開くと使えます"]]],
    ["編集", () => [["バックアップから復元", () => void restoreDialog(project.id).catch(() => report("復元できませんでした"))], ["検索・コマンド", search], ["アセットの確認(未使用・参照切れ)", inspectAssets], ["お気に入り", favorites], ["一時退避スペース", stashSpace], ["人造物体の一覧", objroidList], ["非表示をすべて解除", concealed.size ? revealAll : undefined], ["幻想殺し(イマジンブレイカー)", () => void imagineBreaker()], ["MANDAM", () => travel(false)], ["キング・クリムゾン", () => travel(true)], ["操作履歴", showHistory],
      ["複製", selected.length && !viewport.editing ? duplicate : undefined], ["削除", selected.length && !viewport.editing ? remove : undefined]]],
    ["常識改変", () => [["常識改変を開く", async () => { if (await updateProjectSettings(project)) { document.title = project.name; save(); } }]]],
    ["UI", () => [["新しいUIファイル", () => { content.element.hidden = false; element.classList.remove("no-content"); content.createUi(); }]]],
    ["ウィンドウレイアウト", () => [shown("樹形図の設計者(ツリーダイアグラム)", nav, "nav"), shown("インスペクタ", inspector, "aside"),
      shown("コンテンツ", content.element, "content"),
      ...(Object.keys(PANELS) as PanelKey[]).map(windowItem),
      ["左右を入れ替える", () => element.classList.toggle("swap")],
      [`${menubar.classList.contains("compact") ? "✓" : "　"} メニューを☰にまとめる`, () => setCompact(menubar, !menubar.classList.contains("compact"))],
      ...workspaceItems(currentLayout, applyLayout, report),
      ["初期状態に戻す", () => { dockAll(); nav.hidden = inspector.hidden = content.element.hidden = false; element.className = "editor"; splitters.reset(); }]]],
    ["環境設定", () => [["表示設定", () => void displaySettings()], ["LOD設定", () => void lodDialog(project)], ["インスタンシング設定", () => void instancingDialog(project)], ["画質の自動調整", () => void qualityDialog(project)], ...(["m", "cm"] as const).map((unit): MenuItem => [`${lengthUnit() === unit ? "✓" : "　"} 長さの単位: ${unit}`, () => useUnit(unit)]), ["コード表示", () => void codeStyleSettings()], ["キー設定", viewport.openKeySettings], ["ショートカット設定", () => void shortcutSettings(report)], ["操作一覧", () => void help()], ["はじめてガイド", showGuide], ["演出", () => void effectSettings()],
      [`${getSource() === "browser" ? "✓" : "　"} ブラウザから読み込む`, () => setSource("browser")],
      [`${getSource() === "folder" ? "✓" : "　"} フォルダから読み込む`, supported ? () => { setSource("folder"); report("次に開くときからフォルダを読み込みます"); } : undefined],
      ["保存先フォルダを選ぶ", supported ? folderAction(chooseFolder) : undefined],
      ["フォルダへの保存を許可", supported ? folderAction(allowFolder) : undefined],
      ["フォルダへの保存をやめる", supported ? () => void clearFolder().then(() => report("フォルダへの保存を解除しました")) : undefined]]],
  ];
  const menubar = createMenubar(menus, abort.signal);
  if (!guideSeen()) queueMicrotask(showGuide);
  const playItems: [string, () => void][] = [
    ["編集中のレベルから再生", () => void startPlay()],
    ["開始レベルから再生(本番と同じ)", () => void startPlay(true)],
    ["ログを開いて再生", () => void startPlay(false, true)],
    ["全画面で再生", () => void startPlay(false, false, true)],
    ...([["スマホ縦", 390, 844], ["スマホ横", 844, 390], ["タブレット", 1024, 768], ["PC", 1920, 1080]] as const).map(([label, width, height]): [string, () => void] =>
      [`${label}の画面で再生(${width}×${height})`, () => void startPlay(false, false, false, { width, height })]),
  ];
  const playMenu = button("▾", () => {
    const r = playMenu.getBoundingClientRect();
    popup.open(r.left, r.bottom + 2, playItems);
  }, "primary");
  playMenu.ariaLabel = "再生方法を選ぶ";
  menubar.append(status, saveState, h("span", { className: "play-split" }, button("▶ 再生", () => void startPlay(), "primary"), playMenu));
  main.append(tabs, scenePane, placeholder, codePane);
  const element = h("div", { className: "editor" }, popup.element, menubar,
    nav, main, inspector, content.element);
  const splitters = createSplitters(element, { nav, aside: inspector, content: content.element });
  let overlayBefore = overlayId;
  workspace = createScenarioWorkspace({
    root: element,
    scene: scenePane,
    content: content.element,
    restore: () => {
      if (!detached.has("scene")) main.insertBefore(scenePane, placeholder);
      element.insertBefore(content.element, inspector.nextSibling);
      scenePane.hidden = !!current && !detached.has("scene");
      overlayId = overlayBefore;
      applyOverlay();
    },
    uiFiles: () => files.filter((f) => f.kind === "ui"),
    enter: () => { overlayBefore = overlayId; },
    sceneDetached: () => detached.has("scene"),
    overlay: (id) => {
      overlayId = id;
      applyOverlay();
    },
    uiEditor: async (file) => {
      // 同じファイルをタブでも開いていると上書きし合うので、先に閉じる
      if (open.has(file.id)) { open.get(file.id)!.destroy(); open.delete(file.id); renderTabs(); }
      return createUiView(file, { files: () => files, screen: () => project.screen, save: () => save() });
    },
  });
  render();
  content.render();
  renderTabs();

  return { element, unsaved: () => [...open.values()].some((v) => v.unsaved?.()), dispose() { stopPlay?.(); flushBackup(); dockAll(); abort.abort();
      objectMenuAdd.dispose(); open.forEach((v) => v.destroy()); content.dispose(); popup.dispose(); sounds.dispose(); viewport.dispose(); } };
}
