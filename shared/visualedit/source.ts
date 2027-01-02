// Từ phần tử người dùng chỉ vào, tìm đúng chỗ của nó trong mã nguồn. Trang dựng thẳng từ tệp mang sẵn vị trí; trang do
// máy chủ dev dựng (React, Vue, Svelte) thì so thẻ, lớp, chữ, thuộc tính và các phần tử bọc ngoài. Chỉ nhận khi còn
// đúng một chỗ khớp: còn nghi ngờ thì để model làm, không đoán.
import { kindOf, parseHtml, type Html } from "./html";
import { parseJsx, type Str } from "./jsx";
import { squash, read } from "./text";
import { attr, bitText, classAttr, flat, lit, seen, words, type El } from "./tree";
import type { Pick, Project, Src, Why } from "./types";

export type Tree = { src: Src; els: El[]; all: El[]; css: Html["css"]; strs: Str[] };
const SCRIPT = /\.(?:[cm]?[jt]sx?|json)$/i;
const cache = new WeakMap<Src, Tree>();
/** Cây của một tệp; đọc một lần cho mỗi nội dung. */
export function treeOf(src: Src): Tree {
  const had = cache.get(src);
  if (had) return had;
  const kind = kindOf(src.path);
  let t: Tree = { src, els: [], all: [], css: [], strs: [] };
  if (kind) {
    const h = parseHtml(src.text, kind);
    const strs = h.js.flatMap(({ from, to }) => parseJsx(src.text.slice(from, to)).strs
      .map((s) => ({ ...s, from: s.from + from, to: s.to + from })));
    t = { src, els: h.els, all: flat(h.els), css: h.css, strs };
  } else if (SCRIPT.test(src.path)) {
    const j = parseJsx(src.text);
    t = { src, els: j.els, all: flat(j.els), css: [], strs: j.strs };
  } else if (/\.css$/i.test(src.path)) t.css = [{ from: 0, to: src.text.length }];
  cache.set(src, t);
  return t;
}

export type Spot = { tree: Tree; el: El };
// Phần tử của thư viện hiện ra thành thẻ nào. Phần tử khác viết hoa chỉ được nhận khi lớp của nó trùng hẳn.
const SHOWN: Record<string, string> = { Link: "a", NavLink: "a", Image: "img", NuxtLink: "a", RouterLink: "a",
  "router-link": "a", "nuxt-link": "a", NuxtImg: "img" };
