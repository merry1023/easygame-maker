// UIの描画(エディタと再生で共通)と、ゲーム中のUI操作
import type { ProjectFile } from "../core/files";
import { DEFAULT_LOD, type LodControl } from "../core/lod";
import { QUALITY_LEVELS, type InstancingControl, type QualityControl } from "../core/perf";
import { PARTS, type PartActions } from "./uiparts";
import { choiceOf, fill, fitRect, inputText, isOn, numberOf, parseUi, playable, uiName, VALUE_TYPES, type Layer, type Size, type UiDoc, type UiNode } from "../core/ui";

const el = (style: Partial<CSSStyleDeclaration>, tag = "div") => {
  const e = document.createElement(tag);
  Object.assign(e.style, style);
  return e;
};

export function renderNode(n: UiNode, c: Size, files: ProjectFile[], vars: Record<string, unknown> = {}) {
  const button = n.type === "button";
  const box = el({
    position: "absolute", boxSizing: "border-box", left: `${n.ax * c.width + n.x - n.w / 2}px`, top: `${n.ay * c.height + n.y - n.h / 2}px`,
    width: `${n.w}px`, height: `${n.h}px`, transform: `rotate(${n.rot}deg)`, opacity: String(n.opacity), margin: "0", padding: "0",
  }, button ? "button" : "div");
  const face = el({
    position: "absolute", inset: "0", boxSizing: "border-box", overflow: "hidden", background: n.type === "gauge" ? "#0008" : n.fill || "transparent",
    border: n.strokeWidth && n.type !== "text" ? `${n.strokeWidth}px solid ${n.stroke}` : "none",
    borderRadius: n.type === "circle" ? "50%" : `${n.radius}px`,
  });
  box.append(face);
  Object.assign(box.style, button ? { border: "none", background: "none", cursor: "pointer" } : {});
  if (n.type === "gauge") {
    const bar = el({ height: "100%", background: n.fill });
    bar.dataset.bar = "";
    face.append(bar);
  }
  if (n.type === "image") {
    const data = files.find((f) => f.id === n.asset)?.data;
    if (data) {
      const img = el({ width: "100%", height: "100%", objectFit: "contain", display: "block" }, "img") as HTMLImageElement;
      img.src = data;
      img.draggable = false;
      face.append(img);
    } else face.style.background = "repeating-linear-gradient(45deg,#f0f4 0 10px,#0004 10px 20px)";
  }
  if (n.type === "text" || button) {
    const label = el({
      position: "absolute", inset: "0", display: "flex", alignItems: "center", whiteSpace: "pre-wrap", overflow: "hidden",
      justifyContent: n.align === "left" ? "flex-start" : n.align === "right" ? "flex-end" : "center", textAlign: n.align,
      color: n.color, fontSize: `${n.size}px`, fontWeight: n.bold ? "700" : "400", fontFamily: "system-ui, sans-serif", lineHeight: "1.25",
    });
    if (n.type === "text" && n.strokeWidth) Object.assign(label.style, { webkitTextStroke: `${n.strokeWidth * 2}px ${n.stroke}`, paintOrder: "stroke fill" });
    label.dataset.label = "";
    box.append(label);
  }
  if (n.type === "input") {
    const field = el({
      position: "absolute", inset: "0", width: "100%", height: "100%", boxSizing: "border-box", padding: "4px 10px", margin: "0",
      border: "none", background: "transparent", resize: "none", color: n.color, fontSize: `${n.size}px`, fontWeight: n.bold ? "700" : "400",
      fontFamily: "system-ui, sans-serif", textAlign: n.align,
    }, n.multiline ? "textarea" : "input") as HTMLInputElement;
    field.placeholder = n.placeholder;
    field.ariaLabel = n.name;
    if (n.maxLength > 0) field.maxLength = n.maxLength;
    field.dataset.field = "";
    box.append(field);
  }
  const part = PARTS[n.type];
  if (part?.accent) Object.assign(face.style, { background: "transparent", border: "none" });
  part?.build(box, n);
  if (isSettings(n.type)) box.append(settingsPanel(n));
  if (n.off) box.style.opacity = "0.25"; // エディタでは薄く表示する(ゲームでは取り除く)
  update(box, n, vars);
  return box;
}

