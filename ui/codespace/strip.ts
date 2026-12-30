// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)

/** Dải thẻ cuộn ngang trên màn hẹp: đưa thẻ vừa chọn vào giữa dải để thấy cả thẻ đứng trước và sau nó. Chỉ cuộn chính
 *  dải đó (scrollIntoView còn cuộn cả các khung bên ngoài). Lúc vừa mở thì đặt ngay, không trượt. */
export function toMiddle(tab: HTMLElement, behavior: ScrollBehavior = "smooth") {
  const strip = tab.parentElement;
  if (!strip) return;
  const s = strip.getBoundingClientRect(), t = tab.getBoundingClientRect();
  strip.scrollBy({ left: t.left + t.width / 2 - s.left - s.width / 2, behavior });
}
