// 再生は独立したウィンドウで行う。開発用の引き出しは Ctrl+Shiftを押したまま D→E→V で出す
import { createGameRequests } from "./gamerequests";
import type { ErrorPlace, GameData } from "../runtime/player";
import { createDevKey } from "../runtime/input";
import { createRecommended } from "./recommended";
import { closeWindow, openWindow } from "./windows";

const SIDES = { right: "右", left: "左", top: "上", bottom: "下" };
type Side = keyof typeof SIDES;
const KEY = "egm-log-side";

// 全画面で奪うキー。指定しないと全部が対象になり、Chromebookのアプリでは音量キーまで効かなくなるので、
// 閉じる・切り替えるのに使うものだけにする(音量・明るさ・Fキーは入れない)
const LOCKED_KEYS = ["Escape", "Tab", "ControlLeft", "ControlRight", "ShiftLeft", "ShiftRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight",
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((c) => `Key${c}`), ..."0123456789".split("").map((c) => `Digit${c}`)];

/** クリックの処理中に呼ぶ(後からだとブラウザに止められる) */
export function openPlayWindow() {
  const win = openWindow("再生", 0, 0, false);
  if (win) win.document.body.className = "play-window";
  return win;
}

export function play(win: Window, data: GameData, onClose: () => void, onLog: (text: string, error: boolean, place?: ErrorPlace) => void, showLog = false, fullscreen = false) {
  const doc = win.document;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") => {
    const node = doc.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  };
  const frame = el("iframe");
  frame.title = "ゲーム画面";
  frame.setAttribute("sandbox", "allow-scripts"); // allow-same-originは付けない
  frame.allow = "autoplay; fullscreen"; // 環境音と全画面表示
  frame.srcdoc = `<!doctype html><meta charset="utf-8"><style>body{margin:0;overflow:hidden}canvas{display:block}</style>
<body>${[...(data.physics && data.physics !== "none" ? [`/physics-${data.physics}.js`] : []), "/runtime.js"]
    .map((file) => `<script src="${new URL(file, location.href)}"></script>`).join("")}</body>`;

  const list = el("ol", "console");
  const handle = el("button", "drawer-handle");
  handle.type = "button";
  handle.title = "クリックで開閉、右クリックで位置を変更";
  const drawer = el("div", "drawer");
  drawer.hidden = true;
  // 引き出しの中身: タブで切り替える
  const button = (label: string, run: () => void) => {
    const b = el("button", "", label);
    b.type = "button";
    b.onclick = run;
    return b;
  };
  const command = (egmDev: string, value?: unknown) => frame.contentWindow?.postMessage({ egmDev, value }, "*");
  const vars = el("ul"), objects = el("ul"), info = el("p"), levels = el("select");
  const pause = el("input"), stopped = el("p");
  pause.type = "checkbox";
  pause.onchange = () => {
    command("pause");
    stopped.textContent = pause.checked ? "時よ止まれ！" : "時は動き出す";
  };
  const world = el("label");
  world.append(pause, el("ruby", "", "『世界』"));
  world.lastElementChild!.append(el("rt", "", "ザ・ワールド"));
  world.append("ッ！");
  levels.onchange = () => command("level", levels.value);
  const control = el("div");
  control.append(info, world, stopped, button("コマ送り", () => command("step")), button("レベルをやり直す", () => command("reload")), levels);
  const pages: [string, HTMLElement][] = [["ログ", list], ["変数", vars], ["オブジェクト", objects], ["操作", control]];
  const panel = el("div", "drawer-panel"), tabs = el("div", "tabs");
  const select = (page: HTMLElement) => pages.forEach(([, p], i) => {
    p.hidden = p !== page;
    tabs.children[i].classList.toggle("primary", p === page);
  });
  tabs.append(...pages.map(([label, page]) => button(label, () => select(page))));
  panel.append(tabs, ...pages.map(([, page]) => page));
  select(list);
  drawer.append(handle, panel);
  const lines = (box: HTMLElement, texts: string[]) => box.replaceChildren(...(texts.length ? texts : ["なし"]).map((t) => el("li", "", t)));
  const menu = el("div", "menu popup");
  menu.hidden = true;

  let side: Side = "right";
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && saved in SIDES) side = saved as Side;
  } catch { /* 保存できない環境では右 */ }
  let open = false;
  const layout = () => {
    drawer.dataset.side = side;
    drawer.classList.toggle("open", open);
    handle.textContent = "開発";
    command("watch", open);
  };
  const show = () => {
    open = !!drawer.hidden || !open;
    drawer.hidden = false;
    layout();
  };
  handle.onclick = () => { open = !open; layout(); frame.focus(); };
  handle.oncontextmenu = (e) => {
    e.preventDefault();
    menu.replaceChildren(...(Object.keys(SIDES) as Side[]).map((s) => {
      const b = el("button", "", `${s === side ? "✓ " : ""}${SIDES[s]}に表示`);
      b.type = "button";
      b.onclick = () => {
        side = s;
        menu.hidden = true;
        try { localStorage.setItem(KEY, s); } catch { /* 今回だけ反映 */ }
        layout();
      };
      return b;
    }));
    menu.hidden = false;
    menu.style.left = `${Math.min(e.clientX, win.innerWidth - menu.offsetWidth - 4)}px`;
    menu.style.top = `${Math.min(e.clientY, win.innerHeight - menu.offsetHeight - 4)}px`;
  };
  doc.addEventListener("pointerdown", (e) => { if (!menu.contains(e.target as Node)) menu.hidden = true; });

  const devKey = createDevKey();
  doc.addEventListener("keydown", (e) => devKey(e, show));
  // 全画面中は、ブラウザの操作で閉じたり切り替わったりしにくくする(Chrome・Edge)
  doc.addEventListener("fullscreenchange", () => {
    const keyboard = (win.navigator as Navigator & { keyboard?: { lock(codes: string[]): Promise<void>; unlock(): void } }).keyboard;
    if (doc.fullscreenElement) keyboard?.lock(LOCKED_KEYS).catch(() => {});
    else keyboard?.unlock();
  });

  const recommended = createRecommended(win, () => frame.focus());
  const requests = createGameRequests(win, (id, ok) => frame.contentWindow?.postMessage({ egmReply: id, ok }, "*"), () => frame.focus());
  win.addEventListener("message", (e) => {
    if (e.source !== frame.contentWindow) return;
    const { egm, text, place, state } = e.data ?? {};
    if (egm === "state") {
      info.textContent = `FPS ${state.fps} / オブジェクト ${state.count}個 / 描画 ${state.draws}回・三角形 ${state.triangles.toLocaleString()} / 画質 ${state.quality}`;
      pause.checked = state.paused;
      if (levels.ownerDocument.activeElement !== levels) {
        levels.replaceChildren(...state.levels.map((l: { id: string; name: string }) => {
          const o = el("option", "", l.name);
          o.value = l.id;
          return o;
        }));
        levels.value = state.level;
      }
      lines(vars, state.vars);
      lines(objects, state.objects);
      return;
    }
    if (egm === "ready") {
      const begin = () => { frame.contentWindow!.postMessage({ egmData: data }, "*"); frame.focus(); };
      // 新しいタブを開くゲームは、始める前にポップアップが許可されているか確かめる
      if (!data.files.some((f) => f.code?.includes("game.abeHiroshi("))) return begin();
      const probe = win.open("", "_blank");
      if (probe) { probe.close(); return begin(); }
      const gate = el("div", "fullscreen-gate popup-gate");
      gate.append(el("p", "", "許可を頼むこのとおりだorz"),
        el("p", "", "ブラウザのアドレスバーで、このサイトのポップアップを「常に許可」にしてください。"),
        button("許可して始める", () => {
          win.open("", "_blank")?.close();
          gate.remove();
          begin();
        }));
      doc.body.append(gate);
    }
    else if (egm === "drawer") show();
    else if (["alert", "notify", "openUrl", "permission"].includes(egm)) requests(egm, String(text), Number(e.data.id));
    else if (egm === "rickroll" || egm === "trial" || egm === "abe") recommended(egm, String(text));
    else if (egm === "restart") frame.srcdoc = `${frame.srcdoc}`; // 読み直すと最初から
    else if (egm === "log" || egm === "error") {
      list.append(el("li", egm === "error" ? "danger" : "", String(text)));
      onLog(String(text), egm === "error", place);
      if (list.children.length > 500) list.firstChild!.remove();
      list.scrollTop = list.scrollHeight;
    }
  });

  let done = false;
  const close = () => {
    if (done) return;
    done = true;
    clearInterval(watch);
    removeEventListener("pagehide", close);
    closeWindow(win);
    onClose();
  };
  const watch = setInterval(() => { if (win.closed) close(); }, 300);
  addEventListener("pagehide", close);
  doc.body.append(frame, drawer, menu);
  if (showLog) show();
  if (fullscreen) {
    // ブラウザは、そのウィンドウ内の操作がないと全画面を許可しないことがある。その場合はボタンを出す
    const enter = () => doc.documentElement.requestFullscreen();
    enter().catch(() => {
      const gate = button("クリックして全画面で遊ぶ", () => {
        gate.remove();
        enter().catch(() => {});
        frame.focus();
      });
      gate.className = "fullscreen-gate";
      doc.body.append(gate);
    });
  }
  return close;
}
