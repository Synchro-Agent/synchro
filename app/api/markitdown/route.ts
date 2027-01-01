import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { route, type RouteCtx } from "../../../server/route";
import { longJob } from "../../../server/drain";
import { diskLow } from "../../../server/diskfloor";
import { checkMarkdown, markdownOf } from "../../../server/markitdown";
import { FileError, MAX_FILE_BYTES } from "../../../shared/fileproc/types";

export const runtime = "nodejs";
const TOO_BIG = `Tệp quá lớn (tối đa ${MAX_FILE_BYTES / 1048576}MB)`;

// Tệp nhỏ gửi một lần. Tệp trên 8 MB đi theo khúc (ui/chunkup.ts toMarkdown).
export const POST = route({ feature: "files" }, (c) => longJob(() => toMarkdown(c)));

async function toMarkdown({ req, user }: RouteCtx): Promise<Response> {
  // Kiểm tra trước khi đọc thân yêu cầu: script gửi hàng loạt tệp lớn không được giữ bộ nhớ.
  checkMarkdown(user.id);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_FILE_BYTES + 1048576) {
    return Response.json({ error: TOO_BIG }, { status: 413 });
  }
  if (diskLow(tmpdir())) {
    return Response.json({ error: "Máy chủ sắp hết dung lượng nên tạm thời chưa nhận tệp mới. Hãy thử lại sau." },
      { status: 507 });
  }
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Thiếu tệp" }, { status: 400 });
  if (file.size > MAX_FILE_BYTES) return Response.json({ error: TOO_BIG }, { status: 413 });
  const dir = await mkdtemp(path.join(tmpdir(), "mku-"));
  try {
    const src = path.join(dir, "whole");
    await writeFile(src, Buffer.from(await file.arrayBuffer()));
    return Response.json(await markdownOf(src, file.size, file.name, user.id, req.signal));
  } catch (e) {
    if (e instanceof FileError) return Response.json({ error: e.message }, { status: 429 });
    throw e;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
