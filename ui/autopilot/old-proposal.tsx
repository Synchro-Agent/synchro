"use client";
// Đề xuất chờ duyệt.
import { useState } from "react";
import { tf, tr, trKey } from "../i18n";
import * as I from "../icons";
import { Markdown } from "../md";
import { ScopeChoice, useIsAdmin, type Scope } from "../skillsui";
import { Spinner } from "../spinner";
import { api, changed } from "./api";
import { APPROVE, KIND_ICON, KIND_LABEL } from "./state";
import { when } from "./time";
import type { Proposal } from "./types";

export function ProposalCard({ p, say, onDone }: { p: Proposal; say: (m: string) => void; onDone: () => void }) {
  const [busy, setBusy] = useState<"" | "approve" | "reject">("");
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  // Skill đề xuất: tạo cho riêng mình hay đưa vào Thư viện cho mọi người (chỉ quản trị viên).
  const admin = useIsAdmin();
  const [scope, setScope] = useState<Scope>("me");
  const pl = p.payload as { name?: string; description?: string; skill_md?: string; files?: { path: string }[]; instructions?: string; source?: string; host?: string; url?: string; connector?: string; tool?: string; input?: unknown };
  const decide = async (decision: "approve" | "reject") => {
    setBusy(decision);
    const edits = p.kind === "skill" ? { ...(draft === null ? {} : { skill_md: draft }), ...(scope === "org" ? { scope } : {}) } : draft === null ? undefined : { instructions: draft };
    try {
      const r = await api<{ proposal: Proposal }>("POST", "/api/autopilot/proposals", { id: p.id, decision, edits });
      const why = tr((r.proposal.result ?? "").slice(0, 160));
      say(r.proposal.status === "failed" ? tf("Đã cho phép nhưng công cụ báo lỗi: {why}", { why })
        : decision === "reject" ? tr("Đã bỏ qua đề xuất")
        : p.kind === "skill" ? tr(scope === "org" ? "Đã tạo skill và thêm vào thư viện cho mọi người" : "Đã tạo skill")
        : p.kind === "action" ? tr("Synchro đang làm việc đã duyệt, xong sẽ có thông báo") : tr("Đã cho phép"));
      changed(); onDone();
    } catch (e) { say((e as Error).message); onDone(); }
    setBusy("");
  };
  const err = p.status === "pending" && p.result?.startsWith("Lỗi:") ? p.result : null;
  const body = p.kind === "skill" ? pl.skill_md ?? "" : p.kind === "action" ? pl.instructions ?? "" : "";
  return (
    <div className={`tk-prop ${p.status}`}>
      <div className="tk-prop-h">
        <span className={`tk-prop-ic ${p.kind}`}>{KIND_ICON[p.kind]}</span>
        <span className="tk-t"><b data-notr>{p.title}</b><em>{tr(KIND_LABEL[p.kind])}{p.taskTitle ? <> · <span data-notr>{p.taskTitle}</span></> : null} · {when(p.at)}</em></span>
        {p.status !== "pending" && <span className={`tk-st ${p.status}`}>{p.status === "done" ? tr("Đã duyệt") : p.status === "rejected" ? tr("Đã bỏ qua") : p.status === "running" ? tr("Đang làm") : tr("Lỗi")}</span>}
      </div>
      {p.kind === "skill" && pl.description && <p className="tk-prop-d" data-notr>{pl.description}</p>}
      {p.kind === "site" ? <p className="tk-prop-d">{tr("Việc tự động cần mở trang này nhưng trang chưa có trong danh sách trang được phép.")} <span data-notr>{pl.url || pl.host}</span></p>
        : p.kind === "tool" ? <p className="tk-prop-d">{tr("Công cụ này đang để chế độ hỏi trước mỗi lần dùng. Tham số:")} <code data-notr>{p.summary}</code></p>
        : <div className="mdx tk-prop-s"><Markdown text={p.summary} say={say} /></div>}
      {pl.source && <a className="tk-src" href={pl.source} target="_blank" rel="noopener noreferrer" data-notr><I.External size={12} />{pl.source.replace(/^https?:\/\//, "").slice(0, 80)}</a>}
      {(p.kind === "skill" || p.kind === "action") && p.status === "pending" && <>
        <button type="button" className={`tk-more ${open ? "on" : ""}`} onClick={() => setOpen(!open)}><I.Chevron size={12} />{p.kind === "skill" ? tr("Xem và sửa SKILL.md") : tr("Xem và sửa việc Synchro sẽ làm")}{pl.files?.length ? ` · ${pl.files.length} ${tr("tệp kèm theo")}` : ""}</button>
        {open && <textarea className="field mono tk-prop-md" aria-label={p.kind === "skill" ? tr("Xem và sửa SKILL.md") : tr("Xem và sửa việc Synchro sẽ làm")} value={draft ?? body} onChange={(e) => setDraft(e.target.value)} rows={12} spellCheck={false} data-notr />}
      </>}
      {err && <div className="sk-err"><span data-notr>{trKey(err)}</span></div>}
      {p.kind === "skill" && p.status === "pending" && <ScopeChoice value={scope} onChange={setScope} admin={admin} disabled={!!busy} />}
      {p.status !== "pending" && p.result && <p className="tk-prop-r" data-notr>{trKey(p.result).slice(0, 600)}</p>}
      {p.status === "pending" && <div className="tk-acts">
        <button className="btn dark" disabled={!!busy} onClick={() => decide("approve")}>{busy === "approve"
          ? <Spinner className="art-spin sm" /> : <I.Check size={14} />}{tr(APPROVE[p.kind])}</button>
        <button className="btn" disabled={!!busy} onClick={() => decide("reject")}>{tr("Bỏ qua")}</button>
      </div>}
    </div>
  );
}
