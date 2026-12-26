// Biến một thao tác trên khung chỉnh thành thay đổi nhỏ nhất trong mã nguồn. Hàm thuần: không đọc, không ghi tệp.
// Không chắc thì trả { ask }, nơi gọi nhờ model làm.
import { covers, decls, hits, mediaOk, parts, rules, setDecl, split, weight, type Decl, type Rule } from "./css";
import { chain, locate, moduleClass, tailwind, treeOf, type Spot, type Tree } from "./source";
import { looks, swap } from "./tailwind";
import { bitText, attr, classAttr, classes, seen, words, type El } from "./tree";
import { encode, lineOf, read, retext, squash } from "./text";
import type { Edit, Op, Pick, Plan, Project, Src, StyleProp, Via, Why } from "./types";

const NONE = { edits: [] as Edit[] };
type How = Omit<Via, "path" | "line">;
const done = (src: Src, e: Edit | Edit[] | null, via: How): Plan => {
  const edits = !e ? [] : Array.isArray(e) ? e : [e];
  return { edits, via: { ...via, path: src.path, line: lineOf(src.text, edits[0]?.from ?? 0) } };
};
const ask = (why: Why): Plan => ({ ask: why });

export function plan(pr: Project, p: Pick, op: Op): Plan {
  const at = locate(pr, p);
  if ("ask" in at) {
    // Chữ có thể nằm trong dữ liệu (mảng, tệp JSON) dù thẻ hiện nó thì ở chỗ khác.
    return op.k === "text" && !pr.more ? fromData(pr, p.texts[op.i] ?? "", op.value) ?? at : at;
  }
  const list = at.el.loop ? { list: true } : {};
  const out = op.k === "text" ? text(pr, at, p, op) : op.k === "attr" ? link(at, p, op.name, op.value)
    : op.k === "style" ? style(pr, at, p, op) : order(at, p, op);
  return "ask" in out ? out : { ...out, via: { ...out.via, ...list } };
}

// ---- Chữ
function text(pr: Project, { tree, el }: Spot, p: Pick, op: { i: number; value: string }): Plan {
  const s = tree.src, was = p.texts[op.i], bits = seen(s.text, el);
  // Phần tử rỗng: chữ mới là đoạn đầu tiên của nó.
  if (was === undefined) {
    if (p.texts.length || el.kids.length || el.code || el.shut === el.open && el.end === el.open) return ask("code");
    return done(s, { path: s.path, from: el.open, to: el.open, text: encode(squash(op.value), el.lang) },
      { how: "text" });
  }
  const same = bits.filter((b) => bitText(s.text, b) === was);
  const b = bits.length === p.texts.length && bits[op.i] && bitText(s.text, bits[op.i]) === was ? bits[op.i]
    : same.length === 1 ? same[0] : null;
  if (!b) return fromData(pr, was, op.value) ?? ask(el.code ? "code" : "gone");
  return done(s, retext(s.path, s.text, b.from, b.to, b.lang, op.value, b.q), { how: "text" });
}
/** Chữ nằm trong chuỗi của dữ liệu: chỉ nhận khi cả dự án có đúng một chuỗi như vậy. */
function fromData(pr: Project, was: string, value: string): Plan | null {
  if (was.length < 2) return null;
  const all: { t: Tree; s: Tree["strs"][number] }[] = [];
  for (const f of pr.files) {
    if (/(?:^|\/)(?:package(?:-lock)?|tsconfig[\w.]*)\.json$/.test(f.path)) continue;
    const t = treeOf(f);
    for (const s of t.strs) if (squash(read(f.text, s.from, s.to, s.lang)) === was) all.push({ t, s });
  }
  if (all.length !== 1) return null;
  const { t, s } = all[0];
  // Khóa kiểu className hay id trùng chữ với nội dung thì không phải nội dung.
  if (/^(?:class|className|id|key|href|src|type|variant|slug|icon)$/.test(s.key ?? "")) return null;
  return done(t.src, retext(t.src.path, t.src.text, s.from, s.to, s.lang, value, s.q), { how: "text" });
}

