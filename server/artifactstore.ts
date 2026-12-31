// Artifact của từng tài khoản (chỉ chạy ở máy chủ): mỗi artifact (theo cuộc trò chuyện + identifier) giữ mọi phiên bản
// model đã viết, để trang Artifacts liệt kê và mở lại được trên mọi thiết bị. Chỉ chủ tài khoản xem được.
import "server-only";
import { AuthError, db, needDisk } from "./authstore";
import { randomToken } from "./mcpauth";
import { ART_TYPES, type ArtType } from "../shared/artifacts";

export type ArtVersion = { content: string; at: number };
export type ArtRow = { id: string; conv: string; ident: string; title: string; type: ArtType; lang: string | null; versions: ArtVersion[]; created_at: number; updated_at: number };
// preview: phần đầu của bản mới nhất (cho danh sách nhẹ); full = false: bị cắt, ảnh thu nhỏ của trang web tự tải bản đầy đủ (?latest=1).
export type ArtSummary = Omit<ArtRow, "versions"> & { count: number; preview: string; full: boolean };
// totalBytes / lockedBytes: tổng dung lượng một tài khoản (chưa xác minh email thì ít hơn): 500 artifact x 50 bản x 400 KB là tới 10 GB mỗi tài khoản.
export const ART_LIMITS = { content: 400_000, versions: 50, perUser: 500, totalBytes: 500_000_000, lockedBytes: 100_000_000 };

// Bảng artifacts: db/migrations/001_baseline.sql (bộ chạy migration tạo khi mở cơ sở dữ liệu).
function init() {
  return db();
}

type Raw = Omit<ArtRow, "versions"> & { versions: string };
const parse = (r: Raw): ArtRow => ({ ...r, versions: JSON.parse(r.versions) as ArtVersion[] });

// Chỉ lấy phiên bản mới nhất ngay trong SQL: giải mã mọi phiên bản bằng JS (tới 50 bản, 400 KB mỗi bản) từng chặn luồng chính mỗi lần mở danh sách.
export function listArtifacts(uid: string): ArtSummary[] {
  const rows = init().prepare(`SELECT id, conv, ident, title, type, lang, created_at, updated_at, json_array_length(versions) AS count,
    substr(json_extract(versions, '$[#-1].content'), 1, 6000) AS preview, length(json_extract(versions, '$[#-1].content')) AS size
    FROM artifacts WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?`).all(uid, ART_LIMITS.perUser) as (Omit<ArtSummary, "full"> & { size: number | null; preview: string | null })[];
  return rows.map(({ size, ...r }) => ({ ...r, preview: r.preview ?? "", full: (size ?? 0) <= 6000 }));
}
/** Chỉ tên, cho bảng lệnh (Ctrl+K): mở bảng từng tải về gần 1 MB bản xem trước trong khi nó chỉ tìm theo tên. */
export const artifactTitles = (uid: string) => init().prepare("SELECT conv, title, type FROM artifacts WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?").all(uid, ART_LIMITS.perUser) as { conv: string; title: string; type: string }[];

export function getArtifact(uid: string, id: string): ArtRow | null {
  const r = init().prepare("SELECT * FROM artifacts WHERE id = ? AND user_id = ?").get(id, uid) as Raw | undefined;
  return r ? parse(r) : null;
}

/** Artifact theo đoạn chat + identifier (model đọc lại / kiểm tra bản đã lưu khi lịch sử gửi lên không còn chứa nó). */
export function getArtifactByIdent(uid: string, conv: string, ident: string): ArtRow | null {
  const r = init().prepare("SELECT * FROM artifacts WHERE user_id = ? AND conv = ? AND ident = ?").get(uid, conv, ident) as Raw | undefined;
  return r ? parse(r) : null;
}

/** Người dùng chọn xóa cả artifact khi xóa đoạn chat. */
export const removeConvArtifacts = (uid: string, conv: string) => init().prepare("DELETE FROM artifacts WHERE user_id = ? AND conv = ?").run(uid, conv).changes;

/** Tên các artifact không lưu được vì quá dài: người dùng cần biết chúng chỉ còn trong đoạn chat. */
export const tooLong = (items: unknown[]) => items.flatMap((x) => {
  const o = x as Partial<ArtInput> | null;
  return typeof o?.content === "string" && o.content.length > ART_LIMITS.content ? [String(o.title ?? "").slice(0, 200)] : [];
});

