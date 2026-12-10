"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của không gian Runo với Obsidian Prism, xem ui/codespace/README.md)
// Một lượt của phiên Code dựng theo cấu trúc mà lớp áo Prism nhận ra (data-testid của khung hội thoại): tin của người
// dùng, phần trả lời của agent gồm chữ, suy nghĩ, công cụ, diff, câu hỏi duyệt, danh sách việc và thẻ tệp đã đổi.
// Prism tự trang trí những gì xuất hiện; ở đây chỉ có dữ liệu của Synchro.
import { useState } from "react";
import type { AskStep, AStep, ToolStep } from "../agentui";
import { stripPhases } from "../agentui";
import { Markdown } from "../md";
import { localizeNote } from "../../shared/agentfold";
import { tf, tr } from "../i18n";
import { unredact } from "../devtools";
import type { CNode } from "./session";

// Tên việc của công cụ (cùng bộ chữ với khung Code cũ, ui/agentui.tsx VERB).
const VERB: Record<string, string> = {
  bash: "Chạy lệnh", read_file: "Đọc", write_file: "Tạo / ghi", edit_file: "Sửa", list_files: "Liệt kê file",
  grep: "Tìm", browser_navigate: "Mở trang", browser_read: "Đọc trang", browser_screenshot: "Chụp màn hình",
  browser_click: "Bấm", browser_type: "Gõ", browser_key: "Nhấn phím", browser_scroll: "Cuộn trang",
  browser_console: "Xem console", open_pane: "Mở khung", load_skill: "Dùng skill", read_skill_file: "Đọc file skill",
  search_skills: "Tìm skill", run_skill_script: "Chạy script skill", update_plan: "Cập nhật danh sách việc",
};
const argOf = (t: ToolStep) => {
  const i = t.input;
  const v = typeof i.description === "string" && i.description.trim() ? i.description
    : typeof i.path === "string" ? i.path : typeof i.command === "string" ? i.command
      : typeof i.url === "string" ? i.url : typeof i.pattern === "string" ? i.pattern : "";
  return String(v).replace(/\s+/g, " ").slice(0, 160);
};
type Say = (m: string) => void;

function Tool({ t, live }: { t: ToolStep; live: boolean }) {
  const [open, setOpen] = useState(false);
  const out = (t.output ?? t.summary ?? "").trim();
  const running = !t.done && live;
  return (
    <div className="cs-tool" data-testid="tool-call-row" data-ag-tool-row="1" data-state={running ? "running" : "done"}>
      <button type="button" className="cs-tool-h" aria-expanded={open} onClick={() => out && setOpen(!open)}>
        {running && <span data-testid="status-loading-spinner" className="cs-spin" aria-hidden />}
        <b>{tr(VERB[t.name] ?? t.name)}</b>
        <span className="cs-tool-arg" data-notr>{argOf(t)}</span>
        {t.ok === false && <em className="cs-tool-err">{tr("lỗi")}</em>}
        {t.diff && (
          <span data-testid="diff-line-count" className="cs-diffn" data-ag-diff-uri={t.diff.path}
            data-ag-diff-json={JSON.stringify({ uri: t.diff.path, additions: t.diff.add, deletions: t.diff.del })}>
            <span className="cs-add">+{t.diff.add}</span> <span className="cs-del">−{t.diff.del}</span>
          </span>
        )}
      </button>
      {open && out && <pre className="cs-tool-out" data-notr>{out.slice(0, 20_000)}</pre>}
    </div>
  );
}

function Think({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="cs-think">
      <button type="button" data-testid="thinking-collapsible-trigger" aria-expanded={open}
        onClick={() => setOpen(!open)}>
        {tr("Suy nghĩ")}
      </button>
      {open && <div className="cs-think-body" data-notr>{text}</div>}
    </div>
  );
}

