// Hội thoại nhiều người nói: các lượt lời đang soạn, đổi qua lại với một giọng, và khớp với bản đã tạo. Thuần, không
// React: kiểm thử chạy thẳng được.
import type { WordTime } from "../../shared/types/speechfollow";
import type { Voice } from "./client";

export type Line = { id: number; sp: number; text: string };
export type Speaker = Voice | null;
export type SaidLine = { text: string; voice_id?: string; name?: string };

const BLANK: Voice = { id: "", name: "", desc: "", lang: "", langCode: "", accent: "", gender: "", age: "", use: "",
  category: "", preview: null, mine: true };
/** Giọng ghi trong một bản cũ: danh sách giọng chưa tải xong, hoặc giọng không còn, thì vẫn có tên để hiện. */
export const voiceNamed = (id: string, name: string): Voice => ({ ...BLANK, id, name });

let last = 0;
export const newId = () => (last = Math.max(Date.now(), last + 1));
export const blankTalk = (): Line[] => [{ id: newId(), sp: 0, text: "" }, { id: newId(), sp: 1, text: "" }];
/** Người nói của các dòng "Tên: câu", theo thứ tự xuất hiện. */
export function talkOf(said: { who: string; text: string }[]): { lines: Line[]; names: string[] } {
  const names = [...new Set(said.map((x) => x.who))];
  return { names, lines: said.map((x) => ({ id: newId(), sp: names.indexOf(x.who), text: x.text })) };
}
/** Bỏ một người nói: lượt của họ về người đầu, số của người sau lùi một. */
export const dropSpeaker = (l: Line[], i: number): Line[] =>
  l.map((x) => ({ ...x, sp: x.sp === i ? 0 : x.sp > i ? x.sp - 1 : x.sp }));
/** Bản đã tạo có đúng là của các lượt đang soạn không. */
export const sameTalk = (said: SaidLine[] | undefined, lines: Line[], voices: Speaker[]) => {
  const now = lines.filter((x) => x.text.trim());
  return !!said?.length && said.length === now.length
    && said.every((x, i) => x.text.trim() === now[i].text.trim() && x.voice_id === voices[now[i].sp]?.id);
};
/** Mỗi người nói một sóng: những khoảng người đó nói, theo mốc từ của từng lượt. */
export function whoOf(said: SaidLine[], words: WordTime[][] | undefined) {
  const out = new Map<string, { id: string; name: string; turns: number; segs: [number, number][] }>();
  said.forEach((x, i) => {
    const id = x.voice_id ?? x.name ?? "", w = words?.[i];
    const p = out.get(id) ?? { id, name: x.name || id, turns: 0, segs: [] };
    p.turns++;
    if (w?.length) p.segs.push([w[0][2], w[w.length - 1][3]]);
    out.set(id, p);
  });
  return [...out.values()];
}
