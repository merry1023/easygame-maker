// 🐾STAND Engine-零用のブロックと、そのJavaScriptへの変換
import type { VariableType } from "../core/variables";
import { OBJECT_KINDS } from "../core/objectkinds";
import { TEMPLATES } from "../core/templates";
import { FONTS } from "../core/scene";
import { SYNC_HINTS } from "../core/hints";
import * as Blockly from "blockly/core";
import "blockly/blocks";
import * as ja from "blockly/msg/ja";
import "./uiblocks";
import "./physicsblocks";
import { javascriptGenerator as gen, Order } from "blockly/javascript";

Blockly.setLocale(ja as unknown as Record<string, string>);

const KEYS = [
  ..."WASDQEZXCRFV".split("").map((k) => [k, `Key${k}`]),
  ["↑", "ArrowUp"], ["↓", "ArrowDown"], ["←", "ArrowLeft"], ["→", "ArrowRight"],
  ["スペース", "Space"], ["Shift", "ShiftLeft"], ["Enter", "Enter"],
];
const AXES = [["X", "x"], ["Y", "y"], ["Z", "z"]];

const dropdown = (name: string, options: string[][]) => ({ type: "field_dropdown", name, options });
const value = (name: string, check?: string) => ({ type: "input_value", name, ...(check && { check }) });
const target = value("T", "Object");
const statement = { previousStatement: null, nextStatement: null, inputsInline: true };

const event = (type: string, label: string) => ({
  type, message0: `${label} %1 %2`, args0: [{ type: "input_dummy" }, { type: "input_statement", name: "DO" }], colour: 45,
});
const xyz = (type: string, head: string, tail: string, unit = "") => ({
  type, message0: `${head} X %2${unit} Y %3${unit} Z %4${unit} ${tail}`, args0: [target, value("X", "Number"), value("Y", "Number"), value("Z", "Number")],
  colour: 210, ...statement,
});

/** テンプレートの出来事(名前で指定する) */
const TEMPLATE_EVENTS = Object.values(TEMPLATES).flatMap((t) => Object.values(t.events).map((label) => [`${t.label}: ${label}`, label]));
const TEMPLATE_PROPS = [...new Map(Object.values(TEMPLATES).flatMap((t) => t.fields.map((f): [string, string[]] => [f.key, [`${t.label}の${f.label}`, f.key]]))).values()];

/** game.create で作れる種類 */
const CREATABLE = [["立方体", "box"], ["球", "sphere"], ["円柱", "cylinder"], ["円錐", "cone"], ["三角錐", "pyramid"], ["平面", "plane"],
  ...Object.entries(OBJECT_KINDS).map(([id, kind]) => [kind.label, id])];
/** 増やした種類の設定(同じキーは1つにまとめる) */
const KIND_PROPS = [...new Map(Object.values(OBJECT_KINDS).flatMap((kind) =>
  kind.fields.map((f): [string, string[]] => [f.key, [`${kind.label}の${f.label}`, f.key]]))).values()];
const TEXT_PROPS = [["文字の内容", "text"], ["フォントサイズ", "fontSize"], ["背景色", "background"], ["背景の表示", "showBackground"],
  ["太字", "bold"], ["斜体", "italic"], ["縁取りの太さ", "outline"], ["縁取りの色", "outlineColor"], ["行間", "lineHeight"], ["文字揃え", "align"], ["フォント", "font"]];

