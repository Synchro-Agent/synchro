// SPDX-License-Identifier: GPL-3.0-only
// Đầu tài liệu của tab /code khi tải lại (Page.addScriptToEvaluateOnNewDocument của đường truyền): app/layout.tsx nạp
// script này đồng bộ trong <head> khi tab đã có id, để các binding và script "new document" mà daemon Prism đặt chạy
// trước mọi script của trang, như Chrome chạy chúng. Trước chúng là phần chủ nhà mà Prism đọc: ngôn ngữ
// (ui/codespace/hostlocale.ts) và chữ của vài mục nói đúng việc web làm (ui/codespace/hostwords.ts). Tab mở lần đầu
// chưa có id: ui/codespace/prismhost.ts đặt hai phần đó trước khi nối đường truyền.
import { handle } from "../../../../../../server/authstore";
import { newDocument } from "../../../../../../server/prismtransport";
import { codeUser, ID, JS_HEADERS } from "../../../../../../server/prismroute";
import { HOST_LOCALE_BOOT } from "../../../../../../ui/codespace/hostlocale";
import { HOST_WORDS_BOOT } from "../../../../../../ui/codespace/hostwords";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (req, ctx: { params: Promise<{ tab: string }> }) => {
  const user = codeUser(req);
  const { tab } = await ctx.params;
  const doc = new URL(req.url).searchParams.get("d") ?? "";
  if (!ID.test(tab) || !ID.test(doc)) return new Response("/* không hợp lệ */\n", { status: 400, headers: JS_HEADERS });
  const host = `try{${HOST_LOCALE_BOOT}${HOST_WORDS_BOOT}}catch(e){console.warn("[prism-host]",e)}\n`;
  return new Response(host + await newDocument(user.id, tab, doc), { headers: JS_HEADERS });
});
