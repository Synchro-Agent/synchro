"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Phần dưới câu trả lời của một lượt. Đang làm: danh sách việc quanh việc hiện tại và một dòng đếm tệp. Xong: một dòng
// duy nhất cho cả lượt ("17 tệp đã đổi · 10 việc đã xong"), bấm thì mở tệp, việc và nhóm; phần hỏng hay dở dang ở lại
// bên dưới mà không cần bấm. Phần tính ở frame/fold.ts.
import { type ReactNode, useState } from "react";
import * as I from "../../icons";
import type { ToolStep } from "../../agentui";
import { tf, tr } from "../../i18n";
import type { OrchState } from "../../../shared/orchestra";
import type { PlanItem } from "../../../shared/types/agent";
import { cellOf, settled } from "../../orchtext";
import type { CNode } from "../session";
import { TurnShip } from "../ship/turnship";
import { TurnPreview } from "../studio/host";
import {
  FILE_ROWS, type FileSum, filesOf, type Fold, foldText, planWindow, REST_ROWS, sumOf, type TeamPart,
} from "./fold";

/** Nhóm Orchestra gói vào dòng gọn: "nhóm 5/5 phần"; nhánh hỏng, bị bỏ hay chưa nhập được thì tính là dở dang. */
export function teamPart(raw?: OrchState): TeamPart | null {
  if (!raw || raw.off || !raw.tasks.length) return null;
  const s = settled(raw, false), done = s.tasks.filter((t) => cellOf(t) === "done").length;
  return { text: tf("nhóm {done}/{total} phần", { done, total: s.tasks.length }),
    bad: done < s.tasks.length || s.phase === "failed" };
}

/** Dấu của một việc: Prism vẽ dấu xong / đang làm / chờ vào ô này; việc đang làm mang vòng quay để Prism biết danh sách
 *  còn chạy. */
function mark(status: string, running: boolean) {
  if (status === "completed") return <I.Check size={12} />;
  if (status === "failed") return <I.X size={12} />;
  if (status === "in_progress" && running) {
    return (
      <svg data-testid="status-loading-spinner" width="16" height="16" viewBox="0 0 16 16" className="cs-plan-spin">
        <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="26 12" /></svg>
    );
  }
  return <I.CircleDashed size={14} />;
}
function Row({ status, running, children }: { status: string; running: boolean; children: ReactNode }) {
  // Mỗi việc là một ô dấu 16px rồi tới chữ: Prism vẽ vào đúng ô đầu và tô chữ ở phần tử cuối.
  return (
    <div data-testid="step-plan-item" className="cs-plan-i" data-notr
      data-status={status === "completed" ? "done" : status}>
      <span className="cs-plan-m" aria-hidden>{mark(status, running)}</span>
      <span>{children}</span></div>
  );
}

/** Danh sách việc lúc agent đang làm: số đếm, việc đang làm, hai việc kế tiếp. Bấm số đếm thì mở đủ. */
export function LivePlan({ n, open, setOpen }: { n: CNode; open: boolean; setOpen: (v: boolean) => void }) {
  const plan = n.plan ?? [];
  if (!plan.length) return null;
  const w = planWindow(plan);
  const rest = plan.length > w.items.length;
  return (
    <div data-testid="step-plan" className="cs-plan" id={"cs-plan" + n.id} data-cs-folds="">
      <button type="button" className="cs-plan-h" data-testid="cs-plan-count" aria-expanded={open} disabled={!rest}
        onClick={() => setOpen(!open)}>
        <span>{tf("{done}/{total} việc", { done: w.done, total: plan.length })}</span>
        {rest && <I.ChevronR size={12} />}</button>
      {(open ? plan : w.items).map((p, i) => (
        <Row key={open ? i : w.from + i} status={p.status} running>{p.content}</Row>
      ))}
    </div>
  );
}

/** Tệp đã đổi lúc agent đang làm: một dòng lớn dần, không liệt kê. */
export function LiveFiles({ steps }: { steps: CNode["steps"] }) {
  const files = filesOf(steps ?? []);
  if (!files.length) return null;
  const sum = sumOf(files);
  return (
    <div className="cs-fold cs-fold-live" data-testid="cs-files-live">
      {tf("{n} tệp đã đổi", { n: files.length })} <span className="cs-add">+{sum.add}</span>{" "}
      <span className="cs-del">−{sum.del}</span></div>
  );
}

