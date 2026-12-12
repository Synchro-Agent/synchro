// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Ngôn ngữ của chủ nhà mà Prism đọc. Prism để ngôn ngữ "auto" thì theo ngôn ngữ của ứng dụng chủ nhà, đọc qua
// navigator.language (trên máy tính đó là ngôn ngữ giao diện của ứng dụng, không phải của hệ điều hành). Ở Levitate,
// chủ nhà là Synchro: tab /code trả ngôn ngữ giao diện Synchro đang dùng (p:uilang), nên Synchro tiếng Việt thì Prism
// tự chọn tiếng Việt, Synchro tiếng Anh thì Prism tiếng Anh. Người dùng chọn hẳn một ngôn ngữ trong Cài đặt của Prism
// thì Prism theo lựa chọn đó như thường.
// Hàm không dùng gì ngoài tham số w vì mã của nó còn được chép nguyên vào <script> đầu tài liệu.

/** Đặt navigator.language / languages của tab theo ngôn ngữ Synchro (đọc lại mỗi lần Prism hỏi). */
export function installHostLocale(w: Window) {
  const nav = w.navigator;
  if (Object.getOwnPropertyDescriptor(nav, "language")) return;
  const tag = function () {
    try { return JSON.parse(w.localStorage.getItem("p:uilang") || '"vi"') === "en" ? "en-US" : "vi-VN"; }
    catch (e) {
      // Không đọc được lựa chọn (bộ nhớ trình duyệt bị chặn): Synchro mặc định tiếng Việt.
      console.warn("[code-space] không đọc được ngôn ngữ giao diện", e);
      return "vi-VN";
    }
  };
  Object.defineProperty(nav, "language", { configurable: true, get: tag });
  Object.defineProperty(nav, "languages", { configurable: true, get: function () {
    const t = tag();
    return Object.freeze([t, t.slice(0, 2)]);
  } });
}

/** Cho <script> đầu tài liệu của /code: chạy trước mọi script Prism mà daemon đặt cho tab. */
export const HOST_LOCALE_BOOT = `(${installHostLocale.toString()})(window);`;
