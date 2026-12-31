import { AuthError, featureGate } from "../../../../../server/authstore";
import { processPath } from "../../../../../server/fileproc";
import { fileReply } from "../../../../../server/fileproc/reply";
import { dropUpload, finishUpload, putPart, stagedOf, uploadState } from "../../../../../server/fileproc/staged";
import { checkMarkdown, markdownOf } from "../../../../../server/markitdown";
import { route } from "../../../../../server/route";

export const runtime = "nodejs";
type P = { id: string };
// Đủ cho hạn mức cả tài khoản gửi lại vài lần; chặn script gửi mãi một khúc.
const PARTS = { key: "upload-part", max: 3000, windowMs: 3_600_000 };

/** Khúc ?n= (thân là byte thô). x-chunk-sha256: mã băm trình duyệt tính, sai thì chỉ khúc này gửi lại. */
export const PUT = route<P>({ limit: PARTS }, async ({ req, user, params }) => {
  const n = Number(new URL(req.url).searchParams.get("n") ?? NaN);
  return Response.json(await putPart(user.id, params.id, n, req.body, req.headers.get("x-chunk-sha256") ?? undefined));
});
/** Đủ khúc: ghép và đọc nội dung ở nền, hỏi kết quả bằng GET. ?to=markdown: chuyển thành Markdown, không lưu tệp. */
export const POST = route<P>({}, async ({ req, user, params }) => {
  if (new URL(req.url).searchParams.get("to") === "markdown") {
    // Phiên mở cho một biểu mẫu khác (skill, Speech) không thành đường vòng qua quyền tải tệp.
    const denied = featureGate(req, "files");
    if (denied) return denied;
    // Hỏi lại sau khi mất mạng thì việc đã chạy rồi, không tính thêm một lần chuyển.
    if ((await uploadState(user.id, params.id)).state === "open") checkMarkdown(user.id);
    return Response.json(await finishUpload(user.id, params.id, ({ file, meta, signal }) =>
      markdownOf(file, meta.size, meta.name, user.id, signal)));
  }
  if (stagedOf(user.id, params.id).use !== "file") throw new AuthError("Phiên này không phải tệp đính kèm.", 400);
  return Response.json(await finishUpload(user.id, params.id, async ({ file, sha1, meta, signal, live }) =>
    fileReply(await processPath(file, sha1, meta.name, user.id, { raw: meta.raw, signal, live }), meta.name)));
});
export const GET = route<P>({}, async ({ user, params }) =>
  Response.json(await uploadState(user.id, params.id), { headers: { "Cache-Control": "no-store" } }));
export const DELETE = route<P>({}, async ({ user, params }) => {
  await dropUpload(user.id, params.id);
  return Response.json({ ok: true });
});
