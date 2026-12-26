// Làm nóng máy chủ vừa khởi động trước khi nó trả lời: kho skill, trạng thái đăng nhập và danh sách model của những
// người có lượt đang dở. Lượt chạy lại sau khi khởi động từng đi ngay vào máy còn nguội: chờ 13 giây tìm skill, 29 giây
// mới có chữ đầu, và kéo chậm cả lượt mới của người khác. Deploy xanh/lam: bản mới làm việc này trước khi nhận khách.
import "server-only";
import { db, getUser, type UserRow } from "./authstore";

const G = globalThis as unknown as { __bootReady?: Promise<void>; __bootDone?: boolean };
/** Quá giờ này thì chạy với những gì đã có: người đang chờ câu trả lời dở không chờ thêm nữa. */
const LIMIT_MS = 10_000;

const waiting = (): UserRow[] => {
  const rows = db().prepare(`SELECT user_id FROM runs WHERE status = 'running'
    GROUP BY user_id ORDER BY MIN(created_at) LIMIT 8`).all() as { user_id: string }[];
  return rows.map((r) => getUser(r.user_id)).filter((u): u is UserRow => !!u);
};
/** Tài khoản theo lần hỏi gần nhất: kiểm tra đăng nhập từng gói mất vài giây, người hay dùng được làm trước. */
export const recentUsers = (): string[] => (db().prepare(`SELECT user_id FROM runs GROUP BY user_id
  ORDER BY MAX(updated_at) DESC LIMIT 200`).all() as { user_id: string }[]).map((r) => r.user_id);

async function stage(name: string, f: () => Promise<unknown>) {
  const t0 = Date.now();
  // Một bước hỏng không được chặn các lượt đang chờ: lượt cần tới sẽ tự làm bước đó và báo lỗi thật.
  try { await f(); } catch (e) { console.error(`[boot] ${name}:`, (e as Error).message); }
  console.log(`[timing] boot ${name}=${Date.now() - t0}ms`);
}
async function warm() {
  const users = waiting();
  const [{ skillsReady, roomForSkills }, { warmSkillSet }, { usableModels }] = await Promise.all([
    import("./plugins"), import("./chat/skillset"), import("./ai/anymodel")]);
  await Promise.all([
    stage("skills", async () => {
      if (!roomForSkills()) return;
      await skillsReady();
      for (const u of users) await warmSkillSet(u);
    }),
    // Lần lượt từng người: mỗi người đã hỏi hai CLI cùng lúc rồi.
    stage("logins", async () => { for (const u of users) await usableModels(u); }),
  ]);
}
/** Chờ máy sẵn sàng, tối đa LIMIT_MS. Gọi bao nhiêu lần cũng chỉ làm một lần. */
export function bootReady(limitMs = LIMIT_MS): Promise<void> {
  return (G.__bootReady ??= new Promise<void>((ok) => {
    const t = setTimeout(() => { console.warn(`[boot] chưa xong sau ${limitMs} ms, chạy tiếp`); ok(); }, limitMs);
    void stage("ready", warm).finally(() => { clearTimeout(t); ok(); });
  }).then(() => { G.__bootDone = true; }));
}
/** Đã làm nóng xong (hay đã hết giờ chờ): deploy đợi cờ này trước khi đưa người dùng sang bản mới. */
export const bootDone = () => !!G.__bootDone;
