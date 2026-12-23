// SPDX-License-Identifier: GPL-3.0-only
// Mô-đun cầu thay inline-diff-service.mjs cho các mô-đun daemon upstream (xem server/prismhooks.mjs). Cùng các tên
// xuất với bản upstream. readSafeInlineDiff không đọc tệp trên máy chủ: nó hỏi máy chủ Synchro chạy chính
// readSafeInlineDiff của cây vendored trong máy của người dùng (workspace của phiên đang mở trong tab gọi binding),
// rồi trả nguyên kết quả đó. Các hàm còn lại (thống kê, xóa bộ đệm, kiểm đường dẫn nhạy cảm) là của bản upstream.
import { getInlineDiffStats, clearInlineDiffCaches, isSensitiveInlineDiffPath } from "#prism-inline-diff-real";

export { getInlineDiffStats, clearInlineDiffCaches, isSensitiveInlineDiffPath };

/**
 * Như readSafeInlineDiff của upstream (cùng tham số, cùng dạng kết quả), nhưng chạy ở máy chứa tệp. Đích gọi (tab)
 * do prismdaemon.mjs gắn vào ngữ cảnh bất đồng bộ của lần giao binding; không có thì lỗi, và bộ xử lý upstream trả
 * `internal_error` như mọi lỗi khác của bộ đọc.
 */
export async function readSafeInlineDiff(rawUri, opts = {}) {
  const ws = globalThis.__synPrismWorkspace;
  const at = ws?.where();
  if (!ws || !at) throw new Error("lần gọi diff không gắn với tab nào");
  const o = opts && typeof opts === "object" && !Array.isArray(opts) ? opts : {};
  return ws.call("inline-diff", { wsUrl: at.wsUrl, uri: String(rawUri ?? ""), opts: o });
}
