"use client";
// Gọi máy chủ cho Autopilot, và dữ liệu của cả trang.
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, statusText } from "../apierr";
import { INBOX_CHANGED } from "../inboxcount";
import { useEvent } from "../useevent";
import type { Item, Proposal, Task } from "./types";

export const api = async <T,>(method: string, url: string, body?: unknown): Promise<T> => {
  const headers = body === undefined ? undefined : { "content-type": "application/json" };
  const r = await apiFetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || statusText(r.status));
  return j as T;
};
/** Dừng một lượt đang chạy của Autopilot; lượt kết thúc ngay với phần đã làm được. */
export const stopRun = (run: string) => api<{ cancelled: boolean }>("DELETE", `/api/runs/${run}`);
export const changed = () => window.dispatchEvent(new Event(INBOX_CHANGED));

/** Một danh sách của máy chủ. Lần hỏi trả về y như cũ thì giữ nguyên dữ liệu đang có, trang không vẽ lại; lần hỏi cũ về
 *  muộn không đè lần mới. Lỗi ở danh sách nào nằm ở danh sách đó, dữ liệu đã tải vẫn còn. */
function useList<T>(url: string) {
  const [data, setData] = useState<T | null>(null), [err, setErr] = useState("");
  const last = useRef<{ raw: string; sent: number; got: number; good: T | null }>({ raw: "", sent: 0, got: 0,
    good: null });
  const load = useCallback(async () => {
    const mine = ++last.current.sent;
    try {
      const j = await api<T>("GET", url), raw = JSON.stringify(j);
      if (mine < last.current.got) return j;
      last.current.got = mine;
      last.current.good = j;
      setErr("");
      if (raw !== last.current.raw) { last.current.raw = raw; setData(j); }
      return j;
    } catch (e) { if (mine >= last.current.got) setErr((e as Error).message); return null; }
  }, [url]);
  /** Sửa trên màn hình trước khi máy chủ trả lời. Lần tải sau luôn được nhận, kể cả khi y như trước lúc sửa. Trả về
   *  hàm hoàn lại: lúc mất mạng thì tải lại cũng hỏng, không hoàn lại là màn hình nói sai. */
  const edit = (f: (d: T) => T) => {
    last.current.raw = ""; setData((d) => d && f(d));
    return () => setData(last.current.good);
  };
  return { data, edit, err, load };
}

export type Past = { run: string; at: number; end?: number; status: string; line?: string; read: boolean };
export type RunMark = { run: string; task: string; at: number; status: string };
export type View = { marks: RunMark[]; latest: Record<string, Past>; fires: Record<string, number[]> };
export type Chrome = { allowed: boolean; connected: boolean; devices: unknown[] };
export type Caps = { caps: Record<string, boolean>; locks: Record<string, string> };
type Page = { items: Item[]; more: boolean; stuck?: Item[] };

const POLL_MS = 15_000;
/** hours: trục giờ đang xem cần bao nhiêu giờ trước và sau. */
export function useAutopilot(hours: number) {
  const page = useList<Page>("/api/autopilot"), tasks = useList<{ tasks: Task[] }>("/api/tasks");
  const props = useList<{ proposals: Proposal[] }>("/api/autopilot/proposals?all=1");
  const view = useList<View>(`/api/autopilot/view?back=${hours}&ahead=${hours}`);
  const chrome = useList<Chrome>("/api/browser/ext"), caps = useList<Caps>("/api/caps");
  // Các trang cũ hơn đã mở bằng "Xem ngày trước đó"; chỉ trang đầu tự làm mới.
  const [older, setOlder] = useState<Item[]>([]), [more, setMore] = useState<boolean | null>(null);
  const load = useEvent(() => Promise.all([page.load(), tasks.load(), props.load(), view.load(), chrome.load()]));
  const loadCaps = caps.load, loadView = view.load;
  useEffect(() => {
    void load(); void loadCaps();
    // Tab ẩn thì thôi hỏi; quay lại tab thì cập nhật ngay.
    const see = () => { if (!document.hidden) void load(); };
    const t = setInterval(see, POLL_MS);
    document.addEventListener("visibilitychange", see);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", see); };
  }, [load, loadCaps]);
  const first = useRef(true);
  // Đổi Ngày, Tuần: chỉ trục giờ cần tải lại.
  useEffect(() => { if (first.current) first.current = false; else void loadView(); }, [loadView]);
  const loadOlder = async (before: number) => {
    const j = await api<Page>("GET", `/api/autopilot?before=${before}`);
    setOlder((o) => [...o, ...j.items]);
    setMore(j.more);
  };
  /** Sửa ngay trên màn hình rồi mới đợi máy chủ: f trả null là bỏ dòng đó. Trả về hàm hoàn lại khi máy chủ từ chối. */
  const patch = (f: (x: Item) => Item | null) => {
    const go = (l: Item[]) => l.map(f).filter((x): x is Item => !!x);
    const undo = page.edit((d) => ({ ...d, items: go(d.items), ...(d.stuck ? { stuck: go(d.stuck) } : {}) }));
    setOlder(go);
    return () => { undo(); setOlder(older); };
  };
  return { page, tasks, props, view, chrome: chrome.data, caps: caps.data, older, load, loadOlder, patch,
    more: more ?? page.data?.more ?? false };
}

/** Lần chạy đang mở mà danh sách không có (lần cũ, mở từ thông báo hay cột nhịp): hỏi đúng lần đó. item undefined: đang
 *  tải, null: không còn. again: chưa hỏi được (mất mạng), gọi để thử lại; khác với không còn. */
export type OneRun = { item?: Item | null; again?: () => void };
export function useOneRun(run: string | null, have: Item | undefined): OneRun {
  const [got, setGot] = useState<{ run: string; item?: Item | null } | null>(null), [turn, setTurn] = useState(0);
  const need = run && !have ? run : null;
  useEffect(() => {
    if (!need) return;
    let stop = false;
    api<{ item: Item | null }>("GET", `/api/autopilot?run=${encodeURIComponent(need)}`)
      .then((j) => { if (!stop) setGot({ run: need, item: j.item }); })
      .catch((e) => {
        console.warn("[autopilot] chưa mở được lần chạy", need, e);
        if (!stop) setGot({ run: need });
      });
    return () => { stop = true; };
  }, [need, turn]);
  if (have) return { item: have };
  if (!got || got.run !== run) return {};
  return got.item === undefined ? { again: () => { setGot(null); setTurn((n) => n + 1); } } : got;
}
