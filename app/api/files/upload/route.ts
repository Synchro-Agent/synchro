import { AuthError, bodyOf, featureGate, limit, verifyLocked } from "../../../../server/authstore";
import { openInTurn, type StagedUse } from "../../../../server/fileproc/staged";
import { route } from "../../../../server/route";
import { IMAGES_VERIFY } from "../../../../shared/bugreport";
import { FEATURES } from "../../../../shared/catalog";

export const runtime = "nodejs";

/**
 * Mở phiên gửi tệp theo khúc: { name, type, size, mtime, raw, use, feature, fresh } → { id, have, full }. have: các
 * khúc máy chủ đã có và mã băm. fresh: không dùng lại phiên dở. use "form": tệp của một biểu mẫu khác (skill,
 * Speech…), feature là tính năng của biểu mẫu đó.
 */
export const POST = route({ json: true }, async ({ req, user }) => {
  const b = await bodyOf(req);
  const use: StagedUse = b.use === "form" ? "form" : "file";
  const feature = use === "file" ? "files" : FEATURES.find((f) => f.key === b.feature)?.key;
  const denied = feature && featureGate(req, feature);
  if (denied) return denied;
  // Biểu mẫu không thuộc tính năng nào (báo lỗi): tài khoản chưa xác minh email không gửi được tệp, như ở chính biểu
  // mẫu đó.
  if (!feature && verifyLocked(user)) throw new AuthError(IMAGES_VERIFY, 403);
  limit("upload:" + user.id, 300, 3_600_000);
  return Response.json(await openInTurn(user.id, {
    name: String(b.name ?? "").slice(0, 300) || "tệp", type: String(b.type ?? "").slice(0, 200), size: Number(b.size),
    mtime: Number(b.mtime) || 0, raw: b.raw === true, use, fresh: b.fresh === true,
  }));
});
