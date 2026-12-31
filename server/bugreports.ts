// Báo lỗi: người dùng không phải chủ sở hữu gửi mô tả + ảnh chụp màn hình từ Cài đặt → Báo lỗi; chủ sở hữu đọc,
// đổi trạng thái, trả lời, tải ảnh ở Cài đặt → Hộp thư báo lỗi. Bảng ở db/migrations/006_bug_reports.sql.
// Ảnh không bao giờ lưu nguyên bản người dùng gửi: nhận theo magic bytes (PNG / JPEG / WebP / HEIC, không SVG / GIF),
// sharp đọc lại, xoay theo EXIF rồi mã hóa lại (sharp không chép metadata sang ảnh mới nên EXIF / GPS / tên máy bị bỏ).
// Tệp nằm dưới DATA_DIR (không phải public/), chỉ phát qua route có kiểm tra người xem.
import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { DATA_DIR, db, needDisk } from "./db/db";
import { findByEmail, getUser, isOwner, verifyLocked } from "./auth/users";
import { OWNER_EMAILS } from "./auth/config";
import type { UserRow } from "./auth/types";
import { heicToPng, heifTools } from "./fileproc/heic";
import { addNotice } from "./tasks";
import {
  BUG_CATEGORIES, BUG_LIMITS, BUG_SEVERITIES, BUG_STATUSES, IMAGES_VERIFY, TECH_KEYS, type BugImage,
  type BugReport, type BugStatus, type BugTech,
} from "../shared/bugreport";

export class BugError extends Error {
  constructor(msg: string, public status = 400) { super(msg); }
}

// Ảnh chụp màn hình 8K vẫn dưới trần này; tệp cố ý khai kích thước khổng lồ thì sharp từ chối trước khi cấp phát.
const MAX_PIXELS = 60_000_000;
const ID = /^[A-Za-z0-9_-]{6,40}$/;
const DAY = 86_400_000;
const root = () => path.join(DATA_DIR, "bug-reports");
const safe = (s: string) => s.replace(/[^\w-]/g, "_");
const reportDir = (uid: string, rid: string) => path.join(root(), safe(uid), safe(rid));

type Row = {
  id: string; user_id: string; title: string; body: string; steps: string | null; expected: string | null;
  category: string; severity: string; tech: string | null; status: string; reply: string | null;
  reply_at: number | null; reply_seen: number; owner_seen: number; created_at: number; updated_at: number;
};
type ImgRow = {
  id: string; report_id: string; user_id: string; name: string; mime: string; bytes: number; width: number | null;
  height: number | null; ord: number; created_at: number;
};

const oneOf = <T extends string>(list: readonly T[], v: unknown, dflt: T): T =>
  (list as readonly string[]).includes(v as string) ? (v as T) : dflt;
/** Chữ người dùng gõ: bỏ ký tự điều khiển (trừ xuống dòng / tab), gộp dòng trống thừa, cắt theo trần. */
const clean = (v: unknown, max: number) => (typeof v === "string" ? v : "")
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/\r\n?/g, "\n").replace(/\n{4,}/g, "\n\n\n")
  .trim().slice(0, max);
const oneLine = (v: unknown, max: number) => clean(v, max * 2).replace(/\s+/g, " ").slice(0, max);

/** Bản build đang chạy (cùng cách đọc với /api/health): ghi kèm báo lỗi để biết lỗi gặp ở bản nào. */
const BUILD = (() => {
  try {
    return fs.readFileSync(path.join(process.cwd(), process.env.NEXT_DIST_DIR || ".next", "BUILD_ID"), "utf8").trim();
  } catch {
    // Bản dev / kiểm thử không có tệp BUILD_ID: ghi "dev" như /api/health.
    return "dev";
  }
})();
export const buildId = () => BUILD;

