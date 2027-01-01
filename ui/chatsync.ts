"use client";
// Đoạn chat và dự án đi theo tài khoản. localStorage vẫn là bản làm việc của thiết bị (mở app không phải chờ mạng, mất mạng vẫn đọc được); máy chủ giữ bản theo tài khoản.
// - Chuyển dần: lần đầu mở bản mới, mọi đoạn chat chỉ có ở trình duyệt được đẩy lên; bản ở trình duyệt không bị xóa, kể cả khi máy chủ đã nhận.
// - Xung đột ở đoạn chat (hai thẻ, hai thiết bị cùng viết): mỗi lần đẩy kèm mốc bản máy chủ mà phần sửa dựa vào
//   (meta.base). Máy chủ đã có bản khác thì lấy về trộn (shared/chatmerge.ts) rồi đẩy lại; không trộn được (một bên
//   sửa lại tin cũ, bên kia nhắn tiếp) thì giữ bản máy chủ và để bản ở đây thành một đoạn chat riêng. Không tin nào
//   của người dùng bị bỏ. Dự án: theo từng mục, mốc sửa mới nhất thắng.
// - Xóa luôn là lệnh rõ ràng (forget), không bao giờ suy ra từ việc danh sách ngắn đi: đăng xuất, đổi tài khoản hay lỗi đọc dữ liệu không thể làm mất gì trên máy chủ.
// - Trình duyệt hết chỗ: rút gọn các đoạn chat cũ đã có trên máy chủ (nội dung tải lại khi mở trang). Chưa kịp lên máy chủ thì báo ngay kèm nút xuất dữ liệu.
// - Đoạn chat ẩn danh không bao giờ rời trình duyệt.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { fieldsOf, mergeChats, userKeys } from "../shared/chatmerge";
import {
  batches, decideRemote, earlyUsable, hashOf, keyOf, lastTime, noteEdit, parseMeta, pollGap, rebase, saveFit, serialChat,
  serialProject, startupBase, startupDirty, stubOf, TIMED_OUT, withDeadline, type Part, type SyncKind, type SyncMeta,
} from "./chatsynccore";
import { bodyStr, forgetChats, freshDevice, hydrateAll, hydrateIds, localBodies, onNeedChats, saveChats as storeChats } from "./chatload";
import { tr } from "./i18n";
import type { Chat, Project } from "./store";
import { ls, scopedFor, userScope } from "./userscope";
import { useChatStore } from "./chatstore.client";

const PUSH_WAIT = 1500, TICK = 5_000, RUN_EVERY = 30_000, BATCH = 1_500_000, MAX_WAIT = 300_000;
const URL_ = "/api/chats";
const USE = ["pointerdown", "pointermove", "keydown", "wheel", "focus"] as const;
type Remote = {
  kind: SyncKind; id: string; upd: number; rev: number; deleted: number; data: string | null; wiped?: boolean;
};
type Result = {
  kind: SyncKind; id: string; ok: boolean; upd: number; deleted?: boolean; wiped?: boolean; error?: string;
  conflict?: boolean;
};

// Bản lưu của từng mục: nhớ theo đối tượng (mỗi khung hình chữ đang chảy chỉ đoạn chat đang viết phải làm lại).
// Thân vừa đọc từ kho của thiết bị (chatload.ts) đã có sẵn chuỗi đã lưu: dùng luôn, không serialChat lại.
const cacheS = new WeakMap<object, { s: string; h: string }>();
const serial = (kind: SyncKind, x: Chat | Project) => {
  let v = cacheS.get(x);
  if (!v) { const s = (kind === "chat" ? bodyStr.get(x) : undefined) ?? (kind === "chat" ? serialChat(x as Chat) : serialProject(x as Project)); v = { s, h: hashOf(s) }; cacheS.set(x, v); }
  return v;
};

const cacheStub = new WeakMap<object, string>();
const stubStr = (kind: SyncKind, x: Chat | Project) => {
  let v = cacheStub.get(x);
  if (v === undefined) { v = JSON.stringify(kind === "chat" ? stubOf(x as Chat) : { ...x, ctx: [], stub: true }); cacheStub.set(x, v); }
  return v;
};

// Trạng thái để hiện cho người dùng (dải cảnh báo, Cài đặt).
export type SyncStatus = { pending: number; tooBig: number; localFull: boolean; offline: boolean; risk: boolean; at: number };
let status: SyncStatus = { pending: 0, tooBig: 0, localFull: false, offline: false, risk: false, at: 0 };
const subs = new Set<() => void>();
const setStatus = (p: Partial<SyncStatus>) => {
  const n = { ...status, ...p };
  // Có nguy cơ mất dữ liệu: trình duyệt không ghi được VÀ máy chủ chưa có bản mới nhất.
  n.risk = n.localFull && (n.pending > 0 || n.tooBig > 0);
  if (JSON.stringify(n) !== JSON.stringify(status)) { status = n; subs.forEach((f) => f()); }
};
const subStatus = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useSyncStatus = () => useSyncExternalStore(subStatus, () => status, () => status);
/** Một giá trị đơn tính từ trạng thái đồng bộ: chỉ vẽ lại khi giá trị đó đổi (thanh bên không vẽ lại sau mỗi lần đẩy lên máy chủ). */
export const useSyncFlag = <T extends string | number | boolean>(pick: (s: SyncStatus) => T) => useSyncExternalStore(subStatus, () => pick(status), () => pick(status));

