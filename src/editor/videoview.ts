// 動画はブラウザ標準の操作欄で再生する。標準にない操作は、右クリックとキーボードで使う
import { button, createPopup, dialog, h } from "./dom";

const STEP = "egm-video-step";
const loadStep = () => {
  try { return Math.max(1, Number(localStorage.getItem(STEP)) || 10); }
  catch { return 10; }
};

export function videoControls(player: HTMLVideoElement, start: () => void) {
  const popup = createPopup();
  let step = loadStep();
  const toggle = () => { if (player.paused) start(); else player.pause(); };
  const move = (to: number) => { player.currentTime = Math.max(0, Math.min(Number.isFinite(player.duration) ? player.duration : to, to)); };
  const restart = () => { player.currentTime = 0; start(); };

  const ask = async (title: string, label: string, value: number, min: number) => {
    const input = h("input", { type: "number", min: String(min), step: "any", required: true, value: String(value) });
    return (await dialog(title, "決定", h("label", {}, label, input))) && Number.isFinite(input.valueAsNumber)
      ? Math.max(min, input.valueAsNumber) : undefined;
  };
  const jump = async () => {
    const to = await ask("指定の位置へ移動", "秒", Math.floor(player.currentTime), 0);
    if (to !== undefined) move(to);
  };
  const changeStep = async () => {
    const next = await ask("戻す・進める秒数", "秒", step, 1);
    if (next === undefined) return;
    step = next;
    try { localStorage.setItem(STEP, String(step)); } catch { /* 今の画面では有効 */ }
  };

  player.controls = true;
  player.tabIndex = 0;
  const open = (x: number, y: number) => {
    popup.open(x, y, [
      [player.paused ? "▶ 再生" : "⏸ 一時停止", toggle],
      ["⏮ 最初から再生 (Home)", restart],
      [`⏪ ${step}秒戻す (←)`, () => move(player.currentTime - step)],
      [`⏩ ${step}秒進める (→)`, () => move(player.currentTime + step)],
      ["秒数を指定して移動…", () => void jump()],
      ["戻す・進める秒数を変える…", () => void changeStep()],
      [`${player.loop ? "✓ " : ""}ループ再生`, () => (player.loop = !player.loop)],
    ]);
  };
  player.oncontextmenu = (e) => {
    // 全画面中は自作のメニューを出せないので、標準のメニューにする
    if (player.ownerDocument.fullscreenElement) return;
    e.preventDefault();
    open(e.clientX, e.clientY);
  };
  // 右クリックや長押しが使えない端末向け
  const more = button("…", () => {
    const r = more.getBoundingClientRect();
    open(r.right, r.bottom);
  }, "video-more");
  more.ariaLabel = "動画のその他の操作";
  player.onkeydown = (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const action = e.code === "Space" || e.code === "Enter" ? toggle : e.code === "Home" ? restart
      : e.code === "ArrowLeft" ? () => move(player.currentTime - step) : e.code === "ArrowRight" ? () => move(player.currentTime + step) : undefined;
    if (!action) return;
    e.preventDefault(); // 標準の操作と二重に動かないように
    e.stopPropagation();
    action();
  };
  return { popup, more };
}
