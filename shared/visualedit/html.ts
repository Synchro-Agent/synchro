// Đọc HTML, SVG, Vue, Svelte thành cây phần tử có vị trí ký tự. Thẻ đóng được phép thiếu theo chuẩn HTML (li, p, td…)
// thì phần tử kết thúc ở chỗ trình duyệt kết thúc nó.
import { read } from "./text";
import type { Attr, El } from "./tree";

export const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param",
  "source", "track", "wbr", "keygen"]);
const RAW = new Set(["script", "style", "textarea", "title", "xmp", "noscript"]);
const BLOCK = "address article aside blockquote details div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6"
  + " header hr main menu nav ol p pre section table ul";
// Thẻ mở bên trái tự đóng phần tử đang mở bên phải.
const SHUTS: Record<string, string[]> = { li: ["li"], dt: ["dt", "dd"], dd: ["dt", "dd"], tr: ["tr", "td", "th"],
  td: ["td", "th"], th: ["td", "th"], tbody: ["thead", "tbody", "tr", "td", "th"], option: ["option"],
  tfoot: ["thead", "tbody", "tr", "td", "th"], optgroup: ["option", "optgroup"] };
for (const b of BLOCK.split(" ")) (SHUTS[b] ??= []).push("p");
// Gặp một trong các thẻ này thì thôi tìm lên: phần tử cùng tên ở ngoài không bị đóng.
const WALL = new Set(["table", "ul", "ol", "dl", "select", "template", "button", "body", "html"]);
const OPEN = /<([A-Za-z][^\s/>]*)/y;
const CLOSE = /<\/([A-Za-z][^\s>]*)[^>]*>/y;
const NAME = /[^\s=>/]+/y;
const SPACE = /\s/;

export type Kind = "html" | "vue" | "svelte";
export const kindOf = (path: string): Kind | null => (/\.vue$/i.test(path) ? "vue" : /\.svelte$/i.test(path) ? "svelte"
  : /\.(html?|xhtml|svg)$/i.test(path) ? "html" : null);
export type Html = { els: El[]; css: { from: number; to: number }[]; js: { from: number; to: number }[] };

