// Tên tạm của một phiên code lấy từ câu đầu người dùng gõ: trang (ui/codespace/session.ts) và máy chủ
// (app/api/agent/route.ts, khi lượt chạy lưu phiên trước trang) đặt cùng một tên.
import { topicTitle } from "./names";

/** Chọn chữ như tên đoạn chat (topicTitle: bỏ câu đóng vai, lời mời, ký hiệu Markdown). Dài quá `max` ký tự thì dừng ở
 *  cuối một từ và thêm "…", để không cụt giữa chữ. */
export function sessionTitle(text: string, max = 80): string {
  const s = topicTitle(text, Infinity);
  if (s.length <= max) return s;
  // Lùi thêm một ký tự cho dấu "…"; một từ dài hơn cả tên (liên kết, đường dẫn) thì đành cắt trong từ đó.
  const head = s.slice(0, max - 1), at = s[max - 1] === " " ? head.length : head.lastIndexOf(" ");
  const cut = at > max / 2 ? head.slice(0, at) : Array.from(head).slice(0, -1).join("");
  return cut.replace(/[\s,;:.·–-]+$/u, "") + "…";
}
