"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Một thứ chỉ nói một lần: thẻ đang nằm trong tầm mắt thì không nhắc lại nó bằng thông báo hay bằng chip ở ô soạn.
import { useEffect, useState } from "react";

// Phần đầu khung hội thoại; phần của thẻ phải lộ ra chừng này mới tính là thấy.
const HEAD = 48, PART = 20;
const floorOf = (el: Element) => {
  const box = document.querySelector(".cs-composer");
  return !box || box.contains(el) ? innerHeight : box.getBoundingClientRect().top;
};
function inSight(sel: string) {
  return [...document.querySelectorAll(sel)].some((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && Math.min(r.bottom, floorOf(el)) - Math.max(r.top, HEAD) >= Math.min(PART, r.height);
  });
}

/** Báo chỉ khi thứ cần thấy (sel) không ở trước mắt người dùng: cuộn lên trên, khung bên phải đang phủ hội thoại. Đợi
 *  thẻ vẽ xong và hội thoại cuộn tới nó rồi mới xét. */
export function sayUnseen(sel: string, say: () => void) {
  setTimeout(() => { if (!inSight(sel)) say(); }, 500);
}

/** Phần tử id có đang khuất không. Chưa đo xong, hay không có phần tử đó, thì tính là không khuất. */
export function useAway(id: string | null) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const el = id ? document.getElementById(id) : null;
    setAway(false);
    if (!el) return;
    const foot = Math.max(0, Math.round(innerHeight - floorOf(el)));
    const io = new IntersectionObserver((l) => setAway(!l[l.length - 1].isIntersecting),
      { rootMargin: `-${HEAD}px 0px -${foot}px` });
    io.observe(el);
    return () => io.disconnect();
  }, [id]);
  return away;
}
