import { loginTime, status } from "../../../../../server/ai/cli_auth";
import { agySetupPending, apiEquivalent, apiOptIn, lastPlanRun, planBlock } from "../../../../../server/ai/subs";
import { engineRoute, noStore } from "../../../../../server/routes/engines";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Trạng thái CLI của chính tài khoản: đã cài chưa, phiên bản, đã đăng nhập chưa và bằng cách nào, lượt đăng nhập đang chờ (nếu có). ?fresh=1 bỏ qua bộ nhớ 60 giây.
// blockedUntil: gói đang hết hạn mức tới lúc nào; usingApiUntil: người dùng đã đồng ý dùng khóa API thay gói tới lúc nào;
// apiModel: model API cùng hãng người dùng được dùng (để đề nghị khi gói hết hạn mức), hoặc null;
// signedInAt: lần đăng nhập gói gần nhất chạy xong (trình duyệt biết lượt của mình đã xong dù máy chủ không còn nhớ
// kết quả);
// setup: Antigravity đang chờ người dùng hoàn tất bước làm quen lần đầu; ran: lần gần nhất gói chạy được một lượt (setup mà đã chạy được thì chat không bị ảnh hưởng).
export const GET = engineRoute(async (req, user, cli) => {
  const s = await status(cli, user.id, { fresh: new URL(req.url).searchParams.get("fresh") === "1" });
  return Response.json({ ...s, signedInAt: loginTime(cli, user.id),
    blockedUntil: planBlock(cli, user.id), usingApiUntil: apiOptIn(user.id, cli),
    apiModel: await apiEquivalent(user, `sub-${cli}/default`),
    setup: cli === "agy" && agySetupPending(user.id), ran: lastPlanRun(user.id, cli) }, noStore);
});
