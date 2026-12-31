"use client";
// Sóng của tiếng đang vào micro: mỗi nhịp ghi lại độ to, giữ một cửa sổ gần nhất để bàn nghe vẽ.
import { useEffect, useState, type RefObject } from "react";

const WINDOW = 400, EVERY = 120;
const NONE: number[] = [];
/** level: độ to 0 đến 1. Tắt thì không còn vạch nào. */
export function useLevels(level: RefObject<number>, on: boolean): number[] {
  const [l, setL] = useState(NONE);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setL((x) => [...x.slice(1 - WINDOW),
      Math.round(Math.min(1, level.current) * 99)]), EVERY);
    return () => { clearInterval(t); setL(NONE); };
  }, [on, level]);
  return l;
}
