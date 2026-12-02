import { AuthError, can, handle, limit, requireUser, sameOrigin } from "../../../server/authstore";
import { desktopConfigured, devicesOf, removeDevice, renameDevice } from "../../../server/desktop/devices";
import { relayStatus, relayStop } from "../../../server/desktop/relay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Cài đặt → Khả năng → Synchro Desktop: các máy Mac đã nối Synchro Desktop, máy nào đang kết nối, đang tạm dừng hay
// khóa.
// POST { op: "remove", id } gỡ máy · { op: "rename", id, name } · { op: "stop", id? } dừng mọi việc Synchro đang làm
// trên máy.
async function overview(uid: string) {
  const live = await relayStatus(uid);
  const devices = devicesOf(uid).map((d) => {
    const l = live.find((x) => x.id === d.id);
    return { ...d, connected: !!l, state: l?.state ?? null, remote: !!l?.remote, since: l?.since ?? null };
  });
  return { configured: desktopConfigured(), devices };
}

export const GET = handle(async (req) => {
  const { user } = requireUser(req);
  return Response.json({ ...(await overview(user.id)), allowed: can(user, "desktop") });
});

export const POST = handle(async (req) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  limit(`desk-op:${user.id}`, 60, 10 * 60_000);
  // Thân hỏng hay rỗng: coi như {}, bước kiểm phía sau trả lỗi rõ ràng.
  const b = (await req.json().catch(() => ({}))) as { op?: string; id?: string; name?: string };
  const id = String(b.id ?? "");
  if (b.op === "remove") {
    if (!(await removeDevice(user.id, id))) throw new AuthError("Không tìm thấy máy này.", 404);
    return Response.json(await overview(user.id));
  }
  if (b.op === "rename") {
    if (!renameDevice(user.id, id, b.name)) throw new AuthError("Không tìm thấy máy này.", 404);
    return Response.json(await overview(user.id));
  }
  if (b.op === "stop") return Response.json({ ok: await relayStop(user.id, id || undefined) });
  throw new AuthError("Thao tác không hợp lệ.", 400);
});
