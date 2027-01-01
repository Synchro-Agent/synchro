"use client";
// Quả cầu của một giọng: màu cố định theo mã giọng nên cùng một giọng ở đâu cũng một màu, và dải sóng của giọng đó mang
// cùng sắc. Đang phát thì quả cầu động theo độ to thật của tiếng, đọc từ đỉnh sóng ở đúng vị trí đang phát.
import { useEffect, useRef } from "react";
import { WAVE_MAX_BYTES, decodePeaks } from "../audioplayer";
import { tf } from "../i18n";
import { LiquidOrb } from "../liquidorb";
import { PhIcon } from "../phicon";
import { hueOf, type Item, type Voice } from "./client";
import { player, usePlaying } from "./player";
import { loudAt, raw, type Peaks } from "./wave";

const POINTS = 240;
/** Tiếng nói hiếm khi chạm đỉnh: nâng phần giữa để quả cầu động thấy rõ, chỗ im vẫn đứng yên. */
const felt = (x: number | undefined) => (x === undefined ? undefined : Math.min(1, x) ** 0.6);
/** Sắc của một giọng, đặt lên phần tử chứa sóng; không có giọng thì sóng giữ màu trung tính. */
export const toneOf = (voice?: string | null) =>
  (voice ? { "--vh": hueOf(voice) } as React.CSSProperties : undefined);
/** Giọng của một sản phẩm. Bản lồng tiếng không có mã giọng: mỗi thứ tiếng là một giọng. */
export const voiceOf = (it: Item) => String(it.meta.voice || it.meta.target || "") || undefined;

/** Nhịp nói phỏng theo khi chưa giải mã được tiếng: từng cụm, có chỗ nghỉ. */
const talking = () => {
  const t = performance.now() / 1000;
  return Math.max(0, Math.sin(t * 0.85) + 0.35)
    * (0.12 + Math.max(0, Math.sin(t * 9.3 + Math.sin(t * 2.1))) ** 2 * 0.6);
};
// Hình vẽ chừa lề quanh quả cầu cho lúc nó phồng: phóng bằng đúng lề đó để cỡ và bóng khớp với mép thấy được.
const FILL: React.CSSProperties = { width: "108%", height: "108%", margin: "-4%" };
/** level: độ to 0 đến 1, đọc theo từng khung hình. */
export function Orb({ voice, size = 20, level = 0 }: { voice?: string | null; size?: number;
  level?: number | (() => number) }) {
  return <span className="sx-orb" style={{ width: size, height: size }}>
    <LiquidOrb hue={voice ? hueOf(voice) : 210} activity={level} style={FILL} /></span>;
}
/** Quả cầu ở đầu một làn: động khi chính làn đó đang phát. */
export function LaneOrb({ voice, src, peaks, segs }: { voice: string; src?: string; peaks?: Peaks;
  segs?: [number, number][] }) {
  const on = usePlaying(src);
  const level = () => {
    const t = player.at(src);
    if (segs && !segs.some(([a, b]) => t >= a && t <= b)) return 0;
    return felt(loudAt(src, peaks, t, player.now().dur)) ?? talking();
  };
  return <Orb voice={voice} level={on ? level : 0} />;
}

type Heard = Pick<Voice, "id" | "name"> & { preview?: string | null };
/** Nghe thử một giọng bằng chính quả cầu của nó. onHear: báo khi bấm (chọn luôn hàng đó chẳng hạn). */
export function Hear({ voice, size, onHear }: { voice: Heard; size: 28 | 40 | 104; onHear?: () => void }) {
  const src = voice.preview ?? "", on = usePlaying(src), peaks = useRef<Peaks | null>(null);
  useEffect(() => {
    if (!on) return;
    // Bản nghe thử nằm ở máy của hãng: đọc qua máy chủ mình thì trình duyệt mới cho giải mã.
    const own = /^(\/|blob:|data:)/.test(src) ? src : `/api/speech/preview?voice=${encodeURIComponent(voice.id)}`;
    let live = true;
    peaks.current = null;
    decodePeaks(own, POINTS, WAVE_MAX_BYTES).then((r) => { if (live) peaks.current = raw(r.peaks); },
      (e: Error) => console.debug("[speech] quả cầu động theo nhịp phỏng:", e.message));
    return () => { live = false; };
  }, [on, src, voice.id]);
  const level = () =>
    felt(loudAt(src, peaks.current ?? undefined, player.at(src), player.now().dur)) ?? talking();
  return (
    <button type="button" className={`sx-hear ${size === 104 ? "big" : ""} ${on ? "on" : ""}`} disabled={!src}
      aria-pressed={on} aria-label={tf(on ? "Dừng nghe {name}" : "Nghe thử {name}", { name: voice.name })}
      onClick={() => { onHear?.(); player.toggle(src, { title: voice.name, home: "hear" }); }}>
      <Orb voice={voice.id} size={size} level={on ? level : 0} />
      {src && <i><PhIcon ph={on ? "pause" : "play"} size={size === 28 ? 14 : 16} /></i>}
    </button>
  );
}
/** Dấu đầu hàng của một sản phẩm: quả cầu nếu nó có giọng (hội thoại thì hai giọng đầu), không thì biểu tượng. */
export function ItemMark({ it, icon, size = 18 }: { it: Item; icon: string; size?: number }) {
  const one = voiceOf(it), lines = Array.isArray(it.meta.lines) ? it.meta.lines as { voice_id?: string }[] : [];
  const two = [...new Set(lines.map((l) => l.voice_id).filter((v) => !!v))].slice(0, 2);
  if (one) return <Orb voice={one} />;
  if (two.length > 1) return <span className="sx-duo">{two.map((v) => <Orb key={v} voice={v} size={14} />)}</span>;
  return <PhIcon ph={icon} size={size} />;
}
