"use client";
// Đóng khoản credit máy chủ giữ trước cho một phiên nói trực tiếp (server/speechhold.ts): báo số giây đã dùng thật để
// phần không dùng tới được hoàn. keepalive: đóng trang ngay sau khi tắt micro vẫn gửi đi được.
import { api } from "./speech/plan";

export function endHold(hold: string | undefined, seconds: number) {
  if (!hold) return;
  void api("live/end", {
    method: "POST", headers: { "content-type": "application/json" }, keepalive: true,
    body: JSON.stringify({ hold, seconds: Math.round(seconds * 10) / 10 }),
  }).catch((e: Error) => console.warn("[speech] chưa tính lại được credit của phiên nói:", e.message));
}
