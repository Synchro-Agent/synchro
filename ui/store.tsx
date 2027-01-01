"use client";

import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from "react";
import type { Feature } from "../shared/catalog";
import type { AuthUser } from "./auth";
import type { TraceItem } from "../shared/types/trace";
import { ls, userScope } from "./userscope";
import { nameInitials } from "../shared/names";

// trace: dấu vết công cụ (chuẩn Synchro) gửi lại ở lượt sau; stopped: người dùng đã bấm Dừng giữa chừng.
import type { CriticEntry } from "../shared/critic";
export type Msg = { role: "user" | "ai"; text: string; pick?: { id: string; label: string }[]; done?: boolean; trace?: TraceItem[]; stopped?: boolean; files?: string[]; fids?: Record<string, string>; like?: 1 | -1; time: number; searched?: boolean; sys?: string; skills?: string[]; libs?: { key: string; label: string; forced?: boolean; skills: string[] }[]; tools?: string[]; outs?: { id: string; name: string; size: number; mime: string; skipped?: boolean }[]; run?: string; prog?: string; tok?: number; via?: string;
  // viaTask: loại việc chế độ Tự động nhận ra khi chọn model (router.ts Task: "code", "write"…), hiện cạnh tên model dưới câu trả lời.
  viaTask?: string;
  // Nhật ký làm việc của lượt (lời dẫn, công cụ, danh sách việc); steer: tin nhắn thêm đã ghép vào lượt đang chạy.
  // dur: thời gian câu trả lời đã chạy (ms), cho dòng tổng kết khi xong.
  parts?: import("./worklog").Part[]; plan?: import("./worklog").PlanItem[]; seq?: number; steer?: boolean; dur?: number;
  // orch: sơ đồ tổ chức của Orchestra khi lượt này chia việc cho nhiều model (nhật ký làm việc của cả nhóm).
  orch?: import("../shared/orchestra").OrchState;
  // notice: lượt lỗi: text là lời báo khi còn giữ được phần đã viết (partial); failed: nội dung tin chính là lời báo, không gửi lại cho model ở lượt sau;
  // at: mốc hạn mức hồi lại; switchTo: model khác dùng được để đổi bằng một lần bấm; work: đã làm việc không chạy lại được; tried: các model đã thử.
  notice?: { text?: string; partial?: boolean; failed?: boolean; at?: number; switchTo?: { model: string; name: string; heavy?: boolean }; work?: boolean; tried?: string[];
    // why: chữ gốc của hãng khi lượt lỗi, chỉ giữ cho quản trị viên (phần chi tiết của thẻ lỗi).
    why?: string;
    // gap: câu trả lời xong nhưng thiếu thứ nó nói tới (tệp không có, artifact viết dở, bị cắt vì quá dài).
    gap?: import("../shared/gap").Gap };
  // webs: nguồn web của câu trả lời (CLI tìm web).
  webs?: { title: string; url: string }[];
  // insApplied / pjApplied: câu trả lời đã dùng hướng dẫn cá nhân / ngữ cảnh dự án — chỉ là cờ để hiện chip trung tính dưới câu trả lời,
  // không bao giờ ghép nội dung hướng dẫn vào chữ của tin nhắn (chữ đó đi vào lịch sử gửi model, bản chia sẻ, bản xuất).
  insApplied?: boolean; pjApplied?: boolean;
  // failed: lượt này lỗi, không có câu trả lời hoàn chỉnh (hiện thẻ lỗi, không gửi lại cho model ở lượt sau); err: câu lỗi gốc của máy chủ.
  failed?: boolean; err?: string };
