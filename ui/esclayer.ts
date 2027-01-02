"use client";
// Menu, hộp thoại và bảng nổi đang mở, lớp nào mở sau nằm trên. Esc chỉ đóng lớp trên cùng: một chỗ nghe phím cho mọi
// lớp, vì mỗi lớp tự nghe thì một lần bấm đóng cả menu lẫn hộp thoại chứa nó. Bắt ở pha capture của document: trước ô
// soạn và trước hộp thoại nghe ở pha nổi bọt, sau danh sách chọn (ui/listbox.tsx, bắt ở window).
import { useEffect, useRef } from "react";

const open: { close: () => void }[] = [];
export function onEsc(e: KeyboardEvent) {
  const top = open[open.length - 1];
  // Bộ gõ đang ghép chữ: Esc đó bỏ chữ đang ghép, không phải đóng.
  if (e.key !== "Escape" || !top || e.isComposing) return;
  e.stopPropagation();
  top.close();
}
export function pushLayer(close: () => void) {
  const me = { close };
  if (!open.length) document.addEventListener("keydown", onEsc, true);
  open.push(me);
  return () => {
    open.splice(open.indexOf(me), 1);
    if (!open.length) document.removeEventListener("keydown", onEsc, true);
  };
}
/** Trong lúc on, Esc gọi close nếu đây là lớp trên cùng. */
export function useLayer(on: boolean, close: () => void) {
  const f = useRef(close);
  useEffect(() => { f.current = close; });
  useEffect(() => (on ? pushLayer(() => f.current()) : undefined), [on]);
}
/** Bảng nổi phủ lên khung (bảng tổng quan ở màn hẹp): Esc hay chạm vào phần còn lại của khung thì đóng. inner, area:
 *  bộ chọn của bảng và của khung chứa nó. Chạm ngoài khung (hộp thoại, menu mở từ bảng) không đóng. */
export function useFloating(on: boolean, inner: string, area: string, close: () => void) {
  useLayer(on, close);
  const f = useRef(close);
  useEffect(() => { f.current = close; });
  useEffect(() => {
    if (!on) return;
    const h = (e: PointerEvent) => {
      const t = e.target as Element;
      if (t.closest(area) && !t.closest(inner)) f.current();
    };
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, [on, inner, area]);
}
