// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung Thay đổi: khai với danh sách khung (frame/panes.ts).
import type { PaneDef } from "../frame/panes";

export const changesPane: PaneDef = { k: "changes", label: "Thay đổi", icon: "Compare", mac: "diff", when: () => false };
