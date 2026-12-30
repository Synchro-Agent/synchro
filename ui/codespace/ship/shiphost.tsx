"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Chỗ gắn các hộp thoại Đưa lên web và Chia sẻ phiên, lệnh trong ⌘K và menu ⋮, dấu "Đã lên web" ở thanh ngữ cảnh.
import { useEffect, useRef } from "react";
import * as I from "../../icons";
import { tr } from "../../i18n";
import { lazyView } from "../../lazy";
import { addCommands, addMenu } from "../frame/commands";
import type { SpaceCtx } from "../frame/spacectx";
import { closeShip, openShare, openShip, useShipStore, useSite } from "./open";

const ShipDialog = lazyView(() => import("./shipdialog").then((m) => m.ShipDialog), null);
const ShareDialog = lazyView(() => import("./sharedialog").then((m) => m.ShareDialog), null);

export function ShipHost({ c }: { c: SpaceCtx }) {
  const { ship, share } = useShipStore();
  // Đổi phiên khi hộp thoại đang mở: hộp thoại nói về phiên cũ, đóng lại.
  const sid = useRef(c.sid);
  useEffect(() => {
    if (sid.current !== c.sid) closeShip();
    sid.current = c.sid;
  }, [c.sid]);
  const on = !!c.sid;
  useEffect(() => {
    if (!on) return;
    const a = addCommands("ship", () => [
      { t: tr("Đưa lên web"), d: tr("Cho sản phẩm một địa chỉ riêng để gửi cho người khác"), f: () => openShip() },
      { t: tr("Chia sẻ phiên"), d: tr("Đường dẫn chỉ đọc tới hội thoại và code đã đổi"), f: () => openShare() },
    ]);
    const b = addMenu("ship", () => [
      { k: "ship", label: tr("Đưa lên web"), icon: <I.Rocket size={15} />, run: () => openShip() },
      { k: "share", label: tr("Chia sẻ phiên"), icon: <I.Connect size={15} />, run: () => openShare() },
    ]);
    return () => { a(); b(); };
  }, [on]);
  if (!c.sid) return null;
  return (
    <>
      {ship && <ShipDialog c={c} sid={c.sid} ask={ship} onClose={closeShip} />}
      {share && <ShareDialog c={c} sid={c.sid} ask={share} onClose={closeShip} />}
    </>
  );
}

/** Dấu "Đã lên web" ở thanh ngữ cảnh dưới ô soạn. */
export function ShipChip({ c }: { c: SpaceCtx }) {
  const site = useSite(c.sid);
  if (!site || site.blocked) return null;
  return (
    <button type="button" className="cs-chip cs-ship-chip" data-testid="cs-ship-chip" title={site.title}
      onClick={() => openShip()}><I.Globe size={13} />{tr("Đã lên web")}</button>
  );
}
