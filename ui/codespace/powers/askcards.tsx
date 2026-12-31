"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Các thẻ chờ người dùng giữa lượt: duyệt một việc (sửa tệp, chạy lệnh, mở trang, dùng connector) và connector cần
// kết nối lại. Thẻ câu hỏi chọn phương án ở questioncard.tsx.
import { useId, useState } from "react";
import * as I from "../../icons";
import { lazyView } from "../../lazy";
import type { AppStep, AskStep, OnAnswer } from "../../agentui";
import { ASK_GONE } from "../../codesync";
import { useArgs } from "../../argsedit";
import { cxHead } from "../../cxcard";
import { appName, type CxCard, type CxWrite } from "../../../shared/cxactions";
import { tf, tr, trCx } from "../../i18n";
import type { Part } from "../../worklog";
import { macText } from "../desk/macsteps";

const ASK_STATE: Record<string, string> = {
  ok: "Đã cho phép", always: "Luôn cho phép", chat: "Cho phép trong đoạn chat này", no: "Đã từ chối",
  gone: "Không còn chờ", typed: "Bạn đã nhắn thêm nên công cụ chưa chạy",
};
const ASK_TITLE: Record<string, string> = {
  site: "Cho Synchro dùng trình duyệt trên trang này?", edit: "Cho Synchro sửa tệp này?",
  bash: "Cho Synchro chạy lệnh này?", connector: "Cho Synchro dùng công cụ này?",
};
/** Tham số của công cụ connector sửa được khi chúng là một đối tượng JSON. */
const editableArgs = (a: AskStep) => {
  if (a.kind !== "connector") return false;
  try {
    const v: unknown = JSON.parse(a.detail || "{}");
    return !!v && typeof v === "object" && !Array.isArray(v);
  } catch {
    // Chi tiết không phải JSON (công cụ cũ ghi chữ thường): chỉ cho xem, không cho sửa.
    return false;
  }
};

/** Phần riêng khi lời gọi đi qua Composio: tài khoản, tham số chính, các thao tác ghi, phạm vi của quyền sẽ cấp. */
function CxInfo({ cx }: { cx: CxCard }) {
  const head = (w: CxWrite) => `${w.name} · ${trCx(w.act)}${w.main ? ` '${w.main}'` : ""}`;
  return (
    <div className="cs-ask-cx" data-testid="cs-ask-cx">
      {cx.writes?.length ? cx.writes.map((w, i) => (
        <div key={i} className="cs-ask-kv"><span data-notr>{head(w)}</span>
          {w.account && <span className="cs-muted" data-notr>{w.account}</span>}</div>
      )) : <>
        {cx.account && <div className="cs-ask-kv"><span className="cs-muted">{tr("Tài khoản")}</span>
          <span data-notr>{cx.account}</span></div>}
        {cx.params?.map(([k, v]) => (
          <div key={k} className="cs-ask-kv">
            <span className="cs-muted" data-notr>{k}</span><span data-notr>{v}</span></div>
        ))}
      </>}
      {cx.more ? <div className="cs-muted">{`+${cx.more} ${tr("thao tác khác trong cùng lời gọi")}`}</div> : null}
      {cx.strict
        ? <div className="cs-muted">
          {tr("Việc này chạy lệnh hoặc gọi API tùy ý nên Synchro luôn hỏi trước mỗi lần.")}</div>
        : cx.apps?.length ? <div className="cs-muted">
          {tr("Quyền bạn chọn chỉ áp dụng cho thao tác thay đổi dữ liệu trong")}{" "}
          <span data-notr>{cx.apps.map(appName).join(", ")}</span></div> : null}
    </div>
  );
}

