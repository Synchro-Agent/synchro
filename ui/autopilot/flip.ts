"use client";
// Dòng mới mờ dần hiện ra; dòng đổi chỗ sau một thao tác thì trượt tới chỗ mới. Chỉ dùng opacity và transform.
import { useLayoutEffect, useRef } from "react";

const SLIDE_MS = 260, FADE_MS = 220, FAR = 700;
const still = () => document.documentElement.dataset.motion === "reduced"
  || matchMedia("(prefers-reduced-motion: reduce)").matches;

/** box: khung chứa các dòng có data-k. Trả về hàm báo "người dùng vừa thao tác": danh sách tự làm mới mà không ai đụng
 *  tới thì các dòng cũ đứng yên, không trượt. */
export function useFlip(box: React.RefObject<HTMLElement | null>) {
  const tops = useRef(new Map<string, number>()), until = useRef(0), was = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    // Khung khác (đổi góc nhìn, vừa quay lại từ khung đọc): cả danh sách là mới, không so với danh sách cũ.
    if (was.current !== box.current) { was.current = box.current; tops.current = new Map(); }
    const rows = [...(box.current?.querySelectorAll<HTMLElement>("[data-k]") ?? [])];
    const old = tops.current, now = new Map(rows.map((r) => [r.dataset.k!, r.offsetTop]));
    tops.current = now;
    if (!old.size || still()) return;
    const slide = performance.now() < until.current;
    for (const r of rows) {
      const from = old.get(r.dataset.k!), d = from === undefined ? 0 : from - now.get(r.dataset.k!)!;
      if (from === undefined) r.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: "ease-out" });
      else if (slide && Math.abs(d) > 1 && Math.abs(d) < FAR) {
        r.animate([{ transform: `translateY(${d}px)` }, { transform: "none" }],
          { duration: SLIDE_MS, easing: "cubic-bezier(.22,.8,.24,1)" });
      }
    }
  });
  return () => { until.current = performance.now() + 2500; };
}
