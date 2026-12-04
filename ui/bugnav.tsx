"use client";
import "./styles/bugreport.css";

// Icon của mục Báo lỗi / Hộp thư báo lỗi trong thanh mục của Cài đặt, kèm chấm số: chủ sở hữu thấy số báo lỗi chưa mở,
// người dùng thấy số trả lời chưa đọc. Tách riêng (tải chậm, chỉ khi mở Cài đặt) để trang chat không phải tải thêm
// hình con bọ hay lời hỏi số đếm.
import { useEffect, useState } from "react";
import { STROKE } from "./phicon";

export const BUGS_CHANGED = "synchro:bugs";

const BUG_D = "M144,92a12,12,0,1,1,12,12A12,12,0,0,1,144,92ZM100,80a12,12,0,1,0,12,12A12,12,0,0,0,100,80Zm116,64"
  + "A87.76,87.76,0,0,1,213,167l22.24,9.72A8,8,0,0,1,232,192a7.89,7.89,0,0,1-3.2-.67L207.38,182a88,88,0,0,1"
  + "-158.76,0L27.2,191.33A7.89,7.89,0,0,1,24,192a8,8,0,0,1-3.2-15.33L43,167A87.76,87.76,0,0,1,40,144v-8H16"
  + "a8,8,0,0,1,0-16H40v-8a87.76,87.76,0,0,1,3-23L20.8,79.33a8,8,0,1,1,6.4-14.66L48.62,74a88,88,0,0,1,158.76,0"
  + "l21.42-9.36a8,8,0,0,1,6.4,14.66L213,89.05a87.76,87.76,0,0,1,3,23v8h24a8,8,0,0,1,0,16H216ZM56,120H200v-8"
  + "a72,72,0,0,0-144,0Zm64,95.54V136H56v8A72.08,72.08,0,0,0,120,215.54ZM200,144v-8H136v79.54A72.08,72.08,0,0,0"
  + ",200,144Z";

/** Con bọ (Phosphor Regular "bug", MIT): cùng lưới 256 và nét STROKE như mọi icon khác của app. */
export function BugIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" fill="currentColor" stroke="currentColor" strokeWidth={STROKE}
      strokeLinejoin="round" aria-hidden className="ph">
      <path d={BUG_D} />
    </svg>
  );
}

/** Số đếm cho chấm: hỏi khi mở Cài đặt và mỗi khi hộp thư / danh sách báo lỗi đổi (sự kiện BUGS_CHANGED). */
export function useBugCount(owner: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let off = false;
    const load = () => {
      fetch("/api/bug-reports?count=1", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j: { unread?: number; replies?: number } | null) => {
          if (!off && j) setN((owner ? j.unread : j.replies) ?? 0);
        })
        // Chỉ là chấm phụ: hỏi không được thì giữ số cũ, lần mở sau hỏi lại.
        .catch((e) => console.warn("[bug-reports] số đếm", e));
    };
    load();
    window.addEventListener(BUGS_CHANGED, load);
    return () => { off = true; window.removeEventListener(BUGS_CHANGED, load); };
  }, [owner]);
  return n;
}

export function BugNavIcon({ owner }: { owner: boolean }) {
  const n = useBugCount(owner);
  return (
    <span className="br-navic">
      <BugIcon />
      {n > 0 && <i className="br-dot">{n > 9 ? "9+" : n}</i>}
    </span>
  );
}