export type ArtInput = { ident: string; title: string; type: ArtType; lang?: string | null; content: string };
export function validArt(x: unknown): ArtInput | null {
  const o = x as Partial<ArtInput>;
  if (!o || typeof o !== "object") return null;
  if (typeof o.ident !== "string" || !/^[\w.-]{1,80}$/.test(o.ident)) return null;
  if (typeof o.title !== "string" || !o.title.trim() || o.title.length > 200) return null;
  if (typeof o.type !== "string" || !(ART_TYPES as readonly string[]).includes(o.type)) return null;
  if (typeof o.content !== "string" || !o.content.trim() || o.content.length > ART_LIMITS.content) return null;
  const lang = typeof o.lang === "string" && /^[\w+#.-]{1,30}$/.test(o.lang) ? o.lang : null;
  return { ident: o.ident, title: o.title.trim(), type: o.type as ArtType, lang, content: o.content };
}

// Đủ số mục thì không nhận thêm, chứ không lặng lẽ xóa artifact cũ nhất của người dùng để lấy chỗ.
const MANY = `Trang Artifacts đã đủ ${ART_LIMITS.perUser} mục nên sản phẩm mới chỉ còn trong đoạn chat. Hãy xóa bớt để lưu tiếp.`;
const FULL = "Artifact của bạn đã dùng hết dung lượng. Hãy xóa bớt ở trang Artifacts rồi thử lại.";
// Đọc tổng dung lượng phải giải nén cả cột: chỉ đo lại mỗi phút, giữa các lần cộng dồn phần vừa ghi (ghi đè bản cũ thì đếm dư một chút, không sao).
const usedCache = new Map<string, { b: number; at: number }>();
function artBytes(uid: string): { b: number; at: number } {
  const c = usedCache.get(uid), now = Date.now();
  if (c && now - c.at < 60_000) return c;
  if (usedCache.size > 5000) usedCache.clear();
  const n = { b: (init().prepare("SELECT COALESCE(SUM(length(CAST(versions AS BLOB))), 0) AS b FROM artifacts WHERE user_id = ?").get(uid) as { b: number }).b, at: now };
  usedCache.set(uid, n);
  return n;
}
// Thêm phiên bản mới. Giống hệt bản cuối thì không ghi gì: máy chủ lưu lúc câu trả lời xong, trình duyệt đang mở cũng
// gửi lên cùng bản đó. Trả về id artifact.
export function saveArtifact(uid: string, conv: string, a: ArtInput, opts?: { maxBytes?: number }): string {
  const d = init();
  const now = Date.now();
  const same = d.prepare(`SELECT id FROM artifacts WHERE user_id = ? AND conv = ? AND ident = ? AND title = ?
    AND type = ? AND json_extract(versions, '$[#-1].content') = ?`)
    .get(uid, conv, a.ident, a.title, a.type, a.content) as { id: string } | undefined;
  if (same) return same.id;
  needDisk();
  const used = artBytes(uid);
  if (used.b + a.content.length > (opts?.maxBytes ?? ART_LIMITS.totalBytes)) throw new AuthError(FULL, 413);
  used.b += a.content.length;
  const r = d.prepare("SELECT * FROM artifacts WHERE user_id = ? AND conv = ? AND ident = ?").get(uid, conv, a.ident) as Raw | undefined;
  if (r) {
    const cur = parse(r);
    if (cur.versions[cur.versions.length - 1]?.content !== a.content) cur.versions.push({ content: a.content, at: now });
    const versions = cur.versions.slice(-ART_LIMITS.versions);
    d.prepare("UPDATE artifacts SET title = ?, type = ?, lang = ?, versions = ?, updated_at = ? WHERE id = ?").run(a.title, a.type, a.lang ?? null, JSON.stringify(versions), now, cur.id);
    return cur.id;
  }
  // Model viết lại một artifact người dùng đã xóa: đó là sản phẩm mới, mở đoạn chat không bỏ qua nó nữa.
  d.prepare("DELETE FROM artifacts_gone WHERE user_id = ? AND conv = ? AND ident = ?").run(uid, conv, a.ident);
  return addArtifact(uid, conv, a, [{ content: a.content, at: now }]);
}
/** Lưu mọi artifact của một câu trả lời. Cái mới hết chỗ không chặn bản sửa của cái đã có: lưu hết phần lưu được rồi mới
 *  báo lỗi. */
export function saveArtifacts(uid: string, conv: string, list: (ArtInput | null)[], opts?: { maxBytes?: number }) {
  let err: AuthError | null = null;
  const ids = list.map((a) => {
    try { return a && saveArtifact(uid, conv, a, opts); } catch (e) {
      if (!(e instanceof AuthError)) throw e;
      err ??= e;
      return null;
    }
  });
  if (err) throw err;
  return ids;
}
const countArts = (uid: string) =>
  (init().prepare("SELECT COUNT(*) AS n FROM artifacts WHERE user_id = ?").get(uid) as { n: number }).n;
function addArtifact(uid: string, conv: string, a: ArtInput, versions: ArtVersion[]): string {
  const d = init();
  if (countArts(uid) >= ART_LIMITS.perUser) throw new AuthError(MANY, 413);
  const id = randomToken(12);
  d.prepare(`INSERT INTO artifacts (id, user_id, conv, ident, title, type, lang, versions, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, uid, conv, a.ident, a.title, a.type, a.lang ?? null, JSON.stringify(versions), versions[0].at,
      versions[versions.length - 1].at);
  return id;
}

/** Artifact có trong đoạn chat mà trang Artifacts chưa có (câu trả lời xong lúc không ai mở trình duyệt, ở bản chưa lưu
 *  từ máy chủ): thêm với đúng giờ của tin nhắn. Người dùng đã xóa nó, hoặc đoạn chat này là bản tách từ đoạn khác đã có
 *  nó, thì thôi. Trả về true khi có ghi. */
export function fillArtifact(uid: string, conv: string, a: ArtInput, versions: ArtVersion[],
  opts?: { maxBytes?: number }): boolean {
  const d = init(), last = versions[versions.length - 1];
  const cur = d.prepare(`SELECT id, updated_at, versions FROM artifacts WHERE user_id = ? AND conv = ? AND ident = ?`)
    .get(uid, conv, a.ident) as Pick<Raw, "id" | "updated_at" | "versions"> | undefined;
  const have = cur ? JSON.parse(cur.versions) as ArtVersion[] : [];
  // Đã có: chỉ thêm bản cuối khi nó mới hơn lần lưu gần nhất.
  if (cur && (last.at <= cur.updated_at || have.some((v) => v.content === last.content))) return false;
  if (!cur && (d.prepare("SELECT 1 FROM artifacts_gone WHERE user_id = ? AND conv = ? AND ident = ?")
    .get(uid, conv, a.ident) || d.prepare(`SELECT 1 FROM artifacts WHERE user_id = ? AND ident = ?
      AND json_extract(versions, '$[#-1].content') = ? LIMIT 1`).get(uid, a.ident, last.content))) return false;
  // Trang đã đầy: chỉ mở một đoạn chat cũ thì không thêm và cũng không báo lỗi, vì người dùng không lưu gì mới.
  if (!cur && countArts(uid) >= ART_LIMITS.perUser) return false;
  const put = (cur ? [last] : versions).slice(-ART_LIMITS.versions);
  const size = put.reduce((n, v) => n + v.content.length, 0), used = artBytes(uid);
  needDisk();
  if (used.b + size > (opts?.maxBytes ?? ART_LIMITS.totalBytes)) throw new AuthError(FULL, 413);
  used.b += size;
  if (!cur) addArtifact(uid, conv, a, put);
  else d.prepare("UPDATE artifacts SET title = ?, type = ?, lang = ?, versions = ?, updated_at = ? WHERE id = ?")
    .run(a.title, a.type, a.lang ?? null, JSON.stringify([...have, last].slice(-ART_LIMITS.versions)), last.at, cur.id);
  return true;
}

export function deleteArtifact(uid: string, id: string) {
  const d = init();
  const r = d.prepare("SELECT conv, ident FROM artifacts WHERE id = ? AND user_id = ?").get(id, uid) as
    { conv: string; ident: string } | undefined;
  if (!r) return false;
  d.transaction(() => {
    d.prepare("DELETE FROM artifacts WHERE id = ? AND user_id = ?").run(id, uid);
    // Đoạn chat vẫn còn artifact này: nhớ là người dùng đã xóa, để mở đoạn chat không đưa nó trở lại.
    d.prepare("INSERT OR REPLACE INTO artifacts_gone (user_id, conv, ident, at) VALUES (?, ?, ?, ?)")
      .run(uid, r.conv, r.ident, Date.now());
  })();
  return true;
}
export function removeUserArtifacts(uid: string) {
  init().prepare("DELETE FROM artifacts WHERE user_id = ?").run(uid);
}
