"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Bảng tổng quan của phiên (nút toggle-overview-panel ở đầu khung), dựng bằng các móc bảng tổng quan của ứng dụng
// gốc mà Prism trang trí (overview-panel, overview-decorator-row, overview-panel-row-review(-detail), background-task-row):
// workspace (đang chạy / tắt, Dừng, tự tắt sau N phút), repo và nhánh, pull request của phiên và việc Synchro tự sửa,
// tệp trong ngữ cảnh, thay đổi git (+a −d, từng tệp mở khung Tệp ở chế độ so sánh), Khởi tạo git, Commit, Push, Pull,
// Nhánh mới, Tạo PR. Mọi việc gọi đúng API workspace sẵn có (/api/ws op git).
import { useCallback, useEffect, useState } from "react";
import * as I from "../icons";
import { tf, tr } from "../i18n";
import { gitOp, readGit, wsOp, type GitState, type PrInfo, type WsStatus } from "../wsclient";
import type { Ctx } from "./compose";
import { fmtK } from "./compose";
import { AskLine, BranchAsk } from "./repo";

type Say = (m: string) => void;

function Sec({ id, title, open, toggle, right, children }: {
  id: string; title: string; open: boolean; toggle: (id: string) => void; right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="cs-ov-sec" data-sec={id}>
      <div data-testid="overview-decorator-row" className="cs-ov-h">
        <button type="button" aria-expanded={open} onClick={() => toggle(id)}>
          <span className="cs-chev" aria-hidden><I.ChevronR size={12} /></span>{title}</button>
        {right}
      </div>
      {open && <div className="cs-ov-b" data-ag-ov-sec-anim="open">{children}</div>}
    </section>
  );
}