// ---- Ảnh, liên kết
function link({ tree, el }: Spot, p: Pick, name: "src" | "alt" | "href", value: string): Plan {
  const s = tree.src, a = attr(el, name);
  if (a?.value === null || el.attrs.some((x) => x.name === "..." || x.name === `:${name}`
    || x.name === `v-bind:${name}`))
    return ask("code");
  // <picture> chọn ảnh theo bề rộng: đổi mỗi src thì ảnh cũ vẫn hiện.
  if (name === "src" && el.up?.name.toLowerCase() === "picture" && el.up.kids.length > 1) return ask("part");
  const lang = el.lang === "jsx" ? (a && a.q === "{" ? "js" : "jsxattr") : "attr";
  const edits: Edit[] = [];
  if (a) {
    // Thuộc tính không có nháy hay không có giá trị: viết lại cả cặp tên="giá trị".
    const e = a.q ? retext(s.path, s.text, a.from, a.to, lang, value, a.q, true)
      : { path: s.path, from: a.at, to: a.end, text: `${a.name}="${encode(value, lang, "\"")}"` };
    if (e) edits.push(e);
  } else {
    const after = attr(el, "src") ?? attr(el, "href");
    const pos = after?.end ?? el.name1;
    edits.push({ path: s.path, from: pos, to: pos, text: ` ${name}="${encode(value, lang, "\"")}"` });
  }
  if (name === "src" && edits.length) for (const x of el.attrs) if (/^(?:srcset|sizes)$/i.test(x.name)) {
    let from = x.at;
    while (/\s/.test(s.text[from - 1])) from--;
    edits.push({ path: s.path, from, to: x.end, text: "" });
  }
  return done(s, edits, { how: "attr", name });
}

// ---- Kiểu
type Hit = { tree: Tree; rule: Rule; decl: Decl | null; w: number; sel: string; n: number };
const camel = (s: string) => s.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

/** Các tệp CSS có thể áp lên phần tử: tệp .css của dự án, và <style> nằm cùng tệp với nó. */
function sheets(pr: Project, s: Src) {
  return pr.files.flatMap((f) => (/\.css$/i.test(f.path) || f.path === s.path
    ? treeOf(f).css.map((c) => ({ tree: treeOf(f), ...c })) : []));
}
/** Bộ chọn này trúng bao nhiêu phần tử trong mã nguồn. */
function count(pr: Project, sheet: Tree, at: Spot, sel: string): number {
  const ps = parts(sel);
  if (!ps) return 2;
  // <style> trong trang chỉ áp cho trang đó.
  const near = !/\.css$/i.test(sheet.src.path);
  let n = 0;
  for (const f of near ? [sheet.src] : pr.files) {
    const t = treeOf(f);
    if (at.el.lang === "html" && t.src.path === at.tree.src.path || near) {
      for (const e of t.all) if (hits(e, ps, t.els)) n += e.loop ? 2 : 1;
      continue;
    }
    // Qua ranh giới component thì không biết phần tử bọc ngoài: đếm theo thẻ và lớp của chính nó.
    const last = ps[ps.length - 1];
    for (const e of t.all) if (hits(e, [last], t.els)) n += e.loop ? 2 : 1;
    // Lớp ghép trong biểu thức cũng là một lần dùng.
    if (last.cls.length) n += t.all.filter((e) => classAttr(e)?.value === null && last.cls.every((c) =>
      new RegExp(`["'\`\\s]${c.replace(/[^\w-]/g, "\\$&")}["'\`\\s]`).test(t.src.text.slice(classAttr(e)!.from,
        classAttr(e)!.to)))).length;
  }
  return n;
}
/** Mọi luật đang áp lên phần tử, xếp từ yếu tới mạnh. */
function applied(pr: Project, at: Spot, p: Pick, prop: string): Hit[] {
  const me = chain(p), out: Hit[] = [], mod = moduleClass(at.tree.src.text, at.el);
  const from = mod ? new RegExp(`import\\s+(?:\\*\\s+as\\s+)?${mod.from}\\s+from\\s+["']([^"']+)["']`)
    .exec(at.tree.src.text)?.[1].split("/").pop() : undefined;
  for (const { tree, from: a, to: b } of sheets(pr, at.tree.src)) {
    const scoped = /\.module\.css$/i.test(tree.src.path);
    if (scoped && (!mod || tree.src.path.split("/").pop() !== from)) continue;
    for (const rule of rules(tree.src.text, a, b)) {
      if (rule.sel.startsWith("@") || rule.at.some((x) => mediaOk(x, p.vw, p.dark) !== true)) continue;
      for (const sel of split(rule.sel)) {
        const ps = parts(sel);
        if (!ps) continue;
        // Tệp .module.css: tên lớp trên trang đã bị đổi, so bằng tên trong mã.
        const ok = scoped ? ps.length === 1 && ps[0].cls.length === 1 && ps[0].cls[0] === mod!.name
          : hits(me, ps, [me]) || at.el.lang === "html" && !!pr.page && hits(at.el, ps, at.tree.els);
        if (!ok) continue;
        const decl = rule.decls.findLast((d) => covers(d.prop, prop)) ?? null;
        const n = scoped ? uses(pr, mod!) : count(pr, tree, at, sel);
        out.push({ tree, rule, decl, w: weight(ps) + (decl?.imp ? 1e9 : 0), sel, n });
      }
    }
  }
  return out.map((h, i) => ({ h, i })).sort((x, y) => x.h.w - y.h.w || x.i - y.i).map((x) => x.h);
}
const uses = (pr: Project, m: { from: string; name: string }) => pr.files.reduce((n, f) => (/\.css$/i.test(f.path) ? n
  : n + treeOf(f).all.filter((e) => { const x = moduleClass(f.text, e); return x?.name === m.name && x.from === m.from;
    })
    .reduce((k, e) => k + (e.loop ? 2 : 1), 0)), 0);
