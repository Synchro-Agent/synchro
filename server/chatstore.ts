// Đoạn chat và dự án theo tài khoản (chỉ chạy ở máy chủ): trình duyệt vẫn giữ một bản, nơi đây giữ bản đi theo tài khoản, để đổi máy, xóa dữ liệu trình duyệt
// hay hết bộ nhớ trình duyệt không làm mất gì. Mỗi mục lưu nguyên một chuỗi JSON của trình duyệt. Xung đột ở đoạn
// chat: thiết bị gửi kèm base = mốc của bản máy chủ mà phần sửa dựa vào. Không còn là bản hiện có thì không ghi, báo
// conflict để thiết bị lấy bản mới về trộn rồi gửi lại. Trước đây chỉ so mốc giờ nên thẻ chưa kịp cập nhật đè mất tin
// của thẻ kia.
// Dự án (không có tin nhắn): theo từng mục, mốc sửa mới nhất thắng.
// Đoạn chat ẩn danh không bao giờ gửi lên đây (chatsync.ts). rev tăng dần theo từng tài khoản, để thiết bị chỉ lấy những gì đổi từ lần trước.
// Xóa: giữ dòng đánh dấu đã xóa (không còn nội dung) để thiết bị khác cũng xóa và bản cũ không sống lại.
import "server-only";
import { DATA_DIR, db } from "./authstore";
import { diskLow } from "./diskfloor";
import { dropsUserMsgs } from "../shared/chatmerge";

// lockedTotal: tài khoản chưa xác minh email. Đăng ký hàng loạt tài khoản ảo không được lấp đĩa bằng đoạn chat; đoạn chat thật hiếm khi tới mức này.
export const SYNC_LIMITS = { item: 12_000_000, total: 1_000_000_000, lockedTotal: 100_000_000, items: 100_000, page: 4_000_000, batch: 40 };
export type SyncKind = "chat" | "project";
/** wiped: bị xóa bởi lệnh "xóa tất cả" (thiết bị khác không giữ lại bản sao nào), không phải xóa riêng đoạn này. */
export type ItemRow = {
  kind: string; id: string; upd: number; rev: number; deleted: number; data: string | null; size: number;
  wiped?: boolean;
};
/** base: mốc sửa của bản máy chủ mà nội dung này dựa vào (0: không biết); bản app cũ không gửi. */
export type PushItem = { kind: SyncKind; id: string; upd: number; data?: string; deleted?: boolean; base?: number };
export type PushResult = {
  kind: string; id: string; ok: boolean; upd: number; rev: number; deleted?: boolean; wiped?: boolean;
  error?: "too_big" | "quota" | "bad" | "disk"; removed?: boolean; conflict?: boolean;
};

// Bảng user_items: db/migrations/001_baseline.sql (bộ chạy migration tạo khi mở cơ sở dữ liệu).
function t() {
  return db();
}
/** Dựng sẵn bảng + chỉ mục phủ lúc khởi động (instrumentation), để lần /api/chats đầu sau deploy không phải dựng chỉ mục đồng bộ giữa lúc có tải. */
export function ensureStore() { t(); }
const nextRev = (uid: string) => (t().prepare("SELECT COALESCE(MAX(rev), 0) + 1 AS r FROM user_items WHERE user_id = ?").get(uid) as { r: number }).r;
const KINDS = new Set(["chat", "project"]);
const okId = (s: unknown): s is string => typeof s === "string" && /^[\w.-]{1,64}$/.test(s);
const WIPE_ID = "all";

