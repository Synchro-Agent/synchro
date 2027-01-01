"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Phần trả lời của agent trong một lượt, dựng theo cấu trúc mà lớp áo Prism nhận ra (data-testid của khung hội thoại):
// giai đoạn của chế độ Tự động, nhóm Orchestra, chữ (code block có công cụ của Synchro Code), suy nghĩ, nhóm công cụ,
// diff, câu hỏi duyệt, danh sách việc, thẻ tệp đã đổi, dòng trạng thái lúc đang làm và "Đã làm trong …" khi xong.
// Kiểu xem của phiên quyết định phần nào hiện: Bình thường ẩn suy nghĩ, Suy nghĩ hiện suy nghĩ, Chi tiết mở sẵn mọi
// công cụ kèm đầu vào / đầu ra. Prism tự trang trí những gì xuất hiện; ở đây chỉ có dữ liệu của Synchro.
import { useEffect, useMemo, useState } from "react";
import * as I from "../icons";
import type { AskStep, AStep, OnAnswer, ToolStep, TView } from "../agentui";
import { stripPhases } from "../agentui";
import { Markdown, MdHost, type DevCtx } from "../md";
import { localizeNote } from "../../shared/agentfold";
import { ASK_GONE } from "../codesync";
import { useArgs } from "../argsedit";
import { cxHead } from "../cxcard";
import { appName, type CxCard, type CxWrite } from "../../shared/cxactions";
import { MODES, guessMode } from "../codeconst";
import { tf, tr, trCx, useLangVer } from "../i18n";
import { useRestStatus } from "../filestate";
import { sendText } from "../sending";
import { unredact } from "../devtools";
import { fmtDur, phasesOf } from "./compose";
import type { CNode } from "./session";
import { TeamCard, teamStatus } from "./team";
import { macLabel, macName, MacShots, macText } from "./desk/macsteps";
import { workFileUri } from "../../shared/workroot";

// Tên việc của công cụ (cùng bộ chữ với khung Code cũ, ui/agentui.tsx VERB).
const VERB: Record<string, string> = {
  bash: "Chạy lệnh", read_file: "Đọc", write_file: "Tạo / ghi", edit_file: "Sửa", list_files: "Liệt kê file",
  grep: "Tìm", browser_navigate: "Mở trang", browser_read: "Đọc trang", browser_screenshot: "Chụp màn hình",
  browser_click: "Bấm", browser_type: "Gõ", browser_key: "Nhấn phím", browser_scroll: "Cuộn trang",
  browser_console: "Xem console", open_pane: "Mở khung", load_skill: "Dùng skill", read_skill_file: "Đọc file skill",
  search_skills: "Tìm skill", run_skill_script: "Chạy script skill", update_plan: "Cập nhật danh sách việc",
};
// Việc đang làm cho dòng trạng thái ("Đang chạy lệnh, sửa file").
const DOING: Record<string, string> = {
  bash: "chạy lệnh", read_file: "đọc file", write_file: "ghi file", edit_file: "sửa file", list_files: "xem thư mục",
  grep: "tìm trong code", browser_navigate: "mở trang", browser_read: "đọc trang", browser_screenshot: "chụp trang",
  browser_click: "bấm", browser_type: "gõ", browser_key: "nhấn phím", browser_scroll: "cuộn trang",
  browser_console: "xem console", open_pane: "mở khung", load_skill: "đọc skill", read_skill_file: "đọc file skill",
  search_skills: "tìm skill", run_skill_script: "chạy script",
};
const desc = (t: ToolStep) => (typeof t.input.description === "string" ? t.input.description.trim() : "");
const argOf = (t: ToolStep) => {
  const i = t.input;
  const v = desc(t) ? desc(t) : typeof i.path === "string" ? i.path : typeof i.command === "string" ? i.command
    : typeof i.url === "string" ? i.url : typeof i.pattern === "string" ? i.pattern : "";
  return String(v).replace(/\s+/g, " ").slice(0, 160);
};
const base = (p: string) => p.split("/").pop() || p;
const uriOf = (p: string, sid: number | null) => (sid === null ? p : workFileUri(sid, p));
type Say = (m: string) => void;

