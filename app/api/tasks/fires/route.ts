import { bodyOf, handle, limit, requireUser, sameOrigin } from "../../../../server/authstore";
import { checkSchedule, cleanSchedule, fires, ScheduleError } from "../../../../server/schedule";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Bảy ngày tới của một lịch chưa lưu (kế hoạch mới, việc đang sửa). POST { schedule } → { fires: [mốc thời gian] }.
// Chỉ tính, không tạo và không đổi việc nào. Lịch sai (cron hỏng, giờ hẹn đã qua) trả 400 kèm câu giải thích.
export const POST = handle(async (req: Request) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  limit("task-fires:" + user.id, 240, 10 * 60_000);
  const s = cleanSchedule(((await bodyOf(req)) as { schedule?: unknown }).schedule);
  try {
    checkSchedule(s);
    return Response.json({ fires: fires(s, Date.now()) });
  } catch (e) {
    if (e instanceof ScheduleError) return Response.json({ error: e.message }, { status: 400 });
    throw e;
  }
});
