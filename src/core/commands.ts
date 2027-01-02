// 指令: どのjs・bpで送り、どこで受けているかを調べる
import type { ProjectFile } from "./files";

export interface CommandUse { name: string; kind: "send" | "receive"; file: string; fileName: string; line?: number; block?: string }

export function commandUses(files: ProjectFile[]): CommandUse[] {
  const uses: CommandUse[] = [];
  for (const f of files) {
    const add = (name: string, kind: CommandUse["kind"], at: { line?: number; block?: string }) => { if (name) uses.push({ name, kind, file: f.id, fileName: f.name, ...at }); };
    if (f.kind === "js") {
      const code = (f.code ?? "").replace(/\/\/.*|\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")); // 行番号を保ってコメントを消す
      const line = (index: number) => code.slice(0, index).split("\n").length;
      for (const m of code.matchAll(/\bcommand\s*\.\s*send\s*\(\s*(["'`])((?:(?!\1)[^\\\n])+)\1/g)) add(m[2], "send", { line: line(m.index) });
      // function command(obj, game, name) の中の name === "..." と case "...":
      if (/\bfunction\s+command\b/.test(code)) {
        for (const m of code.matchAll(/(?:\bname\s*===?\s*|\bcase\s+)(["'`])((?:(?!\1)[^\\\n])+)\1/g)) add(m[2], "receive", { line: line(m.index) });
      }
    } else if (f.kind === "bp") {
      const walk = (node: any) => {
        if (!node || typeof node !== "object") return;
        if (node.type === "egm_command_start") add(node.fields?.NAME, "receive", { block: node.id });
        if (node.type === "egm_command_send") {
          const text = (node.inputs?.NAME?.block ?? node.inputs?.NAME?.shadow)?.fields?.TEXT;
          if (typeof text === "string") add(text, "send", { block: node.id });
        }
        Object.values(node).forEach(walk);
      };
      try { walk(JSON.parse(f.code ?? "{}")); } catch { /* 壊れたbpは飛ばす */ }
    }
  }
  return uses;
}