Blockly.common.defineBlocksWithJsonArray([
  event("egm_start", "開始したとき"),
  // AGAIN: 前の回が「秒待つ」で終わっていなくても、次のフレームでまた始めるか
  { ...event("egm_update", "毎フレーム"), message0: "毎フレーム 実行中でも次を始める %1 %2 %3",
    args0: [{ type: "field_checkbox", name: "AGAIN", checked: false }, { type: "input_dummy" }, { type: "input_statement", name: "DO" }],
    tooltip: "チェックすると、前の回が待っている間も、次のフレームで同じ処理をもう一度始めます" },
  { type: "egm_dt", message0: "前のフレームからの秒数", output: "Number", colour: 45 },
  { type: "egm_key", message0: "%1 キーが押されている", args0: [dropdown("KEY", KEYS)], output: "Boolean", colour: 180 },
  { type: "egm_key_edge", message0: "%1 キーを %2", args0: [dropdown("KEY", KEYS), dropdown("EDGE", [["押した瞬間", "isPressed"], ["離した瞬間", "isReleased"]])], output: "Boolean", colour: 180 },
  { type: "egm_mouse_button", message0: "マウスの %1 ボタン %2", args0: [dropdown("BUTTON", [["左", "0"], ["中央", "1"], ["右", "2"]]), dropdown("EDGE", [["が押されている", "isDown"], ["を押した瞬間", "isPressed"], ["を離した瞬間", "isReleased"]])], output: "Boolean", colour: 180 },
  { type: "egm_mouse", message0: "マウスの %1", args0: [dropdown("PROP", [["X(px)", "x"], ["Y(px)", "y"], ["X(-1〜1)", "nx"], ["Y(-1〜1)", "ny"], ["横の移動量", "dx"], ["縦の移動量", "dy"], ["ホイール", "wheel"]])], output: "Number", colour: 180 },
  { type: "egm_screen", message0: "画面の %1", args0: [dropdown("PROP", [["幅", "width"], ["高さ", "height"]])], output: "Number", colour: 180 },
  { type: "egm_rickroll", message0: "リックロール %1", args0: [value("URL")], colour: 290, ...statement },
  { type: "egm_trial", message0: "これは「試練」だ", colour: 290, ...statement },
  { type: "egm_counter_add", message0: "カウンター %1 を %2 増やす", args0: [value("NAME", "String"), value("VALUE", "Number")], colour: 310, ...statement },
  { type: "egm_counter_get", message0: "カウンター %1", args0: [value("NAME", "String")], output: "Number", colour: 310 },
  { type: "egm_counter_reset", message0: "カウンター %1 を0に戻す", args0: [value("NAME", "String")], colour: 310, ...statement },
  { type: "egm_lod_enable", message0: "遠くのモデルを軽くする(LOD)を %1", args0: [dropdown("ON", [["ON", "true"], ["OFF", "false"]])], colour: 260, ...statement },
  { type: "egm_lod_set", message0: "LODの %1 になる距離を %2 ㍍にする", args0: [dropdown("KEY", [["中距離", "near"], ["遠距離", "far"]]), value("VALUE", "Number")], colour: 260, ...statement },
  { type: "egm_lod_get", message0: "LODの %1", args0: [dropdown("KEY", [["中距離になる距離", "near"], ["遠距離になる距離", "far"], ["ONかどうか", "enabled"]])], output: null, colour: 260 },
  { type: "egm_inst_enable", message0: "同じ物をまとめて描く(インスタンシング)を %1", args0: [dropdown("ON", [["ON", "true"], ["OFF", "false"]])], colour: 260, ...statement },
  { type: "egm_inst_min", message0: "まとめて描く個数を %1 個以上にする", args0: [value("VALUE", "Number")], colour: 260, ...statement },
  { type: "egm_inst_get", message0: "インスタンシングの %1", args0: [dropdown("KEY", [["ONかどうか", "enabled"], ["まとめる個数", "min"]])], output: null, colour: 260 },
  { type: "egm_quality_auto", message0: "画質の自動調整を %1", args0: [dropdown("ON", [["ON", "true"], ["OFF", "false"]])], colour: 260, ...statement },
  { type: "egm_quality_level", message0: "画質を %1 にする", args0: [dropdown("LEVEL", [["最高", "0"], ["高", "1"], ["中", "2"], ["低", "3"]])], colour: 260, ...statement },
  { type: "egm_quality_get", message0: "画質の %1", args0: [dropdown("KEY", [["段階(0が最高)", "level"], ["自動調整がONかどうか", "auto"]])], output: null, colour: 260 },
  { type: "egm_scenario", message0: "シナリオ %1 を再生して終わるまで待つ", args0: [value("NAME", "String")], colour: 45, ...statement },
  { type: "egm_template_on", message0: "%1 で %2 が起きたら %3 %4", args0: [target, dropdown("EVENT", TEMPLATE_EVENTS), { type: "input_dummy" }, { type: "input_statement", name: "DO" }], colour: 120, previousStatement: null, nextStatement: null },
  { type: "egm_template_door", message0: "ドア %1 を %2", args0: [target, dropdown("DO", [["開く", "open"], ["閉じる", "close"]])], colour: 120, ...statement },
  { type: "egm_template_damage", message0: "%1 に %2 のダメージ", args0: [target, value("N", "Number")], colour: 120, ...statement },
  { type: "egm_template_set", message0: "%1 の %2 を %3 にする", args0: [target, dropdown("KEY", TEMPLATE_PROPS), value("VALUE")], colour: 120, ...statement },
  { type: "egm_particle_play", message0: "パーティクル %1 を %2", args0: [target, dropdown("DO", [["出し始める", "play"], ["止める", "stop"]])], colour: 120, ...statement },
  { type: "egm_particle_emit", message0: "パーティクル %1 から %2 個出す", args0: [target, value("N", "Number")], colour: 120, ...statement },
  { type: "egm_template_get", message0: "%1 の %2", args0: [target, dropdown("KEY", TEMPLATE_PROPS)], output: null, colour: 120, inputsInline: true },
  { type: "egm_alert", message0: "アラート %1 を表示して閉じるまで待つ", args0: [value("TEXT")], colour: 45, ...statement },
  { type: "egm_notify", message0: "通知 %1 を送る", args0: [value("TEXT")], colour: 45, ...statement },
  { type: "egm_open_url", message0: "URL %1 を新しいタブで開く", args0: [value("TEXT", "String")], colour: 45, ...statement },
  { type: "egm_permission_ask", message0: "%1 の許可を求める", args0: [dropdown("KIND", [["通知", "notification"], ["ポップアップ", "popup"], ["全画面表示", "fullscreen"]])], colour: 45, ...statement },
  { type: "egm_permission", message0: "%1 の許可を求める(許可されたら真)", args0: [dropdown("KIND", [["通知", "notification"], ["ポップアップ", "popup"], ["全画面表示", "fullscreen"]])], output: "Boolean", colour: 45 },
  { type: "egm_abe", message0: "阿部寛のホームページを開く", colour: 290, ...statement },
  { type: "egm_fullscreen", message0: "全画面表示にする", colour: 180, ...statement },
  { type: "egm_self", message0: "このオブジェクト", output: "Object", colour: 210 },
  { type: "egm_find", message0: "名前が %1 のオブジェクト", args0: [value("NAME", "String")], output: "Object", colour: 210 },
  xyz("egm_move", "%1 を", "だけ移動", " ㍍⊃"),
  xyz("egm_set_position", "白井ブロック %1 の位置を", "にする", " ㍍⊃"),
  xyz("egm_set_rotation", "%1 の回転(度)を", "にする"),
  xyz("egm_set_scale", "%1 の拡大率を", "にする"),
  { type: "egm_rotate", message0: "%1 を %2 軸で %3 度回転", args0: [target, dropdown("AXIS", AXES), value("DEG", "Number")], colour: 210, ...statement },
  { type: "egm_get", message0: "%1 の %2 %3", args0: [target, dropdown("PROP", [["位置", "position"], ["回転(度)", "rotation"], ["拡大率", "scale"]]), dropdown("AXIS", AXES)], output: "Number", inputsInline: true, colour: 210 },
  { type: "egm_distance", message0: "%1 と %2 の距離 ㍍⊃", args0: [value("A"), value("B")], output: "Number", inputsInline: true, colour: 210 },
  { type: "egm_look_at", message0: "%1 を %2 の方に向ける", args0: [target, value("TO")], colour: 210, ...statement },
  { type: "egm_spawn", message0: "人造物体 %1 を X %2 Y %3 Z %4 ㍍⊃ に生成する", args0: [value("NAME", "String"), value("X", "Number"), value("Y", "Number"), value("Z", "Number")], colour: 120, ...statement },
  { type: "egm_spawned", message0: "X %2 Y %3 Z %4 ㍍⊃ に生成した人造物体 %1", args0: [value("NAME", "String"), value("X", "Number"), value("Y", "Number"), value("Z", "Number")], colour: 120, inputsInline: true, output: "Object" },
  { type: "egm_clone", message0: "%1 を複製する", args0: [target], colour: 120, ...statement },
  { type: "egm_cloned", message0: "%1 を複製したもの", args0: [target], output: "Object", colour: 120 },
  { type: "egm_create", message0: "%1 を X %2 Y %3 Z %4 ㍍⊃ に作る", args0: [dropdown("SHAPE", CREATABLE), value("X", "Number"), value("Y", "Number"), value("Z", "Number")], colour: 120, ...statement },
  { type: "egm_created", message0: "X %2 Y %3 Z %4 ㍍⊃ に作った %1", args0: [dropdown("SHAPE", CREATABLE), value("X", "Number"), value("Y", "Number"), value("Z", "Number")], output: "Object", inputsInline: true, colour: 120 },
  { type: "egm_destroy", message0: "%1 を削除する", args0: [target], colour: 120, ...statement },
  { type: "egm_load_level", message0: "レベル %1 に移動する", args0: [value("NAME", "String")], colour: 45, ...statement },
  { type: "egm_reload_level", message0: "今のレベルをやり直す", colour: 45, ...statement },
  { type: "egm_next_level", message0: "次のレベルに移動する", colour: 45, ...statement },
  { type: "egm_visible", message0: "%1 を %2", args0: [target, dropdown("ON", [["表示する", "true"], ["隠す", "false"]])], colour: 210, ...statement },
  { type: "egm_set_prop", message0: "%1 の %2 を %3 にする", args0: [target, dropdown("PROP", [["名前", "name"], ["色", "color"], ["視野角", "fov"], ["平行投影", "ortho"], ["映る縦の長さ", "size"], ["ミュート", "muted"], ["距離で音量を変える", "falloff"], ...TEXT_PROPS, ...KIND_PROPS]), value("VALUE")], colour: 210, ...statement },
  { type: "egm_get_prop", message0: "%1 の %2", args0: [target, dropdown("PROP", [...[["名前", "name"], ["色", "color"], ["視野角", "fov"], ["平行投影", "ortho"], ["映る縦の長さ", "size"], ["ミュート", "muted"], ["距離で音量を変える", "falloff"], ...TEXT_PROPS, ...KIND_PROPS], ["カメラ番号", "cameraNo"]])], output: null, inputsInline: true, colour: 210 },
  { type: "egm_use_camera", message0: "カメラを %1 に切り替える", args0: [value("CAMERA")], colour: 210, ...statement },
  { type: "egm_current_camera", message0: "使用中のカメラ", output: "Object", colour: 210 },
  { type: "egm_set_shared", message0: "ゲーム変数 %1 を %2 にする", args0: [value("NAME", "String"), value("VALUE")], colour: 310, ...statement },
  { type: "egm_change_shared", message0: "ゲーム変数 %1 を %2 増やす", args0: [value("NAME", "String"), value("VALUE", "Number")], colour: 310, ...statement },
  { type: "egm_set_local", message0: "ローカル変数 %1 を %2 にする", args0: [value("NAME", "String"), value("VALUE")], colour: 310, ...statement },
  { type: "egm_get_local", message0: "ローカル変数 %1", args0: [value("NAME", "String")], output: null, colour: 310 },
  { type: "egm_get_shared", message0: "ゲーム変数 %1", args0: [value("NAME", "String")], output: null, colour: 310 },
  { type: "egm_log", message0: "ログを出す。 %1", args0: [value("TEXT")], colour: 160, ...statement },
  { type: "egm_flow_log", message0: "ログ米を流す。 %1", args0: [value("TEXT")], colour: 160, ...statement },
]);

