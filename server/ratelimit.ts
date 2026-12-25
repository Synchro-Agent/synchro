// Giới hạn tần suất theo khóa: limit() đếm trong bộ nhớ của tiến trình (gửi dồn, tạo hàng loạt), limitKept() đếm trong
// SQLite cho luồng tài khoản (đăng nhập, đăng ký, đặt lại mật khẩu, mã xác minh).
import "server-only";
import crypto from "node:crypto";
import { AuthError } from "./auth/errors";
import { stmt } from "./db/db";
import { devFlag } from "./devflags";

const hits = new Map<string, { n: number; t: number }>();
// Môi trường kiểm thử (npm run dev:mock, CI) chạy hàng trăm lượt đăng nhập, đăng ký, tạo connector liên tục từ một địa chỉ:
// nới giới hạn 50 lần. Chỉ dev-mock đặt biến này.
const RELAX = devFlag("SYNCHRO_RELAX_LIMITS") ? 50 : 1;
const tooMany = () => new AuthError("Bạn đã thử quá nhiều lần. Vui lòng đợi vài phút rồi thử lại.", 429);

export function limit(key: string, max: number, windowMs: number) {
  max *= RELAX;
  const now = Date.now();
  if (hits.size > 20_000) for (const [k, v] of hits) if (v.t < now) hits.delete(k);
  const h = hits.get(key);
  if (!h || h.t < now) { hits.set(key, { n: 1, t: now + windowMs }); return; }
  if (++h.n > max) throw tooMany();
}

const SWEEP_MS = 60_000;
let swept = 0;
/**
 * Như limit() nhưng số lần thử nằm trong SQLite: khởi động lại hay đổi bản không cho kẻ dò mật khẩu đếm lại từ đầu, và
 * hai tiến trình lúc đổi bản đếm chung. Một câu lệnh vừa tăng vừa trả số lần nên không hụt khi nhiều yêu cầu tới cùng lúc.
 */
export function limitKept(key: string, max: number, windowMs: number) {
  const now = Date.now();
  let n: number;
  try {
    if (now - swept > SWEEP_MS) { swept = now; stmt("DELETE FROM rate_limits WHERE until < ?").run(now); }
    n = (stmt(`INSERT INTO rate_limits (key, n, until) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET
      n = CASE WHEN rate_limits.until < ? THEN 1 ELSE rate_limits.n + 1 END,
      until = CASE WHEN rate_limits.until < ? THEN excluded.until ELSE rate_limits.until END RETURNING n`)
      .get(crypto.createHash("sha256").update(key).digest("hex"), now + windowMs, now, now) as { n: number }).n;
  } catch (e) {
    // Đĩa đầy hay cơ sở dữ liệu đang bị khóa: vẫn phải chặn, đếm tạm trong bộ nhớ.
    console.error("[ratelimit] không ghi được giới hạn, đếm trong bộ nhớ", e);
    return limit(key, max, windowMs);
  }
  if (n > max * RELAX) throw tooMany();
}