export function parseHtml(src: string, kind: Kind = "html"): Html {
  const top: El[] = [], stack: El[] = [], css: Html["css"] = [], js: Html["js"] = [];
  const n = src.length;
  let i = 0, blocks = 0;
  const cur = () => stack.at(-1);
  // {…} trong chữ là mã của Svelte, {{…}} là mã của Vue.
  const mark = kind === "svelte" ? "{" : kind === "vue" ? "{{" : "";
  const chars = (from: number, to: number) => {
    const e = cur();
    if (!e || from >= to) return;
    let at = from;
    while (mark) {
      const a = src.indexOf(mark, at);
      if (a === -1 || a >= to) break;
      const b = src.indexOf(mark === "{" ? "}" : "}}", a);
      if (b === -1 || b >= to) break;
      if (a > at) e.bits.push({ from: at, to: a, lang: "html", q: "" });
      e.code = true;
      at = b + mark.length;
    }
    if (at < to) e.bits.push({ from: at, to, lang: "html", q: "" });
  };
  const count = (from: number, to: number) => {
    if (kind !== "svelte") return;
    for (const m of src.slice(from, to).matchAll(/\{([#/])each\b/g)) blocks += m[1] === "#" ? 1 : -1;
  };
  const shut = (e: El, at: number, end: number) => { e.shut = at; e.end = end; };
  const drop = (k: number, at: number) => { while (stack.length > k) shut(stack.pop()!, at, at); };
  while (i < n) {
    let lt = src.indexOf("<", i);
    if (lt === -1) lt = n;
    // "<" đứng một mình là chữ thường.
    while (lt < n && !/[A-Za-z/!?]/.test(src[lt + 1] ?? "")) { const k = src.indexOf("<", lt + 1); lt = k === -1 ? n
      : k; }
    chars(i, lt); count(i, lt);
    if (lt >= n) break;
    i = lt;
    if (src.startsWith("<!--", i)) { const e = src.indexOf("-->", i + 4); i = e === -1 ? n : e + 3; continue; }
    if (src.startsWith("<![CDATA[", i)) { const e = src.indexOf("]]>", i); i = e === -1 ? n : e + 3; continue; }
    if (/[!?]/.test(src[i + 1])) { const e = src.indexOf(">", i); i = e === -1 ? n : e + 1; continue; }
    if (src[i + 1] === "/") {
      CLOSE.lastIndex = i;
      const m = CLOSE.exec(src);
      if (!m) { const e = src.indexOf(">", i); i = e === -1 ? n : e + 1; continue; }
      const name = m[1].toLowerCase();
      const k = stack.map((e) => e.name.toLowerCase()).lastIndexOf(name);
      if (k !== -1) { drop(k + 1, i); shut(stack.pop()!, i, i + m[0].length); }
      i += m[0].length;
      continue;
    }
    OPEN.lastIndex = i;
    const m = OPEN.exec(src);
    if (!m) { i++; continue; }
    const low = m[1].toLowerCase(), at = i;
    const got = attrsAt(src, i + m[0].length, kind);
    if (!got) break;
    const kills = kind === "html" ? SHUTS[low] : undefined;
    if (kills) {
      for (let k = stack.length - 1; k >= 0 && !WALL.has(stack[k].name.toLowerCase()); k--)
        if (kills.includes(stack[k].name.toLowerCase())) drop(k, at);
    }
    const up = cur() ?? null;
    const e: El = { name: m[1], lang: "html", at, name1: at + m[0].length, open: got.end, shut: got.end, end: got.end,
      attrs: got.attrs, kids: [], bits: [], up, code: false,
      loop: !!up?.loop || blocks > 0 || got.attrs.some((a) => a.name === "v-for"),
      expr: got.attrs.some((a) => /^v-(?:if|else)/.test(a.name)) };
    (up ? up.kids : top).push(e);
    i = got.end;
    if (got.self || VOID.has(low)) continue;
    if (RAW.has(low)) {
      const re = new RegExp(`</${low}[\\s>]`, "ig");
      re.lastIndex = i;
      const end = re.exec(src)?.index ?? n;
      if (low === "style") css.push({ from: i, to: end });
      if (low === "script") js.push({ from: i, to: end });
      if (low === "title" || low === "textarea") e.bits.push({ from: i, to: end, lang: "html", q: "" });
      const gt = src.indexOf(">", end);
      i = end >= n || gt === -1 ? n : gt + 1;
      shut(e, end, i);
      continue;
    }
    stack.push(e);
  }
  drop(0, n);
  return { els: top, css, js };
}

/** Thuộc tính của thẻ mở, từ sau tên thẻ tới hết dấu ">". null: thẻ dở dang. */
function attrsAt(src: string, from: number, kind: Kind) {
  const attrs: Attr[] = [], n = src.length;
  let i = from, self = false;
  while (i < n) {
    while (i < n && SPACE.test(src[i])) i++;
    if (src[i] === ">") return { attrs, end: i + 1, self };
    if (src[i] === "/") { self = src[i + 1] === ">"; i++; continue; }
    // {...props} và {name} của Svelte.
    if (kind === "svelte" && src[i] === "{") {
      const e = src.indexOf("}", i);
      if (e === -1) return null;
      attrs.push({ name: "{}", at: i, end: e + 1, from: i, to: e + 1, q: "{", value: null });
      i = e + 1;
      continue;
    }
    NAME.lastIndex = i;
    const m = NAME.exec(src);
    if (!m) { i++; continue; }
    const at = i;
    i += m[0].length;
    let j = i;
    while (j < n && SPACE.test(src[j])) j++;
    if (src[j] !== "=") { attrs.push({ name: m[0], at, end: i, from: i, to: i, q: "", value: "" }); continue; }
    j++;
    while (j < n && SPACE.test(src[j])) j++;
    const q = src[j];
    if (q === "\"" || q === "'") {
      const e = src.indexOf(q, j + 1);
      if (e === -1) return null;
      const live = /^(?:v-|:|@|bind:|on:|class:)/.test(m[0]) || (kind === "svelte" && src.slice(j, e).includes("{"));
      attrs.push({ name: m[0], at, end: e + 1, from: j + 1, to: e, q,
        value: live ? null : read(src, j + 1, e, "attr", false) });
      i = e + 1;
      continue;
    }
    if (kind === "svelte" && q === "{") {
      const e = src.indexOf("}", j);
      if (e === -1) return null;
      attrs.push({ name: m[0], at, end: e + 1, from: j, to: e + 1, q: "{", value: null });
      i = e + 1;
      continue;
    }
    let e = j;
    while (e < n && !/[\s>]/.test(src[e])) e++;
    attrs.push({ name: m[0], at, end: e, from: j, to: e, q: "", value: read(src, j, e, "attr", false) });
    i = e;
  }
  return null;
}