/** Thông tin kỹ thuật từ trình duyệt: chỉ các khóa đã biết, mỗi giá trị một dòng ngắn; lỗi trình duyệt tối đa 10. */
export function cleanTech(v: unknown): BugTech | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const out: BugTech = {};
  for (const k of TECH_KEYS) { const s = oneLine(o[k], 300); if (s) out[k] = s; }
  // Liên kết đoạn chat: chỉ giữ phần #c=<số> của chính Synchro (giao diện ghép với địa chỉ trang khi hiện), không
  // bao giờ lưu một liên kết ngoài.
  const chat = out.chat ? /#c=(\d{1,16})$/.exec(out.chat) : null;
  if (chat) out.chat = `/#c=${chat[1]}`; else delete out.chat;
  if (Array.isArray(o.errors)) {
    out.errors = o.errors.slice(-10).flatMap((e) => {
      const x = (e ?? {}) as Record<string, unknown>;
      const message = oneLine(x.message, 600);
      return message ? [{ at: Number(x.at) || 0, where: oneLine(x.where, 200), message }] : [];
    });
    if (!out.errors.length) delete out.errors;
  }
  out.build = BUILD;
  return out;
}

type Kind = "png" | "jpeg" | "webp" | "heic";
/** Loại ảnh theo magic bytes; null: không phải ảnh được nhận (SVG, GIF, PDF, tệp đổi đuôi…). */
export function sniffImage(b: Buffer): Kind | null {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  if (b.subarray(4, 8).toString("latin1") === "ftyp") {
    const brand = b.subarray(8, 12).toString("latin1").trim().toLowerCase();
    if (["heic", "heix", "heif", "mif1", "msf1", "hevc", "avif"].includes(brand)) return "heic";
  }
  return null;
}

const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
export type CleanImage = { data: Buffer; mime: string; width: number; height: number };

/** Đọc lại và mã hóa lại một ảnh: PNG giữ PNG (ảnh chụp màn hình cần nét), JPEG / HEIC thành JPEG, WebP giữ WebP. */
export async function cleanImage(buf: Buffer, name: string): Promise<CleanImage> {
  const kind = sniffImage(buf);
  if (!kind) throw new BugError(`"${name}" không phải ảnh PNG, JPG, WebP hoặc HEIC.`, 415);
  let src = buf;
  if (kind === "heic") {
    try {
      src = (await heicToPng(buf, name, heifTools(), { maxPixels: MAX_PIXELS })).data;
    } catch (e) {
      console.warn("[bug-reports] HEIC", name, e);
      throw new BugError(`Máy chủ chưa đọc được ảnh HEIC "${name}". Hãy lưu sang PNG hoặc JPG rồi gửi lại.`, 415);
    }
  }
  try {
    const img = sharp(src, { limitInputPixels: MAX_PIXELS, animated: false }).rotate();
    const enc = kind === "png" ? img.png({ compressionLevel: 7 })
      : kind === "webp" ? img.webp({ quality: 92 }) : img.jpeg({ quality: 90, mozjpeg: true });
    const { data, info } = await enc.toBuffer({ resolveWithObject: true });
    const mime = kind === "png" ? "image/png" : kind === "webp" ? "image/webp" : "image/jpeg";
    return { data, mime, width: info.width, height: info.height };
  } catch (e) {
    console.warn("[bug-reports] sharp", name, e);
    throw new BugError(`Không đọc được ảnh "${name}": tệp bị hỏng hoặc quá lớn.`, 415);
  }
}

/** Chủ sở hữu đang có tài khoản (để gửi thông báo). Có thể nhiều email trong OWNER_EMAILS. */
const ownerIds = () => [...OWNER_EMAILS].map((e) => findByEmail(e)).filter((u): u is UserRow => !!u && isOwner(u))
  .map((u) => u.id);

const imgUrl = (rid: string, iid: string) => `/api/bug-reports/${rid}/images/${iid}`;
const images = (rid: string): BugImage[] =>
  (db().prepare("SELECT * FROM bug_report_images WHERE report_id = ? ORDER BY ord").all(rid) as ImgRow[])
    .map((i) => ({ id: i.id, name: i.name, mime: i.mime, bytes: i.bytes, width: i.width, height: i.height,
      url: imgUrl(rid, i.id) }));
