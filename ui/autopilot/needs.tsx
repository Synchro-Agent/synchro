"use client";
// Nhóm "Cần bạn": đề xuất chờ quyết, việc chờ Chrome, gói phải đăng nhập lại, lần chưa xong. Cùng quy tắc với con số ở
// thanh bên (needsCount trong server/tasks.ts).
import { tf, tr } from "../i18n";
import { hm } from "./clock";
import { askTitle } from "./held";
import type { MarkState } from "./marks";
import { failReason } from "./state";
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
        line: failReason(x.error) });
    }
  }
  return out.sort((a, b) => b.at - a.at);
}
export const needMark = (n: Need): MarkState => (n.busy ? "running" : n.bad || n.kind === "error" ? "error"
  : n.kind === "chrome" ? "wait" : "ask");
