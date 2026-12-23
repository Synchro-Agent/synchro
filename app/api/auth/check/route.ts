import { bodyOf, handle, lookup, sameOrigin } from "../../../../server/authstore";

export const runtime = "nodejs";

// Bước nhập email: cho biết nên hiện màn hình đăng nhập hay tạo mật khẩu.
export const POST = handle(async (req) => {
  sameOrigin(req);
  const { email } = await bodyOf(req);
  return Response.json(lookup(req, email));
});
