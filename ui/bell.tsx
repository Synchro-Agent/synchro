"use client";
// Nút chuông ở chân thanh bên: thông báo của chính Synchro (bản mới, đăng nhập lại, lời nhắc trong bình luận). Tách khỏi
// Autopilot: trang đó chỉ có việc. Danh sách chỉ tải khi mở.
import { useEffect, useRef } from "react";
import { tf, trc } from "./i18n";
import * as I from "./icons";
import { useInbox } from "./inboxcount";
import { lazyView } from "./lazy";
import { Menu } from "./ui";

const BellList = lazyView(() => import("./belllist").then((m) => m.BellList),
  <div className="bell-list" aria-busy="true" />);

export function Bell({ say }: { say: (m: string) => void }) {
  const { notes, bell, setBell } = useInbox(), box = useRef<HTMLDivElement>(null);
  const open = bell !== null, close = () => setBell(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setBell(null); };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation(); setBell(null); box.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", out); document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc, true);
    };
  }, [open, setBell]);
  const label = notes ? tf("Thông báo, {n} chưa đọc", { n: notes }) : trc("Thông báo", "chuông");
  return <div ref={box} className="side-bell">
    <button type="button" className="icon-btn side-search" aria-label={label} data-tip={open ? undefined : label}
      aria-haspopup="dialog" aria-expanded={open} onClick={() => setBell(open ? null : "")}>
      <I.Icon name="Bell" size={16} />{notes > 0 && <i className="bell-dot" aria-hidden />}</button>
    <Menu open={open} role="dialog" className="bell-menu" style={{ bottom: 52, left: 12, right: 12 }}>
      <BellList at={bell ?? ""} say={say} onClose={close} /></Menu>
  </div>;
}
