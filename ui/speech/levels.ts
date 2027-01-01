"use client";
// Sóng của tiếng đang vào micro: mỗi vạch là độ to của cả một nhịp, giữ một cửa sổ gần nhất để bàn nghe vẽ.
import { useEffect, useState, type RefObject } from "react";

const WINDOW = 400, EVERY = 120, LOOK = 30, FALL = 0.45;
const NONE: number[] = [];
/** level: độ to 0 đến 1. Tắt thì không còn vạch nào. */
export function useLevels(level: RefObject<number>, on: boolean): number[] {
  const [l, setL] = useState(NONE);
  useEffect(() => {
    if (!on) return;
    let top = 0, sum = 0, n = 0;
    // Đọc dày hơn nhịp vẽ để không sót tiếng ngắn; tiếng tắt thì vạch hạ dần, không rơi thẳng xuống thành gai.
    const t = setInterval(() => {
      const x = Math.min(1, level.current);
      top = Math.max(top, x); sum += x;
      if (++n * LOOK < EVERY) return;
      // Nghiêng về trung bình và để hở phía trên: nói to liên tục vẫn thấy từng tiếng, không thành một khối bằng nhau.
      const v = Math.round((top * 0.3 + (sum / n) * 0.7) ** 1.7 * 88);
      top = 0; sum = 0; n = 0;
      setL((x) => [...x.slice(1 - WINDOW), Math.max(v, Math.round((x.at(-1) ?? 0) * FALL))]);
    }, LOOK);
    return () => { clearInterval(t); setL(NONE); };
  }, [on, level]);
  return l;
}
