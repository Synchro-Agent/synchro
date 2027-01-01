"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Sáng / tối của chủ nhà. Levitate đóng vai cửa sổ chủ nhà mà Prism trang trí: nó tự giữ nền sáng hay tối theo cài đặt
// giao diện của Synchro (khóa "theme" của trình duyệt: auto | light | dark, cùng khóa trang chat dùng) và ghi lên
// <body> đúng bộ class mà chủ nhà gốc ghi (workbench/replica.js syncHostThemeClasses). Prism với themeOverride "auto"
// đọc các class đó để theo chủ nhà, và bước chặn của Prism nhận ra trang chủ nhà nhờ "theme-standalone". Cùng chỗ đó
// chủ nhà gốc ghi data-agy-theme, data-agy-font lên <body> và lớp overlay-scrollbars lên <html> (replica.html).
import { useLayoutEffect, useState } from "react";
import { onTheme, saveTheme } from "../prefsync";
import { DARK, KEY, LIGHT, SCHEME } from "./hostthemeboot";

export type HostTheme = "auto" | "light" | "dark";
const EVT = "syn-host-theme";
/** Prism phát sự kiện này mỗi khi nút sáng / tối của nó đổi nền (theme-toggle.js). */
const PRISM_EVT = "ag-prism-theme-switch";
type PrismWin = Window & {
  __agPrism?: { getState?: () => { cfg?: { themeOverride?: string } } };
  __agPrismToggleTheme?: (mode: HostTheme) => unknown;
};
/** Nền người dùng ép trong Prism (nút sáng / tối ở đầu trang, Dock); "auto" khi Prism theo chủ nhà hay chưa chạy. */
const prismPin = (): HostTheme => {
  const v = (window as PrismWin).__agPrism?.getState?.().cfg?.themeOverride;
  return v === "light" || v === "dark" ? v : "auto";
};

/** Cài đặt giao diện của Synchro (mặc định sáng, như trang chat). */
export function hostTheme(): HostTheme {
  let v: string | null = null;
  try { v = localStorage.getItem(KEY); }
  catch (e) { console.warn("[code-space] không đọc được cài đặt giao diện", e); }
  return v === "dark" || v === "auto" ? v : "light";
}
const resolve = (t: HostTheme) => (t === "auto" ? (matchMedia(SCHEME).matches ? "dark" : "light") : t);

/** Nền Prism đang vẽ (người dùng có thể chọn hẳn một nền khác cài đặt của chủ nhà); rỗng khi Prism chưa chạy. */
const prismTheme = () => {
  const v = document.documentElement.getAttribute("data-ag-cs-theme");
  return v === "light" || v === "dark" ? v : null;
};

/** data-theme của Synchro trên <html> theo nền đang vẽ. */
const paintTheme = (dark: boolean) => {
  document.documentElement.dataset.theme = prismTheme() ?? (dark ? "dark" : "light");
};

/** Ghi bộ class của chủ nhà lên <body> và data-theme của Synchro lên <html>. Class theo cài đặt của chủ nhà (Prism để
 *  "auto" thì đọc nó); data-theme theo nền Prism đang vẽ, vì mã màu của Synchro phải cùng sáng hay cùng tối với nền.
 *  Chế độ không đổi thì không ghi lại class: người dùng có thể đang chọn hẳn một nền trong Prism, lúc đó class trên
 *  <body> là của Prism, và Prism chỉ trở về nền của chủ nhà khi chính nó trả lại class (theme-toggle.js). */
let applied: boolean | null = null;
export function applyHostTheme(t: HostTheme = hostTheme()) {
  const dark = resolve(t) === "dark";
  const c = document.body.classList;
  if (dark !== applied || !c.contains("theme-standalone")) {
    applied = dark;
    c.add("theme-standalone");
    c.remove(...(dark ? LIGHT : DARK));
    c.add(...(dark ? DARK : LIGHT));
    document.body.dataset.agyTheme = dark ? "dark" : "light";
    document.body.dataset.agyFont = "google-sans";
    document.documentElement.classList.add("overlay-scrollbars");
  }
  paintTheme(dark);
}

/** Đổi cài đặt giao diện của Synchro (như nút giao diện ở Cài đặt của trang chat) rồi áp ngay. Prism đang ép một nền
 *  thì trả nó về theo chủ nhà, không thì lựa chọn ở đây không đổi gì trên màn hình. */
export function setHostTheme(t: HostTheme) {
  saveTheme(t);
  if (prismPin() === "auto") applyHostTheme(t);
  else (window as PrismWin).__agPrismToggleTheme?.("auto");
  window.dispatchEvent(new Event(EVT));
}

/** Giữ <body> theo cài đặt giao diện: lúc mở trang, khi hệ điều hành đổi sáng / tối (chế độ auto), khi tab khác hay
 *  máy khác đổi cài đặt. Trả về chế độ đang có hiệu lực (nền ép trong Prism thắng cài đặt) để hàng sáng / tối của hộp
 *  thoại Cài đặt hiện đúng. */
export function useHostTheme(): HostTheme {
  const [t, setT] = useState<HostTheme>("light");
  // Ghi trước lần vẽ đầu sau khi hydrate, trước các effect khởi động Prism của trang.
  useLayoutEffect(() => {
    const show = () => { const pin = prismPin(); setT(pin === "auto" ? hostTheme() : pin); };
    // Prism đang ép một nền thì class trên <body> là của nó: chờ nó trả lại (onPrism) rồi mới ghi.
    const sync = () => { show(); if (prismPin() === "auto") applyHostTheme(); };
    // Prism thôi ép nền thì trả lại class chủ nhà có lúc bắt đầu ép; cài đặt có thể đã đổi từ đó, nên ghi lại.
    const onPrism = () => { if (prismPin() === "auto") applied = null; sync(); };
    sync();
    const mq = matchMedia(SCHEME);
    const onStore = (e: StorageEvent) => { if (e.key === KEY) sync(); };
    mq.addEventListener("change", sync);
    window.addEventListener("storage", onStore);
    window.addEventListener(EVT, sync);
    const offTheme = onTheme(sync);
    window.addEventListener(PRISM_EVT, onPrism);
    // Prism đổi nền thì data-theme đi theo; lúc Prism vừa gắn cũng là lúc biết nó có đang ép nền không.
    const o = new MutationObserver(() => { show(); paintTheme(resolve(hostTheme()) === "dark"); });
    o.observe(document.documentElement, { attributes: true, attributeFilter: ["data-ag-cs-theme"] });
    return () => {
      o.disconnect();
      mq.removeEventListener("change", sync);
      window.removeEventListener("storage", onStore);
      window.removeEventListener(EVT, sync);
      offTheme();
      window.removeEventListener(PRISM_EVT, onPrism);
    };
  }, []);
  return t;
}