const shown = (n: string) => SHOWN[n] ?? (/^(?:motion|m)\.\w+$/.test(n) ? n.split(".")[1] : n).toLowerCase();
const own = (n: string) => /^[a-z]/.test(n) && !n.includes(".") && !n.includes("-");
/** styles.card hay styles["card"]: tên lớp trong tệp .module.css. */
export function moduleClass(src: string, e: El): { from: string; name: string } | null {
  const a = classAttr(e);
  if (!a || a.value !== null) return null;
  const m = /^\s*([A-Za-z_$][\w$]*)(?:\.([\w$]+)|\[["']([^"']+)["']\])\s*$/.exec(src.slice(a.from, a.to));
  return m ? { from: m[1], name: m[2] ?? m[3] } : null;
}
/** Lớp trong mã so với lớp trên trang. 2: trùng hẳn. 1: có thể. 0: không phải. */
function sameClass(src: string, e: El, dom: string[]): number {
  const a = classAttr(e);
  if (!a) return e.attrs.some((x) => /^(?:\.\.\.|:class|v-bind:class|class:.+|\{\})$/.test(x.name))
    || dom.every((c) => /^(?:svelte-|css-|sc-)/.test(c)) ? 1 : 0;
  if (a.value === null) {
    const m = moduleClass(src, e);
    return m ? (dom.some((c) => c === m.name || new RegExp(`(?:^|_)${m.name}(?:_|$)`).test(c)) ? 2 : 0) : 1;
  }
  const w = words(a.value);
  if (!w.every((c) => dom.includes(c))) return 0;
  const extra = dom.filter((c) => !w.includes(c) && !/^svelte-/.test(c)).length;
  return !w.length ? (extra ? 0 : 1) : extra ? 1 : 2;
}
/** Chữ trong mã so với chữ trên trang. 2: trùng hẳn. 1: có phần sinh từ mã nên chưa biết. 0: khác. */
function sameText(src: string, e: El, texts: string[]): number {
  const mine = seen(src, e).map((b) => bitText(src, b)), dom = squash(texts.join(" "));
  if (!e.code) return squash(mine.join(" ")).replace(/ /g, "") === dom.replace(/ /g, "") ? (dom ? 2 : 1) : 0;
  let i = 0;
  for (const t of mine) { const k = dom.indexOf(t, i); if (k === -1) return 0; i = k + t.length; }
  return 1;
}
const bare = (u: string) => {
  // next/image đổi địa chỉ thành /_next/image?url=…: so bằng địa chỉ gốc.
  const m = /[?&]url=([^&]+)/.exec(u);
  return m && u.includes("/_next/image") ? decodeURIComponent(m[1]) : u;
};
function sameAttrs(e: El, p: Pick): number {
  let n = 0;
  for (const k of ["src", "href", "alt"] as const) {
    const a = attr(e, k), v = p.attrs[k];
    if (a && a.value !== null) { if (v === undefined || bare(v) !== a.value) return -1; if (a.value) n++; }
    else if (!a && v !== undefined && own(e.name) && !e.attrs.some((x) => x.name === "..."
      || x.name === `:${k}`)) return -1;
  }
  const id = attr(e, "id");
  if (id ? id.value !== null && id.value !== p.id : !!p.id && own(e.name) && !e.attrs.some((x) => x.name === "..."))
    return -1;
  return n + (id?.value ? 2 : 0);
}
/** Mọi phần tử bọc ngoài trong mã phải có mặt trên trang, đúng thứ tự. Trả số lớp khớp hẳn. */
function sameUp(src: string, e: El, p: Pick): number {
  let i = 0, n = 0;
  for (let u = e.up; u; u = u.up) {
    // Component và <template> của Vue không để lại thẻ nào trên trang.
    if (!own(u.name) || u.name === "template" || u.name === "slot") continue;
    const at = p.up.findIndex((d, k) => k >= i && d.tag === u!.name.toLowerCase() && sameClass(src, u!, d.cls) > 0);
    if (at === -1) return p.up.length >= 40 || /^(?:html|body)$/i.test(u.name) ? n : -1;
    if (sameClass(src, u, p.up[at].cls) === 2) n++;
    i = at + 1;
  }
  return n;
}
const allText = (src: string, e: El): string | null => {
  if (e.code || e.kids.some((k) => allText(src, k) === null)) return null;
  const at = [...e.bits.map((b) => ({ at: b.from, t: read(src, b.from, b.to, b.lang, false) })),
    ...e.kids.map((k) => ({ at: k.at, t: allText(src, k) ?? "" }))].sort((a, b) => a.at - b.at);
  return at.map((x) => x.t).join("");
};
/** Anh em liền kề có khớp không: phân biệt hai thẻ giống hệt nhau ở hai chỗ. */
function sameKin(t: Tree, e: El, p: Pick): boolean {
  const kin = e.up?.kids ?? t.els, i = kin.indexOf(e);
  if (e.loop || kin.some((k) => k.expr || k.loop)) return true;
  const said = (k?: El) => { const s = k && allText(t.src.text, k); return s === null ? null : squash(s ?? ""); };
  const flat = (s: string) => s.replace(/\s/g, "").slice(0, 120);
  const [a, b] = [said(kin[i - 1]), said(kin[i + 1])];
  return (a === null || flat(a) === flat(p.prev)) && (b === null || flat(b) === flat(p.next));
}

