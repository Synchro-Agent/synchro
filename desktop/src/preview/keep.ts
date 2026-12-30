// Nút "Lưu thành artifact": đọc trang đang xem cùng CSS, JS, hình nó dùng rồi gửi vào phiên Levitate, trang web nhúng
// chúng thành một tệp rồi lưu. Chỉ gửi những tệp khung này vốn được phép mở (Sites.raw).
import type { ComposeRequest } from "../../../shared/desktop/webapi";
import { shipMime } from "../../../shared/shippack";
import { parseHtml } from "../../../shared/visualedit/html";
import { attr, each } from "../../../shared/visualedit/tree";
import type { SitePage, Sites } from "./site";

// Artifact tối đa 400 KB: đọc quá mức này chỉ tốn công.
const MAX = 600_000;
const USES: Record<string, string> = { link: "href", script: "src", img: "src" };

/** Tệp trong thư mục mà trang nhúng vào, đường dẫn tính từ gốc thư mục. */
export function linked(html: string, page: string): string[] {
  const out = new Set<string>();
  each(parseHtml(html).els, (e) => {
    const tag = e.name.toLowerCase(), v = tag in USES ? attr(e, USES[tag])?.value : "";
    if (!v || /^(?:[a-z][\w+.-]*:|\/\/|#)/i.test(v)) return;
    if (tag === "link" && !/\bstylesheet\b/i.test(attr(e, "rel")?.value ?? "")) return;
    try {
      out.add(decodeURIComponent(new URL(v, `http://x/${page}`).pathname).slice(1));
    } catch (err) {
      // Địa chỉ mã hóa hỏng thì trình duyệt cũng không tải được.
      console.warn("[preview] bỏ qua địa chỉ", v, (err as Error).message);
    }
  });
  return [...out];
}

export async function keepRequest(sites: Sites, at: SitePage): Promise<ComposeRequest> {
  const page = await sites.raw(at, at.path);
  if (!page) throw new Error("Không có tệp này.");
  if (page.length > MAX) throw new Error("Tệp quá lớn để thành artifact (tối đa 400 KB).");
  const text = page.toString("utf8"), files: ComposeRequest["files"] = [];
  let size = page.length;
  for (const p of /\.html?$/i.test(at.path) ? linked(text, at.path) : []) {
    const b = await sites.raw(at, p);
    // Thiếu hay quá lớn: trang web báo tên tệp không nhúng được cho người dùng.
    if (!b || size + b.length > MAX) continue;
    size += b.length;
    files.push({ name: p, mime: shipMime(p), size: b.length, bytes: new Uint8Array(b).buffer });
  }
  return { text: "", files, folder: null, send: false, chat: at.chat, keep: { path: at.path, text } };
}
