// Lõi kho đoạn chat trong IndexedDB (blueprint B4): hàm thuần, không đụng DOM hay IndexedDB, kiểm thử không cần trình duyệt
// (tests/api/chatidb.test.mjs). Kho thật và bản dự phòng localStorage ở ui/chatidb.ts.
// Mỗi đoạn chat là một bản ghi thân (chuỗi serialChat) kèm một dòng chỉ mục nhỏ: thanh bên chỉ đọc chỉ mục, thân đọc khi mở.
import type { Chat } from "./store";
import { mergeChats, renewTurns, userKeys, withoutTurns, type MergeChat } from "../shared/chatmerge";
import { hashOf, lastTime, serialChat } from "./chatsynccore";

/** Tên cơ sở dữ liệu IndexedDB của một tài khoản (đăng xuất kèm xóa thiết bị thì xóa đúng cơ sở này, userscope.ts). */
export const DB_PREFIX = "synchro-chats:";
export const dbName = (uid: string) => DB_PREFIX + uid;
/** Khóa localStorage cũ u:<uid>:chats giữ thêm 7 ngày sau lần chuyển đầu (bản cũ của app ở tab khác vẫn đọc được), rồi xóa. */
export const LEGACY_KEEP = 7 * 86_400_000;

/**
 * Dòng chỉ mục: đủ để vẽ thanh bên, lọc theo thẻ / dự án / studio mà không đọc thân.
 * upd: mốc sửa (tin mới nhất); run: mã lượt chạy của tin cuối (câu trả lời chưa nhận xong, phải đọc thân trước để nối lại lượt chạy);
 * srv: thân KHÔNG có ở máy này (bị rút gọn khi hết chỗ, nội dung chỉ còn trên máy chủ).
 */
export type IdxRow = {
  id: number; title: string; upd: number; pinned?: boolean; project?: number; tags?: string[]; studio?: Chat["studio"];
  named?: boolean; archived?: boolean; run?: string; srv?: boolean;
  /** Dấu của lần ghi thân gần nhất (ngẫu nhiên): khác dấu trang này biết nghĩa là thẻ khác của trình duyệt đã ghi đè
   * từ lúc đó. */
  ver?: string;
  /** Tin người dùng đã bị bỏ khỏi đoạn chat ở máy này (sửa lại tin, thử lại từ tin trước): khóa → lúc bỏ. Thẻ chưa thấy
   * lần sửa vẫn còn tin cũ; nó ghi sau thì tin cũ không được quay lại. */
  cut?: Record<string, number>;
};

/** Tin người dùng của bản trước (khóa keys) mà bản now không còn: người viết now đã bỏ chúng. */
export function cutSince(keys: readonly string[] | undefined, now: Chat): string[] {
  if (!keys?.length) return [];
  const left = new Set(userKeys(now.msgs));
  return keys.filter((k) => !left.has(k));
}

// Khóa của lượt cuối (tin người dùng mở đầu lượt; tin nhắn thêm giữa lượt không mở lượt mới).
const lastTurn = (c: Chat) => userKeys(c.msgs.filter((m) => !m.steer)).at(-1);
// Bỏ các lượt keys khỏi đoạn chat. Bản tóm tắt nói về N tin đầu: một tin trong số đó mất đi thì nó không còn đúng.
function strip(c: Chat, keys: readonly string[]): Chat {
  if (!keys.length) return c;
  const msgs = withoutTurns(c.msgs, new Set(keys));
  const holds = c.compact && c.msgs.slice(0, c.compact.upto).every((m, i) => m === msgs[i]);
  return { ...c, msgs, compact: holds ? c.compact : undefined };
}

/**
 * Các lượt trong s mà máy này đã bỏ từ trước (cut của dòng chỉ mục): người viết s chưa thấy lần bỏ đó. Lượt có tin
 * người dùng nhắn thêm sau lúc bỏ thì giữ: đó là chữ vừa gõ, không phải bản cũ còn sót.
 */
