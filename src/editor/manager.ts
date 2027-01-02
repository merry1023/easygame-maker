// オブジェクト一覧の下の管理ウィンドウ(変数・レベル)
import type { CommandUse } from "../core/commands";
import { convert, VARIABLE_TYPES, type Variable, type VariableType } from "../core/variables";
import { button, confirmDialog, h } from "./dom";
import { addBpVariable, addJsVariable, bpValue, isIdentifier, jsLiteral, renameBpVariable, renameJsVariable, scriptVariables, setBpValue, setJsValue, type Scope } from "./scriptvars";

interface Options {
  globals(): Variable[];
  locals(): Variable[];
  save(): void;
  report(message: string): void;
  rename(scope: "globals" | "locals", from: string, to: string): Promise<void>;
  /** 開いているjs・bp・ui */
  file(): { name: string; kind: string; code?: string } | undefined;
  /** 開いているファイルの中身を書き換える */
  edit(change: (code: string) => string): Promise<void>;
  commands: {
    registered(): string[];
    set(names: string[]): void;
    uses(): CommandUse[];
    go(use: CommandUse): void;
  };
}

export function createManager(o: Options, levelPane: HTMLElement) {
  let scope: "globals" | "locals" = "globals";
  const rows = h("div", { className: "var-rows" });
  const select = (value: string, options: Record<string, string>, change: (v: string) => void, label: string) => {
    const s = h("select", { ariaLabel: label }, ...Object.entries(options).map(([v, text]) => h("option", { value: v }, text)));
    s.value = value;
    s.onchange = () => change(s.value);
    return s;
  };
  const row = (v: Variable, s: "globals" | "locals" = scope) => {
    const name = h("input", { value: v.name, ariaLabel: "変数名", maxLength: 40 });
    name.onchange = async () => {
      const next = name.value.trim();
      if (!next || o[s]().some((x) => x !== v && x.name === next)) {
        o.report("変数名が空か、同じ名前があります");
        name.value = v.name;
        return;
      }
      const from = v.name;
      v.name = next;
      await o.rename(s, from, next);
      o.save();
    };
    const type = select(v.type, VARIABLE_TYPES, (t) => {
      v.type = t as VariableType;
      v.value = convert(v.value, v.type);
      o.save();
      render();
    }, "型");
    let value: HTMLElement;
    if (v.type === "boolean") {
      value = select(String(v.value), { false: "偽", true: "真" }, (x) => { v.value = x === "true"; o.save(); }, "初期値");
    } else {
      const input = h("input", { type: v.type === "number" ? "number" : "text", value: String(v.value), ariaLabel: "初期値", step: "any" });
      input.onchange = () => { v.value = convert(input.value, v.type); o.save(); };
      value = input;
    }
    return h("div", { className: "var-row" }, name, type, value, button("削除", async () => {
      if (!(await confirmDialog(`変数「${v.name}」を削除しても大丈夫か。`))) return;
      const list = o[s]();
      list.splice(list.indexOf(v), 1);
      o.save();
      render();
    }));
  };
  const used = h("div", { className: "used-vars" });
  const create = (s: "globals" | "locals", name: string, type: VariableType = "number") => {
    o[s]().push({ id: crypto.randomUUID(), name, type, value: convert("", type) });
    o.save();
    render();
  };
  const freeName = (taken: string[]) => {
    let n = 1;
    while (taken.includes(`変数${n}`)) n++;
    return `変数${n}`;
  };
  /** ファイル内の変数。値と型も編集できる(jsは値を直接書いてあるものだけ) */
  const fileRow = (kind: string, code: string, current: string) => {
    const name = h("input", { value: current, ariaLabel: "変数名", maxLength: 40 });
    name.onchange = async () => {
      const next = name.value.trim();
      const changed = next && next !== current && (kind === "bp" ? renameBpVariable(code, current, next) : isIdentifier(next) ? renameJsVariable(code, current, next) : undefined);
      if (!changed) {
        o.report("この名前には変えられません(使えない名前か、同じ名前があります)");
        name.value = current;
        return;
      }
      await o.edit(() => changed);
    };
    const literal = kind === "js" ? jsLiteral(code, current) : bpValue(code, current);
    if (!literal) return h("div", { className: "var-row" }, name, h("small", {}, kind === "js" ? "ファイル内(値は式)" : "ファイル内"));
    const set = (type: VariableType, value: string | number | boolean) => void o.edit((c) => (kind === "js" ? setJsValue : setBpValue)(c, current, type, value));
    const type = select(literal.type, VARIABLE_TYPES, (t) => set(t as VariableType, convert(literal.value, t as VariableType)), "型");
    let value: HTMLElement;
    if (literal.type === "boolean") value = select(literal.value, { false: "偽", true: "真" }, (x) => set("boolean", x === "true"), "値");
    else {
      const input = h("input", { type: literal.type === "number" ? "number" : "text", value: literal.value, ariaLabel: "値", step: "any" });
      input.onchange = () => set(literal.type, convert(input.value, literal.type));
      value = input;
    }
    return h("div", { className: "var-row" }, name, type, value);
  };
  const renderFile = () => {
    const file = o.file();
    used.hidden = !file || !["js", "bp", "ui"].includes(file.kind);
    if (!file || used.hidden) return;
    const list = scriptVariables(file.kind, file.code ?? "");
    const LABELS = { globals: "グローバル", locals: "ローカル" };
    const code = file.code ?? "";
    const where: Record<string, string> = file.kind === "ui" ? { globals: "グローバル" } : { globals: "グローバル", locals: "ローカル", file: "ファイル内" };
    const target = h("select", { ariaLabel: "作る変数の範囲" }, ...Object.entries(where).map(([v, text]) => h("option", { value: v }, text)));
    const add = button("新規作成", () => {
      const s = target.value as Scope;
      if (s !== "file") return create(s, freeName(o[s]().map((x) => x.name)));
      const name = freeName(list.map((x) => x.name));
      void o.edit((c) => (file.kind === "js" ? addJsVariable(c, name) : addBpVariable(c, name)));
    });
    used.replaceChildren(h("h3", {}, `「${file.name}」の変数`), h("div", { className: "row" }, target, add), ...(list.length ? list.map((v) => {
      if (v.scope === "file") return fileRow(file.kind, code, v.name);
      const s = v.scope, known = o[s]().find((x) => x.name === v.name);
      if (known) return h("div", {}, h("small", {}, LABELS[s]), row(known, s));
      const type = select("number", VARIABLE_TYPES, () => {}, "型");
      return h("div", {}, h("small", {}, `${LABELS[s]} / 未登録`), h("div", { className: "var-row" }, h("span", {}, v.name), type, button("登録", () => create(s, v.name, (type as HTMLSelectElement).value as VariableType))));
    }) : [h("p", { className: "note" }, "このファイルでは変数を使っていません。")]));
  };
  const render = () => {
    renderFile();
    const list = o[scope]();
    rows.replaceChildren(...(list.length ? list.map((v) => row(v)) : [h("p", { className: "note" }, "変数はありません。")]));
  };
  const scopes = select(scope, { globals: "グローバル(全レベル共通)", locals: "ローカル(このレベル)" }, (v) => {
    scope = v as typeof scope;
    render();
  }, "変数の範囲");
  const add = () => {
    const list = o[scope]();
    let n = 1;
    while (list.some((x) => x.name === `変数${n}`)) n++;
    list.push({ id: crypto.randomUUID(), name: `変数${n}`, type: "number", value: 0 });
    o.save();
    render();
  };
  const variablePane = h("div", {}, used, scopes, button("変数を追加", add), rows, h("p", { className: "note" }, "名前を変えると、スクリプトとUI内の名前も書き換わります。"));

  // 指令タブ
  const commandList = h("div");
  const commandName = h("input", { ariaLabel: "新しい指令の名前", placeholder: "指令の名前", maxLength: 40 });
  const addCommand = () => {
    const name = commandName.value.trim();
    if (!name) return;
    if (!o.commands.registered().includes(name)) o.commands.set([...o.commands.registered(), name]);
    commandName.value = "";
    renderCommands();
  };
  commandName.onkeydown = (e) => { if (e.key === "Enter") addCommand(); };
  const renderCommands = () => {
    const uses = o.commands.uses(), registered = o.commands.registered();
    const names = [...new Set([...registered, ...uses.map((u) => u.name)])];
    commandList.replaceChildren(...(names.length ? names.map((name) => {
      const mine = uses.filter((u) => u.name === name);
      const known = registered.includes(name);
      const action = known
        ? button("削除", async () => {
          if (mine.length && !(await confirmDialog(`指令「${name}」を一覧から削除しても大丈夫か。`, h("p", {}, "スクリプト内の記述は残ります。")))) return;
          o.commands.set(registered.filter((x) => x !== name));
          renderCommands();
        }, "danger")
        : button("追加", () => { o.commands.set([...registered, name]); renderCommands(); });
      return h("div", { className: "command" }, h("div", { className: "used-var" }, h("strong", {}, name), action),
        ...(mine.length ? mine.map((u) => button(`${u.kind === "send" ? "送信" : "受信"}: ${u.fileName}${u.line ? ` ${u.line}行目` : ""}`, () => o.commands.go(u), "command-use"))
          : [h("small", {}, "まだ使われていません")]));
    }) : [h("p", { className: "note" }, "指令はありません。")]));
  };
  const commandPane = h("div", {}, h("div", { className: "row" }, commandName, button("指令を追加", addCommand)), commandList);
  const pages: [string, HTMLElement][] = [["変数", variablePane], ["レベル", levelPane], ["指令", commandPane]];
  const tabs = h("div", { className: "tabs" });
  const open = (page: HTMLElement) => pages.forEach(([, p], i) => {
    p.hidden = p !== page;
    tabs.children[i].classList.toggle("primary", p === page);
  });
  tabs.append(...pages.map(([label, page]) => button(label, () => { renderCommands(); open(page); })));
  open(variablePane);
  return { element: h("div", { className: "manager" }, tabs, ...pages.map(([, p]) => p)), render, renderFile: () => { renderFile(); renderCommands(); } };
}
