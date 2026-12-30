"use client";
// Tên loại, khả năng, lý do lỗi và trạng thái việc của Autopilot.
import { isForeign } from "../../shared/chaterror";
import { failInfo, failLine } from "../../shared/taskerr";
import { getLang, tf, tr, trc, trKey } from "../i18n";
import * as I from "../icons";
import { useApp } from "../store";
import { nextText } from "./time";
import type { Task } from "./types";

// Thông báo của máy chủ lưu chữ tiếng Việt cố định: hiện theo ngôn ngữ giao diện khi chữ đó có trong từ điển.
export const noticeText = (x: { kind?: string }, s: string) => (x.kind === "notice" ? trKey(s) : s);
// Khả năng việc tự động hay cần (tên như ở Cài đặt → Khả năng).
export const CAPS: [string, string][] = [["browse", "Browser control"], ["code", "Code execution and file creation"], ["net", "Allow network egress"]];
export const KIND_ICON = {
  skill: <I.Sparkle size={16} />, action: <I.Rocket size={16} />, site: <I.Globe size={16} />,
  tool: <I.Wrench size={16} />,
};
export const KIND_LABEL = { skill: "Tạo skill", action: "Việc cần làm", site: "Cho phép trang web", tool: "Dùng công cụ" };
export const APPROVE = { skill: "Tạo skill", action: "Cho phép làm", site: "Cho phép trang này", tool: "Cho phép chạy" };
// Đoạn nhiều câu dịch từng câu (từ điển tra theo cả câu), rồi ghép lại bằng một khoảng trắng.
export const trs = (...l: string[]) => l.map((x) => tr(x)).join(" ");
// Lỗi nguyên văn tiếng Anh của hãng trên giao diện tiếng Việt (hay ngược lại): câu chung, nguyên văn để ở phần chi tiết (như thẻ lỗi của chat).
export const foreign = (s: string) => isForeign(s, tr(s), getLang());
/** Lý do lỗi một dòng cho dòng kết quả (đã dịch). */
export const failReason = (raw?: string) => failLine(tr(failInfo(raw, foreign).text));
/** Gói bị hãng từ chối đăng nhập: mở đúng chỗ đăng nhập lại. */
export function SignIn({ dark, sm }: { dark?: boolean; sm?: boolean }) {
  const { openSettings } = useApp();
  return <button type="button" className={`btn${dark ? " dark" : ""}${sm ? " sm tk-signin" : ""}`}
    onClick={() => openSettings?.("Providers")}>{tr("Đăng nhập lại")}</button>;
}
// Việc một lần đã đến hạn mà đang chờ Chrome thì vẫn đang bật: tắt nó là thôi chờ.
export const isOn = (t: Task) => t.enabled || !!t.wait_since;
// Trạng thái sau lịch trên thẻ việc: đang chờ Chrome, lần chạy tới, việc một lần đã chạy, hay đang tạm dừng.
export const jobState = (t: Task) => t.relogin ? ` · ${tf("tạm dừng: gói {name} cần đăng nhập lại", { name: t.relogin })}`
  : t.wait_since ? ` · ${tr("đang chờ Chrome")}`
  : t.enabled && t.next_run_at ? ` · ${tr("lần tới")} ${nextText(t.schedule.tz, t.next_run_at)}`
  : !t.enabled && t.schedule.kind === "once" && t.last ? ` · ${trc("đã chạy", "autopilot")}`
  : !t.enabled ? ` · ${tr("đang tạm dừng")}` : "";
export const LoadErr = ({ title, err, retry }: { title: string; err: string; retry: () => void }) => <div className="err-box" role="alert"><b>{title}</b><span>{tr(err)}</span><button className="btn" onClick={retry}>{tr("Thử lại")}</button></div>;
