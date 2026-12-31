"use client";
// Dòng mới mờ dần hiện ra; dòng đổi chỗ sau một thao tác thì trượt tới chỗ mới, đầu mục trượt cùng các dòng của nó.
// Dòng sang mục khác thì mờ dần hiện ra ở chỗ mới, không bay đè lên các dòng khác. Chỉ dùng opacity và transform.
import { useLayoutEffect, useRef } from "react";

const SLIDE_MS = 260, FADE_MS = 220, FAR = 700, NEAR = 60;
type Spot = { top: number; sec: string };
const still = () => document.documentElement.dataset.motion === "reduced"
  || matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Chỗ của từng dòng và đầu mục, theo thứ tự trên màn hình. sec: đầu mục mà dòng đang đứng dưới. */
function spots(box: HTMLElement | null) {
  const at = new Map<string, Spot>(), els: [string, HTMLElement][] = [];
  let sec = "";
  for (const e of box?.querySelectorAll<HTMLElement>("[data-k], .au-gr") ?? []) {
    const k = e.dataset.k ?? `# ${e.firstElementChild?.textContent}`;
    if (!e.dataset.k) sec = k;
    at.set(k, { top: e.offsetTop, sec }); els.push([k, e]);
  }
  return { at, els };
}

/** box: khung chứa các dòng có data-k. Trả về hàm báo "người dùng vừa thao tác": danh sách tự làm mới mà không ai đụng
 *  tới thì các dòng cũ đứng yên, không trượt. */
export function useFlip(box: React.RefObject<HTMLElement | null>) {
  const tops = useRef(new Map<string, Spot>()), until = useRef(0), was = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    // Khung khác (đổi góc nhìn, vừa quay lại từ khung đọc): cả danh sách là mới, không so với danh sách cũ.
    if (was.current !== box.current) { was.current = box.current; tops.current = new Map(); }
    const { at: now, els } = spots(box.current), old = tops.current;
    tops.current = now;
    if (!old.size || still()) return;
    const slide = performance.now() < until.current;
    for (const [k, r] of els) {
      const from = old.get(k), to = now.get(k)!, d = from ? from.top - to.top : 0;
      const jumped = !!from && slide && from.sec !== to.sec && Math.abs(d) > NEAR;
      if (!from || jumped) r.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: "ease-out" });
      else if (slide && Math.abs(d) > 1 && Math.abs(d) < FAR) {
        r.animate([{ transform: `translateY(${d}px)` }, { transform: "none" }],
          { duration: SLIDE_MS, easing: "cubic-bezier(.22,.8,.24,1)" });
      }
    }
  });
  return () => { until.current = performance.now() + 2500; };
}
