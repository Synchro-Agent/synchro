import { bodyOf, handle, limit, requireUser, sameOrigin } from "../../../../../server/authstore";
import { overLimit } from "../../../../../server/usage";
import { endWait, runNow, TaskError } from "../../../../../server/tasks";
import { drainingResponse } from "../../../../../server/drain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Chạy tác vụ ngay (không đổi lịch): trả về mã lượt chạy để theo dõi, kết quả cũng vào Autopilot. Việc đang chờ Chrome
// của người dùng: { without: "chrome" } chạy luôn bằng trình duyệt của Synchro, { skip: true } bỏ lần này.
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const off = drainingResponse(); if (off) return off;
  sameOrigin(req);
  const { user } = requireUser(req);
  limit("task-run:" + user.id, 30, 10 * 60_000);
  const b = await bodyOf(req), { id } = await ctx.params;
  try {
    if (b.skip === true) return Response.json(await endWait(user.id, id, "skip"));
    const over = overLimit(user, "task");
    if (over) return Response.json({ error: over, usageLimit: true }, { status: 429 });
    return Response.json(b.without === "chrome" ? await endWait(user.id, id, "run") : await runNow(user.id, id));
  } catch (e) {
    if (e instanceof TaskError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
});
