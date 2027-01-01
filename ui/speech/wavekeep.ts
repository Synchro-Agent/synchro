"use client";
// Sóng nhỏ và độ dài của các bản đã tạo, cho mọi danh sách. Máy chủ không ghi sẵn hai thứ này cho bản đọc hay bản đổi
// giọng, nên lấy từ lần trình duyệt giải mã để phát, hoặc đo khi hàng hiện trên màn hình: lần lượt, chỉ tệp nhỏ. Giữ theo
// tài khoản trên máy này.
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { decodePeaks } from "../audioplayer";
import { ls, userScope } from "../userscope";
import type { Item } from "./client";
import type { Peaks } from "./wave";

const KEY = "sp:waves", MOST = 300, BARS = 96, BIG = 3e6;
type Wave = { peaks: number[]; sec: number };
type Shelf = { who: string; raw: Record<string, string>; seen: Map<string, Wave>; bad: Set<string> };
let shelf: Shelf | null = null, busy = false;
const subs = new Set<() => void>(), wait = new Set<string>();
const watch = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

function cur(): Shelf {
  const who = userScope();
  if (shelf?.who === who) return shelf;
  let raw: Record<string, string> = {};
  try { raw = JSON.parse(ls.get(KEY) ?? "{}") as typeof raw; } catch (e) {
    console.debug("[speech] sóng đã giữ không đọc được:", (e as Error).message);
  }
  return shelf = { who, raw, seen: new Map(), bad: new Set() };
}
const pack = (w: Wave) => `${Math.round(w.sec * 100) / 100}|${w.peaks.map((p) => String(p).padStart(2, "0")).join("")}`;
function unpack(t: string): Wave | null {
  const [sec, bars = ""] = t.split("|"), peaks = (bars.match(/\d\d/g) ?? []).map(Number);
  return Number(sec) > 0 && peaks.length ? { sec: Number(sec), peaks } : null;
}
export function knownWave(src?: string | null): Wave | null {
  if (!src || typeof window === "undefined") return null;
  const s = cur(), hit = s.seen.get(src);
  if (hit || !s.raw[src]) return hit ?? null;
  const w = unpack(s.raw[src]);
  if (w) s.seen.set(src, w);
  return w;
}
/** Đỉnh 0 đến 99 của cả bản, dày bao nhiêu cũng được: ở đây chỉ giữ đủ cho một hàng. */
export function keepWave(src: string, peaks: Peaks, sec: number) {
  const s = cur();
  if (!src.startsWith("/") || !(sec > 0) || s.seen.has(src)) return;
  const bars = Array.from({ length: BARS }, (_, i) => {
    const a = Math.floor((i / BARS) * peaks.length), b = Math.max(a + 1, Math.floor(((i + 1) / BARS) * peaks.length));
    let m = 0;
    for (let j = a; j < b; j++) m = Math.max(m, peaks[j] ?? 0);
    return Math.min(99, Math.max(0, Math.round(m)));
  });
  const w = { peaks: bars, sec };
  s.seen.set(src, w);
  s.raw[src] = pack(w);
  for (const k of Object.keys(s.raw).slice(0, -MOST)) delete s.raw[k];
  if (!ls.set(KEY, JSON.stringify(s.raw))) console.debug("[speech] trình duyệt không cho giữ sóng, lần sau đo lại");
  for (const f of subs) f();
}
/** Bản này đo được không: tệp tiếng, đủ nhỏ để tải chỉ vì một hàng. */
export const measurable = (it: Item) => !!it.url && !!it.mime?.startsWith("audio/") && it.size > 0 && it.size <= BIG;

async function work() {
  if (busy) return;
  busy = true;
  try {
    for (let [src] = wait; src; [src] = wait) {
      const s = cur();
      if (!knownWave(src) && !s.bad.has(src)) {
        try {
          const r = await decodePeaks(src, BARS, BIG);
          if (cur() === s) keepWave(src, r.peaks.map((p) => ((p - 0.12) / 0.88) * 99), r.dur);
        } catch (e) {
          s.bad.add(src);
          console.debug("[speech] chưa đo được sóng:", src, (e as Error).message);
        }
      }
      wait.delete(src);
    }
  } finally { busy = false; }
}

/** Sóng và độ dài của một bản. el đang hiện trên màn hình thì xin đo bản chưa biết. */
export function useWave(it: Item, sec?: number, el?: React.RefObject<Element | null>) {
  const given = it.meta.peaks as Peaks | undefined, src = it.url ?? "", can = measurable(it);
  const got = useSyncExternalStore(watch, () => knownWave(src), () => null);
  const need = !!el && can && !got && !given?.length;
  useEffect(() => {
    if (!need || !el?.current) return;
    const o = new IntersectionObserver((l) => {
      if (l.some((x) => x.isIntersecting)) { wait.add(src); void work(); } else wait.delete(src);
    });
    o.observe(el.current);
    return () => { o.disconnect(); wait.delete(src); };
  }, [need, src, el]);
  return useMemo(() => ({ peaks: given?.length ? given : got?.peaks ?? null, sec: sec || got?.sec || 0, can }),
    [given, got, sec, can]);
}
