// Dòng ngắn trong câu trả lời khi macOS chưa cho Synchro Desktop một quyền (worklog.tsx tải chậm khi lượt có dòng này).
"use client";
import "../styles/desktop-perm.css";
import * as I from "../icons";
import { tf, tr } from "../i18n";
import type { PermPart } from "../worklog";
import { desk } from "./bridge";

/**
 * Một dòng ngắn khi macOS chưa cho Synchro quyền (người dùng đã từ chối ở hộp thoại của macOS trước đó): không
 * thẻ, không trang cấp quyền. Nút "Mở Cài đặt" chỉ có khi đang ở trong Synchro Desktop và mở đúng trang Quyền riêng
 * tư; trên thiết bị khác chỉ có lời nhắc.
 */
export function PermLine({ p }: { p: PermPart }) {
  const d = desk();
  const device = p.device || tr("máy Mac của bạn");
  const text = p.perm === "screen"
    ? tf("Synchro chưa có quyền Ghi màn hình của macOS trên {device}.", { device })
    : p.perm === "ax"
      ? tf("Synchro chưa có quyền Trợ năng của macOS trên {device}.", { device })
      : tf("Synchro chưa được macOS cho điều khiển {app} trên {device}.", { app: p.app || "?", device });
  return (
    <div className="wl-perm" role="status" data-perm={p.perm}>
      <I.Lock size={13} /><span data-notr>{text}</span>
      {d && <button className="btn wl-perm-btn" onClick={() => d.openPrivacy(p.perm)}>{tr("Mở Cài đặt")}</button>}
    </div>
  );
}
