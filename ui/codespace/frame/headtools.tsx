"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Nhóm nút ở đầu khung hội thoại: Xem trước, Thay đổi (kèm số dòng), Terminal, Tệp và menu ⋮ có mọi khung còn lại, bảng
// tổng quan và mục của các mảng khác. Cột hẹp (điện thoại, khung bên phải kéo rộng): còn một nút khung và menu ⋮. Khung
// nào chưa có trong phiên này thì không có nút.
import dynamic from "next/dynamic";
import { useRef } from "react";
import * as I from "../../icons";
import { tr, trc } from "../../i18n";
import { MenuItem, MenuList } from "../desk/menu";
import { Popper, useMenu } from "../menus";
import type { Workspace } from "../panes";
import { desk } from "../../desktop/bridge";
import { menuEntries } from "./commands";
import { HEAD_PANES } from "./panes";

const MacSum = dynamic(() => import("../desk/deskbar").then((m) => m.MacSum), { ssr: false });
// Nút Terminal mang mốc toggle-aux-sidebar như nút Terminal của chủ nhà gốc.
const testid = (k: string) => (k === "terminal" ? "toggle-aux-sidebar" : `cs-pane-${k}`);

/** Số dòng thêm, bớt của phiên; không có thay đổi thì không hiện gì. */
export function Sum({ add, del }: { add: number; del: number }) {
  if (!add && !del) return null;
  return <span className="cs-head-n" data-testid="cs-head-sum" data-notr><span className="cs-add">+{add}</span>
    <span className="cs-del">−{del}</span></span>;
}

export function HeadTools({ w, sid, rail, onRail }: {
  w: Workspace; sid: number | null; rail: boolean; onRail: () => void;
}) {
  const m = useMenu();
  const btn = useRef<HTMLButtonElement>(null);
  const head = HEAD_PANES.flatMap((k) => w.avail.filter((d) => d.k === k));
  const files = w.git?.git ? w.git.files : [];
  const done = (f: () => void) => () => { m.setOpen(false); f(); };
  const last = w.avail.find((d) => d.k === (w.pane ?? w.last)) ?? head[0];
  // App bản cũ chưa đặt được terminal của máy vào trang: phiên không mở thư mục vẫn mở được nó ở cột riêng của app.
  const macTerm = !w.mac.folder && !w.mac.slot && w.mac.panels.includes("terminal");
  return <>
    {head.map((d) => (
      <button key={d.k} type="button" className="cs-icon cs-head-p" data-testid={testid(d.k)} aria-pressed={w.isOn(d.k)}
        data-k={d.k} aria-label={trc(d.label, "khung")} title={trc(d.label, "khung")} onClick={() => w.toggle(d.k)}>
        <I.Icon name={d.icon} size={16} />
        {d.k === "changes" && (w.mac.folder && sid !== null ? <MacSum chat={`code-${sid}`} />
          : <Sum add={files.reduce((n, f) => n + f.add, 0)} del={files.reduce((n, f) => n + f.del, 0)} />)}</button>
    ))}
    {last && <button type="button" className="cs-icon cs-head-one" data-testid="cs-head-pane" aria-pressed={!!w.pane}
      aria-label={tr("Khung bên phải")} title={trc(last.label, "khung")} onClick={() => w.toggle(last.k)}>
      <I.PanelR size={16} /></button>}
    <div ref={m.ref} className="cs-pop-anchor cs-head-more">
      <button ref={btn} type="button" className="cs-icon" data-testid="cs-head-more" aria-haspopup="menu"
        aria-expanded={m.open} aria-label={tr("Thêm")} title={tr("Thêm")} onClick={() => m.setOpen(!m.open)}>
        <I.Dots size={16} /></button>
      {m.open && (
        <Popper anchor={btn} right><MenuList close={() => m.setOpen(false)} from={btn}>
          <MenuItem icon={<I.PanelR size={15} />} label={tr("Tổng quan phiên")} checked={rail} testid="cs-head-overview"
            onPick={done(onRail)} />
          {w.avail.map((d) => <MenuItem key={d.k} icon={<I.Icon name={d.icon} size={15} />}
            label={trc(d.label, "khung")} checked={w.isOn(d.k)} testid={`cs-head-${d.k}`}
            onPick={done(() => w.toggle(d.k))} />)}
          {macTerm && <MenuItem icon={<I.Icon name="MacTerminal" size={15} />} label={tr("Terminal của máy Mac")}
            checked={w.mac.docked === "terminal"} testid="cs-head-macterm"
            onPick={done(() => desk()?.togglePanel("terminal"))} />}
          {menuEntries().map((x) => <MenuItem key={x.k} icon={x.icon} label={x.label} off={x.off}
            testid={`cs-head-${x.k}`} onPick={done(x.run)} />)}
        </MenuList></Popper>
      )}
    </div>
    {/* Prism dựa vào nút này để biết bảng tổng quan đang mở: người dùng mở bảng từ menu ⋮. */}
    <button type="button" className="cs-icon cs-head-ov" data-testid="toggle-overview-panel" aria-pressed={rail}
      aria-label={tr("Tổng quan phiên")} title={tr("Tổng quan phiên")} onClick={onRail}><I.PanelR size={16} /></button>
  </>;
}
