// Từ tệp nguồn thành trang đã sẵn sàng cho khung cô lập: quét bí mật, liệt kê địa chỉ bị chặn, chữa đường dẫn, chèn
// đoạn đầu trang. Thuần: nhận byte, trả byte. Máy chủ luôn chạy bước này trên đúng những byte nó lưu.
import {
  fixable, fixPaths, isTextMime, outsideOf, putHead, shipHead, shipMime, svgPage,
} from "./shippack";
import { envValues, inlineTexts, scanSecrets, type EnvValue, type SecretHit } from "./secretscan";
import type { ShipReader } from "./shipcollect";
import type { ShipLook } from "./shipwalk.cjs";

export type Hit = SecretHit & { file: string };
export type Prepared = {
  files: { p: string; mime: string; body: Uint8Array }[];
  entry: string; hits: Hit[]; outside: string[]; title: string; pages: number;
};
const dec = new TextDecoder(), enc = new TextEncoder();
/** Chữ trong tệp: UTF-16 có dấu đầu tệp cũng đọc được, để khóa không trốn trong đó. */
export function textOf(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  return dec.decode(b);
}
/** Tệp nên đọc như chữ: theo loại, hoặc loại lạ mà không có byte 0 ở đầu. */
export const readsAsText = (p: string, b: Uint8Array) => isTextMime(shipMime(p))
  || (shipMime(p) === "application/octet-stream" && !b.subarray(0, 4000).includes(0));

const ORDER = { block: 0, tick: 1, hint: 2 };
// Tệp lạ không phải chữ (cơ sở dữ liệu đổi đuôi, wasm, gói nén dở): người xem trang vẫn tải về được nguyên tệp.
const packed = (p: string) => /^application\/(?:octet-stream|wasm)$/.test(shipMime(p));
/** Mọi chỗ có khóa trong một tệp: chữ của nó, chữ nhúng dạng base64, và chuỗi khóa nằm trong tệp không phải chữ. */
function scanFile(src: string, body: Uint8Array, env: EnvValue[]): SecretHit[] {
  if (!readsAsText(src, body)) {
    return packed(src) ? scanSecrets(textOf(body), env).filter((h) => h.level === "block") : [];
  }
  const text = textOf(body), hits = scanSecrets(text, env);
  for (const x of inlineTexts(text)) for (const h of scanSecrets(x.text, env)) {
    const known = hits.some((o) => o.what === h.what && o.mask === h.mask);
    if (h.level !== "hint" && !known) hits.push({ ...h, line: x.line });
  }
  return hits;
}
/** Quét mọi tệp. Cùng một khóa ở nhiều tệp vẫn báo từng tệp (mỗi tệp phải sửa), lời nhắc thì tối đa mười. */
export function scanFiles(files: { src: string; body: Uint8Array }[], env: EnvValue[]): Hit[] {
  const hits: Hit[] = [];
  for (const f of files) {
    for (const h of scanFile(f.src, f.body, env)) hits.push({ ...h, file: f.src });
  }
  let hints = 0;
  return hits.filter((h) => h.level !== "hint" || ++hints <= 10).sort((a, b) => ORDER[a.level] - ORDER[b.level]);
}

const unent = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"")
  .replace(/&#0?39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
/** swap: đổi địa chỉ ảnh ngoài thành ảnh đã lưu cùng trang (máy chủ tải trước). */
export function prepare(
  src: { src: string; p: string; body: Uint8Array }[], entryIn: string, env: EnvValue[],
  swap: (text: string) => string = (t) => t,
): Prepared {
  const hits = scanFiles(src, env);
  const all = src.map((f) => f.p), out = new Set<string>();
  const html = src.filter((f) => shipMime(f.p) === "text/html");
  // Trang tĩnh do khung dựng ra (Next, Nuxt, SvelteKit): bấm liên kết là tải trang, không qua bộ định tuyến của khung.
  const multi = html.length > 1 && all.some((p) => /^(?:_next|_nuxt|_app)\//.test(p));
  const head = shipHead(multi);
  let entry = entryIn, title = "";
  const files = src.map((f) => {
    const mime = shipMime(f.p);
    if (!fixable(f.p)) return { p: f.p, mime, body: f.body };
    const text = swap(textOf(f.body));
    for (const h of outsideOf(f.p, text)) out.add(h);
    let body = fixPaths(f.p, text, all);
    if (mime === "text/html") {
      if (f.p === entryIn) title = unent(/<title[^>]*>([^<]{1,200})/i.exec(text)?.[1] ?? "");
      body = putHead(body, head);
    }
    return { p: f.p, mime, body: enc.encode(body) };
  });
  if (/\.svg$/i.test(entryIn)) {
    const f = src.find((x) => x.p === entryIn)!;
    entry = "index.html";
    files.push({ p: entry, mime: "text/html", body: enc.encode(putHead(svgPage(textOf(f.body)), head)) });
  }
  return { files, entry, hits, outside: [...out].sort().slice(0, 30), title, pages: Math.max(1, html.length) };
}
/** Giá trị trong các tệp .env của dự án, đọc ngay nơi dự án nằm, để tìm chúng trong thứ sắp công khai. */
export async function envOf(r: ShipReader, look: Pick<ShipLook, "env">): Promise<EnvValue[]> {
  const got = await r.read(look.env.map((p) => ({ p, s: 60_000 })));
  return [...got.values()].flatMap((b) => envValues(textOf(b)));
}
