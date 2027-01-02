import { appUrl, handle } from "../../../../../server/authstore";
import { siteFile } from "../../../../../server/codesite";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Tệp của trang đang xem trước. Khung xem không gửi cookie: quyền nằm trong mã ký ở đoạn đầu của đường dẫn.
export const GET = handle(async (req) => {
  const u = new URL(req.url), ch = u.searchParams.get("sx") ?? "";
  return siteFile(u.pathname, /^[\w-]{8,40}$/.test(ch) ? ch : "", u.searchParams.get("l") === "en" ? "en" : "vi",
    appUrl(req));
});