const parseTech = (s: string | null): BugTech | null => {
  if (!s) return null;
  try { return JSON.parse(s) as BugTech; } catch (e) { console.warn("[bug-reports] tech", e); return null; }
};

function toReport(r: Row, forOwner: boolean, withImages = true): BugReport {
  const u = forOwner ? getUser(r.user_id) : undefined;
  return {
    id: r.id, title: r.title, body: r.body, steps: r.steps ?? "", expected: r.expected ?? "",
    category: oneOf(BUG_CATEGORIES, r.category, "other"), severity: oneOf(BUG_SEVERITIES, r.severity, "minor"),
    status: oneOf(BUG_STATUSES, r.status, "new"), tech: parseTech(r.tech), reply: r.reply ?? "", replyAt: r.reply_at,
    replyNew: !r.reply_seen, unread: !r.owner_seen, createdAt: r.created_at, updatedAt: r.updated_at,
    images: withImages ? images(r.id) : [],
    ...(forOwner ? { reporter: { id: r.user_id, name: u?.full_name || u?.name || "", email: u?.email ?? "" } } : {}),
  };
}

export const sentToday = (uid: string) => (db().prepare(
  "SELECT COUNT(*) AS n FROM bug_reports WHERE user_id = ? AND created_at > ?",
).get(uid, Date.now() - DAY) as { n: number }).n;

export type NewReport = {
  title?: unknown; body?: unknown; steps?: unknown; expected?: unknown; category?: unknown; severity?: unknown;
  tech?: unknown;
};
/** read: chỉ đọc khi tới lượt ảnh đó, sáu ảnh 100 MB không cùng nằm trong bộ nhớ. */
export type Upload = { name: string; size: number; read: () => Promise<Buffer> };

/** Tạo một báo lỗi của người dùng (không phải chủ sở hữu: route đã chặn). Ảnh hỏng / sai loại thì cả báo lỗi bị
 *  từ chối. */
export async function createReport(u: UserRow, b: NewReport, files: Upload[]): Promise<BugReport> {
  needDisk();
  const body = clean(b.body, BUG_LIMITS.bodyMax);
  if (!body) throw new BugError("Hãy mô tả lỗi bạn gặp.");
  // Câu báo viết sẵn con số (BUG_LIMITS.maxImages = 6, perDay = 10) để giao diện dịch được nguyên câu.
  if (files.length > BUG_LIMITS.maxImages) throw new BugError("Tối đa 6 ảnh mỗi báo lỗi.");
  for (const f of files) {
    if (f.size > BUG_LIMITS.maxImageBytes) throw new BugError(`Ảnh "${f.name}" lớn hơn 100 MB.`, 413);
  }
  // Tài khoản chưa xác minh email không được tải tệp lên ở chỗ khác (users.ts VERIFY_GATED "files"): ở đây cũng vậy,
  // để tài khoản lập vội không thành đường lưu ảnh vào đĩa máy chủ. Báo lỗi chỉ có chữ vẫn gửi được.
  if (files.length && verifyLocked(u)) throw new BugError(IMAGES_VERIFY, 403);
  // Lần gửi đang xử lý ảnh (chưa INSERT) cũng chiếm chỗ: nhiều yêu cầu song song không cùng lọt qua lần đếm này.
  const busy = inFlight.get(u.id) ?? 0;
  if (sentToday(u.id) + busy >= BUG_LIMITS.perDay) throw new BugError(OVER_LIMIT, 429);
  inFlight.set(u.id, busy + 1);
  try {
    return await insertReport(u, b, body, files);
  } finally {
    const n = (inFlight.get(u.id) ?? 1) - 1;
    if (n > 0) inFlight.set(u.id, n); else inFlight.delete(u.id);
  }
}

const OVER_LIMIT = "Bạn đã gửi đủ 10 báo lỗi trong 24 giờ qua. Hãy thử lại sau.";
/** Số lần gửi của mỗi người đang xử lý ảnh, chưa ghi vào bảng (chỉ trong tiến trình này; bảng vẫn đếm lại lúc ghi). */
const inFlight = new Map<string, number>();