function Files({ files, onReview }: { files: FileSum[]; onReview?: (path: string) => void }) {
  const [all, setAll] = useState(false);
  const shown = all || files.length <= FILE_ROWS + 1 ? files : files.slice(0, FILE_ROWS);
  const more = files.length - shown.length;
  const sum = sumOf(files);
  return (
    <div data-testid="changed-files-card" className="cs-changed">
      <div data-testid="changed-files-card-header" className="cs-changed-h">
        <span>{tr("Tệp")}</span>
        <span className="cs-add">+{sum.add}</span> <span className="cs-del">−{sum.del}</span></div>
      <div className="cs-changed-l">
        {shown.map((f) => (
          <button key={f.path} type="button" className="cs-changed-row" data-notr disabled={!onReview} title={f.path}
            onClick={() => onReview?.(f.path)}><span>{f.path}</span>
            <span className="cs-add">+{f.add}</span> <span className="cs-del">−{f.del}</span></button>
        ))}
        {more > 0 && <button type="button" className="cs-changed-more" data-testid="cs-files-more"
          onClick={() => setAll(true)}>{tf("Hiện thêm {n} tệp", { n: more })}</button>}
      </div>
    </div>
  );
}

function PlanRows({ plan, id }: { plan: PlanItem[]; id: number }) {
  return (
    <div data-testid="step-plan" className="cs-plan" id={"cs-plan" + id}>
      {plan.map((p, i) => <Row key={i} status={p.status} running={false}>{p.content}</Row>)}
    </div>
  );
}

export function TurnLine({ n, fold, team, open, setOpen, onReview, sid, tool, teamCard }: {
  n: CNode; fold: Fold; team: TeamPart | null; open: boolean; setOpen: (v: boolean) => void;
  onReview?: (path: string, node?: number) => void; sid: number | null;
  /** Vẽ một bước hỏng (dòng công cụ của luồng, bấm để xem đầu ra). */
  tool: (t: ToolStep) => ReactNode;
  teamCard: ReactNode;
}) {
  const parts = foldText(fold, team, tf);
  const { files } = fold;
  const badTasks = team?.bad && n.orch
    ? settled(n.orch, false).tasks.filter((t) => cellOf(t) !== "done") : [];
  if (!parts.length) return null;
  const rest = [
    ...fold.failed.map((t) => <div key={t.id}>{tool(t)}</div>),
    ...badTasks.map((t) => <Row key={"t" + t.id} status={cellOf(t) === "fail" ? "failed" : "pending"}
      running={false}>{t.title}{t.note ? ` · ${tr(t.note)}` : ""}</Row>),
    ...fold.left.map((p, i) => <Row key={"p" + i} status="pending" running={false}>{p.content}</Row>),
  ];
  const cut = rest.length > REST_ROWS + 1 ? REST_ROWS : rest.length;
  return (
    <div className="cs-fold" data-testid="cs-fold" data-bad={fold.bad || undefined}>
      <div className="cs-fold-h">
        <button type="button" className="cs-fold-t" data-testid="cs-fold-line" aria-expanded={open}
          onClick={() => setOpen(!open)}>
          <span className="cs-fold-l">{parts.map((p, i) => <span key={i}>{i > 0 && " · "}{p}</span>)}</span>
          <I.ChevronR size={12} /></button>
        {!!files.length && onReview && (
          <button type="button" className="cs-fold-a" data-testid="changed-files-card-review"
            onClick={() => onReview(files[0].path, n.id)}>{tr("Xem lại")}</button>
        )}
        <TurnPreview n={n} sid={sid} />
        {/* Lượt còn phần hỏng hay dở dang thì chưa mời đưa lên web; vẫn làm được từ khung Xem trước. */}
        {!fold.bad && <TurnShip n={n} sid={sid} />}
      </div>
      {fold.bad && !open && (
        <div className="cs-fold-rest" data-testid="cs-fold-rest">
          {rest.slice(0, cut)}
          {cut < rest.length && <button type="button" className="cs-changed-more" onClick={() => setOpen(true)}>
            {tf("Còn {n} phần nữa", { n: rest.length - cut })}</button>}
        </div>
      )}
      {open && (
        <div className="cs-fold-b" data-testid="cs-fold-body">
          {!!files.length && <Files files={files} onReview={onReview && ((p) => onReview(p, n.id))} />}
          {!!fold.failed.length && <div className="cs-fold-rest">
            {fold.failed.map((t) => <div key={t.id}>{tool(t)}</div>)}</div>}
          {!!n.plan?.length && <PlanRows plan={n.plan} id={n.id} />}
          {teamCard}
        </div>
      )}
    </div>
  );
}