export function staleTurns(s: string, cut: IdxRow["cut"]): string[] {
  if (!cut) return [];
  const newest = new Map<string, number>();
  let key = "";
  for (const m of (JSON.parse(s) as Chat).msgs) {
    if (m.role !== "user") continue;
    if (!m.steer || !key) key = userKeys([m])[0];
    newest.set(key, Math.max(newest.get(key) ?? 0, m.time ?? 0));
  }
  return [...newest].filter(([k, time]) => k in cut && time <= cut[k]).map(([k]) => k);
}
/**
 * Lượt máy này đã bỏ mà trang viết s cho chạy lại sau lúc bỏ thì thành lượt mới (renewTurns). keep: khóa thôi tính là
 * đã bỏ (hoàn tác). live: lượt cuối còn đang chạy, để yên tới khi chạy xong. old: khóa cũ của các lượt vừa đổi.
 */
export function renewCut(s: string, cut: IdxRow["cut"], keep: readonly string[] = [], live = false) {
  if (!cut) return { s, old: [] };
  const c = JSON.parse(s) as Chat, skip = new Set([...keep, live ? lastTurn(c) : undefined]);
  const msgs = renewTurns(c.msgs, Object.fromEntries(Object.entries(cut).filter(([k]) => !skip.has(k))));
  if (msgs === c.msgs) return { s, old: [] };
  const next = { ...c, msgs: [...msgs] };
  return { s: serialChat(next), old: cutSince(userKeys(c.msgs), next) };
}
// Tin k bị bỏ lúc nào: lúc nhắn tin đầu tiên sau nó còn trong c, vì sửa tin là bỏ tin cũ ngay khi gửi tin mới. Lần lưu
// đến muộn hơn vài trăm ms (máy bận thì lâu hơn), mà thẻ kia có thể đã cho chạy lại tin đó trong khoảng ấy.
const cutTime = (c: Chat, k: string, now: number) =>
  Math.min(now, ...c.msgs.map((m) => (m.role === "user" && !m.steer && m.time! > Number(k) ? m.time! : now)));
/** Danh sách tin đã bỏ sau khi ghi thân s: thêm tin vừa bỏ (more), quên tin đã quay lại (hoàn tác), trừ lượt đang chạy
 * dở (rescue để yên nó, chạy xong mới bỏ). Giữ 40 tin gần nhất: chỉ cần cho thẻ chưa kịp đồng bộ. */
export function cutAfter(old: IdxRow["cut"], more: readonly string[], s: string, live: boolean, now = Date.now()) {
  if (!old && !more.length) return undefined;
  const c = JSON.parse(s) as Chat, here = new Set(userKeys(c.msgs));
  const flowing = live ? lastTurn(c) : undefined;
  if (flowing) here.delete(flowing);
  const all = { ...Object.fromEntries(more.map((k) => [k, cutTime(c, k, now)])), ...old };
  const left = Object.entries(all).filter(([k]) => !here.has(k)).sort((a, b) => a[1] - b[1]).slice(-40);
  return left.length ? Object.fromEntries(left) : undefined;
}

/**
 * Trang sắp ghi bản s đè lên bản stored mà thẻ khác vừa ghi. Bản stored có tin người dùng mà s không có thì trả bản
 * gộp (thẻ kia có thể đã đóng trước khi đẩy lên máy chủ, đây là nơi duy nhất còn tin đó); null: ghi s như thường.
 * live: câu trả lời cuối của s đang chạy.
 * cut: tin người viết s đã bỏ (sửa lại tin, thử lại từ tin trước); otherCut: tin người viết stored đã bỏ. Bên kia còn
 * giữ những tin đó không có nghĩa là cần cứu (nó chỉ chưa thấy lần sửa), nên không bao giờ đưa chúng trở lại: không
 * mất tin, cũng không làm tin đã sửa sống lại. Lượt đang chạy của s thì để yên tới khi chạy xong: trang đang ghi chữ
 * vào nó.
 */
export function rescue(
  s: string, stored: string, live = false, cut: readonly string[] = [], otherCut: readonly string[] = [],
): string | null {
  try {
    const a = JSON.parse(s) as Chat, b = JSON.parse(stored) as Chat;
    if (!Array.isArray(a.msgs) || !Array.isArray(b.msgs)) return null;
    const flowing = live ? lastTurn(a) : undefined;
    const mine = strip(a, otherCut.filter((k) => k !== flowing)), other = strip(b, cut);
    const have = new Set(userKeys(mine.msgs));
    if (mine.msgs.length === a.msgs.length && !userKeys(other.msgs).some((k) => !have.has(k))) return null;
    const both = mergeChats(mine as MergeChat, other as MergeChat, { users: [], cut: [] }, { live });
    return both && serialChat(both);
  } catch { return null; } // bản trong kho hỏng: không có gì để cứu, ghi bản của trang
}

