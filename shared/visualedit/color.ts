// Đổi qua lại giữa màu trong CSS và ô chọn màu (#rrggbb). Giữ kiểu viết của giá trị cũ khi ghi lại được.
const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");
const num = (s: string, full = 1) => (s.endsWith("%") ? (parseFloat(s) / 100) * full : parseFloat(s));
const ARGS = /[-+]?[\d.]+(?:e[-+]?\d+)?(?:%|deg|turn|rad)?/gi;

export type Rgba = { r: number; g: number; b: number; a: number };
export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n: number) => 255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))));
  return [f(0), f(8), f(4)];
}
export function rgbToHsl({ r, g, b }: Rgba): [number, number, number] {
  const [x, y, z] = [r / 255, g / 255, b / 255], hi = Math.max(x, y, z), lo = Math.min(x, y, z), d = hi - lo;
  const l = (hi + lo) / 2, s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const h = !d ? 0 : hi === x ? ((y - z) / d + 6) % 6 : hi === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return [h * 60, s, l];
}
function oklab(L: number, a: number, b: number): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const g = (v: number) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  return [g(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    g(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)];
}
const TRIPLE = /^\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%\s*$/;
export function parseColor(v: string): Rgba | null {
  const s = v.trim().toLowerCase();
  if (s === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (s === "white") return { r: 255, g: 255, b: 255, a: 1 };
  if (s === "black") return { r: 0, g: 0, b: 0, a: 1 };
  const h = /^#([\da-f]{3,8})$/.exec(s)?.[1];
  if (h && h.length !== 5 && h.length !== 7) {
    const f = h.length <= 4 ? [...h].map((c) => c + c).join("") : h;
    const p = (i: number) => parseInt(f.slice(i, i + 2), 16);
    return { r: p(0), g: p(2), b: p(4), a: f.length === 8 ? p(6) / 255 : 1 };
  }
  const t = TRIPLE.exec(s), fn = /^([a-z]+)\((.*)\)$/.exec(s);
  if (!t && !fn) return null;
  const n = t ? [t[1], `${t[2]}%`, `${t[3]}%`] : fn![2].match(ARGS) ?? [];
  if (n.length < 3) return null;
  const a = n[3] === undefined ? 1 : num(n[3]), kind = t ? "hsl" : fn![1].replace(/a$/, "");
  const deg = (x: string) => ((x.endsWith("turn") ? parseFloat(x) * 360 : parseFloat(x)) % 360 + 360) % 360;
  if (kind === "rgb") return { r: num(n[0], 255), g: num(n[1], 255), b: num(n[2], 255), a };
  if (kind === "hsl") {
    const pc = (x: string) => (x.endsWith("%") ? num(x) : parseFloat(x) / 100);
    const [r, g, b] = hslToRgb(deg(n[0]), pc(n[1]), pc(n[2]));
    return { r, g, b, a };
  }
  if (kind === "oklch") {
    const c = num(n[1], 0.4), w = (deg(n[2]) * Math.PI) / 180;
    const [r, g, b] = oklab(num(n[0]), c * Math.cos(w), c * Math.sin(w));
    return { r, g, b, a };
  }
  if (kind === "oklab") {
    const [r, g, b] = oklab(num(n[0]), num(n[1], 0.4), num(n[2], 0.4));
    return { r, g, b, a };
  }
  return null;
}
export const toHex = (c: Rgba) => `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}${c.a < 1 ? hex2(c.a * 255) : ""}`;

/** Viết màu mới theo kiểu của giá trị cũ: "222 47% 11%" giữ nguyên dạng ba số (thư viện giao diện ghép nó vào
 *  hsl()). */
export function like(old: string, hex: string): string {
  const c = parseColor(hex);
  if (!c) return hex;
  const [h, s, l] = rgbToHsl(c), r1 = (n: number) => String(Math.round(n * 10) / 10);
  if (TRIPLE.test(old)) {
    const sep = old.includes(",") ? ", " : " ";
    return `${r1(h)}${sep}${r1(s * 100)}%${sep}${r1(l * 100)}%`;
  }
  if (/^#[\dA-F]*[A-F][\dA-F]*$/.test(old.trim())) return toHex(c).toUpperCase();
  return toHex(c);
}
