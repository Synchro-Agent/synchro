// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Danh sách phiên ở thanh bên: đồng bộ với máy chủ, xóa cho tới khi máy chủ đã xóa thật, và tìm theo tên lẫn chữ trong
// hội thoại (không cần dấu).
import { useEffect, useMemo, useRef, useState } from "react";
import { hitOf, wordsOf } from "../../../shared/codesearch";
import {
  deleteOwed, listServerSessions, onSessionGone, pushSession, retryDeletes, searchServerSessions, type ServerSession,
} from "../../codesync";
import type { CodeItem } from "../../hometypes";
import { fold } from "../../listbox";
import { ls } from "../../userscope";
import { dropSessionDrafts } from "./drafts";
import { dropDocs } from "./filedocs";

type SetList = (f: (l: CodeItem[]) => CodeItem[]) => void;
const localData = (id: number): Record<string, unknown> | null => {
  try { return JSON.parse(ls.get("codeS:" + id) ?? "null"); }
  catch (e) { console.warn("[code-space] phiên lưu trên máy hỏng", e); return null; }
};
/** Bỏ mọi thứ trình duyệt giữ của một phiên đã xóa. */
export function dropLocal(id: number) { ls.remove("codeS:" + id); dropSessionDrafts(id); dropDocs(id); }

/** Danh sách sau khi nhận tin của máy chủ: phiên đã xóa ở nơi khác thì bỏ, phiên đang nợ xóa thì không đưa trở lại. */
export function mergeList(l: CodeItem[], got: ServerSession[], owed: (id: number) => boolean): CodeItem[] {
  const gone = new Set(got.filter((x) => x.deleted).map((x) => x.id));
  let next = l.filter((x) => !gone.has(x.id));
  for (const x of got) {
    if (x.deleted || owed(x.id)) continue;
    const i = next.findIndex((y) => y.id === x.id);
    const item: CodeItem = {
      id: x.id, title: x.title || next[i]?.title || "Phiên code", pinned: x.pinned, archived: x.archived,
      state: x.state, reason: x.reason, running: x.running, upd: x.touched, pr: x.pr,
    };
    next = i < 0 ? [item, ...next] : next.map((y, k) => (k === i ? { ...y, ...item } : y));
  }
  return next;
}

/** on: bật "Đồng bộ phiên". onGone: phiên vừa bị xóa ở nơi khác. */
export function useSessionSync(list: CodeItem[], setList: SetList, on: boolean, onGone: (ids: number[]) => void) {
  const listRef = useRef(list); listRef.current = list;
  const goneRef = useRef(onGone); goneRef.current = onGone;
  // Lần xóa trước chưa tới được máy chủ: xóa nốt khi mở trang và khi có mạng lại.
  useEffect(() => {
    const again = () => void retryDeletes();
    again();
    window.addEventListener("online", again);
    return () => window.removeEventListener("online", again);
  }, []);
  useEffect(() => onSessionGone((id) => {
    dropLocal(id);
    setList((l) => l.filter((x) => x.id !== id));
    goneRef.current([id]);
  }), [setList]);
  useEffect(() => {
    if (!on) return;
    let since = 0, stop = false;
    const tick = async () => {
      const j = await listServerSessions(since ? since - 3000 : 0);
      if (!j || stop || !j.sync) return;
      const first = !since;
      since = j.now;
      const gone = j.sessions.filter((x) => x.deleted).map((x) => x.id);
      gone.forEach(dropLocal);
      setList((l) => mergeList(l, j.sessions, deleteOwed));
      if (gone.length) goneRef.current(gone);
      if (!first) return;
      // Phiên chỉ có ở thiết bị này: đẩy lên một lần để thiết bị khác cũng thấy.
      const remote = new Set(j.sessions.map((x) => x.id));
      for (const x of listRef.current) {
        const data = remote.has(x.id) ? null : localData(x.id);
        if (data) pushSession(x.id, x.title, data, undefined, !!x.pinned);
      }
    };
    void tick();
    const t = setInterval(() => { if (!document.hidden) void tick(); }, 15_000);
    return () => { stop = true; clearInterval(t); };
  }, [on, setList]);
}

export type Hits = {
  /** Đoạn chữ khớp trong hội thoại của từng phiên. */
  text: Map<number, string>;
  busy: boolean;
  /** Máy chủ chưa xem hết các phiên. */
  more: boolean; failed: boolean;
};
const NONE: Hits = { text: new Map(), busy: false, more: false, failed: false };

/** Tìm chữ q trong hội thoại: phiên ở máy chủ do máy chủ tìm, phiên chỉ có trong trình duyệt tìm tại chỗ. */
export function useHits(q: string, list: CodeItem[]): Hits {
  const [hits, setHits] = useState(NONE);
  const listRef = useRef(list); listRef.current = list;
  const key = wordsOf(q).join(" ");
  useEffect(() => {
    if (key.length < 2) { setHits(NONE); return; }
    let dead = false;
    setHits((h) => ({ ...h, busy: true }));
    // Chờ tay gõ dừng: mỗi lần tìm là đọc cả hội thoại.
    const t = setTimeout(async () => {
      const words = wordsOf(key), text = new Map<number, string>();
      const far = await searchServerSessions(key);
      for (const h of far?.hits ?? []) text.set(h.id, h.text);
      for (const c of listRef.current) {
        if (dead) return;
        if (text.has(c.id)) continue;
        const nodes = localData(c.id)?.nodes;
        const hit = Array.isArray(nodes) ? hitOf(nodes, words) : null;
        if (hit) text.set(c.id, hit);
        await new Promise((r) => setTimeout(r));
      }
      if (!dead) setHits({ text, busy: false, more: !!far?.more, failed: !far });
    }, 300);
    return () => { dead = true; clearTimeout(t); };
  }, [key]);
  return hits;
}

/** Các phiên hiện ở thanh bên. Đang tìm thì tìm cả phiên đã lưu trữ, khớp tên đứng trước khớp nội dung. */
export function useShown(list: CodeItem[], q: string | null, archived: boolean, hits: Hits) {
  return useMemo(() => {
    const words = fold(q ?? "").split(/\s+/).filter(Boolean);
    if (!words.length) {
      const f = list.filter((c) => !!c.archived === archived);
      return { pinned: f.filter((c) => c.pinned), rest: f.filter((c) => !c.pinned), found: null };
    }
    const named = (c: CodeItem) => { const t = fold(c.title); return words.every((w) => t.includes(w)); };
    return { pinned: [], rest: [],
      found: [...list.filter(named), ...list.filter((c) => !named(c) && hits.text.has(c.id))] };
  }, [list, q, archived, hits]);
}
