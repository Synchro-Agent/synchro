"use client";
// Bề ngang của một phần tử, và có phải bố cục điện thoại không.
import { useLayoutEffect, useRef, useState } from "react";

/** Bề ngang đo được của phần tử gắn ref. Thanh bên hay khung artifact mở ra làm trang hẹp lại mà cửa sổ vẫn thế, nên số
 *  cột theo con số này chứ không theo cửa sổ. 0: chưa đo. */
export function useWidth<E extends HTMLElement>() {
  const ref = useRef<E>(null), [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Cùng mốc với phần điện thoại của autopilot.css. */
export function usePhone() {
  const [on, setOn] = useState(() => matchMedia("(max-width: 760px)").matches);
  useLayoutEffect(() => {
    const m = matchMedia("(max-width: 760px)"), f = () => setOn(m.matches);
    f();
    m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  return on;
}
