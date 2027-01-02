// 追加メニューの中身。categoryは何段でも入れ子にできる
import { randomGreeting } from "../core/greetings";
import { RICKROLL_URL } from "../core/recommended";
import * as Blockly from "blockly/core";
import { PHYSICS_BLOCKS } from "./physicsblocks";
import type { ProjectFile } from "../core/files";
import { parseStruct, structName } from "../core/struct";

export interface Assets { structs: ProjectFile[]; sounds: string[]; media: string[]; objects: string[]; levels: string[]; commands: string[]; objroids: string[] }

type State = Blockly.serialization.blocks.State;
export type Entry =
  | { label: string; children: () => Entry[] }
  | { label: string; block: State }
  | { label: string; action: () => void };

const folder = (label: string, ...list: Entry[]) => ({ label, children: () => list });
const num = (n: number) => ({ shadow: { type: "math_number", fields: { NUM: n } } });
const str = (s: string) => ({ shadow: { type: "text", fields: { TEXT: s } } });
const me = { shadow: { type: "egm_self" } };
const item = (label: string, type: string, rest: Omit<State, "type"> = {}): Entry => ({ label, block: { type, ...rest } });
const xyz = (label: string, type: string, n = 0) => item(label, type, { inputs: { T: me, X: num(n), Y: num(n), Z: num(n) } });

/** 物理のブロックを細かいジャンルに分ける。どこにも入れていないものは「その他」 */
function physics(): Entry[] {
  const groups: [string, string[]][] = [
    ["基本の設定", ["enable", "type", "mass", "shape", "group", "ccd", "sleep", "wake"]],
    ["重力", ["gscale", "gravity"]],
    ["力を加える", ["force", "impulse", "torque", "spin"]],
    ["速度", ["setv", "setw", "velocity", "angular"]],
    ["材質・すり抜け", ["friction", "restitution", "damping", "solid", "ghost"]],
    ["接触を調べる", ["touching", "colliding", "contacts", "point", "normal", "grounded"]],
    ["周りを調べる", ["ray", "sphere", "info"]],
    ["ジョイント", ["joint", "unjoint", "limits"]],
    ["磁力", ["magnet"]],
  ];
  const used = new Set(groups.flatMap(([, keys]) => keys));
  const entry = (key: string): Entry => {
    const def = PHYSICS_BLOCKS[key];
    const inputs: Record<string, object> = {};
    def.args.forEach((arg, i) => {
      if (arg === "obj") inputs[`A${i}`] = me;
      else if (arg === "num") inputs[`A${i}`] = num(1);
      else if (arg === "bool") inputs[`A${i}`] = { shadow: { type: "logic_boolean", fields: { BOOL: "TRUE" } } };
      else if (arg === "vec") ["X", "Y", "Z"].forEach((axis) => (inputs[`A${i}${axis}`] = num(axis === "Y" ? 5 : 0)));
    });
    return item(def.label.replace(/%\d/g, "…"), `egm_phys_${key}`, { inputs: inputs as never });
  };
  return [...groups, ["その他", Object.keys(PHYSICS_BLOCKS).filter((k) => !used.has(k))] as [string, string[]]]
    .map(([label, keys]): [string, string[]] => [label, keys.filter((k) => k in PHYSICS_BLOCKS)])
    .filter(([, keys]) => keys.length)
    .map(([label, keys]) => folder(label, ...keys.map(entry)));
}

