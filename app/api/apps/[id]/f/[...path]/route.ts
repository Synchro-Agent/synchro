import { appUrl, clientIp, handle, limit } from "../../../../../../server/authstore";
import { hasFile, openRev, readFile } from "../../../../../../server/appfiles";
import { CDNS, V } from "../../../../../../shared/artdoc";
import { BASE_MARK, findFile, fixable, isTextMime } from "../../../../../../shared/shippack";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Tệp của trang người dùng đưa lên web. Đây là mã của người lạ đứng trên tên miền của Synchro, nên mọi câu trả lời đều
// tự nhốt mình: CSP sandbox không có allow-same-origin (gốc rỗng dù mở bằng cách nào), không gọi được API hay cookie,
// không đổi được trang mẹ, không gửi biểu mẫu. Mở thẳng thành trang thì đưa về trang có dòng báo ai làm và nút báo cáo.
// allow-forms: thiếu nó thì trình duyệt không phát cả sự kiện submit cho mã của trang; form-action 'none' vẫn chặn
// gửi đi.
const SANDBOX = "sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals"
  + " allow-downloads";
/** Như quy tắc của artifact (shared/artdoc.ts csp), thêm chính các tệp của trang này; không một máy chủ ngoài nào. */
const policy = (origin: string, own: string) => [SANDBOX, "default-src 'none'",
  `script-src 'unsafe-inline' 'unsafe-eval' blob: ${own} ${origin}${V} ${CDNS}`,
  `style-src 'unsafe-inline' ${own} https://fonts.googleapis.com ${CDNS}`,
  `font-src ${own} https://fonts.gstatic.com ${CDNS} data:`,
  `img-src ${own} data: blob:`, `media-src ${own} data: blob:`, `connect-src ${own} data: blob:`,
  "worker-src blob:", `manifest-src ${own}`, "form-action 'none'", `base-uri ${own}`,
  "frame-src 'none'", "frame-ancestors 'self'"].join("; ");
const bare = (status: number, more: Record<string, string> = {}) => new Response(status === 404 ? "Not found" : null, {
  status, headers: { "Cache-Control": "no-store", "Content-Type": "text/plain", "X-Robots-Tag": "noindex",
    "Access-Control-Allow-Origin": "*", "Content-Security-Policy": SANDBOX, ...more } });

export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string; path: string[] }> }) => {
  const { id, path } = await ctx.params;
  limit("app-file:" + clientIp(req), 3000, 60_000);
  const at = openRev(id, path[0] ?? "");
  if (!at) return bare(404);
  if (req.headers.get("sec-fetch-dest") === "document") return bare(302, { Location: `/apps/${id}` });
  const base = `/api/apps/${id}/f/${path[0]}`;
  if (path.length === 1) return bare(302, { Location: `${base}/${encodeURI(at.entry)}` });
  const hit = findFile((p) => hasFile(id, at.rev, p), at.entry, path.slice(1).map(encodeURIComponent).join("/"));
  if (!hit) return bare(404);
  // Thư mục: địa chỉ phải có "/" ở cuối thì đường dẫn tương đối trong trang mới đúng, mà Next bỏ dấu đó. Trỏ thẳng vào
  // tệp index.html của thư mục, đường dẫn tương đối vẫn tính từ đúng thư mục.
  if ("go" in hit) return bare(302, { Location: `${base}/${encodeURI(hit.go)}index.html` });
  const f = readFile(id, at.rev, hit.p);
  if (!f) return bare(404);
  const headers: Record<string, string> = {
    "Content-Type": isTextMime(f.mime) ? `${f.mime}; charset=utf-8` : f.mime,
    "Content-Security-Policy": policy(appUrl(req), `${appUrl(req)}${base}/`),
    "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "cross-origin", "Access-Control-Allow-Origin": "*",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), clipboard-read=()",
    // Đường dẫn có chữ ký đổi theo bản: trình duyệt giữ được, nhưng ngắn, để gỡ trang là hết.
    "Cache-Control": "private, max-age=300", ETag: `"${f.sha.slice(0, 32)}"`,
  };
  if (f.mime === "application/octet-stream") headers["Content-Disposition"] = "attachment";
  if (req.headers.get("if-none-match") === headers.ETag) return new Response(null, { status: 304, headers });
  if (fixable(hit.p)) return new Response(f.body.toString("utf8").split(BASE_MARK).join(base), { headers });
  // Safari chỉ phát video khi máy chủ trả từng khúc.
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  headers["Accept-Ranges"] = "bytes";
  if (r && (r[1] || r[2])) {
    const n = f.body.length, from = r[1] ? Number(r[1]) : Math.max(0, n - Number(r[2]));
    const to = r[1] && r[2] ? Math.min(n - 1, Number(r[2])) : n - 1;
    if (from > to || from >= n) return bare(416, { "Content-Range": `bytes */${n}` });
    headers["Content-Range"] = `bytes ${from}-${to}/${n}`;
    return new Response(new Uint8Array(f.body.subarray(from, to + 1)), { status: 206, headers });
  }
  return new Response(new Uint8Array(f.body), { headers });
});
