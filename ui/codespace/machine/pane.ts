// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung Màn hình máy Mac: khai với danh sách khung (frame/panes.ts). Có cả khi phiên chưa mở thư mục nào, vì ứng dụng
// và màn hình không thuộc thư mục.
import dynamic from "next/dynamic";
import type { PaneDef, PaneProps } from "../frame/panes";

export const screenPane: PaneDef = {
  k: "screen", label: "Màn hình máy Mac", icon: "Monitor", when: (c) => c.desk && c.panels.includes("computer"),
  View: dynamic<PaneProps>(() => import("./screen").then((m) => m.ScreenPane), { ssr: false }),
};
