// インスペクタの物理設定と、コライダー編集
import { BODY_TYPES, COLLIDER_SHAPES, collidersOf, defaultPhysics, FALLOFFS, physicsOf, PRESETS, type Collider, type PhysicsData } from "../core/physics";
import type { SceneObject, Vec3 } from "../core/scene";
import { button, h } from "./dom";

const help = (text: string) => h("span", { className: "help", title: text }, "？");
const choose = (value: string, options: [string, string][], set: (v: string) => void) => {
  const select = h("select", {}, ...options.map(([v, label]) => h("option", { value: v }, label)));
  select.value = value;
  select.onchange = () => set(select.value);
  return select;
};
const number = (value: number, set: (v: number) => void, step = "0.1") => h("input", {
  type: "number", step, value: String(value),
  onchange: (e: Event) => { const v = (e.target as HTMLInputElement).valueAsNumber; if (Number.isFinite(v)) set(v); },
});
const row = (label: string, input: HTMLElement, tip?: string) => h("label", {}, h("span", {}, label, ...(tip ? [help(tip)] : [])), input);
const check = (label: string, checked: boolean, set: (v: boolean) => void, tip?: string) => h("label", { className: "check" },
  h("input", { type: "checkbox", checked, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }), label, ...(tip ? [help(tip)] : []));

export function physicsSection(o: SceneObject, change: (physics?: PhysicsData) => void, editColliders: () => void) {
  const p = physicsOf(o);
  const enable = check("物理を使う", !!p, (on) => change(on ? defaultPhysics() : undefined), "オンにすると、重力で落ちたり、ぶつかったりします。");
  const preset = choose("", [["", "プリセットから設定…"], ...Object.keys(PRESETS).map((n): [string, string] => [n, n])],
    (name) => { if (name) change({ ...(p ?? defaultPhysics()), ...PRESETS[name] }); });
  if (!p) return h("fieldset", {}, h("legend", {}, "物理"), enable, preset);
  const set = (values: Partial<PhysicsData>) => change({ ...p, ...values });
  const magnet = p.magnet;
  return h("fieldset", {}, h("legend", {}, "物理"), enable, preset,
    row("物体の種類", choose(p.type, Object.entries(BODY_TYPES), (v) => set({ type: v as PhysicsData["type"] })), "地面や壁は「動かない」にします。"),
    row("重さ(㎏)", number(p.mass, (v) => set({ mass: Math.max(0.001, v) })), "重いほど動かしにくくなります。落ちる速さは変わりません。"),
    row("滑りやすさ", choose("", [["", `今の値(${p.dynamicFriction})`], ["0", "氷のように滑る"], ["0.5", "ふつう"], ["1", "ほとんど滑らない"]],
      (v) => { if (v) set({ dynamicFriction: Number(v), staticFriction: Math.min(1.2, Number(v) * 1.2) }); })),
    check("重力", p.gravity, (gravity) => set({ gravity })),
    check("当たり判定", p.collision, (collision) => set({ collision }), "オフにすると、ほかの物体をすり抜けます。"),
    h("details", {}, h("summary", {}, "詳細設定"),
      row("静止摩擦", number(p.staticFriction, (v) => set({ staticFriction: Math.max(0, v) })), "止まっている物が滑り出すのを防ぐ強さ。"),
      row("動摩擦", number(p.dynamicFriction, (v) => set({ dynamicFriction: Math.max(0, v) })), "滑っている物を止める強さ。"),
      row("反発", number(p.restitution, (v) => set({ restitution: Math.max(0, v) })), "0は弾まない。1に近いほどよく弾みます。"),
      row("重力倍率", number(p.gravityScale, (gravityScale) => set({ gravityScale })), "0.5で半分、-1で上へ落ちます。"),
      row("移動の抵抗", number(p.linearDamping, (v) => set({ linearDamping: Math.max(0, v) }))),
      row("回転の抵抗", number(p.angularDamping, (v) => set({ angularDamping: Math.max(0, v) }))),
      row("衝突グループ(1〜16)", number(p.group, (v) => set({ group: Math.min(16, Math.max(1, Math.round(v))) }), "1")),
      row("当たらないグループ", h("input", { value: p.ignore, placeholder: "例: 2,3", onchange: (e: Event) => set({ ignore: (e.target as HTMLInputElement).value }) })),
      check("すり抜け対策(CCD)", p.ccd, (ccd) => set({ ccd }), "速い物体が壁を抜けるのを防ぎます。Cannon-esでは使えません。"),
      row("当たり判定の形", choose(p.shape, [["auto", "自動"], ...Object.entries(COLLIDER_SHAPES), ["custom", "カスタム"]],
        (v) => set({ shape: v as PhysicsData["shape"] }))),
      button("コライダーを編集", editColliders)),
    magnet
      ? h("div", {}, row("ワッペン", choose(magnet.pole, [["N", "N極"], ["S", "S極"], ["", "外す"]], (v) => set({ magnet: v ? { ...magnet, pole: v as "N" | "S" } : undefined })), "同じ極は反発し、違う極は引き合います。"),
        row("弱まり方", choose(magnet.falloff ?? "linear", Object.entries(FALLOFFS), (v) => set({ magnet: { ...magnet, falloff: v as keyof typeof FALLOFFS } })),
          "相手のどちらかが本物風なら、本物風で計算します。"),
        row("磁力の強さ", number(magnet.strength, (v) => set({ magnet: { ...magnet, strength: Math.max(0, v) } }))),
        row("届く範囲(㍍⊃)", number(magnet.range, (v) => set({ magnet: { ...magnet, range: Math.max(0, v) } }))))
      : button("N・Sワッペンを付ける", () => set({ magnet: { pole: "N", strength: 10, range: 5 } })));
}

export function colliderEditor(o: SceneObject, change: (physics: PhysicsData) => void, done: () => void) {
  const p = physicsOf(o) ?? defaultPhysics();
  const list = p.shape === "custom" && p.colliders?.length ? p.colliders : collidersOf(o.type, p);
  const save = (colliders: Collider[]) => change({ ...p, shape: colliders.length ? "custom" : "auto", colliders });
  const vector = (label: string, value: Vec3, min: number, set: (v: Vec3) => void) => h("fieldset", {}, h("legend", {}, label),
    ...["X", "Y", "Z"].map((axis, i) => h("label", {}, axis, number(value[i], (n) => set(value.map((old, j) => (j === i ? Math.max(min, n) : old)) as Vec3)))));
  return [h("h3", {}, `コライダー編集: ${o.name}`),
    h("p", {}, "緑の線が当たり判定です。位置と大きさはオブジェクトを基準にします。"),
    ...list.map((c, i) => {
      const update = (values: Partial<Collider>) => save(list.map((x, j) => (j === i ? { ...x, ...values } : x)));
      return h("fieldset", {}, h("legend", {}, `コライダー${i + 1}`),
        choose(c.shape, Object.entries(COLLIDER_SHAPES), (v) => update({ shape: v as Collider["shape"] })),
        vector("位置", c.position, -1000, (position) => update({ position })),
        vector("大きさ", c.size, 0.01, (size) => update({ size })),
        button("削除", () => save(list.filter((_, j) => j !== i)), "danger"));
    }),
    button("＋ コライダーを追加", () => save([...list, { shape: "box", position: [0, 0, 0], size: [1, 1, 1] }])),
    button("自動に戻す", () => save([])),
    button("完了", done, "primary")];
}
