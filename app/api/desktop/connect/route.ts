import { handle } from "../../../../server/authstore";
import { connectDevice } from "../../../../server/desktop/devices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Máy Mac xin vé WebSocket 60 giây và callKey của kết nối, bằng chữ ký Ed25519 của khóa riêng thiết bị (không cookie).
// Máy đã bị gỡ hay tài khoản không còn: 401, app về "chưa ghép nối" và xóa khóa riêng.
export const POST = handle(async (req) => {
  // Thân hỏng hay rỗng: coi như {}, bước kiểm phía sau trả lỗi rõ ràng.
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  return Response.json(connectDevice(req, b));
});
