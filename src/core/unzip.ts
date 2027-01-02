// zipの展開。ブラウザ標準の解凍機能を使う

export interface ZipEntry { path: string[]; data: Uint8Array<ArrayBuffer> }
const MAX_FILES = 2000;
const MAX_FILE = 50 * 1024 * 1024;
const MAX_TOTAL = 300 * 1024 * 1024;

/** Windowsで作ったzipの日本語名はShift_JISのことがある */
function decodeName(bytes: Uint8Array, utf8: boolean) {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return new TextDecoder(utf8 ? "utf-8" : "shift_jis").decode(bytes); }
}

/** 見出しの大きさは信用せず、解凍した実際の量で打ち切る */
async function inflate(packed: Uint8Array<ArrayBuffer>) {
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_FILE) { await reader.cancel(); throw new Error("中に50MBを超えるファイルがあります"); }
    parts.push(value as Uint8Array<ArrayBuffer>);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

export async function unzip(bytes: Uint8Array<ArrayBuffer>): Promise<ZipEntry[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const broken = () => new Error("zipファイルが壊れているか、対応していない形式です");
  // 末尾の目次の位置を探す
  let end = bytes.length - 22;
  while (end >= 0 && end > bytes.length - 22 - 0x10000 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw broken();
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count === 0xffff || at === 0xffffffff) throw new Error("大きすぎるzip(ZIP64)には対応していません");
  if (count > MAX_FILES) throw new Error(`ファイルが多すぎます(${MAX_FILES}個まで)`);
  const entries: ZipEntry[] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw broken();
    const flags = view.getUint16(at + 8, true), method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true), nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = decodeName(bytes.subarray(at + 46, at + 46 + nameLength), !!(flags & 0x800));
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    // 上の階層へ出る指定や、OSが勝手に入れるファイルは除く
    const path = name.split(/[\\/]/).filter((p) => p && p !== "." && p !== "..");
    if (name.endsWith("/") || !path.length || path[0] === "__MACOSX" || /^(\.DS_Store|Thumbs\.db)$/i.test(path.at(-1)!)) continue;
    if (flags & 1) throw new Error("パスワード付きのzipには対応していません");
    if (method !== 0 && method !== 8) throw new Error("対応していない圧縮方式が使われています");
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const packed = bytes.subarray(start, start + size);
    const data = method === 8 ? await inflate(packed) : new Uint8Array(packed);
    total += data.length;
    if (data.length > MAX_FILE) throw new Error("中に50MBを超えるファイルがあります");
    if (total > MAX_TOTAL) throw new Error("展開後の合計が300MBを超えます");
    entries.push({ path, data });
  }
  return entries;
}
