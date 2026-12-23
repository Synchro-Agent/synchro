import fs from "node:fs";
import { Readable } from "node:stream";
import { handle } from "../../../../../server/authstore";
import { releaseFile } from "../../../../../server/releases";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ channel: string; file: string }> };

// Tệp phát hành của Synchro Desktop: trang /download (dmg) và cập nhật tự động trong app (latest-mac.yml, zip). Công
// khai, không cần đăng nhập. Có Range để trình duyệt tải tiếp được khi mạng đứt hay máy chủ vừa đổi bản: dmg hơn
// 100 MB.
async function serve(req: Request, ctx: Ctx, body: boolean): Promise<Response> {
  const { channel, file } = await ctx.params;
  const f = releaseFile(channel, file);
  if (!f) return Response.json({ error: "Chưa có bản phát hành này." }, { status: 404, headers: NO_STORE });
  const etag = `"${f.size.toString(16)}-${Math.round(f.mtime).toString(16)}"`;
  const headers: Record<string, string> = {
    "content-type": f.type,
    "cache-control": f.fixed ? "public, max-age=3600" : "no-cache",
    "accept-ranges": "bytes",
    etag,
    ...(f.fixed ? { "content-disposition": `attachment; filename="${f.name}"` } : {}),
  };
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });

  let start = 0;
  let end = f.size - 1;
  let status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  // If-Range khác etag: tệp đã đổi từ lần tải dở, trả lại từ đầu thay vì ghép hai nửa của hai tệp.
  const same = [null, etag].includes(req.headers.get("if-range"));
  if (m && (m[1] || m[2]) && same) {
    start = m[1] ? Number(m[1]) : Math.max(0, f.size - Number(m[2]));
    if (m[1] && m[2]) end = Math.min(Number(m[2]), end);
    if (start > end) {
      return new Response(null, { status: 416, headers: { "content-range": `bytes */${f.size}` } });
    }
    status = 206;
    headers["content-range"] = `bytes ${start}-${end}/${f.size}`;
  }
  headers["content-length"] = String(end - start + 1);
  if (!body || !f.size) return new Response(null, { status, headers });
  const stream = Readable.toWeb(fs.createReadStream(f.path, { start, end })) as ReadableStream<Uint8Array>;
  return new Response(stream, { status, headers });
}

const NO_STORE = { "cache-control": "no-store" };

export const GET = handle((req: Request, ctx: Ctx) => serve(req, ctx, true));
export const HEAD = handle((req: Request, ctx: Ctx) => serve(req, ctx, false));
