// Chỗ đang đứng trong Speech: mục con của từng công cụ và tab mở gần nhất của mỗi việc. Ở bộ nhớ của trang, để thanh
// bên chọn thẳng được một cặp (công cụ, mục con) và rời Speech rồi quay lại vẫn đúng chỗ.
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { SpeechTool } from "../../shared/speech/data";
import type { Item } from "./client";
import type { JobKey, Tab } from "./tabs";

let subs: Partial<Record<SpeechTool, string>> = {};
const last: Partial<Record<JobKey, string>> = {};
const seen = new Set<() => void>();
const watch = (f: () => void) => { seen.add(f); return () => { seen.delete(f); }; };

export function setSub(t: SpeechTool, sub: string) {
  if (subs[t] === sub) return;
  subs = { ...subs, [t]: sub };
  seen.forEach((f) => f());
}
export const useSubs = () => useSyncExternalStore(watch, () => subs, () => subs);
export const visit = (t: Tab) => { last[t.job] = t.k; };
/** Tab để mở khi bấm một việc: tab lần trước ở việc đó, không thì tab đầu. */
export const doorOf = (tabs: Tab[], job: JobKey) =>
  tabs.find((t) => t.job === job && t.k === last[job]) ?? tabs.find((t) => t.job === job);

/**
 * Thứ đưa sang một công cụ khi mở nó: chữ từ ô Văn bản (lời tả bài nhạc, một liên kết), hay một sản phẩm cũ bấm ở Đã
 * tạo. Công cụ nhận đúng một lần, kể cả khi nó đang mở sẵn.
 */
export type Gift = { text?: string; item?: Item };
let gift: (Gift & { to: string }) | null = null;
const comes = new Set<() => void>();
export const give = (to: string, g: Gift) => { gift = { ...g, to }; comes.forEach((f) => f()); };
/** to: khóa tab của công cụ (tabs.ts). */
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