export function Overview({ sid, status, git, onGit, say, ctx, setCtx, onFile, onStatus, onPane }: {
  sid: number | null; status: WsStatus | null; git?: GitState; onGit: (g: GitState) => void; say: Say;
  ctx: Ctx[]; setCtx: (f: (c: Ctx[]) => Ctx[]) => void; onFile: (path: string) => void; onStatus: () => void;
  /** Mở khung Tệp / Terminal của workspace (hàng overview-panel-row-files / -terminal của bảng tổng quan gốc). */
  onPane?: (k: "files" | "terminal") => void;
}) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [list, setList] = useState(false);
  const [ask, setAsk] = useState<"pr" | "branch" | null>(null);
  const [closed, setClosed] = useState<string[]>([]);
  const toggle = (id: string) => setClosed((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  // Phiên chưa đọc được git mà workspace đang chạy: tự hỏi một lần; đang tắt thì nói rõ, không bật máy chỉ để xem.
  const [gitBad, setGitBad] = useState(false);
  const noGit = sid !== null && !!status?.available && !!status.running && !git;
  useEffect(() => {
    if (!noGit || sid === null) return;
    let dead = false;
    setGitBad(false);
    readGit(sid).catch((e: unknown) => {
      console.warn("[code-space] chưa đọc được git", e);
      if (!dead) setGitBad(true);
    });
    return () => { dead = true; };
  }, [noGit, sid]); // eslint-disable-line react-hooks/exhaustive-deps
  // Pull request của phiên: trạng thái và việc Synchro tự sửa (đọc lại mỗi 15 giây khi bảng đang mở).
  const [prs, setPrs] = useState<PrInfo[]>([]);
  const loadPrs = useCallback(() => {
    if (sid === null || !status?.available) return;
    wsOp<{ prs: PrInfo[] }>("git", sid, { action: "prs" }).then((j) => setPrs(j.prs ?? []),
      (e: unknown) => console.warn("[code-space] chưa đọc được pull request", e));
  }, [sid, status?.available]);
  useEffect(() => { loadPrs(); const t = setInterval(loadPrs, 15_000); return () => clearInterval(t); }, [loadPrs]);
  const run = async (action: string, body: Record<string, unknown> = {}, ok?: string) => {
    if (sid === null) return;
    setBusy(action);
    try {
      const g = await gitOp(sid, action, body);
      onGit(g);
      if (action === "commit") setMsg("");
      if (g.git && g.pr && g.pr.created !== false) {
        say(tf("Đã tạo pull request #{n}", { n: g.pr.number }));
        window.open(g.pr.url, "_blank", "noopener");
        loadPrs();
      } else if (g.git && g.pr) { say(tf("Đã push · pull request #{n}", { n: g.pr.number })); loadPrs(); }
      else if (ok) say(ok);
    } catch (e) { say((e as Error).message); }
    setBusy("");
  };
  const stop = async () => {
    setBusy("stop");
    try { await wsOp("stop", null); say(tr("Đã dừng workspace (tệp vẫn được giữ)")); onStatus(); }
    catch (e) { say((e as Error).message); }
    setBusy("");
  };
  const prState = (p: PrInfo) => (p.busy ? tr("Synchro đang tự sửa") : p.state === "merged" ? tr("Đã gộp")
    : p.state === "closed" ? tr("Đã đóng") : tr("Đang mở"));
  const files = git?.git ? git.files : [];
  const add = files.reduce((n, f) => n + f.add, 0), del = files.reduce((n, f) => n + f.del, 0);
  const ready = sid !== null && !!status?.available;
  const commit = () => { if (msg.trim()) void run("commit", { message: msg }, tr("Đã commit")); };
  return (
    <aside data-testid="overview-panel" className="cs-ov" aria-label={tr("Tổng quan phiên")}>
      {ask === "pr" && <AskLine title={tr("Tiêu đề pull request")} ok={tr("Tạo PR")} onCancel={() => setAsk(null)}
        onOk={(t) => { setAsk(null); void run("pr", { title: t }); }} />}
      {ask === "branch" && <BranchAsk onCancel={() => setAsk(null)}
        onOk={(b) => { setAsk(null); void run("branch", { name: b }, tf("Đã chuyển sang nhánh {b}", { b })); }} />}
      <Sec id="env" title={tr("Môi trường")} open={!closed.includes("env")} toggle={toggle}>
        {!status ? <p className="cs-muted cs-small">{tr("Đang kiểm tra…")}</p>
          : !status.available ? <p className="cs-muted cs-small">{status.reason}</p> : <>
            <div className="cs-ov-row" title={status.running
              ? tf("Đang chạy · tự tắt sau {n} phút không dùng, tệp vẫn được giữ", { n: status.idleMin ?? 20 })
              : tr("Đang tắt · tự bật khi cần")}>
              <I.Monitor size={15} /><span className="cs-ell">{tr("Workspace Linux")}</span>
              <span className="cs-muted cs-small" data-running={status.running || undefined}>
                {status.running ? tr("đang chạy") : tr("đang tắt")}</span>
              {status.running && <button type="button" className="cs-chip" data-testid="cs-ws-stop"
                disabled={busy === "stop"} onClick={() => void stop()}>{tr("Dừng")}</button>}
            </div>
            <div className="cs-ov-row"><I.Folder size={15} />
              <span className="cs-ell" data-notr>{git?.git && git.repo ? git.repo.split("/")[1] : "work"}</span>
              <span className="cs-muted cs-small" data-notr>{sid !== null ? `s${sid}` : tr("chưa có phiên")}</span>
            </div>
            {git?.git && <div className="cs-ov-row"><I.Branch size={15} /><span className="cs-ell" data-notr>
              {git.branch}</span>{git.ahead ? <span className="cs-muted cs-small">
                {tf("{n} chưa push", { n: git.ahead })}</span> : null}</div>}
            {git?.git && git.repo && <div className="cs-ov-row"><I.GitHub size={15} />
              <a className="cs-ell" href={`https://github.com/${git.repo}`} target="_blank" rel="noreferrer" data-notr>
                {git.repo}</a></div>}
            {onPane && <>
              <button type="button" data-testid="overview-panel-row-files" className="cs-ov-row cs-ov-btn"
                onClick={() => onPane("files")}><I.Folder size={15} /><span className="cs-ell">
                  {tr("Tệp")}</span></button>
              <button type="button" data-testid="overview-panel-row-terminal" className="cs-ov-row cs-ov-btn"
                onClick={() => onPane("terminal")}><I.Terminal size={15} /><span className="cs-ell">Terminal</span>
              </button>
            </>}
          </>}
      </Sec>
      {prs.length > 0 && (
        <Sec id="pr" title={tr("Pull request")} open={!closed.includes("pr")} toggle={toggle}>
          <div data-testid="running-items-panel" className="cs-ov-list">
            {prs.map((p) => (
              <div key={p.repo + p.number} data-testid="background-task-row" className="cs-ov-pr">
                <div className="cs-ov-row">
                  {p.busy ? <span data-testid="status-loading-spinner" className="cs-spin" aria-hidden />
                    : <I.Branch size={15} />}
                  <a className="cs-ell" href={p.url ?? undefined} target="_blank" rel="noreferrer">
                    <span data-notr>#{p.number}</span> · {prState(p)}</a>
                </div>
                {p.note && <p className="cs-muted cs-small">{p.note}</p>}
              </div>
            ))}
          </div>
        </Sec>
      )}
      <Sec id="ctx" title={tr("Ngữ cảnh")} open={!closed.includes("ctx")} toggle={toggle}>
        {!ctx.length ? <p className="cs-muted cs-small">{tr("Chưa có tệp nào trong ngữ cảnh.")}</p>
          : ctx.map((c) => (
            <div key={c.id} className="cs-ctx-row" data-off={c.off || undefined}>
              <button type="button" role="switch" aria-checked={!c.off} className="cs-icon"
                aria-label={c.off ? tr("Bật") : tr("Tắt")}
                onClick={() => setCtx((a) => a.map((x) => (x.id === c.id ? { ...x, off: !x.off } : x)))}>
                {c.off ? <I.CircleDashed size={14} /> : <I.CheckCircle size={14} />}</button>
              <span className="cs-att-n cs-ell" data-notr>{c.name}</span>
              <span className="cs-muted cs-small" data-notr>{fmtK(Math.ceil(c.text.length / 4))}</span>
            </div>
          ))}
      </Sec>
      <Sec id="chg" title={tr("Thay đổi")} open={!closed.includes("chg")} toggle={toggle}
        right={ready && git?.git ? <button type="button" className="cs-icon" aria-label={tr("Làm mới")}
          title={tr("Làm mới")} onClick={() => void run("status")}><I.Retry size={13} /></button> : undefined}>
        {!ready ? <p className="cs-muted cs-small">{tr("Chưa có workspace cho phiên này.")}</p>
          : !git ? (!status?.running
            ? <p className="cs-muted cs-small">{tr("Workspace đang tắt. Thay đổi sẽ hiện khi nó chạy.")}</p>
            : gitBad ? <div className="cs-ov-row"><span className="cs-muted cs-small">
                {tr("Chưa đọc được trạng thái git.")}</span>
              <button type="button" className="cs-chip" disabled={!!busy} onClick={() => void run("status")}>
                {tr("Thử lại")}</button></div>
              : <p className="cs-muted cs-small">{tr("Đang tải…")}</p>)
            : !git.git ? <div className="cs-ov-row"><I.Branch size={15} />
              <span className="cs-muted cs-small cs-flex">{tr("Chưa dùng git")}</span>
              <button type="button" className="cs-chip" data-testid="cs-git-init" disabled={!!busy}
                onClick={() => void run("init", {}, tr("Đã khởi tạo git"))}>{tr("Khởi tạo git")}</button></div>
              : <>
                <div data-testid="overview-panel-row-review" className="cs-ov-row">
                  <button type="button" className="cs-ov-sum" disabled={!files.length} aria-expanded={list}
                    onClick={() => setList(!list)}><I.File size={15} />
                    {files.length ? <span className="cs-diffn"><span className="cs-add">+{add}</span>{" "}
                      <span className="cs-del">−{del}</span></span>
                      : <span className="cs-muted">{tr("Không có thay đổi")}</span>}</button>
                  {git.repo && <button type="button" className="cs-chip" data-testid="cs-git-pr" disabled={!!busy}
                    onClick={() => setAsk("pr")}>{tr("Tạo PR")}</button>}
                </div>
                {list && files.length > 0 && (
                  <div className="cs-ov-list">
                    {files.map((f) => (
                      <button key={f.path} type="button" data-testid="overview-panel-row-review-detail"
                        className="cs-ov-file" onClick={() => onFile(f.path)} title={f.path}>
                        <span className="cs-muted cs-small" data-notr>{f.status}</span>
                        <span className="cs-ell" data-notr>{f.path}</span>
                        <span className="cs-diffn"><span className="cs-add">+{f.add}</span>{" "}
                          <span className="cs-del">−{f.del}</span></span>
                      </button>
                    ))}
                  </div>
                )}
                {files.length > 0 && (
                  <div className="cs-ov-row">
                    <input className="agy-field cs-field cs-flex" data-testid="cs-commit-msg" value={msg}
                      onChange={(e) => setMsg(e.target.value)} placeholder={tr("Nội dung commit")}
                      aria-label={tr("Nội dung commit")} onKeyDown={(e) => { if (e.key === "Enter") commit(); }} />
                    <button type="button" className="cs-chip" data-testid="cs-git-commit"
                      disabled={!msg.trim() || !!busy} onClick={commit}>{tr("Commit")}</button>
                  </div>
                )}
                {/* Nhánh mới là việc git cục bộ nên luôn có; push / pull cần repo GitHub đã gắn. */}
                <div className="cs-ov-row cs-wrap">
                  {git.repo && <>
                    <button type="button" className="cs-chip" data-testid="cs-git-push" disabled={!!busy}
                      onClick={() => void run("push", {}, tr("Đã push lên GitHub"))}>
                      {busy === "push" ? tr("Đang push…") : git.ahead ? tf("Push ({n})", { n: git.ahead }) : "Push"}
                    </button>
                    <button type="button" className="cs-chip" data-testid="cs-git-pull" disabled={!!busy}
                      onClick={() => void run("pull", {}, tr("Đã cập nhật từ GitHub"))}>Pull</button>
                  </>}
                  <button type="button" className="cs-chip" data-testid="cs-git-branch" disabled={!!busy}
                    onClick={() => setAsk("branch")}>{tr("Nhánh mới")}</button>
                </div>
              </>}
      </Sec>
    </aside>
  );
}
