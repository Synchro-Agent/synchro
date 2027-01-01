"use client";
// Lựa chọn hiển thị và giọng đọc đi theo tài khoản (danh sách ở shared/accountprefs.ts). Bản trong trình duyệt vẫn được
// đọc trước: mở trang không chờ mạng, không nháy màu, mất mạng vẫn đổi được và gửi sau.
// - Mỗi tài khoản có một sổ trên máy (u:<uid>:prefSync). known: giá trị máy chủ và máy này cùng có ở lần gần nhất;
//   dirty: lúc đổi của những khóa chưa gửi được, 0 là lựa chọn có sẵn từ trước khi có đồng bộ.
// - Giá trị khác known mà không có trong dirty cũng là một lần đổi: một tab còn chạy bản cũ của app ghi thẳng như vậy.
// - Hai nơi cùng đổi: lần đổi sau cùng thắng, máy chủ phân xử (server/userprefs.ts).
// - Màu và ngôn ngữ nằm ở khóa chung của trình duyệt vì trang phải đọc được chúng trước khi biết ai đang đăng nhập.
//   prefOwner ghi khóa chung đang là của ai; người đó rời đi thì cất vào ngăn riêng (u:<uid>:p:…) rồi trả về mặc định.
import { isPrefKey, PREF_KEYS, prefOk, type PrefSnap, type PrefWrite } from "../shared/accountprefs";
import { dropPref, onPrefWrite } from "./store";
import { scopedFor, userScope } from "./userscope";

type Meta = { t: number; known: Record<string, string>; dirty: Record<string, number> };
const OWNER = "prefOwner", NOBODY = "-", AUTO = "uilangAuto";
const SHARED = ["theme", "uilang"] as const;
const isShared = (k: string) => k === "theme" || k === "uilang";
const PUSH_WAIT = 600, PULL_GAP = 15_000, RETRY = 30_000, RETRY_MAX = 600_000, HANG = 20_000;

// Trình duyệt chặn bộ nhớ (chế độ riêng tư chặt): app vẫn chạy, lựa chọn chỉ giữ trong tab này.
let warned = false;
function safe<T>(f: () => T, d: T): T {
  try { return f(); } catch (e) {
    if (!warned) { warned = true; console.warn("[prefs] không dùng được bộ nhớ trình duyệt", e); }
    return d;
  }
}
const get = (k: string) => safe(() => localStorage.getItem(k), null);
const put = (k: string, v: string | null) => safe(() => {
  if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v);
}, undefined);
const own = (uid: string, k: string) => `u:${uid}:p:${k}`;

/** undefined khi chữ đã lưu không phải JSON (bản cũ ghi khác dạng, bị cắt giữa chừng): coi như chưa có. */
const parse = (v: string): unknown => { try { return JSON.parse(v); } catch { return undefined; } };

const valid = (k: string, v: string) => prefOk(k, parse(v));
const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const DAY = 86_400_000;
/** Sổ trên máy có thể hỏng (hết chỗ, tiện ích khác sửa): chỉ lấy những mục đọc được, phần còn lại hỏi lại máy chủ. */
function load(uid: string): Meta {
  const m = parse(get(scopedFor(uid, "prefSync")) ?? "null"), out: Meta = { t: 0, known: {}, dirty: {} };
  if (!isMap(m)) return out;
  // Mốc ở tương lai thì mọi bản sau này của máy chủ đều bị coi là cũ.
  if (typeof m.t === "number" && m.t < Date.now() + DAY) out.t = m.t;
  for (const [k, v] of Object.entries(isMap(m.known) ? m.known : {})) {
    if (typeof v === "string" && valid(k, v)) out.known[k] = v;
  }
  for (const [k, v] of Object.entries(isMap(m.dirty) ? m.dirty : {})) {
    if (isPrefKey(k) && typeof v === "number") out.dirty[k] = v;
  }
  return out;
}
const save = (uid: string, m: Meta) => put(scopedFor(uid, "prefSync"), JSON.stringify(m));

// ---- sáng tối: trang chat và Levitate cùng nghe
const themeSubs = new Set<() => void>();
/** Màu vừa đổi từ bên ngoài (máy khác, tab khác, đổi tài khoản): nơi đang vẽ đọc lại khóa "theme". */
export const onTheme = (f: () => void) => { themeSubs.add(f); return () => { themeSubs.delete(f); }; };
/** Người dùng chọn sáng, tối hay tự động ở trang này. */
export function saveTheme(t: string) {
  const uid = userScope();
  if (uid === "anon" || get(OWNER) === uid) put("theme", t); else put(own(uid, "theme"), JSON.stringify(t));
  touch("theme");
}

