// CSS theo vị trí ký tự: đọc khai báo, luật và biến; tìm khai báo đang thắng cho một phần tử; đổi đúng giá trị của nó.
import type { Edit } from "./types";
import { classes, lit, type El } from "./tree";

export type Decl = { prop: string; at: number; from: number; to: number; imp: boolean; end: number };
export type Rule = { sel: string; from: number; to: number; decls: Decl[]; at: string[] };

/** Vị trí ký tự c tiếp theo ở ngoài chuỗi, ngoặc và chú thích; -1 khi không có. */
function next(src: string, from: number, to: number, stop: string): number {
  let deep = 0;
  for (let i = from; i < to; i++) {
    const c = src[i];
    if (c === "\\") { i++; continue; }
    if (c === "/" && src[i + 1] === "*") { const e = src.indexOf("*/", i + 2); if (e === -1) return -1; i = e + 1;
      continue; }
    if (c === "\"" || c === "'") {
      for (i++; i < to && src[i] !== c; i++) if (src[i] === "\\") i++;
      continue;
    }
    if (!deep && stop.includes(c)) return i;
    if (c === "(" || c === "[") deep++;
    else if ((c === ")" || c === "]") && deep) deep--;
  }
  return -1;
}
const trimAt = (src: string, a: number, b: number): [number, number] => {
  for (;;) {
    while (a < b && /\s/.test(src[a])) a++;
    if (src.startsWith("/*", a)) { const e = src.indexOf("*/", a + 2); a = e === -1 ? b : Math.min(b, e + 2); continue;
      }
    break;
  }
  while (b > a && /\s/.test(src[b - 1])) b--;
  return [a, b];
};

/** Khai báo trong đoạn [from, to): style="…" hay thân của một luật. Khối lồng bên trong được bỏ qua. */
export function decls(src: string, from: number, to: number): Decl[] {
  const out: Decl[] = [];
  for (let i = from; i < to;) {
    const e0 = next(src, i, to, ";{}");
    const e = e0 === -1 ? to : e0;
    if (src[e] === "{") { i = blockEnd(src, e, to) + 1; continue; }
    const [a, b] = trimAt(src, i, e);
    const colon = next(src, a, b, ":");
    if (colon > a) {
      const [, pb] = trimAt(src, a, colon);
      let [v, w] = trimAt(src, colon + 1, b);
      const imp = /!\s*important$/i.exec(src.slice(v, w));
      if (imp) [v, w] = trimAt(src, v, v + imp.index);
      const raw = src.slice(a, pb);
      out.push({ prop: raw.startsWith("--") ? raw : raw.toLowerCase(), at: a, from: v, to: w, imp: !!imp,
        end: Math.min(to, e + 1) });
    }
    i = e + 1;
  }
  return out;
}
function blockEnd(src: string, open: number, to: number): number {
  let deep = 0;
  for (let i = open; i < to;) {
    const k = next(src, i, to, "{}");
    if (k === -1) return to;
    deep += src[k] === "{" ? 1 : -1;
    if (!deep) return k;
    i = k + 1;
  }
  return to;
}

