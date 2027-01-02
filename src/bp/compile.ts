// ブロック(.bp)からJavaScriptへの一方通行の変換
import * as Blockly from "blockly/core";
import { javascriptGenerator as gen, Order } from "blockly/javascript";
import { convert } from "../core/variables";
import { LOOPS, varTypes } from "./blocks";

// 「秒待つ」を使うbpでは、関数をasyncにして呼び出し側で待つ
let waiting = false;
const call = gen.forBlock["procedures_callreturn"];
gen.forBlock["procedures_callreturn"] = (block, generator) => {
  const [code, order] = call(block, generator) as [string, number];
  return waiting ? [`(await ${code})`, Order.ATOMIC] : [code, order];
};

// 繰り返しにチェックがあれば、終わりを待たずに下へ進む。次のフレームでは重ねて始まる
for (const type of LOOPS) {
  const loop = gen.forBlock[type];
  if (!loop) continue;
  gen.forBlock[type] = (block, generator) => {
    const code = loop(block, generator) as string;
    if (!waiting || block.getFieldValue("AGAIN") !== "TRUE") return code;
    // 数える変数は回ごとに分ける(共有すると、次の回が数え直して終わらなくなる)
    const id = block.getFieldValue("VAR") as string | null;
    const name = id ? gen.getVariableName(id) : "";
    return `detach(async (${name}) => {\n${code}}${name && `, ${name}`});\n`;
  };
}

// 変数名にできない言葉(JavaScriptの予約語と、生成するコードが使う名前)
const UNUSABLE = new Set(("break case catch class const continue debugger default delete do else enum export extends false finally for function " +
  "if implements import in instanceof interface let new null package private protected public return static super switch this throw true try " +
  "typeof var void while with yield await arguments eval undefined NaN Infinity " +
  "obj game dt egmBlock loops need guard start update o g t p running detach crashed").split(" "));
export const UNUSABLE_MESSAGE = "その変数名は使えないんだ。すまない(>_<)。";
export const unusableName = (name: string) => UNUSABLE.has(name.trim()) || /^running\d+$/.test(name.trim());

// Blocklyは日本語の名前を「_E5_BE_97」のような文字コードに置き換えるので、JavaScriptで使える文字はそのまま残す
(Blockly.Names.prototype as unknown as { safeName(name: string): string }).safeName = (name) => {
  const safe = (name || "unnamed").replace(/[^$\p{ID_Continue}]/gu, "_");
  return /^[$_\p{ID_Start}]/u.test(safe) ? safe : `my_${safe}`;
};

// 生成するコードが使う名前は、ユーザーの変数名・関数名に使わせない
gen.addReservedWords("command,name,other,obj,game,dt,egmBlock,loops,need,guard,start,update,o,g,t,p,running,detach,crashed");
gen.INFINITE_LOOP_TRAP = "guard();\n"; // 終わらない繰り返しで画面が固まらないように

const HEADER = `// bpファイルから自動生成
let obj = null, game = null, dt = 0, loops = 0;
function need(target) {
  if (!target) throw new Error("対象のオブジェクトがありません(全体・レベルに付けた場合は「名前が〜のオブジェクト」を使ってください)");
  return target;
}
function guard() {
  if (++loops > 100000) throw new Error("繰り返しが多すぎるので止めました");
}
// 待たずに進めた繰り返しのエラーは、次のフレームで知らせる
let crashed = null;
function detach(run, ...args) {
  run(...args).catch((error) => { crashed ??= { error, block: typeof egmBlock === "string" ? egmBlock : "" }; });
}
`;

