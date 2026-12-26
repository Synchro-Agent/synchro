// Dựng "phần tử người dùng chỉ vào" từ cây của mã nguồn, để thử phần ghi mà không cần trình duyệt. Chữ, lớp, phần tử
// bọc ngoài đọc như trang hiện ra; bài thử trong tests/ui so chính những thứ này với DOM thật của trình duyệt.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export const PROJECTS = path.join(process.cwd(), "tests/fixtures/visualedit");
/** Mọi tệp của một dự án mẫu: [{ path, text }]. */
export function project(name) {
  const root = path.join(PROJECTS, name), out = [];
  const walk = (d) => { for (const n of readdirSync(d)) {
    const p = path.join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else out.push({ path: path.relative(root, p), text: readFileSync(p, "utf8") });
  } };
  walk(root);
  return out;
}
/** Kho tệp trong bộ nhớ, theo đúng giao ước ghi có dấu của nội dung cũ. */
export function memory(files, more = {}) {
  const at = new Map(files.map((f) => [f.path, f.text])), log = [];
  const hash = (s) => `h${s.length}:${[...s].reduce((n, c) => (n * 31 + c.codePointAt(0)) | 0, 7)}`;
  return { at, log, store: {
    load: async () => ({ files: [...at].map(([p, text]) => ({ path: p, text })), ...more }),
    read: async (p) => (at.has(p) ? { text: at.get(p), hash: hash(at.get(p)) } : null),
    write: async (p, text, base) => {
      if (hash(at.get(p)) !== base) return "moved";
      at.set(p, text); log.push(p);
      return { hash: hash(text) };
    },
  } };
}
/** V: các mô-đun của shared/visualedit. dom: phần khác với mã nguồn (chữ sinh lúc chạy, lớp thêm vào). */
export function picker(V) {
  const { source, tree, text } = V;
  const said = (src, e) => {
    const list = [...e.bits.map((b) => [b.from, text.read(src, b.from, b.to, b.lang, false)]),
      ...e.kids.map((k) => [k.at, said(src, k)])].sort((a, b) => a[0] - b[0]);
    return list.map((x) => x[1]).join("");
  };
  return (src, find, dom = {}) => {
    const t = source.treeOf(src), e = typeof find === "function" ? t.all.find((x) => find(x, said(src.text, x))) : find;
    if (!e) throw new Error("bài thử: không thấy phần tử");
    const kin = e.up?.kids ?? t.els, i = kin.indexOf(e), up = [];
    for (let u = e.up; u; u = u.up) if (/^[a-z]/.test(u.name) && !/^(html)$/.test(u.name))
      up.push({ tag: u.name, id: tree.lit(u, "id"), cls: tree.classes(u), nth: 0, of: 1 });
    const attrs = {};
    for (const k of ["src", "alt", "href"]) { const a = tree.attr(e, k); if (a?.value != null) attrs[k] = a.value; }
    const near = (k) => (k ? text.squash(said(src.text, k)).slice(0, 200) : "");
    return { tag: e.name.toLowerCase(), id: tree.lit(e, "id"), cls: tree.classes(e), at: e.at, same: 1,
      texts: tree.seen(src.text, e).map((b) => tree.bitText(src.text, b)), path: [], up, prev: near(kin[i - 1]),
      next: near(kin[i + 1]), nth: i, of: kin.length, attrs, css: {}, inline: {}, rect: { x: 0, y: 0, w: 1, h: 1 },
      html: "", url: "http://x/", vw: 1280, dark: false, ...dom };
  };
}
export const MODS = ["css", "color", "edit", "engine", "html", "jsx", "page", "protocol", "source", "tailwind", "text",
  "theme", "tree"].map((n) => `shared/visualedit/${n}`);
export const short = (all) => Object.fromEntries(MODS.map((m) => [m.split("/").pop(), all[m]]));
