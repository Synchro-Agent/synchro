// Phần đang gõ dở trong các ô chữ dài (hướng dẫn cho Synchro, báo lỗi, ghi chú bộ não, Đọc văn bản…): giữ trong
// sessionStorage của tab, theo tài khoản, để đổi mục, đóng hộp hay tải lại trang không mất chữ. Xóa khi đã lưu / gửi và
// khi đăng xuất. Chỉ dùng cho nội dung người dùng soạn: không bao giờ cho mật khẩu, khóa API hay mã đăng nhập.
// Khóa mang tiền tố u:<uid>: nên "Xóa dữ liệu trên thiết bị này" (userscope.ts) cũng dọn luôn.
import { useCallback, useEffect, useRef, useState } from "react";
import { userScope } from "./userscope";

const pre = (uid: string) => `u:${uid}:fd:`;
// Bản nháp trình duyệt không chịu giữ (quá dài, hết chỗ, bị chặn): còn trong bộ nhớ của trang tới khi tải lại.
const mem = new Map<string, string>();

/** Bản nháp đã giữ của một ô, hoặc null. */
export function readDraft<T>(name: string): T | null {
  const k = pre(userScope()) + name;
  try {
    const s = mem.get(k) ?? sessionStorage.getItem(k);
    return s === null ? null : (JSON.parse(s) as T);
  } catch { return null; /* bộ nhớ bị chặn hoặc chữ hỏng: coi như không có nháp */ }
}

/** Giữ bản nháp; null thì bỏ. Chưa đăng nhập (vừa đăng xuất) thì không ghi gì. */
export function keepDraft(name: string, v: unknown) {
  const uid = userScope();
  if (uid === "anon") return;
  const k = pre(uid) + name, s = v === null || v === undefined ? null : JSON.stringify(v);
  mem.delete(k);
  try {
    if (s === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, s);
  } catch (e) {
    if (s !== null) mem.set(k, s);
    console.warn("[draft] trình duyệt không cho giữ bản nháp", e);
  }
}

/** Tên các bản nháp của tài khoản có tiền tố này. Bộ nhớ bị chặn: không có bản nháp nào từ lần mở trước. */
export function draftNames(prefix = "", uid = userScope()): string[] {
  try {
    const keys = Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i) ?? "");
    return keys.filter((k) => k.startsWith(pre(uid) + prefix)).map((k) => k.slice(pre(uid).length));
  } catch { return []; }
}

/** Đăng xuất: bỏ mọi bản nháp của tài khoản đó, người dùng máy kế tiếp không thấy. */
export function dropDrafts(uid: string) {
  for (const n of draftNames("", uid)) sessionStorage.removeItem(pre(uid) + n);
  for (const k of [...mem.keys()]) if (k.startsWith(pre(uid))) mem.delete(k);
}

/** Chữ hiện trong ô khi bản đã lưu đổi (vừa lưu, tải về, nơi khác sửa): chỉ theo bản mới nếu người dùng chưa sửa gì. */
export const followSaved = (cur: string, before: string, saved: string) => (cur === before ? saved : cur);

/**
 * Ô chữ có bản đã lưu: mở lại thì hiện phần đang gõ dở, không có thì hiện bản đã lưu. Trùng bản đã lưu thì
 * không giữ nháp. Trả về [chữ, đặt chữ, bỏ nháp]; bỏ nháp dùng sau khi lưu xong, kể cả khi ô đã đóng trong
 * lúc chờ máy chủ.
 */
export function useTextDraft(name: string, saved: string) {
  const [v, setV] = useState(() => readDraft<string>(name) ?? saved);
  const before = useRef(saved);
  useEffect(() => {
    const b = before.current;
    before.current = saved;
    if (b !== saved) setV((cur) => followSaved(cur, b, saved));
  }, [saved]);
  useEffect(() => { keepDraft(name, v.trim() === saved.trim() ? null : v); }, [name, v, saved]);
  const drop = useCallback(() => keepDraft(name, null), [name]);
  return [v, setV, drop] as const;
}
