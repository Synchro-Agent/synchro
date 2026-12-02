import { AuthError, audit, clientIp, current, handle, requireUser, sameOrigin } from "../../../../../server/authstore";
import { signinApprove, signinInfo } from "../../../../../server/desktop/signin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Trang /desktop/signin hỏi lượt đăng nhập (tên máy, còn hạn không) và tài khoản đang đăng nhập trong trình duyệt này.
export const GET = handle(async (req) => {
  const info = signinInfo(new URL(req.url).searchParams.get("h"));
  if (!info) throw new AuthError("Lượt đăng nhập này đã hết hạn. Bấm Đăng nhập lại trong Synchro Desktop.", 404);
  const c = current(req);
  return Response.json({ ...info, user: c ? { email: c.user.email, name: c.user.full_name || c.user.name } : null });
});

// Người dùng bấm "Đăng nhập" trên trang /desktop/signin (trình duyệt hệ thống, đã đăng nhập): trả địa chỉ
// synchro://signin có mã một lần để trình duyệt mở lại app.
export const POST = handle(async (req) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  // Thân hỏng hay rỗng: coi như {}, bước kiểm phía sau trả lỗi rõ ràng.
  const b = (await req.json().catch(() => ({}))) as { h?: string };
  const r = signinApprove(user, b.h);
  audit("desktop_signin_approve", { actor: user, ip: clientIp(req) });
  return Response.json(r);
});
