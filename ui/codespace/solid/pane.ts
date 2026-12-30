// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung Thay đổi: khai với danh sách khung (frame/panes.ts). Phiên mở thư mục trên máy Mac thì chỗ này là khung của
// app.
import dynamic from "next/dynamic";
import type { PaneDef, PaneProps } from "../frame/panes";

export const changesPane: PaneDef = {
  k: "changes", label: "Thay đổi", icon: "Compare", mac: "diff", when: (c) => c.cloud && !c.folder,
  View: dynamic<PaneProps>(() => import("./changes").then((m) => m.ChangesPane), { ssr: false }),
};
