import { audit, clientIp, handle, requireUser, sameOriginOrDesktop } from "../../../../server/authstore";
import { adoptSession } from "../../../../server/desktop/devices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Đăng nhập bằng email và mật khẩu ngay trong cửa sổ Synchro Desktop: tiến trình chính gửi cookie phiên của view web
// (không Origin, có X-Synchro-Desktop: 1) kèm chữ ký của khóa riêng thiết bị, phiên đó thành phiên của máy ("desktop").
export const POST = handle(async (req) => {
  sameOriginOrDesktop(req);
  const { user, session } = requireUser(req);
  // Thân hỏng hay rỗng: coi như {}, bước kiểm phía sau trả lỗi rõ ràng.
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const r = adoptSession(user, session.id, b);
  if (r.changed) audit("desktop_adopt", { actor: user, ip: clientIp(req), detail: String(b.deviceId ?? "") });
  return Response.json({ method: r.method });
});