const ASK_STATE: Record<string, string> = {
  ok: "Đã cho phép", always: "Luôn cho phép", chat: "Đã cho phép", no: "Đã từ chối", gone: "Không còn chờ",
  typed: "Đã trả lời",
};
function Ask({ a, onAnswer }: { a: AskStep; onAnswer: (id: string, ok: boolean, always?: boolean) => void }) {
  const wait = a.state === "wait";
  return (
    // Prism đặt lại khoảng đệm của thẻ duyệt (thẻ gốc có phần đầu riêng), nên khoảng đệm nằm ở lớp trong.
    <div className="cs-ask" data-testid="interaction-takeover-card" data-state={a.state}><div className="cs-ask-in">
      <div className="cs-ask-t">{a.title}</div>
      {a.detail && <pre className="cs-ask-d" data-notr>{a.detail.slice(0, 4000)}</pre>}
      {wait ? (
        <div className="cs-ask-b">
          <button type="button" data-testid="ask-question-option" onClick={() => onAnswer(a.id, true)}>
            {tr("Cho phép")}</button>
          <button type="button" data-testid="ask-question-option" onClick={() => onAnswer(a.id, true, true)}>
            {tr("Luôn cho phép")}</button>
          <button type="button" data-testid="ask-question-option" onClick={() => onAnswer(a.id, false)}>
            {tr("Từ chối")}</button>
        </div>
      ) : <div className="cs-ask-s">{tr(ASK_STATE[a.state] ?? "")}</div>}
    </div></div>
  );
}

function Text({ text, live, say }: { text: string; live: boolean; say: Say }) {
  return (
    <div data-testid="planner-response-text" data-markdown-root="" className="cs-md">
      <Markdown text={unredact(localizeNote(stripPhases(text), tr))} say={say} streaming={live} />
    </div>
  );
}

function Step({ s, live, onAnswer, say }: {
  s: AStep; live: boolean; onAnswer: Parameters<typeof Ask>[0]["onAnswer"]; say: Say;
}) {
  if (s.k === "text") return <Text text={s.text} live={live} say={say} />;
  if (s.k === "think") return <Think text={s.text} />;
  if (s.k === "steer") return <div className="cs-steer"><span>{tr("Bạn nhắn thêm")}</span>{s.text}</div>;
  if (s.k === "ask") return <Ask a={s} onAnswer={onAnswer} />;
  if (s.name === "update_plan") return null;
  return <Tool t={s} live={live} />;
}

/** Tệp agent đã sửa trong lượt: gộp theo đường dẫn, mỗi tệp một dòng có số dòng thêm / bớt. */
function Changed({ steps }: { steps: AStep[] }) {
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
        {tf("{n} tệp đã đổi", { n: files.size })}
        <span className="cs-add">+{sum.add}</span> <span className="cs-del">−{sum.del}</span>
      </div>
      {[...files].map(([p, f]) => (
        <div key={p} className="cs-changed-row" data-notr><span>{p}</span>
          <span className="cs-add">+{f.add}</span> <span className="cs-del">−{f.del}</span></div>
      ))}
    </div>
  );
}

export function Turn({ n, live, onAnswer, say, ws }: {
  n: CNode; live: boolean; onAnswer: (id: string, ok: boolean, always?: boolean) => void; say: Say;
  /** Chỉ lượt cuối: thử lại, hay trả lời không cần workspace khi workspace chưa dùng được. */
  ws?: { retry: () => void; skip: () => void };
}) {
  const steps = n.steps ?? [];
  const running = live && !n.done;
  return (
    <div className="cs-turn" id={"cs-n" + n.id}>
      <div data-testid="user-input-step" className="cs-user">
        <div data-testid="user-message">
          <div data-testid="user-message-bubble" className="agy-user-bubble">
            <div data-testid="user-message-content" data-notr>{unredact(n.user)}</div>
          </div>
        </div>
      </div>
      <div data-testid="agent-response" className="cs-agent" aria-busy={running}>
        {steps.length ? steps.map((s, i) => <Step key={i} s={s} live={running && i === steps.length - 1}
          onAnswer={onAnswer} say={say} />) : n.ai ? <Text text={n.ai} live={running} say={say} /> : null}
        {!!n.plan?.length && (
          <div data-testid="step-plan" className="cs-plan">
            {n.plan.map((p, i) => (
              <div key={i} data-testid="step-plan-item" data-status={p.status} data-notr>{p.content}</div>
            ))}
          </div>
        )}
        <Changed steps={steps} />
        {running && !steps.length && !n.ai && (
          <div className="cs-wait"><span data-testid="status-loading-spinner" className="cs-spin" aria-hidden />
            {tr("Synchro đang làm…")}</div>
        )}
        {n.noWs && <div className="cs-note">{tr("Trả lời không có workspace: chưa sửa tệp nào của bạn.")}</div>}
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
        {n.stopped && <div className="cs-note">{tr("Đã dừng")}</div>}
      </div>
    </div>
  );
}
