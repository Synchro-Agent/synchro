"use client";
// Đo nét giọng trong trình duyệt: tải bản nghe thử qua máy chủ, lấy cao độ và độ to ở 48 điểm, giữ trên máy này. Đo từng
// giọng một, chỉ giọng đang hiện trên màn hình, để danh sách dài không tải hàng loạt tệp.
import type { VoiceStroke } from "../../shared/types/speechfollow";
import { strokeFrom } from "../../shared/speech/stroke";

const KEY = "synchro.voiceStrokes", MOST = 400, RATE = 8000, RETRY = 5 * 60_000;
type Book = Record<string, string>;
const subs = new Set<() => void>(), seen = new Map<string, VoiceStroke>(), failed = new Map<string, number>();
let book: Book | null = null;
const wait = new Map<string, { src: string; n: number }>();
let busy = false;

// Địa chỉ bản nghe thử đổi thì giọng đã đổi: đo lại. Phần sau dấu ? chỉ là chữ ký tạm.
const keyOf = (id: string, src: string) => {
  let h = 0;
  for (const c of src.split("?")[0]) h = (h * 31 + c.charCodeAt(0)) | 0;
  return `${id}.${(h >>> 0).toString(36)}`;
};
const pack = (s: VoiceStroke) => s.flat().map((n) => String(Math.round(n)).padStart(2, "0")).join("");
const unpack = (t: string): VoiceStroke => (t.match(/\d{4}/g) ?? []).map((x) => [Number(x.slice(0, 2)), Number(x.slice(2))]);
function load(): Book {
  if (book) return book;
  try { book = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Book; } catch (e) {
    console.debug("[speech] nét giọng đã giữ không đọc được:", (e as Error).message);
    book = {};
  }
  return book;
}

export const onStroke = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function knownStroke(id: string, src: string): VoiceStroke | null {
  if (!id || !src || typeof window === "undefined") return null;
  const k = keyOf(id, src), t = seen.get(k) ?? null;
  if (t) return t;
  const raw = load()[k];
  if (!raw) return null;
  const s = unpack(raw);
  seen.set(k, s);
  return s;
}
/** Xin đo nét của một giọng. Trả về cách thôi xin (hàng đã cuộn khỏi màn hình). */
export function wantStroke(id: string, src: string) {
  const w = wait.get(id);
  if (w) w.n++; else wait.set(id, { src, n: 1 });
  void work();
  return () => { const x = wait.get(id); if (x && --x.n <= 0) wait.delete(id); };
}
async function bytes(id: string, src: string): Promise<ArrayBuffer> {
  // Bản nháp giọng vừa thiết kế nằm sẵn trong trang (data:), không cần tải.
  if (src.startsWith("data:")) return Uint8Array.from(atob(src.slice(src.indexOf(",") + 1)), (c) => c.charCodeAt(0)).buffer;
  const own = src.startsWith("/") || src.startsWith("blob:");
  const r = await fetch(own ? src : `/api/speech/preview?voice=${encodeURIComponent(id)}`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.arrayBuffer();
}
const idle = () => new Promise<void>((ok) => {
  if (typeof requestIdleCallback === "function") requestIdleCallback(() => ok(), { timeout: 800 }); else setTimeout(ok, 60);
});
async function work() {
  if (busy) return;
  busy = true;
  try {
    for (;;) {
      const now = Date.now(), next = [...wait].find(([id, w]) => (failed.get(keyOf(id, w.src)) ?? 0) < now);
      if (!next) break;
      const [id, { src }] = next, k = keyOf(id, src);
      try {
        if (!knownStroke(id, src)) {
          await idle();
          const a = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await bytes(id, src));
          await idle();
          keep(k, strokeFrom(a.getChannelData(0), RATE));
        }
      } catch (e) {
        failed.set(k, Date.now() + RETRY);
        console.debug("[speech] chưa đo được nét giọng:", id, (e as Error).message);
      }
      wait.delete(id);
      for (const f of subs) f();
    }
  } finally { busy = false; }
}
function keep(k: string, s: VoiceStroke) {
  seen.set(k, s);
  const b = load();
  delete b[k]; b[k] = pack(s);
  const all = Object.keys(b);
  for (const x of all.slice(0, Math.max(0, all.length - MOST))) delete b[x];
  try { localStorage.setItem(KEY, JSON.stringify(b)); } catch (e) {
    console.debug("[speech] không giữ được nét giọng:", (e as Error).message);
  }
}
