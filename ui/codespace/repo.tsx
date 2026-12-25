"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Repo GitHub của phiên ở đầu khung Levitate (data-testid="project-header" của ứng dụng gốc): tên repo và nhánh hiện
// tại; bấm tên repo mở hộp thoại Repo GitHub (kết nối, nhóm theo chủ, tìm, trang sau, repo riêng tư, clone vào phiên,
// ngắt kết nối, lối "Không thấy repo của tổ chức?"), bấm nhánh mở "Nhánh mới" (tạo, hoặc chuyển sang nhánh đã có: cùng
// một lệnh của máy chủ). Hộp thoại theo khung của Prism (.agy-dialog), nội dung là của Synchro Code
// (ui/ghrepomodal.tsx).
import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import * as I from "../icons";
import { tr } from "../i18n";
import { lazyView } from "../lazy";
import { codePrefsNow } from "../codesync";
import type { GitState } from "../wsclient";
import { Dialog } from "./attach";
import { branchDefault, okBranch, repoShort } from "./work";

const RepoModal = lazyView(() => import("../ghrepomodal").then((m) => m.RepoModal), null);
type Say = (m: string) => void;

/** Hỏi một dòng chữ (tên nhánh, tiêu đề pull request) trong hộp thoại của Prism. */
export function AskLine({ title, init = "", ok, need, check, onCancel, onOk }: {
  title: string; init?: string; ok: string; need?: boolean; check?: (v: string) => string | null;
  onCancel: () => void; onOk: (v: string) => void;
}) {
  const [v, setV] = useState(init);
  const bad = check?.(v.trim()) ?? null;
  const can = (!need || !!v.trim()) && !bad;
  return (
    <Dialog label={title} onClose={onCancel}>
      <input className="agy-field cs-field" data-testid="cs-ask-input" autoFocus value={v} aria-label={title}
        onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && can) onOk(v.trim()); }} />
      {bad && v.trim() && <div className="cs-muted cs-small" role="alert">{bad}</div>}
      <div className="cs-row-btns">
        <button type="button" className="cs-chip" onClick={onCancel}>{tr("Hủy")}</button>
        <button type="button" className="cs-chip" data-primary data-testid="cs-ask-ok" disabled={!can}
          onClick={() => onOk(v.trim())}>{ok}</button>
      </div>
    </Dialog>
  );
}

/** Hộp "Nhánh mới": gõ tên nhánh mới hoặc tên một nhánh đã có (máy chủ tạo nếu chưa có, không thì chuyển sang). */
export function BranchAsk({ onCancel, onOk }: { onCancel: () => void; onOk: (b: string) => void }) {
  return (
    <AskLine title={tr("Nhánh mới")} init={branchDefault(codePrefsNow()?.branchPrefix ?? "synchro")}
      ok={tr("Tạo hoặc chuyển nhánh")} need onCancel={onCancel} onOk={onOk}
      check={(b) => (okBranch(b) ? null : tr("Tên nhánh chỉ gồm chữ, số, . _ / - và không có .."))} />
  );
}

// Thanh bên thu thành dải biểu tượng của Prism (phím [) ẩn mọi project-header trong khung chia, cả nút ở đầu khung:
// lúc đó nút bỏ móc ấy để GitHub vẫn thấy và bấm được.
function useRailMode() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const h = document.documentElement, k = "data-ag-cs-sidebar-collapsed";
    const f = () => setOn(h.getAttribute(k) === "1");
    f();
    const mo = new MutationObserver(f);
    mo.observe(h, { attributes: true, attributeFilter: [k] });
    return () => mo.disconnect();
  }, []);
  return on;
}

export type ProjectApi = { repo: () => void; branch: () => void };
/** Đầu khung: repo và nhánh của phiên, hoặc nút "GitHub" khi phiên chưa gắn repo. */
export function ProjectHeader({ git, available, reason, ensureSid, say, onCloned, onBranch, api }: {
  git?: GitState; available: boolean; reason?: string; ensureSid: () => number; say: Say;
  onCloned: (g: GitState, sid: number) => void; onBranch: (b: string) => void;
  /** Mở hộp thoại repo / nhánh từ nơi khác: đầu khung hẹp ẩn hai nút này và đưa chúng vào menu Thêm. */
  api?: RefObject<ProjectApi | null>;
}) {
  const [open, setOpen] = useState(false);
  const [branch, setBranch] = useState(false);
  const rail = useRailMode();
  const repo = git?.git ? git.repo : null;
  const pick = () => (available ? setOpen(true) : say(reason ?? tr("Workspace chưa sẵn sàng")));
  useEffect(() => { if (api) api.current = { repo: pick, branch: () => setBranch(true) }; });
  return (
    <div className="cs-proj">
      <button type="button" data-testid={rail ? "cs-project" : "project-header"} className="cs-proj-b" onClick={pick}
        aria-label={repo ?? "GitHub"}
        onPointerEnter={RepoModal.preload} onFocus={RepoModal.preload}
        title={available ? (repo ? repo : tr("Kết nối repo GitHub vào phiên này")) : reason}>
        <span data-testid="project-header-icon" className="cs-proj-i"><I.GitHub size={15} /></span>
        <span className="cs-ell" data-notr={repo ? "" : undefined}>
          {repo ? repoShort(repo) : "GitHub"}</span>
      </button>
      {git?.git && (
        <button type="button" className="cs-proj-b cs-muted" data-testid="cs-branch-chip"
          title={tr("Tạo nhánh mới hoặc chuyển nhánh")} aria-label={git.branch} onClick={() => setBranch(true)}>
          <I.Branch size={13} /><span className="cs-ell" data-notr>{git.branch}</span></button>
      )}
      {open && createPortal(
        <RepoModal prism git={git} ensureSid={ensureSid} say={say} onClose={() => setOpen(false)}
          onCloned={(g, sid) => { setOpen(false); onCloned(g, sid); }} />, document.body)}
      {branch && <BranchAsk onCancel={() => setBranch(false)} onOk={(b) => { setBranch(false); onBranch(b); }} />}
    </div>
  );
}
