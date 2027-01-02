// Dùng chung cho các view cục bộ của cầu nối: gọi kênh IPC qua preload cục bộ (window.synchroLocal, do nhóm shell lộ
// ra, chỉ có ở app://local/), dịch chuỗi tiếng Việt sang tiếng Anh theo ngôn ngữ của app, theo giao diện sáng/tối.
import { bridgeEn } from "../../src/i18n/bridge";
import type { SynchroLocal } from "../../src/preload/localapi";
import { drawGlyph } from "../kit/space";

type LocalApi = SynchroLocal;

const api = (): LocalApi => {
  if (!window.synchroLocal) throw new Error("View này chỉ chạy trong Synchro Desktop.");
  return window.synchroLocal;
};
export const invoke = <T>(channel: string, payload?: unknown) => api().invoke(channel, payload) as Promise<T>;
export const on = (channel: string, cb: (payload: unknown) => void) => api().on(channel, cb);

export const lang = (): "vi" | "en" =>
  window.synchroLocal?.lang?.() ?? (navigator.language.startsWith("vi") ? "vi" : "en");
/** Chuỗi gốc tiếng Việt; tiếng Anh lấy từ từ điển của cầu nối. {tên} được thay bằng vars. */
export function t(s: string, vars: Record<string, string | number> = {}) {
  const line = lang() === "en" ? bridgeEn(s) : s;
  // Bản dịch dạng "một|nhiều" chọn theo n, như trang web.
  const at = "n" in vars ? line.indexOf("|") : -1;
  const base = at < 0 ? line : String(vars.n) === "1" ? line.slice(0, at) : line.slice(at + 1);
  return base.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

let watched = false;
/**
 * Đặt giao diện sáng / tối theo hệ thống, và đổi theo khi người dùng đổi (khung sống suốt phiên, không tải lại). Đổi
 * ngôn ngữ thì trang tải lại: nhiều chữ chỉ dịch một lần lúc mở. Ngôn ngữ mới đi kèm địa chỉ để preload đọc ngay.
 */
export function applyTheme() {
  if (!watched) {
    watched = true;
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
    const born = lang();
    window.synchroLocal?.on("shell:look", (l) => {
      if ((l === "vi" || l === "en") && l !== born) location.search = `?lang=${l}`;
    });
  }
  const th = window.synchroLocal?.theme?.() ?? "system";
  if (th === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", th);
  document.documentElement.lang = lang();
}

/** Tạo phần tử gọn: h("button", { class: "btn", onclick }, "Chữ"). Chữ luôn là textContent (không chèn HTML). */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, unknown> = {},
  ...kids: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "class") el.className = String(v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of kids)
    if (c !== null && c !== undefined && c !== false) el.append(typeof c === "string" ? document.createTextNode(c) : c);
  return el;
}

/** Lời của lỗi cho người dùng: Electron bọc lỗi của tiến trình chính trong một câu tiếng Anh, chỉ giữ phần của mình. */
export const said = (e: unknown) => {
  console.error("[view]", e);
  return t(((e as Error)?.message ?? String(e)).replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, ""));
};
export function fail(e: unknown) {
  const text = said(e);
  const box = document.getElementById("err");
  if (box) box.textContent = text;
}

/** Thay toàn bộ nội dung của el; bỏ qua mục rỗng (phần chỉ hiện khi có điều kiện). */
export function mount(el: HTMLElement, ...kids: (Node | string | null | undefined | false)[]) {
  el.replaceChildren(...kids.filter((k): k is Node | string => k !== null && k !== undefined && k !== false));
}

const SVG_NS = "http://www.w3.org/2000/svg";
/** Biểu tượng Phosphor của web (cùng bộ với giao diện Synchro), tô bằng currentColor, nét theo chữ bên cạnh (font.css). */
export function icon(name: string, size = 16): SVGSVGElement {
  const s = document.createElementNS(SVG_NS, "svg");
  s.setAttribute("viewBox", "0 0 256 256");
  s.setAttribute("width", String(size));
  s.setAttribute("height", String(size));
  s.classList.add("ph");
  s.style.setProperty("--ic", String(size));
  s.setAttribute("aria-hidden", "true");
  drawGlyph(s, name);
  return s;
}
