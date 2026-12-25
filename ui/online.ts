"use client";
// Trình duyệt có mạng hay không. navigator.onLine nói "mất" thì tin được; nói "có" thì chưa chắc tới được Synchro
// (wifi không ra ngoài, máy chủ đang khởi động lại) nên việc quan trọng phải hỏi thử bằng reachable().
import { useSyncExternalStore } from "react";

export const isOff = () => typeof navigator !== "undefined" && navigator.onLine === false;

/** Tới được Synchro thật: tải lại trang lúc này không ra trang báo mất mạng của trình duyệt. */
export async function reachable(): Promise<boolean> {
  if (isOff()) return false;
  try {
    const r = await fetch(`/icon-192.png?t=${Date.now()}`, { method: "HEAD", cache: "no-store" });
    return r.status < 500;
  } catch { return false; } // không tới được chính là câu trả lời, không phải lỗi cần báo
}

const nap = (ms: number) => new Promise<void>((ok) => {
  const done = () => { clearTimeout(t); window.removeEventListener("online", done); ok(); };
  const t = setTimeout(done, ms);
  window.addEventListener("online", done);
});

/** Chờ tới khi có mạng lại. live trả false thì thôi chờ (người dùng đã bấm Dừng, đã rời đi): trả về false. Hỏi lại định kỳ vì
 * máy vừa ngủ dậy có khi không báo sự kiện online. */
export async function backOnline(test: () => boolean | Promise<boolean> = () => !isOff(), live = () => true) {
  while (live()) {
    if (await test()) return true;
    await nap(2000);
  }
  return false;
}

const sub = (f: () => void) => {
  window.addEventListener("online", f);
  window.addEventListener("offline", f);
  return () => { window.removeEventListener("online", f); window.removeEventListener("offline", f); };
};
export const useOffline = () => useSyncExternalStore(sub, isOff, () => false);
