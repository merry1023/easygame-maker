// UIの編集タブ。部品の一覧はオブジェクト一覧の場所、設定はインスペクタの場所に出す
import { byGenre, createItemMenu } from "./addgenres";
import { timeFx } from "./timefx";
import { mediaType, type ProjectFile } from "../core/files";
import { messageArea, ACTIONS, centerOf, containerOf, cornersOf, descendants, newLayer, newNode, NODE_TYPES, parseUi, raise, STICK_MODES, TOUCH_KEYS, uiName, VALUE_TYPES,
  type Layer, type NodeType, type Size, type UiDoc, type UiNode } from "../core/ui";
import { renderLayer } from "../runtime/ui";
import { button, createPopup, dialog, h } from "./dom";
import { listenAll } from "./windows";

let clipboard: UiNode[] = [];
type Point = { x: number; y: number };

export function createUiView(file: ProjectFile, o: { files(): ProjectFile[]; screen(): Size; save(): void }) {
  const stage = h("div", { className: "stage ui-stage", tabIndex: 0 });
  const bar = h("div", { className: "ui-status" });
  const element = h("div", { className: "preview" }, bar, stage);
  const list = h("div", { className: "ui-list" });
  const props = h("div", { className: "ui-props" });
  let doc: UiDoc;
  try {
    doc = parseUi(file.code);
  } catch {
    stage.append(h("p", { className: "note" }, "このUIファイルは読み込めませんでした(内容は変更しません)。"));
    return { element, panels: { list, props }, focus() {}, destroy: () => element.remove() };
  }

  let layerId = doc.layers[doc.layers.length - 1].id;
  let selected: string[] = [];
  const past: string[] = [], future: string[] = [];
  let message = "";
  const layer = () => doc.layers.find((l) => l.id === layerId) ?? doc.layers[0];
  const chosen = () => layer().nodes.filter((n) => selected.includes(n.id));
  /** 親も選ばれている子は、親と一緒に動くので除く */
  const movable = () => chosen().filter((n) => {
    for (let p = n.parent; p; p = layer().nodes.find((x) => x.id === p)?.parent) if (selected.includes(p)) return false;
    return true;
  });

  const persist = () => {
    file.code = JSON.stringify(doc);
    o.save();
  };
  const record = (state = JSON.stringify(doc)) => {
    past.push(state);
    if (past.length > 100) past.shift();
    future.length = 0;
  };
  const commit = (change: () => void) => { record(); change(); persist(); render(); };
  const travel = (from: string[], to: string[]) => {
    const state = from.pop();
    if (!state) return;
    timeFx(from === past ? "undo" : "redo");
    to.push(JSON.stringify(doc));
    doc = JSON.parse(state);
    persist();
    render();
  };

  /** レイヤーの部品を書き換える(重なってもよい) */
  const attempt = (changes: Map<string, Partial<UiNode>>) => {
    for (const n of layer().nodes) Object.assign(n, changes.get(n.id));
  };
  /** moveは位置を動かす操作。動かしたものを手前にする */
  const edit = (changes: Map<string, Partial<UiNode>>, move = false) => commit(() => {
    attempt(changes);
    if (move) raise(layer(), new Set(changes.keys()));
    message = "";
  });

  // 画面の表示
  let scale = 0.5;
  const canvas = h("div", { className: "ui-canvas" });
  const marks = h("div", { className: "ui-marks" });
  const marquee = h("div", { className: "marquee", hidden: true });
  stage.append(canvas, marks, marquee);
  const popup = createPopup();
  element.append(popup.element);
  const offset = () => {
    const s = o.screen();
    return { x: (stage.clientWidth - s.width * scale) / 2, y: (stage.clientHeight - s.height * scale) / 2 };
  };
  /** 画面上の座標(ステージ基準)での部品の四隅 */
  const stageCorners = (l: Layer, n: UiNode): Point[] => {
    let points = cornersOf(n, containerOf(l, n, o.screen()));
    for (let p = l.nodes.find((x) => x.id === n.parent); p; p = l.nodes.find((x) => x.id === p!.parent)) {
      const c = centerOf(p, containerOf(l, p, o.screen())), a = (p.rot * Math.PI) / 180;
      points = points.map((q) => {
        const x = q.x - p!.w / 2, y = q.y - p!.h / 2;
        return { x: c.x + x * Math.cos(a) - y * Math.sin(a), y: c.y + x * Math.sin(a) + y * Math.cos(a) };
      });
    }
    const at = offset();
    return points.map((q) => ({ x: at.x + q.x * scale, y: at.y + q.y * scale }));
  };

  function draw() {
    const s = o.screen();
    if (!stage.clientWidth) return;
    scale = Math.max(0.05, Math.min((stage.clientWidth - 32) / s.width, (stage.clientHeight - 32) / s.height));
    const at = offset();
    Object.assign(canvas.style, { left: `${at.x}px`, top: `${at.y}px`, width: `${s.width}px`, height: `${s.height}px`, transform: `scale(${scale})` });
    // 動かしている間は、レイヤーに関係なく最前面に描く
    const moving = op?.moved ? new Set(op.nodes.map((n) => n.id)) : undefined;
    canvas.replaceChildren(...doc.layers.filter((l) => !l.hidden || l.id === layerId).map((l) => renderLayer(l, s, o.files(), (n, box) => {
      if (moving && l.id === layerId && moving.has(n.id)) box.style.visibility = "hidden";
    })));
    if (!moving) return drawMarks();
    const all = descendants(layer(), new Set(moving));
    const path = new Set(all);
    for (const id of moving) for (let p = layer().nodes.find((n) => n.id === id)?.parent; p; p = layer().nodes.find((n) => n.id === p)?.parent) path.add(p);
    canvas.append(renderLayer({ ...layer(), nodes: layer().nodes.filter((n) => path.has(n.id)) }, s, o.files(), (n, box) => {
      // 親は位置を合わせるためだけに置き、見せない
      if (!all.has(n.id)) for (const part of box.children) (part as HTMLElement).style.visibility = "hidden";
    }));
    drawMarks();
  }
  function drawMarks() {
    marks.replaceChildren(...chosen().map((n) => {
      const [a, b, c, d] = stageCorners(layer(), n);
      const outline = h("div", { className: "ui-outline" });
      Object.assign(outline.style, {
        left: `${a.x}px`, top: `${a.y}px`, width: `${Math.hypot(b.x - a.x, b.y - a.y)}px`, height: `${Math.hypot(d.x - a.x, d.y - a.y)}px`,
        transform: `rotate(${Math.atan2(b.y - a.y, b.x - a.x)}rad)`,
      });
      if (selected.length > 1) return outline;
      const handle = h("div", { className: "ui-handle", title: "ドラッグで大きさを変更" });
      handle.style.left = `${c.x}px`;
      handle.style.top = `${c.y}px`;
      handle.onpointerdown = (e) => start(e, "resize");
      const group = h("div", {}, outline, handle);
      return group;
    }));
  }

  // 移動・拡大縮小・回転(G・S・Rとドラッグ)
  interface Op { kind: "g" | "s" | "r" | "resize"; from: Point; before: string; nodes: UiNode[]; axis?: "x" | "y"; typed: string; drag: boolean; moved: boolean }
  let op: Op | undefined;
  let cancelled = false;
  let mouse: Point = { x: 0, y: 0 };
  const local = (e: { clientX: number; clientY: number }) => {
    const r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  function begin(kind: Op["kind"], drag: boolean) {
    const nodes = movable();
    if (!nodes.length) return;
    op = { kind, from: mouse, before: JSON.stringify(doc), nodes: structuredClone(nodes), typed: "", drag, moved: false };
    status();
  }
  function start(e: PointerEvent, kind: Op["kind"]) {
    e.preventDefault();
    e.stopPropagation();
    stage.focus();
    stage.setPointerCapture(e.pointerId);
    mouse = local(e);
    begin(kind, true);
  }
  function apply(snap: boolean) {
    if (!op) return;
    const { kind, from, nodes, axis } = op;
    const n = Number.parseFloat(op.typed);
    const number = Number.isFinite(n) ? n : undefined;
    const dx = axis === "y" ? 0 : (mouse.x - from.x) / scale, dy = axis === "x" ? 0 : (mouse.y - from.y) / scale;
    const first = nodes[0], container = containerOf(layer(), first, o.screen());
    const center = stageCorners(JSON.parse(op.before).layers.find((l: Layer) => l.id === layerId), first);
    const pivot = { x: (center[0].x + center[2].x) / 2, y: (center[0].y + center[2].y) / 2 };
    const change = (node: UiNode): Partial<UiNode> => {
      if (kind === "g") {
        let x = Math.round(node.x + (number !== undefined && axis === "x" ? number : number !== undefined && axis === "y" ? 0 : dx));
        let y = Math.round(node.y + (number !== undefined && axis === "y" ? number : number !== undefined && axis === "x" ? 0 : dy));
        if (snap && number === undefined && nodes.length === 1) {
          // 親(画面)の端と中央に吸着
          const c = centerOf({ ...node, x, y }, container), near = 8 / scale;
          for (const goal of [node.w / 2, container.width / 2, container.width - node.w / 2]) if (axis !== "y" && Math.abs(c.x - goal) < near) x += goal - c.x;
          for (const goal of [node.h / 2, container.height / 2, container.height - node.h / 2]) if (axis !== "x" && Math.abs(c.y - goal) < near) y += goal - c.y;
        }
        return { x, y };
      }
      if (kind === "r") {
        const angle = (p: Point) => (Math.atan2(p.y - pivot.y, p.x - pivot.x) * 180) / Math.PI;
        let turn = number ?? angle(mouse) - angle(from);
        if (number === undefined && snap) turn = Math.round((node.rot + turn) / 5) * 5 - node.rot;
        return { rot: Math.round(node.rot + turn) };
      }
      const size = (value: number) => Math.max(4, Math.round(value));
      if (kind === "resize") {
        // 左上を動かさずに右下を引く
        const a = (-node.rot * Math.PI) / 180, mx = (mouse.x - from.x) / scale, my = (mouse.y - from.y) / scale;
        const w = size(node.w + mx * Math.cos(a) - my * Math.sin(a)), ht = size(node.h + mx * Math.sin(a) + my * Math.cos(a));
        const gw = w - node.w, gh = ht - node.h, b = -a;
        return { w, h: ht, x: node.x + (gw * Math.cos(b) - gh * Math.sin(b)) / 2, y: node.y + (gw * Math.sin(b) + gh * Math.cos(b)) / 2 };
      }
      const distance = (p: Point) => Math.hypot(p.x - pivot.x, p.y - pivot.y);
      const factor = number ?? distance(mouse) / Math.max(distance(from), 1);
      return { w: size(node.w * (axis === "y" ? 1 : factor)), h: size(node.h * (axis === "x" ? 1 : factor)) };
    };
    attempt(new Map(nodes.map((x) => [x.id, change(x)])));
    op.moved = true;
    draw();
    status();
  }
  function finish(ok: boolean) {
    if (!op) return;
    const { before, moved, nodes } = op;
    op = undefined;
    if (!ok) doc = JSON.parse(before);
    else if (moved && JSON.stringify(doc) !== before) { raise(layer(), new Set(nodes.map((n) => n.id))); record(before); persist(); }
    render();
  }

  stage.onpointerdown = (e) => {
    cancelled = !!op && e.button === 2;
    if (op && !op.drag) { e.preventDefault(); return finish(e.button === 0); }
    if (e.button !== 0) return;
    stage.focus();
    mouse = local(e);
    // 選択中のレイヤーの、手前の部品から調べる
    const hit = hitAt(mouse);
    if (hit) {
      if (e.shiftKey || e.ctrlKey || e.metaKey) selected = selected.includes(hit.id) ? selected.filter((id) => id !== hit.id) : [...selected, hit.id];
      else if (!selected.includes(hit.id)) selected = [hit.id];
      render();
      if (!(e.shiftKey || e.ctrlKey || e.metaKey)) start(e, "g");
    } else {
      if (!(e.shiftKey || e.ctrlKey || e.metaKey)) selected = [];
      render();
      stage.setPointerCapture(e.pointerId);
      const from = mouse;
      const move = (ev: PointerEvent) => {
        const p = local(ev);
        marquee.hidden = false;
        Object.assign(marquee.style, { left: `${Math.min(p.x, from.x)}px`, top: `${Math.min(p.y, from.y)}px`, width: `${Math.abs(p.x - from.x)}px`, height: `${Math.abs(p.y - from.y)}px` });
      };
      const up = (ev: Event) => {
        stage.removeEventListener("pointermove", move);
        stage.removeEventListener("lostpointercapture", up);
        if (marquee.hidden) return;
        marquee.hidden = true;
        const p = local(ev as PointerEvent);
        const inside = layer().nodes.filter((n) => stageCorners(layer(), n).every((q) =>
          q.x >= Math.min(p.x, from.x) && q.x <= Math.max(p.x, from.x) && q.y >= Math.min(p.y, from.y) && q.y <= Math.max(p.y, from.y)));
        selected = [...new Set([...selected, ...inside.map((n) => n.id)])];
        render();
      };
      stage.addEventListener("pointermove", move);
      stage.addEventListener("lostpointercapture", up);
    }
  };
  const painted = (parent?: string): UiNode[] => layer().nodes.filter((n) => n.parent === parent).flatMap((n) => [n, ...painted(n.id)]);
  const hitAt = (p: Point) => painted().reverse().find((n) => contains(stageCorners(layer(), n), p));
  const contains = (poly: Point[], p: Point) => {
    const sides = poly.map((a, i) => { const b = poly[(i + 1) % 4]; return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x); });
    return sides.every((s) => s >= 0) || sides.every((s) => s <= 0);
  };
  stage.onpointermove = (e) => {
    mouse = local(e);
    if (op && (!op.drag || Math.hypot(mouse.x - op.from.x, mouse.y - op.from.y) > 3 || op.moved)) apply(!e.ctrlKey);
  };
  stage.onpointerup = () => { if (op?.drag) finish(true); };
  stage.oncontextmenu = (e) => {
    e.preventDefault();
    if (op) return finish(false);
    // キーで操作中の右クリックは、取り消すだけでメニューを出さない
    if (cancelled) { cancelled = false; return; }
    mouse = local(e);
    const hit = hitAt(mouse);
    if (hit) {
      if (!selected.includes(hit.id)) selected = [hit.id];
      render();
      nodeMenu(e.clientX, e.clientY);
    } else canvasMenu(e.clientX, e.clientY, mouse);
  };

  // 操作
  const uniqueNodeName = (base: string) => {
    const names = new Set(doc.layers.flatMap((l) => l.nodes.map((n) => n.name)));
    let name = base;
    for (let i = 2; names.has(name); i++) name = `${base} ${i}`;
    return name;
  };
  /** atを指定すると、そのステージ座標に置く。指定がなければ、同じ位置にあるものから少しずらす */
  /** メッセージエリアは、付属の部品もまとめて追加する */
  const created = (type: NodeType, label: string) => (type === "messagearea" ? messageArea() : [newNode(type, label)]);
  const insert = (sources: UiNode[], at?: Point) => {
    if (!sources.length) return;
    const ids = new Map(sources.map((n) => [n.id, crypto.randomUUID()]));
    const added: string[] = [];
    commit(() => {
      for (const source of sources) {
        const parent = source.parent && (ids.get(source.parent) ?? (layer().nodes.some((n) => n.id === source.parent) ? source.parent : undefined));
        const n: UiNode = { ...structuredClone(source), id: ids.get(source.id)!, parent, name: uniqueNodeName(source.name) };
        // 一緒にコピーした親の中の子は、同じ位置のまま
        if (!(source.parent && ids.has(source.parent))) {
          if (at) {
            const s = o.screen(), base = offset();
            n.parent = undefined;
            n.x = Math.round((at.x - base.x) / scale - n.ax * s.width);
            n.y = Math.round((at.y - base.y) / scale - n.ay * s.height);
          } else while (layer().nodes.some((x) => x.parent === n.parent && x.ax === n.ax && x.ay === n.ay && x.x === n.x && x.y === n.y)) { n.x += 20; n.y += 20; }
          added.push(n.id);
        }
        layer().nodes.push(n);
      }
      selected = added;
      message = "";
    });
  };
  const copy = () => {
    const ids = descendants(layer(), new Set(selected));
    clipboard = structuredClone(layer().nodes.filter((n) => ids.has(n.id)));
  };
  const remove = () => selected.length && commit(() => {
    const ids = descendants(layer(), new Set(selected));
    layer().nodes = layer().nodes.filter((n) => !ids.has(n.id));
    selected = [];
  });
  const align = (axis: "x" | "y", at: 0 | 0.5 | 1) => {
    const nodes = movable();
    if (!nodes.length) return;
    const size = axis === "x" ? "width" : "height";
    const boxes = nodes.map((n) => {
      const c = containerOf(layer(), n, o.screen()), values = cornersOf(n, c).map((p) => p[axis]);
      return { n, c, min: Math.min(...values), max: Math.max(...values) };
    });
    // 1個なら親(画面)に、複数なら選択範囲にそろえる
    const min = nodes.length === 1 ? 0 : Math.min(...boxes.map((b) => b.min));
    const max = nodes.length === 1 ? boxes[0].c[size] : Math.max(...boxes.map((b) => b.max));
    edit(new Map(boxes.map((b) => [b.n.id, { [axis]: Math.round(b.n[axis] + min + (max - min) * at - (b.min + (b.max - b.min) * at)) }])), true);
  };

  const duplicate = () => insert(structuredClone(layer().nodes.filter((n) => descendants(layer(), new Set(selected)).has(n.id))));
  const rename = async (title: string, value: string, set: (name: string) => void) => {
    const input = h("input", { value, required: true, maxLength: 60 });
    if (await dialog(title, "決定", h("label", {}, "名前", input)) && input.value.trim() && input.value.trim() !== value) commit(() => set(input.value.trim()));
  };
  /** 同じ親を持つ兄弟の中で、重なり順を変える */
  const reorder = (step: number) => commit(() => {
    const ids = new Set(selected), nodes = layer().nodes;
    if (step === Infinity) return raise(layer(), ids);
    if (step === -Infinity) return raise(layer(), new Set(nodes.filter((n) => !ids.has(n.id)).map((n) => n.id)));
    const list = step > 0 ? [...nodes].reverse() : [...nodes];
    for (let i = 1; i < list.length; i++) {
      if (!ids.has(list[i].id)) continue;
      let j = i - 1;
      while (j >= 0 && list[j].parent !== list[i].parent) j--;
      if (j >= 0 && !ids.has(list[j].id)) [list[i], list[j]] = [list[j], list[i]];
    }
    layer().nodes = step > 0 ? list.reverse() : list;
  });
  const moveTo = (target: Layer) => commit(() => {
    const ids = descendants(layer(), new Set(selected));
    const moving = layer().nodes.filter((n) => ids.has(n.id));
    layer().nodes = layer().nodes.filter((n) => !ids.has(n.id));
    // 親を置いていく部品は、画面の直下にする(見た目の位置は親の分ずれる)
    for (const n of moving) if (n.parent && !ids.has(n.parent)) delete n.parent;
    target.nodes.push(...moving);
    layerId = target.id;
  });
  const nodeMenu = (x: number, y: number) => {
    const nodes = chosen(), one = nodes.length === 1 ? nodes[0] : undefined;
    popup.open(x, y, [
      ...(one ? [["名前を変更", () => void rename("部品の名前を変更", one.name, (name) => { one.name = uniqueNodeName(name); })] as [string, () => void]] : []),
      ["複製", duplicate], ["コピー", copy], ["貼り付け", clipboard.length ? () => insert(clipboard) : undefined],
      ["最前面へ", () => reorder(Infinity)], ["前面へ", () => reorder(1)], ["背面へ", () => reorder(-1)], ["最背面へ", () => reorder(-Infinity)],
      ...doc.layers.filter((l) => l.id !== layerId).map((l): [string, () => void] => [`「${l.name}」へ移動`, () => moveTo(l)]),
      ["削除", remove],
    ]);
  };
  const canvasMenu = (x: number, y: number, at: Point) => popup.open(x, y, [
    ["部品を追加…", () => openParts(x, y, at)],
    ["貼り付け", clipboard.length ? () => insert(clipboard, at) : undefined],
    ["すべて選択", layer().nodes.length ? () => { selected = layer().nodes.map((n) => n.id); render(); } : undefined],
  ]);
  const addPartButton = () => {
    const b = button("＋ 部品", () => { const r = b.getBoundingClientRect(); openParts(r.left, r.bottom + 2); });
    b.ariaLabel = "部品を追加";
    return b;
  };
  const addLayer = () => commit(() => { const l = newLayer(`レイヤー${doc.layers.length + 1}`); doc.layers.push(l); layerId = l.id; selected = []; });
  const layerMenu = (l: Layer, x: number, y: number) => {
    const i = doc.layers.indexOf(l);
    const swap = (j: number) => () => commit(() => { [doc.layers[i], doc.layers[j]] = [doc.layers[j], doc.layers[i]]; });
    popup.open(x, y, [
      ["名前を変更", () => void rename("レイヤーの名前を変更", l.name, (name) => { l.name = name; })],
      ["手前へ", i < doc.layers.length - 1 ? swap(i + 1) : undefined], ["奥へ", i > 0 ? swap(i - 1) : undefined],
      [l.hidden ? "開始時に表示する" : "開始時は隠す", () => commit(() => { l.hidden = !l.hidden; })],
      [l.pause ? "表示中も一時停止しない" : "表示中はゲームを一時停止", () => commit(() => { l.pause = !l.pause; })],
      ["複製", () => commit(() => {
        const ids = new Map(l.nodes.map((n) => [n.id, crypto.randomUUID()]));
        const copyLayer = { ...newLayer(`${l.name} のコピー`), pause: l.pause, hidden: l.hidden, nodes: [] as UiNode[] };
        for (const n of l.nodes) copyLayer.nodes.push({ ...structuredClone(n), id: ids.get(n.id)!, parent: n.parent && ids.get(n.parent), name: uniqueNodeName(n.name) });
        doc.layers.splice(i + 1, 0, copyLayer);
        layerId = copyLayer.id;
        selected = [];
      })],
      ["レイヤーを追加", addLayer],
      ["削除", doc.layers.length > 1 ? () => commit(() => { doc.layers.splice(i, 1); layerId = doc.layers[Math.max(0, i - 1)].id; selected = []; }) : undefined],
    ]);
  };

  const offAdd = listenAll("keydown", (e) => {
    const t = e.target as HTMLElement;
    if (e.code !== "KeyA" || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || !element.offsetParent) return;
    if (t.matches("input, textarea, select") || t.closest(".content, .injectionDiv") || t.ownerDocument.querySelector("dialog[open]")) return;
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    const over = mouse.x > 0 && mouse.y > 0 && mouse.x < r.width && mouse.y < r.height;
    openParts(r.left + (over ? mouse.x : r.width / 2), r.top + (over ? mouse.y : r.height / 2), over ? { ...mouse } : undefined);
  });
  const off = listenAll("keydown", (e) => {
    const t = e.target as HTMLElement;
    if (element.hidden || e.view !== element.ownerDocument.defaultView && !list.contains(t) && !props.contains(t)) return;
    if (t.matches("input, textarea, select") || t.ownerDocument.querySelector("dialog[open]")) return;
    const mod = e.ctrlKey || e.metaKey;
    if (op) {
      if (e.code === "Enter") finish(true);
      else if (e.code === "Escape") finish(false);
      else if (e.code === "KeyX" || e.code === "KeyY") { const axis = e.code === "KeyX" ? "x" : "y"; op.axis = op.axis === axis ? undefined : axis; doc = JSON.parse(op.before); apply(false); }
      else if (/^[\d.-]$/.test(e.key) || e.key === "Backspace") {
        op.typed = e.key === "Backspace" ? op.typed.slice(0, -1) : op.typed + e.key;
        doc = JSON.parse(op.before);
        apply(false);
      }
    } else if (mod && e.code === "KeyZ") travel(e.shiftKey ? future : past, e.shiftKey ? past : future);
    else if (mod && e.code === "KeyY") travel(future, past);
    else if (mod && e.code === "KeyC") copy();
    else if (mod && e.code === "KeyA") { e.preventDefault(); selected = layer().nodes.map((n) => n.id); render(); }
    else if (mod && e.code === "KeyV") insert(clipboard);
    else if (mod && e.code === "KeyD") { const keep = clipboard; copy(); insert(clipboard); clipboard = keep; }
    else if (mod) return;
    else if (e.code === "KeyG") begin("g", false);
    else if (e.code === "KeyS") begin("s", false);
    else if (e.code === "KeyR") begin("r", false);
    else if (e.code === "Delete" || e.code === "Backspace") remove();
    else if (e.code.startsWith("Arrow") && selected.length) {
      const step = e.shiftKey ? 10 : 1;
      const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.code]!;
      edit(new Map(movable().map((n) => [n.id, { x: n.x + dx * step, y: n.y + dy * step }])), true);
    } else return;
    e.preventDefault();
  });

  // 一覧とインスペクタ
  const field = (label: string, input: HTMLElement) => h("label", {}, label, input);
  const textInput = (value: string, set: (v: string) => void) => h("input", { value, onchange: (e: Event) => set((e.target as HTMLInputElement).value) });
  const numberInput = (value: number, set: (v: number) => void, step = 1) => h("input", { type: "number", step: String(step), value: String(+value.toFixed(2)),
    onchange: (e: Event) => { const v = (e.target as HTMLInputElement).valueAsNumber; if (Number.isFinite(v)) set(v); else render(); } });
  const check = (label: string, checked: boolean, set: (v: boolean) => void) =>
    h("label", { className: "check" }, h("input", { type: "checkbox", checked, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }), label);
  const choice = (value: string, options: [string, string][], set: (v: string) => void) => {
    const select = h("select", {}, ...options.map(([v, label]) => h("option", { value: v }, label)));
    select.value = value;
    select.onchange = () => set(select.value);
    return select;
  };

  function renderList() {
    const tree = (l: Layer, parent?: string): HTMLElement[] => l.nodes.filter((n) => n.parent === parent).reverse().map((n) => {
      const b = button(n.name, () => {});
      b.onclick = (e) => {
        if (l.id !== layerId) { layerId = l.id; selected = []; }
        const order = [...l.nodes].reverse().map((x) => x.id);
        const from = order.indexOf(selected.at(-1) ?? ""), to = order.indexOf(n.id);
        if (e.shiftKey && from >= 0) selected = [...new Set([...selected, ...order.slice(Math.min(from, to), Math.max(from, to) + 1)])];
        else if (e.ctrlKey || e.metaKey) selected = selected.includes(n.id) ? selected.filter((id) => id !== n.id) : [...selected, n.id];
        else selected = [n.id];
        render();
      };
      b.oncontextmenu = (e) => {
        e.preventDefault();
        if (l.id !== layerId) { layerId = l.id; selected = []; }
        if (!selected.includes(n.id)) selected = [n.id];
        render();
        nodeMenu(e.clientX, e.clientY);
      };
      b.ariaPressed = String(selected.includes(n.id));
      return h("li", {}, b, h("ul", { className: "children" }, ...tree(l, n.id)));
    });
    list.replaceChildren(
      h("div", { className: "row" }, button("＋ レイヤー", addLayer, "primary"), addPartButton()),
      // 上にあるほど手前
      ...[...doc.layers].reverse().map((l) => {
        const head = button(`${l.hidden ? "🚫 " : ""}${l.pause ? "⏸ " : ""}${l.name}`, () => { layerId = l.id; selected = []; render(); });
        head.className = "ui-layer";
        head.oncontextmenu = (e) => { e.preventDefault(); layerId = l.id; selected = []; render(); layerMenu(l, e.clientX, e.clientY); };
        head.ariaPressed = String(l.id === layer().id);
        return h("div", {}, head, h("ul", {}, ...tree(l)));
      }));
  }

  function renderProps() {
    const s = o.screen(), nodes = chosen();
    if (!nodes.length) {
      const l = layer(), i = doc.layers.indexOf(l);
      const swap = (j: number) => commit(() => { [doc.layers[i], doc.layers[j]] = [doc.layers[j], doc.layers[i]]; });
      const front = button("手前へ", () => swap(i + 1)), back = button("奥へ", () => swap(i - 1));
      front.disabled = i === doc.layers.length - 1;
      back.disabled = i === 0;
      const drop = button("レイヤーを削除", () => commit(() => { doc.layers.splice(i, 1); layerId = doc.layers[Math.max(0, i - 1)].id; }), "danger");
      drop.disabled = doc.layers.length === 1;
      return props.replaceChildren(h("h3", {}, `UI「${uiName(file)}」`),
        field("表示順(大きいほど手前)", numberInput(doc.order, (v) => commit(() => { doc.order = v; }))),
        check("開始時は隠す", doc.startHidden, (v) => commit(() => { doc.startHidden = v; })),
        check("どんな画面の比率でも自然に配置する", doc.fit, (v) => commit(() => { doc.fit = v; })),
        h("p", { className: "note" }, "再生中の画面に合わせて、端の部品は端に寄せ、画面いっぱいの部品は伸ばします。"),
        h("h3", {}, "レイヤー"),
        field("名前", textInput(l.name, (v) => commit(() => { l.name = v.trim() || l.name; }))),
        check("表示中はゲームを一時停止", l.pause, (v) => commit(() => { l.pause = v; })),
        check("開始時はこのレイヤーを隠す", l.hidden, (v) => commit(() => { l.hidden = v; })),
        h("div", { className: "row" }, front, back), drop);
    }
    const actions = h("div", { className: "row" }, button("複製", () => insert(structuredClone(layer().nodes.filter((n) => descendants(layer(), new Set(selected)).has(n.id))))), button("削除", remove, "danger"));
    if (nodes.length > 1) return props.replaceChildren(h("h3", {}, `${nodes.length}個を選択中`), actions);
    const n = nodes[0], l = layer();
    const set = (change: Partial<UiNode>) => edit(new Map([[n.id, change]]));
    const num = (label: string, key: "x" | "y" | "w" | "h" | "rot" | "strokeWidth" | "radius" | "size" | "value" | "max" | "min" | "step", min = -100000) =>
      field(label, numberInput(n[key], (v) => set({ [key]: Math.max(min, v) })));
    const colorInput = (label: string, key: "fill" | "color" | "stroke") => h("label", {}, label,
      h("span", { className: "row" }, h("input", { type: "color", value: n[key] || "#000000", onchange: (e: Event) => set({ [key]: (e.target as HTMLInputElement).value }) }),
        ...(key === "fill" ? [check("透明", !n.fill, (v) => set({ fill: v ? "" : "#1e293b" }))] : [])));
    const anchors: [string, string][] = [0, 0.5, 1].flatMap((ay, j) => [0, 0.5, 1].map((ax, i): [string, string] =>
      [`${ax},${ay}`, ["左上", "上中央", "右上", "左中央", "中央", "右中央", "左下", "下中央", "右下"][j * 3 + i]]));
    const inside = descendants(l, new Set([n.id]));
    const uis: [string, string][] = [["", "(選んでください)"], ...o.files().filter((f) => f.kind === "ui").map((f): [string, string] => [f.id, uiName(f)])];
    const id = h("input", { value: n.id, readOnly: true, onclick: (e: Event) => (e.target as HTMLInputElement).select() });
    const texty = n.type === "text" || n.type === "button" || n.type === "input";
    props.replaceChildren(h("h3", {}, NODE_TYPES[n.type]),
      check("ゲームで表示する", !n.off, (v) => set({ off: !v })),
      ...(n.type === "messagearea" ? [field("シナリオ(.sef)をアタッチ", choice(n.scenario ?? "",
        [["", "なし"], ...o.files().filter((f) => f.kind === "sef").map((f): [string, string] => [f.id, f.name])], (v) => set({ scenario: v || undefined })))] : []),
      ...(n.type === "messagearea" ? l.nodes.filter((x) => x.parent === n.id).map((x) =>
        check(`${x.name}を表示`, !x.off, (v) => edit(new Map([[x.id, { off: !v }]])))) : []),
      field("名前", textInput(n.name, (v) => commit(() => { const next = v.trim(); if (next && next !== n.name) n.name = uniqueNodeName(next); }))),
      field("ID", id),
      field("親(入れ子)", choice(n.parent ?? "", [["", "なし(画面)"], ...l.nodes.filter((x) => !inside.has(x.id)).map((x): [string, string] => [x.id, x.name])], (parent) => {
        // 親を変えても見た目の位置がなるべく変わらないようにする
        const at = stageCorners(l, n), o0 = offset();
        const world = { x: ((at[0].x + at[2].x) / 2 - o0.x) / scale, y: ((at[0].y + at[2].y) / 2 - o0.y) / scale };
        const p = l.nodes.find((x) => x.id === parent);
        let origin = { x: 0, y: 0 };
        if (p) { const c = stageCorners(l, p); origin = { x: (c[0].x - o0.x) / scale, y: (c[0].y - o0.y) / scale }; }
        const box = p ? { width: p.w, height: p.h } : s;
        set({ parent: parent || undefined, x: Math.round(world.x - origin.x - n.ax * box.width), y: Math.round(world.y - origin.y - n.ay * box.height) });
      })),
      field("基準点", choice(`${n.ax},${n.ay}`, anchors, (v) => {
        const [ax, ay] = v.split(",").map(Number), c = containerOf(l, n, s), p = centerOf(n, c);
        set({ ax, ay, x: p.x - ax * c.width, y: p.y - ay * c.height });
      })),
      h("div", { className: "pair" }, num("X", "x"), num("Y", "y"), num("幅", "w", 4), num("高さ", "h", 4)),
      num("回転(度)", "rot"),
      ...(n.type === "input" ? [field("案内の文字(空のとき)", textInput(n.placeholder, (v) => set({ placeholder: v }))),
        check("複数行", n.multiline, (v) => set({ multiline: v })),
        field("最大文字数(0は無制限)", numberInput(n.maxLength, (v) => set({ maxLength: Math.max(0, Math.round(v)) }))),
        field("変数名(入力内容を入れる)", textInput(n.variable, (v) => set({ variable: v.trim() })))] : []),
      ...(texty ? [field(n.type === "input" ? "最初から入っている文字" : "文字({変数名}で値を表示)", h("textarea", { value: n.text, rows: 2, onchange: (e: Event) => set({ text: (e.target as HTMLTextAreaElement).value }) })),
        num("文字の大きさ", "size", 1), colorInput("文字の色", "color"), check("太字", n.bold, (v) => set({ bold: v })),
        field("揃え", choice(n.align, [["left", "左"], ["center", "中央"], ["right", "右"]], (v) => set({ align: v as UiNode["align"] })))] : []),
      ...(["message", "panel", "check", "toggle", "slider", "stepper", "color", "ring", "time", "keybutton"].includes(n.type)
        ? [field("文字({変数名}で値を表示)", h("textarea", { value: n.text, rows: 2, onchange: (e: Event) => set({ text: (e.target as HTMLTextAreaElement).value }) }))] : []),
      ...(["message", "panel", "check", "toggle", "slider", "stepper", "select", "radio", "color", "ring", "time", "keybutton", "volume", "lod", "instancing", "quality"].includes(n.type)
        ? [num("文字の大きさ", "size", 1), colorInput("文字の色", "color"), check("太字", n.bold, (v) => set({ bold: v }))] : []),
      ...(n.type === "stars" ? [num("星の大きさ", "size", 1)] : []),
      ...(n.type === "select" || n.type === "radio" ? [field("選択肢(1行に1つ)", h("textarea", { value: n.options, rows: 4, onchange: (e: Event) => set({ options: (e.target as HTMLTextAreaElement).value }) })),
        field("最初に選ぶもの(空なら一番上)", textInput(n.choice, (v) => set({ choice: v.trim() })))] : []),
      ...(n.type === "color" ? [field("最初の色", h("input", { type: "color", value: n.choice || "#ffffff", onchange: (e: Event) => set({ choice: (e.target as HTMLInputElement).value }) }))] : []),
      ...(n.type === "check" || n.type === "toggle" ? [check("最初からON", n.value > 0, (v) => set({ value: v ? 1 : 0 }))] : []),
      ...(n.type === "slider" || n.type === "stepper" ? [num("最小値", "min"), num("最大値", "max"), num("きざみ", "step", 0), num("最初の値", "value")] : []),
      ...(n.type === "stars" ? [num("星の数", "max", 1), num("最初の値", "value", 0)] : []),
      ...(n.type === "ring" ? [num("現在値", "value"), num("最大値", "max")] : []),
      ...(n.type === "time" ? [num("秒数", "value", 0)] : []),
      ...(n.type === "message" ? [num("1秒に出す文字数(0はまとめて)", "value", 0)] : []),
      ...(VALUE_TYPES.includes(n.type) && n.type !== "input" || n.type === "ring" || n.type === "time"
        ? [field("変数名(値を入れる・表示する)", textInput(n.variable, (v) => set({ variable: v.trim() })))] : []),
      ...(n.type === "keybutton" ? [field("押すキー", choice(n.key, TOUCH_KEYS, (v) => set({ key: v })))] : []),
      ...(n.type === "stick" ? [field("動かすキー", choice(n.key, STICK_MODES, (v) => set({ key: v })))] : []),
      ...(n.type === "image" ? [field("画像", choice(n.asset ?? "", [["", "(選んでください)"], ...o.files().filter((f) => mediaType(f) === "image").map((f): [string, string] => [f.id, f.name])], (v) => set({ asset: v || undefined })))] : []),
      ...(n.type === "gauge" ? [field("変数名", textInput(n.variable, (v) => set({ variable: v.trim() }))), num("現在値", "value"), num("最大値", "max")] : []),
      ...(n.type !== "text" ? [colorInput(n.type === "gauge" ? "ゲージの色" : "塗りの色", "fill"), colorInput("線の色", "stroke"), num("線の太さ", "strokeWidth", 0)]
        : [colorInput("縁取りの色", "stroke"), num("縁取りの太さ", "strokeWidth", 0)]),
      ...(n.type !== "text" && n.type !== "circle" ? [num("角の丸み", "radius", 0)] : []),
      field("不透明度(0〜1)", numberInput(n.opacity, (v) => set({ opacity: Math.max(0, Math.min(1, v)) }), 0.1)),
      ...(n.type === "button" ? [field("押したとき", choice(n.action, Object.entries(ACTIONS) as [string, string][], (v) => set({ action: v as UiNode["action"] }))),
        ...(["change", "show", "close"].includes(n.action) ? [field(n.action === "close" ? "閉じるUI(未選択はこのUI)" : "対象のUI", choice(n.target, uis, (v) => set({ target: v })))] : [])] : []),
      actions);
  }

  const status = () => {
    const note = bar.querySelector("[role=status]");
    if (note) note.textContent = op ? `${{ g: "移動", s: "拡大縮小", r: "回転", resize: "大きさ" }[op.kind]} ${op.axis?.toUpperCase() ?? ""} ${op.typed}(Enter・クリックで確定 / Escで取消)` : message;
  };
  function renderBar() {
    bar.replaceChildren(h("span", { role: "status" }));
    status();
  }
  const partMenu = createItemMenu("部品", () => byGenre([
    ["表示", ["text", "image", "message", "messagearea", "panel", "time"]],
    ["操作", ["button", "input", "check", "toggle", "slider", "stepper", "select", "radio", "color", "stars"]],
    ["ゲージ", ["gauge", "ring"]], ["図形", ["rect", "circle", "triangle", "star", "line"]],
    ["タッチ操作", ["keybutton", "stick"]], ["設定", ["volume", "lod", "instancing", "quality"]],
  ], Object.entries(NODE_TYPES).map(([key, label]) => ({
    key, label, run: () => { insert(created(key as NodeType, label), addAt); stage.focus(); },
  }))));
  let addAt: Point | undefined;
  const openParts = (x: number, y: number, at?: Point) => { addAt = at; partMenu.open(x, y); };
  /** ☰の「UIエディタ」 */
  const commands = (): [string, (() => void)?][] => [
    ["部品を追加…", () => openParts(8, 40)],
    ...([["左", "x", 0], ["左右中央", "x", 0.5], ["右", "x", 1], ["上", "y", 0], ["上下中央", "y", 0.5], ["下", "y", 1]] as const)
      .map(([label, axis, at]): [string, (() => void)?] => [`${label}にそろえる`, selected.length ? () => align(axis, at) : undefined]),
  ];
  function render() {
    selected = selected.filter((id) => layer().nodes.some((n) => n.id === id));
    layerId = layer().id;
    renderBar();
    renderList();
    renderProps();
    draw();
  }
  const observer = new ResizeObserver(() => draw());
  observer.observe(stage);
  render();

  return {
    element,
    panels: { list, props },
    commands,
    focus: () => stage.focus(),
    show: () => render(),
    hide: () => finish(false),
    destroy() { off(); offAdd(); popup.dispose(); partMenu.dispose(); observer.disconnect(); element.remove(); },
  };
}
