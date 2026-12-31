"use client";
// Chữ của trang Speech: ô soạn lớn (Paper) và kịch bản nhiều người nói (Script: hội thoại, podcast, bản chép, cuộc
// gọi). Chữ là một nút văn bản thật, không bị cắt vụn: phần chạy theo tiếng và thẻ cảm xúc chỉ là lớp tô ở trên.
import { useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { tf, tr, trc } from "../i18n";
import { PhIcon } from "../phicon";
import { fmtDur } from "./client";
import { Orb } from "./orb";
import { player, useFrame } from "./player";
import { mapPlain, mark, plain, rangeOf, unmark, wordAt, type Words } from "./words";

export type EditorHandle = {
  el: () => HTMLElement | null; focus: () => void;
  /** Chèn tại con trỏ (hoặc cuối chữ), hoàn tác được. */
  insert: (text: string) => void;
};
type EditorProps = {
  value: string; onChange: (v: string) => void; label: string; placeholder?: string; className?: string; z?: string;
  ref?: React.Ref<EditorHandle>; maxLength?: number; onKeyDown?: (e: React.KeyboardEvent) => void;
  /** Sau mỗi lần gõ, kể cả khi chữ vẫn thế (dán đè đúng chữ cũ): nút chữ có thể là nút mới, phần tô phải đặt lại. */
  onNode?: () => void;
};
/** Các đoạn [thẻ] trong một nút chữ. */
const tagsIn = (n: Node | null | undefined, text: string) => (n?.nodeType !== Node.TEXT_NODE ? []
  : [...text.matchAll(/\[[^\]\n]{1,40}\]/g)].map((m) => rangeOf(n, m.index, m.index + m[0].length)));
/** Ô gõ chữ thường trải theo nội dung, không khung. */
export function Editor({ value, onChange, label, placeholder = "", className = "", z, ref, maxLength,
  onKeyDown, onNode }: EditorProps) {
  const el = useRef<HTMLDivElement>(null), caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (el.current && el.current.textContent !== value) el.current.textContent = value;
  }, [value]);
  const place = (at: number) => {
    const n = el.current, s = getSelection();
    if (!n || !s) return;
    n.focus({ preventScroll: true });
    const t = n.firstChild ?? n;
    s.setBaseAndExtent(t, Math.min(at, t.textContent?.length ?? 0), t, Math.min(at, t.textContent?.length ?? 0));
  };
  useImperativeHandle(ref, () => ({
    el: () => el.current,
    focus: () => place(el.current?.textContent?.length ?? 0),
    insert: (text) => {
      place(caret.current ?? el.current?.textContent?.length ?? 0);
      // execCommand là cách duy nhất chèn chữ mà vẫn hoàn tác được bằng ⌘Z; trình duyệt bỏ nó thì ghi thẳng.
      if (!document.execCommand("insertText", false, text)) {
        const at = caret.current ?? value.length;
        onChange(value.slice(0, at) + text + value.slice(at));
      }
    },
  }));
  useEffect(() => {
    const h = () => {
      const s = getSelection();
      if (s?.anchorNode && el.current?.contains(s.anchorNode)) caret.current = s.anchorOffset;
    };
    document.addEventListener("selectionchange", h);
    return () => document.removeEventListener("selectionchange", h);
  }, []);
  const input = (e: React.FormEvent<HTMLDivElement>) => {
    const n = e.currentTarget;
    // Đang ghép dấu tiếng Việt thì không đụng vào nút chữ, gộp ở lần gõ sau.
    if (!(e.nativeEvent as InputEvent).isComposing) {
      if (n.childNodes.length > 1) n.normalize();
      if (!n.textContent) n.replaceChildren();
      if (maxLength && (n.textContent?.length ?? 0) > maxLength) {
        n.textContent = (n.textContent ?? "").slice(0, maxLength);
        place(maxLength);
      }
    }
    onChange(n.textContent ?? "");
    onNode?.();
  };
  return <div ref={el} className={className} data-z={z} data-ph={tr(placeholder)} data-notr role="textbox" tabIndex={0}
    aria-multiline="true" aria-label={tr(label)} aria-placeholder={tr(placeholder)} contentEditable="plaintext-only"
    suppressContentEditableWarning spellCheck={false} onInput={input} onKeyDown={onKeyDown} />;
}

