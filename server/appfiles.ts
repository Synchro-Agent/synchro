// Trang đã đưa lên web từ Levitate: các bản (rev) tệp trong app_files, bản nháp đang xem trước, địa chỉ có chữ ký để
// khung cô lập tải được từng tệp. Dòng apps giữ quyền xem như mọi ứng dụng khác; ở đây chỉ thêm phần nhiều tệp.
import "server-only";
import crypto from "node:crypto";
import { AppError, APP_LIMITS } from "./appstore";
import { db, stmt } from "./authstore";
import { randomToken } from "./mcpauth";
import { accountKey } from "./providers";
import { SHIP_LIMITS } from "../shared/shippack";

export type ShipVisibility = "link" | "org" | "private";
/** Một bản đã xem trước, chưa công khai: đúng những byte sẽ công khai. */
export type Draft = {
  rev: number; at: number; choice: string; hash: string; entry: string; kind: "page" | "site";
  files: number; bytes: number; title: string;
  /** Có bí mật phải bỏ trước; và những giá trị cần người dùng đánh dấu đồng ý (tệp:dòng:loại). */
  stop: boolean; ticks: string[];
};
export type ShipRow = {
  id: string; owner: string; title: string; visibility: ShipVisibility; conv: string; created_at: number;
  updated_at: number; opens: number; kind: "page" | "site"; rev: number; rev_at: number | null; entry: string | null;
  source: string | null; draft: string | null; blocked_at: number | null;
  /** Mã của danh sách tệp nguồn lúc đưa lên, để biết dự án đã đổi từ đó chưa. */
  source_hash: string | null;
};
const COLS = "id, owner, title, visibility, conv, created_at, updated_at, opens, kind, rev, rev_at, entry, source,"
  + " draft, blocked_at, source_hash";
/** Người đang mở bản cũ còn tải nốt tệp của nó trong khoảng này. */
const OLD_REV_MS = 10 * 60_000;
export const DRAFT_MS = 60 * 60_000;
const LINK_MS = 12 * 3600_000;
export const shipConv = (sid: number) => `code-${sid}`;

export const siteById = (id: string) =>
  stmt(`SELECT ${COLS} FROM apps WHERE id = ? AND kind IS NOT NULL`).get(id) as ShipRow | undefined;
export const siteOf = (uid: string, sid: number) =>
  stmt(`SELECT ${COLS} FROM apps WHERE owner = ? AND conv = ? AND ident = 'web'`).get(uid, shipConv(sid)) as ShipRow
  | undefined;
export const draftOf = (r: ShipRow) => (r.draft ? JSON.parse(r.draft) as Draft : null);

