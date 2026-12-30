// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung Xem trước: khai với danh sách khung (frame/panes.ts). Phiên mở thư mục trên máy Mac thì chỗ này là khung Xem
// trước của app; phiên trên đám mây thì là phòng thiết kế ở preview.tsx.
import dynamic from "next/dynamic";
import type { PaneDef, PaneProps } from "../frame/panes";

export const previewPane: PaneDef = {
  k: "preview", label: "Xem trước", icon: "Eye", mac: "preview", when: (c) => !c.folder && c.cloud,
  View: dynamic<PaneProps>(() => import("./preview").then((m) => m.PreviewPane), { ssr: false }),
};
