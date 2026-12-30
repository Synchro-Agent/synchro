"use client";
// Trang Văn bản khi còn trống: vài mẫu, lối sang công cụ khác cho người mang tới một thứ không phải chữ, và việc dở của
// lần trước. Kèm phép đoán tại chỗ khi chữ vừa gõ hợp với công cụ khác hơn.
import { useState } from "react";
import { STARTERS, type SpeechTool } from "../../shared/speech/data";
import type { Feat } from "../../shared/types/speech";
import { tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { fmtDur, itemTitle, on, useItems, usePlan, type Item } from "./client";
import { useFrameInfo } from "./frame";
import { Mini, stamp, tabOfKind } from "./history";
import { secOfItem } from "./made";
import { give } from "./place";
import type { Peaks } from "./wave";

const FIRST = 5, REST = 3;
const OTHERS: { feat: Feat; tool: SpeechTool; sub?: string; icon: string; name: string }[] = [
  { feat: "stt", tool: "stt", sub: "file", icon: "file-arrow-up", name: "Một tệp âm thanh, video" },
  { feat: "podcast", tool: "studio", sub: "podcast", icon: "link-simple", name: "Một bài viết trên mạng" },
  { feat: "music", tool: "music", sub: "gen", icon: "music-notes", name: "Ý tưởng cho bài nhạc" },
  { feat: "sfx", tool: "sfx", icon: "speaker-simple-high", name: "Một tiếng động cần có" },
  { feat: "ivc", tool: "create", icon: "user-sound", name: "Giọng của chính bạn" },
];
type Go = (t: SpeechTool, sub?: string) => void;

export function Start({ onSample, go }: { onSample: (i: number) => void; go: Go }) {
  const plan = usePlan(), { all } = useFrameInfo(), [more, setMore] = useState(false), [items] = useItems([]);
  const samples = STARTERS.map((s, i) => ({ ...s, i })).filter((s) => !s.lines || on(plan, "dialogue"));
  const others = OTHERS.filter((o) => !plan?.connected || on(plan, o.feat));
  return (
    <div className="sx-starts">
      <div><h2>Thử một mẫu</h2>
        {samples.slice(0, more ? undefined : FIRST).map((s) => (
          <button key={s.i} type="button" className="sx-sl" onClick={() => onSample(s.i)}>{s.label}</button>))}
        {!more && samples.length > FIRST && <button type="button" className="sx-sl mut" onClick={() => setMore(true)}>
          {trc("Mẫu khác", "Speech")}<PhIcon ph="caret-down" size={14} /></button>}</div>
      <div><h2>Có sẵn thứ khác</h2>
        {others.map((o) => <button key={o.name} type="button" className="sx-sl" onClick={() => go(o.tool, o.sub)}>
          <PhIcon ph={o.icon} />{o.name}</button>)}</div>
      {!!items?.length && <div className="sx-rec"><h2>{trc("Làm tiếp", "Speech")}<button type="button" className="sx-lk"
        onClick={all}>
        {trc("Xem hết", "Speech")}</button></h2>
        {items.slice(0, REST).map((it) => <Again key={it.id} it={it} />)}</div>}
    </div>
  );
}
function Again({ it }: { it: Item }) {
  const { open } = useFrameInfo(), sec = secOfItem(it), peaks = it.meta.peaks as Peaks | undefined;
  return (
    <button type="button" className="sx-hr" onClick={() => open(it)}><PhIcon ph={tabOfKind(it.kind)?.icon ?? "sparkle"}
      size={16} />
      <span className="cut" data-notr>{itemTitle(it)}</span><small className="cut" data-notr>
        {String(it.meta.voiceName ?? "")}</small>
      {peaks?.length ? <Mini peaks={peaks} sec={sec ?? 0} /> : <span />}
      <small className="num">{sec ? fmtDur(sec) : ""}</small><small className="num">{stamp(it.createdAt)}</small>
        </button>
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
    return [{ tool: "music", sub: "gen", to: "music", feat: "music", name: "Sáng tác nhạc" }];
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
