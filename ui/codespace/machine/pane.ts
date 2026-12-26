// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung Màn hình máy Mac: khai với danh sách khung (frame/panes.ts).
import type { PaneDef } from "../frame/panes";

export const screenPane: PaneDef = { k: "screen", label: "Màn hình", icon: "Monitor", mac: "computer", when: () => false };
