// 素材のプレビュー(画像は閲覧と簡単な編集、音声と動画は再生)
import type { Media, ProjectFile } from "../core/files";
import { button, confirmDialog, h } from "./dom";
import { createLyricsPanel } from "./lyrics";
import { videoControls } from "./videoview";

interface Actions {
  /** 紐づけた.lrcの中身 */
  lrc?(): string | undefined;
  overwrite(data: string): void;
  /** 保存したコピーの名前を返す */
  copy(data: string, name: string): string;
}

export function createPreview(file: ProjectFile, media: Exclude<Media, "model" | "text">, actions: Actions) {
  return media === "image" ? imageView(file, actions) : media === "video" ? videoView(file) : audioView(file, actions.lrc?.());
}

function imageView(file: ProjectFile, actions: Actions) {
  // canvasで同じ形式のまま書き出せるのはPNG・JPEG・WebPだけ(GIFやSVGは上書きすると動きや形が失われる)
  const source = file.data!.match(/^data:(image\/(?:png|jpeg|webp))[;,]/)?.[1];
  const type = source ?? "image/png";

  const image = h("img", { alt: file.name, draggable: false });
  const selection = h("div", { className: "selection", hidden: true });
  const stage = h("div", { className: "stage", tabIndex: 0 }, image, selection);
  const info = h("span", { role: "status" });
  const bar = h("div", { className: "toolbar" });
  const element = h("div", { className: "preview" }, bar, stage);

  let shown: HTMLImageElement | HTMLCanvasElement = image;
  let work: HTMLCanvasElement | undefined; // 編集した画像。未編集ならundefined
  let width = 0, height = 0;
  let scale = 1, x = 0, y = 0;
  let fitted = true; // 全体表示のまま(ウィンドウの大きさに追従する)
  let editing = false, cropping = false;
  let crop: { x: number; y: number; w: number; h: number } | undefined; // 画像のピクセル単位

  const layout = () => {
    shown.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    shown.style.imageRendering = scale >= 4 ? "pixelated" : "auto";
    selection.hidden = !crop;
    if (crop) Object.assign(selection.style, {
      left: `${x + crop.x * scale}px`, top: `${y + crop.y * scale}px`,
      width: `${crop.w * scale}px`, height: `${crop.h * scale}px`,
    });
  };
  const fit = () => {
    const w = stage.clientWidth, ht = stage.clientHeight;
    if (!w || !ht || !width) return;
    fitted = true;
    scale = Math.min(1, (w - 24) / width, (ht - 24) / height);
    x = (w - width * scale) / 2;
    y = (ht - height * scale) / 2;
    layout();
  };
  const zoom = (factor: number, cx = stage.clientWidth / 2, cy = stage.clientHeight / 2) => {
    const next = Math.min(32, Math.max(0.02, scale * factor));
    x = cx - ((cx - x) * next) / scale;
    y = cy - ((cy - y) * next) / scale;
    scale = next;
    fitted = false;
    layout();
  };

  const present = (next: HTMLImageElement | HTMLCanvasElement) => {
    shown.replaceWith(next);
    shown = next;
    width = next.width;
    height = next.height;
    crop = undefined;
    fit();
    render();
  };

  const copyCanvas = (w: number, ht: number, draw: (c: CanvasRenderingContext2D) => void) => {
    const canvas = h("canvas", { width: w, height: ht });
    draw(canvas.getContext("2d")!);
    return canvas;
  };
  const rotate = (turn: 1 | -1) => {
    work = copyCanvas(height, width, (c) => {
      c.translate(height / 2, width / 2);
      c.rotate((turn * Math.PI) / 2);
      c.drawImage(shown, -width / 2, -height / 2, width, height);
    });
    present(work);
  };
  const applyCrop = () => {
    if (!crop) return;
    const { x: sx, y: sy, w, h: sh } = crop;
    const full = work ?? copyCanvas(width, height, (c) => c.drawImage(image, 0, 0, width, height));
    work = copyCanvas(w, sh, (c) => c.drawImage(full, sx, sy, w, sh, 0, 0, w, sh));
    cropping = false;
    present(work);
  };
  const reset = () => { work = undefined; cropping = false; present(image); };

  const encode = () => {
    const data = work!.toDataURL(type, 0.95);
    if (data.startsWith(`data:${type}`)) return data;
    info.textContent = "画像を書き出せませんでした(大きすぎる可能性があります)";
  };
  const finish = (message: string) => {
    editing = false;
    reset();
    info.textContent = message;
  };
  const overwrite = async () => {
    if (!(await confirmDialog(`「${file.name}」を上書きしても大丈夫か。`, h("p", {}, "元の画像には戻せません。")))) return;
    const data = encode();
    if (!data) return;
    actions.overwrite(data);
    image.src = data;
    await image.decode();
    loaded();
    finish("上書き保存しました");
  };
  const saveCopy = () => {
    const data = encode();
    if (!data) return;
    const stem = file.name.replace(/\.\w+$/, "");
    const ext = source ? (file.name.match(/\.\w+$/)?.[0] ?? `.${type.slice(6)}`) : ".png";
    finish(`「${actions.copy(data, `${stem} のコピー${ext}`)}」として保存しました`);
  };

  function render() {
    stage.classList.toggle("cropping", cropping);
    const view = [button("−", () => zoom(1 / 1.25)), button("＋", () => zoom(1.25)),
      button("全体表示", fit), button("100%", () => zoom(1 / scale))];
    view[0].ariaLabel = "縮小";
    view[1].ariaLabel = "拡大";
    let tools: HTMLButtonElement[];
    if (!editing) tools = [button("編集", () => { editing = true; info.textContent = ""; render(); })];
    else if (cropping) {
      const apply = button("切り抜く", applyCrop, "primary");
      apply.disabled = !crop;
      tools = [apply, button("切り抜きをやめる", () => { cropping = false; crop = undefined; layout(); render(); })];
    } else {
      const over = button("上書き保存", () => void overwrite());
      over.disabled = !work || !source;
      if (!source) over.title = "この形式は上書きできません。コピーはPNGで保存されます";
      const copy = button("コピーとして保存", saveCopy);
      copy.disabled = !work;
      tools = [button("⟲ 左に90°", () => rotate(-1)), button("⟳ 右に90°", () => rotate(1)),
        button("切り抜き", () => { cropping = true; info.textContent = "画像の上をドラッグして範囲を選んでください"; render(); }),
        over, copy, button(work ? "変更を破棄" : "編集を終了", () => finish(""))];
    }
    bar.replaceChildren(...view, ...tools, h("span", {}, width ? `${width}×${height}` : ""), info);
  }

  function loaded() {
    // 大きさを持たないSVGは既定の大きさにする
    image.width = image.naturalWidth || 512;
    image.height = image.naturalHeight || 512;
    if (work) return;
    width = image.width;
    height = image.height;
    fit();
    render();
  }
  image.onload = loaded;
  image.onerror = () => { info.textContent = "この画像は表示できません"; bar.replaceChildren(info); };
  image.src = file.data!;

  stage.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    const delta = e.deltaY * (e.deltaMode === 1 ? 32 : 1);
    zoom(Math.exp(-delta * 0.0015), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  let drag: { id: number; x: number; y: number; select: boolean } | undefined;
  const toImage = (cx: number, cy: number) => {
    const r = stage.getBoundingClientRect();
    const clamp = (v: number, max: number) => Math.round(Math.min(max, Math.max(0, v)));
    return { x: clamp((cx - r.left - x) / scale, width), y: clamp((cy - r.top - y) / scale, height) };
  };
  stage.onpointerdown = (e) => {
    if (e.button > 1) return;
    e.preventDefault();
    stage.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, select: cropping && e.button === 0 };
    if (drag.select) { crop = undefined; layout(); render(); }
  };
  stage.onpointermove = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.select) {
      const a = toImage(drag.x, drag.y), b = toImage(e.clientX, e.clientY);
      const next = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
      crop = next.w && next.h ? next : undefined;
    } else {
      x += e.clientX - drag.x;
      y += e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      fitted = false;
    }
    layout();
  };
  stage.onlostpointercapture = () => {
    const selected = drag?.select;
    drag = undefined;
    if (selected) render();
  };

  const observer = new ResizeObserver(() => { if (fitted) fit(); });
  observer.observe(stage);
  render();

  return {
    element,
    focus: () => stage.focus(),
    unsaved: () => !!work,
    destroy() { observer.disconnect(); element.remove(); },
  };
}