// Lần hỏi đầu bắt đầu sớm (blueprint A3.4): trang chủ dựng sẵn ở máy chủ đã biết tài khoản, nên hỏi /api/chats?since= ngay lúc hydrate,
// không chờ trang dựng xong và lượt đồng bộ khởi động. Lượt đồng bộ đầu dùng kết quả này nếu đúng tài khoản và đúng mốc (earlyUsable), không thì bỏ.
let early: { uid: string; since: number; p: Promise<Response | null> } | null = null;
export function prefetchChats(uid: string) {
  if (early || !uid || typeof window === "undefined") return;
  let since = 0;
  try { since = parseMeta(localStorage.getItem(scopedFor(uid, "chatSync"))).cur; } catch {}
  early = { uid, since, p: fetch(`${URL_}?since=${since}`, { cache: "no-store" }).catch(() => null) };
}
// Số tin và mã lượt đang chạy: đổi nghĩa là có tin mới hay lượt vừa bắt đầu (thiết bị khác cần thấy ngay để nối vào
// lượt đó), không đổi là chữ của câu trả lời đang chảy.
const shapeOf = (c: Chat) => `${c.msgs.length}:${c.msgs[c.msgs.length - 1]?.run ?? ""}`;
const takeEarly = (scope: string, since: number) => { const e = early; early = null; return e && earlyUsable(e, scope, since) ? e.p : null; };

// Đoạn chat lấy từ máy chủ đã được thiết bị khác đưa vào bộ não, không cần nạp lại từ thiết bị này (useBrainSync).
function brainSeen(ids: string[]) {
  if (!ids.length) return;
  try { const k = "bn:synced"; localStorage.setItem(k, JSON.stringify([...new Set([...(JSON.parse(localStorage.getItem(k) ?? "[]") as string[]), ...ids])].slice(-5000))); } catch {}
}

type Sess = {
  on: boolean; scope: string; meta: SyncMeta; prev: { chat: Map<number, object>; project: Map<number, object> }; fromServer: WeakSet<object>;
  timer: ReturnType<typeof setTimeout> | null; busy: boolean; fails: number; tooBig: Map<string, string>; lastPush: Map<string, number>; pulling: boolean;
  /** Nội dung gửi gần nhất của từng đoạn chat: bản đó quay về trước khi có trả lời của lần đẩy thì nhận ra là của
   * mình. */
  sent: Map<string, string>;
  /** Hình dạng của đoạn chat ở lần đẩy gần nhất (shapeOf), và lúc đồng hồ đang chờ sẽ đẩy. */
  shape: Map<string, string>; due: number;
};

export type ChatSync = {
  saveChats: (l: Chat[]) => void; saveProjects: (l: Project[]) => void; forget: (kind: SyncKind, ids: number[]) => void; wipeAll: (chats: number[], projects: number[]) => void;
  /** Đẩy ngay mọi mục chưa lên máy chủ (kể cả đoạn chat đang chạy) và chờ, tối đa ms. Trả về số mục vẫn chỉ có ở thiết bị này. */
  flush: (ms?: number) => Promise<number>;
};

