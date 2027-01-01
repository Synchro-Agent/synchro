"use client";
// Phần trăm của tệp lớn đang gửi theo khúc từ một biểu mẫu (gói skill, bản ghi âm, ảnh báo lỗi…). Tách khỏi chunkup.ts
// để màn hình đọc được mà không kéo cả phần gửi tệp vào gói tải đầu.
import { useSyncExternalStore } from "react";
import { tf, tr } from "./i18n";

const now = new Map<string, string>(), subs = new Set<() => void>();
export const WAIT_NET = "Mất kết nối, sẽ gửi tiếp";
/** Phần trăm thật: chỉ báo 100 khi máy chủ đã nhận đủ và chuyển sang bước sau. */
export const pctOf = (part: number) => Math.min(99, Math.floor(part * 100));
/** Dòng tiến độ đã dịch. part: phần đã gửi 0..1, "wait" khi đang chờ có mạng lại. */
export const sendText = (part: number | "wait") =>
  (part === "wait" ? tr(WAIT_NET) : tf("Đang tải lên {n}%", { n: pctOf(part) }));
/** place: tính năng nhận tệp. null: gửi xong hoặc thôi gửi. */
export function setSending(place: string, part: number | "wait" | null) {
  if (part === null) now.delete(place); else now.set(place, sendText(part));
  subs.forEach((f) => f());
}
export const isSending = (place: string) => now.has(place);
/** Dòng tiến độ của tính năng place; rỗng khi không gửi tệp lớn nào. */
export const useSending = (place: string) => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); },
  () => now.get(place) ?? "", () => "");
