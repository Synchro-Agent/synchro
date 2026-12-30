"use client";
// Chuột và bàn phím cho khung xem màn hình của trình duyệt workspace (ui/screenview.ts): khung Trình duyệt và khung Xem
// trước của Levitate dùng chung. Một ô nhập ẩn nhận bàn phím nên bộ gõ tiếng Việt (Telex, VNI…) và dán chữ chạy đúng.
import { useRef } from "react";
import type { ScreenView } from "./screenview";

const BTN = ["left", "middle", "right"] as const;
const MOD = (e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) =>
  (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);

export function useScreenInput(sv: React.RefObject<ScreenView | null>, label: string) {
  const kb = useRef<HTMLTextAreaElement>(null), composing = useRef(false);
  const send = (o: Record<string, unknown>) => sv.current?.send(o);
  const focus = () => kb.current?.focus({ preventScroll: true });
  // Di chuột: tối đa một lần mỗi nhịp làm tươi (rê chuột, kéo thả mượt); bấm / nhả gửi ngay, sau vị trí chuột mới nhất.
  const mouse = (type: string) => (e: React.MouseEvent) => {
    const v = sv.current;
    if (!v) return;
    const moved = type === "mouseMoved";
    const button = moved ? (e.buttons & 1 ? "left" : e.buttons & 2 ? "right" : "none") : BTN[e.button] ?? "left";
    const ev = { t: "mouse", type, ...v.pt(e.clientX, e.clientY), button, buttons: e.buttons,
      clickCount: moved ? 0 : e.detail || 1, mod: MOD(e) };
    if (moved) return v.move(ev);
    if (type === "mousePressed") { e.preventDefault(); focus(); }
    v.input(ev);
  };
  const key = (type: "down" | "up") => (e: React.KeyboardEvent) => {
    // Bộ gõ (Telex, VNI, tiếng Nhật…) đang ghép chữ: để ô nhập ẩn nhận, ghép xong mới gửi cả chữ.
    if (composing.current || e.nativeEvent.isComposing || e.keyCode === 229) return;
    // Dán / sao chép: để trình duyệt xử lý.
    if ((e.metaKey || e.ctrlKey) && ["v", "c", "x"].includes(e.key.toLowerCase())) return;
    e.preventDefault();
    const printable = e.key.length === 1 && !e.ctrlKey && !e.metaKey;
    const text = printable ? e.key : e.key === "Enter" ? "\r" : undefined;
    send({ t: "key", type: type === "up" ? "keyUp" : text ? "keyDown" : "rawKeyDown", key: e.key, code: e.code,
      text: type === "down" ? text : undefined, kc: e.keyCode, mod: MOD(e) });
  };
  const typed = (el: HTMLTextAreaElement, t: string) => { if (t) send({ t: "text", text: t }); el.value = ""; };
  return {
    focus,
    view: { onMouseDown: mouse("mousePressed"), onMouseUp: mouse("mouseReleased"), onMouseMove: mouse("mouseMoved"),
      onContextMenu: (e: React.MouseEvent) => e.preventDefault() },
    keys: <textarea ref={kb} className="bp-kb" aria-label={label} autoCapitalize="off" autoComplete="off"
      autoCorrect="off" spellCheck={false} data-notr onKeyDown={key("down")} onKeyUp={key("up")}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={(e) => { composing.current = false; typed(e.currentTarget, e.data || e.currentTarget.value); }}
      onInput={(e) => { if (!composing.current) typed(e.currentTarget, e.currentTarget.value); }}
      onPaste={(e) => { e.preventDefault(); send({ t: "text", text: e.clipboardData.getData("text") }); }} />,
  };
}
