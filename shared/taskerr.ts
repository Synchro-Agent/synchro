// Lần chạy lỗi của việc tự động trong Autopilot: lý do ngắn ngay trên dòng (không phải mở ra mới thấy) và nút
// "Chạy lại" trên dòng.
// Hàm thuần, dùng chung cho ui/autopilot/ và kiểm thử tests/api/task-fail-row.test.mjs.
import { chatError, type ChatErr } from "./chaterror";

/** Kết quả quá cũ đã bị dọn (giữ tối đa INBOX_KEEP kết quả, lượt chạy chỉ giữ 7 ngày): không biết lần đó lỗi hay xong,
 *  nên không phải lần chạy lỗi — dòng ghi trạng thái "expired", không chữ đỏ, không nút Chạy lại. */
export const TOO_OLD = "Kết quả này đã quá cũ nên không còn lưu.";
export const isExpired = (x: { status: string; error?: string }) => x.status === "expired" || x.error === TOO_OLD;
/** Lần chạy lỗi mà không ghi lại lý do: câu trung tính của việc tự động, không đoán nguyên nhân (thẻ lỗi chat thì đoán "mất kết nối"). */
export const NO_REASON = "Lần chạy này không hoàn thành nhưng không ghi lại lý do. Hãy chạy lại.";

/** Lỗi thô của lần chạy → câu người dùng đọc được (cùng cách thẻ lỗi của chat) và lỗi thô để ở phần chi tiết. */
export const failInfo = (raw: string | undefined, foreign?: (s: string) => boolean): ChatErr => ((raw ?? "").trim() ? chatError(raw, foreign) : { text: NO_REASON });

/** Lỗi thô của máy: mở đầu bằng mã trạng thái HTTP hay mang tên lỗi kiểu overloaded_error. */
export const rawCode = (s: string) => /^\s*[45]\d\d\b|\b[a-z]+(?:_[a-z]+)*_error\b/.test(s);

/** Một dòng lý do cho dòng kết quả của Autopilot: câu đầu của lời giải thích (đã dịch), tối đa max ký tự. */
export function failLine(text: string, max = 120): string {
  const t = text.replace(/\s+/g, " ").trim();
  const first = /^(.+?[.!?])(?:\s|$)/.exec(t)?.[1] ?? t;
  return first.length > max ? `${first.slice(0, max - 1).trimEnd()}…` : first;
}

/** Kết quả đang mở có nút "Chạy lại" việc của nó không. Hành động đã duyệt thì không: "Chạy lại" ở đó chạy cả việc mẹ
 *  thêm một lần, không phải làm lại hành động vừa xem. */
export const canRunAgain = (x: { status: string; kind?: string }) =>
  x.status !== "running" && x.status !== "waiting" && x.kind !== "action" && x.kind !== "notice";
