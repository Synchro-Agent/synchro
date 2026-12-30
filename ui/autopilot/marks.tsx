"use client";
// Dấu trạng thái của Autopilot: mỗi trạng thái một hình, màu chỉ nhắc lại hình. Cùng bộ dấu ở danh sách, bảng, khung
// đọc.
import { tr, trc } from "../i18n";
import * as I from "../icons";
import { Spinner } from "../spinner";

export type MarkState = "done" | "running" | "error" | "ask" | "wait" | "stopped" | "next" | "note";
/** Tên trạng thái cho trình đọc màn hình và gợi ý. */
export function markWord(st: MarkState): string {
  switch (st) {
    case "done": return trc("Đã xong", "autopilot");
    case "running": return tr("Đang chạy");
    case "error": return trc("Chưa xong", "autopilot");
    case "ask": return tr("Cần bạn");
    case "wait": return trc("Chờ Chrome", "autopilot");
    case "stopped": return tr("Đã dừng");
    case "next": return trc("Sẽ chạy", "autopilot");
    case "note": return tr("Thông báo của Synchro");
  }
}
export const stateOf = (r: { status: string; error?: string; kind?: string }): MarkState => (
  r.kind === "notice" ? "note" : r.status === "running" ? "running" : r.status === "waiting" ? "wait"
    : r.status === "stopped" ? "stopped" : r.status === "error" ? "error" : "done");

export function Mark({ st, unread }: { st: MarkState; unread?: boolean }) {
  return <span className={`au-mk ${st}${unread ? " new" : ""}`} role="img"
    aria-label={unread ? `${markWord(st)}, ${trc("Chưa đọc", "autopilot").toLowerCase()}` : markWord(st)}>
    {st === "running" ? <Spinner className="art-spin sm" /> : st === "error" ? <I.Alert size={16} />
      : st === "wait" ? <I.Clock size={16} /> : st === "note" ? <I.InfoCircle size={16} /> : null}</span>;
}
