// Gom tệp của thứ được chọn để đưa lên web: cả thư mục kết quả, hoặc một trang cùng đúng những tệp nó nhắc tới. Người
// đọc tệp (ShipReader) do nơi chạy đưa vào: workspace trên đám mây hay máy Mac. Chỉ liệt kê và băm; đọc nội dung công
// khai là bước sau, khi danh sách đã qua mọi giới hạn.
import { canShip, commonDir, isTextMime, refsOf, resolveRef, SHIP_LIMITS, shipMime, type ShipFile } from "./shippack";
import type { HashFile, WalkFile } from "./shipwalk.cjs";

export type ShipReader = {
  walk(dir: string): Promise<{ files: WalkFile[]; more: boolean }>;
  hash(paths: string[]): Promise<HashFile[]>;
  read(files: { p: string; s: number }[]): Promise<Map<string, Uint8Array>>;
};
/** src: đường trong dự án; p: đường trong trang đã đưa lên. */
export type ShipItem = ShipFile & { src: string };
export type Collected = { items: ShipItem[]; entry: string; left: string[] };

export class ShipError extends Error {}
const mb = (n: number) => `${(n / 1048576).toFixed(1).replace(".", ",")} MB`;
function fits(items: { p: string; s: number }[]) {
  const big = items.find((f) => f.s > SHIP_LIMITS.file);
  if (big) throw new ShipError(`Tệp ${big.p} nặng ${mb(big.s)}, mỗi tệp tối đa ${mb(SHIP_LIMITS.file)}.`);
  if (items.length > SHIP_LIMITS.files) {
    throw new ShipError(`Có ${items.length} tệp, mỗi trang tối đa ${SHIP_LIMITS.files} tệp.`);
  }
  const all = items.reduce((n, f) => n + f.s, 0);
  if (all > SHIP_LIMITS.bytes) throw new ShipError(`Cả trang nặng ${mb(all)}, tối đa ${mb(SHIP_LIMITS.bytes)}.`);
}

const dec = new TextDecoder();
/** Các tệp mà trang (và các tệp nó dùng) nhắc tới, tính từ trang đó. Chỉ nhận tệp có thật trong dự án. */
async function closure(r: ShipReader, page: string): Promise<{ paths: string[]; left: string[] }> {
  const { files } = await r.walk(".");
  const size = new Map(files.map((f) => [f.p, f.s]));
  if (!size.has(page)) throw new ShipError("Không còn tệp này trong dự án.");
  const dir = page.split("/").slice(0, -1).join("/");
  const found = new Set([page]), left = new Set<string>();
  let next = [page];
  for (let round = 0; next.length && round < 8; round++) {
    const text = next.filter((p) => isTextMime(shipMime(p)) && (size.get(p) ?? 0) <= SHIP_LIMITS.file);
    const got = await r.read(text.map((p) => ({ p, s: size.get(p)! })));
    next = [];
    for (const [p, body] of got) {
      for (const ref of refsOf(dec.decode(body))) {
        // "/style.css": tính theo thư mục của trang, không có thì theo gốc dự án.
        const hit = [resolveRef(p, ref, dir), resolveRef(page, ref, dir), 
          ref.startsWith("/") ? resolveRef(p, ref) : null].find((x): x is string => !!x && size.has(x));
        if (!hit || found.has(hit)) continue;
        if (!canShip(hit)) { left.add(hit); continue; }
        found.add(hit);
        next.push(hit);
        if (found.size > SHIP_LIMITS.files) throw new ShipError(`Trang dùng hơn ${SHIP_LIMITS.files} tệp.`);
      }
    }
  }
  return { paths: [...found], left: [...left] };
}

/** choice: "d:<thư mục>" hoặc "p:<tệp>", đã được chọn từ danh sách máy chủ đưa ra. */
export async function collect(r: ShipReader, choice: string): Promise<Collected> {
  const at = choice.slice(2);
  if (choice.startsWith("d:")) {
    const w = await r.walk(at);
    if (w.more) throw new ShipError(`Thư mục có quá nhiều tệp, mỗi trang tối đa ${SHIP_LIMITS.files} tệp.`);
    const cut = at === "." ? 0 : at.length + 1;
    const all = w.files.map((f) => ({ src: f.p, p: f.p.slice(cut), s: f.s }));
    const ok = all.filter((f) => canShip(f.p));
    if (!ok.some((f) => f.p === "index.html")) throw new ShipError("Thư mục này không có index.html.");
    fits(ok);
    const left = all.filter((f) => !canShip(f.p)).map((f) => f.src);
    return { items: await hashed(r, ok), entry: "index.html", left };
  }
  if (!choice.startsWith("p:") || !canShip(at)) throw new ShipError("Lựa chọn không hợp lệ.");
  const c = await closure(r, at);
  const base = commonDir(at, c.paths), cut = base ? base.length + 1 : 0;
  const items = await hashed(r, c.paths.map((src) => ({ src, p: src.slice(cut), s: 0 })));
  fits(items);
  return { items, entry: at.slice(cut), left: c.left };
}
async function hashed(r: ShipReader, list: { src: string; p: string; s: number }[]): Promise<ShipItem[]> {
  const got = new Map((await r.hash(list.map((f) => f.src))).map((h) => [h.p, h]));
  return list.flatMap((f) => {
    const h = got.get(f.src);
    return h ? [{ src: f.src, p: f.p, s: h.s, h: h.h }] : [];
  });
}
