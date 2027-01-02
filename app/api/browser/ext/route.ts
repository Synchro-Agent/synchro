import {
  AuthError, can, handle, limit, requireUser, sameOrigin, type UserRow,
} from "../../../../server/authstore";
import {
  chromeDenied, extAllowed, extNotify, extOverview, extPause, newPairCode, removeDevice, renameDevice, setSurface,
  surfacePrefs,
} from "../../../../server/browserext";
import { browserDefault, capsState } from "../../../../server/caps";
import { surfaceOf } from "../../../../server/surface";
import { isLane, isSurface, type Surface } from "../../../../shared/surface";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Trình duyệt của bạn (tiện ích Synchro cho Chrome / Edge / Brave). Tiện ích giữ hai kết nối riêng cho web và Synchro
// Desktop; here là nơi đang gọi. GET: các trình duyệt đã ghép nối, hai kết nối, trình duyệt nào đang làm gì, model mặc
// định làm ở đâu. POST:
// { op: "code" } mã ghép nối mới, thuộc nơi đang gọi · { op: "remove", id } gỡ một trình duyệt
// { op: "rename", id, name } đặt tên cho một trình duyệt (trống: về tên tự báo)
// { op: "stop", surface? } dừng việc Synchro đang làm trên Chrome ("task" là Autopilot). Trang mở từ trước khi có hai
//   kết nối không ghi surface và chỉ có một nút Dừng chung: dừng mọi nơi
// { op: "pause" | "resume", surface } tạm dừng / chạy tiếp việc đang làm trên Chrome; ok false là tiện ích bản cũ
// { op: "prefer", mine } nơi đang gọi có làm mặc định trên Chrome không
// { op: "off", surface, off } tắt / bật việc dùng Chrome cho đoạn chat ở một nơi
async function overview(user: UserRow, here: Surface) {
  const st = capsState(user);
  const o = await extOverview(user.id, st.caps.mine);
  return { ...o, here, target: browserDefault(st, surfacePrefs(user.id)[here]), mine: o.surfaces[here].mine };
}

export const GET = handle(async (req) => {
  const { user, session } = requireUser(req);
  return Response.json(await overview(user, surfaceOf(req, session)));
});

type Body = { op?: string; id?: string; name?: string; surface?: string; off?: boolean; mine?: boolean };
export const POST = handle(async (req) => {
  sameOrigin(req);
  const { user, session } = requireUser(req);
  if (!extAllowed()) {
    throw new AuthError("Máy chủ chưa bật dịch vụ workspace nên chưa nối được trình duyệt của bạn.", 501);
  }
  const b = (await req.json().catch(() => ({}))) as Body;
  const here = surfaceOf(req, session);
  switch (b.op) {
    case "code":
      if (!can(user, "chrome")) throw new AuthError(chromeDenied(user), 403);
      limit(`ext-code:${user.id}`, 20, 10 * 60_000);
      return Response.json(newPairCode(user.id, here));
    case "remove":
      if (!(await removeDevice(user.id, String(b.id ?? "")))) {
        throw new AuthError("Không tìm thấy trình duyệt này.", 404);
      }
      return Response.json(await overview(user, here));
    case "rename":
      if (!renameDevice(user.id, String(b.id ?? ""), String(b.name ?? ""))) {
        throw new AuthError("Không tìm thấy trình duyệt này.", 404);
      }
      return Response.json(await overview(user, here));
    case "stop":
      return Response.json({ ok: await extNotify(user.id, "stop", isLane(b.surface) ? b.surface : undefined) });
    case "pause":
    case "resume":
      if (!isLane(b.surface)) break;
      return Response.json({ ok: await extPause(user.id, b.surface, b.op === "pause") });
    case "prefer":
      if (typeof b.mine !== "boolean") break;
      setSurface(user.id, here, { mine: b.mine });
      return Response.json(await overview(user, here));
    case "off":
      if (!isSurface(b.surface) || typeof b.off !== "boolean") break;
      setSurface(user.id, b.surface, { off: b.off });
      // Đang làm dở thì dừng luôn: người dùng vừa nói không cho nơi này đụng tới Chrome của họ.
      if (b.off) await extNotify(user.id, "stop", b.surface);
      return Response.json(await overview(user, here));
  }
  throw new AuthError("Thao tác không hợp lệ.", 400);
});
