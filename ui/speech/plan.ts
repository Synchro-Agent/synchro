"use client";
// Gói ElevenLabs của tài khoản (credit, tính năng) và lời gọi /api/speech: dùng chung cho mọi công cụ Speech và thanh
// bên. Tách khỏi client.ts vì thanh bên nằm trong gói JS tải đầu, còn phần kia chỉ cần khi mở Speech.
import { useEffect, useSyncExternalStore } from "react";
import { NO_SERVER } from "../apierr";
import { postTurn } from "../turnretry";
import type { Feat, Plan } from "../../shared/types/speech";

export type Credits = Plan["credits"];

/** field: ô nhập mà máy chủ không nhận (công cụ mới dựng từ mô tả API). */
export class SpeechError extends Error {
  constructor(msg: string, public code?: string, public status = 0, public field?: string) { super(msg); }
}

export async function api<T = Record<string, unknown>>(path: string, init: RequestInit = {}): Promise<T> {
  // Lời gọi tạo âm thanh rơi đúng lúc máy chủ đổi bản: chờ rồi gửi lại, người dùng không phải bấm lần nữa.
  const send = init.method === "POST" ? postTurn : fetch;
  const r = await send(`/api/speech/${path}`, init).catch(() => { throw new SpeechError(NO_SERVER); });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string; code?: string; field?: string; credits?: Credits };
  if (!r.ok) {
    // budget: vừa chạm hạn mức (của riêng mình hoặc chung của máy chủ): đọc lại để số credit ở đầu trang về đúng, không còn hiện số cũ.
    if (j.code === "plan" || j.code === "budget") void refreshPlan(false);
    throw new SpeechError(j.error ?? (r.status === 413 ? "Tệp quá lớn để tải lên (tối đa 100 MB). Dán liên kết thay vì tải lên." : `Lỗi ${r.status}`), j.code, r.status, j.field);
  }
  if (j.credits) setCredits(j.credits);
  return j;
}
export const post = <T = Record<string, unknown>>(op: string, body: unknown) => api<T>(op, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
/** Mọi biểu mẫu có tệp đi qua đây: tệp lớn gửi trước theo khúc, vì máy chủ web chỉ nhận 40 MB một lần gửi. */
export async function postForm<T = Record<string, unknown>>(op: string, fd: FormData,
  signal?: AbortSignal): Promise<T> {
  const { stageForm } = await import("../chunkup");
  return api<T>(op, { method: "POST", body: await stageForm(fd, "speech", { signal }), signal });
}
export const del = (op: string, id: string) => api(`${op}?id=${encodeURIComponent(id)}`, { method: "DELETE" });

// ---- gói dùng chung (một lần quét cho cả trang) ----
let plan: Plan | null = null, loading: Promise<void> | null = null, planFailed = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export async function refreshPlan(fresh = false) {
  if (loading && !fresh) return loading;
  // Không đọc được gói (mất mạng, máy chủ lỗi): báo để trang hiện nút thử lại, không quay mãi.
  loading = fetch(`/api/speech/plan${fresh ? "?fresh=1" : ""}`).then(async (r) => { if (!r.ok) throw new Error(String(r.status)); plan = (await r.json()) as Plan; planFailed = false; emit(); }).catch(() => { planFailed = true; emit(); }).finally(() => { loading = null; });
  return loading;
}
export function setCredits(c: Credits) { if (plan) { plan = { ...plan, credits: c }; emit(); } }
export function usePlan(enabled = true) {
  const p = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => plan, () => null);
  useEffect(() => { if (enabled && !plan) void refreshPlan(); }, [enabled]);
  return p;
}
export const usePlanFailed = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => planFailed, () => false);
export const on = (p: Plan | null, f: Feat) => !!p?.connected && !!p.features[f];
