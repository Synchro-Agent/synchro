// Đo phần chờ mà máy chủ không thấy: từ lúc bấm Gửi tới lúc yêu cầu đi, tới sự kiện đầu, tới lúc chữ lên màn hình. Gửi
// một lần sau khi câu trả lời đã hiện, chỉ gồm các con số dưới đây (ms từ lúc bấm Gửi), không có chữ nào của tin nhắn.
import { SCREEN_MARKS, type ScreenMark } from "../shared/screenmarks";

export type TurnMarks = { hit: (k: ScreenMark) => void; painted: (k: "paint" | "shown", then?: () => void) => void;
  report: (run: string | undefined) => void };

/** t0: performance.now() lúc bấm Gửi. */
export function turnMarks(t0 = performance.now()): TurnMarks {
  const at: Partial<Record<ScreenMark, number>> = {};
  let sent = false;
  const hit = (k: ScreenMark) => { at[k] ??= Math.max(0, Math.round(performance.now() - t0)); };
  return {
    hit,
    // Khung hình sau khi React đã ghi chữ. Thẻ ẩn không vẽ: không có mốc này, để con số không lẫn giờ thẻ nằm chờ.
    painted(k, then) {
      if (at[k] !== undefined || document.hidden) { then?.(); return; }
      requestAnimationFrame(() => setTimeout(() => { hit(k); then?.(); }, 0));
    },
    report(run) {
      if (!run || sent) return;
      sent = true;
      const seen = Object.fromEntries(SCREEN_MARKS.flatMap((k) => (at[k] === undefined ? [] : [[k, at[k]]])));
      // Chỉ là số đo: mất mạng thì bỏ, không thử lại và không báo người dùng.
      fetch(`/api/runs/${encodeURIComponent(run)}`, { method: "POST", keepalive: true,
        headers: { "content-type": "application/json" }, body: JSON.stringify({ seen }),
      }).catch((e: unknown) => console.warn("[timing] không gửi được số đo của lượt", e));
    },
  };
}
