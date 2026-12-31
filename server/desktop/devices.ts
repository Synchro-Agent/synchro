// Sổ máy Mac đã ghép nối với Synchro Desktop. Máy chủ chỉ giữ khóa công khai Ed25519 của máy; mỗi lần kết nối, máy ký
// "id|thời điểm|nonce|connect" bằng khóa riêng (nằm trong Keychain của máy) để nhận vé WebSocket 60 giây và callKey.
// callKey = HMAC(DESKTOP_SECRET, id|iat): mọi tiến trình Next (xanh/lam) tính lại được từ iat lưu ở last_seen.
import "server-only";
import crypto from "node:crypto";
import { adoptMessage, callKeyOf, connectMessage } from "../../shared/desktop/canon";
import { DESK_LIMITS } from "../../shared/desktop/protocol";
import { AuthError, can, clientIp, db, getUser, limit, onAccountGone, type UserRow } from "../authstore";
import { ticket, wsConfigured } from "../workspace";
import { relayKick } from "./relay";
import { desktopSecret } from "./secret";

// Bảng desktop_devices: db/migrations/004_desktop.sql.
export type DeviceRow = {
  id: string;
  user_id: string;
  pubkey: string;
  name: string;
  os: string | null;
  arch: string | null;
  app_version: string | null;
  remote: number;
  created_at: number;
  last_seen: number | null;
  revoked_at: number | null;
};
export type Device = {
  id: string;
  name: string;
  os: string | null;
  arch: string | null;
  app: string | null;
  createdAt: number;
  lastSeen: number | null;
};

const SECRET = desktopSecret;
const MAX_DEVICES = 10;
export const DESKTOP_LOCKED = "Quản trị viên chưa cho phép tài khoản của bạn dùng Synchro Desktop.";
export const desktopConfigured = () => SECRET().length >= 32 && wsConfigured();
export const desktopAllowed = (u: UserRow) => desktopConfigured() && can(u, "desktop");