/** 読み込み・後片付けは、音声と動画で共通 */
function mediaSource(file: ProjectFile, player: HTMLMediaElement, info: HTMLElement) {
  // data URLのままだとシークできないことがあるのでBlob URLにする
  let url = "", closed = false;
  player.onerror = () => (info.textContent = "このブラウザでは再生できない形式です");
  fetch(file.data!).then((r) => r.blob()).then((blob) => {
    if (closed) return;
    player.src = url = URL.createObjectURL(blob);
  }).catch(() => (info.textContent = "読み込めませんでした"));
  return () => {
    closed = true;
    player.pause();
    player.removeAttribute("src");
    if (url) URL.revokeObjectURL(url);
  };
}

function videoView(file: ProjectFile) {
  const player = h("video", { preload: "auto" });
  const info = h("p", { role: "status" });
  const start = () => void player.play().catch(() => (info.textContent = "再生できませんでした"));
  const menu = videoControls(player, start);
  const element = h("div", { className: "preview" }, h("div", { className: "player" }, h("div", { className: "video-frame" }, player, menu.more), info), menu.popup.element);
  const release = mediaSource(file, player, info);
  return {
    element,
    focus: () => player.focus(),
    hide: () => player.pause(),
    destroy() { release(); menu.popup.dispose(); element.remove(); },
  };
}

