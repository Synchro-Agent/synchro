"use client";
import { useEffect, useRef } from "react";

/**
 * Tải lại khi người dùng quay về tab: skill, thư viện, connector có thể vừa đổi ở tab khác, ở điện thoại hay ở trang
 * của nhà cung cấp. Đổi cửa sổ liên tục chỉ gọi lại một lần mỗi `gap` mili giây.
 */
export function useBack(run: () => unknown, gap = 3000) {
  const fn = useRef(run);
  useEffect(() => { fn.current = run; });
  useEffect(() => {
    let last = Date.now();
    const on = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < gap) return;
      last = Date.now();
      void fn.current();
    };
    window.addEventListener("focus", on);
    document.addEventListener("visibilitychange", on);
    return () => { window.removeEventListener("focus", on); document.removeEventListener("visibilitychange", on); };
  }, [gap]);
}
