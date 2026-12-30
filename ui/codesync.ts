"use client";
// Synchro Code ở trình duyệt: cài đặt (lưu ở máy chủ), đồng bộ phiên giữa các thiết bị, trả lời câu hỏi duyệt của lượt đang chạy.
import type { AskA } from "../shared/types/agent";
import { useSyncExternalStore } from "react";
import type { CodePrefs } from "../shared/types/code";
import { mergeData, mergeOpen, newestPerm } from "../shared/codemerge";
import { TIMED_OUT, withDeadline } from "./chatsynccore";
import { ls, userScope } from "./userscope";

export type { CodePrefs };
export type SessionState = "blocked" | "review" | "done" | null;
export type ServerSession = { id: number; title: string; pinned: boolean; archived: boolean; state: SessionState; reason: string | null; suggest: string | null;
  running: boolean; deleted: boolean; updated: number; touched: number; pr: { number: number; url: string | null; state: string } | null };

// ------------------------------------------------------------------ cài đặt
let prefs: CodePrefs | null = null, loading: Promise<void> | null = null;
const subs = new Set<() => void>();
const emit = () => { for (const f of subs) f(); };
// Lần tải lỗi (máy chủ vừa khởi động lại, mạng chập chờn): bỏ lần tải đó và thử lại sau 3 giây, không để cài đặt "chưa tải xong" mãi.
let retry: ReturnType<typeof setTimeout> | null = null;
export function loadCodePrefs(force = false) {
  if (loading && !force) return loading;
  loading = fetch("/api/code/prefs", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j) => {
    if (j) { prefs = j; emit(); return; }
    loading = null;
    if (!prefs && !retry) retry = setTimeout(() => { retry = null; if (subs.size) loadCodePrefs(); }, 3000);
  });
  return loading;
}
/** Cài đặt Synchro Code của tài khoản (null khi chưa tải xong). load = false: chỉ đọc bản đã tải, không tự hỏi máy chủ — trang chủ hoãn
 *  /api/code/prefs tới khi mở Code (blueprint A3.5); màn Code, Cài đặt của không gian Code tự tải khi mở. */
export function useCodePrefs(load = true): CodePrefs | null {
  return useSyncExternalStore((f) => { subs.add(f); if (load && !prefs && userScope() !== "anon") loadCodePrefs(); return () => subs.delete(f); }, () => prefs, () => null);
}
export const codePrefsNow = () => prefs;
export async function saveCodePrefs(patch: Partial<CodePrefs>): Promise<string | null> {
  const old = prefs;
  if (prefs) { prefs = { ...prefs, ...patch }; emit(); }
  const r = await fetch("/api/code/prefs", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) }).catch(() => null);
  if (!r?.ok) { prefs = old; emit(); return ((await r?.json().catch(() => null)) as { error?: string } | null)?.error ?? "Không lưu được cài đặt."; }
  prefs = await r.json(); emit();
  return null;
}
/** Gieo cài đặt từ gói khởi động dựng ở máy chủ (server/bootdata.ts codePrefs): không cần hỏi /api/code/prefs lúc mở trang. */
export function seedCodePrefs(p: CodePrefs | null | undefined) { if (!p || prefs) return; prefs = p; emit(); }
/** Sau khi đổi tài khoản: tải lại cài đặt của tài khoản mới. */
export function resetCodePrefs() { prefs = null; loading = null; emit(); }

// ------------------------------------------------------------------ đồng bộ phiên
export async function listServerSessions(since = 0): Promise<{ sessions: ServerSession[]; now: number; sync: boolean } | null> {
  const r = await fetch(`/api/code/sessions?since=${since}`, { cache: "no-store" }).catch(() => null);
  return r?.ok ? r.json() : null;
}
export async function getServerSession(id: number, since = 0): Promise<(ServerSession & { data?: Record<string, unknown> | null; same?: boolean }) | null> {
  const r = await fetch(`/api/code/sessions?id=${id}&since=${since}`, { cache: "no-store" }).catch(() => null);
  return r?.ok ? r.json() : null;
}
export async function patchServerSession(id: number, p: { archived?: boolean; pinned?: boolean; title?: string; state?: SessionState }) {
  await fetch("/api/code/sessions", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, ...p }) }).catch(() => {});
}
// Phiên đã xóa ở đây mà máy chủ chưa biết (mất mạng, máy chủ khởi động lại): nhớ trong trình duyệt để xóa lại, không thì
// lần đồng bộ sau phiên hiện trở lại và lượt đang chạy của nó vẫn chạy tiếp.
const OWED = "codeDeletes";
function owedDeletes(): number[] {
  try { return (JSON.parse(ls.get(OWED) ?? "[]") as unknown[]).map(Number).filter(Number.isSafeInteger); }
  catch (e) { console.warn("[code] danh sách phiên chờ xóa bị hỏng", e); return []; }
}
const setOwed = (ids: number[]) => { if (ids.length) ls.set(OWED, JSON.stringify(ids)); else ls.remove(OWED); };
/** Phiên người dùng đã xóa mà máy chủ còn giữ: đừng đưa lại vào danh sách. */
export const deleteOwed = (id: number) => owedDeletes().includes(id);
/** Xóa phiên trên máy chủ, cả khi tắt đồng bộ (phiên có thể đã lên từ trước, hay đang có lượt chạy). false: máy chủ chưa
 *  xóa được, sẽ tự thử lại. */
