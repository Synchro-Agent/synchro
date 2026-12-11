// Đầu tài liệu của tab /code khi tải lại (Page.addScriptToEvaluateOnNewDocument của đường truyền): app/layout.tsx chèn
// script này đồng bộ trong <head> khi tab đã có id, để các binding và script "new document" mà daemon Prism đặt chạy
// trước mọi script của trang, như Chrome chạy chúng.
import { handle } from "../../../../../../server/authstore";
import { newDocument } from "../../../../../../server/prismtransport";
import { codeUser, ID, JS_HEADERS } from "../../../../../../server/prismroute";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (req, ctx: { params: Promise<{ tab: string }> }) => {
  const user = codeUser(req);
  const { tab } = await ctx.params;
  const doc = new URL(req.url).searchParams.get("d") ?? "";
  if (!ID.test(tab) || !ID.test(doc)) return new Response("/* không hợp lệ */\n", { status: 400, headers: JS_HEADERS });
  return new Response(await newDocument(user.id, tab, doc), { headers: JS_HEADERS });
});
