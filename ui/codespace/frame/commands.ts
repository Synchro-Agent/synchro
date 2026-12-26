// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Sổ lệnh của Levitate: mỗi mảng tự ghi mục của mình vào bảng lệnh (⌘K) và menu ⋮ của đầu khung. Ghi trong một effect,
// hàm trả về gỡ mục ra.
import type { ReactNode } from "react";
import type { PalItem } from "../menus";

export type MenuEntry = { k: string; label: string; icon: ReactNode; run: () => void; off?: boolean };
const cmds = new Map<string, () => PalItem[]>();
const menus = new Map<string, () => MenuEntry[]>();
const put = <T,>(m: Map<string, () => T[]>, id: string, f: () => T[]) => {
  m.set(id, f);
  return () => { if (m.get(id) === f) m.delete(id); };
};
export const addCommands = (id: string, f: () => PalItem[]) => put(cmds, id, f);
export const addMenu = (id: string, f: () => MenuEntry[]) => put(menus, id, f);
export const commandItems = () => [...cmds.values()].flatMap((f) => f());
export const menuEntries = () => [...menus.values()].flatMap((f) => f());
