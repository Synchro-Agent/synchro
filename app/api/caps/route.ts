import { handle, requireUser, sameOrigin } from "../../../server/authstore";
import { clearSurfaceMine } from "../../../server/browserext";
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
  setUserCaps(user.id, body && typeof body === "object" ? body : {});
  if (typeof body?.mine === "boolean") clearSurfaceMine(user.id);
  return Response.json(capsState(user, surfaceOf(req, session)));
});
