// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Các khung mở được ở bên phải: một danh sách duy nhất cho dải thẻ, nút đầu khung và menu "+". Khung nào do mảng nào làm
// thì mảng đó tự khai (pane.ts trong thư mục của nó).
import type { ComponentType } from "react";
import type { IconName } from "../../phosphor-data";
import type { PanelId } from "../../../shared/desktop/webapi";
import { screenPane } from "../machine/pane";
import { dataPane } from "../ship/pane";
import { changesPane } from "../solid/pane";
import { previewPane } from "../studio/pane";
import type { SpaceCtx } from "./spacectx";

export type PaneKey = "preview" | "changes" | "files" | "terminal" | "browser" | "xcode" | "screen" | "data" | "block"
  | "web";
/** desk: trong Synchro Desktop. folder: phiên mở thư mục trên máy. cloud: workspace trên đám mây dùng được. panels: khung
 *  mà bản app này có. */
export type PaneCtx = { desk: boolean; folder: boolean; cloud: boolean; panels: PanelId[] };
export type PaneProps = {
  sid: number | null; active: boolean; say: (m: string) => void; arg?: unknown; c: SpaceCtx;
  /** Đang kéo đổi bề rộng khung: khung của app (useSlot) tạm ẩn rồi đặt lại một lần. */
  hold: boolean;
};
export type PaneDef = {
  k: PaneKey; label: string; icon: IconName; when: (c: PaneCtx) => boolean;
  /** Khung của app hiện vào chỗ này khi phiên mở thư mục trên máy. */
  mac?: PanelId;
  View?: ComponentType<PaneProps> & { preload?: () => void };
};
const has = (c: PaneCtx, p: PanelId) => c.folder && c.panels.includes(p);
export const PANES: PaneDef[] = [
  previewPane,
  changesPane,
  { k: "terminal", label: "Terminal", icon: "Terminal", mac: "terminal", when: () => true },
  { k: "files", label: "Tệp", icon: "Folder", mac: "files", when: () => true },
  { k: "browser", label: "Trình duyệt", icon: "Globe", when: () => true },
  { k: "xcode", label: "Xcode", icon: "Cube", mac: "simulator", when: (c) => has(c, "simulator") },
  screenPane,
  dataPane,
];
/** Khung mở được lúc này: khung tự khai là có, hay app có khung đó cho thư mục đang mở. */
export const panesFor = (c: PaneCtx) => PANES.filter((d) => d.when(c) || (!!d.mac && has(c, d.mac)));
/** Bốn khung có nút riêng ở đầu khung hội thoại; các khung còn lại nằm trong menu ⋮. */
export const HEAD_PANES: PaneKey[] = ["preview", "changes", "terminal", "files"];
