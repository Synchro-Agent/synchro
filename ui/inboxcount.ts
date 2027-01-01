"use client";
// Số việc cần người dùng trên thanh bên và thông báo khi một việc xong: tách khỏi trang Autopilot (nặng, tải chậm khi
// mở Autopilot) vì thanh điều hướng luôn cần số này.
import { useCallback, useEffect, useRef } from "react";
import { create } from "zustand";
import { useEvent } from "./useevent";
import { tr, trKey } from "./i18n";

export const INBOX_CHANGED = "synchro:inbox";

/** Mục mới để báo: kind và status để báo đúng lời (xong, lỗi, thông báo), chat để mở thẳng đoạn chat kết quả. */
export type Fresh = {
  run: string; title: string; proposals: number; kind?: "task" | "action" | "notice"; status?: string; chat?: number;
};
/** Câu thông báo của trình duyệt cho một mục mới (tab đang ẩn). */
export const freshBody = (x: Fresh) => x.kind === "notice" ? tr("Synchro có thông báo mới cho bạn.")
  : x.proposals ? tr("Autopilot có đề xuất cần bạn duyệt.")
  : x.status === "error" ? tr("Autopilot gặp lỗi khi chạy việc này, mở để xem chi tiết.")
  : tr("Autopilot đã xong, mở để xem kết quả và hỏi tiếp.");
type Count = { needs: number; notes?: number; fresh: Fresh[] };
/** results: đoạn chat kết quả chưa mở, kèm mã lượt của nó (chấm ở danh sách đoạn chat). notes: thông báo chưa đọc.
 *  bell: danh sách thông báo đang mở ở mục nào ("" chưa chọn mục, null đang đóng). */
type Inbox = { needs: number; notes: number; results: ReadonlyMap<number, string>; bell: string | null;
  setBell: (at: string | null) => void };
export const useInbox = create<Inbox>()((set) => ({ needs: 0, notes: 0, results: new Map(), bell: null,
  setBell: (bell) => set({ bell }) }));
function keep(c: Count) {
  const old = useInbox.getState().results;
  const now = new Map(c.fresh.filter((x) => x.chat !== undefined && x.status === "done").map((x) => [x.chat!, x.run]));
  const same = now.size === old.size && [...now].every(([k, v]) => old.get(k) === v);
  useInbox.setState({ needs: c.needs, notes: c.notes ?? 0, results: same ? old : now });
}
/** Mở đoạn chat kết quả là đã đọc kết quả đó. */
export function useReadResult(chat: number | null) {
  const run = useInbox((s) => (chat === null ? undefined : s.results.get(chat)));
  useEffect(() => {
    if (!run) return;
    fetch("/api/autopilot", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ read: [run] }) }).then(() => window.dispatchEvent(new Event(INBOX_CHANGED)))
      // Không đánh dấu được thì chỉ còn chấm chưa đọc ở danh sách; đoạn chat vẫn mở.
      .catch((e) => console.warn("[autopilot] chưa đánh dấu đã đọc", e));
  }, [run]);
}
// Số đếm dựng sẵn ở máy chủ (gói khởi động, server/bootdata.ts): lần mở trang không hỏi /api/autopilot?count=1, dùng
// một lần.
let seeded: Count | null = null;
export function seedInboxCount(c: Count | null | undefined) { seeded = c ?? null; }

/** Số việc cần người dùng (nhóm "Cần bạn" của Autopilot), kết quả và thông báo chưa đọc cho thanh bên: hỏi mỗi phút và
 *  khi quay lại tab, chỉ lấy số đếm, không lấy nội dung. Tab đang ẩn thì không hỏi; riêng người đã cho phép thông báo
 *  trình duyệt thì hỏi thưa (5 phút) để vẫn báo được khi có kết quả mới. Kết quả mới (chưa thấy ở lần hỏi trước): tab
 *  đang ẩn thì thông báo của trình duyệt / ứng dụng máy tính (bấm vào thì onOpen), tab đang mở thì onFresh (dòng thông
 *  báo trong app). Lần hỏi đầu chỉ ghi nhớ, không báo lại những gì đã có từ trước khi mở trang. */
export function useInboxCount(on: boolean, onFresh?: (x: Fresh) => void, onOpen?: (x: Fresh) => void) {
  const fresh = useEvent((x: Fresh) => onFresh?.(x));
  const open = useEvent((x: Fresh) => onOpen?.(x));
  const n = useInbox((s) => s.needs);
  const seen = useRef<Set<string> | null>(null);
  const load = useCallback(() => {
    if (!on) return;
    const get = fetch("/api/autopilot?count=1");
    get.then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((j: Count) => {
      keep(j);
      if (seen.current) for (const x of j.fresh) {
        if (seen.current.has(x.run)) continue;
        if (!document.hidden) fresh(x);
        else if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          const title = x.kind === "notice" ? trKey(x.title) : x.title;
          const note = new Notification(`Synchro · ${title}`, { body: freshBody(x) });
          note.onclick = () => { window.focus(); open(x); note.close(); };
        }
      }
      seen.current = new Set(j.fresh.map((x) => x.run));
      // Mất mạng / máy chủ đang deploy: giữ số cũ, lần hỏi sau (mỗi phút) tự thử lại; không ghi nhật ký để khỏi mỗi
      // phút một dòng khi mất mạng.
    }).catch(() => undefined);
  }, [on, fresh, open]);
  useEffect(() => {
    // Đã có số đếm dựng sẵn: dùng nó cho lần đầu (một lần), từ lần hỏi sau mới gọi máy chủ.
    if (on && seeded) {
      const c = seeded;
      seeded = null; keep(c); seen.current = new Set(c.fresh.map((x) => x.run));
    } else load();
    let ticks = 0;
    const granted = () => typeof Notification !== "undefined" && Notification.permission === "granted";
    const t = setInterval(() => { ticks++; if (!document.hidden || (ticks % 5 === 0 && granted())) load(); }, 60_000);
    const f = () => { if (!document.hidden) load(); };
    document.addEventListener("visibilitychange", f); window.addEventListener(INBOX_CHANGED, load);
    return () => {
      clearInterval(t); document.removeEventListener("visibilitychange", f); window.removeEventListener(INBOX_CHANGED,
        load);
    };
  }, [load]);
  return n;
}
