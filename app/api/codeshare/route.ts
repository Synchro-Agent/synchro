import { AuthError, bodyOf, handle, limit, requireUser, sameOrigin } from "../../../server/authstore";
import { shipConv } from "../../../server/appfiles";
import { changeExpiry, previewShare, publishShare, type ShareAskIn } from "../../../server/codeshare";
import { jobResult, later } from "../../../server/shipjobs";
import { revokeConvShare, shareOfConv } from "../../../server/sharestore";
import { LEV_SHIP_VI2EN } from "../../../shared/i18n-lev-ship";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Chữ thay cho mỗi khóa bị che, theo ngôn ngữ người chia sẻ đang dùng. */
const HIDDEN = "khóa đã ẩn";

// "Chia sẻ phiên" của Levitate: xem trước, tạo, đổi hạn, ngừng. Bản chụp luôn do máy chủ dựng từ phiên đã lưu
// (server/codeshare.ts). Chỉ trang của Synchro gọi được, sau cú bấm của người dùng.
export const POST = handle(async (req) => {
  sameOrigin(req);
  const { user, session } = requireUser(req);
  const b = await bodyOf(req), sid = Number(b?.sid);
  if (!Number.isSafeInteger(sid) || sid <= 0) throw new AuthError("Phiên không hợp lệ.", 400);
  limit(`codeshare:${user.id}`, b.op === "job" ? 1200 : 120, 10 * 60_000);
  const ask = (signal: AbortSignal): ShareAskIn => ({
    node: Number(b.node) || 0, code: b.code !== false, data: b.data, signal,
    attach: Array.isArray(b.attach) ? b.attach.filter((x: unknown): x is string => typeof x === "string") : [],
    hidden: b.lang === "en" ? LEV_SHIP_VI2EN[HIDDEN] : HIDDEN, again: b.again === true,
    // Phiên đăng nhập tạo từ chính app: thẻ hỏi hiện ngay trên máy đó. Không nhận lời khai của trang.
    origin: session?.method === "desktop" ? "desktop" : "remote",
  });
  switch (b.op) {
    case "status": return Response.json({ share: shareOfConv(user.id, shipConv(sid)) });
    case "job": return Response.json(await jobResult(user.id, String(b.job ?? ""), b.stop === true));
    case "preview": return Response.json(await later(user.id, (s) => previewShare(user, sid, ask(s))));
    case "publish": return Response.json({ share: publishShare(user, sid, String(b.key ?? ""), Number(b.days)) });
    case "expiry": return Response.json({ share: changeExpiry(user, sid, Number(b.days)) });
    case "stop": return Response.json({ ok: revokeConvShare(user.id, shipConv(sid)) });
    default: throw new AuthError("Thao tác không hợp lệ.", 400);
  }
});
