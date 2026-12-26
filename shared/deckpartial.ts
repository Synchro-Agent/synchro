// Phần đã viết xong của một bộ slide còn đang chảy về, để khung xem hiện slide ngay thay vì chạy mã: cắt ở thẻ đóng của
// slide trọn vẹn cuối cùng. Chỉ nhận bộ slide HTML (mỗi slide một <section class="slide">); trang web, React, SVG viết
// dở thì hỏng bố cục nên vẫn hiện mã như cũ.

/** html: trang tới hết slide trọn vẹn cuối; n: số slide đã xong. */
export type PartialDeck = { html: string; n: number };

// Chú thích, thẻ có phần thân là chữ thô (không đọc thẻ bên trong), và thẻ section.
const TOKEN = /<!--|<(script|style|textarea|title)\b[^>]*>|<section\b[^>]*>|<\/section\s*>/gi;
const SLIDE = /\bclass\s*=\s*(["'])(?:(?!\1).)*(?<![\w-])slide(?![\w-])|\bdata-slide\b/i;

/**
 * null: chưa đủ để xem (chưa đóng khối style, dưới hai slide, không phải bộ slide). Hai slide là mức trình chiếu nhận
 * ra một bộ slide (artgen.ts isDeck); một slide lẻ có thể bị chính CSS của nó ẩn đi.
 */
export function partialDeck(content: string): PartialDeck | null {
  let depth = 0, top = false, n = 0, end = 0;
  const low = content.toLowerCase();
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(content); m; m = TOKEN.exec(content)) {
    const tag = m[0].toLowerCase();
    if (tag === "<!--" || m[1]) {
      const close = tag === "<!--" ? content.indexOf("-->", TOKEN.lastIndex)
        : low.indexOf(`</${m[1].toLowerCase()}`, TOKEN.lastIndex);
      // Khối này còn đang viết: mọi thứ phía sau chưa tin được.
      if (close < 0) break;
      TOKEN.lastIndex = close;
    } else if (tag.startsWith("</")) {
      if (depth && !--depth && top) { n++; end = TOKEN.lastIndex; }
    } else if (!depth++) top = SLIDE.test(m[0]);
  }
  return n >= 2 ? { html: content.slice(0, end), n } : null;
}
