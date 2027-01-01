// Tải một tệp lên theo khúc: con số trình duyệt (ui/chunkup.ts) và máy chủ (server/fileproc/staged.ts) phải hiểu giống
// nhau. nginx nhận tối đa 40 MB mỗi yêu cầu, Cloudflare 100 MB: khúc 8 MB lọt cả hai, và rớt mạng chỉ mất một khúc.
export const PART_BYTES = 8 * 1024 * 1024;
/** Tệp tới cỡ này vẫn gửi một lần như trước: thêm ba yêu cầu mở / ghép / hỏi kết quả chỉ làm tệp nhỏ chậm đi. */
export const ONE_SHOT_BYTES = PART_BYTES;
export const partCount = (size: number) => Math.ceil(size / PART_BYTES);
export const partSize = (size: number, n: number) => Math.min(PART_BYTES, size - n * PART_BYTES);
/** Trường của FormData thay cho một tệp đã gửi trước theo khúc: JSON { field, id }. */
export const STAGED_FIELD = "__staged";
export type StagedRef = { field: string; id: string };
/** Trả lời của GET /api/files/upload/<id>. lost: tiến trình đang đọc tệp đã dừng (đổi phiên bản), gửi lại lệnh ghép. */
export type JobState = { state: "open" } | { state: "run" } | { state: "lost" } | { state: "done"; result: unknown }
  | { state: "error"; error: string; status: number };
