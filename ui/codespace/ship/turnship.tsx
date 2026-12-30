"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Nút "Đưa lên web" ở cuối dòng tóm tắt của một lượt đã xong, chỉ khi lượt đó làm ra hay đổi thứ mở được bằng trình
// duyệt.
import { tr } from "../../i18n";
import { filesOf } from "../frame/fold";
import type { CNode } from "../session";
import { canPublish, openShip, pageOf } from "./open";

export function TurnShip({ n, sid }: { n: CNode; sid: number | null }) {
  const paths = filesOf(n.steps ?? []).map((f) => f.path);
  if (!sid || !n.done || !canPublish(paths)) return null;
  return (
    <button type="button" className="cs-fold-a" data-testid="cs-turn-ship"
      onClick={() => openShip({ path: pageOf(paths) })}>{tr("Đưa lên web")}</button>
  );
}
