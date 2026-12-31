// Công thức KaTeX (MathML) → cây phương trình của Word (OMML), để tệp .docx có công thức thật, bấm vào sửa được. Chạy ở
// trình duyệt (cần DOM); máy chủ kiểm từng thẻ rồi mới ghi vào tệp (server/mddocx.ts).
/** [thẻ, giá trị m:val, ...con]. Chữ chỉ nằm trong m:t. */
export type MathTree = [tag: string, val: string | null, ...kids: (MathTree | string)[]];

const T = (tag: string, ...kids: (MathTree | string)[]): MathTree => [tag, null, ...kids];
const V = (tag: string, val: string): MathTree => [tag, val];
// Ô trống mà để rỗng thì Word vẽ một ô vuông chấm chấm: đặt một ký tự không có bề rộng.
const BLANK = "\u200b", THIN = "\u2009", APPLY = "\u2061";
const NARY = /^[∫∬∭∮∯∰∑∏∐⋀⋁⋂⋃⨀⨁⨂⨄⨆]$/;
// Vế của tổng, tích phân dừng trước dấu quan hệ: ∫ x dx = 1/3 thì "= 1/3" nằm ngoài.
const RELATION = /^[=≠<>≤≥≈≡∼≃≅∝∈∉⊂⊆⊃⊇→⇒⇔↦⟹⟺,;]$/;
const ACCENT: Record<string, string> = { "^": "\u0302", "ˆ": "\u0302", "~": "\u0303", "˜": "\u0303", "¯": "\u0304",
  "ˉ": "\u0304", "˘": "\u0306", "˙": "\u0307", "¨": "\u0308", "ˇ": "\u030c", "ˊ": "\u0301", "´": "\u0301",
  "ˋ": "\u0300", "`": "\u0300", "˚": "\u030a", "→": "\u20d7", "⃗": "\u20d7", "←": "\u20d6", "↔": "\u20e1" };
const SCRIPT: Record<string, [scr: string | null, sty: string]> = {
  normal: [null, "p"], italic: [null, "i"], bold: [null, "b"], "bold-italic": [null, "bi"],
  "double-struck": ["double-struck", "p"], script: ["script", "p"], "bold-script": ["script", "b"],
  fraktur: ["fraktur", "p"], "bold-fraktur": ["fraktur", "b"], "sans-serif": ["sans-serif", "p"],
  "bold-sans-serif": ["sans-serif", "b"], "sans-serif-italic": ["sans-serif", "i"],
  monospace: ["monospace", "p"] };

const name = (e: Element | undefined) => e?.localName.toLowerCase() ?? "";
const text = (e: Element | undefined) => (e?.textContent ?? "").trim();
const kids = (e: Element) => [...e.children].filter((c) => !/^annotation/.test(name(c)));
/** Bỏ các vỏ chỉ có một con: mrow, mstyle… quanh một ký hiệu. */
const bare = (e: Element | undefined): Element | undefined => {
  let x = e;
  while (x && /^(mrow|mstyle|mpadded|semantics)$/.test(name(x)) && kids(x).length === 1) x = kids(x)[0];
  return x;
};

const run = (s: string, sty?: string | null, scr?: string | null): MathTree => {
  const pr = [...(scr ? [V("m:scr", scr)] : []), ...(sty ? [V("m:sty", sty)] : [])];
  return T("m:r", ...(pr.length ? [T("m:rPr", ...pr)] : []), T("m:t", s));
};
const box = (tag: string, e: Element | undefined): MathTree => {
  const inner = e ? row([e]) : [];
  return T(tag, ...(inner.length ? inner : [run(BLANK)]));
};
const full = (e: MathTree[]) => T("m:e", ...(e.length ? e : [run(BLANK)]));
const nary = ([chr, limLoc, sub, sup]: Big, e: MathTree[]) => T("m:nary",
  T("m:naryPr", V("m:chr", chr), V("m:limLoc", limLoc),
    ...(sub ? [] : [V("m:subHide", "1")]), ...(sup ? [] : [V("m:supHide", "1")])),
  sub ? box("m:sub", sub) : T("m:sub"), sup ? box("m:sup", sup) : T("m:sup"), full(e));
