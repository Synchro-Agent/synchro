"use client";
// Trang Speech mở sẵn cả ngày vẫn theo kịp ElevenLabs: hỏi lại gói và giọng khi mở, khi quay lại trang, và vài phút một
// lần lúc trang đang hiện. Gói mang số bản của danh mục nên model và công cụ mới tự về theo (useCatalogState), không ai
// phải tải lại trang. Máy chủ trả từ bộ nhớ, lượt hỏi này không gọi ElevenLabs.
import { useEffect } from "react";
import { refreshPlan, reloadVoices } from "./client";

const EVERY = 3 * 60_000, SOON = 20_000;
export function useFresh() {
  useEffect(() => {
    let at = 0;
    const ask = (gap: number) => {
      if (document.visibilityState !== "visible" || Date.now() - at < gap) return;
      at = Date.now();
      void refreshPlan();
      void reloadVoices();
    };
    const back = () => ask(SOON), round = setInterval(() => ask(SOON), EVERY);
    ask(0);
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(round);
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, []);
}
