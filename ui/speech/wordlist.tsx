"use client";
// Chữ thêm nhanh vào câu tả: thể loại, nhạc cụ, ý tưởng. Dùng ở nhạc, tiếng động và tạo giọng.
import { tr } from "../i18n";

/** Hàng chữ thêm nhanh vào câu tả. Từ đã có trong câu thì sáng lên. */
export function Words({ groups, text, onPick }: { groups: [string, string[]][]; text: string;
  onPick: (w: string) => void }) {
  const low = text.toLowerCase();
  return <div className="sx-words">{groups.map(([g, l]) => <Group key={g} name={g}>{l.map((w) => {
    const on = low.includes(tr(w).toLowerCase());
    return <button key={w} type="button" className={on ? "on" : ""} aria-pressed={on}
      onClick={() => onPick(tr(w))}>{w}</button>;
  })}</Group>)}</div>;
}
export const Group = ({ name, children }: { name: string; children: React.ReactNode }) => <><span>{name}</span>
  <p>{children}</p></>;
/** Thêm một từ vào câu tả, hoặc bỏ nó đi khi bấm lần nữa. */
export function addWord(text: string, w: string): string {
  const parts = text.split(",").map((x) => x.trim()).filter(Boolean);
  const i = parts.findIndex((x) => x.toLowerCase() === w.toLowerCase());
  if (i >= 0) return parts.filter((_, k) => k !== i).join(", ");
  const t = text.trim().replace(/[,.]$/, "");
  return t ? `${t}, ${w}` : w[0].toUpperCase() + w.slice(1);
}