function Tool({ t, live, verbose, sid }: { t: ToolStep; live: boolean; verbose: boolean; sid: number | null }) {
  const [open, setOpen] = useState(verbose);
  useEffect(() => { setOpen(verbose); }, [verbose]);
  const out = (t.output ?? (t.done ? macText(t.summary ?? "") : "")).trim();
  const input = Object.keys(t.input).length ? JSON.stringify(t.input, null, 2).slice(0, 4000) : "";
  const running = !t.done && live;
  const more = !!out || (verbose && !!input) || !!t.image;
  const toggle = () => { if (more) setOpen(!open); };
  return (
    <div className="cs-tool">
      {/* Dòng công cụ theo khuôn của chủ nhà gốc: huy hiệu +/- là con trực tiếp của tool-call-row. Có thêm một khung ở
          giữa thì Prism coi khung đó là thẻ tệp nằm trong câu chữ và thu nhỏ cả dòng. */}
      <div className="cs-tool-h" data-testid="tool-call-row" data-ag-tool-row="1"
        data-state={running ? "running" : "done"}>
        <button type="button" className="cs-tool-b" aria-expanded={open} onClick={toggle}>
          {running && <span data-testid="status-loading-spinner" className="cs-spin" aria-hidden />}
          <b>{VERB[t.name] ? tr(VERB[t.name]) : macName(t)}</b>
          <span className="cs-tool-arg" data-notr>{argOf(t)}</span>
          {t.ok === false && <em className="cs-tool-err">{tr("lỗi")}</em>}
        </button>
        {t.diff && (
          // Huy hiệu +/- là một nút riêng cạnh dòng, như ở chủ nhà gốc: tiêu điểm nằm ở huy hiệu chứ không ở cả dòng,
          // và Prism giành cú bấm vào nó để mở diff. Dấu trừ là "-" của bàn phím vì Prism nhận số dòng xóa theo dấu đó.
          // Đường dẫn tuyệt đối của tệp trong máy của người dùng (workspace của phiên), như chủ nhà gốc đưa đường dẫn
          // trên máy: Prism hỏi daemon diff của đúng tệp đó.
          <span role="button" tabIndex={0} data-testid="diff-line-count" className="cs-diffn"
            data-ag-diff-uri={uriOf(t.diff.path, sid)}
            data-ag-diff-json={JSON.stringify({ uri: uriOf(t.diff.path, sid), additions: t.diff.add,
              deletions: t.diff.del })} onClick={toggle}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault(); e.currentTarget.click();
            }}>
            <span className="cs-add">+{t.diff.add}</span> <span className="cs-del">-{t.diff.del}</span>
          </span>
        )}
      </div>
      {open && verbose && input && <pre className="cs-tool-out" data-testid="cs-tool-input" data-notr>{input}</pre>}
      {open && t.image && <img className="cs-shot" src={`data:image/jpeg;base64,${t.image}`}
        alt={tr("Ảnh chụp màn hình")} />}
      {open && out && <pre className="cs-tool-out" data-notr
        data-testid={t.name === "bash" ? "terminal-output" : undefined}>{out.slice(0, 20_000)}</pre>}
    </div>
  );
}