/** Bốn nấc cỡ chữ theo độ dài: ngắn thì lớn, dài thì nhỏ dần. */
export const sizeOf = (n: number) => (n <= 160 ? "xl" : n <= 420 ? "lg" : n <= 900 ? "md" : "sm");
export type Running = {
  /** Bản đang nghe, mốc từ và chữ đã đọc của nó. */
  src?: string; words?: Words; text?: string;
};
export function Paper({ value, onChange, placeholder, label, run, tags, fixed, ref, maxLength }: {
  value: string; onChange: (v: string) => void; placeholder: string; label?: string; run?: Running | null;
  /** Gạch chân các thẻ cảm xúc. */
  tags?: boolean;
  /** Giữ một cỡ chữ thay vì đổi theo độ dài. */
  fixed?: "xl" | "lg" | "md" | "sm"; ref?: React.Ref<EditorHandle>; maxLength?: number;
}) {
  const hand = useRef<EditorHandle>(null), me = useRef({}), at = useRef(-2);
  useImperativeHandle(ref, () => ({
    el: () => hand.current?.el() ?? null, focus: () => hand.current?.focus(), insert: (t) => hand.current?.insert(t),
  }));
  // Chữ lưu cùng bản đọc có thể còn hoặc đã bỏ thẻ cảm xúc: mốc từ tính theo đúng chữ đó, rồi quy về chữ trên trang.
  const said = run?.text?.trim() ?? "", raw = value.trim() === said, same = !!run?.words?.length
    && (raw || plain(value).trim() === said);
  const map = useRef<number[]>([]);
  useEffect(() => {
    const lead = value.length - value.trimStart().length;
    map.current = !same ? [] : raw ? Array.from({ length: said.length + 1 }, (_, i) => i + lead) : mapPlain(value);
    at.current = -2;
  }, [same, raw, said.length, value]);
  useEffect(() => { const k = me.current; return () => unmark(k); }, []);
  const paint = () => {
    const n = hand.current?.el()?.firstChild;
    at.current = -2;
    mark("sx-tag", me.current, tags ? tagsIn(n, n?.textContent ?? "") : []);
  };
  useEffect(paint, [value, tags]);
  useFrame(() => {
    const el = hand.current?.el(), n = el?.firstChild, t = same ? player.at(run?.src) : 0;
    const i = t > 0 && run?.words ? wordAt(run.words, t) : -1, key = t > 0 ? i : -1;
    if (!el || key === at.current) return;
    at.current = key;
    el.classList.toggle("live", t > 0);
    const w = i >= 0 ? run?.words?.[i] : undefined, m = map.current;
    mark("sx-said", me.current, w && n ? [rangeOf(n, 0, m[w[1]] ?? 0)] : []);
    mark("sx-now", me.current, w && n ? [rangeOf(n, m[w[0]] ?? 0, (m[w[1] - 1] ?? 0) + 1)] : []);
  });
  return <Editor ref={hand} className="sx-paper" value={value} onChange={onChange} onNode={paint}
    label={label ?? placeholder}
    placeholder={placeholder} z={fixed ?? sizeOf(value.length)} maxLength={maxLength} />;
}

