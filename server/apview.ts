// Dữ liệu cho phần nhìn theo giờ của Autopilot: các lần đã chạy, kết quả gần nhất của từng việc, các giờ sắp chạy. Chỉ
// đọc, không gửi chữ kết quả: trang vẽ vạch trên trục giờ, còn chữ đã có ở /api/autopilot.
import "server-only";
import { db } from "./authstore";
import { fires } from "./schedule";
import { inbox, inboxCount, listTasks, taskRuns, type InboxItem, type TaskRun } from "./tasks";

const HOUR = 3_600_000, DAY_H = 24;
/** Một tuần việc chạy mỗi giờ của nhiều việc là hàng nghìn vạch chồng lên nhau: quá số này thì bỏ các lần cũ nhất. */
const MARKS_MAX = 1500, FIRES_MAX = 200, HOURS_MAX = 7 * DAY_H;
export type RunMark = { run: string; task: string; at: number; status: string };
export type View = { marks: RunMark[]; latest: Record<string, TaskRun>; fires: Record<string, number[]> };

const hours = (x: unknown) => Math.min(HOURS_MAX, Math.max(1, Math.round(Number(x)) || 18));
/** back, ahead: số giờ trước và sau lúc này, nhiều nhất bảy ngày. */
export function apView(uid: string, o: { back?: unknown; ahead?: unknown }, now = Date.now()): View {
  // Đếm trước để chép kết quả của các lượt vừa xong: lượt chưa chép sẽ hiện nhầm là đang chạy.
  inboxCount(uid);
  const marks = db().prepare(`SELECT run_id AS run, task_id AS task, at,
    COALESCE(json_extract(result, '$.status'), 'running') AS status FROM task_runs
    WHERE owner = ? AND kind = 'run' AND at > ? ORDER BY at DESC LIMIT ?`)
    .all(uid, now - hours(o.back) * HOUR, MARKS_MAX) as RunMark[];
  const tasks = listTasks(uid), days = hours(o.ahead) / DAY_H;
  const latest: View["latest"] = {}, next: View["fires"] = {};
  for (const t of tasks) {
    const [last] = taskRuns(uid, t.id, 1);
    if (last) latest[t.id] = last;
    if (t.enabled && t.next_run_at) next[t.id] = fires(t.schedule, now, { days, max: FIRES_MAX, first: t.next_run_at });
  }
  return { marks, latest, fires: next };
}

/** Một kết quả theo mã lượt, kể cả kết quả cũ không còn ở trang đầu (mở từ thông báo, bảng lệnh, cột nhịp). */
export function oneItem(uid: string, run: string): InboxItem | null {
  const at = db().prepare(`SELECT at FROM task_runs WHERE owner = @uid AND run_id = @run UNION ALL
    SELECT at FROM notices WHERE owner = @uid AND id = @run`).get({ uid, run }) as { at: number } | undefined;
  return at ? inbox(uid, { before: at.at + 1, limit: 1 }).items.find((x) => x.run === run) ?? null : null;
}
