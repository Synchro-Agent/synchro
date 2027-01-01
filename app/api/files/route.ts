import { processFile } from "../../../server/fileproc";
import { fileReply } from "../../../server/fileproc/reply";
import { FileError } from "../../../shared/fileproc/types";
import { AuthError, limit } from "../../../server/authstore";
import { route } from "../../../server/route";

export const runtime = "nodejs";

// POST multipart (field "file") -> { id, name, kind, tokens, large, preview, images }
export const POST = route({ feature: "files" }, async ({ req, user }) => {
  const form = await req.formData().catch(() => null);
  const f = form?.get("file");
  if (!(f instanceof File)) return Response.json({ error: "Thiếu tệp" }, { status: 400 });
  const uid = user.id;
  try {
    limit("upload:" + uid, 300, 3_600_000);
    // signal: người gửi gỡ thẻ tệp, đóng tab hay khung soạn hết giờ chờ thì tệp đang chờ lượt (chép lời…) rời hàng, không tốn credit nữa.
    // ?raw=1 (Synchro Code): nhận mọi loại tệp, tệp không đọc được chữ vẫn được giữ để chép nguyên vào workspace.
    const r = await processFile(Buffer.from(await f.arrayBuffer()), f.name, uid, { raw: new URL(req.url).searchParams.get("raw") === "1", signal: req.signal });
    return Response.json(fileReply(r, f.name));
  } catch (e) {
    if (e instanceof AuthError) return Response.json({ error: e.message }, { status: e.status });
    const user = e instanceof FileError;
    return Response.json({ error: user ? e.message : `Không xử lý được "${f.name}": ${(e as Error).message.slice(0, 200)}` }, { status: user ? 422 : 500 });
  }
});
