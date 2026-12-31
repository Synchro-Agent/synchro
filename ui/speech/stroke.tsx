"use client";
// Nét giọng: mỗi giọng một nét mực. Cao thấp là cao độ, dày mỏng là độ to, đo từ bản nghe thử, nên cùng một giọng luôn
// cùng một nét và nhận ra được mà không cần màu. Chưa đo thì là một vạch thẳng.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { tf } from "../i18n";
import { PhIcon } from "../phicon";
import type { VoiceStroke } from "../../shared/types/speechfollow";
import { player, useFrame, usePlaying } from "./player";
import { knownStroke, onStroke, wantStroke } from "./strokekeep";

export type StrokeSize = "s" | "m" | "l";
/** Phần của Voice mà nét giọng cần. */
export type StrokeVoice = { id: string; name: string; preview?: string | null; stroke?: VoiceStroke | null };

// rộng, cao, nét dày nhất, nét mỏng nhất, số điểm dùng, độ phóng cao độ
const SIZE: Record<StrokeSize, [number, number, number, number, number, number]> = {
  s: [44, 26, 6.5, 1, 18, 1.9], m: [92, 36, 7.5, 1, 30, 1.7], l: [264, 74, 11, 1.2, 36, 1.7],
};
type Pt = [number, number];
const n1 = (v: number) => v.toFixed(1);
// Đường cong Catmull-Rom qua các điểm.
const curve = (p: Pt[]) => p.slice(0, -1).map((b, i) => {
  const a = p[i - 1] ?? b, c = p[i + 1], d = p[i + 2] ?? c;
  return `C${[b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6,
    c[0], c[1]].map(n1).join(" ")}`;
}).join("");

export function strokePath(d: VoiceStroke | null | undefined, size: StrokeSize): string {
  const [W, H, thick, thin, cut, gain] = SIZE[size];
  if (!d || d.length < 4) return `M0 ${H / 2 - 1}H${W}V${H / 2 + 1}H0Z`;
  const avg = d.reduce((s, x) => s + x[0], 0) / d.length / 99;
  const pts = d.slice(0, cut), n = pts.length, pad = 1 + thick / 2;
  const up: Pt[] = [], down: Pt[] = [];
  pts.forEach(([pitch, loud], i) => {
    const y = Math.min(1, Math.max(0, avg + (pitch / 99 - avg) * gain));
    const ends = Math.min(1, i / 2.5, (n - 1 - i) / 2.5);
    const half = (thin + (thick - thin) * (loud / 99) ** 1.2 * ends) / 2;
    const X = (i / (n - 1)) * W, Y = H - pad - y * (H - 2 * pad);
    up.push([X, Y - half]); down.push([X, Y + half]);
  });
  const ys = [...up, ...down].map((q) => q[1]), off = H / 2 - (Math.min(...ys) + Math.max(...ys)) / 2;
  for (const q of [...up, ...down]) q[1] += off;
  down.reverse();
  return `M${up[0].map(n1).join(" ")}${curve(up)}L${down[0].map(n1).join(" ")}${curve(down)}Z`;
}

/** Nét của một giọng; chưa có thì đo từ bản nghe thử khi el hiện trên màn hình (không đưa el: đo ngay). */
export function useStroke(v: Partial<StrokeVoice> | null, el?: React.RefObject<Element | null>): VoiceStroke | null {
  const id = v?.id ?? "", src = v?.preview ?? "", given = v?.stroke;
  const got = useSyncExternalStore(onStroke, () => (given ? null : knownStroke(id, src)), () => null);
  useEffect(() => {
    if (given || got || !id || !src) return;
    if (!el?.current) return el ? undefined : wantStroke(id, src);
    let stop: (() => void) | undefined;
    const o = new IntersectionObserver((l) => {
      const seen = l.some((x) => x.isIntersecting);
      if (seen && !stop) stop = wantStroke(id, src);
      else if (!seen && stop) { stop(); stop = undefined; }
    });
    o.observe(el.current);
    return () => { o.disconnect(); stop?.(); };
  }, [id, src, given, got, el]);
  return given ?? got;
}
export function Stroke({ voice, size = "s" }: { voice: Partial<StrokeVoice> | null; size?: StrokeSize }) {
  const [w, h] = SIZE[size], wide = size === "l", me = useRef<SVGSVGElement>(null), d = useStroke(voice, me);
  return (
    <svg ref={me} className={`sx-st ${size}`} viewBox={`0 0 ${w} ${h}`} width={wide ? undefined : w} height={wide ? undefined : h}
      preserveAspectRatio={wide ? "none" : undefined} aria-hidden="true">
      <path d={strokePath(d, size)} />
    </svg>
  );
}

/** Nghe thử ngay trên nét giọng: lớp mực chạy qua nét theo tiếng. onHear: báo khi bấm (chọn luôn hàng đó chẳng hạn). */
export function Hear({ voice, size = "s", onHear }: { voice: StrokeVoice; size?: StrokeSize; onHear?: () => void }) {
  const src = voice.preview ?? "", on = usePlaying(src);
  const a = useRef<HTMLSpanElement>(null), b = useRef<HTMLSpanElement>(null);
  useFrame(() => {
    if (!a.current || !b.current) return;
    const d = player.now().dur, q = on && d ? Math.min(1, player.at(src) / d) : 0;
    a.current.style.transform = `translateX(${(q - 1) * 100}%)`;
    b.current.style.transform = `translateX(${(1 - q) * 100}%)`;
  });
  const go = () => { onHear?.(); player.toggle(src, { title: voice.name, home: "hear" }); };
  return (
    <button type="button" className={`sx-hear ${size} ${on ? "on" : ""}`} onClick={go} disabled={!src} aria-pressed={on}
      aria-label={tf(on ? "Dừng nghe {name}" : "Nghe thử {name}", { name: voice.name })}>
      <span className="sx-ln">
        <Stroke voice={voice} size={size} />
        <span className="sx-ov" ref={a}><span ref={b}><Stroke voice={voice} size={size} /></span></span>
      </span>
      {src && <i><PhIcon ph={on ? "pause" : "play"} size={16} /></i>}
    </button>
  );
}
