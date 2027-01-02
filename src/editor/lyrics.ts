// 曲の歌詞を見る欄。時刻付きの歌詞は、曲に合わせて流れる表示にできる
import { button, h } from "./dom";

type Flow = "up" | "down"; // up=下から上へ流れる、down=上から下へ流れる
const FLOW = "egm-lyrics-flow";
const HOLD = 4000; // 手でスクロールしたあと、自動で追わない時間

const loadFlow = (): Flow => {
  try { return localStorage.getItem(FLOW) === "down" ? "down" : "up"; }
  catch { return "up"; }
};

export function createLyricsPanel(player: HTMLAudioElement, text: string, lines: [number, string][]) {
  const synced = lines.length > 0;
  let tab: "text" | "live" = synced ? "live" : "text";
  let flow = loadFlow();
  let current = -1, held = 0, timer = 0;
  let rows: HTMLButtonElement[] = [];

  const full = h("p", { className: "lyrics-text" }, text || lines.map(([, t]) => t).join("\n"));
  const list = h("div", { className: "lyrics-live" });
  const tabs = h("div", { className: "tabs" });
  const direction = h("select", { ariaLabel: "歌詞が流れる向き" },
    h("option", { value: "up" }, "下から上へ"), h("option", { value: "down" }, "上から下へ"));
  direction.value = flow;
  const body = h("div", { className: "lyrics-body" }, h("div", { className: "lyrics-head" }, tabs, direction), full, list);
  const toggle = button("", () => {
    const shut = element.classList.toggle("shut");
    label(shut);
    if (!shut) follow(false);
  }, "lyrics-toggle");
  const element = h("div", { className: "lyrics-panel" }, toggle, body);
  const label = (shut: boolean) => {
    toggle.textContent = shut ? "◀ 歌詞" : "歌詞を隠す ▶";
    toggle.ariaExpanded = String(!shut);
  };

  /** 今の行を欄の中央へ */
  const follow = (smooth = true) => {
    const row = rows[current];
    if (tab !== "live" || !row || Date.now() < held) return;
    list.scrollTo({ top: row.offsetTop - (list.clientHeight - row.offsetHeight) / 2, behavior: smooth ? "smooth" : "auto" });
  };
  const update = () => {
    const now = player.currentTime + 0.05;
    let next = -1;
    while (next + 1 < lines.length && lines[next + 1][0] <= now) next++;
    if (next === current) return;
    rows[current]?.classList.remove("now");
    current = next;
    rows[current]?.classList.add("now");
    if (current >= 0) follow();
    else if (Date.now() >= held) list.scrollTop = flow === "up" ? 0 : list.scrollHeight;
  };

  const build = () => {
    rows = lines.map(([time, line]) => button(line, () => {
      player.currentTime = time;
      held = 0;
      update();
    }));
    // 上から下へ流すときは、次の行が上に来るように逆順に並べる
    list.replaceChildren(...(flow === "up" ? rows : [...rows].reverse()));
    current = -1;
    update();
  };

  const draw = () => {
    tabs.replaceChildren(...(synced ? [
      button("リアルタイム", () => { tab = "live"; held = 0; draw(); follow(false); }, tab === "live" ? "primary" : ""),
      button("歌詞全文", () => { tab = "text"; draw(); }, tab === "text" ? "primary" : ""),
    ] : [h("strong", {}, "歌詞")]));
    full.hidden = tab !== "text";
    list.hidden = tab !== "live";
    direction.hidden = tab !== "live";
  };

  direction.onchange = () => {
    flow = direction.value as Flow;
    try { localStorage.setItem(FLOW, flow); } catch { /* 今の画面では有効 */ }
    held = 0;
    build();
    follow(false);
  };
  for (const type of ["wheel", "touchstart", "pointerdown"]) list.addEventListener(type, () => (held = Date.now() + HOLD), { passive: true });

  // timeupdateは間隔が粗いので、再生中は細かく見る
  const stop = () => { clearInterval(timer); timer = 0; };
  if (synced) {
    player.addEventListener("play", () => { stop(); held = 0; timer = window.setInterval(update, 100); });
    player.addEventListener("pause", stop);
    player.addEventListener("timeupdate", update);
    player.addEventListener("seeked", () => { held = 0; update(); });
    build();
  }
  label(false);
  draw();
  return { element, destroy: stop };
}