/** Việc đã quyết: một dòng như câu hỏi đã trả lời, bấm để xem lại lệnh hay tham số. */
function Decided({ a, state, head }: { a: AskStep; state: string; head: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const line = <>{tr(ASK_STATE[state] ?? "")} <b data-notr>{head}</b>
    {a.edited && state !== "no" && <> · {tr("đã sửa tham số")}</>}</>;
  return (
    <div className="cs-q-done" data-testid="cs-ask-done" data-state={state}>
      {a.detail ? <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span>{line}</span><I.ChevronR size={12} /></button> : <p>{line}</p>}
      {open && a.detail && <pre id={id} className="cs-ask-d" data-notr>{a.detail.slice(0, 4000)}</pre>}
    </div>
  );
}

/** Câu hỏi duyệt: cho phép một lần, trong đoạn chat này (connector), luôn cho phép (theo loại), từ chối, hay "Bảo làm
 *  khác…" kèm lời dặn; công cụ connector sửa được tham số trước khi cho phép (kiểm theo schema như máy chủ). Gửi lỗi
 *  thì thẻ mở lại các nút và nói lý do; câu hỏi đã hết hạn thì ghi "Không còn chờ". */
export function Ask({ a, onAnswer }: { a: AskStep; onAnswer?: OnAnswer }) {
  const [note, setNote] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState("");
  const [gone, setGone] = useState(false);
  const [edit, setEdit] = useState<string | null>(null);
  const es = useArgs(edit, a.detail, a.schema);
  const blocked = !!es && (es.errors.length > 0 || !es.value);
  const state = gone ? "gone" : a.state;
  const cx = a.kind === "connector" ? a.cx : undefined;
  const conn = a.kind === "connector" ? a.conn : undefined;
  const head = cx ? cxHead(cx) : conn ? `${conn.name} · ${a.title}` : macText(a.title);
  const go = (ok: boolean, o: { always?: boolean; chat?: boolean; note?: string } = {}) => {
    if (!onAnswer || sending || (ok && blocked)) return;
    // Cho phép khi đang sửa và tham số khác bản đầu: gửi tham số đã sửa (máy chủ kiểm tra lại theo schema).
    const send = ok && es?.changed && es.value ? { ...o, input: es.value } : o;
    setSending(true); setErr("");
    Promise.resolve().then(() => onAnswer(a.id, ok, send)).then((e) => {
      if (!e) return;
      setSending(false);
      if (e === ASK_GONE) setGone(true); else setErr(e);
    }, (e: unknown) => {
      console.warn("[code-space] gửi câu trả lời duyệt lỗi", e);
      setSending(false); setErr("Không gửi được câu trả lời.");
    });
  };
  const always = a.kind === "site" ? `${tr("Luôn cho phép")} ${a.host ?? tr("trang này")}`
    : a.kind === "edit" ? tr("Cho phép mọi lần sửa tệp") : a.kind === "bash" ? tr("Luôn cho phép lệnh này")
      : tr("Luôn cho phép");
  const off = sending || !onAnswer;
  const editable = !!onAnswer && editableArgs(a);
  const until = conn && a.until
    ? new Date(a.until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }).replace(/\s/g, "\u00a0") : "";
  if (state !== "wait") return <Decided a={a} state={state} head={head} />;
  return (
    // Prism đặt lại khoảng đệm của thẻ duyệt (thẻ gốc có phần đầu riêng), nên khoảng đệm nằm ở lớp trong. Prism
    // coi mỗi phần tử interaction-takeover-card là "đang chờ người dùng quyết định" (quầng sáng, linh vật), nên chỉ
    // thẻ đang chờ mang mốc đó; việc đã quyết còn một dòng với mốc riêng.
    <div className="cs-ask" data-testid="interaction-takeover-card" data-state={state}><div className="cs-ask-in">
      <div className="cs-ask-t">{tr(ASK_TITLE[a.kind] ?? "")} <span data-notr>{head}</span></div>
      {(cx ? <CxInfo cx={cx} /> : a.about && <div className="cs-muted" data-notr>{a.about}</div>)}
      {a.destructive && (
        <div className="agy-callout cs-ask-warn" role="note"><I.Alert size={14} />
          <span>{tr("Công cụ này có thể tạo, sửa hoặc xóa dữ liệu trong ứng dụng của bạn.")}</span></div>
      )}
      {edit !== null && es ? (
        <div className="cs-ask-args">
          <textarea autoFocus className="agy-textarea cs-ta" data-testid="cs-ask-args" data-notr spellCheck={false}
            aria-label={tr("Tham số (JSON)")} aria-invalid={es.errors.length > 0} value={edit} disabled={sending}
            rows={Math.min(16, Math.max(4, edit.split("\n").length + 1))} onChange={(e) => setEdit(e.target.value)} />
          {es.errors.length ? (
            <ul className="cs-ask-errs" role="alert">
              {es.errors.slice(0, 6).map((x, i) => <li key={i} data-notr>{x}</li>)}</ul>
          ) : (
            <div className="cs-muted" role="status">{es.changed
              ? tr("Tham số hợp lệ. Cho phép sẽ chạy công cụ với tham số đã sửa.") : tr("Chưa sửa gì.")}</div>
          )}
        </div>
      ) : a.detail && <pre className="cs-ask-d" data-notr>{a.detail.slice(0, 4000)}</pre>}
      {until && (
        <div className="cs-muted">{tf("Chờ bạn trả lời tới {t}; quá giờ thì công cụ không chạy.", { t: until })}{" "}
          {tr("Nhắn trong khung chat cũng được: công cụ không chạy và Synchro đọc tin nhắn.")}</div>
      )}
      {note !== null ? (
        <div className="cs-ask-note">
          <input autoFocus data-testid="ask-question-writein" className="agy-field" value={note}
            aria-label={tr("Bảo Synchro nên làm thế nào thay vào đó…")}
            placeholder={tr("Nên làm thế nào?")} onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") go(false, { note }); if (e.key === "Escape") setNote(null); }} />
          <button type="button" className="cs-chip" data-primary disabled={off} onClick={() => go(false, { note })}>
            {tr("Gửi")}</button>
        </div>
      ) : (
        <div className="cs-ask-b">
          <button type="button" data-testid="ask-question-option" disabled={off || blocked} onClick={() => go(true)}>
            {tr(a.kind !== "connector" ? "Cho phép" : es?.changed ? "Cho phép với tham số đã sửa"
              : "Cho phép một lần")}</button>
          {a.kind === "connector" && !cx?.strict && (
            <button type="button" data-testid="ask-question-option" data-ask="chat" disabled={off || blocked}
              onClick={() => go(true, { chat: true })}>{tr("Cho phép trong đoạn chat này")}</button>
          )}
          {!cx?.strict && !a.once && (
            <button type="button" data-testid="ask-question-option" data-ask="always" disabled={off || blocked}
              onClick={() => go(true, { always: true })} data-notr={a.kind === "site" ? true : undefined}>
              {always}</button>
          )}
          {editable && (
            <button type="button" data-testid="ask-question-option" data-ask="edit" disabled={sending}
              aria-label={edit === null ? tr("Sửa tham số trước khi cho phép") : undefined}
              onClick={() => setEdit(edit === null ? a.detail || "{}" : null)}>
              {edit === null ? tr("Sửa") : tr("Hủy sửa")}</button>
          )}
          <button type="button" data-testid="ask-question-option" data-ask="no" disabled={off}
            onClick={() => go(false)}>{tr("Từ chối")}</button>
          <button type="button" data-testid="ask-question-option" data-ask="other" disabled={off}
            onClick={() => setNote("")}>{tr("Bảo làm khác…")}</button>
        </div>
      )}
      {err && <div className="cs-ask-s" role="alert">{tr(err)}</div>}
    </div></div>
  );
}

const ConnCards = lazyView(() => import("../../worklog").then((m) => m.ConnCards), null);
/** Connector cần đăng nhập lại, ứng dụng cần liên kết, hay hãng đang giới hạn tốc độ: cùng thẻ với khung chat, trong
 * khung  của Levitate. Lượt cũ thì thôi (connector có thể đã dùng lại được). */
export function AppCard({ s, live }: { s: AppStep; live: boolean }) {
  const url = s.d.url;
  if (!live || (s.kind === "link" && !(typeof url === "string" && /^https:\/\//.test(url)))) return null;
  return <div className="cs-app" data-testid="cs-app-card" data-kind={s.kind}>
    <ConnCards parts={[{ ...s.d, k: s.kind } as unknown as Part]} /></div>;
}