// ---- khóa chung của trình duyệt (dạng JSON; null: chưa ai chọn)
function sharedGet(k: string): string | null {
  if (k === "theme") { const t = get("theme"); return t === null ? null : JSON.stringify(t); }
  const v = get("p:uilang"), auto = get(AUTO);
  if (v !== null && v === auto) return null;
  // Khác bản máy đoán là đã có người chọn: bỏ dấu, kẻo lần chọn lại đúng ngôn ngữ kia bị coi là đoán.
  if (v !== null && auto !== null) put(AUTO, null);
  return v;
}
function sharedSet(k: string, v: string | null) {
  if (k === "theme") put("theme", v === null ? null : JSON.parse(v) as string);
  else if (v !== null) { put("p:uilang", v); put(AUTO, null); }
  else {
    const d = JSON.stringify(document.documentElement.dataset.lang0 === "en" ? "en" : "vi");
    put("p:uilang", d); put(AUTO, d);
  }
}
const show = (k: string) => { if (k === "theme") themeSubs.forEach((f) => f()); else dropPref(k); };

const inShared = (uid: string, k: string) => isShared(k) && get(OWNER) === uid;
const local = (uid: string, k: string) => (inShared(uid, k) ? sharedGet(k) : get(own(uid, k)));
function setLocal(uid: string, k: string, v: string) {
  if (inShared(uid, k)) sharedSet(k, v); else put(own(uid, k), v);
  if (uid === userScope()) show(k);
}
const stash = (uid: string) => {
  for (const k of SHARED) { const v = sharedGet(k); if (v !== null) put(own(uid, k), v); }
};
/** Chuyển khóa chung sang tài khoản uid: cất của người trước, lấy ra của người này. */
function own2shared(uid: string) {
  const owner = get(OWNER);
  if (owner === uid) return;
  if (owner && owner !== NOBODY) stash(owner);
  // Lần đầu có đồng bộ: tới lúc này mọi tài khoản trên máy vẫn thấy chung một màu và ngôn ngữ, nên ai cũng giữ bản đó.
  if (owner === null) {
    const ids = new Set(safe(() => Object.keys(localStorage), []).map((x) => /^u:([^:]+):/.exec(x)?.[1]));
    for (const id of ids) if (id && id !== "anon" && id !== uid && !get(scopedFor(id, "prefSync"))) stash(id);
  }
  // Tài khoản mới tinh trên máy này: nhận ngôn ngữ vừa chọn ở màn đăng nhập, không nhận gì của người đang giữ khóa.
  const fresh = !owner || owner === NOBODY;
  for (const k of SHARED) {
    const mine = get(own(uid, k));
    if (mine !== null && valid(k, mine)) sharedSet(k, mine); else if (!fresh) sharedSet(k, null);
  }
  put(OWNER, uid);
  for (const k of SHARED) show(k);
}

/** Ghi vào sổ những gì đã đổi trên máy mà sổ chưa biết. */
function scan(uid: string, m: Meta) {
  for (const k of PREF_KEYS) {
    const v = local(uid, k);
    if (v === null) {
      // Không còn trên máy ("Xóa dữ liệu trên thiết bị này") thì không phải là người dùng bỏ chọn: lấy lại bản đã biết.
      delete m.dirty[k];
      if (m.known[k] !== undefined) setLocal(uid, k, m.known[k]);
    } else if (!valid(k, v)) delete m.dirty[k];
    else if (m.dirty[k] === undefined && v !== m.known[k]) m.dirty[k] = m.known[k] === undefined ? 0 : Date.now();
  }
}

/** Nhận bản của máy chủ. sent: các khóa vừa gửi kèm lúc đổi, để lần bấm trong lúc chờ trả lời không bị coi là đã
 *  gửi. */
function apply(s: PrefSnap, sent: Record<string, number> = {}) {
  const uid = s.uid, m = load(uid);
  if (s.t < m.t) return;
  m.t = s.t;
  scan(uid, m);
  for (const k of PREF_KEYS) {
    const done = k in sent && m.dirty[k] === sent[k];
    if (done) delete m.dirty[k];
    const v = k in s.items && prefOk(k, s.items[k]) ? JSON.stringify(s.items[k]) : null;
    if (v === null) {
      const cur = local(uid, k);
      // Gửi rồi mà máy chủ không giữ (bản cũ hơn chưa biết khóa này): thôi, chờ lần đổi sau. Chưa gửi mà máy chủ không
      // còn (khôi phục bản sao lưu cũ): đưa lên lại như lựa chọn có sẵn.
      if (done && cur !== null) m.known[k] = cur;
      else if (!done && m.known[k] !== undefined) { delete m.known[k]; m.dirty[k] ??= 0; }
      continue;
    }
    if (m.dirty[k] > 0) continue;
    delete m.dirty[k];
    m.known[k] = v;
    if (local(uid, k) !== v) setLocal(uid, k, v);
  }
  save(uid, m);
}

let timer: ReturnType<typeof setTimeout> | undefined, busy = false, wait = RETRY, pulled = 0;
const later = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => void sync(true), ms); };

