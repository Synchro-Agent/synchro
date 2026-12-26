// Việc nền phải khởi động CLI (đọc lại trạng thái đăng nhập, danh sách model): chạy từng việc một, và nhường lượt chat
// đang khởi động CLI của chính người dùng. Từng chạy ngay khi có lượt mới: tới 8 tiến trình CLI giành CPU với câu trả
// lời trên máy 2 nhân, đúng lúc người dùng đang chờ chữ đầu tiên.
import "server-only";

type Job = { f: () => Promise<unknown>; due: number; last: number };
type G = { jobs: Map<string, Job>; holds: Set<symbol>; busy: string | null; timer?: ReturnType<typeof setTimeout> };
// Toàn cục: mỗi route của Next đóng gói riêng, lượt chat và bộ chọn model phải thấy chung một hàng.
const g: G = ((globalThis as { __synchroLater?: G }).__synchroLater ??=
  { jobs: new Map(), holds: new Set(), busy: null });
// Chờ một nhịp: lượt chat vừa hỏi danh sách model sẽ báo giữ hàng (holdLater) ngay sau đó. MAX: máy có lượt liên tục
// thì việc nền vẫn chạy, chỉ muộn hơn.
const PAUSE_MS = 1500, MAX_MS = 45_000;

/** Xếp một việc; cùng key đang chờ hay đang chạy thì thôi. */
export function runLater(key: string, f: () => Promise<unknown>) {
  if (g.jobs.has(key) || g.busy === key) return;
  const now = Date.now();
  g.jobs.set(key, { f, due: now + PAUSE_MS, last: now + MAX_MS });
  arm();
}
/** Lượt chat đang khởi động CLI: việc nền chờ tới khi gọi hàm trả về (có chữ đầu, hoặc lượt kết thúc vì bất cứ gì). */
export function holdLater(): () => void {
  const id = Symbol("turn");
  g.holds.add(id);
  return () => { if (g.holds.delete(id)) arm(); };
}
function arm() {
  clearTimeout(g.timer);
  if (g.busy !== null || !g.jobs.size) return;
  const at = Math.min(...[...g.jobs.values()].map((j) => (g.holds.size ? j.last : j.due)));
  g.timer = setTimeout(() => void next(), Math.max(0, at - Date.now()));
  g.timer.unref?.();
}
async function next() {
  const now = Date.now();
  const hit = [...g.jobs].find(([, j]) => now >= (g.holds.size ? j.last : j.due));
  if (!hit || g.busy !== null) { arm(); return; }
  const [key, job] = hit;
  g.jobs.delete(key);
  g.busy = key;
  try { await job.f(); } catch (e) { console.warn(`[engines] việc nền ${key}:`, (e as Error).message); }
  finally { g.busy = null; arm(); }
}
