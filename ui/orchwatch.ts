// Thẻ Orchestra cho lượt chờ kết quả (cuộc gọi giọng nói, câu hỏi ở Synchro Code không có workspace). Lượt đó là một
// lời gọi /api/llm chờ kết quả ở làn việc ngắn như trước, để câu đơn giản ("2+2") không chậm thêm chút nào; nhóm (nếu
// luật chia) ghi bản chụp vào danh sách của tài khoản ở máy chủ theo mã riêng của lượt (orchTag), và màn hình hỏi bản
// chụp đó trong lúc chờ. Câu trả lời tới trước lần hỏi đầu thì không có lần hỏi nào.
import type { OrchState } from "../shared/orchestra";
import { flowDone } from "../shared/orchflow";

/** Mã riêng của một lượt (gửi kèm lượt ở trường orchTag). */
export const orchTag = (k: string) => `${k}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const FIRST_MS = 1200, EVERY_MS = 1500;

/**
 * Hỏi bản chụp của nhóm theo mã lượt cho tới khi gọi hàm trả về. on: mỗi khi bản chụp đổi. Hàm trả về nhận final:
 * hỏi thêm một lần sau khi lượt xong để lấy bản chụp cuối (trưởng nhóm viết xong, đã dừng).
 */
export function watchOrch(tag: string, on: (s: OrchState) => void): (final?: boolean) => Promise<void> {
  let done = false, last = "", ended = false, timer: ReturnType<typeof setTimeout> | null = null;
  const ask = async () => {
    try {
      const r = await fetch(`/api/orchestra?chat=${encodeURIComponent(tag)}`, { cache: "no-store" });
      const s = r.ok ? ((await r.json()) as { state?: OrchState | null }).state : null;
      const key = s ? JSON.stringify(s) : "";
      if (s?.v === 1 && key !== last) { last = key; ended = !!s.off || flowDone(s); on(s); }
    } catch (e) {
      // Mất mạng một lúc: lần hỏi sau lấy lại; câu trả lời vẫn tới qua lời gọi chính.
      console.warn("[orchwatch] chưa hỏi được thẻ của nhóm:", (e as Error).message);
    }
  };
  const loop = async () => {
    timer = null;
    if (done) return;
    if (typeof document === "undefined" || !document.hidden) await ask();
    if (!done) timer = setTimeout(loop, EVERY_MS);
  };
  timer = setTimeout(loop, FIRST_MS);
  return async (final = false) => {
    done = true;
    if (timer) clearTimeout(timer);
    // Bấm Dừng (hủy lời gọi): máy chủ ghi bản chụp "đã dừng" ngay sau khi thấy kết nối đứt, có thể chậm hơn lần hỏi
    // đầu một chút, nên hỏi lại vài lần ngắn cho tới khi thấy bản chụp kết thúc.
    for (let i = 0; final && last && !ended && i < 4; i++) {
      if (i) await new Promise((r) => setTimeout(r, 500));
      await ask();
    }
  };
}