export async function deleteServerSession(...ids: number[]): Promise<boolean> {
  for (const id of ids) {
    const p = pending.get(id);
    if (p?.timer) clearTimeout(p.timer);
    pending.delete(id); bases.delete(id);
  }
  setOwed([...new Set([...owedDeletes(), ...ids])]);
  return retryDeletes(ids);
}
/** Xóa nốt trên máy chủ những phiên còn nợ. */
export async function retryDeletes(ids = owedDeletes()): Promise<boolean> {
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200);
    const r = await fetch(`/api/code/sessions?id=${part.join(",")}`, { method: "DELETE", keepalive: true })
      .catch((e: unknown) => { console.warn("[code] chưa xóa được phiên trên máy chủ", e); return null; });
    if (!r?.ok) return false;
    setOwed(owedDeletes().filter((x) => !part.includes(x)));
  }
  return true;
}
/** Tìm chữ trong hội thoại của các phiên trên máy chủ. null: máy chủ không trả lời. */
export async function searchServerSessions(q: string): Promise<{ hits: { id: number; text: string }[]; more: boolean } | null> {
  const r = await fetch(`/api/code/sessions?q=${encodeURIComponent(q)}`, { cache: "no-store" })
    .catch((e: unknown) => { console.warn("[code] chưa tìm được trên máy chủ", e); return null; });
  return r?.ok ? r.json() : null;
}
// Máy chủ báo phiên đã bị xóa (tab hay thiết bị khác) khi trang này còn định lưu lên.
const goneSubs = new Set<(id: number) => void>();
export function onSessionGone(f: (id: number) => void) { goneSubs.add(f); return () => { goneSubs.delete(f); }; }

// Gửi phiên lên máy chủ: gom các lần lưu liên tiếp (1,2 giây), mỗi phiên một hàng đợi. Máy chủ có lượt mới hơn (chạy nền, thiết bị khác)
// thì trả về bản đã gộp để thiết bị này cập nhật theo.
type Pending = { title: string; data: Record<string, unknown>; pinned?: boolean; timer: ReturnType<typeof setTimeout> | null; onMerged?: (d: Record<string, unknown>, updated: number) => void };
const pending = new Map<number, Pending>();
const bases = new Map<number, number>();
export const sessionBase = (id: number) => bases.get(id) ?? 0;
/** Còn bản lưu của phiên này chưa gửi lên máy chủ: bản máy chủ lúc này cũ hơn trang, để lần gửi đó tự gộp. */
export const pushWaiting = (id: number) => pending.has(id);
export const setSessionBase = (id: number, t: number) => { bases.set(id, Math.max(bases.get(id) ?? 0, t)); };
export function pushSession(id: number, title: string, data: Record<string, unknown>, onMerged?: Pending["onMerged"], pinned?: boolean) {
  const p = pending.get(id);
  if (p?.timer) clearTimeout(p.timer);
  const next: Pending = { title, data, pinned, onMerged, timer: null };
  next.timer = setTimeout(() => flushSession(id), 1200);
  pending.set(id, next);
}
/** true: đã gửi xong (hoặc không có gì chờ); false: chưa gửi được (bản trên thiết bị này vẫn còn). */
export async function flushSession(id: number): Promise<boolean> {
  const p = pending.get(id);
  if (!p) return true;
  pending.delete(id);
  if (p.timer) clearTimeout(p.timer);
  const r = await fetch("/api/code/sessions", { method: "PUT", headers: { "content-type": "application/json" }, keepalive: JSON.stringify(p.data).length < 60_000,
    body: JSON.stringify({ id, title: p.title, data: p.data, base: bases.get(id) ?? 0, ...(p.pinned !== undefined ? { pinned: p.pinned } : {}) }) }).catch(() => null);
  // Đã xóa ở nơi khác: không phải lỗi và không có gì để gửi lại, trang đang mở phiên đó tự đóng nó.
  if (r?.status === 410) { for (const f of goneSubs) f(id); return true; }
  if (!r?.ok) return false;
  const j = (await r.json().catch(() => null)) as { updated: number; merged: boolean; data?: Record<string, unknown> } | null;
  if (!j) return false;
  bases.set(id, j.updated);
  if (j.merged && j.data) {
    // Trong lúc gửi, người dùng lại đổi tiếp: bản đang chờ chưa có lượt của nơi khác mà máy chủ vừa gộp vào.
    const next = pending.get(id);
    if (next) next.data = mergeData(next.data, j.data, false)!;
    p.onMerged?.(j.data, j.updated);
  }
  return true;
}
/** Gửi ngay mọi phiên đang chờ (đóng tab, đổi phiên). */
export function flushAll() { for (const id of [...pending.keys()]) void flushSession(id); }
/**
 * Đăng xuất kèm xóa dữ liệu trên thiết bị (đang bật Đồng bộ phiên): đảm bảo mọi phiên Code chỉ có ở thiết bị này đã lên máy chủ
 * TRƯỚC khi xóa. Trả về số phiên chưa chắc đã đồng bộ (để nơi gọi KHÔNG xóa phần đó). Chờ tối đa ms.
 * - Bước 1: gửi nốt mọi phiên đang chờ; cái nào gửi không xong (lỗi/hết giờ) là chưa đồng bộ.
 * - Bước 2: so khóa codeS:* ở máy (localIds) với danh sách phiên trên máy chủ. Phiên có ở máy mà máy chủ không có — gồm phiên
 *   từng đẩy thất bại nên đã rơi khỏi hàng chờ, không được kiểm lại — cũng tính là chưa đồng bộ. Không kiểm được thì giữ lại tất.
 */
