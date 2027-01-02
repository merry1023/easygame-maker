// 長さの表示・入力の単位。内部(保存データ・スクリプト)は常にメートル
export type LengthUnit = "m" | "cm";
const STORE = "egm-length-unit";

let current: LengthUnit | undefined;
export function lengthUnit(): LengthUnit {
  if (current) return current;
  try { return (current = localStorage.getItem(STORE) === "cm" ? "cm" : "m"); }
  catch { return (current = "m"); }
}
export function setLengthUnit(unit: LengthUnit) {
  current = unit;
  try { localStorage.setItem(STORE, unit); } catch { /* 今の画面では使える */ }
}
const factor = () => (lengthUnit() === "cm" ? 100 : 1);
/** メートルを表示用の値にする(計算の誤差は丸める) */
export const toShown = (meters: number) => +(meters * factor()).toFixed(3);
export const toMeters = (shown: number) => shown / factor();
/** 欄の後ろに付ける単位の表記 */
export const unitMark = () => (lengthUnit() === "cm" ? "cm" : "㍍⊃");
