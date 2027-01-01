import { AuthError, bodyOf, handle, limit, requireUser, sameOrigin } from "../../../server/authstore";
import { readPrefs, writePrefs } from "../../../server/userprefs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX = 32 * 1024;
const noStore = { headers: { "cache-control": "no-store" } };

// Lựa chọn hiển thị và giọng đọc đi theo tài khoản (shared/accountprefs.ts nói khóa nào được nhận).
export const GET = handle((req) => Response.json(readPrefs(requireUser(req).user.id), noStore));

export const POST = handle(async (req) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  limit("prefs:" + user.id, 300, 15 * 60_000);
  if (Number(req.headers.get("content-length") ?? 0) > MAX) throw new AuthError("Yêu cầu quá lớn.", 413);
  const { uid, items } = await bodyOf(req);
  // Hai tab của một trình duyệt dùng chung cookie: tab còn mở của người trước không được ghi vào tài khoản vừa vào.
  if (uid !== user.id) throw new AuthError("Trình duyệt này đã chuyển sang tài khoản khác. Tải lại trang.", 409);
  return Response.json(writePrefs(user.id, items), noStore);
});
