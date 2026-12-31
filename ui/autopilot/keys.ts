"use client";
// Phím tắt của Autopilot. Đang gõ chữ, đang mở hộp hỏi hay danh mục thì phím thuộc về chỗ đó.
import { useEffect } from "react";
import { useEvent } from "../useevent";

export type Keys = {
  /** Dòng trước, dòng sau. */
  move: (step: 1 | -1) => void;
  /** Lần chạy trước, lần chạy sau của việc đang mở. */
  turn: (step: 1 | -1) => void;
  add: () => void; find: () => void;
  /** Đóng thứ trên cùng; false: không có gì để đóng. */
  close: () => boolean;
};
const TYPING = "input,textarea,select,[contenteditable=true]";
export function useKeys(k: Keys) {
  const on = useEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    if (document.querySelector(".overlay,.menu:not(.out),[data-floating]:not(:empty)")) return;
    const el = e.target as HTMLElement | null, typing = !!el?.closest?.(TYPING);
    if (e.key === "Escape") { if (!typing && k.close()) e.preventDefault(); return; }
    // Thanh chuyển mục và nhóm lựa chọn có phím mũi tên riêng.
    if (typing || el?.closest?.("[role=tablist],[role=radiogroup],[role=slider]")) return;
    const f = e.key === "ArrowDown" ? () => k.move(1) : e.key === "ArrowUp" ? () => k.move(-1)
      : e.key === "ArrowLeft" ? () => k.turn(-1) : e.key === "ArrowRight" ? () => k.turn(1)
      : e.key === "/" ? k.find : e.key === "n" || e.key === "N" ? k.add : null;
    if (f) { e.preventDefault(); f(); }
  });
  useEffect(() => {
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [on]);
}
