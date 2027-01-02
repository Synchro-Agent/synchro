// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung Dữ liệu: khai với danh sách khung (frame/panes.ts). Phiên mở thư mục trên máy Mac dùng khung của app
// (desktop/ui/panels/data), để dữ liệu không rời máy.
import { lazyView } from "../../lazy";
import type { PaneDef, PaneProps } from "../frame/panes";

export const dataPane: PaneDef = {
  k: "data", label: "Dữ liệu dự án", icon: "Grid", mac: "data", when: (c) => c.cloud && !c.folder,
  View: lazyView<PaneProps>(() => import("./datapane").then((m) => m.DataPane)),
};
