"use client";
// Lý do lỗi và trạng thái việc của Autopilot.
import { isForeign } from "../../shared/chaterror";
import { failInfo, failLine, rawCode } from "../../shared/taskerr";
import { getLang, tr, trKey } from "../i18n";
import { useApp } from "../store";
import type { Task } from "./types";

// Thông báo của máy chủ lưu chữ tiếng Việt cố định: hiện theo ngôn ngữ giao diện khi chữ đó có trong từ điển.
export const noticeText = (x: { kind?: string }, s: string) => (x.kind === "notice" ? trKey(s) : s);
// Đoạn nhiều câu dịch từng câu (từ điển tra theo cả câu), rồi ghép lại bằng một khoảng trắng.
export const trs = (...l: string[]) => l.map((x) => tr(x)).join(" ");
// Lỗi nguyên văn tiếng Anh của hãng trên giao diện tiếng Việt (hay ngược lại): câu chung, nguyên văn để ở phần chi tiết
// (như thẻ lỗi của chat). Mã máy ("529 overloaded_error: …") thì ngôn ngữ nào cũng không phải câu cho người đọc.
export const foreign = (s: string) => rawCode(s) || isForeign(s, tr(s), getLang());
/** Lý do lỗi một dòng cho dòng kết quả (đã dịch). */
export const failReason = (raw?: string) => failLine(tr(failInfo(raw, foreign).text));
/** Gói bị hãng từ chối đăng nhập: mở đúng chỗ đăng nhập lại. */
export function SignIn({ dark }: { dark?: boolean }) {
  const { openSettings } = useApp();
  return <button type="button" className={dark ? "btn dark" : "btn"}
    onClick={() => openSettings?.("Providers")}>{tr("Đăng nhập lại")}</button>;
}
// Việc một lần đã đến hạn mà đang chờ Chrome thì vẫn đang bật: tắt nó là thôi chờ.
export const isOn = (t: Task) => t.enabled || !!t.wait_since;