/** Dòng chỉ mục của một đoạn chat. Các trường dựng theo thứ tự cố định nên JSON.stringify dùng để so được (idxKey). */
export function idxOf(c: Chat): IdxRow {
  const r: IdxRow = { id: c.id, title: typeof c.title === "string" ? c.title : "", upd: lastTime(c) };
  if (c.pinned) r.pinned = true;
  if (typeof c.project === "number") r.project = c.project;
  if (Array.isArray(c.tags) && c.tags.length) r.tags = [...c.tags];
  if (c.studio) r.studio = c.studio;
  if (c.named) r.named = true;
  if (c.archived) r.archived = true;
  const last = c.msgs?.[c.msgs.length - 1];
  if (last && last.role === "ai" && last.run) r.run = last.run;
  if (c.stub && !c.local) r.srv = true;
  return r;
}
export const idxKey = (r: IdxRow) => JSON.stringify(r);

/** Bản rút gọn dựng từ dòng chỉ mục (thanh bên hiện ngay, thân đọc sau). local: thân có trong IndexedDB; srv thì thân chỉ còn trên máy chủ. */
export function stubOfRow(r: IdxRow): Chat {
  const c: Chat = { id: r.id, title: r.title, msgs: [], stub: true, upd: r.upd };
  if (!r.srv) c.local = true;
  if (r.pinned) c.pinned = true;
  if (typeof r.project === "number") c.project = r.project;
  if (r.tags?.length) c.tags = [...r.tags];
  if (r.studio) c.studio = r.studio;
  if (r.named) c.named = true;
  if (r.archived) c.archived = true;
  return c;
}

/**
 * Thân vừa đọc từ kho, nhưng trong lúc chờ người dùng đã sửa bản rút gọn (đổi tên, ghim, gắn thẻ, chuyển dự án): áp các trường đó lên thân.
 * Không bao giờ chép upd / local / stub sang thân (serialChat trải ...c: thêm trường là đổi dấu nội dung, đoạn chat bị coi là đã sửa).
 */
export function withIdx(body: Chat, stub: Chat): Chat {
  const out: Chat = { ...body, title: stub.title };
  for (const k of ["pinned", "project", "tags", "studio", "named", "archived"] as const) {
    if (stub[k] === undefined) delete out[k];
    else (out as Record<string, unknown>)[k] = stub[k];
  }
  delete out.upd; delete out.local; delete out.stub;
  return out;
}

/**
 * Lần lưu chỉ ghi chỉ mục của bản rút gọn local (đổi tên, ghim, thẻ, dự án lúc thân chưa đọc về): áp cùng các trường đó lên thân đang lưu, trong
 * cùng giao dịch, để thân trong kho không bao giờ cũ hơn chỉ mục. Không thì tải lại trang trước khi thân về là mất sửa: bản rút gọn dựng lại từ
 * chỉ mục là "chưa sửa", thân cũ thay thẳng vào chỗ. Trả null khi thân hỏng hoặc không đổi gì (không ghi).
 */
export function patchBody(s: string, r: IdxRow): string | null {
  let c: Chat;
  try { c = JSON.parse(s) as Chat; } catch { return null; }
  if (!c || typeof c !== "object" || c.id !== r.id || !Array.isArray(c.msgs)) return null;
  const out = serialChat(withIdx(c, stubOfRow(r)));
  return out === s ? null : out;
}

/** Bản đã lưu lần trước để so (chỉ đoạn chat không ẩn danh: ẩn danh không bao giờ được lưu). */
export const snapshot = (list: readonly Chat[]) => new Map(list.filter((c) => !c.inc).map((c) => [c.id, c] as const));