/** Luật nên nhận khai báo mới: mạnh nhất trong các luật có lớp hay id, ngoài mọi @media. */
const home = (list: Hit[]) => list.findLast((h) => parts(h.sel)!.some((x) => x.cls.length || x.id)
  && !h.rule.at.some((a) => /^@media/i.test(a)));

/** Lớp mà nhiều phần cùng dùng: khung cho chọn "Riêng phần này" hay "Mọi phần". */
export function shared(pr: Project, p: Pick): { name: string; n: number } | null {
  const at = locate(pr, p);
  if ("ask" in at || (tailwind(pr) && looks(classes(at.el)))) return null;
  const h = home(applied(pr, at, p, "color"));
  return h && h.n > 1 ? { name: h.sel, n: h.n } : null;
}

function style(pr: Project, at: Spot, p: Pick, op: { prop: StyleProp; value: string; all?: boolean;
  imp?: boolean }): Plan {
  const { tree, el } = at, s = tree.src, { prop } = op;
  // Giá trị đi thẳng vào CSS: không cho nó đóng khai báo và mở khai báo khác.
  if (/[;{}<>\\]|\/\*/.test(op.value)) return ask("code");
  const inl = inlineOf(s.text, el);
  if (inl === "code") return ask("code");
  const now = inl && (inl.obj ? objDecls(s.text, inl.from, inl.to) : decls(s.text, inl.from, inl.to))
    .findLast((d) => covers(d.prop, prop));
  if (now && inl) return inline(at, op);
  const cls = classAttr(el);
  if (tailwind(pr) && (looks(classes(el)) || looks(p.cls))) {
    const t = words2(s, el, op, p);
    if (t) return t;
    if (cls?.value === null) return ask("code");
  }
  const list = applied(pr, at, p, prop);
  const win = list.findLast((h) => h.decl);
  const to = win && (win.n === 1 || op.all) ? win : win && !op.all ? null : home(list);
  if (to && (to.n === 1 || op.all)) {
    const e = setDecl(to.tree.src.path, to.tree.src.text, to.rule.from, to.rule.to, prop, op.value, { imp: op.imp });
    return done(to.tree.src, e, { how: "rule", name: to.sel, n: to.n });
  }
  return inline(at, op);
}
/** Đổi một từ Tailwind, kể cả khi lớp ghép bằng cn("…", …): chỉ đụng chuỗi chứa từ đó. */
function words2(s: Src, el: El, op: { prop: string; value: string; imp?: boolean }, p: Pick): Plan | null {
  const a = classAttr(el), value = op.value;
  const put = (from: number, to: number, lang: "attr" | "jsxattr" | "js", q: string, w: { text: string; was: string;
    now: string }) =>
    done(s, retext(s.path, s.text, from, to, lang, w.text, q, true), { how: "tw", name: w.now || w.was });
  if (!a) {
    const w = swap("", op.prop, value, p.vw, p.dark);
    const name = el.lang === "jsx" ? "className" : "class";
    return w && done(s, { path: s.path, from: el.name1, to: el.name1, text: ` ${name}="${w.text}"` },
      { how: "tw", name: w.now });
  }
  if (a.value !== null) {
    const lang = el.lang === "html" ? "attr" : a.q === "{" ? "js" : s.text[a.end - 1] === "}" ? "js" : "jsxattr";
    const w = swap(read(s.text, a.from, a.to, lang, false), op.prop, value, p.vw, p.dark);
    return w ? put(a.from, a.to, lang, a.q, w) : { ...NONE, via: { how: "tw", path: s.path, line: 1 } };
  }
  const strs = treeOf(s).strs.filter((x) => x.from >= a.from && x.to <= a.to && !x.key)
    .map((x) => ({ x, v: read(s.text, x.from, x.to, x.lang, false) }))
    .filter(({ v }) => words(v).length && words(v).every((c) => p.cls.includes(c)));
  const got = strs.map(({ x, v }) => ({ x, w: swap(v, op.prop, value, p.vw, p.dark) })).filter((g) => g.w);
  const had = got.filter((g) => g.w!.was);
  const one = had.length === 1 ? had[0] : !had.length ? got[0] : null;
  return one ? put(one.x.from, one.x.to, "js", one.x.q, one.w!) : null;
}

