"use client";
// Dấu trạng thái của Autopilot: mỗi trạng thái một hình, màu chỉ nhắc lại hình. Cùng bộ dấu ở danh sách, bảng, khung
// đọc.
import { tr } from "../i18n";
import * as I from "../icons";
import { Spinner } from "../spinner";

export type MarkState = "done" | "running" | "error" | "ask" | "wait" | "stopped" | "next" | "note";
const WORD: Record<MarkState, string> = {
  done: "Đã xong", running: "Đang chạy", error: "Chưa xong", ask: "Cần bạn", wait: "Chờ Chrome", stopped: "Đã dừng",
  next: "Sẽ chạy", note: "Thông báo của Synchro",
};
/** Tên trạng thái cho trình đọc màn hình và gợi ý. */
export const markWord = (st: MarkState) => tr(WORD[st]);
export const stateOf = (r: { status: string; error?: string; kind?: string }): MarkState => (
  r.kind === "notice" ? "note" : r.status === "running" ? "running" : r.status === "waiting" ? "wait"
    : r.status === "stopped" ? "stopped" : r.status === "error" ? "error" : "done");

export function Mark({ st, unread }: { st: MarkState; unread?: boolean }) {
  return <span className={`au-mk ${st}${unread ? " new" : ""}`} role="img"
    aria-label={unread ? `${markWord(st)}, ${tr("Chưa đọc").toLowerCase()}` : markWord(st)}>
    {st === "running" ? <Spinner className="art-spin sm" /> : st === "error" ? <I.Alert size={16} />
      : st === "wait" ? <I.Clock size={16} /> : st === "note" ? <I.InfoCircle size={16} /> : null}</span>;
}
