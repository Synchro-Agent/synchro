"use client";
// Trang Đọc văn bản khi còn trống: vài mẫu để thử. Kèm phép đoán tại chỗ khi chữ vừa gõ hợp với công cụ khác hơn.
import { STARTERS, type SpeechTool } from "../../shared/speech/data";
import type { Feat } from "../../shared/types/speech";
import { tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { on, usePlan } from "./client";
import { useFrameInfo } from "./frame";
import { MenuButton, MenuItem } from "./layers";
import { give } from "./place";

type Go = (t: SpeechTool, sub?: string) => void;
export function Samples({ onSample }: { onSample: (i: number) => void }) {
  const plan = usePlan(), { phone } = useFrameInfo(), name = trc("Thử một mẫu", "Speech");
  return (
    <MenuButton width={250} sheet={phone && name} menu={(close) => STARTERS.map((s, i) =>
      (!s.lines || on(plan, "dialogue")) && <MenuItem key={s.label} label={s.label}
        onClick={() => { close(); onSample(i); }} />)}><PhIcon ph="sparkle" /><span>{name}</span></MenuButton>
  );
}

const NAMED = /^([^\n:[\]]{1,24}):\s+(.+)$/gm;
/** Chữ dạng "Tên: câu nói", ít nhất hai dòng. */
export const spoken = (text: string) => {
  const l = [...text.matchAll(NAMED)].map((m) => ({ who: m[1].trim(), text: m[2].trim() }));
  return l.length > 1 ? l : [];
};
type Guess = { tool: SpeechTool; sub?: string; to: string; feat: Feat; name: string };
/** Luật ngắn, không gọi model: chỉ gợi ý khi gần như chắc. */
export function guess(text: string): Guess[] {
  const t = text.trim();
  if (/^https?:\/\/\S+$/.test(t)) {
    return [{ tool: "stt", sub: "file", to: "stt", feat: "stt", name: "Chép lời từ liên kết" },
      { tool: "studio", sub: "podcast", to: "podcast", feat: "podcast", name: trc("Làm podcast", "Speech") }];
  }
  if (t.length < 120 && /^(nhạc|bài hát|lo-?fi|music|song)(\s|$)/i.test(t)) {
    return [{ tool: "music", sub: "gen", to: "music", feat: "music", name: trc("Tạo nhạc", "Speech") }];
  }
  if (t.length < 90 && /^(tiếng|âm thanh|sound of)\s/i.test(t) && !/^tiếng (việt|anh|nhật|hàn|trung|pháp)/i.test(t)) {
    return [{ tool: "sfx", to: "sfx", feat: "sfx", name: "Tạo tiếng động" }];
  }
  return [];
}
export function Hint({ text, go, onTalk }: { text: string; go: Go; onTalk?: () => void }) {
  const plan = usePlan(), l = guess(text).filter((g) => on(plan, g.feat));
  if (!l.length && !onTalk) return null;
  return (
    <p className="sx-hint"><span>Có thể bạn muốn</span>
      {l.map((g) => <button key={g.to} type="button" className="sx-lk" onClick={() => {
        give(g.to, { text: text.trim() }); go(g.tool, g.sub);
      }}>{tr(g.name)}</button>)}
      {onTalk && <button type="button" className="sx-lk" onClick={onTalk}>Đọc thành hội thoại</button>}</p>
  );
}
