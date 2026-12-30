"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Thanh của khung Xem trước: đang xem gì, tải lại, cỡ màn hình, sáng tối, bản cũ, chỉnh, đưa lên web.
import { type ReactNode, useRef, useState } from "react";
import * as I from "../../icons";
import { tf, tr, trc } from "../../i18n";
import { MenuItem, MenuList } from "../desk/menu";
import { Popper, useMenu } from "../menus";
import type { Page } from "./api";
import { portUrl } from "./open";

export type Target = { k: "file"; path: string } | { k: "url"; url: string };
export type Dark = "auto" | "light" | "dark";
export const SIZES: { w: number; h: number; name: string }[] = [
  { w: 390, h: 844, name: "Điện thoại" }, { w: 768, h: 1024, name: "Máy tính bảng" },
  { w: 1024, h: 768, name: "Máy tính nhỏ" }, { w: 1440, h: 900, name: "Máy tính" },
];
export const nameOf = (t: Target) => (t.k === "file" ? t.path.split("/").pop()! : t.url.replace(/^https?:\/\//, "")
  .replace(/\/$/, ""));

/** Nút mở menu nổi. */
function Drop({ cls, testid, title, face, right, opened, children }: {
  cls: string; testid: string; title: string; face: ReactNode; right?: boolean; opened?: () => void;
  children: (close: () => void, btn: React.RefObject<HTMLButtonElement | null>) => ReactNode;
}) {
  const m = useMenu(), btn = useRef<HTMLButtonElement>(null), close = () => m.setOpen(false);
  return (
    <div ref={m.ref} className="cs-pop-anchor">
      <button ref={btn} type="button" className={cls} data-testid={testid} aria-haspopup="menu" aria-expanded={m.open}
        aria-label={title} title={title} onClick={() => {
          if (!m.open) opened?.();
          m.setOpen(!m.open);
        }}>{face}</button>
      {m.open && <Popper anchor={btn} right={right}>{children(close, btn)}</Popper>}
    </div>
  );
}
export { Drop };

function Addr({ go }: { go: (url: string) => void }) {
  const [v, setV] = useState("");
  return (
    <form className="cs-st-addr" onSubmit={(e) => {
      e.preventDefault();
      const s = v.trim();
      if (s) go(/^\d+$/.test(s) ? portUrl(Number(s)) : /^https?:\/\//i.test(s) ? s : `http://${s}`);
    }}>
      <input value={v} onChange={(e) => setV(e.target.value)} aria-label={tr("Địa chỉ của máy chủ thử")}
        placeholder="localhost:3000" spellCheck={false} data-testid="cs-st-addr"
        onKeyDown={(e) => { if (e.key !== "Escape") e.stopPropagation(); }} />
    </form>
  );
}

export function Bar(p: {
  target: Target | null; pages: Page[]; ports: number[]; pick: (t: Target) => void; reload: () => void; busy: boolean;
  size: number; setSize: (w: number) => void; dark: Dark; setDark: (d: Dark) => void;
  versions: ReactNode; canEdit: boolean; edit: boolean; setEdit: (v: boolean) => void; undo: (() => void) | null;
  redo: (() => void) | null; full: () => void; isFull: boolean; ship: () => void;
  /** Danh sách trang vừa mở: đọc lại. */
  opened: () => void;
  /** Lưu tệp đang xem thành artifact; null khi đang xem thứ khác. */
  keep: (() => void) | null;
}) {
  const [q, setQ] = useState(""), t = p.target;
  const icon = t?.k === "url" ? <I.Globe size={14} /> : <I.FileText size={14} />;
  const found = p.pages.filter((x) => x.path.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 40);
  return (
    <div className="cs-st-bar" role="toolbar" aria-label={tr("Xem trước")}>
      <Drop cls="cs-chip cs-st-what" testid="cs-st-what" opened={p.opened}
        title={t?.k === "file" ? t.path : tr("Chọn trang để xem")}
        face={<>{t && icon}<span className="cs-ell" data-notr={t ? true : undefined}>
          {t ? nameOf(t) : trc("Chọn trang", "codeSpace")}</span><I.Chevron size={12} /></>}>
        {(close, btn) => <MenuList close={close} from={btn} testid="cs-st-pages">
          {p.pages.length > 8 && <input className="cs-st-find" value={q} onChange={(e) => setQ(e.target.value)}
            placeholder={trc("Tìm tệp", "codeSpace")} aria-label={trc("Tìm tệp", "codeSpace")} />}
          {!!p.ports.length && <div className="cs-st-sec">{tr("Máy chủ đang chạy")}</div>}
          {p.ports.map((n) => <MenuItem key={n} icon={<I.Globe size={14} />} label={`localhost:${n}`}
            checked={t?.k === "url" && t.url.includes(`:${n}`)} onPick={() => { close();
              p.pick({ k: "url", url: portUrl(n) }); }} />)}
          <Addr go={(url) => { close(); p.pick({ k: "url", url }); }} />
          {!!found.length && <div className="cs-st-sec">{tr("Tệp trong phiên")}</div>}
          {found.map((x) => <MenuItem key={x.path} icon={/\.(?:html?|pdf)$/i.test(x.path) ? <I.FileText size={14} />
            : <I.Image size={14} />} label={x.path.split("/").pop()!}
          desc={x.path.includes("/") ? x.path.slice(0, x.path.lastIndexOf("/")) : undefined}
          checked={t?.k === "file" && t.path === x.path}
          onPick={() => { close(); p.pick({ k: "file", path: x.path }); }} />)}
          {!p.pages.length && !p.ports.length && <div className="cs-st-none">{tr("Chưa có trang nào")}</div>}
          {p.keep && <><div className="cs-st-line" /><MenuItem icon={<I.Shapes size={14} />}
            label={tr("Lưu thành artifact")} testid="cs-st-keep" onPick={() => { close(); p.keep?.(); }} /></>}
        </MenuList>}
      </Drop>
      <button type="button" className="cs-icon" data-testid="cs-st-reload" disabled={!t} data-spin={p.busy || undefined}
        aria-label={tr("Tải lại")} title={tr("Tải lại")} onClick={p.reload}><I.Retry size={15} /></button>
      <span className="cs-flex" />
      {p.edit ? <>
        <button type="button" className="cs-icon" data-testid="cs-st-undo" disabled={!p.undo}
          aria-label={tr("Hoàn tác")}
          title={tr("Hoàn tác")} onClick={() => p.undo?.()}><I.Restore size={15} /></button>
        <button type="button" className="cs-icon cs-st-flip" data-testid="cs-st-redo" disabled={!p.redo}
          aria-label={trc("Làm lại", "codeSpace")} title={trc("Làm lại", "codeSpace")}
          onClick={() => p.redo?.()}><I.Restore size={15} /></button>
      </> : p.versions}
      <Drop cls="cs-icon cs-st-size" testid="cs-st-size" title={tr("Cỡ màn hình")} right
        face={p.size ? <span data-notr>{p.size}</span> : <I.Monitor size={15} />}>
        {(close, btn) => <MenuList close={close} from={btn}>
          <MenuItem icon={<I.Expand size={14} />} label={trc("Vừa khung", "codeSpace")} checked={!p.size}
            onPick={() => { close(); p.setSize(0); }} />
          {SIZES.map((s) => <MenuItem key={s.w} icon={s.w < 500 ? <I.Icon name="Phone" size={14} /> : s.w < 1000
            ? <I.Icon name="Tablet" size={14} /> : <I.Monitor size={14} />} label={tr(s.name)} desc={String(s.w)}
          checked={p.size === s.w} onPick={() => { close(); p.setSize(s.w); }} />)}
          <OwnSize now={p.size} set={(w) => { close(); p.setSize(w); }} />
          <div className="cs-st-line" />
          {([["auto", trc("Theo Levitate", "codeSpace"), <I.CircleDashed key="a" size={14} />],
            ["light", trc("Sáng", "codeSpace"), <I.Sun key="s" size={14} />],
            ["dark", trc("Tối", "codeSpace"), <I.Moon key="m" size={14} />]] as [Dark, string, ReactNode][])
            .map(([k, name, ic]) => <MenuItem key={k} icon={ic} label={name} checked={p.dark === k}
              testid={`cs-st-${k}`}
              onPick={() => { close(); p.setDark(k); }} />)}
          <div className="cs-st-line" />
          <MenuItem icon={<I.Expand size={14} />} label={p.isFull ? tr("Thoát toàn màn hình") : tr("Toàn màn hình")}
            testid="cs-st-full"
            onPick={() => { close(); p.full(); }} />
        </MenuList>}
      </Drop>
      {p.canEdit && <button type="button" className="cs-chip cs-st-edit" data-testid="cs-st-edit" aria-pressed={p.edit}
        onClick={() => p.setEdit(!p.edit)} title={tf("{a} (Esc để thoát)", { a: tr("Chỉnh trên trang") })}>
        <I.Pencil size={14} /><span>{p.edit ? tr("Xong") : trc("Chỉnh", "codeSpace")}</span></button>}
      <button type="button" className="cs-chip cs-st-ship" data-testid="cs-st-ship" onClick={p.ship}
        title={tr("Đưa lên web")}>
        <I.Rocket size={14} /><span>{tr("Đưa lên web")}</span></button>
    </div>
  );
}
function OwnSize({ now, set }: { now: number; set: (w: number) => void }) {
  const own = now && !SIZES.some((s) => s.w === now) ? String(now) : "", [v, setV] = useState(own);
  return (
    <form className="cs-st-own" onSubmit={(e) => {
      e.preventDefault();
      const w = Math.round(Number(v));
      if (w >= 240 && w <= 3840) set(w);
    }}><label>{trc("Cỡ khác", "codeSpace")}<input inputMode="numeric" value={v} placeholder="1280"
      data-testid="cs-st-own"
      onChange={(e) => setV(e.target.value.replace(/\D/g, "").slice(0, 4))} /></label></form>
  );
}
