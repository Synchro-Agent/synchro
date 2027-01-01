// Chỗ đang đứng trong Speech: mục con của từng công cụ và công cụ đang mở ở trang Công cụ. Ở bộ nhớ của trang, để bảng
// lệnh chọn thẳng được một cặp (công cụ, mục con), và sang Đã tạo hay Giọng rồi quay lại vẫn đúng công cụ đang làm dở.
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { SpeechTool } from "../../shared/speech/data";
import type { Item } from "./client";
import { pageOf } from "./tabs";

let subs: Partial<Record<SpeechTool, string>> = {};
let door: { tool: SpeechTool; sub?: string } = { tool: "home" };
const seen = new Set<() => void>();
const watch = (f: () => void) => { seen.add(f); return () => { seen.delete(f); }; };

export function setSub(t: SpeechTool, sub: string) {
  if (subs[t] === sub) return;
  subs = { ...subs, [t]: sub };
  seen.forEach((f) => f());
}
export const useSubs = () => useSyncExternalStore(watch, () => subs, () => subs);
/** Ghi lại chỗ vừa mở ở trang Công cụ. Mở chính danh sách là thôi nhớ công cụ trước. */
export const visit = (tool: SpeechTool, sub?: string) => {
  if (pageOf(tool) === "tools" && tool !== "changes") door = { tool, sub };
};
/** Chỗ mở khi từ Đã tạo hay Giọng bấm Công cụ. */
export const doorOf = () => door;

/**
 * Thứ đưa sang một công cụ khi mở nó: chữ từ ô Đọc văn bản (lời tả bài nhạc, một liên kết), hay một sản phẩm cũ bấm ở
 * Đã tạo. Công cụ nhận đúng một lần, kể cả khi nó đang mở sẵn.
 */
export type Gift = { text?: string; item?: Item };
let gift: (Gift & { to: string }) | null = null;
const comes = new Set<() => void>();
export const give = (to: string, g: Gift) => { gift = { ...g, to }; comes.forEach((f) => f()); };
/** to: khóa của công cụ (tabs.ts). */
export function useGift(to: string, take: (g: Gift) => void) {
  const fn = useRef(take);
  useEffect(() => { fn.current = take; });
  useEffect(() => {
    const open = () => {
      if (gift?.to !== to) return;
      const g = gift;
      gift = null;
      fn.current(g);
    };
    open();
    comes.add(open);
    return () => { comes.delete(open); };
  }, [to]);
}
