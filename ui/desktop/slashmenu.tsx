// Danh sách lệnh gạch chéo, cách lọc và menu của ô soạn tin (web và Synchro Desktop). Tải chậm qua useSlashKit
// (slash.ts): trang đầu không mang danh sách, mã và CSS của menu.
"use client";
import { useLayoutEffect, useRef, useState } from "react";
import "../styles/slash.css";
import * as I from "../icons";
import { tr } from "../i18n";
import type { SlashCmd } from "./slash";

export const SLASH: SlashCmd[] = [
  { id: "moi", label: "Đoạn chat mới", desc: "Bắt đầu đoạn chat mới", icon: "Plus", desk: false },
  { id: "model", label: "Chọn model", desc: "Đổi model cho tin này", icon: "Sparkle", desk: false },
  { id: "skill", label: "Dùng skill", desc: "Chọn skill trong Kho kỹ năng", icon: "Scroll", desk: false },
  { id: "thu-muc", label: "Thêm thư mục", desc: "Cho Synchro làm việc trên một thư mục của máy", icon: "FolderPlus",
    desk: true },
  { id: "terminal", label: "Mở khung Terminal", desc: "Terminal thật của máy, cạnh đoạn chat", icon: "Terminal",
    desk: true },
  { id: "tep", label: "Mở khung Tệp", desc: "Tệp trong các thư mục đã thêm", icon: "FolderOpen", desk: true },
  { id: "man-hinh", label: "Mở khung Màn hình", desc: "Xem Synchro thao tác trên máy", icon: "Monitor", desk: true },
  { id: "tam-dung", label: "Tạm dừng Synchro trên máy này", desc: "Dừng ngay mọi việc trên máy", icon: "Pause",
    desk: true },
  { id: "plugins", label: "Plugin trên máy", desc: "Máy chủ MCP và tiện ích trên máy", icon: "Package", desk: true },
];

/** Bỏ dấu, chữ thường: "/thu" khớp "Thêm thư mục" lẫn "thu-muc". */
const fold = (x: string) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();

/** Lệnh khớp chữ đang gõ sau dấu /. Trên web chỉ có lệnh chung; /plugins chỉ khi máy đã cài plugin. */
export function slashMatches(q: string, inDesk: boolean, plugins = false): SlashCmd[] {
  const k = fold(q.trim());
  return SLASH.filter((c) => (inDesk || !c.desk) && (c.id !== "plugins" || plugins)
    && (!k || c.id.includes(k) || fold(tr(c.label)).includes(k) || fold(c.label).includes(k)));
}

export function SlashMenu({ list, sel, onHover,
  onPick }: { list: SlashCmd[]; sel: number; onHover: (i: number) => void; onPick: (c: SlashCmd) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [maxH, setMaxH] = useState<number>();
  // Menu mở lên trên ô soạn tin (hay xuống dưới, ở ô soạn của dự án): cao tối đa bằng khoảng trống thật phía đó, để ô
  // soạn ở giữa trang chủ không đẩy phần đầu danh sách ra khỏi màn hình.
  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.parentElement?.getBoundingClientRect();
    if (!el || !box) return;
    const below = getComputedStyle(el).bottom === "auto";
    const room = below ? window.innerHeight - box.bottom : box.top;
    setMaxH(Math.max(160, Math.min(480, room - 16)));
  }, []);
  // Mục đang chọn bằng phím mũi tên luôn nằm trong vùng nhìn thấy của danh sách.
  useLayoutEffect(() => {
    ref.current?.querySelectorAll(".menu-item")[sel]?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  if (!list.length) return null;
  return (
    <div ref={ref} className="at-menu slash-menu" role="listbox" tabIndex={-1} aria-label={tr("Lệnh")}
      style={{ maxHeight: maxH }} onMouseDown={(e) => e.preventDefault()}>
      <div className="at-h">{tr("Lệnh")}</div>
      {list.map((c, i) => (
        <button key={c.id} type="button" role="option" aria-selected={i === sel}
          className={`menu-item${i === sel ? " on" : ""}`}
          onMouseEnter={() => onHover(i)} onClick={() => onPick(c)}>
          <I.Icon name={c.icon} size={16} />
          <span className="slash-t"><span>{tr(c.label)}</span><small>{tr(c.desc)}</small></span>
          <span className="sc" data-notr>/{c.id}</span>
        </button>))}
    </div>
  );
}
