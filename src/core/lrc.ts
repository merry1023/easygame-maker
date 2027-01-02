// 別ファイルの歌詞(.lrc)を読む

/** 日本語の.lrcはShift_JISのことも多いので、文字コードを判定して読む */
export function decodeText(data: string) {
  const bytes = Uint8Array.from(atob(data.slice(data.indexOf(",") + 1)), (c) => c.charCodeAt(0));
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return new TextDecoder("shift_jis").decode(bytes); }
}

export function parseLrc(text: string): { lines: [number, string][]; lyrics: string } {
  const offset = Number(text.match(/^\[offset:\s*([+-]?\d+)\]/im)?.[1] ?? 0) / 1000; // 正の値は歌詞を早く出す
  const lines: [number, string][] = [];
  const plain: string[] = [];
  for (const raw of text.split(/\r\n?|\n/)) {
    const tags = raw.match(/^\s*(?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]\s*)+/)?.[0] ?? "";
    // 単語ごとの時刻(<00:12.50>)は画面に出さない
    const body = raw.slice(tags.length).replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, "").trim();
    if (!tags && /^\[[a-z#]+:.*\]$/i.test(body)) continue; // 曲名などの情報の行
    if (body) plain.push(body);
    for (const [, m, s, f] of tags.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)) {
      if (body) lines.push([Math.max(0, Number(m) * 60 + Number(s) + Number(`0.${f ?? 0}`) - offset), body]);
    }
  }
  return { lines: lines.sort((a, b) => a[0] - b[0]), lyrics: plain.join("\n") };
}
