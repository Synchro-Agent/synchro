"use client";
// Việc dài đang chạy ở ElevenLabs (lồng tiếng, podcast, sách nói, nhúng web, công cụ mới): con số ở hàng trên, và lời
// báo khi xong dù đang ở công cụ khác.
import { useEffect, useRef, useState } from "react";
import { api, running, usePlan, type Item } from "./client";

const OP: Record<string, string> = { dub: "dub", podcast: "project", book: "project", native: "native",
  more: "more/job" };
const EVERY = 10_000;
/** tab: đổi công cụ thì đọc lại danh sách, vì việc vừa gửi nằm ở công cụ vừa rời. */
export function useLongJobs(tab: string, onDone: (it: Item) => void): Item[] {
  const plan = usePlan(), used = plan?.credits.used, ok = !!plan?.connected;
  const [items, setItems] = useState<Item[]>([]), done = useRef(onDone), list = useRef(items);
  useEffect(() => { done.current = onDone; list.current = items; });
  // Gửi việc xong máy chủ trả số credit mới: cũng là lúc danh sách có thêm một việc.
  useEffect(() => {
    if (!ok) return;
    let live = true;
    api<{ items: Item[] }>(`items?kinds=${Object.keys(OP).join(",")}&limit=20`).then((j) => {
      if (live) setItems(j.items.filter(running));
    }).catch((e: Error) => console.warn("[speech] chưa đọc được việc đang chạy:", e.message));
    return () => { live = false; };
  }, [ok, tab, used]);
  const any = items.length > 0;
  useEffect(() => {
    if (!any) return;
    let live = true, t: ReturnType<typeof setTimeout>;
    const round = async () => {
      for (const it of list.current) {
        const j = await api<{ item: Item }>(`${OP[it.kind]}?id=${encodeURIComponent(it.id)}`).catch((e: Error) => {
          console.warn("[speech] chưa hỏi được một việc:", e.message);
          return null;
        });
        if (!live) return;
        if (!j || running(j.item)) continue;
        setItems((l) => l.filter((x) => x.id !== it.id));
        done.current(j.item);
      }
      if (live) t = setTimeout(round, EVERY);
    };
    t = setTimeout(round, EVERY / 2);
    return () => { live = false; clearTimeout(t); };
  }, [any]);
  return items;
}
