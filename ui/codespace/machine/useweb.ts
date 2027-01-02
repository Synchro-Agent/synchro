"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Chrome của người dùng nhìn từ một phiên Levitate: đang ở trạng thái nào, dừng, tạm dừng, chạy tiếp, đổi trình duyệt.
import { hereOf, isPaired, liveHere, type ExtState, type ExtSurface } from "../../extlinks";
import { useExt } from "../../browserhub";
import { loadCaps } from "../../capsclient";
import { tr } from "../../i18n";

/** none: chưa ghép; off: người dùng tắt bên này; away: đã ghép nhưng Chrome không mở; other: đoạn chat khác dùng. */
export type WebState = "none" | "off" | "away" | "paused" | "acting" | "other" | "ready";
/** mine: lượt đang chạy của chính phiên này vừa dùng trình duyệt. */
export function webState(st: ExtState, v: ExtSurface, mine: boolean): WebState {
  if (!isPaired(st)) return "none";
  if (v.off) return "off";
  if (!v.via) return "away";
  if (v.paused) return "paused";
  if (v.acting) return mine ? "acting" : "other";
  return "ready";
}
export const WEB_SAYS: Record<WebState, string> = {
  none: "Chưa kết nối", off: "Đang tắt", away: "Chrome chưa mở hoặc mất kết nối", paused: "Đã tạm dừng",
  acting: "Levitate đang điều khiển", other: "Đang dùng ở đoạn chat khác", ready: "Đã kết nối",
};
/** Tiện ích Chrome của tài khoản này, hỏi lại theo nhịp every khi live. */
export function useWeb(live: boolean, say: (m: string) => void, every = 2500) {
  const ext = useExt(live, every), { st, setSt, reload } = ext;
  const send = async (body: Record<string, unknown>) => {
    try {
      const r = await fetch("/api/browser/ext", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({})) as Partial<ExtState> & { ok?: boolean; error?: string };
      if (!r.ok) throw new Error(j.error);
      if (j.devices) setSt((s) => (s ? { ...s, ...j } : s));
      reload();
      return j;
    } catch (e) {
      console.warn("[code-space] tiện ích Chrome:", e);
      say((e as Error).message || tr("Chưa đổi được, hãy thử lại"));
      return null;
    }
  };
  return {
    ...ext, v: liveHere(st),
    stop: () => void send({ op: "stop", surface: hereOf(st) }),
    hold: async (on: boolean) => {
      const j = await send({ op: on ? "pause" : "resume", surface: hereOf(st) });
      if (j && !j.ok) say(tr("Tiện ích trong Chrome chưa nhận được lệnh này. Bấm Tạm dừng ngay trên Chrome."));
    },
    prefer: async (mine: boolean) => { if (await send({ op: "prefer", mine })) void loadCaps(true); },
    turn: (off: boolean) => void send({ op: "off", surface: hereOf(st), off }),
  };
}
export type Web = ReturnType<typeof useWeb>;
