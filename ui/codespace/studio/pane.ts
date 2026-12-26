// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung Xem trước: khai với danh sách khung (frame/panes.ts).
import type { PaneDef } from "../frame/panes";

export const previewPane: PaneDef = { k: "preview", label: "Xem trước", icon: "Eye", mac: "preview", when: () => false };
