// Dịch chuỗi của Synchro Desktop: chuỗi gốc tiếng Việt, tiếng Anh tra từ điển của ba nhóm. Dùng chung cho tiến trình
// chính (menu gốc, hộp thoại, thông báo) và các view cục bộ, nên tệp này không nhập electron.
import { VI2EN as SHELL } from "./shell";
import { bridgeEn, VI2EN as BRIDGE } from "./bridge";
import { VI2EN as MCPCU } from "./mcpcu";

export type Lang = "vi" | "en";

const DICT: Record<string, string> = { ...MCPCU, ...BRIDGE, ...SHELL };
let cur: Lang = "vi";
const subs = new Set<(l: Lang) => void>();

/** Ngôn ngữ ưu tiên của hệ điều hành ("vi-VN", "en-US"…) sang ngôn ngữ của app: chỉ tiếng Việt và tiếng Anh. */
export function pickLang(preferred: readonly string[]): Lang {
  for (const p of preferred) {
    const base = p.toLowerCase().split(/[-_]/)[0];
    if (base === "vi") return "vi";
    if (base === "en") return "en";
  }
  return "en";
}

export function lang(): Lang {
  return cur;
}

export function setLang(l: Lang): void {
  if (l === cur) return;
  cur = l;
  for (const f of subs) f(l);
}

export function onLang(f: (l: Lang) => void): () => void {
  subs.add(f);
  return () => subs.delete(f);
}

/** Thay {tên} bằng giá trị; tên không có trong vars giữ nguyên để lỗi thiếu biến nhìn thấy được. */
function fill(s: string, vars?: Record<string, string | number>): string {
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export function t(s: string, vars?: Record<string, string | number>, l: Lang = cur): string {
  if (l !== "en") return fill(s, vars);
  // Chuỗi có biến đã điền sẵn (tên tệp, số tệp của thẻ duyệt) không có trong từ điển: luật của cầu nối dịch được.
  const base = Object.prototype.hasOwnProperty.call(DICT, s) ? DICT[s] : bridgeEn(s);
  return fill(base, vars);
}
