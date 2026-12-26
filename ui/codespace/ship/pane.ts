// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung Dữ liệu: khai với danh sách khung (frame/panes.ts).
import type { PaneDef } from "../frame/panes";

export const dataPane: PaneDef = { k: "data", label: "Dữ liệu", icon: "Grid", mac: "data", when: () => false };