// ゲーム中に画質まわりを切り替える設定の部品。値は game.lod・game.instancing・game.quality とつなぐ
export interface PerfControls { lod: LodControl; instancing: InstancingControl; quality: QualityControl }
type Row = [string, string, "check" | "number" | "level", number | boolean];
const SETTINGS: Record<keyof PerfControls, Row[]> = {
  lod: [["遠くのモデルを軽くする", "enabled", "check", true], ["中距離になる距離(㍍)", "near", "number", DEFAULT_LOD.distances[0]],
    ["遠距離になる距離(㍍)", "far", "number", DEFAULT_LOD.distances[1]]],
  instancing: [["同じ物をまとめて描く", "enabled", "check", true], ["まとめる個数(以上)", "min", "number", 10]],
  quality: [["画質を自動で調整する", "auto", "check", true], ["画質", "level", "level", 0]],
};
const isSettings = (type: string): type is keyof PerfControls => Object.hasOwn(SETTINGS, type);

function settingsPanel(n: UiNode) {
  const panel = el({
    position: "absolute", inset: "0", boxSizing: "border-box", padding: "12px 16px", overflow: "hidden", display: "flex", flexDirection: "column",
    justifyContent: "space-evenly", color: n.color, fontSize: `${n.size}px`, fontWeight: n.bold ? "700" : "400", fontFamily: "system-ui, sans-serif",
  });
  for (const [label, key, kind, value] of SETTINGS[n.type as keyof PerfControls]) {
    const line = el({ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }, "label");
    const input = el({ font: "inherit", margin: "0" }, kind === "level" ? "select" : "input") as HTMLInputElement;
    input.dataset.setting = key;
    // エディタ側のスタイルを受け継いで白地に白文字にならないように、色を決めておく
    const colors = { color: "#111827", background: "#ffffff" };
    if (kind === "check") {
      input.type = "checkbox";
      input.checked = !!value;
      Object.assign(input.style, { width: "1em", height: "1em" });
    } else if (kind === "number") {
      input.type = "number";
      input.min = "0";
      input.value = String(value);
      Object.assign(input.style, { width: "5em", ...colors });
    } else {
      input.append(...QUALITY_LEVELS.map((q, i) => Object.assign(el({}, "option"), { value: String(i), textContent: q.name })));
      input.value = String(value);
      Object.assign(input.style, { width: "5em", ...colors });
    }
    const text = el({}, "span");
    text.textContent = label;
    line.append(text, input);
    panel.append(line);
  }
  return panel;
}

const inputsOf = (box: HTMLElement) => box.querySelectorAll<HTMLInputElement>("[data-setting]");
/** スクリプトや自動調整で変わった値を表示に反映する。入力中の欄は書き換えない */
function syncSettings(box: HTMLElement, control: Record<string, unknown>) {
  for (const input of inputsOf(box)) {
    const value = control[input.dataset.setting!];
    if (input.type === "checkbox") input.checked = !!value;
    else if (document.activeElement !== input && input.value !== String(value)) input.value = String(value);
  }
}

/** 変数で表示が変わる種類の部品 */
const CHANGING = new Set<UiNode["type"]>(["text", "button", "input", "gauge"]);