export function catalog(ws: Blockly.WorkspaceSvg, assets: Assets): Entry[] {
  const structs = (): Entry[] => [
    ...assets.structs.map((file) => {
      const name = structName(file);
      let fields: { name: string }[] = [];
      try { fields = parseStruct(file.code); } catch { /* 読めない構造体は項目なし */ }
      return folder(name,
        item(`新しい ${name}`, "egm_struct_new", { fields: { NAME: name } }),
        ...fields.flatMap((f) => [
          item(`${f.name} を取り出す`, "egm_struct_get", { fields: { FIELD: f.name } }),
          item(`${f.name} を書き換える`, "egm_struct_set", { fields: { FIELD: f.name } }),
        ]));
    }),
    item("一方通行: ベクトルを作る", "egm_vec", { inputs: { X: num(0), Y: num(0), Z: num(0) } }),
    item("一方通行: ベクトルのX・Y・Z", "egm_vec_get"),
  ];
  const audio = (): Entry[] => {
    const names = assets.sounds.length ? assets.sounds : ["music.mp3"];
    const each = (label: string, type: string) => folder(label,
      ...names.map((n) => item(n, type, { inputs: { NAME: str(n) } })));
    return [
      each("BGMを再生", "egm_bgm"), each("効果音を再生", "egm_se"),
      item("BGMを一時停止・再開・最初から・停止", "egm_bgm_control"),
      item("BGMを秒数だけ進める・戻す", "egm_bgm_skip", { inputs: { SEC: num(10) } }),
      item("BGMを指定の秒へ移動", "egm_bgm_seek", { inputs: { SEC: num(30) } }),
      item("BGMの再生位置", "egm_bgm_time"),
      item("効果音をすべて停止", "egm_se_stop"),
      item("音量を変える", "egm_volume", { inputs: { VALUE: num(50) } }),
      each("曲の情報", "egm_audio_info"),
      folder("歌詞の時刻", ...names.map((n) => item(n, "egm_lyric", { inputs: { NAME: str(n), N: num(1) } }))),
      each("歌詞のフレーズ数", "egm_lyric_count"),
    ];
  };
  const media = (): Entry[] => {
    const names = assets.media.length ? assets.media : ["movie.mp4"];
    const on = (label: string, type: string, rest: Omit<State, "type"> = {}) => item(label, type, { ...rest, inputs: { T: me, ...rest.inputs } });
    return [
      folder("面に表示する", ...names.map((n) => on(n, "egm_media_show", { inputs: { NAME: str(n) } }))),
      on("画像・動画を消す", "egm_media_hide"),
      on("画像の向きを変える", "egm_media_turn", { inputs: { DEG: num(90) } }),
      on("アルバム画像を面に表示", "egm_media_show", { inputs: { NAME: { shadow: { type: "egm_audio_info", fields: { KEY: "picture" }, inputs: { NAME: str(assets.sounds[0] ?? "song.mp3") } } } } }),
      on("動画を一時停止・再開・最初から・停止", "egm_media_control"),
      on("動画を秒数だけ進める・戻す", "egm_media_skip", { inputs: { SEC: num(10) } }),
      on("動画を指定の秒へ移動", "egm_media_seek", { inputs: { SEC: num(30) } }),
      on("動画の再生位置・長さ", "egm_media_get"),
      on("動画の音量", "egm_media_volume", { inputs: { VALUE: num(50) } }),
      on("動画のループ・消音", "egm_media_flag"),
    ];
  };
  const prop = (label: string, key: string, value: object) =>
    item(label, "egm_set_prop", { fields: { PROP: key }, inputs: { T: me, VALUE: value as NonNullable<State["inputs"]>[string] } });
  const variables = (): Entry[] => [
    { label: "＋ 変数を作る", action: () => Blockly.Variables.createVariableButtonHandler(ws) },
    ...ws.getVariableMap().getAllVariables().map((v) => {
      const fields = { VAR: { id: v.getId() } };
      return folder(v.getName(),
        item(`${v.getName()} を〜にする`, "variables_set", { fields, inputs: { VALUE: num(0) } }),
        item(`${v.getName()} を〜増やす`, "math_change", { fields, inputs: { DELTA: num(1) } }),
        item(`${v.getName()} の値`, "variables_get", { fields }));
    }),
  ];
  const functions = (): Entry[] => {
    const [plain, returning] = Blockly.Procedures.allProcedures(ws);
    const call = (type: string) => ([name, params]: [string, string[], boolean]) =>
      item(`${name} を呼ぶ`, type, { extraState: { name, params } });
    return [
      item("関数を作る", "procedures_defnoreturn"),
      item("値を返す関数を作る", "procedures_defreturn"),
      ...plain.map(call("procedures_callnoreturn")),
      ...returning.map(call("procedures_callreturn")),
    ];
  };

  return [
    folder("イベント",
      item("開始したとき", "egm_start"),
      item("毎フレーム", "egm_update"),
      item("前のフレームからの秒数", "egm_dt")),
    folder("入力",
      folder("キーボード", item("キーが押されている", "egm_key"), item("キーを押した・離した瞬間", "egm_key_edge"),
      item("今押されたキー", "egm_key_last")),
      folder("引数(キー・ボタンの指定)",
        item("引数で指定したキーが押されている", "egm_key_named", { inputs: { NAME: { shadow: { type: "egm_key_name" } } } }),
        item("キーの名前", "egm_key_name"), item("マウスボタンの名前", "egm_button_name"), item("今押されたキー", "egm_key_last")),
      folder("マウス", item("ボタン", "egm_mouse_button"), item("位置・移動量・ホイール", "egm_mouse")),
      folder("画面", item("画面の幅・高さ", "egm_screen"), item("全画面表示にする", "egm_fullscreen"))),
    folder("オブジェクト",
      folder("対象",
        item("このオブジェクト", "egm_self"),
        item("名前で探す", "egm_find", { inputs: { NAME: str("立方体") } }),
        folder("今のレベルのオブジェクトから選ぶ", ...assets.objects.map((n) => item(n, "egm_find", { inputs: { NAME: str(n) } })))),
      folder("動かす",
        folder("移動", xyz("移動する", "egm_move"), xyz("白井ブロック(位置を決める)", "egm_set_position")),
        folder("回転",
          item("軸を指定して回転する", "egm_rotate", { fields: { AXIS: "y" }, inputs: { T: me, DEG: num(90) } }),
          xyz("回転を決める", "egm_set_rotation")),
        folder("大きさ", xyz("拡大率を決める", "egm_set_scale", 1))),
      folder("調べる", item("位置・回転・拡大率", "egm_get", { inputs: { T: me } }),
        item("名前・色などの値", "egm_get_prop", { inputs: { T: me } }),
        item("2つの間の距離", "egm_distance", { inputs: { A: me, B: { shadow: { type: "egm_find", inputs: { NAME: str("立方体") } } } } })),
      folder("向き", item("対象の方に向ける", "egm_look_at", { inputs: { T: me, TO: { shadow: { type: "egm_find", inputs: { NAME: str("立方体") } } } } })),
      folder("カメラ",
        item("番号でカメラを切り替える", "egm_use_camera", { inputs: { CAMERA: num(1) } }),
        item("名前でカメラを切り替える", "egm_use_camera", { inputs: { CAMERA: str("カメラ1") } }),
        item("使用中のカメラ", "egm_current_camera"),
        item("視野角を決める", "egm_set_prop", { fields: { PROP: "fov" }, inputs: { T: { shadow: { type: "egm_current_camera" } }, VALUE: num(60) } }),
        item("平行投影にする・戻す", "egm_set_prop", { fields: { PROP: "ortho" }, inputs: { T: { shadow: { type: "egm_current_camera" } }, VALUE: { shadow: { type: "logic_boolean" } } } })),
      folder("値を決める",
        item("色を選ぶ", "egm_color"),
        item("名前を決める", "egm_set_prop", { fields: { PROP: "name" }, inputs: { T: me, VALUE: str("新しい名前") } }),
        item("色を決める", "egm_set_prop", { fields: { PROP: "color" }, inputs: { T: me, VALUE: str("#ff0000") } }),
        item("音の設定を決める", "egm_set_prop", { fields: { PROP: "muted" }, inputs: { T: me, VALUE: { shadow: { type: "logic_boolean" } } } })),
      folder("見た目", item("表示する・隠す", "egm_visible", { inputs: { T: me } })),
      folder("テキスト",
        prop("内容を決める", "text", str("こんにちは")),
        prop("フォントサイズを決める", "fontSize", num(48)),
        prop("文字色を決める", "color", { shadow: { type: "egm_color", fields: { COLOR: "#ffffff" } } }),
        prop("背景色を決める", "background", { shadow: { type: "egm_color", fields: { COLOR: "#000000" } } }),
        prop("背景の表示を切り替える", "showBackground", { shadow: { type: "logic_boolean" } }),
        prop("太字を切り替える", "bold", { shadow: { type: "logic_boolean" } }),
        prop("斜体を切り替える", "italic", { shadow: { type: "logic_boolean" } }),
        prop("縁取りの太さを決める", "outline", num(4)),
        prop("縁取りの色を決める", "outlineColor", { shadow: { type: "egm_color", fields: { COLOR: "#000000" } } }),
        prop("行間を決める", "lineHeight", num(1.3)),
        item("文字揃え", "egm_text_align", { inputs: { T: me }, fields: { VALUE: "center" } }),
        item("フォント", "egm_text_font", { inputs: { T: me } }),
        item("テキストの内容などを調べる", "egm_get_prop", { fields: { PROP: "text" }, inputs: { T: me } }))),
    folder("レベル",
      item("名前を指定して移動", "egm_load_level", { inputs: { NAME: str("レベル2") } }),
      folder("レベルを選んで移動", ...assets.levels.map((n) => item(n, "egm_load_level", { inputs: { NAME: str(n) } }))),
      item("今のレベルをやり直す", "egm_reload_level"),
      item("次のレベルに移動", "egm_next_level")),
    folder("生成",
      item("複製する", "egm_clone", { inputs: { T: me } }),
      item("複製したもの(値)", "egm_cloned", { inputs: { T: me } }),
      folder("人造物体を生成", ...assets.objroids.flatMap((n) => [
        item(`${n} を生成`, "egm_spawn", { inputs: { NAME: str(n), X: num(0), Y: num(1), Z: num(0) } }),
        item(`生成した ${n}(値)`, "egm_spawned", { inputs: { NAME: str(n), X: num(0), Y: num(1), Z: num(0) } })])),
      item("基本図形を作る", "egm_create", { inputs: { X: num(0), Y: num(1), Z: num(0) } }),
      item("作った基本図形(値)", "egm_created", { inputs: { X: num(0), Y: num(1), Z: num(0) } }),
      item("削除する", "egm_destroy", { inputs: { T: me } })),
    folder("テンプレート",
      item("出来事が起きたら", "egm_template_on", { inputs: { T: me } }),
      item("ドアを開く・閉じる", "egm_template_door", { inputs: { T: me } }),
      item("ダメージを与える", "egm_template_damage", { inputs: { T: me, N: num(1) } }),
      item("パーティクルを出し始める・止める", "egm_particle_play", { inputs: { T: me } }),
      item("パーティクルを指定の数だけ出す", "egm_particle_emit", { inputs: { T: me, N: num(30) } }),
      item("設定を変える", "egm_template_set", { inputs: { T: me, VALUE: num(1) } }),
      item("設定を調べる", "egm_template_get", { inputs: { T: me } })),
    item("コメント(メモ書き)", "egm_comment"),
    { label: "画像・動画", children: media },
    { label: "音", children: audio },
    { label: "構造体・一方通行(アクセラレータ)", children: structs },
    folder("UI",
      folder("UIのイベント",
        item("ボタンが押されたとき", "egm_ui_click"),
        item("入力欄・チェックなどの値が変わったとき", "egm_ui_input")),
      folder("画面の切り替え",
        item("UIを切り替える", "egm_ui_change"),
        item("UIを重ねて表示", "egm_ui_show"),
        item("UIを閉じる", "egm_ui_close"),
        item("前のUIに戻る", "egm_ui_back"),
        item("UIの表示順を変える", "egm_ui_order", { inputs: { N: num(1) } })),
      folder("レイヤー",
        item("レイヤーを表示・隠す", "egm_ui_layer"),
        item("レイヤーの順番を変える", "egm_ui_layer_order", { inputs: { N: num(0) } })),
      folder("部品",
        item("部品の文字や値を変える", "egm_ui_set", { inputs: { VALUE: str("テキスト") } }),
        item("部品の文字・文字数・行数・値を取り出す", "egm_ui_get"))),
    folder("物理",
      folder("当たりのイベント",
        item("当たり始めたとき", "egm_phys_start"), item("離れたとき", "egm_phys_end"), item("ぶつかった相手", "egm_phys_other")),
      ...physics()),
    folder("指令",
      item("指令が下ったら開始", "egm_command_start"),
      item("指令を送る", "egm_command_send", { inputs: { NAME: str("指令1"), TARGET: { shadow: { type: "egm_command_all" } } } }),
      folder("送り先", item("全員", "egm_command_all"), item("このオブジェクト", "egm_self"), item("名前で探す", "egm_find", { inputs: { NAME: str("立方体") } }),
        ...assets.objects.map((n) => item(n, "egm_find", { inputs: { NAME: str(n) } }))),
      ...assets.commands.map((n) => folder(`指令「${n}」`,
        item(`「${n}」が下ったら開始`, "egm_command_start", { fields: { NAME: n } }),
        item(`「${n}」を送る`, "egm_command_send", { inputs: { NAME: str(n), TARGET: { shadow: { type: "egm_command_all" } } } })))),
    folder("制御",
      folder("待つ",
        item("秒待つ", "egm_wait", { inputs: { SEC: num(1) } }),
        item("条件がtrueになるまで待つ", "egm_wait_until"),
        item("条件がtrueの間は待つ", "egm_wait_while")),
      folder("タイマー",
        item("タイマーを開始・停止・再開・リセット", "egm_timer", { inputs: { NAME: str("タイマー1") } }),
        item("タイマーの秒数", "egm_timer_time", { inputs: { NAME: str("タイマー1") } }),
        item("秒後に実行", "egm_after", { inputs: { SEC: num(3) } }),
        item("秒ごとに繰り返し実行", "egm_every", { inputs: { SEC: num(1), NAME: str("繰り返し1") } })),
      folder("条件",
        item("もし", "controls_if"),
        item("もし・でなければ", "controls_if", { extraState: { hasElse: true } })),
      folder("繰り返し",
        item("回数を指定して繰り返す", "controls_repeat_ext", { inputs: { TIMES: num(10) } }),
        item("条件の間繰り返す", "controls_whileUntil"),
        item("数を数えながら繰り返す", "controls_for", { inputs: { FROM: num(1), TO: num(10), BY: num(1) } }),
        item("繰り返しを抜ける・次へ進む", "controls_flow_statements"))),
    folder("計算",
      folder("数値",
        item("数", "math_number"),
        item("足し算などの四則演算", "math_arithmetic", { inputs: { A: num(1), B: num(1) } }),
        item("割った余り", "math_modulo", { inputs: { DIVIDEND: num(10), DIVISOR: num(3) } }),
        item("平方根・絶対値など", "math_single", { inputs: { NUM: num(9) } }),
        item("四捨五入・切り上げ・切り捨て", "math_round", { inputs: { NUM: num(3.1) } }),
        item("三角関数", "math_trig", { inputs: { NUM: num(45) } }),
        item("円周率などの定数", "math_constant"),
        item("範囲内に収める", "math_constrain", { inputs: { VALUE: num(50), LOW: num(1), HIGH: num(100) } })),
      folder("乱数",
        item("整数の乱数", "math_random_int", { inputs: { FROM: num(1), TO: num(100) } }),
        item("0〜1の乱数", "math_random_float")),
      folder("論理",
        item("比較", "logic_compare"),
        item("かつ・または", "logic_operation"),
        item("〜ではない", "logic_negate"),
        item("真・偽", "logic_boolean"),
        item("条件で値を選ぶ", "logic_ternary"))),
    folder("文字とリスト",
      folder("文字",
        item("文字", "text"),
        item("文字をつなげる", "text_join"),
        item("文字の長さ", "text_length"),
        item("改行(文字をつなげると一緒に使う)", "egm_newline")),
      folder("リスト",
        item("リストを作る", "lists_create_with"),
        item("リストの長さ", "lists_length"),
        item("リストから取り出す", "lists_getIndex"),
        item("リストを書き換える", "lists_setIndex"))),
    folder("変数",
      { label: "このスクリプトの変数", children: variables },
      folder("ゲーム全体の変数",
        item("ゲーム変数を決める", "egm_set_shared", { inputs: { NAME: str("score"), VALUE: num(0) } }),
        item("ゲーム変数を増やす", "egm_change_shared", { inputs: { NAME: str("score"), VALUE: num(1) } }),
        item("ゲーム変数の値", "egm_get_shared", { inputs: { NAME: str("score") } }),
        item("ローカル変数を決める", "egm_set_local", { inputs: { NAME: str("変数1"), VALUE: num(0) } }),
        item("ローカル変数の値", "egm_get_local", { inputs: { NAME: str("変数1") } }))),
    { label: "関数", children: functions },
    folder("便利機能", folder("エンジン開発者のおすすめ",
      item("リックロール", "egm_rickroll", { inputs: { URL: str(RICKROLL_URL) } }),
      item("これは「試練」だ", "egm_trial"),
      item("阿部寛のホームページ", "egm_abe"))),
    folder("シナリオ", item("再生して終わるまで待つ", "egm_scenario", { inputs: { NAME: str("story.sef") } })),
    folder("カウンター", item("増やす", "egm_counter_add", { inputs: { NAME: str("カウンター1"), VALUE: num(1) } }),
      item("値", "egm_counter_get", { inputs: { NAME: str("カウンター1") } }),
      item("0に戻す", "egm_counter_reset", { inputs: { NAME: str("カウンター1") } })),
    folder("画質・軽量化",
      folder("LOD",
        item("LODをON・OFF", "egm_lod_enable"),
        item("LODの距離を変える", "egm_lod_set", { inputs: { VALUE: num(15) } }),
        item("LODの今の設定(値)", "egm_lod_get")),
      folder("インスタンシング",
        item("インスタンシングをON・OFF", "egm_inst_enable"),
        item("まとめる個数を変える", "egm_inst_min", { inputs: { VALUE: num(10) } }),
        item("インスタンシングの今の設定(値)", "egm_inst_get")),
      folder("画質",
        item("画質の自動調整をON・OFF", "egm_quality_auto"),
        item("画質を選ぶ(自動はOFFになる)", "egm_quality_level"),
        item("画質の今の設定(値)", "egm_quality_get"))),
    folder("通知・URL・権限", item("アラートを表示", "egm_alert", { inputs: { TEXT: str("こんにちは") } }),
      item("通知を送る", "egm_notify", { inputs: { TEXT: str("こんにちは") } }),
      item("URLを開く", "egm_open_url", { inputs: { TEXT: str("https://example.com") } }),
      item("許可を求める", "egm_permission_ask"),
      item("許可を求めた結果(条件に使う)", "egm_permission")),
    folder("ログ", item("ログを出す。", "egm_log", { inputs: { TEXT: str(randomGreeting()) } }),
      item("ログ米を流す。", "egm_flow_log", { inputs: { TEXT: str("草") } })),
  ];
}
