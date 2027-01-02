"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Nhóm Orchestra trong một lượt của Levitate. Thu gọn: tên việc, giai đoạn, số phần, thời gian và một dải dấu (mỗi phần
// một dấu, dấu cuối là bước của trưởng nhóm). Mở ra: các giai đoạn theo thứ tự, từng phần dưới giai đoạn của nó (bấm để
// xem kết quả và bản vá), thành viên, nhật ký. Dựng bằng cấu trúc nhóm agent con mà Prism trang trí
// (coordinator-section-header, subagent-node, agy-subagent-popover). Dữ liệu và câu chữ cùng nguồn với thẻ của khung chat
// (OrchState, ui/orchtext.ts) nên hai nơi kể như nhau; phần tính ở powers/workflow.ts.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import * as I from "../icons";
import { tf, tr, trc } from "../i18n";
import { serverNow } from "../clock";
import { ORCH_ROLES, PHASE_LABEL, type OrchMember, type OrchState, type OrchTaskView } from "../../shared/orchestra";
import { dur, gotText, logLine, mark, phaseText, role, said, settled, tok, tokens, type Cell } from "../orchtext";
import { PartResult } from "./powers/partresult";
import { partBad, partCell, phasesOf, waitsFor, type PhaseKey } from "./powers/workflow";

// Dòng trạng thái của lượt khi nhóm đang làm mà trưởng nhóm chưa dùng công cụ nào (cùng chữ với khung Code cũ).
const TEAM_STATUS: Partial<Record<string, string>> = {
  plan: "Trưởng nhóm đang chia việc", work: "Cả nhóm đang làm", review: "Quản lý đang duyệt",
};
export const teamStatus = (s?: OrchState) => (s && !s.off ? TEAM_STATUS[s.phase] : undefined);

const PHASE: Record<PhaseKey, () => string> = {
  plan: () => trc("Chia việc", "Orchestra"), work: () => trc("Cả nhóm làm", "Orchestra"),
  review: () => trc("Duyệt", "Orchestra"), final: () => trc("Viết câu trả lời", "Orchestra"),
};
const CELL: Record<Cell, () => string> = {
  done: () => said("done"), run: () => said("run"), wait: () => said("wait"), fail: () => said("fail"),
  skip: () => said("skip"), conflict: () => trc("Bản vá cần xem lại", "Orchestra"),
  stop: () => trc("Đã dừng", "Orchestra"), hold: () => trc("Chờ bạn", "Orchestra"),
};

const GLYPH: Record<Cell, (p: { size: number }) => ReactNode> = {
  done: I.Check, fail: I.X, conflict: I.Alert, stop: I.Stop, skip: I.Minus, hold: I.Clock, wait: I.CircleDashed,
  run: I.CircleDashed,
};
/** Dấu tình trạng: mỗi loại một hình riêng, không chỉ khác màu. */
function Mark({ c, live, size = 13 }: { c: Cell; live: boolean; size?: number }) {
  if (c === "run" && live) return <span data-testid="status-loading-spinner" className="cs-spin" aria-hidden />;
  const G = GLYPH[c];
  return <span className="cs-wf-m" data-c={c} aria-hidden><G size={size} /></span>;
}
// Nhóm đã xong việc thì người còn "chờ" là người không phải làm gì: không nói họ đang chờ nữa.
const memberCell = (m: OrchMember, over: boolean): Cell => (m.status === "working" ? "run"
  : m.status === "failed" ? "fail" : m.status === "done" ? "done" : over ? "skip" : "wait");

// Thẻ được dựng lại khi lượt xong (từ trên câu trả lời xuống dòng gọn): thứ người dùng đang mở thì vẫn mở.
type Kept = { open: boolean; part: string | null };
const kept = new Map<string, Kept>();
function useKept(id: string | undefined, first: boolean): [Kept, (p: Partial<Kept>) => void] {
  const [v, set] = useState<Kept>(() => (id && kept.get(id)) || { open: first, part: null });
  return [v, (p) => {
    const next = { ...v, ...p };
    set(next);
    if (!id) return;
    kept.set(id, next);
    if (kept.size > 60) kept.delete(kept.keys().next().value!);
  }];
}

export type TeamActs = {
  /** Mở khung Thay đổi ở một tệp của lượt này. */
  onReview?: (path: string) => void;
  /** Nhờ trưởng nhóm làm lại một phần (tin nhắn kế tiếp); không có khi phiên đang chạy. */
  onRetry?: (text: string) => void;
  say?: (m: string) => void;
};

