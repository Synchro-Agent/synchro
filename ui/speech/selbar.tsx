"use client";
// Thanh nhỏ trên đoạn chữ đang bôi ở trang Văn bản. Điện thoại đã có thanh của hệ điều hành ở đúng chỗ đó nên thôi.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useFrameInfo } from "./frame";
import type { EditorHandle } from "./script";

const TALL = 48;
export function SelBar({ paper, children }: {
  paper: React.RefObject<EditorHandle | null>; children: (part: string, close: () => void) => React.ReactNode;
}) {
  const { phone } = useFrameInfo(), [at, setAt] = useState<{ left: number; top: number; text: string } | null>(null);
  useEffect(() => {
    if (phone) return;
    // Chờ thả chuột rồi mới hiện: thanh nằm dưới con trỏ lúc đang bôi thì không bôi tiếp được.
    let down = false;
    const look = () => {
      const s = getSelection(), el = paper.current?.el(), text = s?.toString().trim() ?? "";
      if (down || !el || !s || s.isCollapsed || !text || !el.contains(s.anchorNode)
        || !el.contains(s.focusNode)) { setAt(null); return; }
      const r = s.getRangeAt(0).getBoundingClientRect();
      if (r.bottom < TALL || r.top > innerHeight) { setAt(null); return; }
      setAt({ left: Math.max(12, Math.min(r.left, innerWidth - 380)), top: r.top > 2 * TALL ? r.top - TALL
        : r.bottom + 10, text });
    };
    const press = (e: PointerEvent) => { down = !!paper.current?.el()?.contains(e.target as Node); };
    const free = () => { down = false; look(); };
    document.addEventListener("selectionchange", look);
    addEventListener("pointerdown", press); addEventListener("pointerup", free);
    addEventListener("scroll", look, true); addEventListener("resize", look);
    return () => {
      document.removeEventListener("selectionchange", look);
      removeEventListener("pointerdown", press); removeEventListener("pointerup", free);
      removeEventListener("scroll", look, true); removeEventListener("resize", look);
    };
  }, [phone, paper]);
  if (!at) return null;
  return createPortal(
    // Giữ vùng đang bôi khi bấm nút: nút không lấy tiêu điểm của ô chữ.
    <div className="sx sx-sel" role="toolbar" aria-label="Đoạn đang chọn" style={{ left: at.left, top: at.top }}
      onMouseDown={(e) => e.preventDefault()}>{children(at.text, () => setAt(null))}</div>, document.body);
}
