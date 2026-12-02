import { handle } from "../../../../../server/authstore";
import { signinStart } from "../../../../../server/desktop/signin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Synchro Desktop bắt đầu đăng nhập qua trình duyệt hệ thống: { challenge: S256(verifier), device } → { h, url }.
// Không dùng cookie; giới hạn theo IP.
export const POST = handle(async (req) => {
  // Thân hỏng hay rỗng: coi như {}, bước kiểm phía sau trả lỗi rõ ràng.
  const b = (await req.json().catch(() => ({}))) as { challenge?: string; device?: string };
  return Response.json(signinStart(req, b));
});