const pub = (r: DeviceRow): Device => ({
  id: r.id,
  name: r.name,
  os: r.os,
  arch: r.arch,
  app: r.app_version,
  createdAt: r.created_at,
  lastSeen: r.last_seen,
});
const clean = (v: unknown, n: number) =>
  String(v ?? "")
    .replace(/[\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, n);

export function deviceRow(uid: string, id: string): DeviceRow | null {
  const r = db().prepare("SELECT * FROM desktop_devices WHERE id = ? AND user_id = ?").get(id, uid) as
    | DeviceRow
    | undefined;
  return r && !r.revoked_at ? r : null;
}
export function devicesOf(uid: string): Device[] {
  const rows = db()
    .prepare("SELECT * FROM desktop_devices WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at")
    .all(uid) as DeviceRow[];
  return rows.map(pub);
}

/** Khóa công khai Ed25519 dạng SPKI DER (base64url). Khóa khác loại bị từ chối. */
function edKey(pubkey: unknown) {
  let k: crypto.KeyObject | null = null;
  try {
    k = crypto.createPublicKey({ key: Buffer.from(String(pubkey), "base64url"), format: "der", type: "spki" });
  } catch (e) {
    // Khóa hỏng do app gửi sai: ghi lại để dò, người dùng chỉ cần biết ghép nối lại.
    console.error("[desktop] khóa công khai hỏng:", (e as Error).message);
  }
  if (!k || k.asymmetricKeyType !== "ed25519") throw new AuthError("Khóa của máy không hợp lệ.", 400);
  return k;
}

export function pairDevice(
  u: UserRow,
  b: { pubkey?: unknown; name?: unknown; os?: unknown; arch?: unknown; app?: unknown },
) {
  limit(`desk-pair:${u.id}`, 10, 10 * 60_000);
  if (!desktopConfigured()) throw new AuthError("Máy chủ Synchro này chưa bật Synchro Desktop.", 501);
  if (!can(u, "desktop")) throw new AuthError(DESKTOP_LOCKED, 403);
  edKey(b.pubkey);
  const n = (
    db().prepare("SELECT COUNT(*) AS n FROM desktop_devices WHERE user_id = ? AND revoked_at IS NULL").get(u.id) as {
      n: number;
    }
  ).n;
  if (n >= MAX_DEVICES)
    throw new AuthError(
      `Mỗi tài khoản nối tối đa ${MAX_DEVICES} máy. Gỡ bớt máy cũ ở Cài đặt → Khả năng → Synchro Desktop.`,
      400,
    );
  const id = "dk_" + crypto.randomBytes(12).toString("base64url");
  const name = clean(b.name, 60) || "Máy Mac";
  db()
    .prepare(
      "INSERT INTO desktop_devices (id, user_id, pubkey, name, os, arch, app_version, remote, created_at) "
        + "VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)",
    )
    .run(
      id,
      u.id,
      String(b.pubkey),
      name,
      clean(b.os, 20) || null,
      clean(b.arch, 20) || null,
      clean(b.app, 40) || null,
      Date.now(),
    );
  return { id, name, first: n === 0 };
}

// Nonce đã dùng trong 2 phút gần đây: chữ ký kết nối chép lại không dùng được lần hai.
const nonces = ((globalThis as { __synchroDeskNonces?: Map<string, number> }).__synchroDeskNonces ??= new Map());

/** Thiết bị và tài khoản của một yêu cầu app ký bằng khóa riêng của máy (không cookie). message: chuỗi app đã ký. */
export function signedDevice(
  b: { deviceId?: unknown; ts?: unknown; nonce?: unknown; sig?: unknown },
  message: (id: string, ts: number, nonce: string) => string,
) {
  const id = String(b.deviceId ?? "");
  const ts = Number(b.ts);
  const nonce = String(b.nonce ?? "");
  if (!/^dk_[\w-]{10,40}$/.test(id) || !/^[\w-]{8,64}$/.test(nonce)) throw new AuthError("Yêu cầu không hợp lệ.", 400);
  const now = Date.now();
  if (!Number.isFinite(ts) || Math.abs(now - ts) > DESK_LIMITS.skewMs) {
    throw new AuthError("Đồng hồ của máy Mac lệch quá 60 giây so với máy chủ. Bật đặt giờ tự động rồi thử lại.", 400);
  }
  const r = db().prepare("SELECT * FROM desktop_devices WHERE id = ?").get(id) as DeviceRow | undefined;
  // Không phân biệt "không có" với "đã gỡ" cho người ngoài; máy đã gỡ nhận 401 và tự về "chưa ghép nối".
  if (!r || r.revoked_at)
    throw new AuthError("Máy này đã bị gỡ khỏi Synchro. Đăng nhập lại trong Synchro Desktop để nối lại.", 401);
  let ok = false;
  try {
    ok = crypto.verify(
      null,
      Buffer.from(message(id, ts, nonce)),
      edKey(r.pubkey),
      Buffer.from(String(b.sig ?? ""), "base64url"),
    );
  } catch (e) {
    console.error("[desktop] kiểm chữ ký kết nối:", (e as Error).message);
  }
  if (!ok) throw new AuthError("Chữ ký của máy không đúng.", 401);
  for (const [k, t] of nonces) if (now - t > 2 * DESK_LIMITS.skewMs) nonces.delete(k);
  if (nonces.has(`${id}|${nonce}`)) throw new AuthError("Yêu cầu kết nối này đã được dùng.", 401);
  nonces.set(`${id}|${nonce}`, now);
  const user = getUser(r.user_id);
  if (!user || user.status !== "active") throw new AuthError("Tài khoản không còn dùng được.", 401);
  if (!can(user, "desktop")) throw new AuthError(DESKTOP_LOCKED, 403);
  return { id, user };
}

/** Máy Mac xin vé kết nối bằng chữ ký Ed25519 (không cần cookie). */
export function connectDevice(req: Request, b: { deviceId?: unknown; ts?: unknown; nonce?: unknown; sig?: unknown }) {
  if (!desktopConfigured()) throw new AuthError("Máy chủ Synchro này chưa bật Synchro Desktop.", 501);
  const id = String(b.deviceId ?? "");
  // Mỗi lần nối lại (ngủ dậy, đổi mạng) xin một vé; giới hạn chặn kẻ dò chữ ký theo IP hay theo một máy.
  limit(`desk-connect:${clientIp(req)}`, 30, 10 * 60_000);
  limit(`desk-connect-d:${id.slice(0, 64)}`, 30, 10 * 60_000);
  const { user } = signedDevice(b, connectMessage);
  // iat lưu ở last_seen: tiến trình Next nào cũng tính lại được callKey của kết nối hiện tại.
  const iat = Date.now();
  db().prepare("UPDATE desktop_devices SET last_seen = ? WHERE id = ?").run(iat, id);
  return {
    url: ticket(req, user.id, id, "desk"),
    iat,
    callKey: callKeyOf(SECRET(), id, iat),
    user: { id: user.id, email: user.email, name: user.full_name || user.name },
    limits: DESK_LIMITS,
  };
}

/**
 * Phiên đăng nhập tạo ngay trong cửa sổ của Synchro Desktop (email và mật khẩu, hay đăng nhập lại sau khi đăng xuất)
 * thành phiên của máy, như phiên tạo qua trình duyệt hệ thống: lượt gửi từ cửa sổ app là lượt "desktop" và có công
 * cụ của máy. Cần cả cookie của phiên đó lẫn chữ ký Ed25519 của chính máy đã nối với cùng tài khoản (khóa riêng nằm
 * trong Keychain của máy), nên cookie bị lộ hay trang khác không tự biến phiên của mình thành phiên của máy được.
 */
export function adoptSession(
  user: UserRow,
  sessionId: string,
  b: { deviceId?: unknown; ts?: unknown; nonce?: unknown; sig?: unknown },
) {
  if (!desktopConfigured()) throw new AuthError("Máy chủ Synchro này chưa bật Synchro Desktop.", 501);
  limit(`desk-adopt:${user.id}`, 30, 10 * 60_000);
  const id = String(b.deviceId ?? "");
  const ts = Number(b.ts);
  const nonce = String(b.nonce ?? "");
  if (!/^dk_[\w-]{10,40}$/.test(id) || !/^[\w-]{8,64}$/.test(nonce)) throw new AuthError("Yêu cầu không hợp lệ.", 400);
  const now = Date.now();
  if (!Number.isFinite(ts) || Math.abs(now - ts) > DESK_LIMITS.skewMs) {
    throw new AuthError("Đồng hồ của máy Mac lệch quá 60 giây so với máy chủ. Bật đặt giờ tự động rồi thử lại.", 400);
  }
  const r = deviceRow(user.id, id);
  if (!r) throw new AuthError("Máy này chưa nối với tài khoản đang đăng nhập.", 403);
  let ok = false;
  try {
    ok = crypto.verify(
      null,
      Buffer.from(adoptMessage(id, ts, nonce)),
      edKey(r.pubkey),
      Buffer.from(String(b.sig ?? ""), "base64url"),
    );
  } catch (e) {
    console.error("[desktop] kiểm chữ ký nhận phiên:", (e as Error).message);
  }
  if (!ok) throw new AuthError("Chữ ký của máy không đúng.", 401);
  for (const [k, t] of nonces) if (now - t > 2 * DESK_LIMITS.skewMs) nonces.delete(k);
  if (nonces.has(`adopt|${id}|${nonce}`)) throw new AuthError("Yêu cầu này đã được dùng.", 401);
  nonces.set(`adopt|${id}|${nonce}`, now);
  const changed = db()
    .prepare("UPDATE sessions SET method = 'desktop' WHERE id = ? AND user_id = ? AND method != 'desktop'")
    .run(sessionId, user.id).changes;
  return { method: "desktop" as const, changed: changed > 0 };
}

/** callKey của kết nối hiện tại của máy (theo iat lần connect gần nhất). */
export function callKeyFor(r: DeviceRow) {
  if (!r.last_seen) return null;
  return { key: callKeyOf(SECRET(), r.id, r.last_seen), iat: r.last_seen };
}

export function renameDevice(uid: string, id: string, name: unknown) {
  const n = clean(name, 60);
  if (!n) throw new AuthError("Hãy đặt tên cho máy.", 400);
  return (
    db()
      .prepare("UPDATE desktop_devices SET name = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL")
      .run(n, id, uid).changes > 0
  );
}

/**
 * Gỡ máy: đánh dấu đã gỡ, xóa danh sách tệp của các thư mục máy đó đã kết nối với đoạn chat (người dùng gỡ máy là không
 * muốn máy chủ còn giữ gì của máy đó), và đóng kết nối đang mở (máy về "chưa ghép nối", xóa khóa riêng).
 */
export async function removeDevice(uid: string, id: string) {
  const r = db()
    .prepare("UPDATE desktop_devices SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL")
    .run(Date.now(), id, uid);
  db().prepare("DELETE FROM chat_folders WHERE user_id = ? AND device = ?").run(uid, id);
  await relayKick(uid, id);
  return r.changes > 0;
}
export async function removeUserDesktops(uid: string) {
  const ids = devicesOf(uid).map((d) => d.id);
  db()
    .prepare("UPDATE desktop_devices SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL")
    .run(Date.now(), uid);
  db().prepare("DELETE FROM desktop_signin WHERE user_id = ?").run(uid);
  db().prepare("DELETE FROM chat_folders WHERE user_id = ?").run(uid);
  for (const id of ids) await relayKick(uid, id);
}
export function noteRemote(uid: string, id: string, on: boolean) {
  db()
    .prepare("UPDATE desktop_devices SET remote = ? WHERE id = ? AND user_id = ?")
    .run(on ? 1 : 0, id, uid);
}

// Xóa tài khoản: gỡ mọi máy (đóng kết nối đang mở, máy về "chưa ghép nối") và bỏ lượt đăng nhập dở.
onAccountGone("desktop", (uid) => {
  removeUserDesktops(uid).catch((e) => console.error("[desktop] gỡ máy của tài khoản đã xóa:", e));
});