const arg = (b: Blockly.Block, name: string, fallback = "0") => gen.valueToCode(b, name, Order.NONE) || fallback;
const object = (b: Blockly.Block) => `need(${arg(b, "T", "obj")})`;
const name = (b: Blockly.Block) => arg(b, "NAME", "''");
const vector = (b: Blockly.Block) => ["X", "Y", "Z"].map((a) => arg(b, a));

// イベントの中身はcompile.tsがまとめる
gen.forBlock["egm_start"] = gen.forBlock["egm_update"] = () => "";
gen.forBlock["egm_dt"] = () => ["dt", Order.ATOMIC];
gen.forBlock["egm_key"] = (b) => [`game.input.isDown('${b.getFieldValue("KEY")}')`, Order.FUNCTION_CALL];
gen.forBlock["egm_key_edge"] = (b) => [`game.input.${b.getFieldValue("EDGE")}('${b.getFieldValue("KEY")}')`, Order.FUNCTION_CALL];
gen.forBlock["egm_mouse_button"] = (b) => [`game.input.${b.getFieldValue("EDGE")}('Mouse${b.getFieldValue("BUTTON")}')`, Order.FUNCTION_CALL];
gen.forBlock["egm_mouse"] = (b) => [`game.input.mouse.${b.getFieldValue("PROP")}`, Order.MEMBER];
gen.forBlock["egm_screen"] = (b) => [`game.screen.${b.getFieldValue("PROP")}`, Order.MEMBER];
gen.forBlock["egm_rickroll"] = (b) => `game.rickroll(${arg(b, "URL", "")});\n`;
gen.forBlock["egm_trial"] = () => "game.trial();\n";
gen.forBlock["egm_counter_add"] = (b) => `game.counter.add(${name(b)}, ${arg(b, "VALUE", "1")});\n`;
gen.forBlock["egm_counter_get"] = (b) => [`game.counter.get(${name(b)})`, Order.FUNCTION_CALL];
gen.forBlock["egm_counter_reset"] = (b) => `game.counter.reset(${name(b)});\n`;
gen.forBlock["egm_lod_enable"] = (b) => `game.lod.enabled = ${b.getFieldValue("ON")};\n`;
gen.forBlock["egm_lod_set"] = (b) => `game.lod.${b.getFieldValue("KEY")} = ${arg(b, "VALUE", "15")};\n`;
gen.forBlock["egm_lod_get"] = (b) => [`game.lod.${b.getFieldValue("KEY")}`, Order.MEMBER];
gen.forBlock["egm_inst_enable"] = (b) => `game.instancing.enabled = ${b.getFieldValue("ON")};\n`;
gen.forBlock["egm_inst_min"] = (b) => `game.instancing.min = ${arg(b, "VALUE", "10")};\n`;
gen.forBlock["egm_inst_get"] = (b) => [`game.instancing.${b.getFieldValue("KEY")}`, Order.MEMBER];
gen.forBlock["egm_quality_auto"] = (b) => `game.quality.auto = ${b.getFieldValue("ON")};\n`;
gen.forBlock["egm_quality_level"] = (b) => `game.quality.level = ${b.getFieldValue("LEVEL")};\n`;
gen.forBlock["egm_quality_get"] = (b) => [`game.quality.${b.getFieldValue("KEY")}`, Order.MEMBER];
gen.forBlock["egm_scenario"] = (b) => `await game.scenario.play(${name(b)});\nloops = 0;\n`;
gen.forBlock["egm_template_on"] = (b) => `game.template.on(${arg(b, "T", "obj")}, ${field(b, "EVENT")}, ${later(b)});\n`;
gen.forBlock["egm_template_door"] = (b) => `game.template.${b.getFieldValue("DO")}(${arg(b, "T", "obj")});\n`;
gen.forBlock["egm_template_damage"] = (b) => `game.template.damage(${arg(b, "T", "obj")}, ${arg(b, "N", "1")});\n`;
gen.forBlock["egm_particle_play"] = (b) => `game.template.${b.getFieldValue("DO")}(${arg(b, "T", "obj")});\n`;
gen.forBlock["egm_particle_emit"] = (b) => `game.template.emit(${arg(b, "T", "obj")}, ${arg(b, "N", "10")});\n`;
gen.forBlock["egm_template_set"] = (b) => `game.template.set(${arg(b, "T", "obj")}, ${field(b, "KEY")}, ${arg(b, "VALUE", "''")});\n`;
gen.forBlock["egm_template_get"] = (b) => [`game.template.get(${arg(b, "T", "obj")}, ${field(b, "KEY")})`, Order.FUNCTION_CALL];
gen.forBlock["egm_alert"] = (b) => `await game.alert(${arg(b, "TEXT", "''")});\nloops = 0;\n`;
gen.forBlock["egm_notify"] = (b) => `game.notify(${arg(b, "TEXT", "''")});\n`;
gen.forBlock["egm_open_url"] = (b) => `game.openUrl(${arg(b, "TEXT", "''")});\n`;
gen.forBlock["egm_permission_ask"] = (b) => `await game.requestPermission('${b.getFieldValue("KIND")}');\nloops = 0;\n`;
gen.forBlock["egm_permission"] = (b) => [`(await game.requestPermission('${b.getFieldValue("KIND")}'))`, Order.ATOMIC];
gen.forBlock["egm_abe"] = () => "game.abeHiroshi();\n";
gen.forBlock["egm_fullscreen"] = () => "game.screen.fullscreen();\n";
gen.forBlock["egm_self"] = () => ["obj", Order.ATOMIC];
gen.forBlock["egm_find"] = (b) => [`game.find(${name(b)})`, Order.FUNCTION_CALL];
gen.forBlock["egm_move"] = (b) => {
  const [x, y, z] = vector(b);
  return `{\n  const p = ${object(b)}.position;\n  p.set(p.x + (${x}), p.y + (${y}), p.z + (${z}));\n}\n`;
};
gen.forBlock["egm_set_position"] = (b) => `${object(b)}.position.set(${vector(b).join(", ")});\n`;
gen.forBlock["egm_set_rotation"] = (b) => `${object(b)}.rotation.set(${vector(b).map((v) => `(${v}) * Math.PI / 180`).join(", ")});\n`;
gen.forBlock["egm_set_scale"] = (b) => `${object(b)}.scale.set(${vector(b).join(", ")});\n`;
gen.forBlock["egm_rotate"] = (b) => `${object(b)}.rotation.${b.getFieldValue("AXIS")} += (${arg(b, "DEG")}) * Math.PI / 180;\n`;
gen.forBlock["egm_get"] = (b) => {
  const prop = b.getFieldValue("PROP");
  const code = `${object(b)}.${prop}.${b.getFieldValue("AXIS")}`;
  return prop === "rotation" ? [`${code} * 180 / Math.PI`, Order.DIVISION] : [code, Order.MEMBER];
};
gen.forBlock["egm_distance"] = (b) => [`game.distance(${arg(b, "A", "obj")}, ${arg(b, "B", "obj")})`, Order.FUNCTION_CALL];
gen.forBlock["egm_look_at"] = (b) => `game.lookAt(${object(b)}, ${arg(b, "TO", "obj")});\n`;
const spawning = (b: Blockly.Block) => `game.spawn(${["NAME", "X", "Y", "Z"].map((n) => gen.valueToCode(b, n, Order.NONE) || (n === "NAME" ? "''" : "0")).join(", ")})`;
gen.forBlock["egm_spawn"] = (b) => `${spawning(b)};\n`;
gen.forBlock["egm_spawned"] = (b) => [spawning(b), Order.FUNCTION_CALL];
gen.forBlock["egm_clone"] = (b) => `game.clone(${object(b)});\n`;
gen.forBlock["egm_cloned"] = (b) => [`game.clone(${object(b)})`, Order.FUNCTION_CALL];
const creation = (b: Blockly.Block) => `game.create('${b.getFieldValue("SHAPE")}', ${vector(b).join(", ")})`;
gen.forBlock["egm_create"] = (b) => `${creation(b)};\n`;
gen.forBlock["egm_created"] = (b) => [creation(b), Order.FUNCTION_CALL];
gen.forBlock["egm_destroy"] = (b) => `game.destroy(${object(b)});\n`;
gen.forBlock["egm_load_level"] = (b) => `game.loadLevel(${name(b)});\n`;
gen.forBlock["egm_reload_level"] = () => "game.reloadLevel();\n";
gen.forBlock["egm_next_level"] = () => "game.nextLevel();\n";
gen.forBlock["egm_visible"] = (b) => `${object(b)}.visible = ${b.getFieldValue("ON")};\n`;
gen.forBlock["egm_set_prop"] = (b) => `${object(b)}.${b.getFieldValue("PROP")} = ${arg(b, "VALUE")};\n`;
gen.forBlock["egm_get_prop"] = (b) => [`${object(b)}.${b.getFieldValue("PROP")}`, Order.MEMBER];
gen.forBlock["egm_use_camera"] = (b) => `game.camera.use(${arg(b, "CAMERA", "1")});\n`;
gen.forBlock["egm_current_camera"] = () => ["game.camera.current", Order.MEMBER];
gen.forBlock["egm_set_shared"] = (b) => `game.vars[${name(b)}] = ${arg(b, "VALUE")};\n`;
gen.forBlock["egm_change_shared"] = (b) => `game.vars[${name(b)}] = (Number(game.vars[${name(b)}]) || 0) + (${arg(b, "VALUE")});\n`;
gen.forBlock["egm_set_local"] = (b) => `game.local[${name(b)}] = ${arg(b, "VALUE")};\n`;
gen.forBlock["egm_get_local"] = (b) => [`game.local[${name(b)}]`, Order.MEMBER];
gen.forBlock["egm_get_shared"] = (b) => [`game.vars[${name(b)}]`, Order.MEMBER];
gen.forBlock["egm_log"] = (b) => `game.log(${arg(b, "TEXT", "''")});\n`;
// ログ米は右クリックで、履歴と速さを設定する
type FlowBlock = Blockly.Block & { history?: boolean; speed?: number }; // speedが0なら自動
Object.assign(Blockly.Blocks["egm_flow_log"], {
  saveExtraState(this: FlowBlock) {
    return this.history === false || this.speed ? { history: this.history !== false, speed: this.speed || 0 } : null;
  },
  loadExtraState(this: FlowBlock, state: { history?: boolean; speed?: number }) {
    this.history = state.history !== false;
    this.speed = Number(state.speed) || 0;
  },
  customContextMenu(this: FlowBlock, menu: Array<{ text: string; enabled: boolean; callback(): void }>) {
    const change = (next: { history?: boolean; speed?: number }) => {
      const state = () => JSON.stringify({ history: this.history !== false, speed: this.speed || 0 });
      const before = state();
      Object.assign(this, next);
      Blockly.Events.fire(new (Blockly.Events.get(Blockly.Events.BLOCK_CHANGE))(this, "mutation", null, before, state()));
    };
    const ask = () => Blockly.dialog.prompt("流れる速さ(1秒あたりのpx)", String(this.speed || 200), (v) => {
      if (Number(v) > 0) change({ speed: Number(v) });
    });
    menu.push(
      { text: `${this.history === false ? "☐" : "☑"} 履歴に残す`, enabled: true, callback: () => change({ history: this.history === false }) },
      { text: `${this.speed ? "☐" : "☑"} 速さを長さに合わせて自動調節`, enabled: true, callback: () => change({ speed: this.speed ? 0 : 200 }) },
      { text: `速さを指定${this.speed ? `(今は${this.speed})` : ""}`, enabled: true, callback: ask });
  },
});
gen.forBlock["egm_flow_log"] = (b) => {
  const { history, speed } = b as FlowBlock;
  const options = [history === false ? "history: false" : "", speed ? `speed: ${speed}` : ""].filter(Boolean).join(", ");
  return `game.flowLog(${arg(b, "TEXT", "''")}${options && `, { ${options} }`});\n`;
};

