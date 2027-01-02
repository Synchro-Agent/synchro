"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung giữ cỡ màn hình đang chọn: rộng hơn chỗ trống thì thu nhỏ bằng phép phóng (không dựng lại trang), hẹp hơn thì
// đứng giữa.
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { SIZES } from "./bar";

const EDGE = 16;
export function useFit(w: number) {
  const ref = useRef<HTMLDivElement>(null), [room, setRoom] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (!w || !room.w) return { ref, style: undefined };
  const k = Math.min(1, (room.w - 2 * EDGE) / w), h = SIZES.find((s) => s.w === w)?.h ?? 0;
  const high = (room.h - 2 * EDGE) / k;
  // Điện thoại và máy tính bảng giữ đúng dáng máy; màn hình lớn thì dùng hết chiều cao.
  const tall = h > w ? Math.min(h, high) : high;
  return { ref, style: { width: w, height: tall, left: (room.w - w * k) / 2,
    top: Math.max(EDGE, (room.h - tall * k) / 2),
    transform: k < 1 ? `scale(${k})` : undefined } };
}
/** Chỗ xem: khung lấp đầy khi không chọn cỡ. */
export function Device({ size, children, over }: { size: number; children: ReactNode; over?: ReactNode }) {
  const fit = useFit(size);
  return (
    <div ref={fit.ref} className="cs-st-view" data-size={size || undefined}>
      <div className="cs-st-dev" style={fit.style}>{children}</div>
      {over}
    </div>
  );
}
