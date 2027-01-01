"use client";
// Chữ sáng theo tiếng: từ đã đọc đậm mực, từ đang đọc có nền nhạt. Dùng CSS Custom Highlight nên không cắt chữ thành
// nhiều phần tử; trình duyệt thiếu API này thì tiếng vẫn phát, chỉ không tô chữ.

/** Mốc từ của một bản: [chữ bắt đầu, chữ kết thúc, giây bắt đầu, giây kết thúc], vị trí tính trên chữ đã bỏ thẻ. */
export type Words = [from: number, to: number, start: number, end: number][];

const TAG = /\[[^\]\n]{1,40}\]\s?/y;
/** Chữ không còn thẻ cảm xúc, đúng phần được đọc thành tiếng. */
export const plain = (text: string) => text.replace(/\[[^\]\n]{1,40}\]\s?/g, "");
/** Vị trí của từng chữ đã bỏ thẻ trong chữ gốc: map[i] là chỗ của chữ thứ i. */
export function mapPlain(text: string): number[] {
  const map: number[] = [];
  let i = 0;
  while (i < text.length) {
    TAG.lastIndex = i;
    const m = TAG.exec(text);
    if (m) i += m[0].length; else map.push(i++);
  }
  map.push(text.length);
  return map;
}
/** Từ đang đọc ở giây t; -1 khi chưa tới từ nào. */
export function wordAt(w: Words, t: number): number {
  let a = 0, b = w.length - 1, r = -1;
  while (a <= b) {
    const m = (a + b) >> 1;
    if (w[m][2] <= t) { r = m; a = m + 1; } else b = m - 1;
  }
  return r;
}
/** Sang bản khác vẫn ở đúng từ đang đọc. Cùng số từ thì từ thứ n sang từ thứ n; không thì theo tỉ lệ độ dài. */
export function sameWord(t: number, a: { words?: Words; sec: number }, b: { words?: Words; sec: number }): number {
  if (!t) return 0;
  if (a.words && b.words && a.words.length === b.words.length) {
    const i = Math.max(0, wordAt(a.words, t)), x = a.words[i], y = b.words[i];
    if (x && y) return y[2] + Math.min(Math.max(0, t - x[2]), (y[3] - y[2]) * 0.8);
  }
  return a.sec > 0 ? (t / a.sec) * b.sec : 0;
}

type Mark = "sx-said" | "sx-now" | "sx-tag";
const canMark = () => typeof Highlight !== "undefined" && typeof CSS !== "undefined" && "highlights" in CSS;
export function rangeOf(n: Node, a: number, b: number): Range {
  const r = new Range(), max = n.textContent?.length ?? 0;
  r.setStart(n, Math.min(a, max));
  r.setEnd(n, Math.min(b, max));
  return r;
}
// Mỗi chỗ có chữ chạy giữ phần tô của mình; sổ tô của trình duyệt là chung cho cả trang.
const held: Record<Mark, Map<object, Range[]>> = { "sx-said": new Map(), "sx-now": new Map(), "sx-tag": new Map() };
export function mark(name: Mark, who: object, ranges: Range[]) {
  if (!canMark()) return;
  const h = held[name];
  if (ranges.length) h.set(who, ranges); else if (!h.delete(who)) return;
  const all = [...h.values()].flat();
  if (!all.length) { CSS.highlights.delete(name); return; }
  const x = new Highlight(...all);
  if (name === "sx-now") x.priority = 2;
  CSS.highlights.set(name, x);
}
export const unmark = (who: object) => { for (const n of Object.keys(held) as Mark[]) mark(n, who, []); };
