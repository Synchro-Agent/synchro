"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Gọi máy chủ cho hộp thoại Chia sẻ phiên. Việc có thể phải chờ người dùng trả lời trên máy Mac: máy chủ trả một mã
// việc, ở đây hỏi lại tới khi xong; đóng hộp thoại thì dừng việc đó.
import type { SharePreview } from "../../../shared/types/share";
import { flushSession } from "../../codesync";
import type { CodeItem } from "../../hometypes";
import { getLang } from "../../i18n";
import { ls } from "../../userscope";
import { json } from "../../wsclient";

export type ShareLink = {
  token: string; updatedAt: number; expiresAt: number | null; views: number;
};
/** Phiên chỉ có ở trình duyệt này (đang tắt đồng bộ): phải hỏi trước khi gửi lên. */
export class Unsynced extends Error {}
export type ShareWant = { node?: number; code: boolean; attach: string[]; again: boolean; local: boolean };

export const postJson = (url: string, body: Record<string, unknown>) => fetch(url, { method: "POST",
  headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
/** Kết quả của một việc dài: hỏi lại tới khi xong. signal hủy thì báo máy chủ dừng việc. */
export async function finish<T>(
  url: string, sid: number, first: T | { job: string }, signal?: AbortSignal,
): Promise<T> {
  let r = first;
  while (r && typeof r === "object" && "job" in r) {
    const { job } = r;
    if (signal?.aborted) {
      void postJson(url, { op: "job", sid, job, stop: true }).catch((e: unknown) => console.warn("[ship] dừng", e));
      throw new DOMException("đã đóng", "AbortError");
    }
    r = await json<T | { job: string }>(await postJson(url, { op: "job", sid, job }));
  }
  return r;
}

const URL_ = "/api/codeshare";
const ask = async <T,>(body: Record<string, unknown>) => json<T>(await postJson(URL_, body));
/** Nội dung phiên lưu ở trình duyệt, khi máy chủ không có. */
function localCopy(sid: number): Record<string, unknown> | undefined {
  try {
    const d = JSON.parse(ls.get(`codeS:${sid}`) ?? "null") as Record<string, unknown> | null;
    const l = JSON.parse(ls.get("codeList") ?? "[]") as CodeItem[];
    return d ? { title: l.find((x) => x.id === sid)?.title, nodes: d.nodes, sel: d.sel } : undefined;
  } catch (e) {
    console.warn("[ship] phiên lưu trên máy hỏng", e);
    return undefined;
  }
}
export const shareApi = {
  status: (sid: number) => ask<{ share: ShareLink | null }>({ op: "status", sid }).then((r) => r.share),
  preview: async (sid: number, w: ShareWant, signal: AbortSignal): Promise<SharePreview> => {
    // Câu trả lời vừa xong có thể chưa tới máy chủ, mà bản chụp dựng từ máy chủ.
    if (!w.local) await flushSession(sid);
    const r = await postJson(URL_, { op: "preview", sid, node: w.node, code: w.code, attach: w.attach, again: w.again,
      lang: getLang(), data: w.local ? localCopy(sid) : undefined });
    if (r.status === 409) {
      const j = await r.clone().json().catch(() => null) as { unsynced?: boolean } | null;
      if (j?.unsynced) throw new Unsynced();
    }
    return finish(URL_, sid, await json<SharePreview | { job: string }>(r), signal);
  },
  publish: (sid: number, key: string, days: number) =>
    ask<{ share: ShareLink }>({ op: "publish", sid, key, days }).then((r) => r.share),
  expiry: (sid: number, days: number) =>
    ask<{ share: ShareLink | null }>({ op: "expiry", sid, days }).then((r) => r.share),
  stop: (sid: number) => ask<{ ok: boolean }>({ op: "stop", sid }),
};
export const shareUrl = (s: ShareLink) => `${location.origin}/share/${s.token}`;
