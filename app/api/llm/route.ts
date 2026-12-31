import crypto from "node:crypto";
import { bodyOf, limit, verifyLocked } from "../../../server/authstore";
import { route } from "../../../server/route";
import { overLimit, usageScope } from "../../../server/usage";
import { chatPost } from "../../../server/chatengine";
import { getRun, quickLimit, queueFull, startRun, turnsTotal, withStop } from "../../../server/runs";
import { acquire, noteRefused, runningOf, withSlot } from "../../../server/turngate";
import { subCli } from "../../../server/ai/subs";
import { AUTO } from "../../../server/router";
import { afterTurn } from "../../../server/brain";
import { drainingResponse } from "../../../server/drain";
import { surfaceOf } from "../../../server/surface";

// Cổng duy nhất tới model của chat. Phần xử lý nằm ở chatengine.ts.
// async: true (lượt chat chính) → tạo lượt chạy bền ở nền và trả ngay { run }; trình duyệt theo dõi qua /api/runs/<id>.
const TOO_MANY = "Bạn đang có quá nhiều lượt chạy và chờ cùng lúc. Hãy chờ một lượt xong hoặc bấm Dừng rồi gửi lại.";
export const POST = route({ auth: "user", json: true }, async ({ req, user, session }) => {
  // Bản này đang tắt để nhường bản mới (deploy xanh/lam): 503 + Retry-After, trình duyệt gửi lại và tới bản mới.
  const off = drainingResponse(); if (off) return off;
  // Độ trễ từng chặng của lượt chat (tracing.ts): mốc yêu cầu tới (kiểm tra phiên đã xong ở lớp bọc route).
  const at = Date.now();
  const c = { user, session };
  const authMs = 0;
  // Mỗi lượt là một CLI chạy trên máy chủ: chặn gửi dồn trước khi đọc nội dung.
  try { limit("llm:" + c.user.id, verifyLocked(c.user) ? 60 : 240, 10 * 60_000); } catch { return Response.json({ error: "Bạn gửi quá nhiều yêu cầu. Hãy thử lại sau ít phút." }, { status: 429 }); }
  const body = await bodyOf(req);
  // Thông tin việc tự động chỉ do bộ hẹn giờ của máy chủ đặt (tasks.ts), không nhận từ trình duyệt.
  if (body && typeof body === "object") delete body.task;
  // Nguồn của lượt cho Synchro Desktop theo phiên đăng nhập, không theo trình duyệt khai: chỉ phiên tạo qua app
  // là "desktop".
  if (body && typeof body === "object") body.deskOrigin = session?.method === "desktop" ? "desktop" : "remote";
  // Đoạn chat ở web hay ở Synchro Desktop: chọn kết nối của tiện ích Chrome (browsertools.ts). Luôn ghi đè giá trị
  // trình duyệt gửi. Khác deskOrigin: người đăng nhập ngay trong cửa sổ app vẫn đang ngồi ở Desktop.
  if (body && typeof body === "object") body.surface = surfaceOf(req, session);
  // Mã của lần bấm gửi. Mạng rớt sau khi yêu cầu đã tới đây thì trình duyệt không biết và gửi lại khi có mạng: trả về
  // đúng lượt đã mở, không chạy việc đó hai lần. Mã lượt tính từ tài khoản và mã lần gửi nên còn đúng qua lần phát hành.
  // Xét trước hạn mức: chính lượt đó có thể vừa làm chạm hạn mức, mà câu trả lời của nó thì vẫn đang tới.
  const once = body?.async === true && typeof body.once === "string" && /^[\w-]{16,64}$/.test(body.once)
    ? `run_${crypto.createHash("sha256").update(`${c.user.id}:${body.once}`).digest("base64url").slice(0, 24)}` : undefined;
  if (once && getRun(once, c.user.id)) return Response.json({ run: once });
  // Mọi lời gọi model trong yêu cầu này được tính vào mức dùng của tài khoản; hết hạn mức thì dừng trước khi gọi.
  // Model của gói subscription (chạy bằng gói của chính người dùng) không tính vào hạn mức chi phí API.
  // Hết hạn mức chi phí API mà đang để Tự động: không khóa, chỉ chọn trong gói subscription đã kết nối (không tốn hạn mức API);
  // chatPost báo rõ trên thanh thông báo, không có gói nào dùng được thì mới báo hết hạn mức như cũ.
  if (body && typeof body === "object") delete body.plansOnly;
  const over = subCli(body?.model) ? null : overLimit(c.user);
  // plansOnly là lời báo khi Tự động không còn gói nào dùng được: bản "plans" chỉ gợi ý kết nối gói (người dùng đang ở Tự động rồi).
  if (over && body?.model === AUTO) body.plansOnly = overLimit(c.user, "plans") ?? over;
  else if (over) return Response.json({ error: over, usageLimit: true }, { status: 429 });
  if (body.async === true) {
    const { async: _, once: _once, ...rest } = body;
    // Lượt tiếp sau khi duyệt công cụ thuộc lượt đã nhận: từ chối ở đây là mất lượt giữa chừng, nên chỉ xếp hàng.
    if (!body.resume && queueFull(c.user.id)) return Response.json({ error: TOO_MANY, turnQueue: true }, { status: 429 });
    const conv = typeof body.conv === "string" ? body.conv.slice(0, 64) : null;
    return Response.json({ run: startRun(c.user, "chat", rest, conv, { at, authMs, id: once }) });
  }
  // Lời gọi chờ kết quả là việc phụ ngắn (đặt tên, gợi ý…).
  const quick = quickLimit(c.user);
  if (runningOf(c.user.id, "quick") >= quick) { noteRefused(); return Response.json({ error: TOO_MANY, turnQueue: true }, { status: 429 }); }
  const slot = await acquire({ uid: c.user.id, lane: "quick", limit: quick, total: turnsTotal(c.user), signal: req.signal, maxWaitMs: 120_000 });
  if (typeof slot === "string") return Response.json({ error: "Máy chủ đang bận. Hãy thử lại sau ít phút." }, { status: 503 });
  const scope = { uid: c.user.id, feature: "chat" };
  // Không có lượt bền nào giữ lời gọi này: người gửi ngắt kết nối thì không còn ai nhận kết quả, dừng CLI và trả chỗ. Gửi rồi ngắt từng giữ chỗ tới hết lượt.
  const res = await withSlot(slot, () => withStop(req.signal, () => usageScope.run(scope, () => chatPost(body, c, scope))));
  // Bộ não tổng hợp: lượt chat chạy thẳng (không nền) cũng được ghi nhận để chưng cất.
  if (res.status === 200 && body?.skills) void res.clone().json().then((j) => afterTurn(c.user, body, j)).catch(() => {});
  return res;
});
