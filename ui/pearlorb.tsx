"use client";
import "./styles/pearlorb.css";
// Quả cầu ngọc trai của mục Speech: nền trắng ngà có ánh sáng ở góc trên, các mảng màu pastel (đào, xanh dừa cạn, tím nhạt)
// trôi chậm bên trong. Khi đang gọi các mảng trôi nhanh hơn, quả cầu thở chậm, và phồng lên theo âm lượng (level 0..1).
// Dưới quả cầu có dải sóng 9 vạch theo cùng âm lượng.
import { useEffect, useRef } from "react";
import type { LevelRef } from "./voicefx";

/** Người dùng chọn giảm chuyển động (Cài đặt → Chung, hay của hệ điều hành). */
const reduced = () => document.documentElement.dataset.motion === "reduced"
  || matchMedia("(prefers-reduced-motion: reduce)").matches;
// Âm lượng ghi vào --lv nhiều nhất chừng này lần mỗi giây: đủ mượt cho mắt, đỡ tính lại kiểu mỗi khung hình.
const LV_MS = 33;

// Ghi âm lượng (đã làm mượt) vào --lv của phần tử, chỉ khi đang nghe / nói; thôi thì về 0 (CSS tự chuyển dần).
// Giảm chuyển động: không theo âm lượng, đứng ở mức calm (quả cầu 0: đứng yên; dải sóng ở giữa).
function useLevel(ref: React.RefObject<HTMLElement | null>, level: LevelRef | undefined, active: boolean | undefined,
  ease: number, calm: number) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!active || !level) { el.style.setProperty("--lv", "0"); return; }
    if (reduced()) { el.style.setProperty("--lv", String(calm)); return; }
    let raf = 0, v = 0, last = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (t - last < LV_MS) return;
      last = t;
      v += (Math.min(1, Math.max(0, level.current ?? 0)) - v) * ease;
      el.style.setProperty("--lv", v.toFixed(3));
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ref, level, active, ease, calm]);
}

export function PearlOrb({ level, active }: { level?: LevelRef; active?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useLevel(ref, level, active, 0.24, 0);
  return (
    <div ref={ref} className={`pearl ${active ? "on" : ""}`} aria-hidden>
      <div className="pearl-core"><i className="p1" /><i className="p2" /><i className="p3" /><i className="p4" /></div>
      <span className="pearl-shine" />
    </div>
  );
}

// Độ cao tối đa của từng vạch (phần của dải): giữa cao, hai bên thấp dần, lệch nhẹ cho khỏi đều như máy.
const BARS = [0.42, 0.6, 0.78, 0.92, 1, 0.88, 0.74, 0.56, 0.4];

/** Dải sóng 9 vạch dưới quả cầu: đứng nghỉ thì thở nhẹ lệch pha, đang nghe / nói thì cao theo âm lượng. */
export function PearlWave({ level, active }: { level?: LevelRef; active?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useLevel(ref, level, active, 0.4, 0.5);
  return (
    <div ref={ref} className={`pearl-wave${active ? " on" : ""}`} aria-hidden>
      {BARS.map((h, i) => <i key={i} style={{ "--h": h, "--wd": `${-i * 0.29}s` } as React.CSSProperties} />)}
    </div>
  );
}
