import { limit } from "../../../../../../server/authstore";
import { confirmAccount } from "../../../../../../server/ai/cli_auth";
import { engineRoute, noStore } from "../../../../../../server/routes/engines";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Người dùng đã xác minh tài khoản ở trang của hãng: hỏi lại hãng trong chính lượt đăng nhập đang chờ.
export const POST = engineRoute(async (_req, user, cli) => {
  limit(`engine-code:${user.id}`, 20, 10 * 60_000);
  return Response.json(await confirmAccount(cli, user.id), noStore);
});