type NewFile = { p: string; mime: string; body: Uint8Array };
/** Lưu một bản nháp. Chưa có trang thì tạo dòng riêng tư, chưa có đường dẫn mở được (entry NULL). */
export function saveDraft(
  uid: string, sid: number, d: Omit<Draft, "rev" | "at" | "files" | "bytes">, files: NewFile[],
) {
  const now = Date.now(), bytes = files.reduce((n, f) => n + f.body.length, 0);
  sweepSites(now);
  if (bytes > SHIP_LIMITS.bytes) throw new AppError("Cả trang (gồm ảnh đã lưu cùng) nặng quá 8 MB.");
  return db().transaction(() => {
    let r = siteOf(uid, sid);
    if (r?.blocked_at) throw new AppError("Trang của phiên này đã bị quản trị viên gỡ, không đưa lên lại được.", 403);
    // Dung lượng tính theo bản đang công khai của các trang khác cộng bản này: bản cũ và nháp tự hết hạn.
    const used = (stmt(`SELECT COALESCE(SUM(f.size), 0) AS n FROM app_files f JOIN apps a ON a.id = f.app_id
      AND a.rev = f.rev WHERE f.owner = ? AND a.conv <> ?`).get(uid, shipConv(sid)) as { n: number }).n;
    if (used + bytes > SHIP_LIMITS.user) {
      throw new AppError("Các trang của bạn đã dùng hết 60 MB. Hãy gỡ bớt trang cũ.");
    }
    if (!r) {
      const n = (stmt("SELECT COUNT(*) AS n FROM apps WHERE owner = ?").get(uid) as { n: number }).n;
      if (n >= APP_LIMITS.perUser) {
        throw new AppError(`Mỗi tài khoản có tối đa ${APP_LIMITS.perUser} ứng dụng và trang.`);
      }
      stmt(`INSERT INTO apps (id, owner, title, type, content, visibility, conv, ident, created_at, updated_at, kind)
        VALUES (?, ?, ?, 'html', '', 'private', ?, 'web', ?, ?, ?)`)
        .run(randomToken(12), uid, d.title, shipConv(sid), now, now, d.kind);
      r = siteOf(uid, sid)!;
    }
    const old = draftOf(r);
    if (old) stmt("DELETE FROM app_files WHERE app_id = ? AND rev = ?").run(r.id, old.rev);
    const rev = Math.max(r.rev, old?.rev ?? 0) + 1;
    const put = stmt(`INSERT INTO app_files (app_id, rev, path, owner, mime, size, sha, body)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const f of files) {
      const sha = crypto.createHash("sha256").update(f.body).digest("hex");
      put.run(r.id, rev, f.p, uid, f.mime, f.body.length, sha, f.body);
    }
    const draft: Draft = { ...d, rev, at: now, files: files.length, bytes };
    stmt("UPDATE apps SET draft = ? WHERE id = ?").run(JSON.stringify(draft), r.id);
    return { id: r.id, draft };
  })();
}

/** Bản nháp thành bản công khai. hash: mã của danh sách tệp nguồn mà người dùng đã đồng ý. */
export function goLive(
  uid: string, sid: number, x: { hash: string; title: string; visibility: ShipVisibility; ticks: string[] },
): ShipRow {
  return db().transaction(() => {
    const r = siteOf(uid, sid), d = r && draftOf(r);
    if (!r || !d || d.hash !== x.hash) throw new AppError("Bản xem trước đã hết hạn. Hãy kiểm tra lại.", 409);
    if (d.stop) throw new AppError("Trong các tệp này còn khóa hoặc mật khẩu. Hãy bỏ ra trước khi đưa lên web.", 422);
    if (d.ticks.some((t) => !x.ticks.includes(t))) {
      throw new AppError("Hãy đánh dấu từng giá trị sẽ công khai trước khi đưa lên web.", 422);
    }
    if (r.blocked_at) throw new AppError("Trang của phiên này đã bị quản trị viên gỡ, không đưa lên lại được.", 403);
    // Bản đang công khai còn phục vụ người đang mở thêm mười phút; các bản trước đó nữa thì bỏ.
    stmt("DELETE FROM app_files WHERE app_id = ? AND rev NOT IN (?, ?)").run(r.id, d.rev, r.rev);
    stmt(`UPDATE apps SET title = ?, visibility = ?, kind = ?, rev = ?, rev_at = ?, entry = ?, source = ?,
      source_hash = ?, draft = NULL, updated_at = ? WHERE id = ?`)
      .run(x.title, x.visibility, d.kind, d.rev, Date.now(), d.entry, d.choice, d.hash, Date.now(), r.id);
    return siteOf(uid, sid)!;
  })();
}
export function setSiteVisibility(uid: string, sid: number, v: ShipVisibility): ShipRow {
  const r = siteOf(uid, sid);
  if (!r?.entry) throw new AppError("Phiên này chưa có trang trên web.", 404);
  stmt("UPDATE apps SET visibility = ?, updated_at = ? WHERE id = ?").run(v, Date.now(), r.id);
  return siteOf(uid, sid)!;
}
/** Gỡ trang: tệp mất hẳn, địa chỉ được giữ để lần đưa lên sau vẫn là đường dẫn cũ. */
export function takeOffline(uid: string, sid: number): boolean {
  const r = siteOf(uid, sid);
  if (r) clearSite(r);
  return !!r;
}
function clearSite(r: ShipRow) {
  db().transaction(() => {
    stmt("DELETE FROM app_files WHERE app_id = ?").run(r.id);
    stmt("UPDATE apps SET entry = NULL, draft = NULL, visibility = 'private', updated_at = ? WHERE id = ?")
      .run(Date.now(), r.id);
  })();
}
/** Tệp các trang đang trên web của một người, để tải dữ liệu tài khoản. Trả hàm đọc từng tệp: đọc hết một lượt là
 *  chiếm tới 60 MB bộ nhớ. Tệp chữ giữ nguyên chữ, tệp khác là base64. */
export function siteFiles(uid: string) {
  const list = stmt(`SELECT f.app_id, f.rev, f.path, f.mime, f.size FROM app_files f JOIN apps a ON a.id = f.app_id
    AND a.rev = f.rev WHERE f.owner = ? AND a.entry IS NOT NULL ORDER BY f.app_id, f.path`)
    .all(uid) as { app_id: string; rev: number; path: string; mime: string; size: number }[];
  return list.map((f) => () => {
    const x = stmt("SELECT body FROM app_files WHERE app_id = ? AND rev = ? AND path = ?")
      .get(f.app_id, f.rev, f.path) as { body: Buffer } | undefined;
    const text = /^text\/|javascript|json|svg|xml/.test(f.mime);
    return { app: f.app_id, path: f.path, mime: f.mime, size: f.size,
      ...(x && (text ? { text: x.body.toString("utf8") } : { base64: x.body.toString("base64") })) };
  });
}
/** Phiên bị xóa mà chủ muốn giữ trang: trang không còn thuộc phiên nào, quản lý ở danh sách Ứng dụng. */
export function detachSite(uid: string, sid: number): boolean {
  const r = siteOf(uid, sid);
  if (!r?.entry) return false;
  if (r.draft) stmt("DELETE FROM app_files WHERE app_id = ? AND rev = ?").run(r.id, draftOf(r)!.rev);
  stmt("UPDATE apps SET conv = ?, draft = NULL WHERE id = ?").run(`kept-${r.id}`, r.id);
  return true;
}
/** Quản trị viên gỡ trang vi phạm: chủ trang không tự đưa lên lại được. */
export function blockSite(id: string): boolean {
  const r = siteById(id);
  if (!r) return false;
  clearSite(r);
  stmt("UPDATE apps SET blocked_at = ? WHERE id = ?").run(Date.now(), id);
  return true;
}
/** Dọn theo nhịp: nháp quá một giờ và bản cũ đã hết mười phút. */
export function sweepSites(now = Date.now()): number {
  let n = 0;
  const drafts = stmt("SELECT id, draft FROM apps WHERE draft IS NOT NULL").all() as { id: string; draft: string }[];
  for (const r of drafts) {
    const d = JSON.parse(r.draft) as Draft;
    if (now - d.at < DRAFT_MS) continue;
    n += stmt("DELETE FROM app_files WHERE app_id = ? AND rev = ?").run(r.id, d.rev).changes;
    stmt("UPDATE apps SET draft = NULL WHERE id = ?").run(r.id);
  }
  n += stmt(`DELETE FROM app_files WHERE EXISTS (SELECT 1 FROM apps a WHERE a.id = app_id AND app_files.rev < a.rev
    AND a.rev_at < ?)`).run(now - OLD_REV_MS).changes;
  // Xem trước rồi bỏ: dòng chưa từng công khai không giữ chỗ trong số trang của tài khoản.
  stmt(`DELETE FROM apps WHERE kind IS NOT NULL AND rev = 0 AND draft IS NULL AND blocked_at IS NULL
    AND created_at < ?`)
    .run(now - DRAFT_MS);
  return n;
}

// ------------------------------------------------------------------ địa chỉ có chữ ký
// Khung cô lập không gửi cookie, nên quyền nằm trong đường dẫn. Đổi quyền xem hay gỡ trang là mọi đường dẫn cũ hết hiệu
// lực: quyền nằm trong chữ được ký, và dòng của trang được đọc lại ở mỗi yêu cầu.
const sign = (r: ShipRow, rev: number, exp: number) => crypto.createHmac("sha256", accountKey(r.owner, "app-files"))
  .update([r.id, rev, exp, rev > r.rev ? "draft" : r.visibility].join("\0")).digest("base64url").slice(0, 32);
/** Địa chỉ gốc (không có "/" ở cuối) của một bản. Giờ hết hạn làm tròn theo giờ để trình duyệt dùng lại bản đã lưu. */
export function filesBase(r: ShipRow, rev: number): string {
  const exp = Math.ceil((Date.now() + LINK_MS) / 3600_000) * 3600;
  return `/api/apps/${r.id}/f/${rev}.${exp}.${sign(r, rev, exp)}`;
}
/** Kiểm địa chỉ của một yêu cầu tệp: trang còn, bản còn, chữ ký đúng, chưa hết hạn. */
export function openRev(id: string, tag: string): { row: ShipRow; rev: number; entry: string } | null {
  const m = /^(\d{1,9})\.(\d{1,12})\.([\w-]{32})$/.exec(tag);
  const row = m && /^[\w-]{6,40}$/.test(id) ? siteById(id) : undefined;
  if (!m || !row || row.blocked_at) return null;
  const rev = Number(m[1]), exp = Number(m[2]);
  if (exp * 1000 < Date.now()) return null;
  if (!crypto.timingSafeEqual(Buffer.from(m[3]), Buffer.from(sign(row, rev, exp)))) return null;
  const d = draftOf(row);
  if (d?.rev === rev) return Date.now() - d.at < DRAFT_MS ? { row, rev, entry: d.entry } : null;
  if (!row.entry) return null;
  const fresh = rev === row.rev || (rev < row.rev && Date.now() - (row.rev_at ?? 0) < OLD_REV_MS);
  return fresh ? { row, rev, entry: row.entry } : null;
}
export const hasFile = (id: string, rev: number, p: string) =>
  !!stmt("SELECT 1 FROM app_files WHERE app_id = ? AND rev = ? AND path = ?").get(id, rev, p);
export const readFile = (id: string, rev: number, p: string) =>
  stmt("SELECT mime, sha, body FROM app_files WHERE app_id = ? AND rev = ? AND path = ?").get(id, rev, p) as
  { mime: string; sha: string; body: Buffer } | undefined;

/** Trang mở cho người này (uid null là khách chưa đăng nhập): "in" là cần đăng nhập, null là không có. */
export function siteFor(id: string, uid: string | null): ShipRow | "in" | null {
  const r = siteById(id);
  if (!r || !r.entry || r.blocked_at) return null;
  if (r.visibility === "link" || r.owner === uid) return r;
  if (r.visibility === "org") return uid ? r : "in";
  return null;
}
export const countOpen = (id: string) => void stmt("UPDATE apps SET opens = opens + 1 WHERE id = ?").run(id);
