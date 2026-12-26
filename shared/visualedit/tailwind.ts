// Đổi kiểu bằng lớp Tailwind: một từ đổi lấy một từ, giữ nguyên thứ tự và mọi từ khác. Từ có tiền tố (md:, dark:) chỉ
// bị đổi khi nó là từ đang có hiệu lực ở bề rộng và chế độ sáng tối đang xem.
import { isColor } from "./css";
import { words } from "./tree";

const SIZES: Record<string, string> = { "12px": "xs", "14px": "sm", "16px": "base", "18px": "lg", "20px": "xl",
  "24px": "2xl", "30px": "3xl", "36px": "4xl", "48px": "5xl", "60px": "6xl", "72px": "7xl", "96px": "8xl",
  "128px": "9xl" };
const WEIGHTS: Record<string, string> = { 100: "thin", 200: "extralight", 300: "light", 400: "normal", 500: "medium",
  600: "semibold", 700: "bold", 800: "extrabold", 900: "black" };
const ROUND: Record<string, string> = { "0px": "none", "2px": "xs", "4px": "sm", "6px": "md", "8px": "lg",
  "12px": "xl", "16px": "2xl", "24px": "3xl", "9999px": "full" };
const COLORS = "inherit|current|transparent|black|white|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime"
  + "|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|mauve|olive|mist|taupe";
const BREAK: Record<string, number> = { sm: 640, md: 768, lg: 1024, xl: 1280, "2xl": 1536 };
const SIZE_NAME = "(?:xs|sm|base|lg|xl|\\d?xl)(?:/[\\w.[\\]-]+)?";
const NUM = "(?:px|\\d+(?:\\.\\d+)?|\\[[^\\]]*\\]|\\([^)]*\\)|auto)";
// Từ nào quyết định thuộc tính nào. Màu tự đặt của dự án (text-primary) nhận ra bằng cách loại các nghĩa khác của
// text-.
const LEN = "\\[(?:length:)?[\\d.]+(?:px|rem|em|%|vw|pt).*\\]|\\[(?:clamp|calc|min|max)\\(.*";
const NOT_COLOR = `(?:${SIZE_NAME}|left|center|right|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip`
  + `|shadow.*|${LEN})`;
const NOT_BG = "(?:linear|gradient|radial|conic|none|cover|contain|auto|fixed|local|scroll|center|top|left|right|bottom"
  + "|repeat|no-repeat|clip|origin|blend|\\[url)";
const HEFT = "(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black|\\d+|\\[\\d+\\])";
const side = (p: string, s: string) => new RegExp(`^-?${p}(?:${s})-${NUM}$`);
const GROUP: Record<string, RegExp> = {
  color: new RegExp(`^text-(?!${NOT_COLOR}$).+$`),
  "background-color": new RegExp(`^bg-(?!${NOT_BG}).+$`),
  "font-size": new RegExp(`^text-(?:${SIZE_NAME}|${LEN})$`),
  "font-weight": new RegExp(`^font-${HEFT}$`),
  "font-family": new RegExp(`^font-(?!(?:${HEFT}|stretch.*)$).+$`),
  "line-height": /^leading-.+$/, "letter-spacing": /^-?tracking-.+$/,
  "text-align": /^text-(?:left|center|right|justify|start|end)$/,
  gap: side("gap", ""), "border-radius": /^rounded(?:-(?:xs|sm|md|lg|xl|\dxl|full|none|\[.*\]|\(.*\)))?$/,
  opacity: /^opacity-.+$/,
};
for (const p of ["padding", "margin"]) {
  const c = p[0];
  GROUP[p] = side(c, "");
  for (const [s, k] of [["top", "t"], ["right", "r"], ["bottom", "b"], ["left", "l"]] as const)
    GROUP[`${p}-${s}`] = side(c, k);
}
// Từ rộng hơn vẫn phủ lên cạnh này: p-4 phủ mọi cạnh, px-4 phủ trái và phải.
const WIDER: Record<string, string> = { top: "y", bottom: "y", left: "x", right: "x" };

const arb = (v: string) => `[${v.trim().replace(/_/g, "\\_").replace(/\s+/g, "_")}]`;
/** Bậc khoảng cách: 4px mỗi bậc, có nửa bậc. */
function step(v: string): string | null {
  const m = /^(-?)([\d.]+)px$/.exec(v);
  if (!m) return v === "0" ? "0" : null;
  const n = Number(m[2]);
  return n === 1 ? "px" : n % 2 === 0 && n <= 384 ? String(n / 4) : null;
}
/** Từ Tailwind cho một giá trị; "" khi giá trị rỗng. */
export function word(prop: string, value: string): string | null {
  const v = value.trim(), ref = /^var\((--[\w-]+)\)$/.exec(v)?.[1];
  const pick = (head: string, name?: string | null) => (name ? `${head}-${name}` : `${head}-${arb(v)}`);
  const space = (head: string) => {
    const s = step(v), neg = v.startsWith("-");
    return v === "auto" ? `${head}-auto` : s !== null ? `${neg ? "-" : ""}${head}-${s}` : `${head}-${arb(v)}`;
  };
  // Biến màu khai trong @theme có lớp riêng: --color-primary → text-primary.
  const tint = (head: string) => (ref?.startsWith("--color-") ? `${head}-${ref.slice(8)}`
    : ref ? `${head}-[${v}]` : /^(?:transparent|black|white)$/.test(v) ? `${head}-${v}` : `${head}-${arb(v)}`);
  switch (prop) {
    case "color": return tint("text");
    case "background-color": return tint("bg");
    case "font-size": return pick("text", SIZES[v]);
    case "font-weight": return pick("font", WEIGHTS[v]);
    case "font-family": return ref?.startsWith("--font-") ? `font-${ref.slice(7)}` : `font-${arb(v)}`;
    case "line-height": return pick("leading", ({ 1: "none", 1.25: "tight", 1.375: "snug", 1.5: "normal", 1.625:
      "relaxed", 2: "loose" } as Record<string, string>)[v]);
    case "letter-spacing": return v === "0px" ? "tracking-normal" : `tracking-${arb(v)}`;
    case "text-align": return `text-${v}`;
    case "gap": return space("gap");
    case "border-radius": return pick("rounded", ROUND[v]);
    case "opacity": return `opacity-${Math.round(Number(v) * 100)}`;
    case "padding": return space("p");
    case "margin": return space("m");
    default: {
      const m = /^(padding|margin)-(\w)/.exec(prop);
      return m ? space(m[1][0] + m[2]) : null;
    }
  }
}