function Part({ t, s, title, live, open, onToggle, acts }: {
  t: OrchTaskView; s: OrchState; title: (id: string) => string; live: boolean; open: boolean; onToggle: () => void;
  acts: TeamActs;
}) {
  const c = partCell(t), waits = waitsFor(t, s.tasks, title), bad = partBad(t);
  const note = t.note && (t.status !== "done" || t.conflict || t.unapplied || t.redo) ? tr(t.note) : "";
  // Chỉ mở được khi có gì để xem: phần đã nộp, hay lý do nó hỏng.
  const can = t.status === "done" ? !!s.id : bad;
  const meta = [CELL[c](), t.redo && c !== "run" ? trc("Đã làm lại", "Orchestra") : "", gotText([t]),
    t.ms && t.ms >= 1000 ? dur(t.ms) : "", t.tokens > 0 ? tokens(t.tokens) : ""].filter(Boolean);
  const name = title(t.id);
  return (
    <div className="cs-wf-part" data-testid="cs-part" data-state={t.status} data-cell={c}>
      <button type="button" className="cs-wf-row" aria-expanded={can ? open : undefined} disabled={!can} onClick={onToggle}>
        <Mark c={c} live={live} />
        <span className="cs-wf-n" data-notr>{name}</span>
        <span className="cs-wf-who cs-muted" data-notr>{t.via ? `${t.name} → ${t.via}` : t.name}</span>
        <span className="cs-wf-meta cs-muted" data-notr>{meta.join(" · ")}</span>
        {can ? <I.ChevronR size={12} /> : <i />}
      </button>
      {waits.length > 0 && <div className="cs-wf-sub cs-muted" data-notr>{tf("chờ: {what}", { what: waits.join(", ") })}</div>}
      {note && !open && <div className="cs-wf-sub cs-muted" data-notr>{note}</div>}
      {open && can && (
        <div className="cs-wf-open">
          {note && <div className="cs-wf-why" data-notr>{note}</div>}
          {t.status === "done" && s.id && <PartResult run={s.id} part={t.id} stamp={`${t.ms ?? 0}`} onReview={acts.onReview}
            say={acts.say ?? (() => undefined)} />}
          {bad && acts.onRetry && !live && (
            <div className="cs-ask-b"><button type="button" data-testid="cs-part-retry" onClick={() => acts.onRetry!(tf(
              "Làm lại phần “{t}” mà nhóm chưa xong{why}. Giữ nguyên các phần khác.",
              { t: name, why: note ? ` (${note})` : "" }))}>{tr("Thử lại phần này")}</button></div>
          )}
        </div>
      )}
    </div>
  );
}

