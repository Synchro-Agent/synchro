// Tìm các phần tử JSX và các chuỗi chữ trong tệp JS / TS, kèm vị trí ký tự. Không phải bộ phân tích đầy đủ: chỉ đi qua
// chuỗi, chú thích, biểu thức chính quy, ngoặc cho đúng, rồi đọc JSX theo đúng ngữ pháp của nó. Đọc không khớp thì coi
// đó là phép so sánh hay kiểu TypeScript, không đoán.
import { read } from "./text";
import type { Attr, Bit, El } from "./tree";

export type Str = Bit & { key?: string };
export type Jsx = { els: El[]; strs: Str[] };
const ID = /[A-Za-z_$][\w$]*/y;
const TAG = /[A-Za-z_$][\w$-]*(?:[.:][A-Za-z_$][\w$-]*)*/y;
const ATTR = /[A-Za-z_$][\w$:-]*/y;
const SPACE = /\s/;
// Sau các từ này là một biểu thức mới: "<" mở JSX, "/" mở biểu thức chính quy.
const LEAD = new Set(["return", "default", "case", "do", "else", "typeof", "void", "in", "of", "await", "yield", "new",
  "delete", "throw", "extends"]);

class Bad extends Error {}

export function parseJsx(src: string): Jsx {
  const n = src.length, els: El[] = [], strs: Str[] = [];
  const skip = (i: number): number => {
    for (;;) {
      while (i < n && SPACE.test(src[i])) i++;
      if (src.startsWith("//", i)) { const e = src.indexOf("\n", i); i = e === -1 ? n : e + 1; }
      else if (src.startsWith("/*", i)) { const e = src.indexOf("*/", i + 2); i = e === -1 ? n : e + 2; }
      else return i;
    }
  };
  const quoted = (i: number): number => {
    const q = src[i];
    for (let k = i + 1; k < n; k++) {
      if (src[k] === "\\") k++;
      else if (src[k] === q) return k;
      else if (src[k] === "\n") break;
    }
    throw new Bad();
  };
  /** Chuỗi `…`: hết ở đâu, và có ${} không. */
  const template = (i: number, up: El | null, loop: boolean): { end: number; code: boolean } => {
    let code = false;
    for (let k = i + 1; k < n; k++) {
      if (src[k] === "\\") k++;
      else if (src[k] === "`") return { end: k, code };
      else if (src.startsWith("${", k)) { code = true; k = walk(k + 2, "}", up, loop); }
    }
    throw new Bad();
  };
  const regex = (i: number): number => {
    let set = false;
    for (let k = i + 1; k < n; k++) {
      const c = src[k];
      if (c === "\\") k++;
      else if (c === "\n") return -1;
      else if (c === "[") set = true;
      else if (c === "]") set = false;
      else if (c === "/" && !set) return k;
    }
    return -1;
  };
  /** Đi qua mã JS từ i tới dấu đóng close; trả vị trí của dấu đó (hoặc hết tệp khi close rỗng). */
  const walk = (i: number, close: string, up: El | null, loop: boolean): number => {
    // lead: chỗ đang đứng nhận một giá trị mới. word: từ ngay trước ngoặc, để biết ngoặc của .map( hay if (.
    let lead = true, word = "", key = "";
    const open: { c: string; loop: boolean; head: boolean }[] = [];
    const inLoop = () => loop || open.some((o) => o.loop);
    while (i < n) {
      const c = src[i];
      if (SPACE.test(c)) { i++; continue; }
      if (c === "/" && (src[i + 1] === "/" || src[i + 1] === "*")) { i = skip(i); continue; }
      if (!open.length && c === close) return i;
      if (c === "\"" || c === "'") {
        const e = quoted(i);
        strs.push({ from: i + 1, to: e, lang: "js", q: c, ...(key ? { key } : {}) });
        i = e + 1; lead = false; word = "";
        continue;
      }
      if (c === "`") {
        const t = template(i, up, inLoop());
        if (!t.code) strs.push({ from: i + 1, to: t.end, lang: "js", q: "`", ...(key ? { key } : {}) });
        i = t.end + 1; lead = false; word = "";
        continue;
      }
      if (c === "/" && lead) {
        const e = regex(i);
        if (e !== -1) { i = e + 1; while (/[a-z]/.test(src[i] ?? "")) i++; lead = false; continue; }
      }
      if (c === "<" && lead && /[A-Za-z_$>]/.test(src[i + 1] ?? "")) {
        const was = strs.length, had = up ? up.kids.length : els.length;
        try {
          i = element(i, up, inLoop(), true);
          lead = false; word = "";
          continue;
        } catch (e) {
          if (!(e instanceof Bad)) throw e;
          // Không phải JSX (kiểu tổng quát, phép so sánh): bỏ những gì vừa ghi nhầm.
          strs.length = was; (up ? up.kids : els).length = had;
        }
      }
      ID.lastIndex = i;
      const m = ID.exec(src);
      if (m) {
        word = m[0]; i += word.length; lead = LEAD.has(word) && src[i - word.length - 1] !== ".";
        const k = skip(i);
        if (src[k] === ":" && src[k + 1] !== ":") key = word;
        continue;
      }
      if (/\d/.test(c)) { while (i < n && /[\w.]/.test(src[i])) i++; lead = false; word = ""; continue; }
      if (c === "(" || c === "[" || c === "{") {
        const each = c === "(" && /^(?:map|flatMap|forEach|from)$/.test(word) && src[i - word.length - 1] === ".";
        open.push({ c, loop: each, head: c === "(" && /^(?:if|while|for|switch)$/.test(word) });
        i++; lead = true; word = ""; key = "";
        continue;
      }
      if (c === ")" || c === "]" || c === "}") {
        const o = open.pop();
        if (!o) { if (close) throw new Bad(); i++; continue; }
        lead = c === "}" || o.head; i++; word = "";
        continue;
      }
      // x++ < y và a! < b: vẫn là sau một giá trị.
      if ((c === "+" || c === "-") && src[i + 1] === c) { i += 2; continue; }
      if (c === "!" && !lead && src[i + 1] !== "=") { i++; continue; }
      if (c === "," || c === ";") key = "";
      lead = c !== "."; word = c === "." ? word : ""; i++;
    }
    if (close) throw new Bad();
    return n;
  };
  const attrs = (from: number): { list: Attr[]; end: number; self: boolean } => {
    const list: Attr[] = [];
    let i = from;
    for (;;) {
      i = skip(i);
      if (src[i] === ">") return { list, end: i + 1, self: false };
      if (src[i] === "/" && src[i + 1] === ">") return { list, end: i + 2, self: true };
      if (src[i] === "{") {
        const k = skip(i + 1);
        if (!src.startsWith("...", k)) throw new Bad();
        const e = walk(k + 3, "}", null, false);
        list.push({ name: "...", at: i, end: e + 1, from: i, to: e + 1, q: "{", value: null });
        i = e + 1;
        continue;
      }
      ATTR.lastIndex = i;
      const m = ATTR.exec(src);
      if (!m) throw new Bad();
      const at = i;
      i += m[0].length;
      let j = skip(i);
      if (src[j] !== "=") { list.push({ name: m[0], at, end: i, from: i, to: i, q: "", value: "" }); continue; }
      j = skip(j + 1);
      const q = src[j];
      if (q === "\"" || q === "'") {
        const e = src.indexOf(q, j + 1);
        if (e === -1) throw new Bad();
        list.push({ name: m[0], at, end: e + 1, from: j + 1, to: e, q, value: read(src, j + 1, e, "jsxattr", false) });
        strs.push({ from: j + 1, to: e, lang: "jsxattr", q, key: m[0] });
        i = e + 1;
        continue;
      }
      if (q !== "{") throw new Bad();
      const was = strs.length;
      const e = walk(j + 1, "}", null, false);
      const s = strs.length === was + 1 ? strs[was] : null;
      // className={"a b"} cũng là chữ có sẵn, như className="a b".
      const only = s && skip(j + 1) === s.from - 1 && skip(s.to + 1) === e ? s : null;
      if (only) list.push({ name: m[0], at, end: e + 1, from: only.from, to: only.to, q: only.q,
        value: read(src, only.from, only.to, "js", false) });
      else list.push({ name: m[0], at, end: e + 1, from: j + 1, to: e, q: "{", value: null });
      i = e + 1;
    }
  };
  const element = (at: number, up: El | null, loop: boolean, expr: boolean): number => {
    const frag = src[at + 1] === ">";
    TAG.lastIndex = at + 1;
    const m = frag ? null : TAG.exec(src);
    if (!frag && !m) throw new Bad();
    const name = m?.[0] ?? "";
    // <Dropdown<Kind> …>: bỏ qua phần kiểu, thuộc tính bắt đầu sau nó.
    let head = at + 1 + name.length;
    if (src[head] === "<") for (let deep = 0; ; head++) {
      if (head >= n || src[head] === ";") throw new Bad();
      if (src[head] === "<") deep++;
      else if (src[head] === ">" && src[head - 1] !== "=" && !--deep) { head++; break; }
    }
    const got = frag ? { list: [], end: at + 2, self: false } : attrs(head);
    const e: El = { name, lang: "jsx", at, name1: head, open: got.end, shut: got.end, end: got.end,
      attrs: got.list, kids: [], bits: [], up, code: false, loop, expr };
    // Mảnh <>…</> không có trên trang: con của nó là con của phần tử bọc ngoài.
    const host = frag ? { ...e, up } : e;
    if (!frag) (up ? up.kids : els).push(e);
    if (got.self) return got.end;
    let i = got.end;
    for (;;) {
      if (i >= n) throw new Bad();
      if (src[i] === "<") {
        if (src[i + 1] === "/") {
          let k = i + 2;
          while (SPACE.test(src[k] ?? "")) k++;
          if (!src.startsWith(name, k)) throw new Bad();
          k += name.length;
          while (SPACE.test(src[k] ?? "")) k++;
          if (src[k] !== ">") throw new Bad();
          e.shut = i; e.end = k + 1;
          if (frag) lift(host, up);
          return e.end;
        }
        i = element(i, frag ? up : e, loop, frag && expr && !up);
        continue;
      }
      if (src[i] === "{") {
        const was = strs.length, k = skip(i + 1);
        const end = walk(i + 1, "}", frag ? up : e, loop);
        const s = strs.length === was + 1 ? strs[was] : null;
        if (k === end) { /* chỉ là chú thích, không hiện gì */ }
        else if (s && k === s.from - 1 && skip(s.to + 1) === end) host.bits.push({ ...s });
        else host.code = true;
        i = end + 1;
        continue;
      }
      let k = i;
      while (k < n && src[k] !== "<" && src[k] !== "{") k++;
      if (src.slice(i, k).trim()) host.bits.push({ from: i, to: k, lang: "jsx", q: "" });
      i = k;
    }
  };
  const lift = (f: El, up: El | null) => {
    if (!up) return;
    up.bits.push(...f.bits); up.code ||= f.code;
  };
  try {
    walk(0, "", null, false);
  } catch (e) {
    if (!(e instanceof Bad)) throw e;
    // Tệp viết theo cách bộ đọc này không hiểu: giữ phần đã đọc được, phần sau coi như không có.
  }
  return { els, strs };
}
