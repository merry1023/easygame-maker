// インスペクタの、テキストと面の画像・動画の欄
import { parseValue, type KindValue, type ObjectKind } from "../core/objectkinds";
import { fontPicker } from "./fontpicker";
import { mediaType, type ProjectFile } from "../core/files";
import { ALIGNS, FACES, SHAPE_FACES, type Face, type SceneObject, type Shape, type TextData, TEXT_DEFAULTS } from "../core/scene";
import { toMeters, toShown, unitMark } from "./units";
import { FILE_DRAG } from "./content";
import { h } from "./dom";

type Change = (change: Partial<SceneObject>) => void;

const check = (label: string, checked: boolean, change: (on: boolean) => void) => {
  const input = h("input", { type: "checkbox", checked });
  input.onchange = () => change(input.checked);
  return h("label", { className: "check" }, input, label);
};

export function textFields(o: SceneObject, patch: Change, redraw: () => void) {
  const t = o.text!;
  const set = (change: Partial<TextData>) => patch({ text: { ...t, ...change } });
  const content = h("textarea", { value: t.content, rows: 3, maxLength: 2000 });
  content.onchange = () => set({ content: content.value });
  const size = h("input", { type: "number", min: "1", max: "500", value: String(t.size) });
  size.onchange = () => (Number.isFinite(size.valueAsNumber) ? set({ size: Math.min(500, Math.max(1, size.valueAsNumber)) }) : redraw());
  const color = (key: "color" | "background" | "outlineColor") => {
    const input = h("input", { type: "color", value: t[key] ?? TEXT_DEFAULTS.outlineColor });
    input.onchange = () => set({ [key]: input.value });
    return input;
  };
  const amount = (key: "outline" | "lineHeight", min: number, max: number, step: string) => {
    const input = h("input", { type: "number", min: String(min), max: String(max), step, value: String(t[key] ?? TEXT_DEFAULTS[key]) });
    input.onchange = () => (Number.isFinite(input.valueAsNumber) ? set({ [key]: Math.min(max, Math.max(min, input.valueAsNumber)) }) : redraw());
    return input;
  };
  const choice = <K extends "align">(key: K, options: Record<string, string>) => {
    const select = h("select", {}, ...Object.entries(options).map(([value, label]) => h("option", { value }, label)));
    select.value = t[key];
    select.onchange = () => set({ [key]: select.value });
    return select;
  };
  return [
    h("label", {}, "内容", content),
    h("label", {}, "フォントサイズ", size),
    h("label", {}, "文字色", color("color")),
    check("背景を表示", t.showBackground, (on) => set({ showBackground: on })),
    h("label", {}, "背景色", color("background")),
    check("太字", t.bold, (on) => set({ bold: on })),
    check("斜体", !!t.italic, (on) => set({ italic: on })),
    h("label", {}, "縁取りの太さ", amount("outline", 0, 50, "1")),
    h("label", {}, "縁取りの色", color("outlineColor")),
    h("label", {}, "行間", amount("lineHeight", 0.5, 5, "0.1")),
    h("label", {}, "文字揃え", choice("align", ALIGNS)),
    h("div", {}, "フォント", fontPicker(t.font, (font) => set({ font }))),
  ];
}

export function faceFields(o: SceneObject, files: ProjectFile[], patch: Change) {
  const section = h("section", {}, h("h3", {}, "面の画像・動画"));
  if (o.geometry) {
    section.append(h("p", { className: "note" }, "ポリゴン編集で形を変えた図形には表示できません。"));
    return section;
  }
  const list = files.filter((f) => ["image", "video"].includes(mediaType(f) ?? ""));
  const faces = ["all", ...Object.keys(SHAPE_FACES[o.type as Shape])] as Face[];
  for (const face of faces) {
    const select = h("select", {}, h("option", { value: "" }, face === "all" ? "なし" : "全体の設定に合わせる"),
      ...list.map((f) => h("option", { value: f.id }, f.name)));
    select.value = list.some((f) => f.id === o.faces?.[face]) ? o.faces![face]! : "";
    const set = (id: string) => {
      const next = { ...o.faces, [face]: id };
      if (!id) delete next[face];
      patch({ faces: Object.keys(next).length ? next : undefined });
    };
    select.onchange = () => set(select.value);
    const row = h("label", {}, faces.length === 1 ? "ファイル" : FACES[face], select);
    row.ondragover = (e) => e.dataTransfer?.types.includes(FILE_DRAG) && e.preventDefault();
    row.ondrop = (e) => {
      const id = e.dataTransfer?.getData(FILE_DRAG);
      if (!list.some((f) => f.id === id)) return;
      e.preventDefault();
      set(id!);
    };
    const turn = h("select", { ariaLabel: `${FACES[face]}の向き` }, ...(face === "all" ? [] : [h("option", { value: "" }, "向き: 全体に合わせる")]),
      ...[0, 90, 180, 270].map((d) => h("option", { value: String(d) }, `向き: ${d}°`)));
    turn.value = String(o.faceTurns?.[face] ?? (face === "all" ? 0 : ""));
    turn.onchange = () => {
      const next = { ...o.faceTurns, [face]: Number(turn.value) };
      if (turn.value === "") delete next[face];
      patch({ faceTurns: Object.keys(next).length ? next : undefined });
    };
    section.append(row, turn);
  }
  if (Object.values(o.faces ?? {}).some((id) => list.some((f) => f.id === id && mediaType(f) === "video"))) {
    section.append(
      check("動画をループする", o.videoLoop !== false, (on) => patch({ videoLoop: on })),
      check("動画の音を消す", !!o.videoMuted, (on) => patch({ videoMuted: on })),
      h("p", { className: "note" }, "エディタでは常に音を消して再生します。"));
  }
  return section;
}

/** 増やした種類の欄を、定義から作る */
export function kindFields(o: SceneObject, kind: ObjectKind, patch: Change, redraw: () => void) {
  return dataFields(kind.fields, o.data!, (data) => patch({ data }), redraw);
}

/** 定義した欄の一覧。inverted の付いたチェックは、表示だけ逆にする */
export function dataFields(fields: (ObjectKind["fields"][number] & { inverted?: boolean })[], data: Record<string, KindValue>,
  change: (data: Record<string, KindValue>) => void, redraw: () => void) {
  return fields.map((field) => {
    const value = data[field.key];
    const set = (next: unknown) => {
      const parsed = parseValue(field, next);
      if (parsed === undefined) redraw();
      else change({ ...data, [field.key]: parsed });
    };
    if (field.type === "boolean") return check(field.label, (value === true) !== !!field.inverted, (on) => set(on !== !!field.inverted));
    if (field.type === "choice") {
      const select = h("select", {}, ...Object.entries(field.options).map(([v, label]) => h("option", { value: v }, label)));
      select.value = String(value);
      select.onchange = () => set(select.value);
      return h("label", {}, field.label, select);
    }
    const length = field.type === "number" && !!field.length;
    const input = h("input", { type: field.type, value: String(length ? toShown(value as number) : value), ...(field.type === "number" ? { step: "any" } : {}) });
    input.onchange = () => set(length && input.value !== "" ? toMeters(Number(input.value)) : input.value);
    return h("label", {}, field.label, length ? h("span", { className: "unit" }, input, unitMark()) : input);
  });
}
