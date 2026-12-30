"use client";
// Sóng của tiếng đang vào micro: mỗi nhịp ghi lại độ to, giữ một cửa sổ gần nhất để bàn nghe vẽ.
import { useEffect, useState, type RefObject } from "react";

const WINDOW = 200, EVERY = 120;
const FLAT: number[] = Array.from({ length: WINDOW }, () => 0);
/** level: độ to 0 đến 1. Tắt thì về đường phẳng. */
export function useLevels(level: RefObject<number>, on: boolean): number[] {
  const [l, setL] = useState(FLAT);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setL((x) => [...x.slice(1), Math.round(Math.min(1, level.current) * 99)]), EVERY);
    return () => { clearInterval(t); setL(FLAT); };
  }, [on, level]);
  return l;
}
