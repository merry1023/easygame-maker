// 音声ファイルに入っている曲の情報を読む
import type { AudioInfo } from "../runtime/audio";
import { decodeText, parseLrc } from "../core/lrc";

/** 古い日本語のMP3はShift_JISで書かれていることがあり、そのままだと文字化けする */
function repair(text: string) {
  if (!/^[\x00-\xff]*$/.test(text) || (text.match(/[\x80-\xff]/g)?.length ?? 0) < 2) return text;
  try {
    const next = new TextDecoder("shift_jis", { fatal: true }).decode(Uint8Array.from(text, (c) => c.charCodeAt(0)));
    return /[\u3040-\u30ff\u4e00-\u9fff]/.test(next) ? next : text;
  } catch {
    return text;
  }
}

/** 単語ごとに時刻がある歌詞は、行の先頭が改行になっている。行ごとにまとめる */
function joinWords(parts: { text: string; timestamp?: number }[]) {
  if (!parts.some((p) => p.text.startsWith("\n"))) return parts;
  const lines: { text: string; timestamp?: number }[] = [];
  for (const p of parts) {
    if (!lines.length || p.text.startsWith("\n")) lines.push({ text: p.text, timestamp: p.timestamp });
    else lines[lines.length - 1].text += p.text;
  }
  return lines;
}

/** 単語ごとの時刻タグ(<00:12.50>)は画面に出さない */
const stripWordTimes = (text: string) => text.replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, "");

const cache = new Map<string, Promise<AudioInfo>>();

async function read(data: string): Promise<AudioInfo> {
  const { parseBlob } = await import("music-metadata");
  const { common, format } = await parseBlob(await (await fetch(data)).blob());
  const picture = common.picture?.[0];
  let image = "";
  if (picture?.format.startsWith("image/")) {
    let binary = "";
    for (let i = 0; i < picture.data.length; i += 0x8000) binary += String.fromCharCode(...picture.data.subarray(i, i + 0x8000));
    image = `data:${picture.format};base64,${btoa(binary)}`;
  }
  const lyrics = (common.lyrics ?? []).map((l: any) => typeof l === "string" ? l : l.text || l.syncText?.map((s: any) => s.text).join("\n") || "");
  // 時刻付きの歌詞(LRC形式やID3の同期歌詞)。文字のある行を時刻順に並べる
  const synced = (common.lyrics ?? []).find((l: any) => l.syncText?.length && l.timeStampFormat !== 1) as any;
  const lines = joinWords((synced?.syncText ?? []) as { text: string; timestamp?: number }[])
    .filter((s) => Number.isFinite(s.timestamp) && s.text.trim())
    .map((s): [number, string] => [s.timestamp! / 1000, repair(stripWordTimes(s.text).trim())])
    .sort((a, b) => a[0] - b[0]);
  return {
    lines,
    title: repair(common.title ?? ""),
    artist: repair(common.artists?.join(", ") || common.artist || ""),
    album: repair(common.album ?? ""),
    composer: repair(common.composers?.join(", ") ?? ""),
    year: common.year ? String(common.year) : "",
    lyrics: repair(stripWordTimes(lyrics.filter(Boolean).join("\n\n"))),
    picture: image,
    duration: format.duration ?? 0,
  };
}

/** lrcを渡すと、曲に埋め込まれた歌詞より優先する */
export async function audioInfo(data: string, lrc?: string): Promise<AudioInfo> {
  if (!cache.has(data)) cache.set(data, read(data));
  if (!lrc) return cache.get(data)!;
  // 曲の情報が読めなくても、歌詞は使えるようにする
  const info = await cache.get(data)!.catch((): AudioInfo => ({ title: "", artist: "", album: "", composer: "", year: "", lyrics: "", picture: "", duration: 0 }));
  return { ...info, ...parseLrc(decodeText(lrc)) };
}