/** voice: giọng đọc dòng này, hiện quả cầu của nó trước tên. */
export type ScriptLine = { id: string; who?: string; voice?: string; text: string; start?: number; words?: Words };
export type ScriptProps = {
  lines: ScriptLine[];
  /** Tên hiện của từng người nói theo mã; thiếu thì dùng chính mã đó. */
  names?: Record<string, string>;
  /** Bản đang nghe của kịch bản này. */
  src?: string;
  edit?: {
    onText: (id: string, v: string) => void; onWho?: (id: string, by: HTMLElement) => void;
    onRemove?: (id: string) => void; placeholder?: string;
  };
  onSeek?: (start: number) => void; onRename?: (who: string, name: string) => void;
  /** Chữ của một dòng vẽ theo cách khác (đánh dấu tên, chỗ khớp từ đang tìm). */
  render?: (l: ScriptLine) => React.ReactNode;
  /** Gạch chân các thẻ cảm xúc. */
  tags?: boolean;
};
export function Script({ lines, names = {}, src, edit, onSeek, onRename, render, tags }: ScriptProps) {
  const box = useRef<HTMLDivElement>(null), me = useRef({}), was = useRef(""), key = useId();
  const [naming, setNaming] = useState("");
  useEffect(() => { const k = me.current; return () => unmark(k); }, []);
  useEffect(() => { was.current = ""; }, [lines, src]);
  useEffect(() => {
    const all = tags ? [...box.current?.querySelectorAll(".ln") ?? []] : [];
    mark("sx-tag", me.current, all.flatMap((x, i) => tagsIn(x.firstChild, lines[i]?.text ?? "")));
  }, [lines, tags]);
  // Một vòng cho cả kịch bản: chỉ chạm vào trang khi sang từ khác.
  useFrame(() => {
    const el = box.current, t = player.at(src);
    if (!el) return;
    let i = -1;
    if (t > 0) for (let j = lines.length - 1; j >= 0; j--) if ((lines[j].start ?? Infinity) <= t) { i = j; break; }
    const l = lines[i], w = l?.words ? wordAt(l.words, t) : -1, k = `${t > 0 ? i : -2}:${w}`;
    if (k === was.current) return;
    was.current = k;
    const all = el.querySelectorAll<HTMLElement>(".ln");
    all.forEach((x, j) => x.classList.toggle("dim", t > 0 && (l?.words ? j >= i : j > i)));
    const x = l?.words?.[w], n = all[i]?.firstChild;
    const ok = x && n?.nodeType === Node.TEXT_NODE;
    mark("sx-said", me.current, ok ? [rangeOf(n, 0, x[1])] : []);
    mark("sx-now", me.current, ok ? [rangeOf(n, x[0], x[1])] : []);
  });
  const name = (w = "") => names[w] ?? w;
  return (
    <div className="sx-scr" ref={box}>
      {lines.map((l, i) => {
        const first = i === 0 || lines[i - 1].who !== l.who, who = name(l.who);
        return (
          <div className="sx-sl1" key={l.id}>
            <div className="who">
              {l.voice && <Orb voice={l.voice} />}
              {edit?.onWho ? <button type="button" aria-label={tf("Đổi người nói: {name}", { name: who })} data-notr
                onClick={(e) => edit.onWho?.(l.id, e.currentTarget)}>{who}</button>
                : onRename && first ? (naming === l.id
                  ? <Rename value={who} onDone={(v) => { setNaming(""); if (v && l.who) onRename(l.who, v); }} />
                  : <button type="button" aria-label={tf("Đổi tên {name}", { name: who })} data-notr
                    onClick={() => setNaming(l.id)}>{who}</button>)
                  : first && <span data-notr>{who}</span>}
            </div>
            {edit ? <Editor className="ln" value={l.text} label={trc("Câu nói", "Speech")}
              placeholder={edit.placeholder}
              onChange={(v) => edit.onText(l.id, v)} />
              : <div className="ln" id={`${key}-${i}`} data-notr>{render ? render(l) : l.text}</div>}
            <div className="tm num">
              {l.start !== undefined && (onSeek
                ? <button type="button" title="Nghe từ đây"
                  aria-label={tf("Nghe từ {time}", { time: fmtDur(Math.floor(l.start)) })}
                    onClick={() => onSeek(l.start!)}>{fmtDur(Math.floor(l.start))}</button>
                : <span>{fmtDur(Math.floor(l.start))}</span>)}
              {edit?.onRemove && lines.length > 1 && <button type="button" className="sx-ib sm" title="Xóa câu này"
                aria-label="Xóa câu này" onClick={() => edit.onRemove?.(l.id)}><PhIcon ph="x" size={14} /></button>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
function Rename({ value, onDone }: { value: string; onDone: (v: string) => void }) {
  const [v, setV] = useState(value);
  // eslint-disable-next-line jsx-a11y/no-autofocus -- ô này thay chính nút tên vừa bấm
  return <input autoFocus value={v} aria-label="Tên người nói" onChange={(e) => setV(e.target.value)}
    onFocus={(e) => e.target.select()} onBlur={() => onDone(v.trim())}
    onKeyDown={(e) => {
      if (e.key === "Enter") onDone(v.trim());
      if (e.key === "Escape") { e.stopPropagation(); onDone(""); }
    }} />;
}
