// Khóa đoạn chat mà quyền thư mục gắn theo. Quyền chỉ sinh từ hộp chọn gốc, cho đúng một đoạn chat; đổi khóa
// (rebindChat) chỉ để quyền của khung soạn nháp theo sang đoạn chat vừa tạo. Trang web là vùng ít tin cậy (XSS, phiên
// bị đánh cắp), nên nếu đổi khóa tùy ý được thì nó chuyển được thư mục của đoạn chat này sang đoạn chat khác mà người
// dùng không hề chọn. Cả bản mặc định của shell lẫn GrantStore của cầu nối đều phải dùng cùng luật ở đây.
import type { GrantStore } from "./contracts";

// Khóa nháp: "new:" + chuỗi ngẫu nhiên (web: newDraftKey, nhập nhanh: "new:q…", menu gốc của app).
export const DRAFT_KEY = /^new:[\w-]{1,40}$/;
// Id đoạn chat thật của máy chủ (số, như #c=<id> của web).
export const CHAT_ID = /^\d{1,16}$/;
// Phiên Levitate: "code-" + mã phiên. Mã phiên cũng là số như mã đoạn chat, nên có tiền tố riêng: thư mục của phiên 12
// không bao giờ thành thư mục của đoạn chat 12.
export const CODE_KEY = /^code-\d{1,16}$/;

export const isDraftKey = (v: unknown): v is string => typeof v === "string" && DRAFT_KEY.test(v);
export const isChatId = (v: unknown): v is string => typeof v === "string" && CHAT_ID.test(v);
export const isCodeKey = (v: unknown): boolean => typeof v === "string" && CODE_KEY.test(v);

/** Phần sau dấu máy chủ của trang mở đúng đoạn chat hay phiên Levitate này (liên kết sâu, bấm thông báo). */
export const pageOf = (key: string): string =>
  isCodeKey(key) ? `/code#s=${key.slice(5)}` : `/#c=${encodeURIComponent(key)}`;

/**
 * Lý do từ chối đổi khóa from → to, null nếu được. Chỉ từ khóa nháp sang id thật chưa có quyền nào: đoạn chat thật
 * không cho thư mục của mình sang chỗ khác, và không gộp thư mục vào đoạn chat đã có quyền riêng.
 */
export function rebindRefusal(from: unknown, to: unknown, toHasGrants: boolean): string | null {
  if (!isDraftKey(from)) return "Chỉ chuyển được thư mục của khung soạn nháp";
  if (!isChatId(to)) return "Mã đoạn chat đích không hợp lệ";
  if (toHasGrants) return "Đoạn chat đích đã có thư mục riêng";
  return null;
}

/** Gỡ mọi quyền dưới khóa chat trừ keep: nội dung gửi đi chỉ mang theo đúng thư mục người dùng còn giữ ở khung soạn. */
export function keepOnly(grants: Pick<GrantStore, "list" | "remove">, chat: string, keep: string | null): number {
  let n = 0;
  for (const g of grants.list(chat)) {
    if (g.id === keep) continue;
    grants.remove(chat, g.id);
    n++;
  }
  return n;
}
