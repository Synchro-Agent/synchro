"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Repo GitHub của phiên: hộp thoại Repo GitHub (kết nối, nhóm theo chủ, tìm, trang sau, repo riêng tư, clone vào phiên,
// ngắt kết nối, lối "Không thấy repo của tổ chức?") và ô "Nhánh mới" (tạo, hoặc chuyển sang nhánh đã có: cùng một lệnh
// của máy chủ). Hai chip mở chúng nằm ở thanh ngữ cảnh dưới ô soạn (frame/contextbar.tsx; chip repo mang
// data-testid="project-header" của ứng dụng gốc). Hộp thoại theo khung của Prism (.agy-dialog), nội dung là của Synchro
// Code (ui/ghrepomodal.tsx).
import { useEffect, useState } from "react";
import { tr } from "../i18n";
import { lazyView } from "../lazy";
import { codePrefsNow } from "../codesync";
import { Dialog } from "./attach";
import { branchDefault, okBranch } from "./work";

/** Hộp thoại Repo GitHub của Synchro trong khung của Prism. */
export const RepoDialog = lazyView(() => import("../ghrepomodal").then((m) => m.RepoModal), null);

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

// Thanh bên thu thành dải biểu tượng của Prism (phím [) ẩn mọi project-header trong khung chia, cả chip dưới ô soạn:
// lúc đó chip bỏ móc ấy để GitHub vẫn thấy và bấm được.
export function useRailMode() {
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
