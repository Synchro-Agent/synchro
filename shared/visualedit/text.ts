// Chữ trong mã nguồn ↔ chữ trên màn hình. Mỗi ký tự nhìn thấy nhớ đoạn mã sinh ra nó (thực thể &amp;, \n, xuống dòng và
// thụt đầu dòng gộp thành một dấu cách), nên đổi một từ chỉ đụng đúng từ đó: xuống dòng, thực thể và lùi dòng ở phần
// còn lại giữ nguyên từng byte.
import type { Edit } from "./types";

export type Lang = "html" | "attr" | "jsx" | "jsxattr" | "js";
export type Unit = { c: string; from: number; to: number };

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: "\u00a0", copy: "©", reg: "®", trade: "™", hellip: "…",
  mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", bull: "•",
  middot: "·", times: "×", divide: "÷", deg: "°", plusmn: "±", frac12: "½", frac14: "¼", frac34: "¾", euro: "€",
  pound: "£", yen: "¥", cent: "¢", sect: "§", para: "¶", dagger: "†", larr: "←", uarr: "↑", rarr: "→", darr: "↓",
  harr: "↔", hearts: "♥", star: "☆", starf: "★", check: "✓", shy: "\u00ad", ensp: "\u2002", emsp: "\u2003",
  thinsp: "\u2009", zwnj: "\u200c", zwj: "\u200d", iexcl: "¡", iquest: "¿", acute: "´", infin: "∞", ne: "≠", le: "≤",
  ge: "≥", minus: "−", agrave: "à", aacute: "á", acirc: "â", atilde: "ã", egrave: "è", eacute: "é", ecirc: "ê",
  igrave: "ì", iacute: "í", ograve: "ò", oacute: "ó", ocirc: "ô", otilde: "õ", ugrave: "ù", uacute: "ú", yacute: "ý",
  Agrave: "À", Aacute: "Á", Acirc: "Â", Atilde: "Ã", Egrave: "È", Eacute: "É", Ecirc: "Ê", Igrave: "Ì", Iacute: "Í",
  Ograve: "Ò", Oacute: "Ó", Ocirc: "Ô", Otilde: "Õ", Ugrave: "Ù", Uacute: "Ú", Yacute: "Ý",
};
const ENT = /&(?:#(\d{1,7})|#[xX]([\da-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,10}));/y;
const ESC: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0" };

function entity(s: string, i: number): { c: string; n: number } | null {
  ENT.lastIndex = i;
  const m = ENT.exec(s);
  if (!m) return null;
  const code = m[1] ? Number(m[1]) : m[2] ? parseInt(m[2], 16) : 0;
  const c = m[3] ? NAMED[m[3]] : code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : undefined;
  return c === undefined ? null : { c, n: m[0].length };
}
function escaped(s: string, i: number): { c: string; n: number } {
  const c = s[i + 1] ?? "";
  if (c === "u") {
    const m = /^\\u(?:\{([\da-fA-F]{1,6})\}|([\da-fA-F]{4}))/.exec(s.slice(i, i + 12));
    if (m) return { c: String.fromCodePoint(parseInt(m[1] ?? m[2], 16)), n: m[0].length };
  }
  if (c === "x") {
    const m = /^\\x([\da-fA-F]{2})/.exec(s.slice(i, i + 4));
    if (m) return { c: String.fromCharCode(parseInt(m[1], 16)), n: 4 };
  }
  if (c === "\n") return { c: "", n: 2 };
  return { c: ESC[c] ?? c, n: 2 };
}
const SPACE = /[ \t\n\r\f]/;

/** Đọc đoạn [from, to) thành từng ký tự nhìn thấy. squash: gộp khoảng trắng như trình duyệt và bỏ ở hai đầu. */
export function units(src: string, from: number, to: number, lang: Lang, squash = true): Unit[] {
  const out: Unit[] = [];
  for (let i = from; i < to;) {
    const ch = src[i];
    let c = ch, n = 1;
    if (ch === "&" && lang !== "js") {
      const e = entity(src, i);
      if (e && i + e.n <= to) { c = e.c; n = e.n; }
    } else if (ch === "\\" && lang === "js") ({ c, n } = escaped(src, i));
    else if (ch >= "\ud800" && ch <= "\udbff" && i + 1 < to) { c = src.slice(i, i + 2); n = 2; }
    if (squash && c.length === 1 && SPACE.test(c)) {
      const last = out.at(-1);
      if (last?.c === " " && last.to === i) last.to = i + n;
      else out.push({ c: " ", from: i, to: i + n });
    } else if (c) out.push({ c, from: i, to: i + n });
    i += n;
  }
  if (squash) {
    while (out[0]?.c === " ") out.shift();
    while (out.at(-1)?.c === " ") out.pop();
  }
  return out;
}
export const read = (src: string, from: number, to: number, lang: Lang, squash = true) =>
  units(src, from, to, lang, squash).map((u) => u.c).join("");
export const squash = (s: string) => s.replace(/[ \t\n\r\f]+/g, " ").trim();

/** Viết chữ thường thành mã, để trong đoạn mã đó nó hiện ra đúng như người dùng gõ. q: dấu nháy đang bao. */
export function encode(s: string, lang: Lang, q = "") {
  if (lang === "js") {
    const t = s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\r/g, "\\r");
    if (q === "`") return t.replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
    return q ? t.replaceAll(q, `\\${q}`) : t;
  }
  let t = s.replace(/&(?=#|[A-Za-z])/g, "&amp;").replace(/\u00a0/g, "&nbsp;");
  if (lang === "attr" || lang === "jsxattr") return q === "'" ? t.replace(/'/g, "&#39;") : t.replace(/"/g, "&quot;");
  t = t.replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return lang === "jsx" ? t.replace(/\{/g, "&#123;").replace(/\}/g, "&#125;") : t;
}

/** Đổi chữ của đoạn [from, to): chỉ thay phần khác nhau. null: chữ mới trùng chữ cũ. */
export function retext(path: string, src: string, from: number, to: number, lang: Lang, value: string, q = "",
  keep = false): Edit | null {
  const u = units(src, from, to, lang, !keep);
  const want = Array.from(keep ? value : squash(value));
  let a = 0;
  while (a < u.length && a < want.length && u[a].c === want[a]) a++;
  let b = 0;
  while (b < u.length - a && b < want.length - a && u[u.length - 1 - b].c === want[want.length - 1 - b]) b++;
  if (a === u.length && a === want.length) return null;
  // Đoạn chỉ có khoảng trắng: chữ mới vào ngay đầu đoạn.
  const start = a ? u[a - 1].to : u.length ? u[0].from : from;
  const end = b ? u[u.length - b].from : u.length ? u[u.length - 1].to : start;
  return { path, from: start, to: Math.max(start, end), text: encode(want.slice(a, want.length - b).join(""), lang,
    q) };
}

/** Áp các thay đổi (không chồng nhau) vào một tệp. */
export function splice(text: string, edits: Edit[]): string {
  let out = text;
  for (const e of [...edits].sort((a, b) => b.from - a.from || b.to - a.to))
    out = out.slice(0, e.from) + e.text + out.slice(e.to);
  return out;
}
export const lineOf = (src: string, at: number) => {
  let n = 1;
  for (let i = src.indexOf("\n"); i !== -1 && i < at; i = src.indexOf("\n", i + 1)) n++;
  return n;
};
