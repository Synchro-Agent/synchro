import { handle, requireUser, sameOrigin } from "../../../server/authstore";
import { setSurface } from "../../../server/browserext";
import { capsState, setUserCaps } from "../../../server/caps";
import { surfaceOf } from "../../../server/surface";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Cài đặt → Khả năng của tài khoản: lựa chọn đã áp dụng quyền quản trị viên, lý do bị khóa, và nơi máy chủ chạy code.
export const GET = handle(async (req: Request) => {
  const { user, session } = requireUser(req);
  return Response.json(capsState(user, surfaceOf(req, session)));
});

export const PATCH = handle(async (req: Request) => {
  sameOrigin(req);
  const { user, session } = requireUser(req);
  const body = await req.json().catch(() => ({}));
  // Nút "Dùng trình duyệt của bạn trước" (Cài đặt → Extension) ghi cho đúng nơi đang mở (web hay Desktop), như chọn trình duyệt ở khung cạnh chat: đổi ở
  // web không kéo Desktop theo, người dùng không phải gạt đi gạt lại mỗi lần đổi chỗ.
  const here = surfaceOf(req, session), { mine, ...rest } = body && typeof body === "object" ? body : {};
  setUserCaps(user.id, rest);
  if (typeof mine === "boolean") setSurface(user.id, here, { mine });
  return Response.json(capsState(user, here));
});
