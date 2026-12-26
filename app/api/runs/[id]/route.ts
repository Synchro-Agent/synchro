import { AuthError, bodyOf, current, handle, limit, sameOrigin } from "../../../../server/authstore";
import { addMessage } from "../../../../server/runs/addmsg";
import { RunService } from "../../../../server/runs/service";
import { liveStage, liveText } from "../../../../server/runs/live";
import { timed } from "../../../../server/servertiming";
import { turnTag } from "../../../../server/tracing";
import { screenLine } from "../../../../shared/screenmarks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Theo dõi một lượt chạy. Mặc định là SSE (định dạng luồng chung của RunService, server/runs/stream.ts): gửi lại mọi bước sau
// Last-Event-ID (hoặc ?after=), rồi bước mới cho tới khi xong ("event: done" kèm kết quả). ?json=1 trả trạng thái hiện tại một lần
// (dùng khi không mở được SSE). Chữ model đang viết đến qua "event: delta"; mở (lại) kết nối giữa chừng thì nhận trước "event: snapshot".
export const GET = timed(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const c = current(req);
  if (!c) return Response.json({ error: "Bạn cần đăng nhập." }, { status: 401 });
  const { id } = await ctx.params;
  const url = new URL(req.url), json = !!url.searchParams.get("json");
  // Hỏi định kỳ kèm after: chỉ đọc và gửi các bước sau mốc đó.
  const run = RunService.get(id, c.user.id, json ? Number(url.searchParams.get("after")) || 0 : 0);
  if (!run) return Response.json({ error: "Không tìm thấy lượt trả lời này." }, { status: 404 });
  // live: chữ đang viết, cho đoạn chat theo dõi bằng cách hỏi định kỳ (quá nhiều kết nối SSE cùng lúc, xem llm.ts).
  // now: giờ máy chủ, để trình duyệt tính đồng hồ công cụ / đếm ngược theo giờ máy chủ dù đồng hồ máy người dùng lệch (ui/clock.ts).
  if (json) {
    const now = liveText(id);
    return Response.json({ run, live: now && { ...now, stage: liveStage(id) }, now: Date.now() });
  }
  return RunService.stream(id, req, url);
});

// Dừng lượt đang chạy (nút Dừng): hủy lời gọi model, connector, chạy code đang dở; lượt kết thúc với phần đã viết được.
export const DELETE = timed(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const c = current(req);
  if (!c) return Response.json({ error: "Bạn cần đăng nhập." }, { status: 401 });
  try { sameOrigin(req); } catch { return Response.json({ error: "Yêu cầu không hợp lệ." }, { status: 403 }); }
  const { id } = await ctx.params;
  const run = RunService.get(id, c.user.id);
  if (!run) return Response.json({ error: "Không tìm thấy lượt trả lời này." }, { status: 404 });
  return Response.json({ ok: true, cancelled: run.status === "running" && RunService.cancel(id, c.user.id) });
});

// Nhắn thêm khi lượt đang chạy: không ngắt việc đang làm; model nhận tin ở bước kế tiếp. Lượt đã xong (hoặc đang ở bước
// trả lời cuối) thì trình duyệt gửi tin thành lượt mới ngay sau đó — trả queued: false để trình duyệt biết. Tin có
// thể kèm tệp đã tải lên và skill tự chọn (files, fids, pick); why: phần kèm không ghép được vào lượt này.
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const c = current(req);
  if (!c) return Response.json({ error: "Bạn cần đăng nhập." }, { status: 401 });
  try { sameOrigin(req); } catch { return Response.json({ error: "Yêu cầu không hợp lệ." }, { status: 403 }); }
  const { id } = await ctx.params;
  const run = RunService.get(id, c.user.id);
  if (!run) return Response.json({ error: "Không tìm thấy lượt trả lời này." }, { status: 404 });
  const b = (await bodyOf(req)) as { text?: unknown; claim?: unknown; seen?: unknown };
  // Số đo của trình duyệt cho lượt vừa xong (ui/turnmarks.ts): một dòng log, không lưu và không ai chờ.
  if (b.seen) {
    limit("seen:" + c.user.id, 240, 10 * 60_000);
    const line = screenLine(b.seen);
    if (line) console.log(`[timing] screen turn=${turnTag(id)} ${line}`);
    return new Response(null, { status: 204 });
  }
  // Gửi thay tin nhắn thêm chưa đọc của lượt đã xong: chỉ một nơi được nhận (claimed: true).
  if (typeof b.claim === "string") return Response.json({ claimed: RunService.claimSteer(id, c.user.id, b.claim) });
  const text = typeof b.text === "string" ? b.text.trim() : "";
  if (!text) return Response.json({ error: "Tin nhắn trống." }, { status: 400 });
  if (run.status !== "running") return Response.json({ queued: false });
  try {
    return Response.json(await addMessage(id, c.user, text, b));
  } catch (e) {
    if (e instanceof AuthError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
});
