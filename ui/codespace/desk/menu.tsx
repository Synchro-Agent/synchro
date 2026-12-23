"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Bảng chọn của thanh thư mục, dùng được bằng bàn phím: mở ra thì mục đầu nhận phím, mũi tên để đi, Escape hay chọn xong
// thì về lại nút đã mở nó, Tab ra ngoài thì đóng. Đặt ngay sau nút mở, trong cùng một .cdk-wrap.
import { type KeyboardEvent, type ReactNode, useLayoutEffect, useRef } from "react";

export function DeskMenu({ close, right, children }: { close: () => void; right?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const items = () => [...ref.current!.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')];
  useLayoutEffect(() => {
    const box = ref.current!, from = box.previousElementSibling as HTMLElement | null;
    (items()[0] ?? box).focus();
    return () => { if (box.contains(document.activeElement)) from?.focus(); };
  }, []);
  const key = (e: KeyboardEvent) => {
    const all = items(), i = all.indexOf(document.activeElement as HTMLElement), n = all.length;
    const to = { ArrowDown: i + 1, ArrowUp: i < 0 ? n - 1 : i - 1 + n, Home: 0, End: n - 1 }[e.key];
    if (to === undefined || !n) return;
    e.preventDefault();
    all[to % n].focus();
  };
  return (
    <div ref={ref} className={`cdk-menu${right ? " cdk-right" : ""}`} role="menu" tabIndex={-1} onKeyDown={key}
      onBlur={(e) => {
        // relatedTarget rỗng là cả cửa sổ mất tiêu điểm, hay bấm chuột ra ngoài (useClickAway lo): không đóng ở đây.
        const to = e.relatedTarget as Node | null;
        if (to && !e.currentTarget.parentElement?.contains(to)) close();
      }}>{children}</div>
  );
}
