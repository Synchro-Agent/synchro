// Khung Mac nằm cạnh trang chat hay cạnh Levitate. Cạnh Levitate thì khung giữ chữ, cỡ và icon của Levitate, kể cả khi
// giao diện chung của Synchro đổi: <html data-space="levitate"> bật tệp levitate.css của khung, icon lấy từ bộ riêng.
import { LEVITATE_ICONS } from "../../../ui/levitateicons";
import { NAMES, PH } from "../../../ui/phosphor-data";

type Glyph = [string, Record<string, string>][];
const inLevitate = () => document.documentElement.dataset.space === "levitate";

const SVG_NS = "http://www.w3.org/2000/svg";
/** Vẽ hình của icon name vào thẻ svg, và nhớ tên để vẽ lại khi khung chuyển giữa hai không gian. */
export function drawGlyph(svg: SVGSVGElement, name: string): void {
  const own = inLevitate() ? LEVITATE_ICONS.names[name as keyof typeof NAMES] : undefined;
  const ph = (NAMES as Record<string, string>)[name];
  const els: Glyph = (own && LEVITATE_ICONS.glyphs[own]) || (ph && PH[ph]) || [];
  svg.dataset.icon = name;
  svg.replaceChildren(...els.map(([tag, attrs]) => {
    const e = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  }));
}

/** Theo không gian đang mở ở trang web (kênh panel:space của tiến trình chính). css: levitate.css của khung này. */
export function followSpace(css: string): void {
  const local = window.synchroLocal;
  if (!local) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = css;
  // Khung vẽ bằng canvas (terminal) không đọc biến CSS: báo để nó lấy lại màu, kể cả khi levitate.css nạp xong sau.
  const repaint = () => void dispatchEvent(new Event("synchro-palette"));
  link.addEventListener("load", repaint);
  document.head.append(link);
  const set = (v: unknown) => {
    const was = inLevitate();
    if (v === "levitate") document.documentElement.dataset.space = v;
    else delete document.documentElement.dataset.space;
    if (was !== inLevitate())
      for (const s of document.querySelectorAll<SVGSVGElement>("svg[data-icon]")) drawGlyph(s, s.dataset.icon ?? "");
    repaint();
  };
  // Màu của Levitate lúc này (người dùng đổi được bảng màu): có bảng màu là khung nằm trong trang, nên theo cả phông.
  const paint = (v: unknown) => {
    const root = document.documentElement, p = v as Record<string, string> | null;
    for (const k of ["bg", "card", "text", "border", "accent"]) {
      if (p?.[k]) root.style.setProperty(`--lv-${k}`, p[k]);
      else root.style.removeProperty(`--lv-${k}`);
    }
    root.toggleAttribute("data-inpage", !!p);
    repaint();
  };
  local.on("panel:palette", paint);
  local.invoke("panel:palette").then(paint, (e: unknown) => console.warn("[khung] chưa có bảng màu:", e));
  local.on("panel:space", set);
  local.invoke("panel:space").then(set, (e: unknown) => console.warn("[khung] không rõ đang ở không gian nào:", e));
}
