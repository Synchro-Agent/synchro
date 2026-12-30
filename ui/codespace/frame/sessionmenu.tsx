"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Việc làm được với một phiên (đổi tên, ghim, lưu trữ, xóa), dùng chung cho hàng của nó ở thanh bên và tên phiên ở đầu
// khung hội thoại.
import dynamic from "next/dynamic";
import { type RefObject, useState } from "react";
import * as I from "../../icons";
import { tr } from "../../i18n";
import type { CodeItem } from "../../hometypes";
import { MenuItem, MenuList } from "../desk/menu";
import { Popper, useMenu } from "../menus";
import { AskLine } from "../repo";
const DeleteAsk = dynamic(() => import("../ship/deleteask").then((m) => m.DeleteAsk), { ssr: false });

export type SessionOps = {
  patch: (id: number, p: Partial<CodeItem>) => void; remove: (id: number) => void;
  say: (m: string) => void;
};
export function SessionMenu({ c, anchor, m, right, patch, remove, say }: SessionOps & {
  c: CodeItem; anchor: RefObject<HTMLElement | null>; m: ReturnType<typeof useMenu>; right?: boolean;
}) {
  const [ask, setAsk] = useState<"rename" | "delete" | null>(null);
  const pick = (f: () => void) => () => { m.setOpen(false); f(); };
  // Bảng và hộp thoại gắn vào body nhưng sự kiện vẫn đi theo cây React: chặn lại để không thành một cú bấm vào hàng.
  return (
    <span className="cs-row-m-host" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => {
      if (e.key !== "Escape") e.stopPropagation();
    }}>
      {m.open && (
        <Popper anchor={anchor} right={right}>
          <MenuList close={() => m.setOpen(false)} from={anchor}>
            <MenuItem icon={<I.Pencil size={15} />} label={tr("Đổi tên")} testid="cs-row-rename"
              onPick={pick(() => setAsk("rename"))} />
            <MenuItem icon={c.pinned ? <I.PinOff size={15} /> : <I.Pin size={15} />}
              label={c.pinned ? tr("Bỏ ghim") : tr("Ghim")} onPick={pick(() => patch(c.id, { pinned: !c.pinned }))} />
            <MenuItem icon={<I.Archive size={15} />} label={c.archived ? tr("Bỏ lưu trữ") : tr("Lưu trữ")}
              onPick={pick(() => patch(c.id, { archived: !c.archived }))} />
            <MenuItem icon={<I.Trash size={15} />} label={tr("Xóa")} testid="cs-row-delete" danger
              onPick={pick(() => setAsk("delete"))} />
          </MenuList>
        </Popper>
      )}
      {ask === "rename" && (
        <AskLine title={tr("Đổi tên phiên")} init={c.title} ok={tr("Lưu")} need onCancel={() => setAsk(null)}
          onOk={(t) => { setAsk(null); patch(c.id, { title: t.slice(0, 80) }); }} />
      )}
      {ask === "delete" && <DeleteAsk sid={c.id} title={c.title} say={say} onCancel={() => setAsk(null)}
        onOk={() => { setAsk(null); remove(c.id); }} />}
    </span>
  );
}
