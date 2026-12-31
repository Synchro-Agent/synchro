"use client";
// Tên việc là chính ô sửa tên: chữ to như tiêu đề, dài thì xuống dòng, Enter là xong.
import { useLayoutEffect, useRef } from "react";
import { trc } from "../i18n";

export function Title({ value, onChange, placeholder }: {
  value: string; onChange: (v: string) => void; placeholder?: string;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const b = box.current;
    if (!b) return;
    const fit = () => { b.style.height = "auto"; b.style.height = `${b.scrollHeight}px`; };
    fit();
    // Khung đọc đổi bề ngang thì tên xuống dòng khác.
    let w = b.clientWidth;
    const ro = new ResizeObserver(() => { if (b.clientWidth !== w) { w = b.clientWidth; fit(); } });
    ro.observe(b);
    return () => ro.disconnect();
  }, [value]);
  return <textarea ref={box} className="auj-ttl" rows={1} value={value} maxLength={120} spellCheck={false} data-notr
    aria-label={trc("Tên việc", "autopilot")} placeholder={placeholder}
    onChange={(e) => onChange(e.target.value.replace(/\n/g, " "))}
    onKeyDown={(e) => {
      if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); box.current?.blur(); }
    }} />;
}
