"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Thanh ngữ cảnh dưới ô soạn: phiên đang làm ở đâu. Trên web là repo, nhánh và đám mây; trong Synchro Desktop có thêm
// thư mục trên máy (desk/deskbar.tsx, chỉ app tải).
import dynamic from "next/dynamic";
import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import * as I from "../../icons";
import { tf, tr, trc } from "../../i18n";
import { gitOp } from "../../wsclient";
import { MenuItem } from "../desk/menu";
import { BranchAsk, RepoDialog, useRailMode } from "../repo";
import type { Workspace } from "../panes";
import { projectChip } from "../powers/projectchip";
import { ShipChip } from "../ship/shiphost";
import { useGitActs } from "../solid/gitacts";
import { repoShort } from "../work";
import { type Chip, ChipRow } from "./chips";
import { addCommands } from "./commands";
import type { SpaceCtx } from "./spacectx";

export type BarProps = {
  c: SpaceCtx; w: Workspace;
  /** Phiên đã có hội thoại. */
  used: boolean;
  create: (id: number, title: string) => void;
};
const DeskBar = dynamic(() => import("../desk/deskbar").then((m) => m.DeskBar), { ssr: false,
  loading: () => <div className="cs-cxbar" aria-busy /> });

/** Chip repo GitHub và nhánh của workspace trên đám mây, cùng hộp thoại của chúng. */
export function useRepoChips({ c, w }: BarProps): { chips: Chip[]; dialogs: ReactNode } {
  const [open, setOpen] = useState<"" | "repo" | "branch">("");
  const rail = useRailMode();
  const git = w.git?.git ? w.git : null, repo = git?.repo ?? null;
  const ready = w.status?.available !== false;
  const chips: Chip[] = [{ k: "repo", testid: rail ? "cs-project" : "project-header", raw: !!repo,
    icon: <span data-testid="project-header-icon" className="cs-proj-i"><I.GitHub size={14} /></span>,
    text: repo ? repoShort(repo) : "GitHub", onHint: RepoDialog.preload,
    title: ready ? repo ?? tr("Kết nối repo GitHub vào phiên này") : w.status?.reason,
    run: () => (ready ? setOpen("repo") : c.say(w.status?.reason ?? tr("Workspace chưa sẵn sàng"))) }];
  if (git) chips.push({ k: "branch", testid: "cs-branch-chip", icon: <I.Branch size={14} />, text: git.branch, raw: true,
    title: tr("Tạo nhánh mới hoặc chuyển nhánh"), run: () => setOpen("branch") });
  const move = (b: string) => {
    setOpen("");
    const id = c.ensureSid();
    gitOp(id, "branch", { name: b }).then((g) => {
      w.setGitOf(id, g); c.say(tf("Đã chuyển sang nhánh {b}", { b }));
    }, (e: unknown) => c.say((e as Error).message));
  };
  const acts = useGitActs({ sid: c.sid, git, onGit: w.setGitOf, say: c.say });
  // Bảng lệnh có đủ việc GitHub; việc cần repo chỉ hiện khi phiên đã có repo.
  useEffect(() => addCommands("git", () => {
    if (!ready || c.folder) return [];
    const at = tr("GitHub của phiên"), row = (t: string, f: () => void) => ({ t, d: at, k: "git github", f });
    return [row(repo ? tr("Đổi repo GitHub") : tr("Kết nối repo GitHub"), () => setOpen("repo")),
      ...(git ? [row(tr("Nhánh mới"), () => setOpen("branch"))] : []),
      ...(git?.files.length ? [row(tr("Commit thay đổi"), () => acts.ask("commit"))] : []),
      ...(repo ? [row(tr("Tạo pull request"), () => acts.ask("pr")),
        row(tr("Push lên GitHub"), () => void acts.run("push", {}, tr("Đã push lên GitHub"))),
        row(tr("Pull từ GitHub"), () => void acts.run("pull", {}, tr("Đã cập nhật từ GitHub")))] : [])];
  }));
  return { chips, dialogs: <>
    {acts.dialogs}
    {open === "repo" && createPortal(
      <RepoDialog prism git={w.git} ensureSid={c.ensureSid} say={c.say} onClose={() => setOpen("")}
        onCloned={(g, id) => { setOpen(""); w.setGitOf(id, g); w.open("files"); }} />, document.body)}
    {open === "branch" && <BranchAsk onCancel={() => setOpen("")} onOk={move} />}
  </> };
}
/** Chip nơi chạy khi phiên ở trên đám mây. */
export function cloudChip({ c, w }: BarProps): Chip {
  const off = w.status?.available === false;
  return { k: "place", testid: "cs-place", icon: <I.Cloud size={14} />, text: trc("Đám mây", "nơi chạy"),
    menu: (close) => <>
      <div className="cdk-info">{off ? w.status?.reason ?? tr("Workspace chưa sẵn sàng")
        : tr("Levitate đọc, sửa tệp và chạy lệnh trong workspace riêng của bạn trên đám mây.")}</div>
      {!c.desk && <div className="cdk-info">
        {tr("Muốn làm việc trong một thư mục trên máy thì mở Levitate trong Synchro Desktop.")}</div>}
      {off && <MenuItem icon={<I.Retry size={15} />} label={tr("Thử lại")}
        onPick={() => { close(); w.refreshStatus(); }} />}
    </> };
}

function CloudBar(p: BarProps) {
  const repo = useRepoChips(p);
  return <><ChipRow chips={[...repo.chips, cloudChip(p), ...projectChip(p.c)]}><ShipChip c={p.c} /></ChipRow>
    {repo.dialogs}</>;
}
export function ContextBar(p: BarProps) {
  return p.c.desk ? <DeskBar {...p} /> : <CloudBar {...p} />;
}
