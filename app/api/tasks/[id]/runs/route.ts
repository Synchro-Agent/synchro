import { handle, requireUser } from "../../../../../server/authstore";
import { TaskError, taskRuns } from "../../../../../server/tasks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Các lần chạy gần đây của một việc (?limit=, mặc định 30), mới nhất trước: giờ, thời gian chạy, câu đầu của kết quả.
export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { user } = requireUser(req), n = Number(new URL(req.url).searchParams.get("limit")) || 30;
  try { return Response.json({ runs: taskRuns(user.id, (await ctx.params).id, n) }); }
  catch (e) { if (e instanceof TaskError) return Response.json({ error: e.message }, { status: e.status }); throw e; }
});
