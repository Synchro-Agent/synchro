"use client";
// Sóng của bàn nghe: vạch 1,5 px cách nhau 3 px, vẽ một lần từ đỉnh thật. Lúc phát không vẽ lại: lớp mực nằm trong một
// khung cắt, khung và mực dời ngược nhau nên chỉ đổi transform.
import { useEffect, useState } from "react";
import { WAVE_MAX_BYTES, WAVE_MAX_SEC, decodePeaks } from "../audioplayer";
import { keepWave } from "./wavekeep";

export type Peaks = ArrayLike<number>;
export const PEAKS = 640;
export const GAP = 3;

export type WaveOpts = {
  /** Phần đã có (0 đến 1): bản đang tạo dài dần theo tiếng đã nhận. */
  upto?: number;
  /** Chỉ vẽ các khoảng này (giây), chỗ khác là chấm im lặng: sóng của một người nói. */
  only?: [number, number][];
  sec?: number;
  /** Lũy thừa của đỉnh: cao hơn thì chỗ nhấn và chỗ nghỉ rõ hơn. Sóng nhỏ cần mạnh hơn. */
  gain?: number;
};

/** Độ cao các vạch (0 đến 1) của một sóng có n vạch. */
export function barsOf(p: Peaks, n: number, o: WaveOpts = {}): number[] {
  const out: number[] = [];
  for (let i = 0; i < n * (o.upto ?? 1); i++) {
    const a = Math.floor((i / n) * p.length), b = Math.max(a + 1, Math.floor(((i + 1) / n) * p.length));
    let m = 0;
    for (let j = a; j < b; j++) m = Math.max(m, p[j] ?? 0);
    if (o.only && o.sec) {
      const t = ((i + 0.5) / n) * o.sec;
      if (!o.only.some(([s, e]) => t >= s - 0.02 && t <= e + 0.02)) m = 0;
    }
    out.push(Math.min(1, m / 99) ** (o.gain ?? 1.35));
  }
  return out;
}

/** share: bản này chiếm bao nhiêu bề ngang (các làn chung một trục giờ). */
export function drawWave(c: HTMLCanvasElement, p: Peaks, share: number, color: string, o: WaveOpts = {}) {
  const w = c.clientWidth, h = c.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
  if (!w || !h) return;
  c.width = w * dpr; c.height = h * dpr;
  const g = c.getContext("2d");
  if (!g) return;
  g.scale(dpr, dpr);
  g.fillStyle = color;
  g.beginPath();
  barsOf(p, Math.floor((w * share) / GAP), o).forEach((b, i) => {
    const H = Math.max(1.5, b * (h - 2));
    g.roundRect(i * GAP, (h - H) / 2, 1.5, H, 0.75);
  });
  g.fill();
}

/** Mốc giờ dưới sóng: bước tròn sao cho nhãn cách nhau ít nhất 64 px. */
export function ticks(sec: number, width: number): number[] {
  const most = Math.max(1, Math.floor(width / 64));
  const step = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600].find((s) => sec / s <= most) ?? 7200;
  const out: number[] = [];
  for (let t = 0; t <= sec - step * 0.35; t += step) out.push(t);
  return out.length ? out : [0];
}

// Đỉnh của bản máy chủ chưa kèm: giải mã một lần trong trình duyệt rồi giữ tới khi tải lại trang.
const kept = new Map<string, { peaks: Peaks; sec: number }>();
const FLAT: Peaks = Array.from({ length: PEAKS }, () => 9);
/** decodePeaks nâng sàn lên 0,12 cho thanh vạch của đoạn chat; ở đây cần thấy chỗ lặng nên trả về thang gốc. */
const raw = (p: number[]) => p.map((x) => Math.round(((x - 0.12) / 0.88) * 99));

/** Đỉnh và độ dài của một bản. Chưa biết: null (vẽ đường chấm). Quá dài để giải mã: vạch đều, vẫn tua được. */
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
