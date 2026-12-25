// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Dấu "chủ nhà đã có bản dịch riêng" trên thẻ html. Phần tự dịch chữ chủ nhà của Prism (chỉ zh-CN, tra từ điển của ứng
// dụng gốc) chỉ khớp vài chữ của Levitate nên giao diện thành lẫn hai thứ tiếng; Prism tự nhường cho một chủ nhà mang
// data-translated (vendor/host-i18n/host-i18n-runtime.js, KNOWN_EXTERNAL_ATTRS). Chọn hẳn "Bật" trong cài đặt của Prism
// thì nó vẫn dịch.
// Hàm không dùng gì ngoài tham số w vì mã của nó còn được chép nguyên vào <script> đầu tài liệu.
export function installHostPage(w: Window) {
  w.document.documentElement.setAttribute("data-translated", "");
}

/** Cho <script> đầu tài liệu của /code: chạy trước mọi script Prism mà daemon đặt cho tab. */
export const HOST_PAGE_BOOT = `(${installHostPage.toString()})(window);`;
