"use client";
// Phần nối của khung chỉnh dùng chung (shared/visualedit) với giao diện web: bản dịch và icon. Levitate và khung
// artifact cùng dùng. Bản tiếng Anh nằm trong gói tải chậm này, không vào từ điển chung: nhiều chữ ngắn ("Trong",
// "Cỡ") có nghĩa khác ở chỗ khác.
import { VE_VI2EN } from "../shared/visualedit/texts";
import type { IconKey } from "../shared/visualedit/inspector";
import "../shared/visualedit/inspector.css";
import { getLang, tr } from "./i18n";
import type { IconSet } from "./iconset";
import { NAMES, PH, type IconName } from "./phosphor-data";

export const veText = (vi: string) => (getLang() === "en" ? VE_VI2EN[vi] ?? tr(vi) : vi);

const OF: Record<IconKey, IconName> = { earlier: "Arrow", later: "Arrow", copy: "Copy", trash: "Trash", image: "Image",
  send: "Arrow", chevron: "ChevronR", file: "File" };
/** Icon dạng chữ SVG (khung chỉnh không dùng React), theo bộ icon của nơi chứa. */
export const veIcon = (set: IconSet | null) => (k: IconKey, size: number): string => {
  const n = OF[k], ph = set?.names[n] ?? NAMES[n], g = set?.glyphs[ph] ?? PH[ph] ?? [];
  const inner = g.map(([t, a]) => `<${t} ${Object.entries(a).map(([x, v]) => `${x}="${v}"`).join(" ")}/>`).join("");
  return `<svg class="ph" data-ph="${ph}" width="${size}" height="${size}" viewBox="0 0 256 256" fill="currentColor"${
    k === "later" ? ' style="rotate:180deg"' : ""} aria-hidden="true">${inner}</svg>`;
};
/** Hộp chọn ảnh của máy; đóng mà không chọn thì trả null. */
export const chooseImage = () => new Promise<File | null>((ok) => {
  const i = document.createElement("input");
  i.type = "file"; i.accept = "image/*";
  i.addEventListener("change", () => ok(i.files?.[0] ?? null));
  i.addEventListener("cancel", () => ok(null));
  i.click();
});
