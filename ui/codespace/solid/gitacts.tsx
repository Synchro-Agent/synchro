"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Việc git của phiên mở được từ bảng tổng quan lẫn bảng lệnh: commit, push, pull, nhánh mới, tạo pull request. Còn tệp
// chưa commit thì hộp tạo pull request hỏi luôn: commit cùng, hay chỉ gửi phần đã commit.
import { type ReactNode, useState } from "react";
import { tf, tr } from "../../i18n";
import { gitOp, type GitState, WsError } from "../../wsclient";
import { Dialog } from "../attach";
import { AskLine, BranchAsk } from "../repo";

type Ask = { k: "branch" } | { k: "commit" } | { k: "pr"; dirty: number; title: string };
export type GitActs = {
  busy: string;
  run: (action: string, body?: Record<string, unknown>, ok?: string) => Promise<boolean>;
  ask: (k: Ask["k"]) => void;
  dialogs: ReactNode;
};

function PrAsk({ dirty, init, onCancel, onOk }: {
  dirty: number; init: string; onCancel: () => void; onOk: (title: string, body: Record<string, unknown>) => void;
}) {
  const [title, setTitle] = useState(init), [msg, setMsg] = useState<string | null>(null);
  const commit = (msg ?? title).trim();
  const go = () => {
    if (!dirty) onOk(title.trim(), {}); else if (commit) onOk(title.trim(), { commit });
  };
  const enter = (e: React.KeyboardEvent) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) go(); };
  return (
    <Dialog label={tr("Tạo pull request")} onClose={onCancel}>
      <label className="cs-fld"><span>{tr("Tiêu đề pull request")}</span>
        <input className="agy-field cs-field" data-testid="cs-ask-input" autoFocus value={title}
          onChange={(e) => setTitle(e.target.value)} onKeyDown={enter} /></label>
      {dirty > 0 && <>
        <label className="cs-fld"><span>{tf("Nội dung commit cho {n} tệp chưa commit", { n: dirty })}</span>
          <input className="agy-field cs-field" data-testid="cs-pr-commit" value={msg ?? title}
            onChange={(e) => setMsg(e.target.value)} onKeyDown={enter} /></label>
      </>}
      <div className="cs-row-btns">
        <button type="button" className="cs-chip" onClick={onCancel}>{tr("Hủy")}</button>
        {dirty > 0 && <button type="button" className="cs-chip" data-testid="cs-pr-leave"
          onClick={() => onOk(title.trim(), { leave: true })}>{tr("Chỉ gửi phần đã commit")}</button>}
        <button type="button" className="cs-chip" data-primary data-testid="cs-ask-ok" disabled={dirty > 0 && !commit}
          onClick={go}>{dirty > 0 ? tr("Commit rồi tạo PR") : tr("Tạo PR")}</button>
      </div>
    </Dialog>
  );
}

export function useGitActs({ sid, git, onGit, say, onPr }: {
  sid: number | null; git?: GitState | null; onGit: (id: number, g: GitState) => void; say: (m: string) => void;
  /** Vừa tạo hay cập nhật một pull request. */
  onPr?: () => void;
}): GitActs {
  const [busy, setBusy] = useState("");
  const [ask, setAsk] = useState<Ask | null>(null);
  const run: GitActs["run"] = async (action, body = {}, ok) => {
    if (sid === null) return false;
    setBusy(action);
    try {
      const g = await gitOp(sid, action, body);
      onGit(sid, g);
      if (g.git && g.pr && g.pr.created !== false) {
        say(tf("Đã tạo pull request #{n}", { n: g.pr.number }));
        window.open(g.pr.url, "_blank", "noopener");
        onPr?.();
      } else if (g.git && g.pr) { say(tf("Đã push · pull request #{n}", { n: g.pr.number })); onPr?.(); }
      else if (ok) say(ok);
      return true;
    } catch (e) {
      // Số tệp chưa commit trên trang có thể đã cũ: máy chủ báo còn thì hỏi lại, giữ tiêu đề đã gõ.
      const dirty = e instanceof WsError ? e.extra.dirty : undefined;
      if (action === "pr" && dirty) setAsk({ k: "pr", dirty, title: String(body.title ?? "") });
      else { console.warn("[code-space] việc git lỗi", action, e); say((e as Error).message); }
      return false;
    } finally { setBusy(""); }
  };
  const close = () => setAsk(null);
  const dialogs = !ask ? null : ask.k === "pr"
    ? <PrAsk dirty={ask.dirty} init={ask.title} onCancel={close}
      onOk={(title, body) => { close(); void run("pr", { title, ...body }); }} />
    : ask.k === "branch"
      ? <BranchAsk onCancel={close}
        onOk={(b) => { close(); void run("branch", { name: b }, tf("Đã chuyển sang nhánh {b}", { b })); }} />
      : <AskLine title={tr("Nội dung commit")} ok={tr("Commit")} need onCancel={close}
        onOk={(message) => { close(); void run("commit", { message }, tr("Đã commit")); }} />;
  return { busy, run, dialogs,
    ask: (k) => setAsk(k === "pr" ? { k, dirty: git?.git ? git.files.length : 0, title: "" } : { k }) };
}
