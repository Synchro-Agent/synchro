"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Thẻ câu hỏi của model: mỗi lần một câu, mỗi lựa chọn một hàng (dấu tròn: chọn một, dấu vuông: chọn nhiều), phím 1-6
// chọn nhanh, luôn có chỗ gõ ý khác, Bỏ qua thì model tự chọn. Trả lời xong thì thẻ còn một dòng, bấm để xem lại.
import { useEffect, useId, useRef, useState } from "react";
import * as I from "../../icons";
import { tf, tr, trc } from "../../i18n";
import { ASK_GONE } from "../../codesync";
import type { AskA, AskQ } from "../../../shared/types/agent";
import { SKIP_TEXT } from "../../askcard";
import { answered, cleaned, messageOf, questionsOf, summary, toggle, typed } from "./questions";

type Send = (a: AskA[] | null) => void | Promise<string | null | void>;
// Đang chọn dở mà đổi phiên hay khung hội thoại vẽ lại thì không mất phần đã chọn.
const drafts = new Map<string, { at: number; a: (AskA | undefined)[] }>();

function Done({ qs, a, state }: { qs: AskQ[]; a?: AskA[]; state: "ok" | "skip" | "gone" | "old" }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const line = state === "ok" ? <>{trc("Bạn chọn:", "Levitate")} <b data-notr>{summary(a)}</b></>
    : state === "skip" ? tr("Bạn đã bỏ qua câu hỏi, model tự chọn.")
      : state === "old" ? tr("Câu hỏi của lượt trước") : tr("Câu hỏi không còn chờ trả lời.");
  return (
    <div className="cs-q-done" data-testid="cs-question-done" data-state={state}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span>{line}</span><I.ChevronR size={12} /></button>
      {open && <dl id={id}>{qs.map((q, i) => (
        <div key={i}><dt data-notr>{q.q}</dt>
          <dd data-notr>{a ? summary([a[i]]) : q.options.map((o) => o.label).join(" · ")}</dd></div>))}</dl>}
    </div>
  );
}

