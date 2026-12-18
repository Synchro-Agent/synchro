"use client";
import { useEffect, useState } from "react";

// Lưới thẻ hiện lần lượt ở lần đầu có thẻ (synchro-ds.css, .sy-casc). Lớp chỉ ở trên khung lưới chừng một giây kể từ
// khi lưới có thẻ, đủ cho hàng thẻ cuối (chậm nhất 240ms + 460ms) hiện xong; sau đó bỏ, nên thẻ thêm về sau (trang
// sau, lọc, tìm) hiện ngay chứ không chạy lại cả lưới.
const CASC_MS = 1000;

/** Lớp thêm vào khung lưới (" sy-casc" hoặc chuỗi rỗng); ready: lưới đã có thẻ thật. */
export function useCascade(ready: boolean): string {
  const [on, setOn] = useState(true);
  useEffect(() => {
    if (!ready || !on) return;
    const t = setTimeout(() => setOn(false), CASC_MS);
    return () => clearTimeout(t);
  }, [ready, on]);
  return on ? " sy-casc" : "";
}
