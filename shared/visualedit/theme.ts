// Bộ màu, chữ, bo góc của cả dự án: đọc các biến CSS có sẵn trong :root, [data-theme], .dark và @theme, và chỉ đổi giá
// trị của biến đã có. Không có biến thì khung mời nhờ model gom lại, chứ không tự dựng.
import { rules } from "./css";
import { parseColor } from "./color";
import { treeOf } from "./source";
import type { Edit, Project } from "./types";

export type VarKind = "color" | "font" | "radius" | "space" | "other";
export type Var = { name: string; value: string; kind: VarKind; path: string; from: number; to: number;
  /** Bộ chọn chứa nó, và nó có thuộc bộ màu tối không. */
  at: string; dark: boolean };

const kind = (name: string, value: string): VarKind => {
  const n = name.toLowerCase(), v = value.trim();
  if (parseColor(v)) return "color";
  if (/font(?!-(?:size|weight))|typeface/.test(n) && /[a-z]/i.test(v)
    && !/^[\d.]+(?:px|rem|em)?$/.test(v)) return "font";
  if (/^-?[\d.]+(?:px|rem|em)$/.test(v)) {
    if (/radi|round/.test(n)) return "radius";
    if (/spac|gap|pad|gutter|inset|margin/.test(n)) return "space";
  }
  return "other";
};
const DATA = "\\[data-(?:theme|mode|color-scheme)[^\\]]*\\]";
const ROOT = new RegExp(`^(?::root|html|body|:host|@theme\\b.*|(?::root|html)?(?:\\.(?:dark|light)|${DATA}))$`, "i");

export function vars(pr: Project): Var[] {
  const page = pr.page ? pr.files.find((f) => f.path === pr.page) : undefined;
  const out: Var[] = [];
  for (const f of pr.files) {
    // <style> của trang khác không thuộc trang đang xem.
    if (page && f !== page && !/\.css$/i.test(f.path)) continue;
    for (const { from, to } of treeOf(f).css) for (const r of rules(f.text, from, to)) {
      const sels = r.sel.split(",").map((x) => x.trim());
      if (!sels.some((x) => ROOT.test(x))) continue;
      const dark = r.at.some((a) => /prefers-color-scheme\s*:\s*dark/i.test(a)) || sels.every((x) => /dark/i.test(x));
      for (const d of r.decls) if (d.prop.startsWith("--")) {
        const value = f.text.slice(d.from, d.to);
        out.push({ name: d.prop, value, kind: kind(d.prop, value), path: f.path, from: d.from, to: d.to, at: sels[0],
          dark });
      }
    }
  }
  return out;
}
/** Đổi giá trị của các biến đã có. Biến không còn đúng chỗ thì bỏ qua: nơi gọi đọc lại rồi thử lại. */
export function setVars(pr: Project, want: { name: string; at: string; path: string; dark: boolean;
  value: string }[]): Edit[] {
  const all = vars(pr);
  return want.flatMap((w) => {
    const v = all.findLast((x) => x.name === w.name && x.at === w.at && x.path === w.path && x.dark === w.dark);
    return !v || v.value === w.value || !w.value.trim() || /[;{}<>\\]|\/\*/.test(w.value) ? []
      : [{ path: v.path, from: v.from, to: v.to, text: w.value }];
  });
}
/** Nhân một độ dài, giữ đơn vị. */
export function scale(value: string, k: number): string {
  const m = /^(-?[\d.]+)([a-z]+)$/i.exec(value.trim());
  return m ? `${Math.round(Number(m[1]) * k * 1000) / 1000}${m[2]}` : value;
}

const GENERIC = new RegExp("^(?:inherit|initial|unset|serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+"
  + "|-apple-system|)$", "i");
// font: 500 17px/1.6 "Inter", sans-serif → chỉ phần tên phông. Từ khóa (inherit, menu…) thì không có tên nào.
const FAMILY = /^(?:[^,]*?\s)?[\d.]+(?:px|r?em|%|pt|v[wh]|ch)(?:\s*\/\s*[\w.%]+)?\s+([\s\S]+)$/;
/** Phông mà dự án đang nạp hay đang dùng: chỉ gợi ý phông chắc chắn hiện được trên trang. */
export function fonts(pr: Project): string[] {
  const out = new Map<string, string>();
  const put = (v: string) => {
    const name = v.split(",")[0].trim().replace(/^["']|["']$/g, "");
    if (!GENERIC.test(name) && !/[(){}<>]/.test(name) && !out.has(name.toLowerCase())) out.set(name.toLowerCase(),
      v.trim());
  };
  for (const f of pr.files) {
    for (const { from, to } of treeOf(f).css) for (const r of rules(f.text, from, to)) for (const d of r.decls) {
      const v = f.text.slice(d.from, d.to);
      if (d.prop === "font") put(FAMILY.exec(v.trim())?.[1] ?? "");
      else if (d.prop === "font-family" || kind(d.prop, v) === "font") put(v);
    }
    for (const m of f.text.matchAll(/@font-face\s*\{[^}]*font-family\s*:\s*([^;}]+)/g)) put(m[1]);
    // Google Fonts: ...css2?family=Inter:wght@400;600&family=Lora
    for (const m of f.text.matchAll(/fonts\.googleapis\.com\/css2?\?([^"')\s]+)/g))
      for (const q of m[1].matchAll(/family=([^&:]+)/g)) put(`"${decodeURIComponent(q[1].replace(/\+/g,
        " "))}", sans-serif`);
  }
  return [...out.values()].slice(0, 24);
}
