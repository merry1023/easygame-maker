// シナリオファイル(.sef = ScenarioEventFile)の中身
export const BLOCK_TYPES = { line: "セリフ", narration: "地の文", choice: "選択肢", jump: "ジャンプ", wait: "待機", click: "クリック待ち", bgm: "BGM", se: "効果音", script: "js実行" } as const;
export type BlockType = keyof typeof BLOCK_TYPES;
export interface Choice { text: string; to?: string } // toは移動先のブロックID(空なら次へ)
export interface Block { id: string; type: BlockType; speaker?: string; text?: string; voice?: string; image?: string; seconds?: number; code?: string; to?: string; sound?: string; choices?: Choice[] }
export interface Scenario { format: "event" | "timeline"; blocks: Block[] }

/** その進行形式で実行できるか。できないブロックは灰色で表示し、実行時は飛ばす */
export const supported = (type: BlockType, format: Scenario["format"]) => format === "event" || type !== "click";

export function parseScenario(code = ""): Scenario {
  try {
    const data = JSON.parse(code);
    if (Array.isArray(data?.blocks)) {
      return { format: data.format === "timeline" ? "timeline" : "event", blocks: data.blocks.filter((b: Block) => b && Object.hasOwn(BLOCK_TYPES, b.type)) };
    }
  } catch { /* 空や壊れたファイルは、空のシナリオにする */ }
  return { format: "event", blocks: [] };
}