export function QuestionCard({ id, qs, state, a, onSend }: {
  id: string; qs: AskQ[]; state: "wait" | "ok" | "skip" | "gone" | "old"; a?: AskA[]; onSend?: Send;
}) {
  const saved = drafts.get(id);
  const [at, setAt] = useState(saved?.at ?? 0);
  const [draft, setDraft] = useState<(AskA | undefined)[]>(saved?.a ?? []);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState("");
  const [gone, setGone] = useState(false);
  const box = useRef<HTMLDivElement>(null), other = useRef<HTMLInputElement>(null);
  const name = useId();
  const now = gone ? "gone" : state;
  useEffect(() => {
    if (now === "wait") drafts.set(id, { at, a: draft }); else drafts.delete(id);
  }, [id, at, draft, now]);
  // Thẻ vừa hiện mà người dùng không đang gõ ở đâu thì nhận phím luôn; đang gõ dở thì không giành con trỏ.
  useEffect(() => {
    if (now !== "wait") return;
    const el = document.activeElement as HTMLElement | null;
    const typing = el?.isContentEditable ? !!el.textContent?.trim() : el instanceof HTMLInputElement
      || el instanceof HTMLTextAreaElement;
    if (!typing && matchMedia("(pointer: fine)").matches) box.current?.focus({ preventScroll: true });
  }, [id, now]);
  if (now !== "wait") return <Done qs={qs} a={a} state={now} />;
  const i = Math.min(at, qs.length - 1), q = qs[i], cur = draft[i], last = i === qs.length - 1;
  const all = qs.every((_, k) => answered(draft[k]));
  const off = sending || !onSend;
  const send = (v: AskA[] | null) => {
    if (off) return;
    setSending(true); setErr("");
    Promise.resolve(onSend(v)).then((e) => {
      if (!e) return;
      setSending(false);
      if (e === ASK_GONE) setGone(true); else setErr(e);
    }, (e: unknown) => {
      console.warn("[code-space] gửi câu trả lời lỗi", e);
      setSending(false); setErr("Không gửi được câu trả lời.");
    });
  };
  const set = (v: AskA) => {
    const next = [...draft]; next[i] = v; setDraft(next);
    return next;
  };
  const go = (d = draft) => {
    if (!answered(d[i])) return;
    if (!last) { setAt(i + 1); box.current?.focus({ preventScroll: true }); return; }
    const miss = qs.findIndex((_, k) => !answered(d[k]));
    if (miss >= 0) setAt(miss); else send(cleaned(qs, d));
  };
  const choose = (label: string) => {
    if (off) return;
    const d = set(toggle(q, cur, label));
    // Chọn một thì sang câu kế ngay; câu cuối của thẻ nhiều câu còn chờ bấm Gửi để kịp xem lại.
    if (!q.multi && (!last || qs.length === 1)) go(d);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
    const field = e.target === other.current;
    if (!field && /^[1-6]$/.test(e.key) && q.options[Number(e.key) - 1]) {
      e.preventDefault(); choose(q.options[Number(e.key) - 1].label);
    } else if (e.key === "Enter" && (field || e.target === box.current)) { e.preventDefault(); go(); }
  };
  return (
    // Prism coi interaction-takeover-card là "đang chờ người dùng quyết định" (quầng sáng, linh vật), như thẻ duyệt.
    <div className="cs-ask cs-q" data-testid="interaction-takeover-card" data-kind="question" data-state="wait"
      ref={box}
      tabIndex={-1} role="group" aria-label={tr("Synchro cần bạn chọn")} onKeyDown={onKey}><div className="cs-ask-in">
      <div className="cs-q-h">
        <span className="cs-q-t" id={name} data-notr>{q.q}</span>
        {qs.length > 1 && <span className="cs-q-n" data-testid="cs-question-at">{i + 1}/{qs.length}</span>}
      </div>
      {q.note && <p className="cs-q-w" data-notr>{q.note}</p>}
      {q.multi && <p className="cs-q-w">{tr("Chọn được nhiều")}</p>}
      <div className="cs-q-l" role={q.multi ? "group" : "radiogroup"} aria-labelledby={name}>
        {q.options.map((o, k) => {
          const on = !!cur?.pick.includes(o.label);
          return (
            <button key={o.label} type="button" role={q.multi ? "checkbox" : "radio"} aria-checked={on} disabled={off}
              data-testid="ask-question-option" className="cs-q-o" onClick={() => choose(o.label)}>
              <i className="cs-q-m" data-multi={q.multi || undefined} aria-hidden="true">
                {on && q.multi && <I.Check size={11} />}</i>
              <span data-notr><b>{o.label}</b>{o.note && <em>{o.note}</em>}</span>
              <kbd aria-hidden="true">{k + 1}</kbd>
            </button>
          );
        })}
        <label className="cs-q-o cs-q-other" data-on={!!cur?.other?.trim() || undefined}>
          <I.Pencil size={14} />
          <input ref={other} data-testid="ask-question-writein" value={cur?.other ?? ""} placeholder={tr("Ý khác…")}
            aria-label={tr("Ý khác…")} maxLength={2000} disabled={off}
            onChange={(e) => set(typed(q, cur, e.target.value))} />
        </label>
      </div>
      <div className="cs-q-f">
        {i > 0 && <button type="button" className="cs-q-b" disabled={off} onClick={() => setAt(i - 1)}>
          {tr("Quay lại")}</button>}
        <button type="button" className="cs-q-b" data-testid="cs-question-skip" disabled={off}
          onClick={() => send(null)}
          title={tr("Model tự chọn phương án hợp lý nhất rồi làm tiếp")}>{trc("Bỏ qua", "thẻ hỏi")}</button>
        <span className="cs-q-sp" />
        {last ? (
          <button type="button" className="cs-q-b" data-primary data-testid="cs-question-send" disabled={off || !all}
            onClick={() => go()}>{sending ? tr("Đang gửi…") : tr("Gửi")}</button>
        ) : (
          <button type="button" className="cs-q-b" data-primary data-testid="cs-question-next"
            disabled={off || !answered(cur)}
            onClick={() => go()}>{trc("Tiếp", "thẻ hỏi")}</button>
        )}
      </div>
      {err && <div className="cs-ask-s" role="alert">{tr(err)}</div>}
      <span className="cs-sr" aria-live="polite">
        {qs.length > 1 ? tf("Câu {n} trên {total}", { n: i + 1, total: qs.length }) : ""}</span>
    </div></div>
  );
}

/** Khối ```ask trong câu trả lời của lượt không có workspace: cùng thẻ, câu trả lời gửi thành tin nhắn kế tiếp. */
export const askBlock = (turn: number, onAsk?: (text: string) => void) =>
  function AskBlock(code: string, closed: boolean) {
  if (!closed) return <p className="cs-q-w" role="status">{tr("Đang soạn câu hỏi…")}</p>;
  const qs = questionsOf(code);
  return qs && <QuestionCard id={`ask-${turn}-${qs[0].q}`} qs={qs} state={onAsk ? "wait" : "old"}
    onSend={onAsk && ((a) => onAsk(a ? messageOf(qs, a) : tr(SKIP_TEXT)))} />;
};
