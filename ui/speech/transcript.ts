// Bản chép lời: gộp từ thành lời nói của từng người, xuất phụ đề, che tên riêng. Hàm thuần, không React, để thử thẳng.
export type Word = { t: string; s: number; e: number; k: number; sp: string };
export type Entity = { text: string; entity_type?: string; type?: string };
export type Transcript = {
  text: string; words?: Word[]; entities?: Entity[]; lines?: { who: string; text: string }[]; edited?: string;
};
/** words: vị trí từng từ trong text và lúc nói, để tô từ đang đọc. */
export type Turn = { who: string; s: number; e: number; text: string; words: [number, number, number, number][] };

/** Đổi người nói, nghỉ hơn 1,2 giây hoặc hết câu dài thì sang lượt mới. Lần nói không có mốc giờ: mỗi dòng một lượt. */
export function turnsOf(d: Transcript): Turn[] {
  if (!d.words?.length) {
    return (d.lines ?? [{ who: "", text: d.text }]).map((l) => ({ who: l.who, s: 0, e: 0, text: l.text, words: [] }));
  }
  const out: Turn[] = [];
  for (const w of d.words) {
    const last = out[out.length - 1];
    const cut = !last || (w.k !== 0 && (w.sp !== last.who || w.s - last.e > 1.2
      || (/[.?!…]$/.test(last.text) && last.text.length > 160)));
    if (cut && w.k === 0) continue;
    const at = cut ? 0 : last.text.length;
    if (cut) out.push({ who: w.sp, s: w.s, e: w.e, text: w.t, words: [] });
    else { last.text += w.t; if (w.k !== 0) last.e = w.e; }
    if (w.k !== 0) out[out.length - 1].words.push([at, at + w.t.length, w.s, w.e]);
  }
  return out.map(trimTurn);
}
function trimTurn(t: Turn): Turn {
  const lead = t.text.length - t.text.trimStart().length, text = t.text.trim();
  if (!lead) return { ...t, text };
  return { ...t, text, words: t.words.map(([a, b, s, e]) => [Math.max(0, a - lead), Math.max(0, b - lead), s, e]) };
}

/** Phần thời gian mỗi người nói, 0 đến 1; bản không có mốc giờ thì tính theo số chữ. */
export function shares(turns: Turn[]): Map<string, number> {
  const by = new Map<string, number>(), timed = turns.some((t) => t.words.length);
  for (const t of turns) by.set(t.who, (by.get(t.who) ?? 0) + (timed ? t.e - t.s : t.text.length));
  const all = [...by.values()].reduce((a, b) => a + b, 0) || 1;
  for (const [k, v] of by) by.set(k, v / all);
  return by;
}

const labelOf = (e: Entity) => (e.entity_type ?? e.type ?? "").replace(/_/g, " ");
export type Piece = { text: string; kind?: string };
/** Cắt một câu quanh các tên, địa điểm, số mà máy nhận ra. hide: thay bằng nhãn loại. */
export function pieces(text: string, ents: Entity[], hide: boolean): Piece[] {
  const out: Piece[] = [];
  let rest = text;
  for (;;) {
    let best: { at: number; e: Entity } | null = null;
    for (const e of ents) {
      const at = e.text ? rest.indexOf(e.text) : -1;
      if (at < 0) continue;
      if (!best || at < best.at || (at === best.at && e.text.length > best.e.text.length)) best = { at, e };
    }
    if (!best) break;
    if (best.at) out.push({ text: rest.slice(0, best.at) });
    out.push({ text: hide ? `[${labelOf(best.e)}]` : best.e.text, kind: labelOf(best.e) });
    rest = rest.slice(best.at + best.e.text.length);
  }
  if (rest || !out.length) out.push({ text: rest });
  return out;
}
export const hidden = (text: string, ents: Entity[]) => pieces(text, ents, true).map((p) => p.text).join("");

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
/** 00:01:02,345 của SRT; dot: dấu chấm như WebVTT. */
export function cueTime(s: number, dot = false) {
  const ms = Math.max(0, Math.round(s * 1000));
  const h = Math.floor(ms / 3.6e6), m = Math.floor((ms % 3.6e6) / 6e4), x = Math.floor((ms % 6e4) / 1000);
  return `${pad(h)}:${pad(m)}:${pad(x)}${dot ? "." : ","}${pad(ms % 1000, 3)}`;
}
export type Cue = { s: number; e: number; text: string; who?: string };
export const srt = (l: Cue[]) => l.map((c, i) =>
  `${i + 1}\n${cueTime(c.s)} --> ${cueTime(c.e)}\n${c.who ? `${c.who}: ` : ""}${c.text}\n`).join("\n");
export const vtt = (l: Cue[]) => "WEBVTT\n\n" + l.map((c) =>
  `${cueTime(c.s, true)} --> ${cueTime(c.e, true)}\n${c.who ? `<v ${c.who}>` : ""}${c.text}\n`).join("\n");
export const plainText = (l: Cue[]) => l.map((c) => (c.who ? `${c.who}: ` : "") + c.text).join("\n\n");

/** Phụ đề từ lời đã khớp: bảy từ hoặc tới dấu câu thì xuống dòng. */
export function cuesOf(words: { t: string; s: number; e: number }[]): Cue[] {
  const out: Cue[] = [];
  let cur: Cue | null = null;
  for (const w of words) {
    if (cur) { cur.text += ` ${w.t}`; cur.e = w.e; } else cur = { s: w.s, e: w.e, text: w.t };
    if (cur.text.split(" ").length >= 7 || /[.?!,;:]$/.test(w.t)) { out.push(cur); cur = null; }
  }
  if (cur) out.push(cur);
  return out;
}
/** Vị trí từng từ đã khớp trong đúng đoạn chữ người dùng dán; từ không tìm thấy thì bỏ qua, không kéo lệch từ sau. */
export function placeWords(text: string, words: { t: string; s: number; e: number }[]) {
  const out: [number, number, number, number][] = [];
  let from = 0;
  for (const w of words) {
    const t = w.t.trim(), at = t ? text.indexOf(t, from) : -1;
    if (at < 0) continue;
    out.push([at, at + t.length, w.s, w.e]);
    from = at + t.length;
  }
  return out;
}

/** "1:30", "90", "1:02:03" ra giây; trống hay sai thì 0. */
export const secOf = (t: string) => {
  const p = t.trim().split(":").map(Number);
  return !t.trim() || p.some((x) => !Number.isFinite(x) || x < 0) ? 0 : p.reduce((a, x) => a * 60 + x, 0);
};
export const baseName = (n: string, or: string) => n.replace(/\.[^.]+$/, "").trim() || or;