/** Gửi phần chưa gửi; không có gì để gửi thì hỏi máy chủ bản mới nhất (pull). now: đang rời đi, không chờ lần gửi
 *  trước xong được; máy chủ xét theo lúc đổi nên hai lần gửi chồng nhau không đè lên nhau. */
async function sync(pull: boolean, now = false) {
  const uid = userScope();
  if (uid === "anon") return;
  if (busy && !now) { later(PUSH_WAIT); return; }
  const m = load(uid), sent: Record<string, number> = {}, items: Record<string, PrefWrite> = {};
  scan(uid, m);
  save(uid, m);
  for (const [k, at] of Object.entries(m.dirty)) {
    const v = local(uid, k);
    if (v === null || !isPrefKey(k)) continue;
    sent[k] = at;
    items[k] = { v: JSON.parse(v), age: at ? Math.max(0, Date.now() - at) : null };
  }
  const push = Object.keys(items).length > 0;
  if (!push && !pull) return;
  clearTimeout(timer);
  busy = true;
  pulled = Date.now();
  try {
    // keepalive: đổi xong đóng tab ngay thì yêu cầu vẫn tới nơi.
    // Có hạn chờ: một yêu cầu treo mà cứ bị coi là đang gửi thì thẻ này không đồng bộ gì nữa.
    const r = await fetch("/api/prefs", { signal: AbortSignal.timeout(HANG), ...(push ? { method: "POST",
      keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ uid, items }) }
      : { cache: "no-store" as const }) });
    if (r.ok) {
      const s = await r.json() as PrefSnap;
      if (s.uid === uid) apply(s, sent);
      wait = RETRY;
    } else if (r.status !== 401 && r.status !== 409) throw new Error(String(r.status));
    // 401, 409: phiên đã hết hoặc trình duyệt đã sang tài khoản khác. Phần chưa gửi nằm trong sổ của đúng người này.
  } catch (e) {
    console.warn("[prefs] chưa gửi được, sẽ thử lại:", (e as Error).message);
    if (push && uid === userScope()) { later(wait); wait = Math.min(wait * 2, RETRY_MAX); }
  } finally { busy = false; }
}

/** Người dùng vừa đổi khóa k (giá trị đã ghi trên máy). */
function touch(k: string) {
  if (!isPrefKey(k)) return;
  // Bấm đúng ngôn ngữ máy tự đoán cũng là chọn.
  if (k === "uilang") put(AUTO, null);
  const uid = userScope();
  if (uid === "anon") return;
  const m = load(uid);
  if (m.dirty[k] === undefined && local(uid, k) === m.known[k]) return;
  m.dirty[k] = Date.now();
  save(uid, m);
  later(PUSH_WAIT);
}

let started = false;
function start() {
  if (started) return;
  started = true;
  onPrefWrite(touch);
  const back = () => { if (!document.hidden && Date.now() - pulled > PULL_GAP) void sync(true); };
  window.addEventListener("focus", back);
  document.addEventListener("visibilitychange", back);
  window.addEventListener("online", () => void sync(true));
  window.addEventListener("pagehide", () => void sync(false, true));
  // Tab khác của cùng trình duyệt vừa đổi.
  window.addEventListener("storage", (e) => {
    const uid = userScope(), mine = own(uid, "");
    if (!e.key || uid === "anon") return;
    const shared = e.key === "theme" ? "theme" : e.key === "p:uilang" ? "uilang" : "";
    if (shared) { if (get(OWNER) === uid) show(shared); return; }
    const k = e.key.startsWith(mine) ? e.key.slice(mine.length) : "";
    if (isPrefKey(k)) dropPref(k);
  });
}

/** Vào tài khoản uid (gọi sau setUserScope). snap: bản máy chủ dựng kèm trang; không có thì tự hỏi. */
export function enterPrefs(uid: string, snap?: PrefSnap | null) {
  start();
  own2shared(uid);
  if (snap?.uid === uid) { apply(snap); pulled = Date.now(); }
  void sync(!snap, true); // lần gửi nốt của người trước có thể chưa xong, không chờ nó
}

/** Đăng xuất (gọi TRƯỚC khi đổi vùng lưu và trước khi xóa phiên): gửi nốt, rồi trả màu và ngôn ngữ về mặc định. */
export function leavePrefs() {
  const uid = userScope();
  if (uid === "anon") return;
  // Không còn sổ: tài khoản vừa bị xóa cùng mọi dữ liệu trên máy, không ghi lại gì của nó.
  const kept = get(scopedFor(uid, "prefSync")) !== null;
  if (kept) void sync(false, true);
  clearTimeout(timer);
  if (get(OWNER) !== uid) return;
  if (kept) stash(uid);
  put(OWNER, NOBODY);
  for (const k of SHARED) { sharedSet(k, null); show(k); }
}

/** Gửi phần chưa gửi ngay (hộp đăng xuất, đăng nhập lại sau khi phiên hết hạn). */
export const flushPrefs = () => sync(false, true);
