"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Không còn bộ nạp Prism ở đây: Prism đến tab /code qua đường truyền thay CDP (ui/codespace/prismhost.ts,
// server/prismtransport.ts), do chính daemon upstream giao. Tệp này chỉ còn những gì ngăn kéo Cài đặt cũ của Levitate
// (ui/codespace/settings.tsx) còn gọi, cho tới khi ngăn kéo đó bị bỏ để Prism tự vẽ cài đặt của nó; cấu hình đi qua
// binding cài đặt của Prism (__agPrismSetting), tức qua daemon và config.json của tài khoản, không có kho riêng.

const BASE = "/code-space/prism/";
const DOCK_CSS = ["dock-tokens.css", "dock-layout.css", "dock-components.css"].map((f) => "vendor/prism-dock/" + f);

/** Bốn giao diện của Prism: hai nền tối (palette) và hai nền sáng (lightPreset). */
export type PrismTheme = "obsidian" | "warm" | "crystal" | "alabaster";
export const THEMES: { k: PrismTheme; label: string; dark: boolean }[] = [
  { k: "obsidian", label: "Obsidian Dark", dark: true },
  { k: "warm", label: "Warm Charcoal", dark: true },
  { k: "crystal", label: "Daylight Crystal", dark: false },
  { k: "alabaster", label: "Warm Alabaster", dark: false },
];
export function themeCfg(t: PrismTheme): Record<string, string> {
  if (t === "crystal" || t === "alabaster") return { themeOverride: "light", lightPreset: t };
  return { themeOverride: "dark", palette: t };
}

type Win = Window & {
  __agPrism?: { getState?: () => { cfg?: Record<string, unknown> } };
  __agPrismSetting?: (raw: string) => void;
};
const win = () => window as Win;

/** Giao diện Prism đang dùng, đọc từ cấu hình Prism đang chạy trong trang. */
export const prismTheme = (): PrismTheme => {
  const c = win().__agPrism?.getState?.()?.cfg ?? {};
  if (c.themeOverride === "light") return c.lightPreset === "alabaster" ? "alabaster" : "crystal";
  return c.palette === "warm" ? "warm" : "obsidian";
};
/** Đổi giao diện qua binding cài đặt của Prism (cùng lối các bảng của Prism dùng). */
export function setPrismTheme(t: PrismTheme) {
  const f = win().__agPrismSetting;
  if (typeof f !== "function") { console.warn("[code-space] Prism chưa đặt binding cài đặt"); return; }
  f(JSON.stringify({ action: "patch-batch", entries: themeCfg(t) }));
}

/** CSS của Prism Dock (ba tệp gốc, nguyên văn) cho ngăn kéo Cài đặt cũ, vẽ trong shadow root. */
export async function dockCss(): Promise<string> {
  const t = await Promise.all(DOCK_CSS.map((f) => fetch(BASE + f).then((r) => r.text())));
  return t.join("\n");
}
