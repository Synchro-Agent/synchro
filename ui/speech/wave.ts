"use client";
// Sóng của bàn nghe và của các hàng: vạch mảnh tròn đầu, cách nhau thoáng, vẽ một lần từ đỉnh thật. Lúc phát không vẽ
// lại: lớp màu nằm trong một khung cắt, khung và lớp màu dời ngược nhau nên chỉ đổi transform.
import { useEffect, useState } from "react";
import { WAVE_MAX_BYTES, WAVE_MAX_SEC, decodePeaks } from "../audioplayer";
import { keepWave } from "./wavekeep";

export type Peaks = ArrayLike<number>;
export const PEAKS = 640;
// Bước và bề ngang của một vạch, px. Hàng thấp hơn SMALL thì vạch mảnh và dày hơn một chút.
const STEP = 5, BAR = 2.5, STEP_S = 4, BAR_S = 1.75, SMALL = 30;
/** Bản nhỏ tiếng hơn mức này không được kéo cho đầy khung: chỗ gần như im vẫn phải trông như im. */
const QUIET = 0.5;

export type WaveOpts = {
  /** Chỉ vẽ các khoảng này (giây), chỗ khác để trống: sóng của một người nói. */
  only?: [number, number][];
  sec?: number;
  /** Tiếng đang vào: mỗi số một vạch, mới nhất ở mép phải. */
  live?: boolean;
};

/** Độ cao các vạch (0 đến 1) của một sóng có n vạch; null là chỗ không vẽ. */
export function barsOf(p: Peaks, n: number, o: WaveOpts = {}): (number | null)[] {
  if (o.live) return Array.from({ length: n }, (_, i) => (p[p.length - n + i] ?? null)).map((x) => x && x / 99);
  // Nửa đỉnh nửa trung bình: chỉ lấy đỉnh thì mọi vạch gần bằng nhau, sóng thành một khối.
  const mix = Array.from({ length: n }, (_, i) => {
    const a = Math.floor((i / n) * p.length), b = Math.max(a + 1, Math.floor(((i + 1) / n) * p.length));
    let top = 0, sum = 0;
    for (let j = a; j < b; j++) { top = Math.max(top, p[j] ?? 0); sum += p[j] ?? 0; }
    return (top * 0.4 + (sum / (b - a)) * 0.6) / 99;
  });
  const most = Math.max(QUIET, ...mix);
  return mix.map((x, i) => {
    const t = ((i + 0.5) / n) * (o.sec ?? 0);
    if (o.only && !o.only.some(([s, e]) => t >= s - 0.02 && t <= e + 0.02)) return null;
    return (x / most) ** 1.15;
  });
}

/** share: bản này chiếm bao nhiêu bề ngang (các làn chung một trục giờ). Màu lấy từ thuộc tính color của canvas. */
export function drawWave(c: HTMLCanvasElement, p: Peaks, share: number, o: WaveOpts = {}) {
  const w = c.clientWidth, h = c.clientHeight, dpr = Math.min(2, devicePixelRatio || 1), small = h < SMALL;
  if (!w || !h) return;
  c.width = w * dpr; c.height = h * dpr;
  const g = c.getContext("2d");
  if (!g) return;
  // Bề ngang tròn điểm ảnh: vạch nào cũng nét như nhau.
  const step = small ? STEP_S : STEP, bar = Math.max(1, Math.floor((small ? BAR_S : BAR) * dpr)) / dpr;
  g.scale(dpr, dpr);
  g.fillStyle = getComputedStyle(c).color;
  barsOf(p, Math.floor((w * share) / step), o).forEach((b, i) => {
    if (b === null) return;
    const H = Math.max(bar, b * h);
    // Micro đang im: vạch nhạt đi, tiếng vào mới rõ dần, để chỗ im không thành một hàng chấm đậm.
    if (o.live) g.globalAlpha = Math.min(1, 0.25 + b * 3);
    g.beginPath();
    g.roundRect(i * step, (h - H) / 2, bar, H, bar / 2);
    g.fill();
  });
}

/** Mốc giờ dưới sóng: bước tròn sao cho nhãn cách nhau ít nhất 64 px. */
export function ticks(sec: number, width: number): number[] {
  const most = Math.max(1, Math.floor(width / 64));
  const step = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600].find((s) => sec / s <= most) ?? 7200;
  const out: number[] = [];
  for (let t = 0; t <= sec - step * 0.35; t += step) out.push(t);
  return out.length ? out : [0];
}

/** Sóng chờ: gợn thấp đều, đứng chỗ cho tới khi có sóng thật. */
export const GHOST: Peaks = Array.from({ length: PEAKS }, (_, i) =>
  14 + 9 * Math.sin(i / 11) + 5 * Math.sin(i / 4.3 + 1));

// Đỉnh của bản máy chủ chưa kèm: giải mã một lần trong trình duyệt rồi giữ tới khi tải lại trang.
const kept = new Map<string, { peaks: Peaks; sec: number }>();
const FLAT: Peaks = Array.from({ length: PEAKS }, () => 9);
/** decodePeaks nâng sàn lên 0,12 cho thanh vạch của đoạn chat; ở đây cần thấy chỗ lặng nên trả về thang gốc. */
export const raw = (p: number[]) => p.map((x) => Math.round(((x - 0.12) / 0.88) * 99));

/** Độ to (0 đến 1) ở giây t của một bản; chưa biết đỉnh thì undefined. */
export function loudAt(src: string | undefined, given: Peaks | undefined, t: number, sec: number) {
  const p = given?.length ? given : src ? kept.get(src)?.peaks : undefined;
  return p && sec > 0 ? (p[Math.min(p.length - 1, Math.floor((t / sec) * p.length))] ?? 0) / 99 : undefined;
}
/** Đỉnh và độ dài của một bản. Chưa biết: null (vẽ sóng chờ). Quá dài để giải mã: vạch đều, vẫn tua được. */
export function usePeaks(src?: string, given?: Peaks, sec = 0): { peaks: Peaks | null; sec: number } {
  const [got, setGot] = useState<{ src: string; peaks: Peaks; sec: number } | null>(null);
  useEffect(() => {
    if (!src || given?.length || kept.has(src)) return;
    if (sec > WAVE_MAX_SEC) { setGot({ src, peaks: FLAT, sec }); return; }
    let live = true;
    decodePeaks(src, PEAKS, WAVE_MAX_BYTES).then((r) => {
      const x = { peaks: raw(r.peaks), sec: r.dur };
      kept.set(src, x);
      keepWave(src, x.peaks, x.sec);
      if (live) setGot({ src, ...x });
    }).catch((e: Error) => {
      console.debug("[speech] không vẽ được sóng:", e.message);
      if (live) setGot({ src, peaks: FLAT, sec });
    });
    return () => { live = false; };
  }, [src, given, sec]);
  if (given?.length) return { peaks: given, sec: sec || kept.get(src ?? "")?.sec || 0 };
  const k = src ? kept.get(src) ?? (got?.src === src ? got : null) : null;
  return { peaks: k?.peaks ?? null, sec: sec || k?.sec || 0 };
}

// Đổi sáng, tối thì vẽ lại: một bộ theo dõi chung cho mọi sóng đang hiện.
const themed = new Set<() => void>();
let eye: MutationObserver | null = null;
export function onTheme(f: () => void) {
  themed.add(f);
  eye ??= new MutationObserver(() => themed.forEach((g) => g()));
  if (themed.size === 1) eye.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  return () => { themed.delete(f); if (!themed.size) eye?.disconnect(); };
}
