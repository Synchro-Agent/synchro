import { AuthError } from "../../../../server/authstore";
import { stagedForm } from "../../../../server/fileproc/staged";
import { route } from "../../../../server/route";
import { requireWs, sdir } from "../../../../server/workspace";
import { uploadToSession } from "../../../../server/wsupload";
import { MAX_FILE_BYTES } from "../../../../shared/fileproc/types";

export const runtime = "nodejs";

/**
 * Một tệp vào thư mục của phiên: biểu mẫu { sid, dir, name, file } → { path }. Tệp lớn đã tới trước theo khúc
 * (ui/chunkup.ts stageForm), ở đây đọc lại từ đĩa.
 */
export const POST = route({ feature: "code" }, async ({ req, user }) => {
  requireWs(user);
  const { form, done } = await stagedForm(req, user.id);
  try {
    const file = form.get("file"), d = sdir(form.get("sid"));
    if (!(file instanceof Blob)) throw new AuthError("Thiếu tệp", 400);
    if (file.size > MAX_FILE_BYTES) throw new AuthError("Tệp quá lớn (tối đa 100 MB).", 413);
    const path = await uploadToSession(user.id, d, String(form.get("dir") ?? "."), String(form.get("name") ?? ""),
      file, req.signal);
    return Response.json({ path });
  } finally { await done(); }
});
