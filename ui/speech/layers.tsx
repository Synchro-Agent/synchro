"use client";
// Lớp nổi của Speech: menu nhỏ và tấm (từ phải ở máy tính, từ dưới ở điện thoại). Gắn vào <body> vì các tấm kính của
// trang có backdrop-filter, thứ giữ mọi phần tử fixed nằm bên trong nó.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PhIcon } from "../phicon";
import { FLOATING, inFloating } from "../clickaway";

// Esc chỉ đóng lớp trên cùng.
const stack: { close: () => void }[] = [];
let wired = false;
const onKey = (e: KeyboardEvent) => {
  const top = stack[stack.length - 1];
  if (e.key !== "Escape" || !top) return;
  e.preventDefault(); e.stopImmediatePropagation();
  top.close();
};
/** Đăng ký một lớp đang mở: Esc đóng nó khi nó ở trên cùng; đóng rồi thì tiêu điểm về chỗ cũ. */
export function useLayer(close: () => void, open = true) {
  const fn = useRef(close);
  useEffect(() => { fn.current = close; });
  useEffect(() => {
    if (!open) return;
    if (!wired) { wired = true; window.addEventListener("keydown", onKey, true); }
    const me = { close: () => fn.current() }, back = document.activeElement as HTMLElement | null;
    stack.push(me);
    return () => {
      stack.splice(stack.indexOf(me), 1);
      const at = document.activeElement;
      if (back?.isConnected && (!at || at === document.body)) back.focus({ preventScroll: true });
    };
  }, [open]);
}
export const layersOpen = () => stack.length > 0;

const FOCUS = 'button:not(:disabled),input:not(:disabled),textarea,a[href],[tabindex="0"]';
const inside = (box: HTMLElement) =>
  [...box.querySelectorAll<HTMLElement>(FOCUS)].filter((x) => x.getClientRects().length > 0);
/** Tab đi vòng trong tấm. */
export function trap(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key !== "Tab") return;
  const l = inside(e.currentTarget), at = document.activeElement;
  if (!l.length) return;
  const edge = e.shiftKey ? l[0] : l[l.length - 1];
  // Vừa mở thì tiêu điểm ở chính tấm: lùi từ đó cũng phải đi vòng, không ra trang phía sau.
  if (at !== edge && at !== e.currentTarget && e.currentTarget.contains(at)) return;
  e.preventDefault();
  (e.shiftKey ? l[l.length - 1] : l[0]).focus();
}

type MenuProps = {
  by: HTMLElement; onClose: () => void; width?: number; pad?: boolean; label?: string; children: React.ReactNode;
};
export function Menu({ by, onClose, width = 240, pad, label, children }: MenuProps) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<React.CSSProperties>({ visibility: "hidden" });
  useLayer(onClose);
  useLayoutEffect(() => {
    const put = () => {
      const r = by.getBoundingClientRect(), w = box.current?.offsetWidth ?? width;
      const up = r.top > innerHeight * 0.55;
      const x = r.left + w < innerWidth - 12 ? r.left - 8 : r.right - w;
      setAt({
        // Chỗ và bề rộng là biến: ở điện thoại menu rộng hết màn, css tự đặt.
        ["--mx" as string]: `${Math.max(10, Math.min(x, innerWidth - w - 10))}px`,
        ...(up ? { bottom: innerHeight - r.top + 8 } : { top: r.bottom + 8 }),
        maxHeight: (up ? r.top : innerHeight - r.bottom) - 20,
      });
    };
    put();
    addEventListener("resize", put);
    return () => removeEventListener("resize", put);
  }, [by, width]);
  useEffect(() => {
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !by.contains(t) && !inFloating(t)) onClose();
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [by, onClose]);
  const keys = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    if ((e.target as HTMLElement).matches("textarea,input[type=range]")) return;
    const l = inside(e.currentTarget), i = l.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    l[(i + (e.key === "ArrowDown" ? 1 : -1) + l.length) % l.length]?.focus();
  };
  return createPortal(
    <div ref={box} className={`sx sx-menu ${pad ? "pad" : ""}`} role={pad ? "dialog" : "menu"} aria-label={label}
      {...{ [FLOATING]: "" }} style={{ ["--mw" as string]: `${width}px`, ...at }} onKeyDown={keys}>{children}</div>,
        document.body);
}