// 待つ・構造体・ベクトル・BGMと効果音
const BGM = [["一時停止", "pauseBgm"], ["再開", "resumeBgm"], ["最初から再生", "restartBgm"], ["停止", "stopBgm"]];
const INFO = [["曲名", "title"], ["アーティスト", "artist"], ["アルバム", "album"], ["作曲者", "composer"], ["年", "year"],
  ["歌詞", "lyrics"], ["アルバム画像", "picture"], ["長さ(秒)", "duration"]];
const label = (name: string) => ({ type: "field_label_serializable", name, text: "" });

Blockly.common.defineBlocksWithJsonArray([
  { type: "egm_wait", tooltip: SYNC_HINTS.wait, message0: "%1 秒待つ", args0: [value("SEC", "Number")], colour: 120, ...statement },
  { type: "egm_command_start", message0: "指令 %1 が下ったら開始", args0: [{ type: "field_input", name: "NAME", text: "指令1" }], message1: "%1", args1: [{ type: "input_statement", name: "DO" }], colour: 20 },
  { type: "egm_command_send", message0: "指令 %1 を %2 に送る", args0: [value("NAME", "String"), { type: "input_value", name: "TARGET" }], colour: 20, ...statement, inputsInline: true },
  { type: "egm_command_all", message0: "全員", output: null, colour: 20 },
  { type: "egm_wait_until", message0: "%1 になるまで待つ", args0: [value("COND", "Boolean")], colour: 120, ...statement },
  { type: "egm_wait_while", message0: "%1 の間は待つ", args0: [value("COND", "Boolean")], colour: 120, ...statement },
  { type: "egm_timer", message0: "タイマー %1 を %2", args0: [value("NAME", "String"), dropdown("DO", [["開始", "start"], ["停止", "stop"], ["再開", "resume"], ["リセット", "reset"]])], colour: 120, ...statement, inputsInline: true },
  { type: "egm_timer_time", message0: "タイマー %1 の秒数", args0: [value("NAME", "String")], output: "Number", inputsInline: true, colour: 120 },
  { type: "egm_after", message0: "%1 秒後に実行", args0: [value("SEC", "Number")], message1: "%1", args1: [{ type: "input_statement", name: "DO" }], colour: 120, ...statement },
  { type: "egm_every", message0: "%1 秒ごとに繰り返し実行(タイマー名 %2)", args0: [value("SEC", "Number"), value("NAME", "String")], message1: "%1", args1: [{ type: "input_statement", name: "DO" }], colour: 120, ...statement, inputsInline: true },
  { type: "egm_struct_new", message0: "新しい %1", args0: [label("NAME")], output: null, colour: 260 },
  { type: "egm_struct_get", message0: "%1 の %2", args0: [value("S"), label("FIELD")], output: null, inputsInline: true, colour: 260 },
  { type: "egm_struct_set", message0: "%1 の %2 を %3 にする", args0: [value("S"), label("FIELD"), value("VALUE")], colour: 260, ...statement },
  { type: "egm_vec", message0: "ベクトル X %1 Y %2 Z %3", args0: [value("X", "Number"), value("Y", "Number"), value("Z", "Number")], output: null, inputsInline: true, colour: 260 },
  { type: "egm_vec_get", message0: "%1 の %2", args0: [value("V"), dropdown("AXIS", AXES)], output: "Number", inputsInline: true, colour: 260 },
  { type: "egm_bgm", message0: "BGMとして %1 を再生", args0: [value("NAME", "String")], colour: 290, ...statement },
  { type: "egm_se", message0: "効果音として %1 を再生", args0: [value("NAME", "String")], colour: 290, ...statement },
  { type: "egm_se_stop", message0: "効果音をすべて停止", colour: 290, ...statement },
  { type: "egm_bgm_control", message0: "BGMを %1", args0: [dropdown("DO", BGM)], colour: 290, ...statement },
  { type: "egm_bgm_skip", message0: "BGMを %1 秒 %2", args0: [value("SEC", "Number"), dropdown("DIR", [["進める", "1"], ["戻す", "-1"]])], colour: 290, ...statement },
  { type: "egm_bgm_seek", message0: "BGMを %1 秒の位置に移動", args0: [value("SEC", "Number")], colour: 290, ...statement },
  { type: "egm_bgm_time", tooltip: SYNC_HINTS.bgmTime, message0: "BGMの再生位置(秒)", output: "Number", colour: 290 },
  { type: "egm_lyric", message0: "%1 の歌詞 %2 番目の %3", args0: [value("NAME", "String"), value("N", "Number"), dropdown("WHAT", [["時刻(秒)", "lyricTime"], ["直前との差(秒)", "lyricGap"], ["文字", "lyricText"]])], output: null, inputsInline: true, colour: 290 },
  { type: "egm_lyric_count", message0: "%1 の歌詞のフレーズ数", args0: [value("NAME", "String")], output: "Number", inputsInline: true, colour: 290 },
  { type: "egm_audio_info", message0: "%1 の %2", args0: [value("NAME", "String"), dropdown("KEY", INFO)], output: null, inputsInline: true, colour: 290 },
]);