/**
 * Chỉ ghi phần đã đổi (so theo đối tượng: state React không sửa tại chỗ, đoạn chat đổi là đối tượng mới).
 * - put: đoạn chat đầy đủ mới / đã đổi → ghi thân + chỉ mục.
 * - idx: bản rút gọn đổi tên / ghim / thẻ… → chỉ ghi chỉ mục (không bao giờ ghi thân rỗng của bản rút gọn đè lên thân thật).
 * - drop: đoạn chat trong bộ nhớ thành bản rút gọn chỉ có trên máy chủ → bỏ thân ở máy này, giữ chỉ mục (srv).
 * - del: có ở lần trước mà nay không còn → xóa. Danh sách rỗng trong khi lần trước còn mục thì KHÔNG suy ra là xóa hết (trang chưa nạp xong,
 *   đổi tài khoản giữa chừng): chỉ xóa mục mà explicit(id) xác nhận là người dùng đã xóa (chatsync: meta.gone). guarded = đã chặn.
 */
export function diffSave(prev: ReadonlyMap<number, Chat>, list: readonly Chat[], explicit: (id: number) => boolean = () => false) {
  const put: Chat[] = [], idx: IdxRow[] = [], drop: number[] = [], del: number[] = [];
  const seen = new Set<number>();
  for (const c of list) {
    if (c.inc) continue;
    seen.add(c.id);
    const old = prev.get(c.id);
    if (old === c) continue;
    if (!c.stub) { put.push(c); continue; }
    const r = idxOf(c);
    // Bản rút gọn của máy chủ không có tin, mốc sửa của nó rơi về id: giữ mốc sửa thật của bản trước (đầy đủ hoặc rút gọn), không bao giờ lùi.
    if (old) r.upd = Math.max(r.upd, lastTime(old));
    if (!old || idxKey(idxOf(old)) !== idxKey(r)) idx.push(r);
    if (old && r.srv && !(old.stub && !old.local)) drop.push(c.id);
  }
  let guarded = false;
  const gone = [...prev.keys()].filter((id) => !seen.has(id));
  if (!seen.size && gone.length) {
    guarded = true;
    for (const id of gone) if (explicit(id)) del.push(id);
  } else del.push(...gone);
  return { put, idx, drop, del, guarded };
}

