"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Các mục của Synchro mở ngay trong Levitate: hàng nút ở thanh bên và chỗ hiện chúng trong vùng hội thoại. Nội dung của
// từng mục (placeview.tsx) chỉ tải khi mở lần đầu.
import { type ReactNode, useEffect } from "react";
import * as I from "../../icons";
import { tr } from "../../i18n";
import { lazyView } from "../../lazy";
import type { SpaceCtx } from "../frame/spacectx";
import { openPlace, setPlace, usePlace, type PlaceKey } from "./placestore";

const PlaceView = lazyView(() => import("./placeview").then((m) => m.PlaceView));

type Entry = { k: PlaceKey; label: string; icon: ReactNode; on: PlaceKey[] };
/** Mục người này được dùng; quản trị viên tắt tính năng nào thì mục đó không hiện. */
function entries(c: SpaceCtx): Entry[] {
  const f = c.me?.perms.features, hub: PlaceKey[] = [];
  if (f?.connectors !== false) hub.push("connectors");
  if (f?.skills !== false) hub.push("skills");
  return [
    ...(hub.length ? [{ k: hub[0], label: tr("Skill và công cụ"), icon: <I.Sliders size={15} />, on: hub }] : []),
    { k: "brain", label: "Brain", icon: <I.Brain size={15} />, on: ["brain"] },
    ...(f?.projects === false ? []
      : [{ k: "projects" as const, label: tr("Dự án"), icon: <I.Layers size={15} />, on: ["projects" as const] }]),
    { k: "artifacts", label: "Artifacts", icon: <I.Shapes size={15} />, on: ["artifacts"] },
  ];
}

export function Places({ c, onPick }: { c: SpaceCtx; onPick: () => void }) {
  const at = usePlace((s) => s.at?.k);
  return <>{entries(c).map((e) => (
    <button key={e.k} type="button" className="cs-nav-i" data-testid={`cs-place-${e.k}`} data-notr
      aria-current={at && e.on.includes(at) ? "page" : undefined} onPointerEnter={PlaceView.preload}
      onClick={() => { openPlace(e.k); onPick(); }}>{e.icon}<span>{e.label}</span></button>
  ))}</>;
}

/** lead: nút mở thanh bên khi thanh bên đang ẩn. */
export function PlaceHost({ c, lead }: { c: SpaceCtx; lead?: ReactNode }) {
  const at = usePlace((s) => s.at), mine = !!at && entries(c).some((e) => e.on.includes(at.k));
  // Địa chỉ trỏ tới mục tài khoản này không được dùng: ở lại phiên.
  useEffect(() => { if (at && !mine) setPlace(null); }, [at, mine]);
  return at && mine ? <PlaceView c={c} at={at} lead={lead} /> : null;
}