/** Tóm tắt một nhóm công cụ liền nhau: "Đã chạy 2 lệnh, sửa index.html +22 −0, đọc 3 mục". */
function groupLabel(ts: ToolStep[]) {
  const parts: string[] = [];
  const n = (name: string) => ts.filter((t) => t.name === name).length;
  if (n("bash")) parts.push(tf("chạy {n} lệnh", { n: n("bash") }));
  const edits = new Map<string, { add: number; del: number }>();
  for (const t of ts) if ((t.name === "write_file" || t.name === "edit_file") && t.ok !== false) {
    const p = String(t.diff?.path ?? t.input.path ?? "");
    const o = edits.get(p) ?? { add: 0, del: 0 };
    edits.set(p, { add: o.add + (t.diff?.add ?? 0), del: o.del + (t.diff?.del ?? 0) });
  }
  for (const [p, d] of edits) parts.push(tf("sửa {name} +{add} −{del}", { name: base(p), add: d.add, del: d.del }));
  const reads = n("read_file") + n("list_files") + n("grep");
  if (reads) parts.push(tf("đọc {n} mục", { n: reads }));
  const web = ts.filter((t) => t.name.startsWith("browser_")).length;
  if (web) parts.push(tf("{n} thao tác trình duyệt", { n: web }));
  for (const t of ts.filter((x) => x.name === "load_skill")) {
    parts.push(tf("dùng skill {name}", { name: String(t.input.name ?? "") }));
  }
  // Không nhóm được việc nào (công cụ trên máy, công cụ lạ, hay mọi lần sửa đều lỗi): một bước trên máy thì nói tên
  // của nó, còn lại chỉ đếm; không viết "Đã …".
  if (!parts.length) return (ts.length === 1 && macLabel(ts[0])) || tf("{n} thao tác", { n: ts.length });
  // Tiếng Anh không có chữ "Đã" đứng đầu nên viết hoa chữ đầu của phần việc.
  const s = tf("Đã {what}", { what: parts.join(", ") });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function Tools({ ts, live, verbose, sid }: { ts: ToolStep[]; live: boolean; verbose: boolean; sid: number | null }) {
  const [open, setOpen] = useState(verbose);
  useEffect(() => { setOpen(verbose); }, [verbose]);
  const run = live ? ts.find((t) => !t.done) : undefined;
  const label = run ? desc(run) || `${VERB[run.name] ? tr(VERB[run.name]) : macName(run)}…`
    : ts.length === 1 && desc(ts[0]) ? desc(ts[0]) : groupLabel(ts);
  return (
    // Như khung hội thoại gốc: tool-group-collapsible là nút mở, phần thân là khối ngay sau nó (Prism trang trí
    // cặp đó).
    <div className="cs-tools-g">
      <button type="button" data-testid="tool-group-collapsible" data-state={open ? "open" : "closed"}
        className="cs-tool-h cs-group-h" aria-expanded={open} onClick={() => setOpen(!open)}>
        {run && <span data-testid="status-loading-spinner" className="cs-spin" aria-hidden />}
        {/* Tóm tắt của nhóm là câu, không phải lệnh: chữ thường của luồng, không dùng phông mono của đối số. */}
        <span className="cs-group-l" data-notr={!run && ts.length === 1 && !!desc(ts[0]) ? true : undefined}>
          {label}</span>
        <I.ChevronR size={12} />
      </button>
      {open && (
        <div className="cs-group-b">
          {ts.map((t) => <Tool key={t.id} t={t} live={live} verbose={verbose} sid={sid} />)}
        </div>
      )}
    </div>
  );
}

function Think({ text, open: init }: { text: string; open: boolean }) {
  const [open, setOpen] = useState(init);
  useEffect(() => { setOpen(init); }, [init]);
  return (
    <div className="cs-think" data-testid="cs-think">
      <button type="button" data-testid="thinking-collapsible-trigger" aria-expanded={open}
        onClick={() => setOpen(!open)}>
        {tr("Suy nghĩ")}
      </button>
      {/* Chữ nằm trong một phần tử con: khi có bản dịch, style.css của Prism ẩn các phần tử con của khung này, còn chữ
          đứng trần thì không ẩn được. */}
      {open && <div className="cs-think-body" data-notr><div>{text}</div></div>}
    </div>
  );
}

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

/** Câu hỏi duyệt: cho phép một lần, trong đoạn chat này (connector), luôn cho phép (theo loại), từ chối, hay "Bảo làm
 *  khác…" kèm lời dặn; công cụ connector sửa được tham số trước khi cho phép (kiểm theo schema như máy chủ). Gửi lỗi
 *  thì thẻ mở lại các nút và nói lý do; câu hỏi đã hết hạn thì ghi "Không còn chờ". */
function Ask({ a, onAnswer }: { a: AskStep; onAnswer?: OnAnswer }) {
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
  return (
    // Prism đặt lại khoảng đệm của thẻ duyệt (thẻ gốc có phần đầu riêng), nên khoảng đệm nằm ở lớp trong. Prism
    // coi mỗi phần tử interaction-takeover-card là "đang chờ người dùng quyết định" (quầng sáng, linh vật), nên chỉ
    // thẻ đang chờ mang mốc đó; thẻ đã quyết ở lại trong lượt làm bản ghi với mốc riêng.
    <div className="cs-ask" data-testid={state === "wait" ? "interaction-takeover-card" : "cs-ask-done"}
      data-state={state}><div className="cs-ask-in">
      <div className="cs-ask-t">{tr(ASK_TITLE[a.kind] ?? "")} <span data-notr>{head}</span>
        {a.edited && state !== "wait" && state !== "no" && <span className="cs-muted"> · {tr("đã sửa tham số")}</span>}
      </div>
      {state === "wait" && (cx ? <CxInfo cx={cx} /> : a.about && <div className="cs-muted" data-notr>{a.about}</div>)}
      {state === "wait" && a.destructive && (
        <div className="agy-callout cs-ask-warn" role="note"><I.Alert size={14} />
          <span>{tr("Công cụ này có thể tạo, sửa hoặc xóa dữ liệu trong ứng dụng của bạn.")}</span></div>
      )}
      {edit !== null && es && state === "wait" ? (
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
      {state === "wait" && until && (
        <div className="cs-muted">{tf("Chờ bạn trả lời tới {t}; quá giờ thì công cụ không chạy.", { t: until })}{" "}
          {tr("Nhắn trong khung chat cũng được: công cụ không chạy và Synchro đọc tin nhắn.")}</div>
      )}
      {state !== "wait" ? <div className="cs-ask-s">{tr(ASK_STATE[state] ?? "")}</div> : note !== null ? (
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

function Text({ text, live, say, dev }: { text: string; live: boolean; say: Say; dev?: DevCtx }) {
  return (
    // Chữ của model, không phải chữ giao diện: bộ dịch trang của Synchro bỏ qua (nút trong khối code tự dịch).
    <div data-testid="planner-response-text" data-markdown-root="" className="cs-md" data-notr>
      {/* Markdown theo cấu trúc của chủ nhà gốc (khối code, bảng, checklist) để Prism trang trí như của chính nó. */}
      <MdHost value>
        <Markdown text={unredact(localizeNote(stripPhases(text), tr))} say={say} streaming={live} dev={dev} />
      </MdHost>
    </div>
  );
}

type Block = AStep | { k: "tools"; ts: ToolStep[] };
/** Bước của lượt: công cụ liền nhau gộp một nhóm; suy nghĩ chỉ hiện khi được bật; danh sách việc nằm ở thẻ riêng. */
function blocksOf(steps: AStep[], thinking: boolean): Block[] {
  const out: Block[] = [];
  for (const s of steps) {
    if (s.k === "think") { if (thinking) out.push(s); continue; }
    if (s.k !== "tool") { out.push(s); continue; }
    if (s.name === "update_plan") continue;
    const last = out[out.length - 1];
    if (last?.k === "tools") last.ts.push(s); else out.push({ k: "tools", ts: [s] });
  }
  return out;
}

/** Dòng trạng thái khi agent đang làm: việc đang làm, thời gian, số token. */
function Status({ steps, start, tokens, idle }: { steps: AStep[]; start: number; tokens: number; idle?: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const sec = Math.max(0, now - start);
  let label = tr(idle ?? "Đang suy nghĩ");
  const cur = [...steps].reverse().find((x): x is ToolStep => x.k === "tool" && !x.done);
  if (steps.some((x) => x.k === "ask" && x.state === "wait")) label = tr("Đang chờ bạn duyệt");
  else if (cur && desc(cur)) label = desc(cur);
  else if (cur) {
    const tail: string[] = [];
    for (let i = steps.length - 1; i >= 0; i--) {
      const x = steps[i];
      if (x.k !== "tool") break;
      const name = macName(x);
      const d = DOING[x.name] ? tr(DOING[x.name]) : name.charAt(0).toLowerCase() + name.slice(1);
      if (!tail.includes(d)) tail.unshift(d);
    }
    const last = tail.slice(-3).join(", ");
    label = last.charAt(0).toUpperCase() + last.slice(1);
  }
  const tk = tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : String(tokens);
  return (
    <div className="cs-status" data-testid="cs-status" role="status">
      <span data-testid="status-loading-spinner" className="cs-spin" aria-hidden />
      <span className="cs-status-l">{label}</span>
      <span className="cs-muted" data-notr>{sec >= 1000 ? `${fmtDur(sec)} · ` : ""}{tk} tokens</span>
    </div>
  );
}

/** Giai đoạn của lượt: chế độ đã chọn; chế độ Tự động kể các giai đoạn model đã đi qua (Plan › Code). */
function Phases({ n }: { n: CNode }) {
  const short = (k: string) => tr(MODES.find((x) => x.k === k)?.short ?? k);
  if (n.mode !== "auto") {
    return <div data-testid="autonomous-mode-inline" className="cs-phase" data-mode={n.mode}>{short(n.mode)}</div>;
  }
  const ph = phasesOf(n.ai);
  const list = ph.length ? ph : [guessMode(n.user, n.atts)];
  return (
    <div data-testid="autonomous-mode-inline" className="cs-phase" data-mode="auto"
      title={tr("Synchro tự chọn và chuyển giai đoạn")}>
      <span>{short("auto")}</span>
      {list.map((k, i) => (
        <span key={i} className="cs-phase-k" data-phase={k}><I.ChevronR size={10} />{short(k)}</span>
      ))}
    </div>
  );
}

/** Tệp agent đã sửa trong lượt: gộp theo đường dẫn, mỗi tệp một dòng có số dòng thêm / bớt. Bấm đầu thẻ để gấp danh
 *  sách; nút Xem lại và từng dòng tệp mở khung Tệp ở chế độ so sánh. */
function Changed({ steps, onReview }: { steps: AStep[]; onReview?: (path: string) => void }) {
  const [open, setOpen] = useState(true);
  const files = new Map<string, { add: number; del: number }>();
  for (const s of steps) if (s.k === "tool" && s.diff) {
    const f = files.get(s.diff.path) ?? { add: 0, del: 0 };
    files.set(s.diff.path, { add: f.add + s.diff.add, del: f.del + s.diff.del });
  }
  if (!files.size) return null;
  const sum = [...files.values()].reduce((a, f) => ({ add: a.add + f.add, del: a.del + f.del }), { add: 0, del: 0 });
  return (
    <div data-testid="changed-files-card" className="cs-changed">
      <div data-testid="changed-files-card-header" className="cs-changed-h">
        <button type="button" className="cs-changed-f" aria-expanded={open} onClick={() => setOpen(!open)}>
          {tf("{n} tệp đã đổi", { n: files.size })}
          <span className="cs-add">+{sum.add}</span> <span className="cs-del">−{sum.del}</span>
          <span className="cs-chev"><I.ChevronR size={13} /></span>
        </button>
        {onReview && (
          <button type="button" data-testid="changed-files-card-review" className="cs-changed-v review-button"
            onClick={() => onReview([...files.keys()][0])}>{tr("Xem lại")}</button>
        )}
      </div>
      {open && [...files].map(([p, f]) => (
        <button key={p} type="button" className="cs-changed-row" data-notr disabled={!onReview}
          onClick={() => onReview?.(p)}><span>{p}</span>
          <span className="cs-add">+{f.add}</span> <span className="cs-del">−{f.del}</span></button>
      ))}
    </div>
  );
}

/** Dấu của một việc trong danh sách; việc đang làm mang vòng quay để Prism biết danh sách còn chạy. */
function planMark(status: string, running: boolean) {
  if (status === "completed") return <I.Check size={12} />;
  if (status === "in_progress" && running) {
    return (
      <svg data-testid="status-loading-spinner" width="16" height="16" viewBox="0 0 16 16" className="cs-plan-spin">
        <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="26 12" /></svg>
    );
  }
  return <I.CircleDashed size={14} />;
}

/** Dòng chờ của lượt vừa gửi. Còn tệp đang lên thì nói phần trăm của tệp: lúc này model chưa bắt đầu làm. */
function Waiting({ files }: { files: string[] }) {
  const up = useRestStatus(files);
  return (
    <div className="cs-wait" data-testid="agent-loading">
      <span data-testid="status-loading-spinner" className="cs-spin" aria-hidden />
      {up.pct === null ? tr("Synchro đang làm…") : sendText(up.off ? "wait" : up.pct / 100)}</div>
  );
}

/** Phần trả lời của agent cho một lượt. ws: chỉ lượt cuối, khi workspace chưa dùng được (thử lại / trả lời không cần
 *  workspace). dev: công cụ của code block (Diff với lượt trước, chấp nhận vào tệp ngữ cảnh, bung đoạn bị ẩn…). */
export function AgentTurn({ n, live, onAnswer, say, ws, view, thinking, dev, sid, onReview }: {
  n: CNode; live: boolean; onAnswer: OnAnswer; say: Say; ws?: { retry: () => void; skip: () => void }; view: TView;
  thinking: boolean; dev?: DevCtx; sid: number | null; onReview?: (path: string) => void;
}) {
  // Tên bước có đường dẫn xen giữa nên bộ dịch của trang không đổi giúp: đổi ngôn ngữ thì vẽ lại.
  useLangVer();
  const steps = useMemo(() => n.steps ?? [], [n.steps]);
  const running = live && !n.done;
  const blocks = useMemo(() => blocksOf(steps, thinking), [steps, thinking]);
  // "Đã làm trong …" của lượt đã xong: như khung hội thoại gốc, kiểu xem Bình thường thu phần công cụ và suy nghĩ
  // vào dòng này (mở ra thì Prism tự mở luôn các nhóm công cụ bên trong); Suy nghĩ và Chi tiết để mở sẵn. Người dùng
  // bấm thì giữ lựa chọn đó tới khi đổi kiểu xem.
  const [pick, setPick] = useState<boolean | null>(null);
  useEffect(() => { setPick(null); }, [view]);
  const shut = pick ?? view === "normal";
  const nSteps = steps.filter((x) => x.k === "tool" && x.name !== "update_plan").length;
  const worked = !running && n.done && nSteps > 0;
  const shutNow = worked && shut;
  const body = (
    <div className="cs-steps">
      {blocks.map((b, i) => {
        const last = running && i === blocks.length - 1;
        // "Đã làm trong …" đang thu lại: ẩn công cụ và suy nghĩ, giữ chữ trả lời và câu hỏi duyệt.
        if (shutNow && (b.k === "tools" || b.k === "think")) return null;
        if (b.k === "tools") {
          return <Tools key={i} ts={b.ts} live={running && (last || b.ts.some((t) => !t.done))}
            verbose={view === "verbose"} sid={sid} />;
        }
        if (b.k === "text") return <Text key={i} text={b.text} live={last} say={say} dev={dev} />;
        if (b.k === "think") {
          return <Think key={i} text={b.text.length < 200 ? tr(b.text) : b.text}
            open={view === "verbose" || (view === "thinking" && last)} />;
        }
        if (b.k === "steer") {
          return <div key={i} className="cs-steer"><span>{tr("Bạn nhắn thêm")}</span>
            <span data-notr>{b.text}</span></div>;
        }
        if (b.k === "ask") return <Ask key={b.id} a={b} onAnswer={running ? onAnswer : undefined} />;
        return null;
      })}
    </div>
  );
  return (
    <div data-testid="agent-response" className="cs-agent" aria-busy={running}>
      <Phases n={n} />
      {n.orch && <TeamCard s={n.orch} live={running} />}
      {worked && (
        <button type="button" data-testid="worked-for-collapsible" className="cs-worked" aria-expanded={!shut}
          onClick={() => setPick(!shut)}>
          {n.took ? tf("Đã làm trong {t} · {n} bước", { t: fmtDur(n.took), n: nSteps })
            : tf("Đã làm {n} bước", { n: nSteps })}
          <I.ChevronR size={12} />
        </button>
      )}
      {steps.length ? body : n.ai ? <Text text={n.ai} live={running} say={say} dev={dev} /> : null}
      {!!n.plan?.length && (
        <div data-testid="step-plan" className="cs-plan" id={"cs-plan" + n.id}>
          {n.plan.map((p, i) => (
            <div key={i} data-testid="step-plan-item" className="cs-plan-i" data-notr
              data-status={p.status === "completed" ? "done" : p.status}>
              {/* Mỗi việc là một ô dấu 16px rồi tới chữ, như danh sách việc của chủ nhà gốc: Prism vẽ dấu xong / đang
                  làm / chờ vào đúng ô đầu và tô chữ ở phần tử cuối, nên cột chữ thẳng hàng ở mọi trạng thái. */}
              <span className="cs-plan-m" aria-hidden>{planMark(p.status, running)}</span>
              <span>{p.content}</span></div>
          ))}
        </div>
      )}
      <Changed steps={steps} onReview={onReview} />
      {!running && <MacShots steps={steps} />}
      {running && (steps.length > 0 || !!n.orch) && (
        <Status steps={steps} start={n.time} tokens={n.usage ? n.usage.input + n.usage.output : 0}
          idle={teamStatus(n.orch)} />
      )}
      {running && !steps.length && !n.ai && !n.orch && <Waiting files={(n.files ?? []).map((f) => f.name)} />}
      {!!n.skills?.length && (
        <div className="cs-skills">
          {n.skills.map((k) => (
            <span key={k} data-testid="resource-link" className="cs-skill">
              <I.M icon="Scroll" size={13} />{tr("Đang dùng skill")}: <span data-notr>{k}</span></span>
          ))}
        </div>
      )}
      {n.noWs && <div className="cs-note" data-testid="system-message-row">
        {tr("Trả lời không có workspace: chưa sửa tệp nào của bạn.")}</div>}
      {n.wsWait && (
        <div className="cs-wswait" role="status">
          <div><b>{tr("Chưa làm gì trong repo của bạn.")}</b> {tr(n.wsWait)}</div>
          {ws && (
            <div className="cs-ask-b">
              <button type="button" data-testid="cs-ws-retry" onClick={ws.retry}>{tr("Thử lại")}</button>
              <button type="button" data-testid="cs-ws-skip" onClick={ws.skip}>
                {tr("Trả lời không cần workspace")}</button>
            </div>
          )}
        </div>
      )}
      {n.stopped && (
        <div data-testid="cleared-step-notice" className="cs-stopped">
          <I.Stop size={11} />{tr("Đã dừng · giữ lại phần đã viết")}</div>
      )}
    </div>
  );
}
