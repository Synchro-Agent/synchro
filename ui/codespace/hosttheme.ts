"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Sáng / tối của chủ nhà. Levitate đóng vai cửa sổ chủ nhà mà Prism trang trí: nó tự giữ nền sáng hay tối theo cài đặt
// giao diện của Synchro (khóa "theme" của trình duyệt: auto | light | dark, cùng khóa trang chat dùng) và ghi lên
// <body> đúng bộ class mà chủ nhà gốc ghi (workbench/replica.js syncHostThemeClasses). Prism với themeOverride "auto"
// đọc các class đó để theo chủ nhà, và bước chặn của Prism nhận ra trang chủ nhà nhờ "theme-standalone".
import { useLayoutEffect, useState } from "react";
import { DARK, KEY, LIGHT, SCHEME } from "./hostthemeboot";

export type HostTheme = "auto" | "light" | "dark";
const EVT = "syn-host-theme";

/** Cài đặt giao diện của Synchro (mặc định sáng, như trang chat). */
export function hostTheme(): HostTheme {
  let v: string | null = null;
  try { v = localStorage.getItem(KEY); }
  catch (e) { console.warn("[code-space] không đọc được cài đặt giao diện", e); }
  return v === "dark" || v === "auto" ? v : "light";
}
const resolve = (t: HostTheme) => (t === "auto" ? (matchMedia(SCHEME).matches ? "dark" : "light") : t);

/** Ghi bộ class của chủ nhà lên <body> và data-theme của Synchro lên <html> (mã màu của Synchro đọc nó). */
export function applyHostTheme(t: HostTheme = hostTheme()) {
  const dark = resolve(t) === "dark";
  const c = document.body.classList;
  c.add("theme-standalone");
  c.remove(...(dark ? LIGHT : DARK));
  c.add(...(dark ? DARK : LIGHT));
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

/** Đổi cài đặt giao diện của Synchro (như nút giao diện ở Cài đặt của trang chat) rồi áp ngay. */
export function setHostTheme(t: HostTheme) {
  try { localStorage.setItem(KEY, t); }
  catch (e) { console.warn("[code-space] không lưu được cài đặt giao diện", e); }
  applyHostTheme(t);
  window.dispatchEvent(new Event(EVT));
}

/** Giữ <body> theo cài đặt giao diện: lúc mở trang, khi hệ điều hành đổi sáng / tối (chế độ auto), khi tab khác đổi
 *  cài đặt. Trả về cài đặt hiện tại để hàng sáng / tối của hộp thoại Cài đặt hiện đúng. */
export function useHostTheme(): HostTheme {
  const [t, setT] = useState<HostTheme>("light");
  // Ghi trước lần vẽ đầu sau khi hydrate, trước các effect khởi động Prism của trang.
  useLayoutEffect(() => {
    const sync = () => { const v = hostTheme(); setT(v); applyHostTheme(v); };
    sync();
    const mq = matchMedia(SCHEME);
    const onStore = (e: StorageEvent) => { if (e.key === KEY) sync(); };
    mq.addEventListener("change", sync);
    window.addEventListener("storage", onStore);
    window.addEventListener(EVT, sync);
    return () => {
      mq.removeEventListener("change", sync);
      window.removeEventListener("storage", onStore);
      window.removeEventListener(EVT, sync);
    };
  }, []);
  return t;
}