type BtnProps = {
  className?: string; title?: string; label?: string; width?: number; pad?: boolean; disabled?: boolean;
  children: React.ReactNode; menu: (close: () => void) => React.ReactNode;
  /** Điện thoại: mở thành tấm từ dưới, với tiêu đề này. */
  sheet?: string | false;
};
/** Nút kèm menu của nó. */
export function MenuButton({ className = "sx-tb", title, label, width, pad, disabled, children, menu,
  sheet }: BtnProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <button ref={ref} type="button" className={`${className} ${open ? "on" : ""}`} title={title} aria-label={label}
        aria-haspopup={pad || sheet ? "dialog" : "menu"} aria-expanded={open} disabled={disabled}
        onClick={() => setOpen(!open)}>{children}</button>
      {open && ref.current && (typeof sheet === "string"
        ? <Sheet title={sheet} onClose={close}>{menu(close)}</Sheet>
        : <Menu by={ref.current} onClose={close} width={width} pad={pad} label={label ?? title}>{menu(close)}</Menu>)}
    </>
  );
}

export function MenuItem({ icon, label, hint, bad, onClick }: {
  icon?: string; label: React.ReactNode; hint?: React.ReactNode; bad?: boolean; onClick: () => void;
}) {
  return (
    <button type="button" role="menuitem" className={`sx-opt ${bad ? "bad" : ""}`} onClick={onClick}>
      {icon && <PhIcon ph={icon} />}<span>{label}{hint && <small>{hint}</small>}</span>
    </button>
  );
}

/** Tấm bên: từ phải ở máy tính; từ dưới ở điện thoại, vuốt xuống để đóng. right: việc nhỏ cạnh
 *  tiêu đề. foot: hàng đứng yên ở đáy tấm. */
export function Sheet({ title, onClose, right, foot, children }: {
  title: string; onClose: () => void; right?: React.ReactNode; foot?: React.ReactNode; children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null), grip = useRef<{ y: number; at: number } | null>(null);
  useLayer(onClose);
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);
  // Kéo từ vạch nắm hay tiêu đề; thân tấm vẫn cuộn như thường.
  const down = (e: React.PointerEvent) => {
    if (!matchMedia("(max-width: 760px)").matches || (e.target as Element).closest("button")) return;
    grip.current = { y: e.clientY, at: e.timeStamp };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    if (!grip.current || !box.current) return;
    box.current.style.transform = `translateY(${Math.max(0, e.clientY - grip.current.y)}px)`;
  };
  const up = (e: React.PointerEvent) => {
    const g = grip.current;
    grip.current = null;
    if (!g || !box.current) return;
    const d = e.clientY - g.y, fast = d > 24 && d / Math.max(1, e.timeStamp - g.at) > 0.6;
    if (d > 110 || fast) onClose(); else box.current.style.transform = "";
  };
  const drag = { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up };
  return createPortal(
    <div className="sx sx-lay" {...{ [FLOATING]: "" }}>
      <button type="button" className="sx-scrim" aria-label="Đóng" tabIndex={-1} onClick={onClose} />
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- giữ Tab trong tấm */}
      <div ref={box} className="sx-sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}
        onKeyDown={trap}>
        <div className="sx-grab" {...drag}><i /></div>
        <header {...drag}><span className="grow">{title}</span>{right}
          <button type="button" className="sx-ib" aria-label="Đóng" onClick={onClose}>
            <PhIcon ph="x" /></button></header>
        <div className="sx-ri">{children}</div>
        {foot}
      </div>
    </div>, document.body);
}