function Members({ s, live, title }: { s: OrchState; live: boolean; title: (id: string) => string }) {
  const [who, setWho] = useState<string | null>(null);
  const list = ORCH_ROLES.flatMap((r) => s.members.filter((m) => m.role === r));
  return (
    <div className="cs-wf-sec">
      <div className="cs-mgroup-h">{trc("Thành viên", "codeSpace")}</div>
      {list.map((m) => {
        const k = `${m.role}-${m.model}`, mine = s.tasks.filter((t) => t.model === m.model && t.role === m.role);
        const over = !live || !!s.ended, word = over && m.status === "idle" ? "" : said(m.status);
        return (
          <div key={k} className="cs-sub-wrap">
            <div data-testid="subagent-node" data-state={m.status} className="cs-sub" role="button" tabIndex={0}
              aria-expanded={who === k} aria-label={[`${role(m.role)}: ${m.name}`, word].filter(Boolean).join(", ")}
              onClick={() => setWho(who === k ? null : k)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault(); setWho(who === k ? null : k);
              }}>
              <Mark c={memberCell(m, over)} live={live} />
              <span className="cs-muted">{role(m.role)}</span>
              <span className="cs-sub-n" data-notr>{m.name}</span>
              <span className="cs-muted" data-notr>{[mine.length ? tf("{n} phần", { n: mine.length }) : "", word]
                .filter(Boolean).join(" · ")}</span>
              {m.tokens > 0 && <span className="rounded-full" data-notr>≈{tok(m.tokens)}</span>}
            </div>
            {who === k && (
              <div className="agy-subagent-popover cs-sub-pop" data-testid="cs-sub-pop" role="group" aria-label={m.name}>
                {!mine.length && <div className="cs-muted">{m.role === "boss" ? tr("Chia việc và viết câu trả lời")
                  : m.role === "manager" ? tr("Duyệt kết quả của nhóm") : tr("Chưa nhận phần nào")}</div>}
                {mine.map((t) => (
                  <div key={t.id} className="cs-sub-task" data-state={t.status}>
                    <Mark c={partCell(t)} live={live} />
                    <span className="cs-sub-n" data-notr>{title(t.id)}</span>
                    <span className="cs-muted">{said(t.status)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Log({ s, title }: { s: OrchState; title: (id?: string) => string }) {
  const log = s.log ?? [], box = useRef<HTMLOListElement>(null), stick = useRef(true);
  // Dòng mới ở cuối: cuộn theo, trừ khi người xem đã cuộn lên đọc dòng cũ.
  useLayoutEffect(() => { const e = box.current; if (e && stick.current) e.scrollTop = e.scrollHeight; }, [log.length]);
  if (!log.length) return null;
  return (
    <div className="cs-team-log" aria-label={tr("Nhật ký của nhóm")}>
      <div className="cs-mgroup-h">{tr("Nhật ký của nhóm")}</div>
      <ol ref={box} onScroll={(e) => {
        const b = e.currentTarget;
        stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 8;
      }}>
        {log.map((l, k) => (
          <li key={k}><time className="cs-muted" data-notr>{mark(l.at - s.started)}</time>
            <span data-notr>{logLine(l, title)}</span></li>
        ))}
      </ol>
    </div>
  );
}

export function TeamCard({ s: raw, live, hold = false, first = false, ...acts }: {
  s: OrchState; live: boolean;
  /** Lượt đang chờ người dùng duyệt hay chọn: bước của trưởng nhóm mang dấu chờ. */
  hold?: boolean;
  /** Mở sẵn: thẻ nằm trong dòng gọn thì người dùng đã bấm một lần để xem nó. */
  first?: boolean;
} & TeamActs) {
  const s = settled(raw, live);
  const [v, keep] = useKept(s.id, first);
  // Giờ theo đồng hồ máy chủ (mốc của bản chụp do máy chủ ghi); chỉ chạy khi nhóm còn làm.
  const [now, setNow] = useState(() => serverNow());
  const ticking = live && !s.ended && !s.paused;
  useEffect(() => {
    if (!ticking) return;
    setNow(serverNow());
    const t = setInterval(() => setNow(serverNow()), 1000);
    return () => clearInterval(t);
  }, [ticking]);
  if (s.off) return null;
  const log = s.log ?? [], phases = phasesOf(s, live, hold), lead = phases.at(-1)!.cell;
  const total = s.tasks.length, done = s.tasks.filter((t) => partCell(t) === "done").length;
  const ending = live && (s.phase === "done" || s.phase === "failed");
  const phase = hold && lead === "hold" ? tr(PHASE_LABEL.approval) : ending ? trc("Đang hoàn tất", "Orchestra")
    : !live && (s.phase === "final" || s.phase === "review") ? tr(PHASE_LABEL.done) : phaseText(s);
  const last = Math.max(s.started, ...log.map((l) => l.at));
  const elapsed = dur((s.ended ?? s.paused ?? (live ? Math.max(now, s.started) : last)) - s.started);
  // Tên phần của nhóm chất liệu do Synchro đặt (dịch được); tên khác là chữ của trưởng nhóm.
  const names = new Map(s.tasks.map((t) => [t.id, s.kind === "material" ? tr(t.title) : t.title]));
  const title = (id?: string) => (id ? names.get(id) ?? id : "");
  const by = (r: OrchMember["role"]) => s.members.find((m) => m.role === r)?.name;
  const doer: Partial<Record<PhaseKey, string>> = { plan: by("boss"), review: by("manager") ?? by("boss"), final: by("boss") };
  return (
    <section className="agy-card cs-team" data-testid="cs-team" data-phase={s.phase} aria-label="Orchestra">
      <button type="button" data-testid="coordinator-section-header" className="cs-team-h" aria-expanded={v.open}
        onClick={() => keep({ open: !v.open })}>
        {ticking && !hold && <span data-testid="status-loading-spinner" className="cs-spin" aria-hidden />}
        <span className="cs-team-t" data-notr>{s.title || tr("Việc của nhóm")}</span>
        <span className="cs-muted cs-team-m" data-notr>
          {[phase, total ? tf("{done}/{total} phần", { done, total }) : "", elapsed].filter(Boolean).join(" · ")}</span>
        <I.ChevronR size={13} />
      </button>
      {total > 0 && (
        // Dấu của từng phần, vạch ngăn, dấu của bước trưởng nhóm. Chữ đầy đủ đã ở dòng trên và trong phần mở ra.
        <div className="cs-wf-strip" data-testid="cs-team-strip" aria-hidden>
          {s.tasks.map((t) => <i key={t.id} data-cell={partCell(t)}><Mark c={partCell(t)} live={live} size={12} /></i>)}
          <b />
          <i data-cell={lead}><Mark c={lead} live={live} size={12} /></i>
        </div>
      )}
      {v.open && (
        <div className="cs-team-b" data-testid="cs-team-body">
          {phases.map((p) => (
            <div key={p.k} className="cs-wf-phase" data-testid="cs-phase" data-k={p.k} data-cell={p.cell}>
              <div className="cs-wf-ph" aria-current={p.cell === "run" || p.cell === "hold" ? "step" : undefined}>
                <Mark c={p.cell} live={live} />
                <span>{s.kind === "material" && p.k === "final" ? trc("Làm sản phẩm", "Orchestra") : PHASE[p.k]()}</span>
                <span className="cs-muted cs-wf-doer" data-notr>{p.k === "work"
                  ? (total ? `${done}/${total}` : "") : doer[p.k] ?? ""}</span>
              </div>
              {p.k === "work" && s.tasks.map((t) => (
                <Part key={t.id} t={t} s={s} title={title} live={live} acts={acts} open={v.part === t.id}
                  onToggle={() => keep({ part: v.part === t.id ? null : t.id })} />
              ))}
            </div>
          ))}
          {s.picked && <p className="cs-wf-note cs-muted">
            {tf("{m} dẫn nhóm vì là model của lượt này; model mạnh hơn chỉ duyệt hoặc nhận phần quá sức nó",
              { m: by("boss") ?? "" })}</p>}
          <Members s={s} live={live} title={title} />
          <Log s={s} title={title} />
        </div>
      )}
    </section>
  );
}
