"use client";
// Giữ lại thứ người dùng đã nói khi micro phải tắt vì họ rời đi: lời chép trực tiếp và lời thoại cuộc gọi nằm trong
// localStorage của đúng tài khoản tới khi đã lưu lên máy chủ; bản ghi âm dở (tệp lớn) giữ trong bộ nhớ của tab.
import { useSyncExternalStore } from "react";
import { ls, userScope } from "../userscope";
import { api, type Item } from "./client";

const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const put = (k: string, v: unknown) => {
  if (!ls.set(k, JSON.stringify(v))) console.warn(`[speech] trình duyệt không cho ghi ${k}, chỉ còn giữ trong tab này`);
};
const load = <T,>(k: string, or: T): T => {
  const s = ls.get(k);
  if (!s) return or;
  try { return JSON.parse(s) as T; } catch (e) { console.warn(`[speech] ${k} hỏng, bỏ qua:`, e); return or; }
};

type Lines = {
  kind: "live" | "call"; title?: string; lines: { who: string; text: string }[]; seconds: number; lang: string;
};
/** Lưu vào lịch sử Speech. keepalive để lần lưu không bị hủy theo trang; trình duyệt chỉ cho tối đa 64 KB kiểu này. */
export async function saveLines(b: Lines): Promise<Item> {
  const body = JSON.stringify(b);
  const keepalive = new Blob([body]).size < 60_000;
  const headers = { "content-type": "application/json" };
  return (await api<{ item: Item }>("live/save", { method: "POST", headers, body, keepalive })).item;
}

// ---- chép lời trực tiếp ----
/** at: giây bắt đầu của từng câu; bản nháp lưu từ trước không có. */
export type LiveDraft = { lines: string[]; at?: number[]; sec: number; lang: string; saved?: boolean };
const LIVE = "sp:live", NONE: LiveDraft = { lines: [], sec: 0, lang: "" };
let draft = NONE, who: string | null | undefined;
const cur = () => {
  const u = userScope();
  if (u !== who) { who = u; draft = { ...NONE, ...load<Partial<LiveDraft>>(LIVE, {}) }; }
  return draft;
};
const set = (d: LiveDraft) => {
  cur();
  draft = d;
  if (d.lines.length && !d.saved) put(LIVE, d); else ls.remove(LIVE);
  emit();
};
export const useLiveDraft = () => useSyncExternalStore(sub, cur, () => NONE);
export const liveDraft = {
  get: cur,
  add: (text: string, lang: string, at = cur().sec) => {
    const { lines, at: had = [] } = cur();
    set({ ...cur(), lines: [...lines, text], at: [...lines.map((_, i) => had[i] ?? -1), at], lang, saved: false });
  },
  sec: (n: number) => { draft = { ...cur(), sec: n }; emit(); },
  clear: () => set(NONE),
  /** Lưu vào lịch sử; trong lúc lưu có thêm lời mới thì bản nháp vẫn là chưa lưu. */
  save: async () => {
    const d = cur();
    const lines = d.lines.map((text) => ({ who: "", text }));
    const item = await saveLines({ kind: "live", lines, seconds: d.sec, lang: d.lang });
    if (cur().lines === d.lines) set({ ...cur(), saved: true });
    return item;
  },
};

// ---- lời thoại cuộc gọi thử ----
type Call = Lines & { id: string };
const CALLS = "sp:calls";
const calls = () => load<Call[]>(CALLS, []);
const setCalls = (l: Call[]) => { if (l.length) put(CALLS, l); else ls.remove(CALLS); };
/** Ghi lời thoại trên máy trước, để lưu lên máy chủ lỗi hay trang đóng ngang cũng không mất. */
export const queueCall = (b: Omit<Lines, "kind">) =>
  setCalls([...calls(), { ...b, kind: "call", id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}` }]);
type Flushed = { items: Item[]; left: number; error?: string };
let turn: Promise<unknown> = Promise.resolve();
/**
 * Lưu mọi cuộc gọi còn nằm trên máy. Trả về mục đã lưu và lỗi gần nhất (còn lại thì lần sau thử tiếp). Các lần gọi xếp
 * hàng: hai lần chạy chồng nhau từng có thể lưu cùng một cuộc gọi thành hai bản.
 */
export function flushCalls(): Promise<Flushed> {
  const p = turn.then(sendCalls);
  turn = p;
  return p;
}
async function sendCalls(): Promise<Flushed> {
  const items: Item[] = [];
  let left = 0, error: string | undefined;
  for (const { id, ...b } of calls()) {
    try { items.push(await saveLines(b)); setCalls(calls().filter((x) => x.id !== id)); }
    catch (e) { left++; error = (e as Error).message; }
  }
  return { items, left, error };
}

/** Trước khi đăng xuất kèm xóa dữ liệu trên máy: đưa lời còn trên máy vào lịch sử. Trả về số phần chưa lưu được. */
export async function flushSpeech(): Promise<number> {
  let left = (await flushCalls()).left;
  const d = cur();
  if (d.lines.length && !d.saved) {
    await liveDraft.save().catch((e: Error) => {
      left++;
      console.warn("[speech] chưa lưu được bản chép:", e.message);
    });
  }
  return left;
}

// ---- bản ghi âm dở ----
type Rec = { file: File; sec: number; uid: string | null };
const recs = new Map<string, Rec>();
const recOf = (label: string) => { const r = recs.get(label); return r && r.uid === userScope() ? r : null; };
export const keepRec = (label: string, file: File, sec: number) => {
  recs.set(label, { file, sec, uid: userScope() });
  emit();
};
export const dropRec = (label: string) => { recs.delete(label); emit(); };
export const useKeptRec = (label: string) => useSyncExternalStore(sub, () => recOf(label), () => null);
