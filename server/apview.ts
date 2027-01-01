// Mở đúng một lần chạy hay một thông báo của Autopilot theo mã, kể cả khi nó không còn ở trang đầu của danh sách.
import "server-only";
import { db } from "./authstore";
import { inbox, type InboxItem } from "./tasks";

/** Một kết quả theo mã lượt, kể cả kết quả cũ không còn ở trang đầu (mở từ thông báo, bảng lệnh, lịch sử chạy). */
export function oneItem(uid: string, run: string): InboxItem | null {
  const at = db().prepare(`SELECT at FROM task_runs WHERE owner = @uid AND run_id = @run UNION ALL
    SELECT at FROM notices WHERE owner = @uid AND id = @run`).get({ uid, run }) as { at: number } | undefined;
  return at ? inbox(uid, { before: at.at + 1, limit: 1 }).items.find((x) => x.run === run) ?? null : null;
}
