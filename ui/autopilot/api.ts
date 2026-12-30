// Gọi máy chủ cho Autopilot.
import { apiFetch, statusText } from "../apierr";
import { INBOX_CHANGED } from "../inboxcount";

export const api = async <T,>(method: string, url: string, body?: unknown): Promise<T> => {
  const r = await apiFetch(url, { method, headers: body === undefined ? undefined : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || statusText(r.status));
  return j as T;
};
/** Dừng một lượt đang chạy của Autopilot; lượt kết thúc ngay với phần đã làm được. */
export const stopRun = (run: string) => api<{ cancelled: boolean }>("DELETE", `/api/runs/${run}`);
export const changed = () => window.dispatchEvent(new Event(INBOX_CHANGED));
