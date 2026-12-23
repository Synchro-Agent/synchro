"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Phiên mở thư mục trên máy Mac: nút Terminal, Trình duyệt, Tệp ở đầu khung (và trong bảng lệnh) mở khung của app trên
// đúng thư mục đó, thay cho workspace trên đám mây mà phiên này không dùng tới.
import { desk, useDeskFolders } from "../../desktop/bridge";
import type { PanelId } from "../../../shared/desktop/webapi";
import type { Workspace } from "../panes";

const PANEL: Record<string, PanelId> = { terminal: "terminal", browser: "preview", files: "files" };

export function useMacPanes(w: Workspace, sid: number | null): { w: Workspace; folder: string | null } {
  const folder = useDeskFolders(sid === null ? null : `code-${sid}`)[0]?.name ?? null;
  if (!folder) return { w, folder };
  return { folder, w: { ...w, toggle: (k) => {
    // Khung đám mây đang mở sẵn (agent vừa duyệt web) thì nút vẫn đóng được nó.
    if (w.pane === k) w.close();
    else if (PANEL[k]) desk()?.togglePanel(PANEL[k]);
    else w.toggle(k);
  } } };
}
