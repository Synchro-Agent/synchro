// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Hằng của sáng / tối chủ nhà (ui/codespace/hosttheme.ts), tách khỏi mô-đun "use client" để trang /code (server
// component) nhúng được đoạn khởi động dưới đây.
export const KEY = "theme";
export const DARK = ["dark", "dark-theme", "theme-dark"];
export const LIGHT = ["light", "light-theme", "theme-light"];
export const SCHEME = "(prefers-color-scheme: dark)";

/** Đoạn chạy trước khi React vẽ: chỉ đặt data-theme của <html> (thẻ <html> đã cho phép khác lúc hydrate) để lần vẽ
 *  đầu đúng màu. Bộ class trên <body> do useHostTheme ghi ngay sau khi hydrate: ghi sớm hơn thì <body> lệch với HTML
 *  máy chủ và React báo lỗi hydrate; Prism chỉ khởi động sau đó nên vẫn thấy class của chủ nhà. */
export const HOST_THEME_BOOT = `try{var t=localStorage.getItem("${KEY}");t=t==="dark"||t==="auto"?t:"light";`
  + `if(t==="auto")t=matchMedia("${SCHEME}").matches?"dark":"light";`
  + `document.documentElement.dataset.theme=t}catch(e){console.warn("[code-space]",e)}`;