// mixer: bàn trộn ngữ cảnh (tắt khối artifact / kết quả công cụ, chỉ gửi N tin gần nhất); compact: các tin trước "upto" đã nén thành tóm tắt;
// pins: tài liệu ghim (chữ đã đọc từ tệp, luôn có trong ngữ cảnh của đoạn chat). critic: kết quả hội đồng phản biện theo từng phiên bản artifact.
// named: người dùng tự đổi tên (không tự đặt tên nữa); titled: số tin của người dùng lúc Synchro tự đặt tên gần nhất.
export type Chat = { id: number; title: string; named?: boolean; titled?: number; msgs: Msg[]; pinned?: boolean; project?: number; inc?: boolean; studio?: "design" | "slides" | "docs";
  mixer?: { artifacts?: boolean; tools?: boolean; recent?: number }; compact?: { upto: number; text: string; at: number }; pins?: { name: string; text: string }[];
  critic?: Record<string, CriticEntry>;
  // browser: Synchro đã thao tác trình duyệt trong đoạn chat này (hiện nút mở lại khung trình duyệt cạnh đoạn chat).
  // stub: trình duyệt hết chỗ nên chỉ giữ dòng ở thanh bên, nội dung đang ở máy chủ (chatsync.ts).
  // tags: thẻ người dùng gắn (ui/chattags.ts), đồng bộ cùng đoạn chat.
  // local: bản rút gọn mà nội dung đang nằm trong IndexedDB của máy này (đọc khi mở), không phải chỉ có ở máy chủ (ui/chatidbcore.ts).
  // upd: mốc sửa lấy từ dòng chỉ mục, CHỈ có trên bản rút gọn local; không bao giờ chép sang đoạn chat đầy đủ (serialChat trải ...c,
  // thêm trường là đổi dấu nội dung, đoạn chat bị coi là đã sửa).
  // archived: người dùng cất khỏi danh sách ở thanh bên (vẫn tìm thấy, gửi tin tiếp là về lại danh sách).
  archived?: boolean;
  browser?: boolean; stub?: boolean; tags?: string[]; local?: boolean; upd?: number };
export type Project = { id: number; name: string; desc: string; ins?: string; pinned?: boolean; archived?: boolean; upd?: number; mem?: { id: number; content: string }[]; ctx?: { id: number; name: string; kind: "file" | "text"; text?: string; chars?: number; size?: number; chunks?: string[] }[]; stub?: boolean };

const defs = new Map<string, unknown>();
const cache = new Map<string, unknown>();
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

// Cài đặt đã bỏ: "Tìm kiếm trên web" và "Bộ nhớ" ở menu + giờ luôn bật, nên giá trị "tắt" cũ không được sống sót ở đâu.
// Xóa một lần cho mỗi tài khoản đang dùng trình duyệt này (khóa nằm trong vùng của từng tài khoản).
const RETIRED = ["webSearch", "chatMemory"];
let swept = "";
function sweepRetired() {
  const sc = userScope();
  if (swept === sc) return;
  swept = sc;
  for (const k of RETIRED) ls.remove("p:" + k);
}

function read(k: string): unknown {
  sweepRetired();
  if (cache.has(k)) return cache.get(k);
  let v = defs.get(k);
  try {
    const s = ls.get("p:" + k);
    if (s !== null) v = JSON.parse(s);
  } catch {}
  // Chưa có mặc định (readPref chạy trước usePref đầu tiên, vd. warmping.ts): không nhớ "chưa có gì", nếu không
  // usePref sau đó đọc ra undefined thay cho mặc định và mục Bộ nhớ trong menu + mất dấu tích.
  if (v !== undefined) cache.set(k, v);
  return v;
}

// Lựa chọn đi theo tài khoản cần gửi lên máy chủ sau mỗi lần đổi: ui/prefsync.ts gắn vào đây khi app đã vào tài khoản.
let wrote: (k: string) => void = () => {};
export const onPrefWrite = (f: (k: string) => void) => { wrote = f; };
/** Giá trị đã lưu của khóa k vừa đổi từ bên ngoài (máy khác, tab khác): bỏ bản đã nhớ, nơi đang dùng đọc lại. */
export const dropPref = (k: string) => { cache.delete(k); emit(); };

