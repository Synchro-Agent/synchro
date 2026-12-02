import {
  appUrl,
  audit,
  clientIp,
  handle,
  requireRecentReauth,
  requireUser,
  sameOriginOrDesktop,
} from "../../../../server/authstore";
import { pairDevice } from "../../../../server/desktop/devices";
import { sendMail } from "../../../../server/mailer";
import { desktopPairMail } from "../../../../server/mailtpl";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Tự ghép nối ngay sau khi đăng nhập trong Synchro Desktop: tiến trình chính gửi khóa công khai Ed25519 của máy, bằng
// cookie phiên của view web (không có Origin, có X-Synchro-Desktop: 1). Phiên phải vừa xác minh danh tính (vừa đăng
// nhập là đủ); không thì 403 { reauth: true } và app nhờ người dùng đăng nhập lại (Cài đặt → This Mac).
export const POST = handle(async (req) => {
  sameOriginOrDesktop(req);
  const { user, session } = requireUser(req);
  requireRecentReauth(session);
  // Thân hỏng hay rỗng: coi như {}, bước kiểm phía sau trả lỗi rõ ràng.
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const d = pairDevice(user, b);
  audit("desktop_pair", { actor: user, ip: clientIp(req), detail: d.name });
  // Thư theo ngôn ngữ của app (Accept-Language của tiến trình chính theo ngôn ngữ macOS).
  const lang = /^vi\b/i.test(req.headers.get("accept-language") ?? "") ? "vi" : "en";
  sendMail(user.email, desktopPairMail({ base: appUrl(req), name: user.name, device: d.name, lang }));
  return Response.json({ deviceId: d.id, uid: user.id, name: d.name });
});
