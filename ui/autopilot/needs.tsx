"use client";
// Nhóm "Cần bạn": đề xuất chờ quyết, việc chờ Chrome, gói phải đăng nhập lại, lần chưa xong. Cùng quy tắc với con số ở
// thanh bên (needsCount trong server/tasks.ts).
import { failInfo } from "../../shared/taskerr";
import { tf, tr } from "../i18n";
import { Spinner } from "../spinner";
import { dm, dur, hm } from "./clock";
import { askTitle } from "./held";
import { Mark, type MarkState } from "./marks";
import { failReason, foreign } from "./state";
import type { Item, Need, Proposal, Task } from "./types";

/** Đã cho phép mà công cụ báo lỗi: còn nằm trong nhóm chừng này (FAILED_KEEP_MS ở server/tasks.ts). */
const FAILED_KEEP_MS = 3 * 86_400_000;

/** Mọi việc cần người dùng, mới nhất trước. stuck: các lần chưa xong máy chủ cho là cần xem. */
export function needsOf(o: { tasks: Task[]; proposals: Proposal[]; stuck: Item[] }, now = Date.now()): Need[] {
  const byId = new Map(o.tasks.map((t) => [t.id, t])), out: Need[] = [];
  for (const p of o.proposals) {
    const bad = (p.status === "failed" || p.status === "unsure") && (p.decidedAt ?? p.at) > now - FAILED_KEEP_MS;
    const busy = p.status === "running";
    if (p.status !== "pending" && !bad && !busy) continue;
    out.push({ id: p.id, kind: p.kind, at: p.at, title: askTitle(p), p, task: byId.get(p.task ?? ""), busy, bad,
      line: busy ? tr("Synchro đang làm") : p.status === "unsure" ? tr("Không rõ đã gửi chưa, mở ra xem")
        : bad ? `${tr("Đã cho phép, công cụ báo lỗi")}. ${tr(p.result ?? "")}`.trim()
        : p.taskTitle ?? "" });
  }
  const plans = new Map<string, Task[]>();
  for (const t of o.tasks) {
    if (t.wait_since) {
      out.push({ id: `wait_${t.id}`, kind: "chrome", at: t.wait_since, title: tr("Mở Chrome để làm tiếp"), task: t,
        line: tf("{title}, chờ từ {t}", { title: t.title, t: hm(t.wait_since) }) });
    }
    if (t.relogin) plans.set(t.relogin, [...(plans.get(t.relogin) ?? []), t]);
  }
  for (const [name, tasks] of plans) {
    out.push({ id: `login_${name}`, kind: "login", at: Math.max(...tasks.map((t) => t.last?.at ?? t.created_at)),
      title: tf("Đăng nhập lại gói {name}", { name }), plan: name, tasks, task: tasks[0],
      line: tasks.length === 1 ? tasks[0].title : tf("{n} việc đang tạm dừng", { n: tasks.length }) });
  }
  for (const x of o.stuck) {
    const task = byId.get(x.task);
    // Việc của gói đang chờ đăng nhập lại đã có mục riêng ở trên.
    if (task && !task.relogin) {
      out.push({ id: x.run, kind: "error", at: x.at, title: x.title, item: x, task,
        line: tf("Chưa xong: {why}", { why: failReason(x.error) }) });
    }
  }
  return out.sort((a, b) => b.at - a.at);
}
/** Số đọc ở câu đầu trang và ở thanh bên: việc Synchro đang làm thì không còn chờ người dùng. */
export const waiting = (needs: Need[]) => needs.filter((n) => !n.busy).length;

export const needMark = (n: Need): MarkState => (n.busy ? "running" : n.bad || n.kind === "error" ? "error"
  : n.kind === "chrome" ? "wait" : "ask");
/** Nút ngay trên dòng: chỉ khi một cú bấm giải quyết được. Đề xuất thì phải mở ra đọc rồi mới quyết. */
export function needAct(n: Need): "run" | "login" | null {
  if (n.kind === "login") return "login";
  if (n.kind !== "error") return null;
  return n.item?.relogin || failInfo(n.item?.error, foreign).act === "providers" ? "login" : "run";
}

export function NeedRow({ n, on, sending, onOpen, onAct }: {
  n: Need; on: boolean; sending: boolean; onOpen: (n: Need, key: boolean) => void;
  onAct: (n: Need, a: "run" | "login") => void;
}) {
  const act = needAct(n), today = new Date(n.at).toDateString() === new Date().toDateString();
  return <div className="au-rw" data-k={n.id}>
    <button type="button" className={`au-row need${on ? " on" : ""}`} aria-current={on || undefined}
      data-go={`need:${n.id}`} data-j={n.task?.id} onClick={(e) => onOpen(n, e.detail === 0)}>
      <time>{today ? hm(n.at) : dm(n.at)}</time><span className="au-sp"><Mark st={needMark(n)} /></span>
      <span className="au-tx"><b data-notr>{n.title}</b><span data-notr>{n.line}</span></span>
      {n.busy && <span className="au-fig au-num">{dur(Date.now() - (n.p?.decidedAt ?? n.at))}</span>}</button>
    {act && <button type="button" className="btn sm" disabled={sending} aria-busy={sending}
      aria-label={`${tr(act === "run" ? "Chạy lại" : "Đăng nhập lại")}: ${n.title}`} onClick={() => onAct(n, act)}>
      {sending && <Spinner className="art-spin sm" />}{tr(act === "run" ? "Chạy lại" : "Đăng nhập")}</button>}
  </div>;
}