type W = { raw: string; mods: string[]; base: string; imp: boolean };
function cut(raw: string): W {
  const mods: string[] = [];
  let i = 0, deep = 0;
  for (let k = 0; k < raw.length; k++) {
    if (raw[k] === "[" || raw[k] === "(") deep++;
    else if (raw[k] === "]" || raw[k] === ")") deep--;
    else if (raw[k] === ":" && !deep) { mods.push(raw.slice(i, k)); i = k + 1; }
  }
  const b = raw.slice(i);
  return { raw, mods, base: b.replace(/^!|!$/g, ""), imp: b.startsWith("!") || b.endsWith("!") };
}
/** Tiền tố có hiệu lực lúc này không, và mạnh cỡ nào. -1: không. */
function live(mods: string[], vw: number, dark: boolean): number {
  let n = 0;
  for (const m of mods) {
    const max = /^max-(.+)$/.exec(m)?.[1];
    if (BREAK[m]) { if (vw < BREAK[m]) return -1; n += BREAK[m]; }
    else if (max && BREAK[max]) { if (vw >= BREAK[max]) return -1; n += 1; }
    else if (m === "dark") { if (!dark) return -1; n += 1e5; }
    else return -1;
  }
  return n;
}
export type Swap = { text: string; was: string; now: string };
/** Danh sách lớp sau khi đổi; null: không có gì đổi hay không viết được bằng Tailwind. */
export function swap(cls: string, prop: string, value: string, vw: number, dark: boolean): Swap | null {
  const re = GROUP[prop];
  const now = value ? word(prop, value) : "";
  if (!re || now === null) return null;
  const list = words(cls).map(cut);
  // Từ đứng sau thắng từ đứng trước chỉ khi cùng độ mạnh; Tailwind xếp theo bề rộng rồi tới dark.
  let best: W | null = null, top = -1;
  for (const w of list) {
    const p = re.test(w.base) ? live(w.mods, vw, dark) : -1;
    if (p >= 0 && p >= top) { best = w; top = p; }
  }
  if (best) {
    const mark = best.imp ? (best.raw.endsWith("!") ? [now, "!"] : ["!", now]).join("") : now;
    const next = now ? [...best.mods, mark].join(":") : "";
    if (next === best.raw) return null;
    // Đổi đúng chữ của từ đó trong chuỗi, giữ khoảng trắng và xuống dòng giữa các từ.
    const at = find(cls, best.raw);
    const text = next ? cls.slice(0, at) + next + cls.slice(at + best.raw.length)
      : (cls.slice(0, at) + cls.slice(at + best.raw.length)).replace(/^\s+$/, "").replace(/(\s)\s+$/, "$1");
    return { text, was: best.raw, now: next };
  }
  if (!now) return null;
  // Cạnh riêng đang được một từ rộng hơn có tiền tố quyết định: từ mới phải mang cùng tiền tố mới thắng được.
  const m = /^(padding|margin)-(\w+)$/.exec(prop);
  let mods: string[] = [], lead = -1;
  for (const w of list) {
    const over = m && (GROUP[m[1]].test(w.base) || new RegExp(`^-?${m[1][0]}${WIDER[m[2]]}-`).test(w.base));
    const p = over ? live(w.mods, vw, dark) : -1;
    if (p > lead) { lead = p; mods = w.mods; }
  }
  const add = [...mods, now].join(":");
  const tail = /\s*$/.exec(cls)![0], body = cls.slice(0, cls.length - tail.length);
  return { text: body ? `${body} ${add}${tail}` : add, was: "", now: add };
}
const find = (cls: string, w: string) => {
  for (let i = cls.indexOf(w); i !== -1; i = cls.indexOf(w, i + 1))
    if (!/\S/.test(cls[i - 1] ?? " ") && !/\S/.test(cls[i + w.length] ?? " ")) return i;
  return cls.length;
};
/** Danh sách lớp có vẻ viết bằng Tailwind không. */
const LOOKS = new RegExp(`^(?:flex|grid|block|hidden|relative|absolute|container|(?:items|justify)-[a-z]+`
  + `|(?:[pm][trblxy]?|gap|space-[xy]|[wh])-${NUM}|(?:text|bg|border)-(?:${COLORS})(?:-\\d+)?|text-${SIZE_NAME}`
  + "|rounded(?:-.+)?|font-(?:medium|semibold|bold|light))$");
export const looks = (list: string[]) => list.some((w) => LOOKS.test(cut(w).base));
export { isColor };
