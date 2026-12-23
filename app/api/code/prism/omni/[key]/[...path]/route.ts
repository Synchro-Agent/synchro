// SPDX-License-Identifier: GPL-3.0-only
// Route cùng origin trước cổng xem tệp Omni của Obsidian Prism (omni-server.mjs, chạy nguyên trong daemon của tài
// khoản, nghe ở cổng loopback của máy chủ). Trên PC trang mở thẳng http://127.0.0.1:<cổng>; trang web không tới được
// cổng đó, nên địa chỉ omni-server báo cho trang là /api/code/prism/omni/<khóa> và mọi yêu cầu GET / HEAD được chuyển
// nguyên (đường dẫn, tham số, Range) tới nó; trạng thái, header và thân trả về cũng là của nó.
//
// Ai đọc được gì:
//   - <khóa> là chuỗi ngẫu nhiên của một thể hiện daemon, và omni-server tự kiểm token (hay mã sandbox) của nó;
//   - mọi lối trừ /sandbox/ còn cần phiên đăng nhập của đúng chủ daemon. /sandbox/ phục vụ trang HTML của người dùng
//     trong khung sandbox (origin rỗng, không gửi cookie), nên chỉ dựa vào khóa và mã sandbox như trên PC;
//   - tệp nào đọc được do server/prismtransport.ts quyết: chỉ thư mục của phiên đang mở.
// Trên PC nội dung tệp nằm ở origin riêng (cổng loopback). Ở đây nó chung origin với Synchro, nên mọi tệp trả về mà
// upstream không tự khóa đều mang thêm CSP sandbox: mở thẳng địa chỉ đó trong một thẻ thì tệp không chạy được gì với
// quyền của trang. PDF là ngoại lệ, vì trình xem PDF của trình duyệt không mở trong sandbox và PDF không chạy mã trang.
import { AuthError, handle } from "../../../../../../../server/authstore";
import { omniHost } from "../../../../../../../server/prismtransport";
import { codeUser } from "../../../../../../../server/prismroute";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KEY = /^[A-Za-z0-9_-]{16,40}$/;
const PREFIX = "/api/code/prism/omni/";
// Chỉ các header omni-server đặt và trình duyệt cần; header nối chặng thì không chuyển.
const PASS = ["content-type", "content-length", "content-range", "accept-ranges", "referrer-policy", "vary",
  "access-control-allow-origin", "access-control-expose-headers", "x-content-type-options",
  "content-security-policy"];

const proxy = async (req: Request, ctx: { params: Promise<{ key: string }> }) => {
  const { key } = await ctx.params;
  const u = new URL(req.url);
  // Phần sau khóa giữ nguyên mã hóa: omni-server tự giải mã từng đoạn và chặn ".." trong sandbox.
  const path = u.pathname.slice(PREFIX.length + key.length);
  if (!KEY.test(key) || !u.pathname.startsWith(PREFIX + key + "/")) throw new AuthError("Không tìm thấy.", 404);
  // Không cho trình duyệt đăng ký một tệp trong workspace làm service worker của Synchro.
  if (req.headers.get("service-worker")) throw new AuthError("Không tìm thấy.", 404);
  const sandbox = path.startsWith("/sandbox/");
  const user = sandbox ? null : codeUser(req);
  const host = await omniHost(key);
  if (!host || (user && host.uid !== user.id)) throw new AuthError("Không tìm thấy.", 404);
  if (!host.port) throw new AuthError("Cổng xem tệp chưa chạy. Mở lại tệp để thử lại.", 502);
  const headers: Record<string, string> = {};
  const range = req.headers.get("range");
  if (range) headers.range = range;
  if (sandbox && req.headers.get("origin") === "null") headers.origin = "null";
  let r: Response;
  try {
    r = await fetch(`http://127.0.0.1:${host.port}${path}${u.search}`, { method: req.method, headers,
      redirect: "manual", cache: "no-store", signal: req.signal });
  } catch (e) {
    if (req.signal.aborted) return new Response(null, { status: 499 });
    console.warn("[prism] cổng Omni không trả lời", (e as Error).message);
    throw new AuthError("Cổng xem tệp không trả lời.", 502);
  }
  const h = new Headers();
  for (const k of PASS) { const v = r.headers.get(k); if (v !== null) h.set(k, v); }
  // no-transform: nén giữa đường làm hỏng Content-Length / Range mà trình phát video cần.
  h.set("cache-control", `${r.headers.get("cache-control") ?? "no-store"}, no-transform`);
  const type = h.get("content-type") ?? "";
  const file = sandbox || path === "/stream";
  if (file && !h.has("content-security-policy") && !type.startsWith("application/pdf")) {
    h.set("content-security-policy", "default-src 'none'; sandbox");
  }
  return new Response(r.body, { status: r.status, headers: h });
};
export const GET = handle(proxy);
export const HEAD = handle(proxy);