const fenced = (open: string, close: string, e: MathTree[]) =>
  T("m:d", T("m:dPr", V("m:begChr", open), V("m:endChr", close)), full(e));
const isFence = (e: Element | undefined) =>
  name(e) === "mo" && e!.getAttribute("fence") === "true" && !e!.hasAttribute("minsize");

/** Toán tử lớn có cận: ký hiệu, chỗ đặt cận, cận dưới, cận trên. */
type Big = [chr: string, limLoc: string, sub: Element | undefined, sup: Element | undefined];
function big(e: Element): Big | null {
  const n = name(e), c = kids(e);
  if (n === "mo" && NARY.test(text(e))) return [text(e), "subSup", undefined, undefined];
  if (!/^(msub|msup|msubsup|munder|mover|munderover)$/.test(n)) return null;
  const op = bare(c[0]);
  if (name(op) !== "mo" || !NARY.test(text(op))) return null;
  const low = !/^(msup|mover)$/.test(n), both = /^(msubsup|munderover)$/.test(n);
  const place = /^m(under|over)/.test(n) ? "undOvr" : "subSup";
  return [text(op), place, low ? c[1] : undefined, both ? c[2] : low ? undefined : c[1]];
}

/** Chữ trong \text{…}. KaTeX tách "à" thành a và dấu huyền: ghép lại thành một chữ. */
function plain(e: Element): string | null {
  if (name(e) === "mtext") return e.textContent ?? "";
  const [base, mark] = kids(e), dot = ACCENT[text(bare(mark))];
  return name(e) === "mover" && dot && name(bare(base)) === "mtext" ? (text(base) + dot).normalize("NFC") : null;
}

function row(list: Element[]): MathTree[] {
  const out: MathTree[] = [];
  for (let i = 0; i < list.length; i++) {
    let say = "", k = i;
    for (let t; k < list.length && (t = plain(list[k])) !== null; k++) say += t;
    if (k > i) { if (say) out.push(run(say, "p")); i = k - 1; continue; }
    const b = big(list[i]);
    if (!b) { out.push(...node(list[i])); continue; }
    let j = i + 1;
    while (j < list.length && !(name(list[j]) === "mo" && RELATION.test(text(list[j])))) j++;
    out.push(nary(b, row(list.slice(i + 1, j))));
    i = j - 1;
  }
  return out;
}

function matrix(e: Element): MathTree {
  const rows = kids(e).map((r) => kids(r)), n = Math.max(1, ...rows.map((r) => r.length));
  const align = (e.getAttribute("columnalign") ?? "").split(/\s+/);
  const cols = Array.from({ length: n }, (_, i) => T("m:mc", T("m:mcPr", V("m:count", "1"),
    V("m:mcJc", /^(left|right)$/.test(align[i] ?? "") ? align[i] : "center"))));
  // Các dòng canh theo dấu bằng: hai cột liền nhau, không chừa khoảng.
  const tight = /^0(em)?\b/.test(e.getAttribute("columnspacing") ?? "");
  const gap = tight ? [V("m:cGpRule", "3"), V("m:cGp", "0")] : [];
  return T("m:m", T("m:mPr", V("m:plcHide", "1"), ...gap, T("m:mcs", ...cols)),
    ...rows.map((r) => T("m:mr", ...Array.from({ length: n }, (_, i) => box("m:e", r[i])))));
}

function over(base: Element | undefined, mark: Element | undefined, top: boolean): MathTree {
  const m = bare(mark), ch = name(m) === "mo" ? text(m) : "";
  if (/^[‾¯_]$/.test(ch) && (m!.getAttribute("stretchy") === "true" || !top)) {
    return T("m:bar", T("m:barPr", V("m:pos", top ? "top" : "bot")), box("m:e", base));
  }
  if (/^[⏞⏟⏠⏡]$/.test(ch)) {
    const pr = T("m:groupChrPr", V("m:chr", ch), V("m:pos", top ? "top" : "bot"), V("m:vertJc", top ? "bot" : "top"));
    return T("m:groupChr", pr, box("m:e", base));
  }
  if (top && ACCENT[ch] && mark!.parentElement?.getAttribute("accent") === "true") {
    return T("m:acc", T("m:accPr", V("m:chr", ACCENT[ch])), box("m:e", base));
  }
  return T(top ? "m:limUpp" : "m:limLow", box("m:e", base), box("m:lim", mark));
}

