"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Ruột của một menu mở từ nút (thanh ngữ cảnh, đầu khung), dùng được bằng bàn phím: mở ra thì mục đầu nhận phím, mũi tên
// để đi, Escape hay chọn xong thì về lại nút đã mở nó, Tab ra ngoài thì đóng. Chỗ đứng do Popper lo.
import { type KeyboardEvent, type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";
import * as I from "../../icons";

export function MenuList({ close, from, children, testid = "context-menu-popup" }: {
  close: () => void; from?: RefObject<HTMLElement | null>; children: ReactNode; testid?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const items = () => [...ref.current!.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')];
  useLayoutEffect(() => {
    const box = ref.current!, back = from?.current;
    // Popper giấu bảng tới khi đo xong chỗ đứng, mà phần tử đang giấu không nhận được phím: đợi tới nhịp vẽ.
    const t = requestAnimationFrame(() => (items()[0] ?? box).focus({ preventScroll: true }));
    return () => { cancelAnimationFrame(t); if (box.contains(document.activeElement)) back?.focus(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const key = (e: KeyboardEvent) => {
    const all = items(), i = all.indexOf(document.activeElement as HTMLElement), n = all.length;
    const to = { ArrowDown: i + 1, ArrowUp: i < 0 ? n - 1 : i - 1 + n, Home: 0, End: n - 1 }[e.key];
    if (to === undefined || !n) return;
    e.preventDefault();
    all[to % n].focus();
  };
  return (
    <div ref={ref} className="cs-menu cs-menu-s cdk-menu" data-testid={testid} role="menu" tabIndex={-1} onKeyDown={key}
      onBlur={(e) => {
        // relatedTarget rỗng là cả cửa sổ mất tiêu điểm, hay bấm chuột ra ngoài (useMenu lo): không đóng ở đây.
        const to = e.relatedTarget as Node | null;
        if (to && !e.currentTarget.contains(to) && !from?.current?.contains(to)) close();
      }}>{children}</div>
  );
}
/** Một mục của menu. desc: chữ nhỏ ở cuối hàng; checked: mục có dấu chọn. */
export function MenuItem({ icon, label, desc, off, checked, danger, testid, onPick }: {
  icon: ReactNode; label: string; desc?: string; off?: boolean; checked?: boolean; danger?: boolean; testid?: string;
  onPick: () => void;
}) {
  return (
    <button type="button" role={checked === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={checked}
      className="agy-overlay-item cs-mi" data-testid={testid} data-danger={danger ? "" : undefined} disabled={off}
      onClick={onPick}>
      <span className="cs-mi-l">{icon}{label}</span>{desc && <em>{desc}</em>}
      {checked && <I.Check size={14} />}</button>
  );
}