// Danh sách đoạn chat và dự án đọc thẳng từ kho (ui/chatstore.client.ts, blueprint B2): Home không còn vẽ lại theo từng mẩu chữ đang chảy
// nên không truyền danh sách qua prop; live.current.chats luôn là bản mới nhất trong kho.
type SyncOpts = { uid: string | null; loaded: boolean; running: ReadonlySet<number>; setChats: React.Dispatch<React.SetStateAction<Chat[]>>; setProjects: React.Dispatch<React.SetStateAction<Project[]>> };
const withLists = (o: SyncOpts) => ({ ...o, get chats(): Chat[] { return useChatStore.getState().chats; }, get projects(): Project[] { return useChatStore.getState().projects; } });
export function useChatSync(o: SyncOpts): ChatSync {
  const live = useRef(withLists(o));
  live.current = withLists(o);
  const sess = useRef<Sess | null>(null);
  const fit = useRef({ chat: new Set<string>(), project: new Set<string>() });
  const full = useRef({ chat: false, project: false });

  const ok = (s: Sess) => s.on && s.scope === userScope() && sess.current === s;
  const saveMeta = (s: Sess) => { if (s.scope === userScope()) ls.set("chatSync", JSON.stringify(s.meta)); };
  const report = (s: Sess) => setStatus({ pending: Math.max(0, Object.keys(s.meta.dirty).length + Object.keys(s.meta.gone).length - s.tooBig.size), tooBig: s.tooBig.size, localFull: full.current.chat || full.current.project });
  // Mục đã khớp máy chủ: hết phần chưa đẩy.
  const clean = (s: Sess, key: string) => { delete s.meta.dirty[key]; delete s.meta.base[key]; };
  const later = (s: Sess, ms = PUSH_WAIT) => {
    if (s.timer) clearTimeout(s.timer);
    s.due = Date.now() + ms;
    s.timer = setTimeout(() => { s.timer = null; void push(s); }, ms);
  };

  // Kết quả so lúc khởi động (startupDirty) của một mục.
  const markStart = (s: Sess, key: string, x: Chat | Project, d: number | null) => {
    if (d === null) { clean(s, key); return; }
    s.meta.dirty[key] = d;
    if (key.startsWith("chat:")) s.meta.base[key] = startupBase(s.meta.base[key], x as Chat);
  };

  // ---- Lưu ở thiết bị ----
  // Đoạn chat: kho của thiết bị (chatload.ts, IndexedDB hoặc localStorage dự phòng), chỉ ghi phần đổi. Hết chỗ thì bỏ
  // thân của đoạn cũ nhất đã có trên máy chủ (cùng luật như saveFit bên dưới); vẫn không đủ thì báo (dải cảnh báo đồng
  // bộ).
  const saveChat = (l: Chat[]): Promise<void> => {
    const s = sess.current, by = new Map(l.map((c) => [c.id, c]));
    const canStub = (id: number) => {
      const x = by.get(id), key = keyOf("chat", id);
      return !!s && !!x && !x.stub && !x.inc && s.meta.known[key]?.[1] === serial("chat", x).h && !s.meta.dirty[key];
    };
    return storeChats(l, canStub).then((r) => {
      if (!r) return;
      full.current.chat = r.status !== "ok";
      const now = sess.current;
      if (now) report(now); else setStatus({ localFull: full.current.chat || full.current.project });
    });
  };

  // ---- Nhận từ máy chủ ----
  // saved: danh sách ở đây đã lưu xong vào kho chung của trình duyệt (xem againSaved bên dưới). Còn mục phải chờ lần
  // lưu đó thì trả về một Promise.
  const apply = (s: Sess, items: Remote[], saved = false): Promise<void> | void => {
    if (!items.length) return;
    const cur = { chat: new Map(live.current.chats.map((c) => [String(c.id), c])), project: new Map(live.current.projects.map((p) => [String(p.id), p])) };
    const up = { chat: new Map<string, Chat>(), project: new Map<string, Project>() }, del = { chat: new Set<string>(), project: new Set<string>() };
    const copies: Chat[] = [], fresh: string[] = [], waitBody: Remote[] = [], dead: number[] = [];
    // Không trộn được với máy chủ: có thể vì thẻ khác của trình duyệt này vừa sửa đoạn chat mà thẻ này chưa biết. Lưu
    // vào kho chung trước (kho trộn hai thẻ, chatidb.ts) rồi so lại; vẫn không được mới là hai thiết bị rẽ nhánh thật.
    const againSaved: Remote[] = [];
    let merged = false;
    const copyOf = (c: Chat, k: number): Chat => {
      let id = Date.now() + k;
      while (cur.chat.has(String(id))) id++;
      return { ...c, id, title: `${c.title} ${tr("(bản trên thiết bị này)")}` };
    };
    for (const it of items) {
      if (it.kind !== "chat" && it.kind !== "project") continue;
      const key = keyOf(it.kind, it.id), mine = cur[it.kind].get(it.id) as (Chat | Project) | undefined;
      // Vừa xóa ở máy này: lệnh xóa đang trên đường đi, bản cũ về không được làm nó sống lại.
      if (s.meta.gone[key]) continue;
      // Bản rút gọn local: thân nằm trong kho của máy này (chưa đọc). Máy chủ gửi đúng bản đã biết thì thôi; bản khác thì đọc thân trước
      // rồi mới quyết (thân có thể có sửa chưa lên máy chủ: phải so như đoạn chat đầy đủ, giữ bản sao nếu cần).
      const local = it.kind === "chat" && !!mine?.stub && !!(mine as Chat).local;
      if (local && !it.deleted && it.data !== null) {
        if (s.meta.known[key]?.[1] === hashOf(it.data)) continue;
        waitBody.push(it);
        continue;
      }
      const stubbed = !!mine?.stub && !local;
      // Câu trả lời cũ của lần lấy trước về sau khi máy này đã đẩy bản mới hơn.
      if (!stubbed && (s.meta.known[key]?.[0] ?? 0) > it.upd) continue;
      const running = it.kind === "chat" && live.current.running.has(Number(it.id));
      // Đoạn chat đầy đủ có sửa chưa đẩy: không so mốc giờ mà trộn (bên dưới), chờ lượt đang chạy xong. Còn lại mới
      // nhất thắng.
      const mix = it.kind === "chat" && !!mine && !stubbed && !!s.meta.dirty[key] && !it.deleted && it.data !== null;
      if (mix ? running : !stubbed && decideRemote(s.meta, key, it.upd, running) === "keep") continue;
      if (it.deleted || it.data === null) {
        // Đoạn chat bị xóa ở nơi khác trong khi ở đây còn tin chưa từng tới máy chủ: giữ phần ở đây thành đoạn chat
        // riêng. "Xóa tất cả" thì không.
        const unsent = s.meta.dirty[key] && mine && !stubbed && it.kind === "chat" && !it.wiped
          && userKeys((mine as Chat).msgs).some((k) => !s.meta.base[key]?.users.includes(k));
        if (unsent) copies.push(copyOf(mine as Chat, copies.length));
        delete s.meta.known[key]; clean(s, key);
        if (mine) del[it.kind].add(it.id);
        if (it.kind === "chat") dead.push(Number(it.id));
        continue;
      }
      const h = hashOf(it.data);
      // Bản của chính thiết bị này vừa đẩy lên quay về.
      if (mine && !stubbed && serial(it.kind, mine).h === h) {
        s.meta.known[key] = [it.upd, h];
        clean(s, key);
        continue;
      }
      // Phần chưa đẩy ở đây dựa đúng vào bản này: không có gì mới.
      if (mix && s.meta.base[key]?.upd === it.upd) continue;
      let obj: Chat | Project;
      try { obj = JSON.parse(it.data); } catch { continue; }
      if (!obj || typeof obj !== "object" || Number(obj.id) !== Number(it.id)) continue;
      cacheS.set(obj, { s: it.data, h });
      s.fromServer.add(obj);
      const had = s.meta.known[key];
      s.meta.known[key] = [it.upd, h];
      if (mix) {
        const users = userKeys((obj as Chat).msgs);
        // Bản chính thẻ này vừa gửi (trả lời của lần đẩy chưa về): chữ ở đây mới hơn, chỉ đổi mốc dựa vào.
        if (s.sent.get(key) === h) {
          s.meta.base[key] = rebase(s.meta.base[key], it.upd, users, fieldsOf(obj));
          continue;
        }
        const from = s.meta.base[key] ?? { users: [], cut: [] };
        const both = mergeChats(mine as Chat, obj as Chat, from, { localNewer: s.meta.dirty[key] > it.upd });
        if (!both && !saved) {
          if (had) s.meta.known[key] = had; else delete s.meta.known[key];
          againSaved.push(it);
          continue;
        }
        if (!both) copies.push(copyOf(mine as Chat, copies.length));
        else if (serial("chat", both).h !== h) {
          s.fromServer.add(both);
          up.chat.set(it.id, both);
          s.meta.base[key] = rebase(s.meta.base[key], it.upd, users, fieldsOf(obj));
          s.meta.dirty[key] = Math.max(Date.now(), it.upd + 1);
          merged = true;
          continue;
        }
      }
      if (it.kind === "chat") {
        up.chat.set(it.id, obj as Chat);
        if (!mine) fresh.push(it.id);
      } else up.project.set(it.id, obj as Project);
      clean(s, key);
    }
    const merge = <T extends { id: number }>(l: T[], u: Map<string, T>, d: Set<string>, extra: T[] = []) => {
      const had = new Set(l.map((x) => String(x.id)));
      const out = [...extra, ...l.filter((x) => !d.has(String(x.id))).map((x) => u.get(String(x.id)) ?? x), ...[...u].filter(([k]) => !had.has(k)).map(([, v]) => v)];
      // Thanh bên xếp đoạn mới nhất lên đầu; mục mới về được chèn đúng chỗ.
      return extra.length || out.length !== l.length ? out.sort((a, b) => b.id - a.id) : out;
    };
    if (up.chat.size || del.chat.size || copies.length) live.current.setChats((l) => merge(l, up.chat, del.chat, copies));
    if (up.project.size || del.project.size) live.current.setProjects((l) => merge(l, up.project, del.project));
    // Đã xóa ở nơi khác: lần lưu tới xóa khỏi kho của máy này kể cả khi danh sách thành rỗng.
    if (dead.length) forgetChats(dead);
    brainSeen(fresh);
    if (merged) { saveMeta(s); later(s); }
    if (waitBody.length) void hydrateIds(waitBody.map((it) => Number(it.id))).then(() => {
      if (!ok(s)) return;
      // Đọc không được (lỗi kho): bỏ lần này, lần hỏi sau lại về. Đọc xong: quyết như với đoạn chat đầy đủ.
      const still = new Set(live.current.chats.filter((c) => c.stub && c.local).map((c) => String(c.id)));
      return apply(s, waitBody.filter((it) => !still.has(it.id)));
    });
    if (againSaved.length) return saveChat(live.current.chats)
      .then(() => { if (ok(s)) return apply(s, againSaved, true); });
  };
  const pull = async (s: Sess) => {
    if (s.pulling) return;
    s.pulling = true;
    try {
      for (let i = 0; i < 500 && ok(s); i++) {
        const pre = i === 0 ? await takeEarly(s.scope, s.meta.cur) : null;
        const r = pre ?? await fetch(`${URL_}?since=${s.meta.cur}`, { cache: "no-store" });
        if (!r.ok) throw new Error(String(r.status));
        const j = await r.json() as { items: Remote[]; next: number; more: boolean };
        if (!ok(s)) return;
        await apply(s, j.items);
        if (!ok(s)) return;
        s.meta.cur = j.next;
        saveMeta(s);
        setStatus({ offline: false, at: Date.now() });
        if (!j.more) break;
      }
    } catch { if (ok(s)) setStatus({ offline: true }); } finally { s.pulling = false; report(s); }
  };
  const fetchKeys = async (s: Sess, keys: string[]) => {
    for (let i = 0; i < keys.length && ok(s); i += 100) {
      const r = await fetch(`${URL_}?keys=${encodeURIComponent(keys.slice(i, i + 100).join(","))}`, { cache: "no-store" }).catch(() => null);
      if (!r?.ok) return;
      const j = await r.json().catch(() => null) as { items?: Remote[] } | null;
      if (j?.items && ok(s)) await apply(s, j.items);
    }
  };

  // ---- Đẩy lên máy chủ ----
  // leaving: trang đang bị ẩn hay đóng. keepalive để yêu cầu nhỏ vẫn đi hết khi trang đã đóng (trình duyệt chỉ cho
  // tối đa 64 KB).
  const send = async (b: Part[] | { wipe: number }, leaving = false) => {
    const small = leaving && Array.isArray(b) && b.reduce((n, p) => n + p.size, 0) < 16_000;
    const item = ({ kind, id, upd, data, deleted, base }: Part) => ({ kind, id, upd, data, deleted, base });
    return fetch(URL_, {
      method: "PUT", headers: { "content-type": "application/json" }, ...(small ? { keepalive: true } : {}),
      body: JSON.stringify(Array.isArray(b) ? { items: b.map(item) } : b),
    });
  };
  const push = async (s: Sess, leaving = false) => {
    if (!ok(s) || s.busy) return;
    s.busy = true;
    let again = false, wait = PUSH_WAIT;
    try {
      const now = Date.now(), parts: Part[] = [];
      const m = s.meta;
      for (const [key, upd] of Object.entries(m.gone)) { const i = key.indexOf(":"); parts.push({ key, kind: key.slice(0, i) as SyncKind, id: key.slice(i + 1), upd, deleted: true, size: 80 }); }
      const items = { chat: new Map(live.current.chats.map((c) => [String(c.id), c as Chat | Project])), project: new Map(live.current.projects.map((p) => [String(p.id), p as Chat | Project])) };
      const read: number[] = [];
      for (const [key, upd] of Object.entries(m.dirty)) {
        const i = key.indexOf(":"), kind = key.slice(0, i) as SyncKind, id = key.slice(i + 1), x = items[kind]?.get(id);
        if (!x || (x as Chat).inc) { clean(s, key); continue; }
        // Thân còn trong kho của máy này: đọc về (đọc xong thì là thay đổi, lượt đẩy sau gửi).
        if (x.stub) { if ((x as Chat).local) read.push(x.id); continue; }
        const v = serial(kind, x);
        if (m.known[key]?.[1] === v.h) { clean(s, key); s.tooBig.delete(key); continue; }
        if (s.tooBig.get(key) === v.h) continue;
        // Câu trả lời đang chảy: đẩy thưa, để máy khác thấy tiến độ mà không gửi lại cả đoạn chat mỗi khung hình. Có
        // tin mới hay lượt vừa bắt đầu thì đẩy ngay: người dùng có thể đóng trang vài giây sau khi gửi.
        const shape = kind === "chat" ? shapeOf(x as Chat) : "";
        const flowing = kind === "chat" && live.current.running.has(Number(id)) && s.shape.get(key) === shape;
        if (flowing && now - (s.lastPush.get(key) ?? 0) < RUN_EVERY) { again = true; wait = RUN_EVERY; continue; }
        s.tooBig.delete(key);
        const base = kind === "chat"
          ? { base: m.base[key]?.upd ?? 0, users: userKeys((x as Chat).msgs), fields: fieldsOf(x), shape } : {};
        parts.push({ key, kind, id, upd, data: v.s, size: v.s.length, ...base });
      }
      if (read.length) void hydrateIds(read);
      const conflicts: string[] = [];
      const queue = batches(parts, BATCH);
      for (let bi = 0; bi < queue.length && ok(s); bi++) {
        const b = queue[bi];
        for (const p of b) if (p.kind === "chat" && p.data) s.sent.set(p.key, hashOf(p.data));
        const r = await send(b, leaving);
        // Proxy phía trước từ chối thân yêu cầu lớn (trang lỗi HTML): tách ra gửi riêng, một mục vẫn lớn quá thì giữ lại ở trình duyệt và báo.
        if (r.status === 413) {
          if (b.length > 1) { queue.splice(bi + 1, 0, ...b.map((p) => [p])); continue; }
          if (b[0].data) s.tooBig.set(b[0].key, hashOf(b[0].data));
          continue;
        }
        if (!r.ok) throw new Error(String(r.status));
        const j = await r.json() as { results: Result[] };
        if (!ok(s)) return;
        j.results.forEach((res, k) => {
          const p = b[k];
          if (!p) return;
          if (p.shape) s.shape.set(p.key, p.shape);
          if (res.ok) {
            if (p.deleted) delete m.gone[p.key];
            else {
              s.lastPush.set(p.key, Date.now());
              // Trong lúc chờ trả lời đã nhận và trộn một bản mới hơn của máy chủ: giữ mốc của bản mới đó.
              if ((m.known[p.key]?.[0] ?? 0) > res.upd) return;
              m.known[p.key] = [res.upd, hashOf(p.data!)];
              // Trong lúc gửi có sửa mới thì mục vẫn chờ đợt sau.
              if (m.dirty[p.key] === p.upd) clean(s, p.key);
              else if (p.users && m.dirty[p.key]) m.base[p.key] = rebase(m.base[p.key], res.upd, p.users, p.fields);
            }
          } else if (res.error === "disk") { again = true; wait = MAX_WAIT; } // Máy chủ tạm thời hết chỗ: giữ nguyên để gửi lại, không coi là quá lớn.
          else if (res.error) { if (p.data) s.tooBig.set(p.key, hashOf(p.data)); else delete m.gone[p.key]; }
          else if (res.conflict) {
            // Đoạn chat đã đổi trên máy chủ từ bản mà phần sửa ở đây dựa vào: lấy về trộn (apply), phần ở đây vẫn chờ
            // đẩy.
            s.lastPush.set(p.key, Date.now());
            conflicts.push(p.key);
          } else {
            // Máy chủ có bản mới hơn: lấy về (mới nhất thắng). Đã bị xóa ở nơi khác thì xóa luôn ở đây.
            delete m.gone[p.key];
            s.lastPush.set(p.key, Date.now());
            if (m.dirty[p.key] === p.upd) m.dirty[p.key] = Math.min(res.upd, p.upd);
            const gone = { kind: p.kind, id: p.id, upd: res.upd, rev: 0, deleted: 1, data: null, wiped: res.wiped };
            if (res.deleted) void apply(s, [gone]);
            else conflicts.push(p.key);
          }
        });
        saveMeta(s);
      }
      if (m.wipe && ok(s)) {
        const r = await send({ wipe: m.wipe });
        if (!r.ok) throw new Error(String(r.status));
        delete m.wipe;
      }
      if (conflicts.length && ok(s)) {
        // apply nhận hoặc trộn bản máy chủ. Trộn xong (base đã đổi) thì đẩy bản trộn ngay; còn kẹt (đang chạy, lấy
        // không được) thì thử lại thưa, không gửi lại liên tục.
        const was = new Map(conflicts.map((k) => [k, m.base[k]?.upd]));
        await fetchKeys(s, conflicts);
        const left = conflicts.filter((k) => m.dirty[k]);
        if (left.length) {
          again = true;
          wait = left.some((k) => m.base[k]?.upd !== was.get(k)) ? PUSH_WAIT : RUN_EVERY;
        }
      }
      s.fails = 0;
      setStatus({ offline: false, at: Date.now() });
    } catch {
      s.fails++;
      again = true;
      wait = Math.min(MAX_WAIT, 5000 * 2 ** Math.min(s.fails, 6));
      if (ok(s)) setStatus({ offline: true });
    } finally {
      s.busy = false;
      saveMeta(s);
      report(s);
      if (ok(s) && (again || Object.keys(s.meta.gone).length || Object.keys(s.meta.dirty).some((k) => !s.tooBig.has(k) && !isStub(k)))) later(s, again ? wait : PUSH_WAIT);
    }
  };
  // Bản rút gọn của máy chủ (nội dung chỉ còn trên máy chủ). Bản rút gọn local KHÔNG tính: thân của nó ở máy này, chưa lên máy chủ thì vẫn là việc còn chờ.
  const isStub = (key: string) => { const id = Number(key.slice(key.indexOf(":") + 1)); const l: (Chat | Project)[] = key.startsWith("chat:") ? live.current.chats : live.current.projects; const x = l.find((c) => c.id === id); return !!x?.stub && !(x as Chat).local; };

  // ---- Bắt đầu theo tài khoản ----
  useEffect(() => {
    const uid = o.uid;
    if (!o.loaded || !uid || userScope() !== uid) return;
    const meta = parseMeta(ls.get("chatSync"));
    // Kho dự phòng bỏ qua khóa cũ (chatload.ts freshDevice): như máy mới, lấy lại hết từ máy chủ, không có gì cần đẩy.
    if (freshDevice(uid)) { meta.cur = 0; meta.dirty = {}; meta.base = {}; }
    fit.current = { chat: new Set(), project: new Set() }; full.current = { chat: false, project: false };
    const s: Sess = {
      on: true, scope: uid, meta, prev: { chat: new Map(), project: new Map() }, fromServer: new WeakSet(),
      timer: null, busy: false, fails: 0, tooBig: new Map(), lastPush: new Map(), pulling: false,
      sent: new Map(), shape: new Map(), due: 0,
    };
    sess.current = s;
    const need: string[] = [], here = new Set<string>();
    const scan = (kind: SyncKind, l: (Chat | Project)[]) => {
      for (const x of l) {
        s.prev[kind].set(x.id, x);
        if ((x as Chat).inc) continue;
        const key = keyOf(kind, x.id);
        here.add(key);
        // Bản rút gọn local: thân ở kho của máy này (đọc dần ở nền, đọc xong thì so như ở đây: xem quét thay đổi bên dưới), không tải lại.
        if (x.stub) { if (!(x as Chat).local) need.push(key); continue; }
        const d = startupDirty(meta, key, serial(kind, x).h, kind === "chat" ? lastTime(x as Chat) : ((x as Project).upd ?? x.id));
        markStart(s, key, x, d);
      }
    };
    scan("chat", live.current.chats); scan("project", live.current.projects);
    // Máy chủ đã có mà bản ở đây không còn (lần ghi trước của trình duyệt thất bại vì hết chỗ): lấy lại.
    for (const key of Object.keys(meta.known)) if (!here.has(key) && !meta.gone[key]) need.push(key);
    const tick = () => { if (!document.hidden && navigator.onLine !== false && ok(s)) void pull(s).then(() => { if (ok(s) && !s.timer) later(s, 0); }); };
    void pull(s).then(() => fetchKeys(s, need)).then(() => { if (ok(s)) later(s, 0); });
    // Có người đang dùng trang này thì hỏi dày: tin gửi ở thiết bị kia hiện ở đây sau vài giây. Bỏ đó lâu thì thưa lại.
    let used = Date.now(), asked = Date.now();
    const use = () => { used = Date.now(); };
    const t = setInterval(() => {
      const now = Date.now();
      if (live.current.running.size) used = now;
      if (now - asked < pollGap(now - used)) return;
      asked = now;
      tick();
    }, TICK);
    for (const k of USE) window.addEventListener(k, use, { passive: true });
    // Thân của bản rút gọn local không còn trong kho: lấy về từ máy chủ.
    const offNeed = onNeedChats((ids) => { if (ok(s)) void fetchKeys(s, ids.map((id) => keyOf("chat", id))); });
    // Trang bị ẩn (đóng thẻ, chuyển ứng dụng): đẩy ngay những gì còn chờ, kể cả đoạn đang trả lời. Không chắc kịp,
    // phần chưa kịp vẫn nằm ở thiết bị và đi ở lần mở sau.
    const away = () => { if (!ok(s)) return; s.lastPush.clear(); void push(s, true); };
    const vis = () => { if (document.hidden) away(); else tick(); };
    window.addEventListener("pagehide", away);
    window.addEventListener("focus", tick); window.addEventListener("online", tick); document.addEventListener("visibilitychange", vis);
    return () => {
      s.on = false; clearInterval(t); offNeed(); for (const k of USE) window.removeEventListener(k, use);
      if (s.timer) clearTimeout(s.timer);
      window.removeEventListener("pagehide", away);
      window.removeEventListener("focus", tick); window.removeEventListener("online", tick); document.removeEventListener("visibilitychange", vis);
      saveMeta(s);
      if (sess.current === s) sess.current = null;
      setStatus({ pending: 0, tooBig: 0, localFull: false, offline: false });
    };
  }, [o.loaded, o.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mục nào đổi (đối tượng khác) mà không phải vừa từ máy chủ về thì chờ đẩy lên. Mục biến mất không suy ra là xóa.
  // Theo dõi kho (trước đây là hiệu ứng theo prop chats / projects của Home): chạy ngay khi danh sách đổi, kể cả khi Home không vẽ lại.
  // apply() đánh dấu fromServer TRƯỚC khi ghi vào kho nên bản vừa từ máy chủ về không bị coi là sửa ở thiết bị này.
  useEffect(() => useChatStore.subscribe((st, pv) => {
    const s = sess.current;
    if (!s || !ok(s) || (st.chats === pv.chats && st.projects === pv.projects)) return;
    let any = false, note = false, soon = false;
    const now = Date.now();
    const scan = (kind: SyncKind, l: (Chat | Project)[]) => {
      const next = new Map<number, object>();
      for (const x of l) {
        next.set(x.id, x);
        if (s.prev[kind].get(x.id) === x || s.fromServer.has(x) || (x as Chat).inc || x.stub) continue;
        const key = keyOf(kind, x.id);
        if (s.meta.gone[key]) continue;
        // Thân vừa đọc từ kho của máy này (thay bản rút gọn local): chưa sửa gì ở trang, so như lúc khởi động (chưa lên / khác bản máy chủ
        // đã xác nhận thì cần đẩy). Coi là vừa sửa thì mở trang là đẩy lại cả 500 đoạn chat.
        if (localBodies.has(x)) {
          const d = startupDirty(s.meta, key, serial(kind, x).h, lastTime(x as Chat));
          markStart(s, key, x, d);
          if (d !== null) any = true;
          continue;
        }
        if (kind === "chat") {
          const was = s.prev.chat.get(x.id) as Chat | undefined, k = s.meta.known[key];
          const b = noteEdit(s.meta.base[key], k, was, x as Chat, () => !was!.stub && serial("chat", was!).h === k[1]);
          if (b) { s.meta.base[key] = b; note = true; }
        }
        s.meta.dirty[key] = now;
        any = true;
        const flowing = kind === "chat" && live.current.running.has(x.id) && s.shape.get(key) === shapeOf(x as Chat);
        if (!flowing) soon = true;
      }
      s.prev[kind] = next;
    };
    if (st.chats !== pv.chats) scan("chat", st.chats);
    if (st.projects !== pv.projects) scan("project", st.projects);
    // Ghi ngay bản đang dựa vào: trang đóng trước khi đẩy thì lần mở sau vẫn biết để trộn đúng. Chỉ khi nó đổi, không
    // phải theo từng mẩu chữ.
    if (note) saveMeta(s);
    // Không đặt lại đồng hồ đang chạy: chữ đang chảy mỗi khung hình không được làm trễ mãi việc đẩy.
    // Đồng hồ đang chờ nhịp đẩy thưa của một câu trả lời khác thì kéo lại cho thay đổi không phải chữ đang chảy.
    if (any && (!s.timer || (soon && s.due > now + PUSH_WAIT))) later(s);
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Câu trả lời vừa xong: đẩy bản cuối ngay, không chờ hết nhịp đẩy thưa của lúc đang chạy.
  useEffect(() => { const s = sess.current; if (s && ok(s) && Object.keys(s.meta.dirty).length) later(s); }, [o.running]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- API cho trang ----
  const api = useRef<ChatSync | null>(null);
  if (!api.current) {
    const save = (kind: SyncKind, name: string, l: (Chat | Project)[]) => {
      const s = sess.current;
      const rows = l.filter((x) => !(x as Chat).inc).map((x) => {
        const v = serial(kind, x), key = keyOf(kind, x.id);
        const onServer = !!s && s.meta.known[key]?.[1] === v.h && !s.meta.dirty[key] && !x.stub;
        return { key, full: v.s, time: kind === "chat" ? lastTime(x as Chat) : ((x as Project).upd ?? x.id), stub: onServer ? stubStr(kind, x) : null };
      });
      const r = saveFit(rows, fit.current[kind], (json) => ls.set(name, json));
      fit.current[kind] = r.stubbed;
      full.current[kind] = !r.ok;
      if (s) report(s); else setStatus({ localFull: full.current.chat || full.current.project });
    };
    api.current = {
      saveChats: (l) => void saveChat(l),
      saveProjects: (l) => save("project", "projects", l),
      forget: (kind, ids) => {
        const s = sess.current;
        if (!s) return;
        if (kind === "chat") forgetChats(ids);
        for (const id of ids) {
          const key = keyOf(kind, id);
          s.meta.gone[key] = Date.now();
          clean(s, key);
          delete s.meta.known[key];
          s.tooBig.delete(key);
        }
        saveMeta(s);
        later(s, 0);
      },
      flush: async (ms = 15_000) => {
        const s = sess.current;
        if (!s || !ok(s)) return 0;
        const end = Date.now() + ms, sent = new Set<string>();
        // Đọc hết thân còn trong kho trước: đoạn chat chưa lên máy chủ mà chưa được đọc (bản rút gọn local) chỉ được nhận ra khi đọc thân.
        await withDeadline(hydrateAll(true), Math.max(0, Math.min(ms / 2, end - Date.now())));
        if (!ok(s)) return 0;
        // Mục còn chờ: chưa đẩy được, hoặc đã xóa mà lệnh xóa chưa tới. Đoạn chat đang chạy đã đẩy ít nhất một lần trong lượt này thì
        // tính là đã lên (phần còn lại do máy chủ chạy tiếp, đăng nhập lại thì trang nối vào lượt đó).
        const left = () => Object.keys(s.meta.gone).length + Object.keys(s.meta.dirty).filter((k) => !isStub(k) && !(sent.has(k) && live.current.running.has(Number(k.slice(k.indexOf(":") + 1))))).length;
        while (ok(s) && Date.now() < end) {
          if (s.busy) { await withDeadline(new Promise<void>((r) => setTimeout(r, 150)), end - Date.now()); continue; }
          if (s.timer) { clearTimeout(s.timer); s.timer = null; }
          // Bỏ nhịp đẩy thưa của đoạn chat đang chạy: lần này gửi bản mới nhất ngay.
          s.lastPush.clear();
          // push gồm nhiều lần fetch không có hạn giờ: một yêu cầu đứng sẽ treo cả flush. Chỉ chờ push trong hạn còn lại; hết giờ thì
          // thôi (push vẫn chạy nốt ở nền), left() còn mục chờ nên trả về khác 0 — nơi gọi sẽ không xóa phần chưa đồng bộ.
          const r = await withDeadline(push(s), end - Date.now());
          for (const k of s.lastPush.keys()) sent.add(k);
          if (r === TIMED_OUT) break;
          if (!left()) return 0;
          // Mất mạng, máy chủ lỗi, hoặc chỉ còn mục quá lớn (không bao giờ lên được): thôi chờ.
          if (s.fails || (Object.keys(s.meta.dirty).every((k) => s.tooBig.has(k) || isStub(k)) && !Object.keys(s.meta.gone).length)) break;
          await withDeadline(new Promise<void>((r) => setTimeout(r, 300)), end - Date.now());
        }
        return left();
      },
      wipeAll: (chats, projects) => {
        const s = sess.current;
        if (!s) return;
        const now = Date.now();
        s.meta.known = {}; s.meta.dirty = {}; s.meta.base = {}; s.tooBig.clear();
        for (const id of chats) s.meta.gone[keyOf("chat", id)] = now;
        for (const id of projects) s.meta.gone[keyOf("project", id)] = now;
        s.meta.wipe = now;
        saveMeta(s);
        later(s, 0);
      },
    };
  }
  return api.current;
}