function audioView(file: ProjectFile, lrc?: string) {
  const player = h("audio", { preload: "auto" });
  const time = h("span");
  const seek = h("input", { type: "range", min: "0", max: "0", step: "any", value: "0", ariaLabel: "再生位置" });
  const info = h("p", { role: "status" });
  const toggle = button("▶ 再生", () => { if (player.paused) start(); else player.pause(); }, "primary");
  const start = () => void player.play().catch(() => (info.textContent = "再生できませんでした"));
  const restart = button("⏮ 最初から再生", () => { player.currentTime = 0; start(); });
  const move = (to: number) => { player.currentTime = Math.max(0, Math.min(Number.isFinite(player.duration) ? player.duration : to, to)); };
  const step = h("input", { type: "number", min: "1", value: "10", ariaLabel: "進める・戻す秒数" });
  const position = h("input", { type: "number", min: "0", step: "any", value: "0", ariaLabel: "移動先の秒数" });
  const amount = () => Math.abs(step.valueAsNumber) || 10;
  const jump = () => { if (Number.isFinite(position.valueAsNumber)) move(position.valueAsNumber); };
  position.onkeydown = (e) => { if (e.key === "Enter") jump(); };
  // プレビューの音量(次に開いたときも同じ)
  const volume = h("input", { type: "range", min: "0", max: "100", step: "1", ariaLabel: "音量" });
  const percent = h("span");
  const setVolume = (value: number) => {
    player.volume = value / 100;
    volume.value = String(value);
    percent.textContent = `${value}%`;
  };
  let saved = 100;
  try { saved = Number(localStorage.getItem("egm-preview-volume") ?? 100); } catch { /* 保存できない環境 */ }
  setVolume(Number.isFinite(saved) ? Math.max(0, Math.min(100, saved)) : 100);
  volume.oninput = () => {
    setVolume(volume.valueAsNumber);
    try { localStorage.setItem("egm-preview-volume", volume.value); } catch { /* 今だけ有効 */ }
  };
  const details = h("div", { className: "details" });
  const layout = h("div", { className: "audio-layout" }, h("div", { className: "player" },
    h("p", {}, `🎵 ${file.name}`), player,
    h("div", { className: "seek" }, seek, time, h("span", { className: "jump" }, position, "秒の位置へ", button("移動", jump))),
    h("div", { className: "row controls" }, toggle, restart, button("⏪ 戻す", () => move(player.currentTime - amount())), step, "秒",
      button("進める ⏩", () => move(player.currentTime + amount()))),
    h("div", { className: "row" }, "🔊 音量", volume, percent), info, details));
  const element = h("div", { className: "preview" }, layout);
  let lyrics: ReturnType<typeof createLyricsPanel> | undefined;

  let closed = false;
  details.textContent = "曲の情報を読み込み中…";
  import("./audiometa").then(({ audioInfo }) => audioInfo(file.data!, lrc)).then((m) => {
    if (closed) return;
    const rows = [["曲名", m.title], ["アーティスト", m.artist], ["アルバム", m.album], ["作曲者", m.composer], ["年", m.year]].filter(([, v]) => v);
    const lines = m.lines ?? [];
    details.replaceChildren(
      ...(m.picture ? [h("img", { src: m.picture, alt: "アルバム画像" })] : []),
      h("dl", {}, ...rows.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])),
      ...(!rows.length && !m.picture && !m.lyrics && !lines.length ? [h("p", { className: "note" }, "このファイルには曲の情報が入っていません。")] : []));
    // 歌詞があれば、右側に欄を作る
    if (m.lyrics || lines.length) {
      lyrics = createLyricsPanel(player, m.lyrics, lines);
      layout.append(lyrics.element);
    }
  }).catch(() => (details.textContent = "曲の情報は読み取れませんでした。"));

  const format = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const update = () => {
    const total = Number.isFinite(player.duration) ? player.duration : 0;
    seek.max = String(total);
    seek.value = String(player.currentTime);
    time.textContent = `${format(player.currentTime)} / ${total ? format(total) : "--:--"}`;
    toggle.textContent = player.paused ? "▶ 再生" : "⏸ 一時停止";
  };
  for (const type of ["loadedmetadata", "durationchange", "timeupdate", "play", "pause", "ended", "seeked"]) player.addEventListener(type, update);
  seek.oninput = () => { player.currentTime = seek.valueAsNumber; };
  update();
  const release = mediaSource(file, player, info);

  return {
    element,
    focus: () => toggle.focus(),
    hide: () => player.pause(),
    destroy() {
      closed = true;
      lyrics?.destroy();
      release();
      element.remove();
    },
  };
}