const field = (b: Blockly.Block, name: string) => JSON.stringify(b.getFieldValue(name));
gen.forBlock["egm_wait"] = (b) => `await game.wait(${arg(b, "SEC")});\nloops = 0;\n`;
// 条件の中で待つ関数を呼ぶ場合は、asyncにする
const condition = (b: Blockly.Block) => {
  const code = arg(b, "COND", "false");
  return `${code.includes("await ") ? "async " : ""}() => (${code})`;
};
gen.forBlock["egm_wait_until"] = (b) => `await game.waitUntil(${condition(b)});\nloops = 0;\n`;
gen.forBlock["egm_wait_while"] = (b) => `await game.waitWhile(${condition(b)});\nloops = 0;\n`;
gen.forBlock["egm_command_send"] = (b) => {
  const target = arg(b, "TARGET", "null");
  return `game.command.send(${name(b)}${target === "null" ? "" : `, ${target}`});\n`;
};
gen.forBlock["egm_command_all"] = () => ["null", Order.ATOMIC];
gen.forBlock["egm_command_start"] = () => "";
gen.forBlock["egm_timer"] = (b) => `game.timer.${b.getFieldValue("DO")}(${name(b)});\n`;
gen.forBlock["egm_timer_time"] = (b) => [`game.timer.time(${name(b)})`, Order.FUNCTION_CALL];
const later = (b: Blockly.Block) => `async () => {\n  loops = 0;\n${gen.statementToCode(b, "DO")}}`;
gen.forBlock["egm_after"] = (b) => `game.after(${arg(b, "SEC")}, ${later(b)});\n`;
gen.forBlock["egm_every"] = (b) => `game.every(${arg(b, "SEC")}, ${later(b)}, ${name(b)});\n`;
gen.forBlock["egm_struct_new"] = (b) => [`game.struct(${field(b, "NAME")})`, Order.FUNCTION_CALL];
gen.forBlock["egm_struct_get"] = (b) => [`(${arg(b, "S", "null")})[${field(b, "FIELD")}]`, Order.MEMBER];
gen.forBlock["egm_struct_set"] = (b) => `;(${arg(b, "S", "null")})[${field(b, "FIELD")}] = ${arg(b, "VALUE")};\n`;
gen.forBlock["egm_vec"] = (b) => [`({ x: ${arg(b, "X")}, y: ${arg(b, "Y")}, z: ${arg(b, "Z")} })`, Order.ATOMIC];
gen.forBlock["egm_vec_get"] = (b) => [`(${arg(b, "V", "null")}).${b.getFieldValue("AXIS")}`, Order.MEMBER];
gen.forBlock["egm_bgm"] = (b) => `game.audio.bgm(${name(b)});\n`;
gen.forBlock["egm_se"] = (b) => `game.audio.se(${name(b)});\n`;
gen.forBlock["egm_se_stop"] = () => "game.audio.stopSe();\n";
gen.forBlock["egm_bgm_control"] = (b) => `game.audio.${b.getFieldValue("DO")}();\n`;
gen.forBlock["egm_bgm_skip"] = (b) => `game.audio.skipBgm((${arg(b, "SEC")}) * ${b.getFieldValue("DIR")});\n`;
gen.forBlock["egm_bgm_seek"] = (b) => `game.audio.seekBgm(${arg(b, "SEC")});\n`;
gen.forBlock["egm_bgm_time"] = () => ["game.audio.bgmTime()", Order.FUNCTION_CALL];
// 選んでいる項目に合わせてヒントを変える
Object.assign(Blockly.Blocks["egm_lyric"], {
  onchange(this: Blockly.Block) {
    this.setTooltip(SYNC_HINTS[this.getFieldValue("WHAT")] ?? SYNC_HINTS.lyricTime);
  },
});
gen.forBlock["egm_lyric"] = (b) => [`game.audio.${b.getFieldValue("WHAT")}(${name(b)}, ${arg(b, "N", "1")})`, Order.FUNCTION_CALL];
gen.forBlock["egm_lyric_count"] = (b) => [`game.audio.lyricCount(${name(b)})`, Order.FUNCTION_CALL];
gen.forBlock["egm_audio_info"] = (b) => [`game.audio.info(${name(b)})[${field(b, "KEY")}]`, Order.MEMBER];