async function insertReport(u: UserRow, b: NewReport, body: string, files: Upload[]): Promise<BugReport> {
  const cleaned: (CleanImage & { name: string })[] = [];
  for (const f of files) cleaned.push({ ...(await cleanImage(await f.read(), f.name)),
    name: oneLine(f.name, 120) || "image" });
  const title = oneLine(b.title, BUG_LIMITS.titleMax) || oneLine(body.split("\n")[0], 80);
  const id = crypto.randomBytes(9).toString("base64url");
  const now = Date.now();
  const dir = reportDir(u.id, id);
  const rows = cleaned.map((c, i) => ({ ...c, id: crypto.randomBytes(9).toString("base64url"), ord: i }));
  if (rows.length) fs.mkdirSync(dir, { recursive: true });
  for (const r of rows) fs.writeFileSync(path.join(dir, `${r.id}.${EXT[r.mime]}`), r.data);
  try {
    db().transaction(() => {
      // Đếm lại ngay trước khi ghi, trong cùng transaction: chặn cả khi nhiều tiến trình máy chủ dùng chung một tệp DB.
      if (sentToday(u.id) >= BUG_LIMITS.perDay) throw new BugError(OVER_LIMIT, 429);
      db().prepare("INSERT INTO bug_reports (id, user_id, title, body, steps, expected, category, severity, tech, "
        + "status, reply_seen, owner_seen, created_at, updated_at) "
        + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', 1, 0, ?, ?)")
        .run(id, u.id, title, body, clean(b.steps, BUG_LIMITS.stepsMax) || null,
          clean(b.expected, BUG_LIMITS.expectedMax) || null, oneOf(BUG_CATEGORIES, b.category, "other"),
          oneOf(BUG_SEVERITIES, b.severity, "minor"), JSON.stringify(cleanTech(b.tech) ?? { build: BUILD }), now, now);
      const ins = db().prepare("INSERT INTO bug_report_images (id, report_id, user_id, name, mime, bytes, width, "
        + "height, ord, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
      for (const r of rows) ins.run(r.id, id, u.id, r.name, r.mime, r.data.length, r.width, r.height, r.ord, now);
    })();
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  try { noticeOwners(); } catch (e) { console.warn("[bug-reports] thông báo chủ sở hữu", e); }
  return toReport(getRow(id)!, false);
}

/** Lời thông báo chủ sở hữu nhận khi có báo lỗi mới. Cố định, không chứa chữ người gửi gõ hay tên / email của họ:
 *  Autopilot hiện lời thông báo bằng Markdown (người gửi không được chèn liên kết vào một thông báo của chính Synchro),
 *  và xóa tài khoản người gửi thì không còn dữ liệu cá nhân nào nằm lại trong thông báo của chủ sở hữu. */
export const OWNER_NOTICE = {
  title: "Có báo lỗi mới",
  text: "Người dùng vừa gửi báo lỗi. Mở Cài đặt → Hộp thư báo lỗi để xem nội dung, ảnh và trả lời.",
};
export const REPLY_NOTICE = "Synchro đã trả lời báo lỗi của bạn";

/** Một thông báo trong Autopilot của chủ sở hữu khi có báo lỗi mới; còn thông báo chưa đọc thì không thêm cái nữa. */
function noticeOwners() {
  const link = "settings:Bug reports";
  for (const id of ownerIds()) {
    const open = db().prepare("SELECT 1 FROM notices WHERE owner = ? AND link = ? AND read = 0 LIMIT 1").get(id, link);
    if (!open) addNotice(id, OWNER_NOTICE.title, OWNER_NOTICE.text, link);
  }
}

const getRow = (id: string) => (ID.test(id) ? db().prepare("SELECT * FROM bug_reports WHERE id = ?").get(id) as
  Row | undefined : undefined);

/** Báo lỗi mà người xem được đọc: chủ sở hữu đọc mọi báo lỗi, người khác chỉ báo lỗi của chính mình (không thì null
 *  — route trả 404, không để lộ báo lỗi nào tồn tại). */
export function readable(u: UserRow, id: string): Row | null {
  const r = getRow(id);
  if (!r) return null;
  return isOwner(u) || r.user_id === u.id ? r : null;
}
export const getReport = (u: UserRow, id: string): BugReport | null => {
  const r = readable(u, id);
  return r ? toReport(r, isOwner(u)) : null;
};

export function myReports(uid: string): BugReport[] {
  const rows = db().prepare("SELECT * FROM bug_reports WHERE user_id = ? ORDER BY created_at DESC LIMIT 100")
    .all(uid) as Row[];
  return rows.map((r) => toReport(r, false));
}

export type InboxQuery = { status?: string; category?: string; severity?: string; q?: string; page?: number };
/** Hộp thư của chủ sở hữu: lọc theo trạng thái / loại / mức độ, tìm trong tiêu đề, nội dung, tên và email người gửi. */
export function inbox(o: InboxQuery) {
  // Điều kiện lọc trừ trạng thái: dùng cho cả danh sách lẫn số đếm ở các thẻ trạng thái, để số trên thẻ khớp đúng
  // những gì danh sách hiện được khi bấm thẻ đó.
  const where: string[] = [], args: unknown[] = [];
  const list = (v: string | undefined, all: readonly string[]) => (v ?? "").split(",").filter((x) => all.includes(x));
  const by = [["category", o.category, BUG_CATEGORIES], ["severity", o.severity, BUG_SEVERITIES]] as const;
  for (const [col, v, all] of by) {
    const xs = list(v, all);
    if (xs.length) { where.push(`r.${col} IN (${xs.map(() => "?").join(",")})`); args.push(...xs); }
  }
  const q = oneLine(o.q, 100).toLowerCase();
  if (q) {
    where.push("(lower(r.title) LIKE ? ESCAPE '\\' OR lower(r.body) LIKE ? ESCAPE '\\' OR lower(u.email) LIKE ? "
      + "ESCAPE '\\' OR lower(coalesce(u.full_name, u.name)) LIKE ? ESCAPE '\\')");
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    args.push(like, like, like, like);
  }
  const from = "FROM bug_reports r LEFT JOIN users u ON u.id = r.user_id";
  const cw = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const counts = Object.fromEntries(BUG_STATUSES.map((s) => [s, 0])) as Record<BugStatus, number>;
  for (const c of db().prepare(`SELECT r.status AS status, COUNT(*) AS n ${from} ${cw} GROUP BY r.status`)
    .all(...args) as { status: string; n: number }[]) if (c.status in counts) counts[c.status as BugStatus] = c.n;
  const st = list(o.status, BUG_STATUSES);
  if (st.length) { where.push(`r.status IN (${st.map(() => "?").join(",")})`); args.push(...st); }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const per = 30, page = Math.max(0, Math.floor(o.page ?? 0));
  const total = (db().prepare(`SELECT COUNT(*) AS n ${from} ${w}`).get(...args) as { n: number }).n;
  const rows = db().prepare(`SELECT r.* ${from} ${w} ORDER BY r.created_at DESC LIMIT ? OFFSET ?`)
    .all(...args, per, page * per) as Row[];
  const n = (db().prepare("SELECT COUNT(*) AS n FROM bug_report_images WHERE report_id = ?"));
  const reports = rows.map((r) => ({ ...toReport(r, true, false), imageCount: (n.get(r.id) as { n: number }).n }));
  return { reports, total, page, per, counts, unread: unreadForOwner() };
}

export const unreadForOwner = () =>
  (db().prepare("SELECT COUNT(*) AS n FROM bug_reports WHERE owner_seen = 0").get() as { n: number }).n;
export const newReplies = (uid: string) =>
  (db().prepare("SELECT COUNT(*) AS n FROM bug_reports WHERE user_id = ? AND reply_seen = 0").get(uid) as
    { n: number }).n;

export type Patch = { status?: unknown; reply?: unknown; seen?: unknown };
/** Chủ sở hữu: đổi trạng thái, trả lời, đánh dấu đã đọc / chưa đọc. Người gửi: chỉ đánh dấu đã đọc trả lời (seen). */
export function updateReport(u: UserRow, id: string, p: Patch): BugReport | null {
  const r = readable(u, id);
  if (!r) return null;
  const owner = isOwner(u);
  if (!owner && (p.status !== undefined || p.reply !== undefined)) {
    throw new BugError("Chỉ chủ sở hữu mới đổi được trạng thái hay trả lời báo lỗi.", 403);
  }
  const now = Date.now();
  if (owner) {
    if (p.status !== undefined) {
      if (!(BUG_STATUSES as readonly unknown[]).includes(p.status)) throw new BugError("Trạng thái không hợp lệ.");
      db().prepare("UPDATE bug_reports SET status = ?, updated_at = ?, owner_seen = 1 WHERE id = ?")
        .run(p.status, now, id);
    }
    if (p.reply !== undefined) {
      const reply = clean(p.reply, BUG_LIMITS.replyMax);
      db().prepare("UPDATE bug_reports SET reply = ?, reply_at = ?, reply_seen = ?, updated_at = ?, owner_seen = 1 "
        + "WHERE id = ?").run(reply || null, reply ? now : null, reply ? 0 : 1, now, id);
      if (reply && reply !== (r.reply ?? "")) {
        try {
          addNotice(r.user_id, REPLY_NOTICE, `“${r.title}”\n${reply.slice(0, 600)}`,
            "settings:Report a bug");
        } catch (e) { console.warn("[bug-reports] thông báo người gửi", e); }
      }
    }
    if (typeof p.seen === "boolean") {
      db().prepare("UPDATE bug_reports SET owner_seen = ? WHERE id = ?").run(p.seen ? 1 : 0, id);
    }
  } else if (p.seen === true) {
    db().prepare("UPDATE bug_reports SET reply_seen = 1 WHERE id = ?").run(id);
  }
  return getReport(u, id);
}

/** Xóa hẳn một báo lỗi và ảnh của nó (chỉ chủ sở hữu, route đã chặn). */
export function deleteReport(id: string): boolean {
  const r = getRow(id);
  if (!r) return false;
  db().transaction(() => {
    db().prepare("DELETE FROM bug_report_images WHERE report_id = ?").run(id);
    db().prepare("DELETE FROM bug_reports WHERE id = ?").run(id);
  })();
  fs.rmSync(reportDir(r.user_id, id), { recursive: true, force: true });
  return true;
}

/** Tệp ảnh của một báo lỗi mà người xem được đọc; null nếu không có / không được xem. */
export function imageFile(u: UserRow, rid: string, iid: string): { file: string; img: ImgRow } | null {
  const r = readable(u, rid);
  if (!r || !ID.test(iid)) return null;
  const img = db().prepare("SELECT * FROM bug_report_images WHERE id = ? AND report_id = ?").get(iid, rid) as
    ImgRow | undefined;
  if (!img || !EXT[img.mime]) return null;
  const file = path.join(reportDir(r.user_id, rid), `${img.id}.${EXT[img.mime]}`);
  return fs.existsSync(file) ? { file, img } : null;
}

/** Tên tệp tải về: tên gốc (bỏ đuôi cũ, ký tự lạ) + đuôi theo loại thật sau khi mã hóa lại. */
export function downloadName(img: { name: string; mime: string }, i?: number) {
  const base = img.name.replace(/\.[A-Za-z0-9]{1,5}$/, "").replace(/[^\w.\- ]+/g, "_").trim().slice(0, 60) || "image";
  return `${i === undefined ? "" : `${String(i + 1).padStart(2, "0")}-`}${base}.${EXT[img.mime] ?? "bin"}`;
}

/** Xóa tài khoản: bỏ mọi ảnh báo lỗi của người này (các dòng bị xóa theo cột user_id ở purge.ts). */
export async function removeUserBugReports(uid: string) {
  await fs.promises.rm(path.join(root(), safe(uid)), { recursive: true, force: true });
}
