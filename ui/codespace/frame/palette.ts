// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Màu đang dùng của Levitate (Prism đổi được theo bảng màu), gửi cho app để khung của app nằm trong trang cùng một màu.
// App chỉ nhận mã màu #rrggbb.
import type { DeskPalette } from "../../../shared/desktop/webapi";

const hex = (n: number) => Math.round(n).toString(16).padStart(2, "0");
/** Màu CSS bất kỳ (oklch, color-mix, có độ trong) thành #rrggbb, trộn lên nền under. */
function solid(css: string, under: [number, number, number] = [255, 255, 255]): [number, number, number] {
  const c = document.createElement("canvas");
  c.width = c.height = 1;
  const x = c.getContext("2d", { willReadFrequently: true });
  if (!x) return under;
  x.fillStyle = `rgb(${under.join(" ")})`;
  x.fillRect(0, 0, 1, 1);
  x.fillStyle = css;
  x.fillRect(0, 0, 1, 1);
  const [r, g, b] = x.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}
export function deskPalette(): DeskPalette {
  const s = getComputedStyle(document.documentElement), v = (n: string) => s.getPropertyValue(n).trim();
  const bg = solid(v("--background") || "#fff");
  const on = (n: string) => `#${solid(v(n) || "#888", bg).map(hex).join("")}`;
  return { bg: `#${bg.map(hex).join("")}`, card: on("--card"), text: on("--foreground"), border: on("--border"),
    accent: on("--primary") };
}
