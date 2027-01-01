"use client";
// Các danh mục của Autopilot: của một việc và của một lần chạy. Gắn vào <body> để không bị khung
// cuộn cắt, tự lật lên khi phía dưới thiếu chỗ.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useClickAway } from "../clickaway";
import { tr, trc } from "../i18n";
import * as I from "../icons";
import { Menu } from "../ui";
import type { Act, Item, Task } from "./types";

const EDGE = 8, GAP = 6, TALL = 372;

/** Nút tròn có danh mục. children nhận hàm đóng. */
function MenuButton({ icon, label, children }: {
  icon: ReactNode; label: string; children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false), btn = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<React.CSSProperties>({ visibility: "hidden" });
  const box = useClickAway(() => setOpen(false));
  const pop = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const b = btn.current!.getBoundingClientRect(), m = pop.current!.querySelector<HTMLElement>(".menu")!;
    const w = m.offsetWidth, h = m.scrollHeight, under = innerHeight - b.bottom - GAP - EDGE, over = b.top - GAP - EDGE;
    const up = h > under && over > under, room = Math.min(TALL, up ? over : under);
    setPos({ left: Math.max(EDGE, Math.min(b.right - w, innerWidth - w - EDGE)), maxHeight: room,
      ...(up ? { bottom: innerHeight - b.top + GAP } : { top: b.bottom + GAP }) });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    // Trang cuộn hay đổi cỡ làm nút dời chỗ: đóng, như các danh mục khác.
    const shutNow = () => setOpen(false);
    const scrolled = (e: Event) => { if (!pop.current?.contains(e.target as Node)) shutNow(); };
    window.addEventListener("resize", shutNow);
    document.addEventListener("scroll", scrolled, true);
    return () => {
      window.removeEventListener("resize", shutNow);
      document.removeEventListener("scroll", scrolled, true);
    };
  }, [open]);
  const shut = () => setOpen(false);
  return <span ref={box}>
    <button type="button" ref={btn} className="icon-btn" aria-label={label} data-tip={label}
      aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{icon}</button>
    {typeof document !== "undefined" && createPortal(<div ref={pop} data-floating onMouseDown={(e) => {
      // Bấm trong danh mục không phải là bấm ra ngoài. Khung nổi nằm ngoài DOM của nút.
      e.stopPropagation();
    }}><Menu open={open} className="au-menu" style={pos} opener={btn}>{open && children(shut)}</Menu></div>,
    document.body)}
  </span>;
}
const Row = ({ icon, label, onPick }: { icon: ReactNode; label: string; onPick: () => void }) => (
  <button type="button" className="menu-item" onClick={onPick}>{icon}<span>{label}</span></button>);

/** Danh mục của một lần chạy. */
export function RunMenu({ x, act }: { x: Item; act: Act }) {
  if (x.status === "running" || x.status === "waiting") return null;
  return <MenuButton icon={<I.Dots size={16} />} label={trc("Thêm", "autopilot")}>{(close) => (
    <Row icon={<I.Trash size={16} />} label={tr("Xóa khỏi lịch sử chạy")}
      onPick={() => { close(); void act.remove([x.run]); }} />)}</MenuButton>;
}

/** Danh mục của một việc. */
export function JobMenu({ t, act }: { t: Task; act: Act }) {
  return <MenuButton icon={<I.Dots size={16} />} label={trc("Thêm", "autopilot")}>{(close) => {
    const go = (f: () => void) => () => { close(); f(); };
    return <>
      <Row icon={<I.Chat2 size={16} />} label={tr("Xem kết quả trong danh sách đoạn chat")} onPick={go(act.results)} />
      <hr />
      <Row icon={<I.Trash size={16} />} label={tr("Xóa việc này")} onPick={go(() => act.del(t))} />
    </>;
  }}</MenuButton>;
}