// 音量、色、テキストの揃えとフォント、面の画像・動画
const ON_OFF = [["オン", "true"], ["オフ", "false"]];
const VOLUME = [["BGM", "bgm"], ["効果音", "se"], ["環境音", "ambient"], ["動画", "video"], ["すべて", "all"]];
const COLORS = [["白", "#ffffff"], ["黒", "#000000"], ["灰", "#808080"], ["赤", "#e53935"], ["橙", "#fb8c00"], ["黄", "#fdd835"],
  ["緑", "#43a047"], ["水色", "#29b6f6"], ["青", "#1e6fe0"], ["紫", "#8e44ad"], ["桃", "#f06292"]];
const FACE = [["すべての面", "all"], ["前", "front"], ["後ろ", "back"], ["右", "right"], ["左", "left"], ["上", "top"], ["下", "bottom"], ["側面", "side"]];
const TEXT_ALIGN = [["左揃え", "left"], ["中央揃え", "center"], ["右揃え", "right"]];
const TEXT_FONT = Object.entries(FONTS).map(([id, label]) => [label, id]);
const set = (type: string, message0: string, args0: object[], colour: number) => ({ type, message0, args0, colour, ...statement });
const get = (type: string, message0: string, args0: object[], colour: number, output: string | null = null) =>
  ({ type, message0, args0, colour, output, inputsInline: true });

