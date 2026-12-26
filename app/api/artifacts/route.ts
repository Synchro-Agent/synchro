import { handle, limit, requireUser, sameOrigin, verifyLocked } from "../../../server/authstore";
import { ART_LIMITS, artifactTitles, listArtifacts, removeConvArtifacts, saveArtifact, tooLong, validArt } from "../../../server/artifactstore";
import { fillChatArts } from "../../../server/artsave";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (req: Request) => {
  const uid = requireUser(req).user.id;
  return Response.json({ artifacts: new URL(req.url).searchParams.get("view") === "titles" ? artifactTitles(uid) : listArtifacts(uid) });
});

// Lưu artifact của một câu trả lời: { conv, items: [{ ident, title, type, lang?, content }] } → { ids, long? }; long: tên
// các artifact quá dài nên không lưu.
// { conv, opened: true }: đoạn chat vừa mở có artifact; thêm những cái trang Artifacts chưa có → { added }.
export const POST = handle(async (req: Request) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  limit("art:" + user.id, 300, 10 * 60_000);
  const body = await req.json().catch(() => ({}));
  const conv = typeof body.conv === "string" && /^[\w-]{1,64}$/.test(body.conv) ? body.conv : null;
  if (conv && body.opened === true) return Response.json({ added: fillChatArts(user, conv) });
  if (!conv || !Array.isArray(body.items)) return Response.json({ error: "Dữ liệu không hợp lệ." }, { status: 400 });
  const items = (body.items as unknown[]).slice(0, 10), long = tooLong(items);
  const cap = verifyLocked(user) ? { maxBytes: ART_LIMITS.lockedBytes } : undefined;
  const ids = items.map(validArt).map((a) => (a ? saveArtifact(user.id, conv, a, cap) : null));
  return Response.json({ ids, ...(long.length ? { long, max: ART_LIMITS.content } : {}) });
});

// DELETE ?conv=: xóa mọi artifact của một đoạn chat (người dùng chọn khi xóa đoạn chat đó).
export const DELETE = handle(async (req: Request) => {
  sameOrigin(req);
  const { user } = requireUser(req);
  const conv = new URL(req.url).searchParams.get("conv") ?? "";
  if (!/^[\w-]{1,64}$/.test(conv)) return Response.json({ error: "Dữ liệu không hợp lệ." }, { status: 400 });
  return Response.json({ removed: removeConvArtifacts(user.id, conv) });
});
