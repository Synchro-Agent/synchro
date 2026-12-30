// Trang tĩnh của dự án (HTML, SVG, ảnh, PDF) xem thẳng từ thư mục, không cần máy chủ: synchro-site://<mã>/<đường dẫn>.
// Chỉ phân vùng của khung Xem trước hiểu địa chỉ này; mỗi thư mục một mã ngẫu nhiên, thư mục bị gỡ quyền là mã hết tác
// dụng ngay. Tệp bí mật, tệp ẩn và liên kết trỏ ra ngoài thư mục không được phục vụ.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { deckRuntime, isDeck } from "../../../shared/artdoc";
import { canShip, shipMime } from "../../../shared/shippack";
import { sum } from "../../../shared/visualedit/engine";
import { pageHtml } from "../../../shared/visualedit/page";
import { walker } from "../../../shared/visualedit/walk.mjs";
import { isSecretPath } from "../agent/fs/pathguard";
import { SITE } from "./scheme";

const MAX = 64 * 1048576, URL_RE = new RegExp(`^${SITE}://([a-f0-9]{24})/([^?#]*)`);
/** last: trang HTML vừa phục vụ, để dò các địa chỉ bắt đầu bằng "/". */
type Site = { chat: string; root: string; last: string; point: string };
export type SitePage = { chat: string; root: string; path: string };

const DECK_CSS = /<style>[\s\S]*?<\/style>/.exec(deckRuntime(null))?.[0] ?? "";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const none = (text: string, status = 404) =>
  new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

export class Sites {
  private open = new Map<string, Site>();
  /** at: nội dung một tệp ở một điểm khôi phục, null khi lúc đó chưa có. */
  constructor(private allowed: (chat: string, root: string) => boolean,
    private at: (chat: string, point: string, file: string) => Promise<Buffer | null>) {}

  /** point: xem như ở điểm khôi phục đó; trống là tệp đang có trên đĩa. */
  url(chat: string, root: string, rel: string, point = ""): string {
    let id = [...this.open].find(([, s]) => s.chat === chat && s.root === root && s.point === point)?.[0];
    if (!id) this.open.set(id = crypto.randomBytes(12).toString("hex"), { chat, root, last: rel, point });
    // Hình SVG đặt vào một trang trống để chọn và sửa được như HTML.
    return `${SITE}://${id}/${rel.split("/").map(encodeURIComponent).join("/")}${/\.svg$/i.test(rel) ? "?xem" : ""}`;
  }
  private site(url: string): { s: Site; raw: string } | null {
    const m = URL_RE.exec(url), s = m && this.open.get(m[1]);
    return s && this.allowed(s.chat, s.root) ? { s, raw: m[2] } : null;
  }
  /** Trang của dự án ở địa chỉ này; null khi là địa chỉ khác hay thư mục không còn được phép. */
  find(url: string): SitePage | null {
    const at = this.site(url);
    if (!at) return null;
    try {
      return { chat: at.s.chat, root: at.s.root, path: decodeURIComponent(at.raw) };
    } catch {
      return null; // địa chỉ mã hóa hỏng: coi như không có
    }
  }
  /** Địa chỉ bắt đầu bằng "/" của một trang trong thư mục con: dò từ thư mục của trang đó đi lên. */
  private list(p: string, from: string): string[] {
    const out = [p, `public/${p}`];
    for (let d = path.posix.dirname(from); d && d !== "."; d = path.posix.dirname(d))
      out.push(`${d}/${p}`, `${d}/public/${p}`);
    return out.filter((x) => !x.split("/").includes(".."));
  }
  /** Nội dung nguyên vẹn của một tệp khung này được phép mở; null khi không có, hay là tệp bí mật. */
  async raw(at: SitePage, rel: string): Promise<Buffer | null> {
    if (!this.allowed(at.chat, at.root)) return null;
    const got = walker(fs, path, at.root).first(this.list(rel, at.path).map((p) => p || "."));
    if (!got || !canShip(got.path) || got.size > MAX) return null;
    const real = await fs.promises.realpath(path.join(at.root, got.path));
    return isSecretPath(real) ? null : fs.promises.readFile(real);
  }
  async serve(url: string): Promise<Response> {
    const at = this.site(url), s = this.find(url);
    if (!at || !s) return none("Thư mục này không còn được mở.", 403);
    const list = this.list(s.path, at.s.last);
    if (at.s.point) for (const p of list) {
      const old = canShip(p) && !isSecretPath(p) ? await this.at(s.chat, at.s.point, p) : null;
      if (old) return this.send(at.s, p, old, url);
    }
    const got = walker(fs, path, s.root).first(list.map((p) => p || "."));
    if (!got || !canShip(got.path)) return none("Không có tệp này.");
    const real = await fs.promises.realpath(path.join(s.root, got.path));
    if (isSecretPath(real)) return none("Không có tệp này.");
    if (got.size > MAX) return none("Tệp quá lớn.", 413);
    // Địa chỉ thư mục: chuyển về địa chỉ thật để đường dẫn tương đối trong trang đúng chỗ.
    if (got.path !== s.path && [`${s.path}/index.html`, `${s.path}index.html`, `${s.path}.html`].includes(got.path))
      return new Response(null, { status: 302, headers: { location: this.url(s.chat, s.root, got.path, at.s.point) } });
    return this.send(at.s, got.path, await fs.promises.readFile(real), url);
  }
  private send(s: Site, file: string, data: Buffer, url: string): Response {
    const mime = shipMime(file);
    const send = (body: string | Uint8Array<ArrayBuffer>, type = mime) => new Response(body, { headers: {
      "cache-control": "no-store", "x-content-type-options": "nosniff",
      "content-type": /^text\/|javascript|json|xml/.test(type) ? `${type}; charset=utf-8` : type } });
    const svg = mime === "image/svg+xml" && url.endsWith("?xem");
    if (mime !== "text/html" && !svg) return send(new Uint8Array(data));
    s.last = file;
    const text = data.toString("utf8"), mark = `<meta name="sx-rev" content="${sum(text)}">`;
    if (!svg) {
      // Bộ slide: đánh dấu và đặt sẵn kiểu ẩn hiện, phần chạy do pick.ts thêm sau.
      const deck = isDeck({ type: "html", content: text }) ? `<meta name="sx-deck">${DECK_CSS}` : "";
      return send(pageHtml(text, { head: mark + deck, path: file }));
    }
    const pic = pageHtml(text.replace(/^\ufeff?\s*<\?xml[^>]*\?>/, (m) => " ".repeat(m.length)), { path: file });
    return send(`<!doctype html><html><head>${mark}<title>${esc(path.basename(file))}</title><style>body{margin:0;`
      + `min-height:100vh;display:grid;place-items:center}svg{max-width:100%;height:auto}</style></head><body>${pic}`
      + "</body></html>", "text/html");
  }
}
