"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Dòng trạng thái khi agent đang điều khiển máy hay Chrome. Trong trang nó đứng sau ô soạn (Prism cần ô soạn là con đầu
// của dock); CSS đưa nó lên trên.
import type { SpaceCtx } from "../frame/spacectx";

export function LiveBar(_: { c: SpaceCtx }) { return null; }
