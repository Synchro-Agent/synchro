"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Chip dự án của phiên trên thanh ngữ cảnh: chỉ hiện khi phiên thuộc một dự án (chọn ở nút + của ô soạn).
import * as I from "../../icons";
import { tr } from "../../i18n";
import { MenuItem } from "../desk/menu";
import type { Chip } from "../frame/chips";
import type { SpaceCtx } from "../frame/spacectx";
import { openPlace } from "./placestore";

export function projectChip({ project: p, setProject, say }: SpaceCtx): Chip[] {
  if (!p) return [];
  return [{ k: "proj", testid: "cs-proj-chip", icon: <I.Layers size={14} />, text: p.name, raw: true,
    menu: (close) => <>
      <div className="cdk-info">
        {tr("Tệp, hướng dẫn và kỹ năng của dự án được dùng trong mọi lượt của phiên này.")}</div>
      <MenuItem icon={<I.Layers size={15} />} label={tr("Mở dự án")}
        onPick={() => { close(); openPlace("projects", p.id); }} />
      <MenuItem icon={<I.X size={15} />} label={tr("Bỏ khỏi dự án")} testid="cs-proj-off"
        onPick={() => { close(); setProject(null); say(tr("Phiên không còn thuộc dự án này")); }} />
    </> }];
}
