// Giao thức app://local: phục vụ giao diện cục bộ đóng gói trong app (khay khung, tấm duyệt, màn hình chào…).
// Chỉ đăng ký trên phân vùng của view cục bộ, nên view web (phân vùng persist:synchro) không tải hay nhúng được trang
// nào ở đây.
import { protocol, type Session } from "electron";
import { readFile } from "node:fs/promises";
import { SITE } from "../preview/scheme";
import { extname, join, normalize, sep } from "node:path";

export const LOCAL_SCHEME = "app";
export const LOCAL_HOST = "local";
export const LOCAL_ORIGIN = `${LOCAL_SCHEME}://${LOCAL_HOST}`;
export const LOCAL_PARTITION = "persist:local";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".map": "application/json",
};

// Trang cục bộ chỉ chạy mã của chính nó: không script ngoài, không kết nối ra mạng (việc mạng làm ở tiến trình chính).
export const LOCAL_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "media-src 'self' blob:",
  "connect-src 'self'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/** Gọi trước app.whenReady: app:// là nguồn chuẩn, an toàn (có origin riêng, localStorage, fetch tới chính nó).
 *  synchro-site:// là trang tĩnh của dự án trong khung Xem trước (src/preview/site.ts), mỗi thư mục một nguồn riêng. */
export function registerLocalScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: LOCAL_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } },
    { scheme: SITE, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  ]);
}

/**
 * Đường dẫn tệp cho một URL app://local/…, hoặc null nếu URL ra ngoài thư mục giao diện. Thư mục kết thúc bằng / thì
 * lấy index.html. Chặn ../, %2e%2e, đường dẫn tuyệt đối và ký tự NUL.
 */
export function localPath(raw: string, root: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== `${LOCAL_SCHEME}:` || u.host !== LOCAL_HOST) return null;
  let rel: string;
  try {
    rel = decodeURIComponent(u.pathname);
  } catch {
    return null;
  }
  if (rel.includes("\0") || rel.includes("\\")) return null;
  if (rel.endsWith("/")) rel += "index.html";
  const base = normalize(root.endsWith(sep) ? root : root + sep);
  const full = normalize(join(base, rel));
  if (!full.startsWith(base)) return null;
  return full;
}

export function serveLocal(ses: Session, root: string): void {
  ses.protocol.handle(LOCAL_SCHEME, async (req) => {
    const file = localPath(req.url, root);
    if (!file) return new Response("Not found", { status: 404 });
    try {
      const body = await readFile(file);
      const headers: Record<string, string> = {
        "content-type": MIME[extname(file)] ?? "application/octet-stream",
        "x-content-type-options": "nosniff",
      };
      if (extname(file) === ".html") headers["content-security-policy"] = LOCAL_CSP;
      return new Response(body, { status: 200, headers });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.warn("[localproto] không đọc được", file, e);
      return new Response("Not found", { status: 404 });
    }
  });
}
