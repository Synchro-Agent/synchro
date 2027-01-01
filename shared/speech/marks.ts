// Mốc của từng từ, từ mốc từng chữ mà ElevenLabs trả kèm bản đọc (…/with-timestamps). Vị trí tính trên chữ gốc của người
// dùng, kể cả thẻ cảm xúc; thẻ không phải là từ nên không có mốc.
import type { WordTime } from "../types/speechfollow";

export type Align = { characters?: string[]; character_start_times_seconds?: number[];
  character_end_times_seconds?: number[] } | null | undefined;
export type Segment = { character_start_index: number; character_end_index: number; dialogue_input_index: number };

const WORD = /\[[^\]\n]{1,40}\]|\S+/g, r2 = (n: number) => Math.round(n * 100) / 100;

/** Mốc từng từ của text, tìm lần lượt trong chữ của hãng (từ chữ thứ from tới to). Lệch quá nửa số từ: coi như không có. */
export function wordTimes(text: string, a: Align, from = 0, to = Infinity): WordTime[] {
  const ch = a?.characters, s = a?.character_start_times_seconds, e = a?.character_end_times_seconds;
  if (!ch?.length || !s || !e || s.length < ch.length || e.length < ch.length) return [];
  // Một "chữ" của hãng có thể dài hơn một đơn vị UTF-16: at[i] là chữ thứ mấy của hãng ở vị trí i.
  let all = "";
  const at: number[] = [];
  for (let i = from; i < Math.min(to, ch.length); i++) { for (let k = 0; k < ch[i].length; k++) at.push(i); all += ch[i]; }
  const out: WordTime[] = [];
  let p = 0, asked = 0;
  for (const m of text.matchAll(WORD)) {
    if (m[0].startsWith("[") && m[0].endsWith("]")) continue;
    asked++;
    const q = all.indexOf(m[0], p);
    // Hãng bỏ một từ thì từ sau vẫn tìm được; nhảy quá xa là trùng nhầm một từ giống ở đoạn sau.
    if (q < 0 || q - p > 80) continue;
    const x = at[q], y = at[q + m[0].length - 1];
    if (!Number.isFinite(s[x]) || !Number.isFinite(e[y])) continue;
    out.push([m.index, m.index + m[0].length, r2(s[x]), r2(Math.max(s[x], e[y]))]);
    p = q + m[0].length;
  }
  return out.length * 2 >= asked ? out : [];
}

/** Hội thoại: mỗi lượt lời một mảng, giờ tính từ đầu bản. Thiếu mốc ở một lượt thì lượt đó trống. */
export function lineTimes(lines: string[], a: Align, seg?: Segment[] | null): WordTime[][] {
  const out = lines.map((text, i) => {
    const own = seg?.filter((x) => x.dialogue_input_index === i) ?? [];
    if (!own.length) return [];
    return wordTimes(text, a, Math.min(...own.map((x) => x.character_start_index)),
      Math.max(...own.map((x) => x.character_end_index)));
  });
  return out.some((x) => x.length) ? out : [];
}