/** 変数の値を文字とゲージに反映する */
function update(box: HTMLElement, n: UiNode, vars: Record<string, unknown>) {
  const part = PARTS[n.type];
  if (part) return part.sync?.(box, n, vars);
  const label = box.querySelector<HTMLElement>(":scope > [data-label]");
  if (label) {
    const text = fill(n.text, vars);
    if (label.textContent !== text) label.textContent = text;
  }
  const field = box.querySelector<HTMLInputElement>(":scope > [data-field]");
  if (field) {
    const text = inputText(n, vars);
    if (field.value !== text) field.value = text;
  }
  const bar = box.querySelector<HTMLElement>(":scope > div > [data-bar]");
  if (bar) {
    const value = n.variable && Object.hasOwn(vars, n.variable) ? Number(vars[n.variable]) : n.value;
    bar.style.width = `${Math.max(0, Math.min(1, value / (n.max || 1) || 0)) * 100}%`;
  }
}

/** designを渡すと、screenの大きさに合わせて部品を配置し直す */
export function renderLayer(layer: Layer, screen: Size, files: ProjectFile[], made?: (n: UiNode, box: HTMLElement) => void, vars = {}, design?: Size) {
  const root = el({ position: "absolute", left: "0", top: "0", width: `${screen.width}px`, height: `${screen.height}px`, pointerEvents: "none" });
  const add = (parent: HTMLElement, id: string | undefined, c: Size, from = design) => {
    for (const n of layer.nodes.filter((x) => x.parent === id)) {
      const box = renderNode(n, c, files, vars);
      const fit = from && fitRect(n, from, c);
      if (fit) Object.assign(box.style, { left: `${fit.left}px`, top: `${fit.top}px`, width: `${fit.width}px`, height: `${fit.height}px` });
      box.style.pointerEvents = n.type === "button" || n.type === "input" || isSettings(n.type) || PARTS[n.type]?.touch ? "auto" : "none";
      made?.(n, box);
      parent.append(box);
      add(box, n.id, { width: fit?.width ?? n.w, height: fit?.height ?? n.h }, from && { width: n.w, height: n.h });
    }
  };
  add(root, undefined, screen);
  return root;
}

const PROPS = ["text", "value", "max", "visible", "color", "fill"] as const;

interface Screen { id: string; name: string; doc: UiDoc; hidden: Set<string> }

