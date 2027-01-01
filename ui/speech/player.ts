"use client";
// Máy phát của Speech: một thẻ audio cho mọi thứ nghe được (bản vừa tạo, tệp nguồn, giọng nghe thử). Bàn nghe, chữ chạy
// theo tiếng, quả cầu giọng đều đọc vị trí ở đây; lúc phát chúng chỉ đổi transform theo khung hình, không dựng lại React.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { playOnly } from "../audioplayer";

export type Now = {
  src: string; title: string;
  /** Khóa tab đã mở tiếng này: sang công cụ khác thì bàn nghe hiện một dòng để dừng nó. */
  home: string;
  playing: boolean; dur: number; bad: boolean; rate: number; loop: boolean;
};
const EMPTY: Now = { src: "", title: "", home: "", playing: false, dur: 0, bad: false, rate: 1, loop: false };
let now = EMPTY, t = 0, last = 0, raf = 0, want = -1;
let au: HTMLAudioElement | null = null;
const subs = new Set<() => void>();
const frames = new Set<() => void>();
const draw = () => frames.forEach((f) => f());
const set = (p: Partial<Now>) => { now = { ...now, ...p }; subs.forEach((f) => f()); draw(); };

// Đồng hồ khung hình cho chuyển động mượt; thẻ audio là chuẩn: lệch quá 120 ms thì theo nó. Đang chờ dữ liệu thì đứng.
function tick(at: number) {
  if (!now.playing || !au) return;
  if (au.readyState > 2) t += ((at - last) / 1000) * now.rate;
  last = at;
  if (au.readyState > 2 && Math.abs(au.currentTime - t) > 0.12) t = au.currentTime;
  if (now.dur && t > now.dur) t = now.dur;
  draw();
  raf = requestAnimationFrame(tick);
}
function jump() {
  if (!au || want < 0) return;
  au.currentTime = want;
  want = -1;
}
function audio() {
  if (au) return au;
  const a = new Audio();
  a.preload = "metadata";
  a.onloadedmetadata = () => {
    jump();
    if (Number.isFinite(a.duration) && a.duration > 0) set({ dur: a.duration });
  };
  // Bản ghi webm của trình duyệt chỉ biết độ dài khi đã đọc hết: báo sau thì nhận sau.
  a.ondurationchange = () => { if (Number.isFinite(a.duration) && a.duration > 0) set({ dur: a.duration }); };
  a.onplay = () => {
    playOnly(a);
    last = performance.now();
    set({ playing: true });
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(tick);
  };
  a.onpause = () => { cancelAnimationFrame(raf); set({ playing: false }); };
  a.onended = () => { t = now.dur || a.currentTime; set({ playing: false }); };
  a.onerror = () => {
    if (!now.src) return;
    console.warn("[speech] không phát được:", a.error?.code, a.error?.message);
    set({ playing: false, bad: true });
  };
  return (au = a);
}

/**
 * Mỗi lúc một máy phát. Công cụ k vừa bày bàn nghe với các bản srcs (rỗng: đang tạo): tiếng đang chạy là một trong
 * số đó (cùng tệp gốc) thì bàn này giữ luôn, tiếng khác của công cụ trước thì dừng.
 */
export function takeOver(k: string, srcs: string[]) {
  if (!now.src || !now.home || now.home === k || now.home === "hear") return;
  if (srcs.includes(now.src)) set({ home: k }); else player.close();
}
/** Đổi sang tệp khác ở công cụ k: tiếng của tệp cũ dừng lại, vì nút dừng của nó không còn trên trang. */
export const hush = (k: string) => { if (now.home === k) player.close(); };
export const player = {
  now: () => now,
  /** Vị trí (giây) của một bản; bản khác đang phát thì 0. */
  at: (src?: string) => (src && src === now.src ? t : 0),
  /** Nạp một bản, đứng ở giây at. sec: độ dài đã biết, dùng tới khi trình duyệt tự báo. */
  load(src: string, o: { at?: number; title?: string; home?: string; sec?: number } = {}) {
    const a = audio(), at = Math.max(0, o.at ?? 0);
    if (src !== now.src) {
      now = { ...now, src, title: "", home: "", playing: false, bad: false, dur: o.sec ?? 0 };
      a.src = src;
      a.loop = now.loop;
    }
    t = at; want = at;
    if (a.readyState > 0) jump();
    a.playbackRate = now.rate;
    set({ title: o.title ?? now.title, home: o.home ?? now.home });
  },
  play() {
    if (!now.src || now.bad) return;
    const a = audio();
    if (now.dur && t >= now.dur - 0.05) { t = 0; want = 0; jump(); }
    // Đổi bản liên tiếp hủy lời gọi trước, và trình duyệt có thể chặn tự phát: người dùng bấm Phát lại là được.
    a.play().catch((e: Error) => console.debug("[speech] chưa phát:", e.message));
  },
  pause() { au?.pause(); },
  toggle(src: string, o: { title?: string; home?: string; sec?: number } = {}) {
    if (now.src === src && now.playing) { player.pause(); return; }
    // Tua trước rồi mới phát thì bản đã nạp mà chưa có công cụ nào đứng tên: ghi lại, để sang trang khác còn chỗ dừng.
    if (now.src !== src) player.load(src, o); else if (o.home) set({ home: o.home, title: o.title ?? now.title });
    player.play();
  },
  seek(to: number) {
    if (!now.src) return;
    t = Math.max(0, now.dur ? Math.min(to, now.dur) : to);
    want = t;
    last = performance.now();
    if (audio().readyState > 0) jump();
    draw();
  },
  rate(r: number) { if (au) au.playbackRate = r; set({ rate: r }); },
  loop(on: boolean) { if (au) au.loop = on; set({ loop: on }); },
  close() {
    if (!au) return;
    au.pause(); au.removeAttribute("src"); au.load();
    t = 0;
    set({ src: "", title: "", home: "", playing: false, dur: 0, bad: false });
  },
};

const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useNow = () => useSyncExternalStore(sub, player.now, () => EMPTY);
/** Có đang phát bản này không: chỉ dựng lại khi chính bản này đổi trạng thái. */
export const usePlaying = (src?: string | null) =>
  useSyncExternalStore(sub, () => !!src && now.src === src && now.playing, () => false);
/** Gọi f mỗi khung hình khi đang phát và mỗi lần vị trí đổi. f chỉ nên đổi transform. */
export function useFrame(f: () => void) {
  const ref = useRef(f);
  useEffect(() => { ref.current = f; f(); });
  useEffect(() => {
    const g = () => ref.current();
    frames.add(g);
    return () => { frames.delete(g); };
  }, []);
}
