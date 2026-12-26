"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung nào của phiên là khung của app: phiên mở thư mục trên máy Mac thì Terminal, Tệp, Thay đổi, Xem trước là khung
// của app trên đúng thư mục đó, thay cho workspace trên đám mây mà phiên này không dùng tới. App hiện khung ngay trong
// khung bên phải của Levitate (frame/useslot.ts); app bản cũ chưa làm được thì mở ở cột riêng của app như trước.
import { useMemo } from "react";
import { desk, useDeskFolders, useDeskStatus } from "../../desktop/bridge";
import type { PanelId } from "../../../shared/desktop/webapi";
import { PANES, type PaneCtx, type PaneKey } from "../frame/panes";

export type MacPanes = {
  desk: boolean; folder: string | null; panels: PanelId[];
  /** Khung của app hiện được trong khung bên phải của trang. */
  slot: boolean;
  /** Khung app đang mở ở cột riêng (app bản cũ). */
  docked: PanelId | null;
  /** Khung của app ứng với k trong phiên này, null khi k là khung của trang. */
  panelOf: (k: PaneKey) => PanelId | null;
};
export function useMacPanes(sid: number | null): MacPanes {
  const folder = useDeskFolders(sid === null ? null : `code-${sid}`)[0]?.name ?? null;
  const shell = useDeskStatus()?.shell;
  return useMemo(() => {
    const panels = shell?.panels ?? [], slot = !!shell?.slot && !!desk()?.slot;
    return { desk: !!desk(), folder, panels, slot, docked: slot ? null : shell?.panel ?? null,
      panelOf: (k) => {
        const p = PANES.find((d) => d.k === k)?.mac;
        return p && folder && panels.includes(p) ? p : null;
      } };
  }, [folder, shell]);
}
export const paneCtx = (m: MacPanes, cloud: boolean): PaneCtx =>
  ({ desk: m.desk, folder: !!m.folder, cloud, panels: m.panels });
