// 選んでいる物理エンジンの特性を説明する
import { ENGINE_NOTES, type Engine } from "../core/physics";
import { h } from "./dom";

export function engineNotes(select: HTMLSelectElement) {
  const box = h("ul", { className: "engine-notes" });
  const show = () => box.replaceChildren(...ENGINE_NOTES[select.value as Engine].map((text) => h("li", {}, text)));
  select.addEventListener("change", show);
  // 値を後から設定する画面があるので、表示の直前にもそろえる
  queueMicrotask(show);
  return box;
}
