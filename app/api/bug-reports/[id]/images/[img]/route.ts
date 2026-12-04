// Ảnh của một báo lỗi: chỉ chủ sở hữu và người gửi xem được. Ảnh đã được mã hóa lại khi nhận (PNG / JPEG / WebP,
// không SVG), vẫn gắn nosniff và CSP chặn mọi thứ để trình duyệt không bao giờ chạy nội dung từ đây.
// ?dl=1: tải về (Content-Disposition: attachment) thay vì xem.
import fs from "node:fs";
import { handle, requireUser } from "../../../../../../server/authstore";
import { downloadName, imageFile } from "../../../../../../server/bugreports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string; img: string }> };

export const GET = handle(async (req: Request, { params }: Ctx) => {
  const { user } = requireUser(req);
  const { id, img } = await params;
  const f = imageFile(user, id, img);
  if (!f) return Response.json({ error: "Không có ảnh này." }, { status: 404 });
  const dl = new URL(req.url).searchParams.get("dl") === "1";
  const name = downloadName(f.img);
  return new Response(new Uint8Array(await fs.promises.readFile(f.file)), {
    headers: {
      "content-type": f.img.mime,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      // Không giữ trong bộ nhớ đệm của trình duyệt: ảnh có thể chứa nội dung chat riêng; xóa báo lỗi, xóa tài khoản
      // hay đăng xuất trên máy dùng chung thì ảnh phải mất ngay, không còn hiện từ bộ nhớ đệm.
      "cache-control": "private, no-store",
      "content-disposition": `${dl ? "attachment" : "inline"}; filename="${name}"; `
        + `filename*=UTF-8''${encodeURIComponent(name)}`,
    },
  });
});
