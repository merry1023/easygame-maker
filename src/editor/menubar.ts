import { button, h } from "./dom";

export type MenuItem = [label: string, run?: () => void];

const STORE = "egm-menu-compact";
const loadCompact = () => {
  try { return localStorage.getItem(STORE) !== "0"; } // 最初は☰にまとめる
  catch { return true; }
};
export function setCompact(bar: HTMLElement, on: boolean) {
  bar.classList.toggle("compact", on);
  try { localStorage.setItem(STORE, on ? "1" : "0"); } catch { /* 今の画面では有効 */ }
}

/** 横並びのメニュー。runがない項目は押せない */
export function createMenubar(menus: [string, () => MenuItem[]][], signal: AbortSignal) {
  const bar = h("div", { className: "menubar" });
  const pop = h("div", { className: "menu", hidden: true });
  const tops: HTMLButtonElement[] = [];
  for (const [title, items] of menus) {
    const top = button(title, () => {
      pop.replaceChildren(...items().map(([label, run]) => {
        const b = button(label, () => { pop.hidden = true; run?.(); });
        b.disabled = !run;
        return b;
      }));
      // まとめ表示では分類のボタンが隠れているので、☰の下に出す
      const r = (top.offsetParent ? top : bar.querySelector(".menu-all")!).getBoundingClientRect();
      pop.style.left = `${r.left}px`;
      pop.style.top = `${r.bottom}px`;
      pop.hidden = false;
    });
    top.classList.add("menu-top");
    tops.push(top);
    bar.append(top);
  }
  // まとめ表示では、☰から分類を選ぶ
  const all = button("☰", () => {
    const r = all.getBoundingClientRect();
    pop.replaceChildren(...menus.map(([title], i) => button(`${title} ▸`, () => tops[i].click())));
    pop.style.left = `${r.left}px`;
    pop.style.top = `${r.bottom}px`;
    pop.hidden = false;
  }, "menu-all");
  all.ariaLabel = "メニュー";
  bar.prepend(all);
  setCompact(bar, loadCompact());
  bar.append(pop);
  addEventListener("pointerdown", (e) => { if (!bar.contains(e.target as Node)) pop.hidden = true; }, { signal });
  addEventListener("keydown", (e) => { if (e.code === "Escape") pop.hidden = true; }, { signal });
  return bar;
}
