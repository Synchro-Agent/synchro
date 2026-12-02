import { handle, withCookies } from "../../../../../server/authstore";
import { signinFinish } from "../../../../../server/desktop/signin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Synchro Desktop đổi mã một lần (từ synchro://signin) cùng verifier lấy phiên đăng nhập cho view web của app.
// Cookie trả cả trong Set-Cookie lẫn trong thân, để tiến trình chính đặt thẳng vào phân vùng persist:synchro.
export const POST = handle(async (req) => {
  // Thân hỏng hay rỗng: coi như {}, bước kiểm phía sau trả lỗi rõ ràng.
  const b = (await req.json().catch(() => ({}))) as { h?: string; code?: string; verifier?: string };
  const r = signinFinish(req, b);
  return withCookies(Response.json({ cookie: r.cookie, user: r.user }), r.setCookie);
});