export function locate(pr: Project, p: Pick): Spot | { ask: Why } {
  const page = pr.page ? pr.files.find((f) => f.path === pr.page) : undefined;
  if (page && p.at !== null) {
    const t = treeOf(page), el = t.all.find((e) => e.at === p.at);
    if (!el || shown(el.name) !== p.tag.toLowerCase()) return { ask: "gone" };
    // Một thẻ trong tệp mà nhiều phần tử trên trang: script nhân bản nó. Với React đó là danh sách, vẫn là một chỗ.
    return p.same > 1 && el.lang === "html" ? { ask: "loop" } : { tree: t, el };
  }
  const found: (Spot & { n: number; sure: boolean })[] = [];
  let maybe = false;
  for (const f of page ? [page] : pr.files) {
    const t = treeOf(f);
    for (const el of t.all) {
      const cls = sameClass(f.text, el, p.cls), txt = sameText(f.text, el, p.texts);
      const named = shown(el.name) === p.tag.toLowerCase();
      if (!cls || !txt || (!named && (own(el.name) || cls < 2))) continue;
      const a = sameAttrs(el, p), up = a < 0 ? -1 : sameUp(f.text, el, p);
      if (up < 0) continue;
      const n = (cls === 2 ? 4 : 0) + (txt === 2 ? 4 : 0) + a * 3 + Math.min(up, 6) + (named ? 1 : 0);
      const sure = cls === 2 || txt === 2 || a > 0 || up > 0;
      if (sure) found.push({ tree: t, el, n, sure }); else maybe = true;
    }
  }
  if (!found.length) return { ask: page || !maybe ? "gone" : "code" };
  let list = found;
  if (list.length > 1) list = list.filter((s) => sameKin(s.tree, s.el, p));
  if (list.length > 1) {
    // Bằng chứng mạnh hơn hẳn (trùng cả lớp lẫn chữ) thắng chỗ chỉ khớp một nửa.
    const top = Math.max(...list.map((s) => s.n));
    list = list.filter((s) => s.n === top);
  }
  // Chưa đọc hết dự án thì "chỉ có một chỗ" là chưa chắc.
  if (list.length !== 1 || pr.more) return { ask: pr.more ? "big" : "many" };
  return { tree: list[0].tree, el: list[0].el };
}

/** Phần tử trên trang viết lại thành cây, để so với bộ chọn CSS. Anh em không có mặt nên bộ chọn dùng + ~ không
 *  khớp. */
export function chain(p: Pick): El {
  const at = { from: 0, to: 0, at: 0, end: 0, q: "" };
  const make = (tag: string, id: string, cls: string[], up: El | null): El => ({ name: tag, lang: "html", at: 0,
    name1: 0, open: 0, shut: 0, end: 0, kids: [], bits: [], up, code: false, loop: false, expr: false,
    attrs: [{ ...at, name: "class", value: cls.join(" ") }, ...(id ? [{ ...at, name: "id", value: id }] : [])] });
  let up: El | null = make("html", "", [], null);
  if (!p.up.some((u) => u.tag === "body")) up = make("body", "", [], up);
  for (const u of [...p.up].reverse()) up = make(u.tag, u.id, u.cls, up);
  return make(p.tag, p.id, p.cls, up);
}
/** Dự án có dịch lớp Tailwind mới không. Trang dựng thẳng từ tệp thì chỉ khi chính trang nạp bộ dịch. */
export function tailwind(pr: Project): boolean {
  const page = pr.page ? pr.files.find((f) => f.path === pr.page) : undefined;
  if (page) return /cdn\.tailwindcss\.com|@tailwindcss\/browser|tailwind-browser/.test(page.text)
    || /\.[jt]sx$/i.test(page.path);
  return pr.files.some((f) => (/\.css$/i.test(f.path) ? /@tailwind\s|@import\s+["']tailwindcss/.test(f.text)
    : /(?:^|\/)package\.json$/.test(f.path) ? /"tailwindcss"\s*:/.test(f.text)
    : /(?:^|\/)tailwind\.config\.\w+$/.test(f.path) || /cdn\.tailwindcss\.com/.test(f.text)));
}
export { lit };
