// Đăng nhập Synchro Desktop qua trình duyệt hệ thống (Google không cho OAuth trong webview nhúng). Kiểu PKCE:
// 1. app gửi challenge = S256(verifier) → nhận h và địa chỉ /desktop/signin?h=…
// 2. người dùng (đã đăng nhập trong trình duyệt) bấm đồng ý → mã một lần, chuyển tới synchro://signin?h=…&code=…
// 3. app gửi h + code + verifier → phiên mới (method "desktop") cho phân vùng web của app.
// Bắt được liên kết sâu cũng vô dụng nếu không có verifier; mã dùng một lần, hạn 5 phút; lượt đăng nhập hạn 10 phút.
import "server-only";
import crypto from "node:crypto";
import { COOKIE, SESSION_TTL } from "../auth/config";
import { AuthError, appUrl, audit, clientIp, createSession, db, getUser, limit, type UserRow } from "../authstore";
import { DESKTOP_LOCKED, desktopAllowed, desktopConfigured } from "./devices";

type Row = {
  id: string;
  challenge: string;
  user_id: string | null;
  code_hash: string | null;
  device_name: string | null;
  created_at: number;
  expires_at: number;
};
const MIN = 60_000;
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const s256 = (s: string) => crypto.createHash("sha256").update(s).digest("base64url");

export function signinStart(req: Request, b: { challenge?: unknown; device?: unknown }) {
  limit(`desk-signin:${clientIp(req)}`, 10, 10 * MIN);
  if (!desktopConfigured()) throw new AuthError("Máy chủ Synchro này chưa bật Synchro Desktop.", 501);
  const challenge = String(b.challenge ?? "");
  if (!/^[\w-]{43}$/.test(challenge)) throw new AuthError("Yêu cầu không hợp lệ.", 400);
  const now = Date.now();
  db().prepare("DELETE FROM desktop_signin WHERE expires_at < ?").run(now);
  const h = crypto.randomBytes(18).toString("base64url");
  const name =
    String(b.device ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60) || null;
  db()
    .prepare("INSERT INTO desktop_signin (id, challenge, device_name, created_at, expires_at) VALUES (?, ?, ?, ?, ?)")
    .run(h, challenge, name, now, now + 10 * MIN);
  return { h, url: `${appUrl(req)}/desktop/signin?h=${h}` };
}

/** Trang /desktop/signin đọc lượt đăng nhập để hỏi "Đăng nhập Synchro Desktop bằng tài khoản X?". */
export function signinInfo(h: unknown) {
  const r = db()
    .prepare("SELECT * FROM desktop_signin WHERE id = ?")
    .get(String(h ?? "")) as Row | undefined;
  if (!r || r.expires_at < Date.now() || r.code_hash) return null;
  return { device: r.device_name ?? "", expiresAt: r.expires_at };
}

export function signinApprove(u: UserRow, h: unknown) {
  if (!desktopAllowed(u)) throw new AuthError(DESKTOP_LOCKED, 403);
  const r = db()
    .prepare("SELECT * FROM desktop_signin WHERE id = ?")
    .get(String(h ?? "")) as Row | undefined;
  if (!r || r.expires_at < Date.now() || r.code_hash) {
    throw new AuthError("Lượt đăng nhập này đã hết hạn. Bấm Đăng nhập lại trong Synchro Desktop.", 400);
  }
  const code = crypto.randomBytes(24).toString("base64url");
  const exp = Math.min(r.expires_at, Date.now() + 5 * MIN);
  db()
    .prepare("UPDATE desktop_signin SET user_id = ?, code_hash = ?, expires_at = ? WHERE id = ?")
    .run(u.id, sha(code), exp, r.id);
  return { redirect: `synchro://signin?h=${encodeURIComponent(r.id)}&code=${encodeURIComponent(code)}` };
}

export function signinFinish(req: Request, b: { h?: unknown; code?: unknown; verifier?: unknown }) {
  limit(`desk-finish:${clientIp(req)}`, 20, 10 * MIN);
  const r = db()
    .prepare("SELECT * FROM desktop_signin WHERE id = ?")
    .get(String(b.h ?? "")) as Row | undefined;
  const bad = () =>
    new AuthError("Mã đăng nhập không đúng hoặc đã hết hạn. Bấm Đăng nhập lại trong Synchro Desktop.", 400);
  if (!r || !r.code_hash || !r.user_id || r.expires_at < Date.now()) throw bad();
  // Một lần thử là hết: đoán sai mã hay verifier cũng xóa lượt đăng nhập.
  db().prepare("DELETE FROM desktop_signin WHERE id = ?").run(r.id);
  const okCode = sha(String(b.code ?? "")) === r.code_hash;
  const okVerifier = s256(String(b.verifier ?? "")) === r.challenge;
  if (!okCode || !okVerifier) throw bad();
  const user = getUser(r.user_id);
  if (!user || user.status !== "active") throw new AuthError("Tài khoản không còn dùng được.", 403);
  const setCookie = createSession(user, req, "desktop");
  const value = decodeURIComponent(setCookie.split(";")[0].slice(COOKIE.length + 1));
  audit("desktop_signin", { actor: user, ip: clientIp(req), detail: r.device_name ?? "" });
  return {
    setCookie,
    cookie: { name: COOKIE, value, maxAge: SESSION_TTL / 1000 },
    user: { id: user.id, email: user.email },
  };
}
