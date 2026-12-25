"use client";
// Dải báo mất mạng ở mọi trang của Synchro: không có nó thì một lượt đang chạy chỉ thấy "Đang suy nghĩ" mãi.
import * as I from "./icons";
import { tr } from "./i18n";
import { useOffline } from "./online";
import { toastBelow } from "./toastplace";

export function OfflineBar() {
  if (!useOffline()) return null;
  return (
    <div className="verify-banner" role="status" ref={toastBelow}>
      <span style={{ flex: "none", display: "grid" }}><I.Alert size={16} /></span>
      <span style={{ flex: "1 1 240px", minWidth: 0 }}>
        {tr("Mất mạng. Synchro tự nối lại khi có mạng, việc đang chạy ở máy chủ không dừng.")}</span>
    </div>
  );
}
