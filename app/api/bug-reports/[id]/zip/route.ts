// Tải tất cả của một báo lỗi thành một tệp ZIP (chỉ chủ sở hữu): mọi ảnh theo thứ tự đính kèm và report.md (nội dung,
// thông tin kỹ thuật) để mang đi sửa mà không phải mở từng ảnh.
import fs from "node:fs";
import JSZip from "jszip";
import { requireOwner, handle } from "../../../../../server/authstore";
import { downloadName, getReport, imageFile } from "../../../../../server/bugreports";
import { bugMarkdown } from "../../../../../shared/bugreport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (req: Request, { params }: Ctx) => {
  const { user } = requireOwner(req);
  const { id } = await params;
  const r = getReport(user, id);
  if (!r) return Response.json({ error: "Không tìm thấy báo lỗi này." }, { status: 404 });
  const zip = new JSZip();
  // report.md trỏ tới ảnh nằm cạnh nó trong ZIP (liên kết tới máy chủ chỉ mở được khi đăng nhập chủ sở hữu).
  const names = r.images.map((img, i) => downloadName(img, i));
  zip.file("report.md", bugMarkdown(r, new URL(req.url).origin, undefined, names));
  for (const [i, img] of r.images.entries()) {
    const f = imageFile(user, id, img.id);
    if (f) zip.file(names[i], await fs.promises.readFile(f.file));
  }
  const buf = await zip.generateAsync({ type: "uint8array", compression: "STORE" });
  const name = `bug-${id}.zip`;
  return new Response(buf as BodyInit, {
    headers: {
      "content-type": "application/zip",
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
      "content-disposition": `attachment; filename="${name}"`,
    },
  });
});
