// SPDX-License-Identifier: GPL-3.0-only
// Một biểu thức daemon Prism gửi tab /code (Runtime.evaluate của đường truyền): trang nạp đúng một lần bằng <script
// src>
// ngay sau khi nhận id qua SSE. Chỉ chủ tài khoản lấy được; lấy rồi thì hết.
import { handle } from "../../../../../../server/authstore";
import { takeEvalScript } from "../../../../../../server/prismtransport";
import { codeUser, JS_HEADERS } from "../../../../../../server/prismroute";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (req, ctx: { params: Promise<{ id: string }> }) => {
  const user = codeUser(req);
  const { id } = await ctx.params;
  const script = /^[A-Za-z0-9_-]{16,40}$/.test(id) ? takeEvalScript(user.id, id) : null;
  // Không có (đã lấy, hết hạn, của người khác): trả mã rỗng 404, bên chờ ở máy chủ tự hết hạn như với ngữ cảnh đã mất.
  if (script === null) return new Response("/* hết hạn */\n", { status: 404, headers: JS_HEADERS });
  return new Response(script, { headers: JS_HEADERS });
});
