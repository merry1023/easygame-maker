// 物理のブロック。名前は設計メモの指定に合わせる
import * as Blockly from "blockly/core";
import { javascriptGenerator as gen, Order } from "blockly/javascript";

const AXES = ["X", "Y", "Z"];
type Arg = "obj" | "other" | "num" | "bool" | "vec" | [string, string][];
interface Def { label: string; call: string; args: Arg[]; output?: boolean }
const TYPES: [string, string][] = [["動く", "dynamic"], ["動かない", "static"], ["スクリプトで動かす", "kinematic"]];
const SHAPES: [string, string][] = [["自動", "auto"], ["箱", "box"], ["球", "sphere"], ["円柱", "cylinder"]];
const JOINTS: [string, string][] = [["固定", "fixed"], ["ヒンジ", "hinge"], ["スムースオペレーターズ(スライダー)", "slider"], ["距離", "distance"]];
const FALLOFFS: [string, string][] = [["なめらか", "linear"], ["本物風", "real"]];
const POLES: [string, string][] = [["N極", "N"], ["S極", "S"], ["なし", ""]];

/** labelの%1…はargsの順。vecは数値3つになる */
export const PHYSICS_BLOCKS: Record<string, Def> = {
  enable: { label: "%1 の物理を有効にする %2", call: "setEnabled", args: ["obj", "bool"] },
  type: { label: "%1 の種類を %2 にする", call: "setType", args: ["obj", TYPES] },
  mass: { label: "キロキロの実: %1 の質量を %2 ㎏にする", call: "setMass", args: ["obj", "num"] },
  gscale: { label: "重力倍率操作(グラビティスケイル): %1 を %2 倍", call: "setGravityScale", args: ["obj", "num"] },
  gravity: { label: "ジャンピン・ジャック・フラッシュ: %1 の重力 %2", call: "setGravity", args: ["obj", "bool"] },
  sleep: { label: "%1 をスリープさせる", call: "sleep", args: ["obj"] },
  wake: { label: "%1 を起こす", call: "wake", args: ["obj"] },
  force: { label: "フォースの力: %1 に %2 を加える", call: "addForce", args: ["obj", "vec"] },
  impulse: { label: "重力パルス: %1 に衝撃 %2", call: "addImpulse", args: ["obj", "vec"] },
  torque: { label: "%1 に回転力 %2 を加える", call: "addTorque", args: ["obj", "vec"] },
  spin: { label: "黄金の回転エネルギーを加える: %1 に %2", call: "addTorqueImpulse", args: ["obj", "vec"] },
  setv: { label: "%1 の速度を %2 にする", call: "setVelocity", args: ["obj", "vec"] },
  setw: { label: "%1 の角速度(度/秒)を %2 にする", call: "setAngularVelocity", args: ["obj", "vec"] },
  velocity: { label: "恐ろしく早い速度…俺じゃなきゃ見逃しちゃうね %1", call: "velocity", args: ["obj"], output: true },
  angular: { label: "%1 の角速度", call: "angularVelocity", args: ["obj"], output: true },
  solid: { label: "実体化: %1", call: "setCollision:true", args: ["obj"] },
  ghost: { label: "幽体化: %1", call: "setCollision:false", args: ["obj"] },
  friction: { label: "%1 の摩擦を 静止 %2 動 %3 にする", call: "setFriction", args: ["obj", "num", "num"] },
  restitution: { label: "%1 の反発を %2 にする", call: "setRestitution", args: ["obj", "num"] },
  damping: { label: "%1 の空気抵抗を %2 にする", call: "setDamping", args: ["obj", "num"] },
  shape: { label: "%1 の当たり判定の形を %2 にする", call: "setShape", args: ["obj", SHAPES] },
  group: { label: "%1 の衝突グループを %2 にする", call: "setGroup", args: ["obj", "num"] },
  ccd: { label: "%1 のすり抜け対策(CCD) %2", call: "setCCD", args: ["obj", "bool"] },
  magnet: { label: "%1 に %2 のワッペン 強さ %3 範囲 %4 弱まり方 %5", call: "setMagnet", args: ["obj", POLES, "num", "num", FALLOFFS] },
  touching: { label: "%1 と %2 が接触している", call: "isTouching", args: ["obj", "other"], output: true },
  colliding: { label: "%1 が何かに当たっている", call: "isTouching", args: ["obj"], output: true },
  contacts: { label: "%1 の衝突相手の一覧", call: "contacts", args: ["obj"], output: true },
  point: { label: "%1 の接触位置", call: "contactPoint", args: ["obj"], output: true },
  normal: { label: "%1 の接触法線", call: "contactNormal", args: ["obj"], output: true },
  grounded: { label: "%1 が接地している", call: "isGrounded", args: ["obj"], output: true },
  ray: { label: "%1 から向き %2 へレイキャスト(距離 %3)", call: "raycast", args: ["obj", "vec", "num"], output: true },
  sphere: { label: "見聞色の覇気: %1 の周り半径 %2", call: "overlapSphere", args: ["obj", "num"], output: true },
  info: { label: "アナライザ: %1 の剛体情報", call: "info", args: ["obj"], output: true },
  joint: { label: "%1 ジョイントで %2 と %3 をつなぐ(軸 %4)", call: "createJoint", args: [JOINTS, "obj", "other", "vec"], output: true },
  unjoint: { label: "ジョイント %1 を外す", call: "removeJoint", args: ["num"] },
  limits: { label: "ジョイント %1 の可動範囲を %2 から %3", call: "setJointLimits", args: ["num", "num", "num"] },
};