Blockly.common.defineBlocksWithJsonArray([
  set("egm_volume", "%1 の音量を %2 %にする", [dropdown("KIND", VOLUME), value("VALUE", "Number")], 290),
  get("egm_newline", "改行", [], 160, "String"),
  get("egm_color", "色 %1", [dropdown("COLOR", COLORS)], 20, "String"),
  set("egm_text_align", "%1 の文字を %2 にする", [target, dropdown("VALUE", TEXT_ALIGN)], 20),
  set("egm_text_font", "%1 のフォントを %2 にする", [target, dropdown("VALUE", TEXT_FONT)], 20),
  set("egm_media_show", "%1 の %2 に %3 を表示", [target, dropdown("FACE", FACE), value("NAME", "String")], 330),
  set("egm_media_turn", "%1 の %2 の画像の向きを %3 度にする", [target, dropdown("FACE", FACE), value("DEG", "Number")], 330),
  set("egm_media_hide", "%1 の %2 の画像・動画を消す", [target, dropdown("FACE", FACE)], 330),
  set("egm_media_control", "%1 の動画を %2", [target, dropdown("DO", [["一時停止", "pause"], ["再開", "resume"], ["最初から再生", "restart"], ["停止", "stop"]])], 330),
  set("egm_media_skip", "%1 の動画を %2 秒 %3", [target, value("SEC", "Number"), dropdown("DIR", [["進める", "1"], ["戻す", "-1"]])], 330),
  set("egm_media_seek", "%1 の動画を %2 秒の位置に移動", [target, value("SEC", "Number")], 330),
  set("egm_media_volume", "%1 の動画の音量を %2 %にする", [target, value("VALUE", "Number")], 330),
  set("egm_media_flag", "%1 の動画の %2 を %3 にする", [target, dropdown("KEY", [["ループ", "loop"], ["消音", "mute"]]), dropdown("ON", ON_OFF)], 330),
  get("egm_media_get", "%1 の動画の %2", [target, dropdown("KEY", [["再生位置(秒)", "time"], ["長さ(秒)", "duration"]])], 330, "Number"),
]);

