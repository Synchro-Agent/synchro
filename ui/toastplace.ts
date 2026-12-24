"use client";
// Chỗ của thông báo (.toast, gắn ở <body>): dưới thanh trên và dưới mọi hàng đầu đang mở ở đó — dải nhắc, đầu bảng
// artifact / tệp, hàng địa chỉ của trình duyệt — để không phủ tên, chữ nhắc và các nút.
import { type RefObject, useEffect, useState } from "react";
import { watch } from "./domwatch";
import { MENU_SEL } from "./floatfit";

const heads = new Set<HTMLElement>();
let ro: ResizeObserver | null = null;
const put = () => {
  // Hàng đang ẩn có mép dưới 0. Hàng nằm ở nửa dưới màn hình thì thông báo ở trên vốn không chạm tới.
  const low = [...heads].map((e) => e.getBoundingClientRect().bottom).filter((y) => y > 0 && y < innerHeight / 2);
  const root = document.documentElement.style;
  if (low.length) root.setProperty("--toast-top", `${Math.round(Math.max(...low)) + 8}px`);
  else root.removeProperty("--toast-top");
};
/** ref của một hàng đầu. Hẹp thì hàng xuống hai, ba dòng nên phải đo, không đặt số sẵn. */
export const toastBelow = (el: HTMLElement | null) => {
  if (!el) return;
  if (!heads.size) addEventListener("resize", put);
  heads.add(el);
  (ro ??= new ResizeObserver(put)).observe(el);
  return () => {
    heads.delete(el);
    ro?.unobserve(el);
    if (!heads.size) removeEventListener("resize", put);
    put();
  };
};

/** Có menu đang mở ngay chỗ của thông báo: người dùng đang đọc và sắp bấm ở đó nên thông báo đợi menu đóng. */
export function useUnderMenu(box: RefObject<HTMLElement | null>, on: boolean): boolean {
  const [under, setUnder] = useState(false);
  useEffect(() => {
    if (!on) return;
    const look = () => {
      const t = box.current?.getBoundingClientRect();
      setUnder(!!t && [...document.querySelectorAll(MENU_SEL)].some((m) => {
        const b = m.getBoundingClientRect();
        return b.width > 0 && b.left < t.right && t.left < b.right && b.top < t.bottom && t.top < b.bottom;
      }));
    };
    look();
    const off = watch(look, { types: ["childList"], order: 9 });
    return () => { off(); setUnder(false); };
  }, [box, on]);
  return under;
}