/** Một bước FNV-1a 32 bit trên s[a, b) (như hashOf ở chatsynccore.ts), để băm chuỗi dài từng đoạn mà kết quả vẫn như băm một lần. */
export function fnv(h: number, s: string, a: number, b: number) {
  for (let i = a; i < b; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h;
}
const FNV0 = 0x811c9dc5;
const sigOf = (len: number, h: number) => `${len}:${(h >>> 0).toString(36)}`;
/**
 * Dấu của khóa localStorage cũ: độ dài + băm CẢ chuỗi (sửa một đoạn giữa danh sách mà độ dài không đổi vẫn đổi dấu). Không JSON.parse.
 * Ở luồng chính dùng legacySigAsync (cùng kết quả, nhường luồng giữa các đoạn) để khóa vài MB không thành một tác vụ dài.
 */
export const legacySig = (s: string) => sigOf(s.length, fnv(FNV0, s, 0, s.length));
export async function legacySigAsync(s: string, pause: () => Promise<void>, chunk = 1 << 19) {
  let h = FNV0;
  for (let i = 0; i < s.length; i += chunk) {
    if (i) await pause();
    h = fnv(h, s, i, Math.min(s.length, i + chunk));
  }
  return sigOf(s.length, h);
}
/** Đã đủ 7 ngày từ lần chuyển đầu: xóa khóa cũ. at = 0 (chưa chuyển) thì không bao giờ. */
export const dropLegacyDue = (at: number, now: number) => at > 0 && now - at >= LEGACY_KEEP;

/** Thanh bên xếp đoạn mới nhất lên đầu (id giảm dần), như thứ tự trộn ở chatsync.ts. */
export const sortIdx = (rows: readonly IdxRow[]) => [...rows].sort((a, b) => b.id - a.id);

/**
 * Một đoạn chat từ khóa cũ, sẵn để ghi: s = chuỗi thân (null: bản rút gọn cũ, chỉ ghi chỉ mục với srv).
 * mark = dấu của dòng này ở khóa cũ, "<băm nội dung>|<băm các trường thanh bên>": lần nhập sau so với dấu đã nhập (StoreMeta.rows)
 * để chỉ nhập lại đúng đoạn đã đổi ở khóa cũ, và biết thay đổi đó có đụng tên / ghim / thẻ… hay chỉ là nội dung.
 */
export type ImportRow = { id: number; s: string | null; idx: IdxRow; mark: string };
/** Các trường thanh bên sửa được mà không đổi mốc sửa (đổi tên, ghim, dự án, thẻ, studio). */
const fieldsKey = (r: IdxRow) => JSON.stringify([r.title, !!r.pinned, r.project ?? null, r.tags ?? [], r.studio ?? null, !!r.named]);
export function legacyRow(x: unknown): ImportRow | null {
  if (!x || typeof x !== "object") return null;
  const c = x as Chat;
  if (typeof c.id !== "number" || !Number.isFinite(c.id) || c.inc || !Array.isArray(c.msgs)) return null;
  const { upd: _u, local: _l, ...body } = c;
  const idx = idxOf(body);
  if (c.stub) {
    // Bản rút gọn cũ không có tin: mốc sửa lấy upd nếu bản lưu có (LsStore ghi kèm), không thì rơi về id.
    if (typeof c.upd === "number" && Number.isFinite(c.upd)) idx.upd = Math.max(idx.upd, c.upd);
    return { id: c.id, s: null, idx, mark: `${hashOf(idxKey(idx))}|${hashOf(fieldsKey(idx))}` };
  }
  const s = serialChat(body);
  return { id: c.id, s, idx, mark: `${hashOf(s)}|${hashOf(fieldsKey(idx))}` };
}
export const legacyRows = (list: unknown): ImportRow[] => (Array.isArray(list) ? list.map(legacyRow).filter((r): r is ImportRow => r !== null) : []);

/**
 * Nhập lại khóa cũ (bản app cũ ở tab khác vừa ghi, kho dự phòng localStorage của một phiên không mở được IndexedDB, kiểm thử gieo dữ liệu):
 * chỉ thêm / đè, không bao giờ xóa. Trả dòng cần ghi, hoặc null (giữ bản trong kho). have: chỉ mục trong kho; base: dấu lần nhập trước.
 * - Kho chưa có: nhập.
 * - Dòng không đổi so với lần nhập trước: bỏ qua. Kho là bản đang dùng; nhập lại sẽ xóa mất các sửa chỉ chỉ mục (đổi tên, ghim…) làm ở app mới.
 * - Bản rút gọn cũ không bao giờ đè thứ đã có. Bản cũ có tin cũ hơn kho: bỏ qua.
 * - Cùng mốc sửa: chỉ nhập khi biết chắc khóa cũ đã đổi tên / ghim / thẻ (có dấu lần trước và dấu trường thanh bên khác); không có dấu lần trước
 *   thì không phân biệt được bản cũ với bản đã đổi, giữ kho.
 * - Nhập nội dung mà các trường thanh bên ở khóa cũ không đổi so với lần trước: giữ tên / ghim / thẻ… của kho (sửa ở app mới), áp lên thân.
 */
export function legacyMerge(row: ImportRow, have: IdxRow | undefined, base: string | undefined): ImportRow | null {
  if (!have) return row;
  if (base === row.mark || row.s === null || row.idx.upd < have.upd) return null;
  if (row.idx.upd === have.upd && base === undefined) return null;
  // Trường thanh bên ở khóa cũ đổi so với lần nhập trước (đổi tên ở tab cũ), hoặc không có lần trước để so: nhập nguyên dòng.
  if (base === undefined || base.split("|")[1] !== row.mark.split("|")[1]) return row;
  let body: Chat;
  try { body = JSON.parse(row.s) as Chat; } catch { return null; }
  const merged = withIdx(body, stubOfRow(have));
  const s = serialChat(merged);
  return { id: row.id, s, idx: idxOf(merged), mark: row.mark };
}

/** Kế hoạch ghi của diffSave thành lệnh ghi cho kho (thân là chuỗi serialChat, đúng dấu nội dung của chatsync). */
export function toWrite(d: ReturnType<typeof diffSave>) {
  return { put: d.put.map((c) => ({ id: c.id, s: serialChat(c), idx: idxOf(c) })), idx: d.idx, del: d.del, drop: d.drop };
}

/**
 * Dấu ở localStorage u:<uid>:chatsIdb (MARK_KEY) cho kho dự phòng LsStore: tài khoản này đã chuyển sang IndexedDB trên trình duyệt này lúc at.
 * Từ đó khóa cũ u:<uid>:chats không còn là bản đang dùng (mọi sửa đi vào IndexedDB), nên một phiên rơi về localStorage KHÔNG tin nội dung khóa
 * cũ (sẽ mang lại đoạn đã xóa, tên cũ, thiếu tin mới và chatsync sẽ đẩy bản cũ đè máy chủ), trừ khi khóa đó do chính LsStore ghi sau lần
 * IndexedDB nhập gần nhất (ls = dấu ownSig của lần ghi đó).
 */
export const MARK_KEY = "chatsIdb";
export type LegacyMark = { at: number; ls?: string };
export function parseMark(raw: string | null): LegacyMark | null {
  if (!raw) return null;
  try {
    const m = JSON.parse(raw) as LegacyMark;
    if (!m || typeof m !== "object" || typeof m.at !== "number") return null;
    return typeof m.ls === "string" ? { at: m.at, ls: m.ls } : { at: m.at };
  } catch { return null; }
}
/**
 * LsStore có được dùng nội dung khóa cũ không: chưa chuyển lần nào, hoặc khóa là bản LsStore tự ghi sau lần nhập cuối. sig chỉ được gọi
 * (băm cả khóa) khi dấu có "ls": chưa chuyển, hoặc đã chuyển mà LsStore chưa tự ghi, thì không băm gì.
 */
export const trustLegacy = (mark: LegacyMark | null, sig: () => string | null) => !mark || (mark.ls !== undefined && mark.ls === sig());

/** Vị trí [a, b) của từng phần tử của mảng JSON cấp ngoài cùng `[x,y,…]` (bỏ qua dấu phẩy trong chuỗi và trong ngoặc lồng). Không phải mảng: null. */
export function jsonItems(s: string): [number, number][] | null {
  const n = s.length;
  if (n < 2 || s.charCodeAt(0) !== 91 || s.charCodeAt(n - 1) !== 93) return null;
  const out: [number, number][] = [];
  let depth = 0, str = false, start = 1;
  for (let i = 1; i < n - 1; i++) {
    const c = s.charCodeAt(i);
    if (str) { if (c === 92) i++; else if (c === 34) str = false; continue; }
    if (c === 34) str = true;
    else if (c === 123 || c === 91) depth++;
    else if (c === 125 || c === 93) depth--;
    else if (c === 44 && depth === 0) { out.push([start, i]); start = i + 1; }
  }
  if (n > 2) out.push([start, n - 1]);
  return out;
}
/** Số ký tự đã băm cho dấu tự ghi (kiểm thử đo được mỗi lần ghi chỉ băm phần đổi). */
export const hashStats = { chars: 0 };
/** Băm một phần tử của khóa (s[a, b)). */
export function itemHash(s: string, a = 0, b = s.length) {
  hashStats.chars += b - a;
  return fnv(FNV0, s, a, b) >>> 0;
}
/**
 * Dấu tự ghi của LsStore ("ls" trong MARK_KEY): độ dài + số phần tử + trộn băm của từng phần tử theo thứ tự. LsStore nhớ băm theo mục nên mỗi lần
 * ghi chỉ băm mục mới / đã đổi; lúc đọc thì ownSigOf tính lại từ chuỗi (một lần mỗi phiên, chỉ khi dấu có "ls"). Sửa bất kỳ phần tử nào đổi dấu.
 */
export function ownSig(len: number, hs: readonly number[]) {
  let h = FNV0;
  for (const x of hs) h = Math.imul(h ^ x, 0x01000193);
  return `o${len}:${hs.length}:${(h >>> 0).toString(36)}`;
}
export function ownSigOf(json: string) {
  const it = jsonItems(json);
  return it ? ownSig(json.length, it.map(([a, b]) => itemHash(json, a, b))) : null;
}