type Inl = { from: number; to: number; q: string; obj: boolean };
/** style="…" hay style={{…}} của phần tử. null: chưa có. "code": giá trị là biểu thức. */
function inlineOf(src: string, el: El): Inl | null | "code" {
  const a = attr(el, "style");
  if (el.attrs.some((x) => x.name === ":style" || x.name === "v-bind:style")) return a ? "code" : null;
  if (!a) return null;
  if (el.lang === "html") return a.value === null ? "code" : { from: a.from, to: a.to, q: a.q, obj: false };
  const m = /^\s*\{([\s\S]*)\}\s*$/.exec(src.slice(a.from, a.to));
  if (a.q !== "{" || !m) return "code";
  const from = a.from + src.slice(a.from, a.to).indexOf("{") + 1;
  return { from, to: a.from + src.slice(a.from, a.to).lastIndexOf("}"), q: "", obj: true };
}
type ObjDecl = Decl & { quoted: string; plain: boolean };
/** Các cặp khóa: giá trị ở tầng ngoài của đối tượng kiểu trong JSX. */
function objDecls(src: string, from: number, to: number): ObjDecl[] {
  const out: ObjDecl[] = [];
  const re = /(?:([A-Za-z_$][\w$]*)|"([^"]+)"|'([^']+)')\s*:\s*/y;
  let i = from;
  while (i < to) {
    while (i < to && /[\s,]/.test(src[i])) i++;
    re.lastIndex = i;
    const m = re.exec(src);
    if (m && m.index + m[0].length > to) break;
    const a = m ? i + m[0].length : i;
    // Hết giá trị: dấu phẩy ở tầng ngoài.
    let deep = 0, q = "", e = a;
    for (; e < to; e++) {
      const c = src[e];
      if (q) { if (c === "\\") e++; else if (c === q) q = ""; continue; }
      if (c === "\"" || c === "'" || c === "`") q = c;
      else if ("([{".includes(c)) deep++;
      else if (")]}".includes(c)) deep--;
      else if (c === "," && !deep) break;
    }
    let z = e;
    while (z > a && /\s/.test(src[z - 1])) z--;
    if (m) {
      const v = src.slice(a, z), name = m[1] ?? m[2] ?? m[3];
      const quoted = /^(["'`])(?:(?!\1|\\|\$\{)[\s\S])*\1$/.test(v) ? v[0] : "";
      out.push({ prop: name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`), at: i, from: a, to: z, imp: false, end: e,
        quoted, plain: !!quoted || /^-?[\d.]+$/.test(v) });
    }
    i = e + 1;
  }
  return out;
}
function inline({ tree, el }: Spot, op: { prop: StyleProp; value: string; imp?: boolean }): Plan {
  const s = tree.src, { prop, value } = op, via: How = { how: "inline", name: prop };
  const now = inlineOf(s.text, el);
  if (now === "code") return ask("code");
  if (!now) {
    if (!value) return done(s, null, via);
    // Component tự viết chưa chắc nhận style.
    if (el.lang === "jsx"
      && !/^(?:[a-z][\w-]*|Link|NavLink|Image|(?:motion|m)\.\w+)$/.test(el.name)) return ask("code");
    if (el.attrs.some((a) => a.name === "...")) return ask("code");
    const pos = classAttr(el)?.end ?? el.name1;
    const text = el.lang === "jsx" ? ` style={{ ${camel(prop)}: ${JSON.stringify(value)} }}`
      : ` style="${prop}: ${value.replace(/"/g, "'")}${op.imp ? " !important" : ""}"`;
    return done(s, { path: s.path, from: pos, to: pos, text }, via);
  }
  if (!now.obj) return done(s, setDecl(s.path, s.text, now.from, now.to, prop, value, { imp: op.imp, q: now.q }), via);
  const list = objDecls(s.text, now.from, now.to), d = list.findLast((x) => x.prop === prop);
  if (d) {
    if (!d.plain) return ask("code");
    if (!value) {
      let a = d.at, b = Math.min(d.end + 1, now.to);
      // Khai báo cuối: bỏ luôn dấu phẩy đứng trước.
      if (d.end >= now.to) { b = d.to; while (a > now.from && /[\s,]/.test(s.text[a - 1])) a--; }
      else while (b < now.to && /[ \t]/.test(s.text[b])) b++;
      return done(s, { path: s.path, from: a, to: b, text: "" }, via);
    }
    const q = d.quoted || "\"";
    return done(s, { path: s.path, from: d.from, to: d.to, text: q + encode(value, "js", q) + q }, via);
  }
  if (!value) return done(s, null, via);
  const last = list.at(-1), q = list.find((x) => x.quoted)?.quoted || "\"";
  const pair = `${camel(prop)}: ${q}${encode(value, "js", q)}${q}`;
  if (!last) return done(s, { path: s.path, from: now.from, to: now.to, text: ` ${pair} ` }, via);
  // Đứng sau khai báo cuối, theo cách xuống dòng của đối tượng.
  const lead = /(\r?\n[ \t]*)$/.exec(s.text.slice(now.from, last.at))?.[1] ?? " ";
  const comma = s.text[last.end] === "," && last.end < now.to;
  return done(s, { path: s.path, from: comma ? last.end + 1 : last.to, to: comma ? last.end + 1 : last.to,
    text: comma ? `${lead}${pair},` : `,${lead}${pair}` }, via);
}

// ---- Thứ tự, nhân đôi, xóa
function order({ tree, el }: Spot, p: Pick, op: Extract<Op, { k: "move" | "dup" | "del" }>): Plan {
  const s = tree.src, kin = el.up?.kids ?? tree.els, via: How = { how: "node" };
  if (el.loop) return ask("loop");
  // Phần tử gốc của component hay một vế của biểu thức: cắt đi thì mã không chạy nữa.
  if (el.expr || (el.lang === "jsx" && !el.up) || /^(?:html|head|body)$/i.test(el.name)) return ask("part");
  const cut = s.text.slice(el.at, el.end);
  let lead = el.at;
  while (lead > 0 && /\s/.test(s.text[lead - 1])) lead--;
  const gap = s.text.slice(lead, el.at), row = gap.includes("\n");
  if (op.k === "del") {
    // Đứng riêng dòng thì bỏ cả dòng, dòng trống phía trước giữ nguyên.
    const from = row ? lead + gap.lastIndexOf("\n") - (gap[gap.lastIndexOf("\n") - 1] === "\r" ? 1 : 0) : el.at;
    return done(s, { path: s.path, from, to: el.end, text: "" }, via);
  }
  if (op.k === "dup") {
    const nl = gap.lastIndexOf("\n"), sep = row ? gap.slice(gap[nl - 1] === "\r" ? nl - 1 : nl) : gap;
    // id phải là duy nhất trong trang: bản sao không mang theo.
    const ids = flatIds(el).sort((a, b) => b.at - a.at);
    let copy = cut;
    for (const a of ids) {
      let from = a.at - el.at;
      while (/\s/.test(copy[from - 1])) from--;
      copy = copy.slice(0, from) + copy.slice(a.end - el.at);
    }
    return done(s, { path: s.path, from: el.end, to: el.end, text: sep + copy }, via);
  }
  const from = kin.indexOf(el);
  if (kin.length !== p.of || from !== p.nth || kin.some((k) => k.expr || k.loop)) return ask("loop");
  if (op.to < 0 || op.to >= kin.length) return ask("gone");
  // Đổi chỗ nội dung giữa các ô, khoảng trắng giữa chúng đứng yên: thụt dòng và dòng trống không xê dịch.
  const next = [...kin];
  next.splice(op.to, 0, ...next.splice(from, 1));
  const edits = kin.flatMap((k, i) => (next[i] === k ? []
    : [{ path: s.path, from: k.at, to: k.end, text: s.text.slice(next[i].at, next[i].end) }]));
  return done(s, edits, via);
}
const flatIds = (e: El): { at: number; end: number }[] => [...e.attrs.filter((a) => a.name === "id"),
  ...e.kids.flatMap(flatIds)];
