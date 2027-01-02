import { bodyOf, clientIp, handle, limit } from "../../../../server/authstore";
import { takePack } from "../../../../server/codeshipmac";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Synchro Desktop gửi gói tệp mà người dùng vừa đồng ý trên máy. Không cookie: chữ ký của máy cùng vé dùng một lần do
// chính lời gọi đang chờ phát ra (server/codeshipmac.ts).
export const POST = handle(async (req) => {
  limit(`shipup:${clientIp(req)}`, 120, 10 * 60_000);
  return Response.json(takePack(await bodyOf(req)));
});
