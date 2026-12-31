"use client";
// Vỏ chung của mọi thứ mở ở khung đọc: đầu (tên việc, tiêu đề, dòng thông tin, nút), nội dung cuộn được, hàng nút.
// Nội dung ngắn thì hàng nút đứng ngay dưới nội dung, dài thì nằm yên ở đáy; phần này do bố cục CSS lo, mã chỉ đo xem
// nội dung có tràn không để kẻ đường ngăn.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { tr } from "../i18n";
import * as I from "../icons";

/** Khung đọc đứng ở đâu. cover: phủ lên danh sách (màn hẹp, điện thoại), nút đóng là "Quay lại" ở đầu; side: mở thêm
 *  bên phải, có nút X; fixed: cột phải luôn có đó, không cần nút đóng. */
export const PanePlace = createContext<"cover" | "side" | "fixed">("side");

export function Pane({ over, title, meta, acts, foot, dock, onClose, children }: {
  over?: ReactNode; title: ReactNode; meta?: ReactNode; acts?: ReactNode; foot?: ReactNode;
  /** Hàng nút có ô nhập: luôn nằm ở đáy, không nhảy theo nội dung đang dài ra. */
  dock?: boolean; onClose?: () => void; children?: ReactNode;
}) {
  const place = useContext(PanePlace), body = useRef<HTMLDivElement>(null), [full, setFull] = useState(false);
  useEffect(() => {
    const b = body.current;
    if (!b) return;
    const see = () => setFull(b.scrollHeight > b.clientHeight + 1);
    see();
    const ro = new ResizeObserver(see);
    ro.observe(b);
    if (b.firstElementChild) ro.observe(b.firstElementChild);
    return () => ro.disconnect();
  }, []);
  return <div className={`au-pane${foot ? "" : " bare"}${dock ? " au-dock" : ""}`} data-full={full || undefined}>
    <header className="au-dh">
      {place === "cover" && onClose && <button type="button" className="icon-btn au-back" onClick={onClose}
        aria-label={tr("Quay lại")}><I.ChevronL size={18} /></button>}
      <div className="au-dt">
        {over && <p className="au-ov">{over}</p>}
        {typeof title === "string" ? <h2 tabIndex={-1} data-notr
          data-long={title.length > 90 || undefined}>{title}</h2> : title}
        {meta && <p className="au-meta">{meta}</p>}
      </div>
      <div className="au-da">{acts}
        {place === "side" && onClose && <button type="button" className="icon-btn" onClick={onClose}
          aria-label={tr("Đóng")} data-tip={tr("Đóng")}><I.X size={16} /></button>}</div>
    </header>
    <div className="au-db" ref={body}><div className="au-dc">{children}</div></div>
    {foot && <footer className="au-df"><div className="au-dc">{foot}</div></footer>}
  </div>;
}