// Đọc nội dung một trang (tới SYNC_LIMITS.page = 4 MB) liền một mạch là chặn máy chủ đúng lúc trang vừa mở và đang chờ các yêu cầu khởi động khác:
// cứ đọc được YIELD_BYTES thì nhường vòng sự kiện một lần.
const YIELD_BYTES = 512 * 1024;
const tick = () => new Promise<void>((ok) => setImmediate(ok));
/** Những gì đổi sau mốc since, theo từng trang (tối đa SYNC_LIMITS.page byte, luôn có ít nhất một mục). */
export async function changesSince(uid: string, since: number): Promise<{ items: ItemRow[]; next: number; more: boolean }> {
  // Danh sách (không có data) đọc từ chỉ mục phủ user_items_meta.
  const rows = t().prepare("SELECT kind, id, upd, rev, deleted, size FROM user_items WHERE user_id = ? AND rev > ? ORDER BY rev LIMIT 2000").all(uid, since) as Omit<ItemRow, "data">[];
  let n = 0, take = 0;
  for (const r of rows) { if (take && n + r.size > SYNC_LIMITS.page) break; n += r.size; take++; }
  const pick = rows.slice(0, take);
  // AND rev = ?: trong lúc nhường, mục có thể vừa được ghi lại hay xóa. Khi đó bỏ mục ở trang này (bản mới có rev lớn hơn mọi rev của trang,
  // nên nằm ở trang sau), không bao giờ gửi nội dung mới kèm rev cũ hay một mục chưa xóa mà không có nội dung.
  const one = t().prepare("SELECT data FROM user_items WHERE user_id = ? AND kind = ? AND id = ? AND rev = ?");
  const items: ItemRow[] = [], wiped = wipedAt(uid);
  let read = 0, dropped = false;
  for (const r of pick) {
    if (r.deleted) { items.push({ ...r, data: null, ...(r.upd === wiped ? { wiped: true } : {}) }); continue; }
    const got = one.get(uid, r.kind, r.id, r.rev) as { data: string | null } | undefined;
    if (got) items.push({ ...r, data: got.data ?? null });
    else dropped = true; // mục vừa đổi rev / bị xóa trong lúc nhường: bản mới (rev lớn hơn) ở trang sau — buộc client lấy tiếp.
    if ((read += r.size) >= YIELD_BYTES) { read = 0; await tick(); }
  }
  return { items, next: pick.length ? pick[pick.length - 1].rev : since, more: dropped || take < rows.length || rows.length === 2000 };
}
/** Lấy đúng các mục theo khóa "chat:123" (mục đã rút gọn trong trình duyệt, mục thua xung đột). */
export function itemsByKey(uid: string, keys: string[]): ItemRow[] {
  const q = t().prepare("SELECT kind, id, upd, rev, deleted, data, size FROM user_items WHERE user_id = ? AND kind = ? AND id = ?");
  const wiped = wipedAt(uid);
  return keys.slice(0, 200).flatMap((k) => {
    const i = k.indexOf(":");
    const r = q.get(uid, k.slice(0, i), k.slice(i + 1)) as ItemRow | undefined;
    return r ? [r.deleted && r.upd === wiped ? { ...r, wiped: true } : r] : [];
  });
}

/** Mọi dự án, không kèm chữ trong tệp: một dự án có thể nặng vài MB mà danh sách chỉ cần tên, mô tả và tên tệp. */
export function projectsOf(uid: string): Record<string, unknown>[] {
  const rows = t().prepare("SELECT id, data FROM user_items WHERE user_id = ? AND kind = 'project' AND deleted = 0")
    .all(uid) as { id: string; data: string | null }[];
  return rows.flatMap((r) => {
    try {
      const p = JSON.parse(r.data ?? "null") as { ctx?: { text?: string; chunks?: string[] }[] } | null;
      return p ? [{ ...p, ctx: p.ctx?.map(({ text: _t, chunks: _c, ...x }) => x) }] : [];
    } catch (e) {
      console.warn(`[chatstore] dự án ${r.id} hỏng:`, (e as Error).message);
      return [];
    }
  });
}

const wipedAt = (uid: string) => (t().prepare("SELECT upd FROM user_items WHERE user_id = ? AND kind = 'wipe' AND id = ?").get(uid, WIPE_ID) as { upd: number } | undefined)?.upd ?? 0;

/** Bản app cũ (thẻ chưa tải lại) không gửi base: bản của nó làm mất tin người dùng đang có trên máy chủ thì coi như
 * cũ hơn, để nó lấy bản máy chủ về và tự giữ phần của nó thành bản sao (cách nó vẫn làm khi thua). Chỉ nội dung thì
 * không phân biệt được sửa lại tin với thẻ chưa nhận tin mới (cả hai đều là vài tin đầu cộng một tin mới nhất), nên
 * nơi gọi nhận trường hợp bản hiện có do chính trình duyệt đó ghi. Nội dung không đọc được thì để luật cũ quyết. */
function oldClientDrops(have: string | null, next: string) {
  try { return dropsUserMsgs(JSON.parse(have ?? "{}"), JSON.parse(next)); } catch { return false; }
}

// Phiên đăng nhập (trình duyệt) đã ghi bản hiện có của từng đoạn chat. Bản app cũ không gửi base, nên đây là cách duy
// nhất phân biệt nó sửa lại tin trong bản chính nó vừa ghi (được nhận) với một thẻ ở máy khác chưa nhận tin mới (thua).
// Chỉ giữ trong bộ nhớ, có giới hạn: khởi động lại máy chủ thì không biết ai ghi, giữ luật an toàn (thua, có bản sao).
const writers = new Map<string, { by: string; upd: number }>();
const WRITERS_MAX = 50_000;
function noteWriter(key: string, by: string | undefined, upd: number) {
  writers.delete(key);
  if (!by) return;
  writers.set(key, { by, upd });
  if (writers.size > WRITERS_MAX) writers.delete(writers.keys().next().value as string);
}

