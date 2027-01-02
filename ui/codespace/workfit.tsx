"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung làm việc của Levitate theo bề rộng thật của phần bên phải thanh bên (thanh bên, Prism Dock ghim và cửa sổ đều đổi
// bề rộng này nên không đo bằng cỡ cửa sổ): chỗ của bảng tổng quan và khung bên phải, đầu khung gọn hay đủ nút.
import { useLayoutEffect, useRef, useState } from "react";

// Bề rộng của khung làm việc quyết định bảng tổng quan nằm đâu: đủ cho hội thoại (420px), bảng (312px) và khung bên
// phải (320px) thì cả ba đứng cạnh nhau; chỉ đủ hội thoại và bảng thì khung và bảng thay nhau; hẹp nữa thì bảng nổi.
// Hẹp hơn hội thoại + khung (740px) thì khung phủ cả vùng làm việc như ở điện thoại.
export const OV_ALL = 1052, OV_BESIDE = 732, OV_PANE = 740, SLIM = 600;
export function useWorkWidth() {
  const ref = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(() => innerWidth);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setWidth(el.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}
/** Cột hội thoại hẹp hơn SLIM: chỉ vẽ lại khi vượt qua ngưỡng, không theo từng điểm ảnh lúc kéo khung bên phải. */
export function useSlim() {
  const ref = useRef<HTMLElement>(null);
  const [slim, setSlim] = useState(() => innerWidth <= SLIM);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => { if (el.clientWidth) setSlim(el.clientWidth <= SLIM); };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, slim };
}
