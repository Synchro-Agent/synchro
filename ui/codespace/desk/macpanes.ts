"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Phiên mở thư mục trên máy Mac: nút Terminal, Trình duyệt, Tệp ở đầu khung (và trong bảng lệnh) mở khung của app trên
// đúng thư mục đó, thay cho workspace trên đám mây mà phiên này không dùng tới. Nút Xem lại của thẻ tệp đã đổi mở khung
// Thay đổi của app, vì tệp vừa sửa nằm trên máy.
import { desk, useDeskFolders, useDeskStatus } from "../../desktop/bridge";
import type { PanelId } from "../../../shared/desktop/webapi";
import type { Workspace } from "../panes";

const PANEL: Record<string, PanelId> = { terminal: "terminal", browser: "preview", files: "files" };

export function useMacPanes(w: Workspace, sid: number | null): {
  w: Workspace; folder: string | null; review: (path: string) => void;
} {
  const folder = useDeskFolders(sid === null ? null : `code-${sid}`)[0]?.name ?? null;
  const panels = useDeskStatus()?.shell?.panels;
  if (!folder) return { w, folder, review: w.viewFile };
  return { folder, review: () => desk()?.openPanel("diff"), w: { ...w, toggle: (k) => {
    // Khung đám mây đang mở sẵn (agent vừa duyệt web) thì nút vẫn đóng được nó.
    if (w.pane === k) w.close();
    // App bản cũ chưa có khung này (Xem trước): mở khung đám mây thay vì nút bấm không làm gì.
    else if (PANEL[k] && panels?.includes(PANEL[k])) desk()?.togglePanel(PANEL[k]);
    else w.toggle(k);
  } } };
}