/** Nhận một đợt từ thiết bị, mỗi mục một kết quả; thua hoặc xung đột thì báo để thiết bị lấy bản trên máy chủ về.
 * by: phiên đăng nhập gửi đợt này (không có: việc nền như Autopilot). */
export function pushItems(uid: string, input: PushItem[], opts?: { total?: number; by?: string }): PushResult[] {
  const d = t(), now = Date.now(), total = opts?.total ?? SYNC_LIMITS.total, low = diskLow(DATA_DIR);
  const get = d.prepare("SELECT upd, rev, deleted, size FROM user_items WHERE user_id = ? AND kind = ? AND id = ?");
  const body = d.prepare("SELECT data FROM user_items WHERE user_id = ? AND kind = ? AND id = ?");
  const put = d.prepare(`INSERT INTO user_items (user_id, kind, id, upd, rev, deleted, data, size) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, kind, id) DO UPDATE SET upd = excluded.upd, rev = excluded.rev, deleted = excluded.deleted, data = excluded.data, size = excluded.size`);
  return d.transaction(() => {
    const wiped = wipedAt(uid);
    let used = d.prepare("SELECT COALESCE(SUM(size), 0) AS b, COUNT(*) AS n FROM user_items WHERE user_id = ?").get(uid) as { b: number; n: number };
    return input.slice(0, SYNC_LIMITS.batch).map((x): PushResult => {
      const base = { kind: String(x?.kind), id: String(x?.id) };
      if (!x || !KINDS.has(x.kind) || !okId(x.id)) return { ...base, ok: false, upd: 0, rev: 0, error: "bad" };
      // Đồng hồ thiết bị chạy nhanh không được đè mọi bản khác mãi mãi.
      let upd = Math.min(Math.max(0, Math.floor(Number(x.upd) || 0)), now);
      const cur = get.get(uid, x.kind, x.id) as { upd: number; rev: number; deleted: number; size: number } | undefined;
      if (cur && !cur.deleted && !x.deleted && x.kind === "chat" && typeof x.data === "string") {
        const have = () => (body.get(uid, x.kind, x.id) as { data: string | null } | undefined)?.data ?? null;
        if (typeof x.base === "number") {
          if (x.base !== cur.upd) {
            // Đúng nội dung đang có: lần gửi trước đã tới nơi mà thiết bị không nhận được trả lời.
            const same = cur.size === Buffer.byteLength(x.data) && have() === x.data;
            return { ...base, upd: cur.upd, rev: cur.rev, ...(same ? { ok: true } : { ok: false, conflict: true }) };
          }
          // Sửa tiếp đúng bản hiện có thì luôn được nhận, kể cả khi đồng hồ thiết bị chạy chậm. Mốc phải tăng để bản
          // cũ không trùng base.
          upd = Math.max(upd, cur.upd + 1);
        } else if (cur.upd <= upd && oldClientDrops(have(), x.data)) {
          const w = writers.get(`${uid}:${x.kind}:${x.id}`);
          // Bản hiện có do chính trình duyệt này ghi: nó đã thấy mọi tin trong đó, bỏ tin là người dùng sửa lại.
          const own = !!opts?.by && w?.by === opts.by && w.upd === cur.upd;
          if (!own) return { ...base, ok: false, upd: cur.upd, rev: cur.rev };
        }
      }
      if (cur && cur.upd > upd) {
        const all = cur.deleted && cur.upd === wiped ? { wiped: true } : {};
        return { ...base, ok: false, upd: cur.upd, rev: cur.rev, deleted: !!cur.deleted, ...all };
      }
      // Đã "xóa tất cả" sau lần sửa này (bản nằm ở thiết bị chưa đồng bộ): không cho sống lại.
      if (upd <= wiped) return { ...base, ok: false, upd: wiped, rev: 0, deleted: true, wiped: true };
      if (x.deleted) {
        writers.delete(`${uid}:${x.kind}:${x.id}`);
        put.run(uid, x.kind, x.id, upd, nextRev(uid), 1, null, 0);
        used = { b: used.b - (cur?.size ?? 0), n: used.n + (cur ? 0 : 1) };
        return { ...base, ok: true, upd, rev: nextRev(uid) - 1, deleted: true, removed: !!cur && !cur.deleted };
      }
      if (typeof x.data !== "string") return { ...base, ok: false, upd: 0, rev: 0, error: "bad" };
      const size = Buffer.byteLength(x.data);
      if (size > SYNC_LIMITS.item) return { ...base, ok: false, upd: 0, rev: 0, error: "too_big" };
      // Đĩa sắp đầy: không nhận phần tăng thêm; bản nhỏ đi và lệnh xóa vẫn qua vì chúng giải phóng chỗ. Trình duyệt giữ bản của nó và gửi lại sau.
      if (low && size > (cur?.size ?? 0)) return { ...base, ok: false, upd: 0, rev: 0, error: "disk" };
      if (used.b - (cur?.size ?? 0) + size > total || (!cur && used.n >= SYNC_LIMITS.items)) return { ...base, ok: false, upd: 0, rev: 0, error: "quota" };
      try { if (typeof JSON.parse(x.data) !== "object") throw 0; } catch { return { ...base, ok: false, upd: 0, rev: 0, error: "bad" }; }
      const rev = nextRev(uid);
      put.run(uid, x.kind, x.id, upd, rev, 0, x.data, size);
      if (x.kind === "chat") noteWriter(`${uid}:${x.kind}:${x.id}`, opts?.by, upd);
      used = { b: used.b - (cur?.size ?? 0) + size, n: used.n + (cur ? 0 : 1) };
      return { ...base, ok: true, upd, rev };
    });
  })();
}