function node(e: Element): MathTree[] {
  const c = kids(e), s = text(e), n = name(e);
  switch (n) {
    case "mi": {
      if (!s) return [];
      // Một chữ cái không ghi kiểu: Word tự để nghiêng. Tên hàm (sin, lim) đứng thẳng.
      const v = SCRIPT[e.getAttribute("mathvariant") ?? ([...s].length > 1 ? "normal" : "")];
      return [run(s, v?.[1], v?.[0])];
    }
    case "mn": {
      const v = SCRIPT[e.getAttribute("mathvariant") ?? "normal"] ?? SCRIPT.normal;
      return [run(s, v[1], v[0])];
    }
    case "mo":
      // Dấu "áp dụng hàm" không có hình: sin x cần một khoảng hẹp, không thì thành sinx.
      if (c.length) return row(c);
      return s === APPLY ? [run(THIN)] : s ? [run(s, "p")] : [];
    case "mspace": {
      const w = parseFloat(e.getAttribute("width") ?? "0");
      return w >= 0.9 ? [run("\u2003")] : w > 0 ? [run(THIN)] : [];
    }
    case "mfrac": {
      const bar = parseFloat(e.getAttribute("linethickness") ?? "1") === 0;
      return [T("m:f", ...(bar ? [T("m:fPr", V("m:type", "noBar"))] : []), box("m:num", c[0]), box("m:den", c[1]))];
    }
    case "msqrt": return [T("m:rad", T("m:radPr", V("m:degHide", "1")), T("m:deg"), full(row(c)))];
    case "mroot": return [T("m:rad", box("m:deg", c[1]), box("m:e", c[0]))];
    case "msub": return [T("m:sSub", box("m:e", c[0]), box("m:sub", c[1]))];
    case "msup": return [T("m:sSup", box("m:e", c[0]), box("m:sup", c[1]))];
    case "msubsup": return [T("m:sSubSup", box("m:e", c[0]), box("m:sub", c[1]), box("m:sup", c[2]))];
    case "mover": return [over(c[0], c[1], true)];
    case "munder": return [over(c[0], c[1], false)];
    case "munderover": {
      const low = T("m:limLow", box("m:e", c[0]), box("m:lim", c[1]));
      return [T("m:limUpp", T("m:e", low), box("m:lim", c[2]))];
    }
    case "mtable": return [matrix(e)];
    case "mphantom": return [T("m:phant", T("m:phantPr", V("m:show", "0")), full(row(c)))];
    case "menclose": {
      const how = e.getAttribute("notation") ?? "", framed = /\bbox\b/.test(how);
      const hide = framed ? [] : ["Top", "Bot", "Left", "Right"].map((x) => V(`m:hide${x}`, "1"));
      const lines: [RegExp, string][] = [[/horizontal/, "H"], [/updiagonal/, "BLTR"], [/downdiagonal/, "TLBR"]];
      const strike = lines.filter(([re]) => re.test(how)).map(([, x]) => V(`m:strike${x}`, "1"));
      if (!framed && !strike.length) return row(c);
      const pr = [...hide, ...strike];
      return [T("m:borderBox", ...(pr.length ? [T("m:borderBoxPr", ...pr)] : []), full(row(c)))];
    }
    default: {
      if (c.length > 1 && isFence(c[0])) {
        const last = c[c.length - 1], shut = isFence(last);
        return [fenced(text(c[0]), shut ? text(last) : "", row(c.slice(1, shut ? -1 : undefined)))];
      }
      return row(c);
    }
  }
}

/** Thẻ <math> → các phần tử nằm trong m:oMath. */
export const mathTree = (math: Element): MathTree[] => row(kids(math));
