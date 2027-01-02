// Dựng bản HTML để xem từ tệp nguồn: đóng vị trí ký tự lên từng thẻ (data-sx-at) để bấm vào phần tử là biết ngay nó nằm
// ở đâu, đặt bộ chỉ phần tử làm script đầu tiên, và đổi địa chỉ bắt đầu bằng "/" về gốc của thư mục đang xem.
// Tệp nguồn không bao giờ bị ghi từ bản này.
import { kindOf, parseHtml } from "./html";
import { sum } from "./engine";
import { frameBoot, pagePicker } from "./picker.mjs";
import { splice } from "./text";
import { each } from "./tree";
import { type Edit, type Pick, STYLE_PROPS } from "./types";

export const AT = "data-sx-at";
const PLAIN = new Set(["html", "head", "meta", "link", "base", "script", "style", "title", "noscript"]);
const URLS = new Set(["src", "href", "poster", "action", "data", "xlink:href"]);

/** Script của bộ chỉ phần tử cho khung mang mã kênh ch, dựng từ nội dung src. lib: thư viện chụp ảnh phần tử. */
export const pickerScript = (ch: string, src: string, lib: string) => `<script>(${String(frameBoot)})(${
  String(pagePicker)},${JSON.stringify({ ch, rev: sum(src), props: STYLE_PROPS, lib })})</script>`;

/** head: đoạn chèn ngay trước mọi script của trang. root: thay cho "/" ở đầu địa chỉ ("" thì để nguyên). */
export function pageHtml(src: string, o: { head?: string; root?: string; path?: string } = {}): string {
  const t = parseHtml(src, kindOf(o.path ?? "") ?? "html"), edits: Edit[] = [], path = "";
  let first = -1, body = -1;
  each(t.els, (e) => {
    const n = e.name.toLowerCase();
    if (n === "head") first = e.open;
    else if (n === "html" && body < 0) body = e.open;
    if (!PLAIN.has(n)) edits.push({ path, from: e.name1, to: e.name1, text: ` ${AT}="${e.at}"` });
    if (o.root) for (const a of e.attrs) {
      const k = a.name.toLowerCase();
      if (!a.value) continue;
      if (URLS.has(k) && /^\/(?!\/)/.test(a.value)) edits.push({ path, from: a.from, to: a.from + 1, text: o.root });
      else if (/^(?:srcset|imagesrcset)$/.test(k)) for (const m of src.slice(a.from,
        a.to).matchAll(/(^|,)(\s*)\/(?!\/)/g)) {
        const at = a.from + m.index + m[0].length - 1;
        edits.push({ path, from: at, to: at + 1, text: o.root });
      } else if (k === "style") edits.push(...urls(src, a.from, a.to, o.root));
    }
  });
  if (o.root) for (const c of t.css) edits.push(...urls(src, c.from, c.to, o.root));
  if (o.head) {
    // Trang không có <head>: đặt sau <!doctype>, trình duyệt tự đưa vào head.
    const at = first >= 0 ? first : body >= 0 ? body
      : /^\s*(?:<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i.exec(src)?.[0].length ?? 0;
    edits.push({ path, from: at, to: at, text: o.head });
  }
  return splice(src, edits);
}
/** Phần tử đọc từ bản đã đổi gốc: trả địa chỉ về đúng chữ trong tệp, để người dùng, nơi ghi và model không thấy gốc
 *  tạm. */
export function unroot(p: Pick, root: string): Pick {
  const back = (s: string) => s.split(root).join("/");
  const all = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, back(v)])) as T;
  return { ...p, html: back(p.html), attrs: all(p.attrs), inline: all(p.inline) };
}
function urls(src: string, from: number, to: number, root: string): Edit[] {
  return [...src.slice(from, to).matchAll(/(?:url\(\s*["']?|@import\s+["'])\/(?!\/)/g)].map((m) => {
    const at = from + m.index + m[0].length - 1;
    return { path: "", from: at, to: at + 1, text: root };
  });
}
export const cssUrls = (src: string, root: string) => splice(src, urls(src, 0, src.length, root));