/** Mọi thiết bị: mọi đoạn chat và dự án có mốc sửa trước thời điểm này đều coi như đã xóa. Trả về mã đoạn chat vừa xóa để dọn phần liên quan. */
export function wipeItems(uid: string, at: number): string[] {
  const d = t(), upd = Math.min(Math.max(0, Math.floor(Number(at) || 0)), Date.now());
  return d.transaction(() => {
    const rows = d.prepare("SELECT kind, id FROM user_items WHERE user_id = ? AND deleted = 0 AND kind != 'wipe' AND upd <= ?").all(uid, upd) as { kind: string; id: string }[];
    let rev = nextRev(uid);
    const up = d.prepare("UPDATE user_items SET upd = ?, rev = ?, deleted = 1, data = NULL, size = 0 WHERE user_id = ? AND kind = ? AND id = ?");
    for (const r of rows) up.run(upd, rev++, uid, r.kind, r.id);
    d.prepare(`INSERT INTO user_items (user_id, kind, id, upd, rev, deleted, data, size) VALUES (?, 'wipe', ?, ?, ?, 1, NULL, 0)
      ON CONFLICT(user_id, kind, id) DO UPDATE SET upd = MAX(upd, excluded.upd), rev = excluded.rev`).run(uid, WIPE_ID, upd, rev);
    return rows.filter((r) => r.kind === "chat").map((r) => r.id);
  })();
}

export type ChatRefs = { files: string[]; outs: string[] };
const addRefs = (data: string | null, f: Set<string>, o: Set<string>) => {
  try {
    for (const m of (JSON.parse(data ?? "{}") as { msgs?: { fids?: Record<string, unknown>; outs?: { id?: unknown }[] }[] }).msgs ?? []) {
      for (const v of Object.values(m?.fids ?? {})) if (typeof v === "string") f.add(v);
      if (Array.isArray(m?.outs)) for (const x of m.outs) if (typeof x?.id === "string") o.add(x.id);
    }
  } catch { /* bản lưu hỏng: không có gì để dọn */ }
};
/** Tệp tải lên và tệp do code tạo mà các đoạn chat này dùng. Đọc trước khi xóa: xóa xong nội dung không còn. ids rỗng (undefined): mọi đoạn chat của tài khoản ("xóa tất cả"). */
export function chatRefs(uid: string, ids?: string[]): ChatRefs {
  const f = new Set<string>(), o = new Set<string>(), d = t();
  if (ids) { const q = d.prepare("SELECT data FROM user_items WHERE user_id = ? AND kind = 'chat' AND id = ? AND deleted = 0"); for (const id of ids) addRefs((q.get(uid, id) as { data: string | null } | undefined)?.data ?? null, f, o); }
  else for (const r of d.prepare("SELECT data FROM user_items WHERE user_id = ? AND kind = 'chat' AND deleted = 0").iterate(uid) as Iterable<{ data: string | null }>) addRefs(r.data, f, o);
  return { files: [...f], outs: [...o] };
}
/** Có mục nào khác của tài khoản (đoạn chat tách nhánh, dự án) còn nhắc tới mã này không. */
export const itemMentions = (uid: string, id: string) => !!t().prepare("SELECT 1 FROM user_items WHERE user_id = ? AND deleted = 0 AND instr(data, ?) > 0 LIMIT 1").get(uid, id);

/** Đoạn chat đã bị xóa (hoặc nằm trong lần "xóa tất cả"): bộ não không học lại từ nó nữa. */
export function chatGone(uid: string, conv: string, upd = 0) {
  const r = t().prepare("SELECT deleted, upd FROM user_items WHERE user_id = ? AND kind = 'chat' AND id = ?").get(uid, conv) as { deleted: number; upd: number } | undefined;
  return !!r?.deleted && r.upd >= upd;
}
export const syncStats = (uid: string) => t().prepare("SELECT kind, COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM user_items WHERE user_id = ? AND deleted = 0 GROUP BY kind").all(uid) as { kind: string; n: number; bytes: number }[];
