"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của không gian Runo với Obsidian Prism, xem ui/codespace/README.md)
// Nhóm Orchestra trong một lượt của Runo: cùng dữ liệu với thẻ Workflow của trang chat (OrchState: thành viên, nhánh
// việc, nhật ký), dựng bằng cấu trúc nhóm agent con mà Prism trang trí (coordinator-section-header ở đầu, mỗi thành
// viên một dòng subagent-node, bấm vào thì mở agy-subagent-popover kể các nhánh của thành viên đó). Đếm giờ, trạng
// thái và câu nhật ký dùng chung ui/orchtext.ts nên hai nơi kể như nhau.
import { useEffect, useState } from "react";
import * as I from "../icons";
import { tf, tr, trc } from "../i18n";
import { serverNow } from "../clock";
import { ORCH_ROLES, PHASE_LABEL, type OrchMember, type OrchState } from "../../shared/orchestra";
import { dur, logLine, mark, role, said, settled, tok, tokens, type Status } from "../orchtext";

// Dòng trạng thái của lượt khi nhóm đang làm mà trưởng nhóm chưa dùng công cụ nào (cùng chữ với khung Code cũ).
const TEAM_STATUS: Partial<Record<string, string>> = {
  plan: "Trưởng nhóm đang chia việc", work: "Cả nhóm đang làm", review: "Quản lý đang duyệt",
};
export const teamStatus = (s?: OrchState) => (s && !s.off ? TEAM_STATUS[s.phase] : undefined);

function Mark({ st, live }: { st: Status; live: boolean }) {
  if (st === "done") return <I.Check size={13} />;
  if (st === "failed" || st === "fail") return <I.X size={13} />;
  if ((st === "working" || st === "run" || st === "redo") && live) {
    return <span data-testid="status-loading-spinner" className="cs-spin" aria-hidden />;
  }
  return <I.CircleDashed size={13} />;
}

export function TeamCard({ s: raw, live }: { s: OrchState; live: boolean }) {
  const s = settled(raw, live);
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState<string | null>(null);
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
  const log = s.log ?? [];
  const total = s.tasks.length, done = s.tasks.filter((t) => t.status === "done").length;
  const ending = live && (s.phase === "done" || s.phase === "failed");
  const phase = ending ? trc("Đang hoàn tất", "Orchestra")
    : !live && (s.phase === "final" || s.phase === "review") ? tr(PHASE_LABEL.done) : tr(PHASE_LABEL[s.phase]);
  const last = Math.max(s.started, ...log.map((l) => l.at));
  const elapsed = dur((s.ended ?? s.paused ?? (live ? Math.max(now, s.started) : last)) - s.started);
  const title = s.title || tr("Việc của nhóm");
  const byId = new Map(s.tasks.map((t) => [t.id, t.title]));
  const name = (id?: string) => (id ? byId.get(id) ?? id : "");
  const key = (m: OrchMember) => `${m.role}-${m.model}`;
  const members = ORCH_ROLES.flatMap((r) => s.members.filter((m) => m.role === r));
  return (
    <section className="agy-card cs-team" data-testid="cs-team" data-phase={s.phase} aria-label="Orchestra">
      <button type="button" data-testid="coordinator-section-header" className="cs-team-h" aria-expanded={open}
        onClick={() => setOpen(!open)}>
        {ticking && <span data-testid="status-loading-spinner" className="cs-spin" aria-hidden />}
        <span className="cs-team-t" data-notr>{title}</span>
        <span className="cs-muted cs-team-m" data-notr>
          {[phase, tf("{n} agent", { n: s.members.length }), tf("{done}/{total} việc", { done, total }), elapsed]
            .join(" · ")}</span>
        <I.ChevronR size={13} />
      </button>
      {open && (
        <div className="cs-team-b">
          {members.map((m) => {
            const k = key(m), mine = s.tasks.filter((t) => t.model === m.model && t.role === m.role);
            return (
              <div key={k} className="cs-sub-wrap">
                <div data-testid="subagent-node" data-state={m.status} className="cs-sub" role="button" tabIndex={0}
                  aria-expanded={who === k} aria-label={`${role(m.role)}: ${m.name}, ${said(m.status)}`}
                  onClick={() => setWho(who === k ? null : k)}
                  onKeyDown={(e) => { if (e.key === "Enter") setWho(who === k ? null : k); }}>
                  <Mark st={m.status} live={live} />
                  <span className="cs-muted">{role(m.role)}</span>
                  <b className="cs-sub-n" data-notr>{m.name}</b>
                  <span className="cs-muted">{said(m.status)}</span>
                  {m.tokens > 0 && <span className="rounded-full" data-notr>≈{tok(m.tokens)}</span>}
                </div>
                {who === k && (
                  <div className="agy-subagent-popover cs-sub-pop" data-testid="cs-sub-pop" role="group"
                    aria-label={m.name}>
                    {!mine.length && <div className="cs-muted">{tr("Chưa nhận nhánh việc nào")}</div>}
                    {mine.map((t) => (
                      <div key={t.id} className="cs-sub-task" data-state={t.status}>
                        <Mark st={t.status} live={live} />
                        <span className="cs-sub-n" data-notr>{t.title}</span>
                        <span className="cs-muted" data-notr>
                          {[said(t.status), t.tokens > 0 ? tokens(t.tokens) : "", t.ms && t.ms >= 1000 ? dur(t.ms) : ""]
                            .filter(Boolean).join(" · ")}</span>
                        {t.note && t.status !== "done" && <em className="cs-muted cs-sub-note" data-notr>
                          {tr(t.note)}</em>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {log.length > 0 && (
            <div className="cs-team-log" aria-label={tr("Nhật ký của nhóm")}>
              <div className="cs-mgroup-h">{tr("Nhật ký của nhóm")}</div>
              <ol>
                {log.map((l, k) => (
                  <li key={k}><time className="cs-muted" data-notr>{mark(l.at - s.started)}</time>
                    <span data-notr>{logLine(l, name)}</span></li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
