// Các mốc trình duyệt đo cho một lượt chat (ui/turnmarks.ts gửi, máy chủ in một dòng [timing] screen): ms từ lúc bấm
// Gửi. files: tệp đính kèm sẵn sàng; desk: xong phần của Synchro Desktop (quét thư mục); post: gửi yêu cầu; run: máy
// chủ nhận lượt; open: luồng có khung đầu; stage: dòng trạng thái đầu; text: chữ đầu tới; paint: chữ đầu lên màn
// hình; done: nhận kết quả; shown: câu trả lời xong đã hiện, ô soạn gửi tiếp được.
export const SCREEN_MARKS = [
  "files", "desk", "post", "run", "open", "stage", "text", "paint", "done", "shown",
] as const;
export type ScreenMark = (typeof SCREEN_MARKS)[number];
const MAX_MS = 24 * 3600_000;

/** Dòng log từ số trình duyệt gửi: chỉ nhận tên mốc đã biết và số hợp lệ, nên không chữ nào lọt vào nhật ký máy chủ. */
export function screenLine(seen: unknown): string {
  if (!seen || typeof seen !== "object") return "";
  const o = seen as Record<string, unknown>;
  return SCREEN_MARKS.flatMap((k) => {
    const v = o[k];
    return typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= MAX_MS ? [`${k}=${Math.round(v)}`] : [];
  }).join(" ");
}