/** Đọc cài đặt ngoài React (lúc gửi tin): giá trị đã lưu, không có thì mặc định. */
export const readPref = <T,>(k: string, d: T): T => { const v = read(k); return v === undefined ? d : (v as T); };
export function usePref<T>(k: string, d: T): [T, (v: T | ((o: T) => T)) => void] {
  if (!defs.has(k)) defs.set(k, d);
  const v = useSyncExternalStore(subscribe, () => (typeof window === "undefined" ? defs.get(k) : read(k)), () => defs.get(k)) as T;
  const set = useCallback((n: T | ((o: T) => T)) => {
    const cur = read(k) as T;
    const nv = typeof n === "function" ? (n as (o: T) => T)(cur) : n;
    cache.set(k, nv);
    ls.set("p:" + k, JSON.stringify(nv));
    wrote(k);
    emit();
  }, [k]);
  return [v, set];
}

export function resetPrefs() {
  cache.clear();
  ls.keys().filter((k) => k.startsWith("p:")).forEach((k) => ls.remove(k));
  emit();
}

// Gọi sau khi đổi tài khoản (setUserScope): bỏ giá trị đã nhớ để mọi nơi đọc lại cài đặt của tài khoản mới.
export function reloadPrefs() {
  cache.clear();
  emit();
}

// Hàm và tài khoản dùng chung cho toàn app. Không có danh sách đoạn chat (đọc bằng useChats() ở ui/chatstore.client.ts): giá trị của
// context chỉ đổi khi tài khoản đổi, nên hơn 50 chỗ dùng useApp() không vẽ lại theo từng mẩu chữ đang chảy (blueprint B2).
export type AppApi = {
  say: (m: string) => void;
  upgrade: () => void;
  openSettings?: (tab?: string) => void;
  goCode: () => void;
  ask: (text: string) => void;
  confirm: (title: string, text: string, ok: string, fn: () => void, o?: { safe?: boolean }) => void;
  exportData: () => void;
  wipe: (what: "all" | "chats") => void;
  close: () => void;
  /** Được dùng tính năng này không; không thì nói lý do (mời xác minh email, hoặc quản trị viên đã tắt). */
  allow: (f: Feature) => boolean;
  me: AuthUser | null;
  setMe: (u: AuthUser | null) => void;
  logout: () => void;
};
export const AppCtx = createContext<AppApi>({
  say: () => {}, ask: () => {}, upgrade: () => {}, goCode: () => {}, confirm: () => {}, exportData: () => {}, wipe: () => {}, close: () => {},
  allow: () => true, me: null, setMe: () => {}, logout: () => {},
});
export const useApp = () => useContext(AppCtx);

// Giữ phần tử hiển thị thêm một khoảng để chạy animation thoát.
export function useLinger<T>(value: T | null, ms = 160): { value: T | null; closing: boolean } {
  const [kept, setKept] = useState<T | null>(value);
  useEffect(() => {
    if (value !== null) { setKept(value); return; }
    const t = setTimeout(() => setKept(null), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return { value: value ?? kept, closing: value === null && kept !== null };
}

export const VOICE_LANG: Record<string, string> = {
  English: "en-US", "English (India)": "en-IN", "English (United Kingdom)": "en-GB", "Chinese (Mandarin)": "zh-CN", Cantonese: "zh-HK",
  French: "fr-FR", "French (Canada)": "fr-CA", German: "de-DE", Vietnamese: "vi-VN",
};
export const VOICE_RATE: Record<string, number> = { Slow: 0.8, Normal: 1, Fast: 1.3 };
// Cùng thứ tự tên với tên rút gọn ở thanh bên: "Lan Kiểm Tra" là "Lan" và "LT", không phải "Lan" cạnh "KT".
export const initials = nameInitials;

/** Phông chữ của đoạn chat (Cài đặt → Chung): "System", "Serif", còn lại (kể cả giá trị cũ đã lưu từ phông trước) là "Default" —
 *  phông chữ thường của app (globals.css chọn phông theo html[data-chat-font]). */
export const chatFont = (f: string) => (f === "System" || f === "Serif" ? f : "Default");