export async function flushAllNow(localIds: number[] = [], ms = 10_000): Promise<number> {
  const end = Date.now() + ms;
  const unsynced = new Set<number>();
  // Danh sách nợ xóa cũng mất theo dữ liệu trên máy: xóa nốt trước, không thì phiên đã xóa hiện lại ở lần đăng nhập sau.
  await withDeadline(retryDeletes(), end - Date.now());
  await Promise.all([...pending.keys()].map(async (id) => {
    const r = await withDeadline(flushSession(id), end - Date.now());
    if (r === TIMED_OUT || r === false) unsynced.add(id);
  }));
  if (localIds.length) {
    const j = Date.now() < end ? await withDeadline(listServerSessions(0), end - Date.now()) : TIMED_OUT;
    if (j === TIMED_OUT || !j) { for (const id of localIds) unsynced.add(id); }
    else { const on = new Set(j.sessions.filter((x) => !x.deleted).map((x) => x.id)); for (const id of localIds) if (!on.has(id)) unsynced.add(id); }
  }
  return unsynced.size;
}
if (typeof window !== "undefined") window.addEventListener("pagehide", flushAll);

/** Gộp bản trên máy chủ vào bản đang mở trên trang này; mine: các mục người dùng đã chọn ở đây. */
export const mergeSession = mergeOpen;
export { newestPerm };

// ------------------------------------------------------------------ duyệt
/** Siết quyền của lượt đang chạy theo lựa chọn vừa đổi. false: máy chủ không thấy lượt nào, hay không gọi được. */
export async function tightenRun(sid: number, perm: { mode: string; allow: string[] }): Promise<boolean> {
  try {
    const r = await fetch("/api/agent", { method: "PATCH", headers: { "content-type": "application/json" },
      body: JSON.stringify({ sid: String(sid), perm }) });
    return r.ok && ((await r.json()) as { applied?: boolean }).applied === true;
  } catch (e) { console.warn("[code] chưa đổi được quyền của lượt đang chạy", e); return false; }
}
export const ASK_GONE = "Câu hỏi này không còn chờ trả lời.";
export async function answerAsk(id: string, ok: boolean, o: { always?: boolean; chat?: boolean; note?: string;
  input?: Record<string, unknown>; answers?: AskA[]; sid?: string } = {}): Promise<string | null> {
  const r = await fetch("/api/approve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, ok, always: !!o.always, chat: !!o.chat, note: o.note ?? "", ...(o.input ? { input: o.input } : {}),
    ...(o.sid ? { sid: o.sid } : {}), ...(o.answers ? { answers: o.answers } : {}) }) }).catch(() => null);
  if (r?.ok) return null;
  if (r?.status === 409) return ASK_GONE;
  return ((await r?.json().catch(() => null)) as { error?: string } | null)?.error ?? "Không gửi được câu trả lời.";
}
