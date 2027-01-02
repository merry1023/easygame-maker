// シナリオエディタ(左がブロック、右下がインスペクタ)
import { mediaType, type ProjectFile } from "../core/files";
import { BLOCK_TYPES, parseScenario, supported, type Block, type BlockType } from "../core/scenario";
import { button, h } from "./dom";

const DRAG = "application/x-egm-sef";
const lastSelected = new Map<string, string>(); // 開き直しても同じブロックを選ぶ

export function createScenarioView(file: ProjectFile, files: () => ProjectFile[], save: () => void) {
  const data = parseScenario(file.code);
  const list = h("div", { className: "sef-list" });
  const inspector = h("div", { className: "sef-inspector" });
  let selected = data.blocks.find((b) => b.id === lastSelected.get(file.id))?.id ?? data.blocks[0]?.id;
  const listeners = new Set<(b?: Block) => void>();
  const current = () => data.blocks.find((b) => b.id === selected);
  // 入力中は一覧を作り直さない(カーソルが外れるため)
  const commit = () => { file.code = JSON.stringify(data); save(); listeners.forEach((f) => f(current())); };
  const changed = () => { commit(); renderList(); renderInspector(); };
  const select = (value: string, options: [string, string][], change: (v: string) => void, label: string) => {
    const s = h("select", { ariaLabel: label }, ...options.map(([v, text]) => h("option", { value: v }, text)));
    s.value = value;
    s.onchange = () => change(s.value);
    return s;
  };
  const field = <T extends HTMLInputElement | HTMLTextAreaElement>(el: T, value: string, change: (v: string) => void) => {
    el.value = value;
    el.oninput = () => { change(el.value); commit(); };
    return el;
  };
  const cards = new Map<string, HTMLElement>();
  const pick = (id: string) => {
    if (selected === id) return;
    selected = id;
    lastSelected.set(file.id, id);
    for (const [key, card] of cards) card.classList.toggle("selected", key === id);
    renderInspector();
    listeners.forEach((f) => f(current()));
  };
  const move = (from: number, to: number) => {
    if (from < 0 || to < 0 || to >= data.blocks.length || from === to) return;
    data.blocks.splice(to, 0, ...data.blocks.splice(from, 1));
    changed();
  };
  const sounds = (): [string, string][] => files().filter((f) => mediaType(f) === "audio").map((f) => [f.id, f.name]);
  const summary = (b: Block, i: number) => `${i + 1}. ${BLOCK_TYPES[b.type]}  ${(b.type === "line" ? `${b.speaker ?? ""}「${b.text ?? ""}」` : b.text ?? "").slice(0, 40)}`;
  const targets = (): [string, string][] => [["", "(次のブロック)"], ...data.blocks.map((b, i): [string, string] => [b.id, summary(b, i)])];

  /** 左側に出す、セリフや名前などの主な内容 */
  function main(b: Block): HTMLElement[] {
    const body: HTMLElement[] = [];
    if (b.type === "line") body.push(field(h("input", { placeholder: "話者名", ariaLabel: "話者名" }), b.speaker ?? "", (v) => { b.speaker = v; }));
    if (["line", "narration", "choice"].includes(b.type)) {
      body.push(field(h("textarea", { placeholder: "本文", ariaLabel: "本文", rows: 2 }), b.text ?? "", (v) => { b.text = v; }));
    }
    if (b.type === "choice") {
      const choices = (b.choices ??= []);
      body.push(...choices.map((c, n) => h("div", { className: "sef-choice" },
        field(h("input", { placeholder: "選択肢の文" }), c.text, (v) => { c.text = v; }),
        select(c.to ?? "", targets(), (v) => { c.to = v || undefined; commit(); }, "移動先"),
        button("削除", () => { choices.splice(n, 1); changed(); }))),
        button("選択肢を追加", () => { choices.push({ text: `選択肢${choices.length + 1}` }); changed(); }));
    }
    if (b.type === "script") {
      body.push(field(h("textarea", { placeholder: "await game.wait(1);\nnext(); // 呼ぶと次のブロックへ", rows: 6, spellcheck: false }), b.code ?? "", (v) => { b.code = v; }));
    }
    return body;
  }
  function renderList() {
    cards.clear();
    if (selected) lastSelected.set(file.id, selected);
    list.replaceChildren(...(data.blocks.length ? data.blocks.map((b, i) => {
      const head = h("div", { className: "sef-card-head", draggable: true, title: "ドラッグで並べ替え" }, `${i + 1}. ${BLOCK_TYPES[b.type]}`);
      head.ondragstart = (e) => e.dataTransfer!.setData(DRAG, b.id);
      const card = h("section", { className: `sef-card${supported(b.type, data.format) ? "" : " unsupported"}${b.id === selected ? " selected" : ""}` }, head, ...main(b));
      card.onpointerdown = () => pick(b.id);
      card.addEventListener("focusin", () => pick(b.id));
      card.ondragover = (e) => { if (e.dataTransfer?.types.includes(DRAG)) e.preventDefault(); };
      card.ondrop = (e) => {
        const id = e.dataTransfer!.getData(DRAG);
        if (!id) return;
        e.preventDefault();
        move(data.blocks.findIndex((x) => x.id === id), i);
      };
      cards.set(b.id, card);
      return card;
    }) : [h("p", { className: "note" }, "上のボタンでブロックを追加してください。")]));
  }
  function renderInspector() {
    const b = current();
    if (!b) return inspector.replaceChildren(h("p", { className: "note" }, "ブロックを選んでください。"));
    const i = data.blocks.indexOf(b);
    const body: HTMLElement[] = [];
    if (!supported(b.type, data.format)) body.push(h("p", { className: "note" }, "この進行形式では実行されず、飛ばされます。"));
    if (b.type === "line") {
      const images: [string, string][] = files().filter((f) => mediaType(f) === "image").map((f) => [f.id, f.name]);
      body.push(h("label", {}, "ボイス", select(b.voice ?? "", [["", "ボイスなし"], ...sounds()], (v) => { b.voice = v || undefined; commit(); }, "ボイス")),
        h("label", {}, "キャラクター画像", select(b.image ?? "", [["", "(メッセージエリアの設定)"], ...images], (v) => { b.image = v || undefined; commit(); }, "キャラクター画像")));
    }
    if (b.type === "jump") body.push(h("label", {}, "移動先", select(b.to ?? "", targets(), (v) => { b.to = v || undefined; commit(); }, "移動先")));
    if (b.type === "bgm" || b.type === "se") body.push(select(b.sound ?? "", [["", "(音を選んでください)"], ...sounds()], (v) => { b.sound = v || undefined; commit(); }, "音"));
    if (b.type === "wait" || (data.format === "timeline" && (b.type === "line" || b.type === "narration"))) {
      const seconds = field(h("input", { type: "number", min: "0", step: "0.1" }), String(b.seconds ?? (b.type === "wait" ? 1 : 3)), (v) => { b.seconds = Math.max(0, Number(v) || 0); });
      body.push(h("label", {}, b.type === "wait" ? "待つ秒数" : "表示する秒数", seconds));
    }
    inspector.replaceChildren(h("b", {}, `${i + 1}. ${BLOCK_TYPES[b.type]}`),
      h("div", { className: "sef-head" },
        button("↑", () => move(i, i - 1)), button("↓", () => move(i, i + 1)),
        button("複製", () => { const copy = { ...structuredClone(b), id: crypto.randomUUID() }; data.blocks.splice(i + 1, 0, copy); selected = copy.id; changed(); }),
        button("削除", () => { data.blocks.splice(i, 1); selected = data.blocks[Math.min(i, data.blocks.length - 1)]?.id; changed(); })),
      ...body);
  }
  /** 選択中のブロックの下に追加する */
  const add = (type: BlockType) => {
    const block: Block = { id: crypto.randomUUID(), type };
    const at = data.blocks.findIndex((b) => b.id === selected);
    data.blocks.splice(at < 0 ? data.blocks.length : at + 1, 0, block);
    selected = block.id;
    changed();
  };
  const format = select(data.format, [["event", "操作・イベント駆動形式"], ["timeline", "タイムライン形式"]], (v) => {
    data.format = v as typeof data.format;
    changed();
  }, "進行形式");
  const element = h("div", { className: "sef" },
    h("div", { className: "toolbar" }, format, ...(Object.entries(BLOCK_TYPES) as [BlockType, string][]).map(([t, label]) => button(`＋${label}`, () => add(t)))), list);
  renderList();
  renderInspector();
  return {
    element, inspector, focus: () => format.focus(), destroy() { listeners.clear(); element.remove(); inspector.remove(); },
    /** 選択中のブロックが変わるたびに呼ぶ */
    watch(f: (b?: Block) => void) { listeners.clear(); listeners.add(f); f(current()); },
  };
}
export type ScenarioView = ReturnType<typeof createScenarioView>;