/** markを付けると、実行中のブロックを覚えるコードを入れる(エラー移動用) */
export function generate(workspace: Blockly.Workspace, mark = false) {
  gen.STATEMENT_PREFIX = mark ? "egmBlock = %1;\n" : null;
  gen.init(workspace);
  waiting = workspace.getAllBlocks(false).some((b) => ["egm_wait", "egm_scenario", "egm_wait_until", "egm_wait_while", "egm_alert", "egm_permission", "egm_permission_ask"].includes(b.type) && b.isEnabled());
  const commands: string[] = [];
  const starts: string[] = [], updates: { body: string; again: boolean }[] = [], events: [string, string, string][] = [], hits: [string, string][] = [];
  for (const block of workspace.getTopBlocks(true)) {
    if (!block.isEnabled()) continue;
    if (block.type === "egm_start") starts.push(gen.statementToCode(block, "DO"));
    else if (block.type === "egm_phys_start" || block.type === "egm_phys_end")
      hits.push([block.type === "egm_phys_start" ? "onStart" : "onEnd", gen.statementToCode(block, "DO")]);
    else if (block.type === "egm_ui_click" || block.type === "egm_ui_input")
      events.push([block.type === "egm_ui_click" ? "onClick" : "onInput", JSON.stringify(block.getFieldValue("REF")), gen.statementToCode(block, "DO")]);
    else if (block.type === "egm_command_start") commands.push(`if (name === ${JSON.stringify(block.getFieldValue("NAME"))}) {\n${gen.statementToCode(block, "DO")}}\n`);
    else if (block.type === "egm_update") updates.push({ body: gen.statementToCode(block, "DO"), again: block.getFieldValue("AGAIN") === "TRUE" });
    else if (block.type.startsWith("procedures_def")) gen.blockToCode(block); // 関数の定義
  }
  const definitions = (gen as unknown as { definitions_: Record<string, string> }).definitions_;
  if (waiting) for (const key in definitions) if (key.startsWith("%")) definitions[key] = definitions[key].replace(/^function /m, "async function ");
  const initial = workspace.getVariableMap().getAllVariables().map((v) => {
    const typed = varTypes.get(workspace)?.[v.getId()];
    return `${gen.getVariableName(v.getId())} = ${JSON.stringify(typed ? convert(typed.value, typed.type) : 0)};\n`;
  }).join("");
  const enter = "obj = o; game = g;";
  // 待つ場合は、イベントのブロックごとに別々に進める。毎フレームは、チェックがなければ前の回が終わるまで次を始めない
  const startBody = waiting
    ? `  return Promise.all([${starts.map((body) => `(async () => {\n${body}})()`).join(", ")}]);\n`
    : starts.join("");
  const flags = waiting ? updates.map((u, i) => (u.again ? "" : `let running${i} = false;\n`)).join("") : "";
  const updateBody = waiting
    ? `  const running = [];\n${updates.map(({ body, again }, i) => again
      ? `  running.push((async () => {\n${body}})());\n`
      : `  if (!running${i}) {\n    running${i} = true;\n    running.push((async () => {\n${body}})().finally(() => { running${i} = false; }));\n  }\n`).join("")}  return Promise.all(running);\n`
    : updates.map((u) => u.body).join("");
  const commandBody = waiting
    ? `  return Promise.all([${commands.map((body) => `(async () => {\n${body}})()`).join(", ")}]);\n`
    : commands.join("");
  const commandFunction = commands.length ? `\nfunction command(o, g, name) {\n  ${enter} dt = 0; loops = 0;\n${commandBody}}\n` : "";
  return HEADER + (mark ? `let egmBlock = "";\n` : "") + gen.finish(`${initial}${flags}
function start(o, g) {
  ${enter} dt = 0; loops = 0;
${events.map(([method, ref, body]) => `  if (${ref}) g.ui.${method}(${ref}, ${waiting ? "async " : ""}() => {\n    loops = 0;\n${body}  });\n`).join("")}${hits.map(([method, body]) => `  g.physics.${method}(o, ${waiting ? "async " : ""}(other) => {\n    loops = 0;\n${body}  });\n`).join("")}${startBody}}

function update(o, g, t) {
  ${enter} dt = t; loops = 0;
  if (crashed) {
    const { error${mark ? ", block" : ""} } = crashed;
    crashed = null;
${mark ? "    egmBlock = block;\n" : ""}    throw error;
  }
${updateBody}}
${commandFunction}`);
}

/** 保存されている内容(JSON)を画面なしで読み込んで変換する */
export function compile(source: string, mark = false) {
  const workspace = new Blockly.Workspace();
  try {
    if (source) Blockly.serialization.workspaces.load(JSON.parse(source), workspace);
    return generate(workspace, mark);
  } finally {
    workspace.dispose();
  }
}