for (const [key, def] of Object.entries(PHYSICS_BLOCKS)) {
  const type = `egm_phys_${key}`;
  Blockly.Blocks[type] = {
    init(this: Blockly.Block) {
      const parts = def.label.split(/%\d/);
      def.args.forEach((arg, i) => {
        if (Array.isArray(arg)) this.appendDummyInput().appendField(parts[i]).appendField(new Blockly.FieldDropdown(arg), `A${i}`);
        else if (arg === "vec") AXES.forEach((axis, j) => this.appendValueInput(`A${i}${axis}`).setCheck("Number").appendField(j ? axis : `${parts[i]} X`));
        else this.appendValueInput(`A${i}`).setCheck(arg === "num" ? "Number" : arg === "bool" ? "Boolean" : null).appendField(parts[i]);
      });
      if (parts[def.args.length]) this.appendDummyInput().appendField(parts[def.args.length]);
      this.setInputsInline(true);
      this.setColour(20);
      if (def.output) this.setOutput(true);
      else { this.setPreviousStatement(true); this.setNextStatement(true); }
    },
  };
  gen.forBlock[type] = (b) => {
    const value = (name: string, fallback: string) => gen.valueToCode(b, name, Order.NONE) || fallback;
    const args = def.args.map((arg, i) => Array.isArray(arg) ? JSON.stringify(b.getFieldValue(`A${i}`))
      : arg === "vec" ? `{ x: ${value(`A${i}X`, "0")}, y: ${value(`A${i}Y`, "0")}, z: ${value(`A${i}Z`, "0")} }`
      : value(`A${i}`, arg === "num" ? "0" : arg === "bool" ? "true" : "null"));
    const [method, fixed] = def.call.split(":");
    const code = `game.physics.${method}(${[...args, ...(fixed ? [fixed] : [])].join(", ")})`;
    return def.output ? [code, Order.FUNCTION_CALL] : `${code};\n`;
  };
}

for (const [type, label] of [["egm_phys_start", "当たり始めたとき(衝突開始)"], ["egm_phys_end", "離れたとき(衝突終了)"]]) {
  Blockly.Blocks[type] = {
    init(this: Blockly.Block) {
      this.appendDummyInput().appendField(`このオブジェクトが何かに${label}`);
      this.appendStatementInput("DO");
      this.setColour(20);
    },
  };
  gen.forBlock[type] = () => "";
}
Blockly.Blocks.egm_phys_other = {
  init(this: Blockly.Block) { this.appendDummyInput().appendField("ぶつかった相手"); this.setOutput(true); this.setColour(20); },
};
gen.forBlock.egm_phys_other = () => ["(typeof other === \"undefined\" ? null : other)", Order.ATOMIC];
