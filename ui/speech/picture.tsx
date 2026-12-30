"use client";
// Hình của video chạy theo tiếng trong bàn nghe. Tiếng luôn là của làn đang chọn, hình chỉ đi theo và tắt tiếng.
import { useEffect, useRef } from "react";
import { trc } from "../i18n";
import { PhIcon } from "../phicon";
import { fileUrl } from "./made";
import { player, useFrame, usePlaying } from "./player";

/** src: bản đang phát trong bàn nghe. Hình lấy từ tệp gốc, hoặc từ video đã lồng tiếng khi không có tệp. */
export function Picture({ file, video, src }: { file?: File | null; video?: string; src?: string }) {
  const el = useRef<HTMLVideoElement>(null), on = usePlaying(src), from = file ? fileUrl(file) : video;
  useFrame(() => {
    const v = el.current;
    if (!v || !src) return;
    // Lệch dưới một phần tư giây thì mắt không nhận ra; tua lại mỗi khung hình sẽ làm hình giật.
    const at = player.at(src);
    if (Math.abs(v.currentTime - at) > 0.25) v.currentTime = at;
  });
  useEffect(() => {
    const v = el.current;
    if (!v) return;
    if (on) v.play().catch((e: Error) => console.debug("[speech] hình chưa chạy:", e.message)); else v.pause();
  }, [on]);
  return from ? <video ref={el} className="sx-vid" src={from} muted playsInline preload="metadata"
    aria-label="Hình của video, chạy cùng tiếng" /> : null;
}
export const VideoButton = ({ on, onClick }: { on: boolean; onClick: () => void }) => (
  <button type="button" className="sx-btn" aria-pressed={on} onClick={onClick}><PhIcon ph="film-strip" size={16} />
    {on ? trc("Ẩn hình", "Speech") : trc("Xem hình", "Speech")}</button>
);