const choice = (b: Blockly.Block, name: string) => b.getFieldValue(name) as string;
const call = (code: string): [string, Order] => [code, Order.FUNCTION_CALL];
gen.forBlock["egm_volume"] = (b) => `game.audio.volume('${choice(b, "KIND")}', ${arg(b, "VALUE", "100")});\n`;
gen.forBlock["egm_newline"] = () => ["'\\n'", Order.ATOMIC];
gen.forBlock["egm_color"] = (b) => [`'${choice(b, "COLOR")}'`, Order.ATOMIC];
gen.forBlock["egm_text_align"] = (b) => `${object(b)}.align = '${choice(b, "VALUE")}';\n`;
gen.forBlock["egm_text_font"] = (b) => `${object(b)}.font = '${choice(b, "VALUE")}';\n`;
gen.forBlock["egm_media_show"] = (b) => `game.media.show(${object(b)}, ${name(b)}, '${choice(b, "FACE")}');\n`;
gen.forBlock["egm_media_turn"] = (b) => `game.media.turn(${object(b)}, ${arg(b, "DEG", "0")}, '${choice(b, "FACE")}');\n`;
gen.forBlock["egm_media_hide"] = (b) => `game.media.hide(${object(b)}, '${choice(b, "FACE")}');\n`;
gen.forBlock["egm_media_control"] = (b) => `game.media.${choice(b, "DO")}(${object(b)});\n`;
gen.forBlock["egm_media_skip"] = (b) => `game.media.skip(${object(b)}, (${arg(b, "SEC")}) * ${choice(b, "DIR")});\n`;
gen.forBlock["egm_media_seek"] = (b) => `game.media.seek(${object(b)}, ${arg(b, "SEC")});\n`;
gen.forBlock["egm_media_volume"] = (b) => `game.media.volume(${object(b)}, ${arg(b, "VALUE", "100")});\n`;
gen.forBlock["egm_media_flag"] = (b) => `game.media.${choice(b, "KEY")}(${object(b)}, ${choice(b, "ON")});\n`;
gen.forBlock["egm_media_get"] = (b) => call(`game.media.${choice(b, "KEY")}(${object(b)})`);

// 繰り返し全部に「実行中でも次を始める」チェックを付ける(変換はcompile.ts)
export const LOOPS = ["controls_repeat", "controls_repeat_ext", "controls_whileUntil", "controls_for", "controls_forEach"];
for (const type of LOOPS) {
  const definition = Blockly.Blocks[type];
  const init = definition.init as (this: Blockly.Block) => void;
  definition.init = function (this: Blockly.Block) {
    init.call(this);
    this.appendDummyInput("AGAIN_ROW").appendField("実行中でも次を始める").appendField(new Blockly.FieldCheckbox(false), "AGAIN");
    this.moveInputBefore("AGAIN_ROW", "DO");
  };
}

// コメント。メモを書くだけで、何も実行しない
Blockly.common.defineBlocksWithJsonArray([
  { type: "egm_comment", message0: "// %1", args0: [{ type: "field_input", name: "TEXT", text: "コメント" }], colour: "#6b7280", ...statement },
]);
gen.forBlock["egm_comment"] = (b) => `// ${String(b.getFieldValue("TEXT")).replace(/[\r\n\u2028\u2029]+/g, " ")}\n`;

// 押されたキーの取得と、名前での指定
Blockly.common.defineBlocksWithJsonArray([
  { type: "egm_key_last", message0: "今押されたキー", output: "String", colour: 180 },
  { type: "egm_key_named", message0: "%1 という名前のキー %2", args0: [value("NAME", "String"), dropdown("EDGE", [["が押されている", "isDown"], ["を押した瞬間", "isPressed"], ["を離した瞬間", "isReleased"]])], output: "Boolean", colour: 180, inputsInline: true },
]);
gen.forBlock["egm_key_last"] = () => ["game.input.lastPressed()", Order.FUNCTION_CALL];
gen.forBlock["egm_key_named"] = (b) => [`game.input.${b.getFieldValue("EDGE")}(String(${arg(b, "NAME", "''")}))`, Order.FUNCTION_CALL];

// 引数: キーやボタンの名前を値として選ぶ
Blockly.common.defineBlocksWithJsonArray([
  { type: "egm_key_name", message0: "キー %1", args0: [dropdown("KEY", KEYS)], output: "String", colour: 180 },
  { type: "egm_button_name", message0: "マウスの %1 ボタン", args0: [dropdown("BUTTON", [["左", "Mouse0"], ["中央", "Mouse1"], ["右", "Mouse2"]])], output: "String", colour: 180 },
]);
gen.forBlock["egm_key_name"] = (b) => [`'${b.getFieldValue("KEY")}'`, Order.ATOMIC];
gen.forBlock["egm_button_name"] = (b) => [`'${b.getFieldValue("BUTTON")}'`, Order.ATOMIC];

// 「変数」ジャンルの変数の型と初期値。Blocklyの変数とは別に、IDごとに保存する
export const varTypes = new WeakMap<Blockly.Workspace, Record<string, { type: VariableType; value: number | string | boolean }>>();
Blockly.serialization.registry.register("egmVarTypes", {
  priority: 90,
  save(workspace: Blockly.Workspace) {
    const kept = Object.entries(varTypes.get(workspace) ?? {}).filter(([id]) => workspace.getVariableMap().getVariableById(id));
    return kept.length ? Object.fromEntries(kept) : null;
  },
  load(state, workspace: Blockly.Workspace) { varTypes.set(workspace, state as NonNullable<ReturnType<typeof varTypes.get>>); },
  clear(workspace: Blockly.Workspace) { varTypes.delete(workspace); },
});
