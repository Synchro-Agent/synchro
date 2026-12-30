"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Khung Màn hình máy Mac: ảnh agent đang thấy và từng thao tác do khung của app vẽ (trang không đọc được gì ở đó),
// quanh nó là mức quyền của phiên và các máy chủ chạy trên máy này.
import { useRef, useState } from "react";
import * as I from "../../icons";
import { tr } from "../../i18n";
import { useDeskPluginCount, useDeskStatus } from "../../desktop/bridge";
import { useMachine } from "../../desktop/machine";
import { MacMenu } from "../desk/macmenu";
import type { PaneProps } from "../frame/panes";
import { useSlot } from "../frame/useslot";

export function ScreenPane({ sid, active, say, hold }: PaneProps) {
  const chat = sid === null ? null : `code-${sid}`;
  const slot = useRef<HTMLDivElement>(null);
  const on = useSlot(slot, active ? "computer" : null, hold);
  const st = useDeskStatus();
  const mac = useMachine(chat);
  const n = useDeskPluginCount(chat);
  const [open, setOpen] = useState(false);
  const paused = st?.phase === "paused";
  return (
    <div className="cs-scr">
      <p className="cs-scr-h" role="status">
        <i className="cs-mdot" data-on={!paused || undefined} data-warn={paused || undefined} />
        {paused ? tr("Synchro trên máy này đang tạm dừng") : mac?.full
          ? tr("Phiên này ở Toàn quyền: không hỏi trước khi dùng ứng dụng và màn hình.")
          : mac?.mode === "auto" ? tr("Phiên này ở Tự động: đọc trang web hay thư xong thì hỏi lại trước khi thao tác.")
            : tr("Levitate hỏi bạn trước khi thao tác trên ứng dụng.")}</p>
      <div ref={slot} className="cs-slot cs-scr-s" data-testid="cs-screen-slot" data-on={on || undefined}>
        <span>{st?.shell?.slot ? tr("Màn hình máy Mac")
          : tr("Cập nhật Synchro trên máy này để xem màn hình ở đây.")}</span>
      </div>
      {n > 0 && (
        <div className="cs-scr-m">
          <button type="button" className="cs-scr-mb" aria-expanded={open} data-testid="cs-screen-servers"
            onClick={() => setOpen(!open)}><I.Package size={14} />{tr("Máy chủ MCP trên máy")}
            <span className="cs-muted">{n}</span><I.Chevron size={13} /></button>
          {open && <MacMenu chat={chat} say={say} />}
        </div>
      )}
    </div>
  );
}