export function createGameUi(data: { files: ProjectFile[]; screen: Size; attached: string[] }, vars: Record<string, unknown>,
  actions: { restart(): void; error(text: string): void; key(code: string, down: boolean): void; volume: PartActions["volume"] }, perf: PerfControls) {
  const held = new Set<string>(); // タッチ部品で押しているキー
  const key = (code: string, down: boolean) => {
    if (down === held.has(code)) return;
    down ? held.add(code) : held.delete(code);
    actions.key(code, down);
  };
  /** 部品の値を変える。変数名があれば変数にも入れる */
  const setValue = (n: UiNode, value: unknown) => {
    if (n.type === "select" || n.type === "radio" || n.type === "color") {
      n.choice = String(value);
      if (n.variable) vars[n.variable] = n.choice;
    } else if (n.type === "check" || n.type === "toggle") {
      const on = !!value && value !== "false" && value !== "0";
      n.value = on ? 1 : 0;
      if (n.variable) vars[n.variable] = on;
    } else {
      n.value = Number(value) || 0;
      if (n.variable) vars[n.variable] = n.value;
    }
  };
  const areas: { ui: string; area: string; sef: string }[] = []; // シナリオをアタッチしたメッセージエリア
  const docs: Screen[] = data.files.filter((f) => f.kind === "ui").flatMap((f) => {
    try {
      const doc = parseUi(f.code);
      for (const l of doc.layers) {
        for (const n of playable(l.nodes)) if (n.type === "messagearea" && n.scenario && !l.hidden) areas.push({ ui: f.id, area: n.id, sef: n.scenario });
        l.nodes = playable(l.nodes, true);
      }
      return [{ id: f.id, name: uiName(f), doc, hidden: new Set(doc.layers.filter((l) => l.hidden).map((l) => l.id)) }];
    } catch (e) {
      actions.error(`${f.name}: ${e}`);
      return [];
    }
  });
  let shown = new Set(docs.filter((d) => data.attached.includes(d.id) && !d.doc.startHidden).map((d) => d.id));
  const history: Set<string>[] = [];
  type Handlers = Map<string, { fn: () => unknown; local: boolean }[]>;
  const clicks: Handlers = new Map(), inputs: Handlers = new Map();
  const hiddenNodes = new Set<string>();
  const nodes = new Map<string, { n: UiNode; box: HTMLElement }>();
  let dirty = true;
  /** ウィンドウ全体を、設計の座標で表した大きさ */
  const full = () => {
    const scale = Math.min(innerWidth / data.screen.width, innerHeight / data.screen.height) || 1;
    return { scale, width: innerWidth / scale, height: innerHeight / scale };
  };
  let size = "";

  const root = el({ position: "fixed", left: "0", top: "0", width: `${data.screen.width}px`, height: `${data.screen.height}px`, transformOrigin: "0 0", pointerEvents: "none", overflow: "hidden" });
  document.body.append(root);

  const screen = (ref: unknown) => {
    const d = docs.find((x) => x.id === ref) ?? docs.find((x) => x.name === ref);
    if (!d) throw new Error(`UI「${ref}」がありません`);
    return d;
  };
  /** "画面/レイヤー" や "画面/部品"。名前でもIDでもよい */
  const split = (ref: unknown) => {
    const text = String(ref), at = text.indexOf("/");
    return [screen(text.slice(0, at)), text.slice(at + 1)] as const;
  };
  const layer = (ref: unknown) => {
    const [d, key] = split(ref);
    const l = d.doc.layers.find((x) => x.id === key) ?? d.doc.layers.find((x) => x.name === key);
    if (!l) throw new Error(`レイヤー「${ref}」がありません`);
    return [d, l] as const;
  };
  const node = (ref: unknown) => {
    const [d, key] = split(ref);
    const all = d.doc.layers.flatMap((l) => l.nodes);
    const n = all.find((x) => x.id === key) ?? all.find((x) => x.name === key);
    if (!n) throw new Error(`部品「${ref}」がありません`);
    return n;
  };
  // 毎フレーム呼ばれても作り直さないように、変化があったときだけdirtyにする(作り直すとボタンが押せなくなる)
  const replace = (next: Set<string>) => {
    if (next.size === shown.size && [...next].every((id) => shown.has(id))) return false;
    shown = next;
    dirty = true;
    return true;
  };
  const textOf = (n: UiNode) => (n.type === "input" ? inputText(n, vars) : fill(n.text, vars));
  const listen = (map: Handlers, ref: unknown, fn: () => unknown, local: boolean) => {
    const id = node(ref).id;
    map.set(id, [...(map.get(id) ?? []), { fn, local }]);
  };

  const api = {
    /** 表示中のUIを消して、これだけを出す */
    change(ref: unknown) {
      const previous = new Set(shown);
      if (!replace(new Set([screen(ref).id]))) return;
      history.push(previous);
      if (history.length > 50) history.shift();
    },
    show(ref: unknown) { replace(new Set([...shown, screen(ref).id])); },
    close(ref: unknown) { const id = screen(ref).id; replace(new Set([...shown].filter((x) => x !== id))); },
    back() { const previous = history.pop(); if (previous) replace(previous); },
    showLayer(ref: unknown) { const [d, l] = layer(ref); if (d.hidden.delete(l.id)) dirty = true; },
    hideLayer(ref: unknown) { const [d, l] = layer(ref); if (!d.hidden.has(l.id)) { d.hidden.add(l.id); dirty = true; } },
    /** 数が大きいUIほど手前 */
    setOrder(ref: unknown, order: number) {
      const d = screen(ref), next = Number(order) || 0;
      if (d.doc.order !== next) { d.doc.order = next; dirty = true; }
    },
    /** 0が一番奥 */
    setLayerOrder(ref: unknown, index: number) {
      const [d, l] = layer(ref);
      const from = d.doc.layers.indexOf(l), to = Math.min(d.doc.layers.length - 1, Math.max(0, Math.round(Number(index) || 0)));
      if (from === to) return;
      d.doc.layers.splice(from, 1);
      d.doc.layers.splice(to, 0, l);
      dirty = true;
    },
    set(ref: unknown, prop: string, value: unknown) {
      const n = node(ref);
      if (!(PROPS as readonly string[]).includes(prop)) throw new Error(`変更できない項目です: ${prop}`);
      if (prop === "visible") {
        hiddenNodes[value ? "delete" : "add"](n.id);
        const box = nodes.get(n.id)?.box;
        if (box) box.style.display = value ? "" : "none";
      } else if (prop === "text") {
        n.text = String(value);
        if (n.type === "input" && n.variable) vars[n.variable] = n.text;
      } else if (prop === "value" && (VALUE_TYPES.includes(n.type) || n.type === "ring" || n.type === "time")) setValue(n, value);
      else if (prop === "value" || prop === "max") n[prop] = Number(value) || 0;
      else if (prop === "color" || prop === "fill") {
        if (n[prop] !== String(value)) { n[prop] = String(value); dirty = true; }
      }
    },
    /** length=文字数(改行は数えない)、lines=行数(空なら0) */
    get(ref: unknown, prop: string) {
      const n = node(ref);
      if (prop === "visible") return !hiddenNodes.has(n.id);
      if (prop === "text") return textOf(n);
      if (prop === "length") return [...textOf(n).replace(/\r?\n/g, "")].length;
      if (prop === "lines") return textOf(n) ? textOf(n).split("\n").length : 0;
      if (!(PROPS as readonly string[]).includes(prop)) throw new Error(`取得できない項目です: ${prop}`);
      if (prop === "value") {
        if (n.type === "check" || n.type === "toggle") return isOn(n, vars);
        if (n.type === "select" || n.type === "radio" || n.type === "color") return choiceOf(n, vars);
        if (n.type === "slider" || n.type === "stepper" || n.type === "stars" || n.type === "ring" || n.type === "time") return numberOf(n, vars);
      }
      return n[prop as "value" | "max" | "color" | "fill"];
    },
    onClick(ref: unknown, fn: () => unknown, local = false) { listen(clicks, ref, fn, local); },
    onInput(ref: unknown, fn: () => unknown, local = false) { listen(inputs, ref, fn, local); },
  };

  const fire = (map: Handlers, n: UiNode) => {
    for (const { fn } of map.get(n.id) ?? []) (fn() as Promise<unknown> | undefined)?.catch?.((e) => actions.error(`${n.name}: ${e}`));
  };

  const click = (d: Screen, n: UiNode) => {
    try {
      fire(clicks, n);
      if (n.action === "change") api.change(n.target);
      else if (n.action === "show") api.show(n.target);
      else if (n.action === "close") api.close(n.target || d.id);
      else if (n.action === "back") api.back();
      else if (n.action === "restart") actions.restart();
      else if (n.action === "fullscreen") {
        if (document.fullscreenElement) void document.exitFullscreen();
        else document.documentElement.requestFullscreen().catch(() => {});
      }
    } catch (e) {
      actions.error(`${n.name}: ${e}`);
    }
  };

  const visible = () => docs.filter((d) => shown.has(d.id)).sort((a, b) => a.doc.order - b.doc.order);
  function draw() {
    dirty = false;
    // 入力中の欄は、作り直してもカーソルを保つ
    const focused = [...nodes].find(([, x]) => x.box.contains(document.activeElement));
    const caret = focused && (document.activeElement as HTMLInputElement).selectionStart;
    nodes.clear();
    [...held].forEach((code) => key(code, false)); // 押していた部品は作り直すので、いったん離す
    const whole = full();
    root.replaceChildren(...visible().flatMap((d) => d.doc.layers.filter((l) => !d.hidden.has(l.id)).map((l) => {
      const layerRoot = renderLayer(l, d.doc.fit ? whole : data.screen, data.files, (n, box) => {
        nodes.set(n.id, { n, box });
        if (hiddenNodes.has(n.id)) box.style.display = "none";
        if (n.type === "button") {
          box.onmousedown = (e) => e.preventDefault(); // キー入力を奪わない
          box.onclick = () => click(d, n);
        }
        const part = PARTS[n.type];
        if (part) {
          box.dataset.live = "true";
          part.wire?.(box, n, {
            set(value) {
              setValue(n, value);
              update(box, n, vars);
              try { fire(inputs, n); } catch (e) { actions.error(`${n.name}: ${e}`); }
            },
            click: () => click(d, n),
            key,
            volume: actions.volume,
          });
          part.sync?.(box, n, vars);
        }
        if (isSettings(n.type)) {
          const control = perf[n.type] as unknown as Record<string, unknown>;
          syncSettings(box, control);
          for (const input of inputsOf(box)) input.onchange = () => {
            const key = input.dataset.setting!;
            if (input.type === "checkbox") control[key] = input.checked;
            else if (input.value !== "") control[key] = Number(input.value);
            input.blur(); // 直した値を表示し、操作キーをゲームに返す
          };
        }
        const field = box.querySelector<HTMLInputElement>(":scope > [data-field]");
        if (field) field.oninput = () => {
          n.text = field.value;
          if (n.variable) vars[n.variable] = field.value;
          try { fire(inputs, n); } catch (e) { actions.error(`${n.name}: ${e}`); }
        };
      }, vars, d.doc.fit ? data.screen : undefined);
      // 広げないUIは、これまでどおり中央の設計の範囲に出す
      if (!d.doc.fit) Object.assign(layerRoot.style, {
        left: `${(whole.width - data.screen.width) / 2}px`, top: `${(whole.height - data.screen.height) / 2}px`, overflow: "hidden",
      });
      return layerRoot;
    })));
    const again = focused && nodes.get(focused[0])?.box.querySelector<HTMLInputElement>(":scope > [data-field]");
    if (again) {
      again.focus();
      if (caret != null) again.setSelectionRange(caret, caret);
    }
  }

  return {
    api,
    /** 表示中のUIにある、シナリオ付きのメッセージエリア */
    shownAreas: () => areas.filter((a) => shown.has(a.ui)),
    /** レベルを切り替えたときに、表示するUIを入れ替える */
    setLevel(attached: string[]) {
      for (const map of [clicks, inputs]) for (const [id, list] of map) map.set(id, list.filter((x) => !x.local));
      history.length = 0;
      shown = new Set(docs.filter((d) => attached.includes(d.id) && !d.doc.startHidden).map((d) => d.id));
      dirty = true;
    },
    paused: () => visible().some((d) => d.doc.layers.some((l) => l.pause && !d.hidden.has(l.id))),
    /** 毎フレーム呼ぶ */
    frame() {
      const { scale, width, height } = full();
      if (size !== `${width}x${height}`) {
        size = `${width}x${height}`;
        Object.assign(root.style, { width: `${width}px`, height: `${height}px` });
        dirty = true;
      }
      if (dirty) draw();
      else for (const { n, box } of nodes.values()) {
        if (isSettings(n.type)) syncSettings(box, perf[n.type] as unknown as Record<string, unknown>);
        else if (n.type === "volume") {
          // スクリプトで変えた音量もつまみに反映する
          for (const input of box.querySelectorAll("input")) if (document.activeElement !== input) input.value = String(actions.volume(input.dataset.part!));
        }
        else if (CHANGING.has(n.type) || PARTS[n.type]?.sync) update(box, n, vars); // 画像や図形は毎フレーム見ない
      }
      root.style.transform = `scale(${scale})`;
    },
  };
}
