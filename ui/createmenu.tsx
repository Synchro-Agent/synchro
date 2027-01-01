"use client";
// Nút "Tạo mới" ở đầu trang Artifacts: chọn loại rồi sang trang chat ở đúng chế độ đó.
import { useEffect, useRef, useState } from "react";
import * as I from "./icons";
import { trc } from "./i18n";
import { isAway } from "./clickaway";
import type { CreateItem, StudioKey } from "./studio";
import { Menu } from "./ui";

export const CREATE_ICON: Record<StudioKey, (p: { size?: number }) => React.JSX.Element> = {
  doc: I.Article, slides: I.Slides, design: I.PenNib,
};

export function CreateMenu({ items, onCreate }: { items: CreateItem[]; onCreate: (k: StudioKey) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (isAway(box.current, e.target)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  return (
    <div ref={box} className="art-new">
      <button className="btn dark" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <I.Plus size={16} />{trc("Tạo mới", "trang Artifacts")}</button>
      <Menu open={open} className="down">
        {items.map((t) => { const Ic = CREATE_ICON[t.k]; return (
          <button key={t.k} className="menu-item" onClick={() => { setOpen(false); onCreate(t.k); }}>
            <Ic size={18} />{t.name}</button>); })}
      </Menu>
    </div>
  );
}