/** Mọi luật, kể cả trong @media, @layer và luật lồng nhau (bộ chọn đã ghép với luật ngoài). */
export function rules(src: string, from = 0, to = src.length, outer: { sel?: string; at?: string[] } = {}): Rule[] {
  const out: Rule[] = [];
  for (let i = from; i < to;) {
    const k = next(src, i, to, "{;}");
    if (k === -1) break;
    if (src[k] !== "{") { i = k + 1; continue; }
    const [a, b] = trimAt(src, i, k);
    const head = src.slice(a, b).replace(/\/\*[\s\S]*?\*\//g, "").trim(), end = blockEnd(src, k, to);
    const inside = { from: k + 1, to: end };
    if (/^@(?:media|supports|layer|container|scope|starting-style)\b/i.test(head)) {
      const at = [...(outer.at ?? []), head];
      // @media lồng trong một luật: khai báo bên trong thuộc luật đó.
      if (outer.sel) out.push({ sel: outer.sel, ...inside, decls: decls(src, k + 1, end), at });
      out.push(...rules(src, k + 1, end, { ...outer, at }));
    } else if (/^@theme\b/i.test(head) || !head.startsWith("@")) {
      const sel = head.startsWith("@") ? head : outer.sel ? split(outer.sel).flatMap((o) => split(head)
        .map((s) => (s.includes("&") ? s.replaceAll("&", o) : `${o} ${s}`))).join(", ") : head;
      out.push({ sel, ...inside, decls: decls(src, k + 1, end), at: outer.at ?? [] });
      if (!head.startsWith("@")) out.push(...rules(src, k + 1, end, { sel, at: outer.at }));
    }
    i = end + 1;
  }
  return out;
}
export function split(sel: string): string[] {
  const out: string[] = [];
  let i = 0;
  for (;;) {
    const k = next(sel, i, sel.length, ",");
    const s = sel.slice(i, k === -1 ? sel.length : k).trim();
    if (s) out.push(s);
    if (k === -1) return out;
    i = k + 1;
  }
}

// ---- Bộ chọn: đủ cho luật thường gặp. Gặp thứ không hiểu (:has, :hover…) thì trả null, không đoán.
type Part = { tag: string; id: string; cls: string[]; attrs: { n: string; v?: string }[]; comb: string };
const PART =
  /^(?:(\*|[A-Za-z][\w-]*)|#([\w-]+)|\.((?:[\w-]|\\.|[^\x00-\x7f])+)|\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\])/;
export function parts(sel: string): Part[] | null {
  const out: Part[] = [];
  let s = sel.trim(), comb = "";
  while (s) {
    const p: Part = { tag: "", id: "", cls: [], attrs: [], comb };
    let any = false;
    for (let m = PART.exec(s); m; m = PART.exec(s)) {
      if (m[1]) { if (any) return null; p.tag = m[1] === "*" ? "" : m[1].toLowerCase(); }
      if (m[2]) p.id = m[2];
      if (m[3]) p.cls.push(m[3].replace(/\\(.)/g, "$1"));
      if (m[4]) p.attrs.push({ n: m[4].toLowerCase(), ...(m[5] !== undefined ? { v: m[5] } : {}) });
      any = true;
      s = s.slice(m[0].length);
    }
    if (!any) return null;
    out.push(p);
    const c = /^\s*([>+~])\s*|^\s+/.exec(s);
    if (!s) break;
    if (!c) return null;
    comb = c[1] ?? " ";
    s = s.slice(c[0].length);
  }
  return out;
}
const fits = (e: El, p: Part) => (!p.tag || e.name.toLowerCase() === p.tag) && (!p.id || lit(e, "id") === p.id)
  && p.cls.every((c) => classes(e).includes(c))
  && p.attrs.every((a) => e.attrs.some((x) => x.name.toLowerCase() === a.n && (a.v === undefined || x.value === a.v)));
export function hits(e: El, ps: Part[], tops: El[], k = ps.length - 1): boolean {
  if (!fits(e, ps[k])) return false;
  if (!k) return true;
  const c = ps[k].comb;
  if (c === " " || c === ">") {
    for (let u = e.up; u; u = c === ">" ? null : u.up) if (hits(u, ps, tops, k - 1)) return true;
    return false;
  }
  const kin = e.up?.kids ?? tops, i = kin.indexOf(e);
  return kin.slice(c === "+" ? Math.max(0, i - 1) : 0, i).some((x) => hits(x, ps, tops, k - 1));
}
/** Độ ưu tiên: id, rồi lớp và thuộc tính, rồi thẻ. */
export const weight = (ps: Part[]) => ps.reduce((n, p) => n + (p.id ? 1e6 : 0) + (p.cls.length + p.attrs.length) * 1e3
  + (p.tag ? 1 : 0), 0);
/** Điều kiện @media theo bề rộng và sáng tối; null: không biết. */
export function mediaOk(at: string, vw: number, dark: boolean): boolean | null {
  if (/^@layer\b/i.test(at)) return true;
  const m = /^@media\s+(.*)$/i.exec(at.replace(/\s+/g, " "));
  if (!m || /,|\bnot\b|\bor\b/i.test(m[1])) return null;
  let ok = true;
  for (const c of m[1].split(/\band\b/i).map((x) => x.trim())) {
    const w = /^\((min|max)-width\s*:\s*([\d.]+)(px|em|rem)\)$/i.exec(c)
      ?? /^\(width\s*(>=|<=|>|<)\s*([\d.]+)(px|em|rem)\)$/i.exec(c);
    const s = /^\(prefers-color-scheme\s*:\s*(dark|light)\)$/i.exec(c);
    if (/^(?:only )?(?:screen|all)$/i.test(c)) continue;
    if (w) {
      const px = Number(w[2]) * (w[3].toLowerCase() === "px" ? 1 : 16);
      ok &&= /^(?:min|>=?)$/i.test(w[1]) ? vw >= px : vw <= px;
    } else if (s) ok &&= (s[1].toLowerCase() === "dark") === dark;
    else return null;
  }
  return ok;
}

// ---- Thuộc tính gộp
const SIDES = ["top", "right", "bottom", "left"];
const SHORT: Record<string, string> = { "background-color": "background", "font-family": "font", "font-size": "font",
  "font-weight": "font", "line-height": "font" };
for (const s of SIDES) { SHORT[`padding-${s}`] = "padding"; SHORT[`margin-${s}`] = "margin"; }
/** Khai báo prop có quyết định giá trị của want không (chính nó, hay dạng gộp của nó). */
export const covers = (prop: string, want: string) => prop === want || SHORT[want] === prop;
export const isColor = (v: string) =>
  /^(?:#[\da-f]{3,8}|(?:rgb|hsl|hwb|lab|lch|oklab|oklch|color|color-mix)a?\(.*\)|[a-z]+)$/i
  .test(v.trim()) && !/^(?:none|inherit|initial|unset|auto)$/i.test(v.trim());
const plain = (v: string) => isColor(v) || /^var\(--[\w-]+\)$/.test(v.trim());

/** Đặt prop: value trong khối khai báo [from, to). Đổi đúng giá trị đang có; chưa có thì thêm vào cuối, theo cách khối
 *  đó đang viết. value rỗng: bỏ khai báo. */
export function setDecl(path: string, src: string, from: number, to: number, prop: string, value: string,
  o: { imp?: boolean; q?: string } = {}): Edit | null {
  const list = decls(src, from, to);
  const safe = (v: string) => (o.q === "\"" ? v.replace(/"/g, "'") : o.q === "'" ? v.replace(/'/g, "\"") : v);
  const last = list.findLast((d) => covers(d.prop, prop) || SHORT[d.prop] === prop);
  const now = list.findLast((d) => d.prop === prop);
  if (!value) {
    if (!now) return null;
    // Bỏ cả dòng khi khai báo đứng một mình trên dòng đó.
    let a = now.at, b = now.end;
    if (src[b - 1] !== ";" && b < to) b = now.to;
    while (a > from && /[ \t]/.test(src[a - 1])) a--;
    if (a > from && src[a - 1] === "\n" && /^[ \t]*(?:\r?\n|$)/.test(src.slice(b, to))) a--;
    if (a > from && src[a - 1] === "\r") a--;
    return { path, from: a, to: b, text: "" };
  }
  const v = safe(value);
  // background: #fff là một màu trơn: đổi ngay tại đó thay vì thêm dòng background-color.
  const same = last?.prop === prop ? last
    : last?.prop === "background" && prop === "background-color" && plain(src.slice(last.from, last.to)) ? last : null;
  if (same) {
    const imp = o.imp && !same.imp ? " !important" : "";
    return src.slice(same.from, same.to) === v && !imp ? null
      : { path, from: same.from, to: same.to, text: v + imp };
  }
  const text = `${prop}:`, end = list.at(-1), tail = o.imp ? " !important" : "";
  if (!end) {
    const [a, b] = trimAt(src, from, to);
    if (a >= b && /\n/.test(src.slice(from, to))) {
      const pad = /\n([ \t]*)$/.exec(src.slice(from, to))?.[1] ?? "";
      return { path, from, to: from, text: `\n${pad}  ${text} ${v}${tail};` };
    }
    return { path, from, to: from, text: o.q !== undefined ? `${text} ${v}${tail}` : ` ${text} ${v}${tail};` };
  }
  // Viết như khai báo đứng trước: có dấu cách sau hai chấm không, xuống dòng hay cùng dòng, chấm phẩy ở cuối.
  const colon = src.indexOf(":", end.at), gap = src.slice(colon + 1, end.from).includes("\n") ? " "
    : /^\s*/.exec(src.slice(colon + 1, end.from))![0];
  const semi = src[end.end - 1] === ";" && end.end <= to;
  const stop = semi ? end.end : end.imp ? src.indexOf("important", end.to) + 9 : end.to;
  const line = /(\r?\n)([ \t]*)$/.exec(src.slice(from, end.at));
  const lead = line ? line[1] + line[2] : list.length > 1 ? /^\s*/.exec(src.slice(list[list.length - 2].end,
    end.at))![0]
    : /^\s*/.exec(src.slice(from, end.at))![0] || (gap ? " " : "");
  return { path, from: stop, to: stop, text: `${semi ? "" : ";"}${lead}${text}${gap}${v}${tail}${semi ? ";" : ""}` };
}
