// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Hằng của sáng / tối chủ nhà (ui/codespace/hosttheme.ts), tách khỏi mô-đun "use client" để trang /code (server
// component) nhúng được đoạn khởi động dưới đây.
export const KEY = "theme";
export const DARK = ["dark", "dark-theme", "theme-dark"];
export const LIGHT = ["light", "light-theme", "theme-light"];
export const SCHEME = "(prefers-color-scheme: dark)";

/** Đoạn chạy trước khi React vẽ: chỉ đặt data-theme của <html> (thẻ <html> đã cho phép khác lúc hydrate) để lần vẽ
 *  đầu đúng màu, và data-code-space để kiểu ô nhập của trang chat không áp vào đây. Bộ class trên <body> do
 *  useHostTheme ghi ngay sau khi hydrate: ghi sớm hơn thì <body> lệch với HTML máy chủ và React báo lỗi hydrate; Prism
 *  chỉ khởi động sau đó nên vẫn thấy class của chủ nhà.
 *  Viết trong một chuỗi mẫu, không nối bằng "+": bộ nén của bản dựng production nối nhầm nhiều chuỗi mẫu cùng chèn
 *  hằng và đánh rơi phần chữ ở giữa, đoạn này thành mã hỏng (tests/api/code-space-boot.test.mjs canh). */
export const HOST_THEME_BOOT = `document.documentElement.dataset.codeSpace="";
try{var t=localStorage.getItem("${KEY}");t=t==="dark"||t==="auto"?t:"light";
if(t==="auto")t=matchMedia("${SCHEME}").matches?"dark":"light";
document.documentElement.dataset.theme=t}catch(e){console.warn("[code-space]",e)}`;
