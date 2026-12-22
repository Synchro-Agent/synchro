import { clientIp, handle, limit } from "../../../../../server/authstore";
import { deviceOf, removeDevice } from "../../../../../server/browserext";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Người dùng bấm Ngắt trong cửa sổ tiện ích (Authorization: Bearer <khóa của trình duyệt>): gỡ đúng trình duyệt đang
// gọi, để Cài đặt không còn một dòng "Ngoại tuyến" không ai dùng. Không dùng cookie; khóa chỉ gỡ được dòng của chính
// nó.
export const POST = handle(async (req) => {
  limit(`ext-unpair:${clientIp(req)}`, 30, 10 * 60_000);
  const { row, user } = deviceOf(req);
  await removeDevice(user.id, row.id);
  return Response.json({ ok: true });
});
