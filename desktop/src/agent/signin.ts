// Đăng nhập qua trình duyệt hệ thống (Google chặn OAuth trong webview nhúng; khóa truy cập cũng ổn định hơn ở đó).
// Kiểu PKCE: app giữ verifier, chỉ gửi băm của nó; mã một lần quay về qua liên kết sâu synchro://signin chỉ đổi được
// thành phiên khi kèm đúng verifier, nên ứng dụng khác bắt được liên kết sâu cũng không dùng được.
import crypto from "node:crypto";
import type { Http } from "./channel";

export type SessionCookie = { name: string; value: string; maxAge: number };
const TTL_MS = 10 * 60_000;

export class Signin {
  private pending = new Map<string, { verifier: string; at: number }>();
  async start(http: Http, device: string, open: (url: string) => void | Promise<void>): Promise<string> {
    const verifier = crypto.randomBytes(32).toString("base64url");
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    const r = await http("/api/desktop/signin/start", { challenge, device });
    const j = r.json ?? {};
    if (r.status !== 200 || typeof j.h !== "string" || typeof j.url !== "string") {
      throw new Error(typeof j.error === "string" ? j.error : `Không bắt đầu đăng nhập được (${r.status}).`);
    }
    for (const [k, v] of this.pending) if (Date.now() - v.at > TTL_MS) this.pending.delete(k);
    this.pending.set(j.h, { verifier, at: Date.now() });
    await open(j.url);
    return j.h;
  }
  /** Liên kết sâu synchro://signin?h=…&code=… vừa tới: đổi mã lấy cookie phiên cho phân vùng của view web. */
  async finish(
    http: Http,
    h: string,
    code: string,
  ): Promise<{ cookie: SessionCookie; user: { id: string; email: string } }> {
    const p = this.pending.get(h);
    if (!p || Date.now() - p.at > TTL_MS)
      throw new Error("Lần đăng nhập này đã hết hạn. Bấm Đăng nhập lại trong Synchro Desktop.");
    this.pending.delete(h);
    const r = await http("/api/desktop/signin/finish", { h, code, verifier: p.verifier });
    const j = r.json ?? {};
    const c = j.cookie as SessionCookie | undefined;
    if (r.status !== 200 || !c || typeof c.value !== "string") {
      throw new Error(typeof j.error === "string" ? j.error : `Không đăng nhập được (${r.status}).`);
    }
    return { cookie: c, user: j.user as { id: string; email: string } };
  }
}
