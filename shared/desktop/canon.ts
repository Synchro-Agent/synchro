// Ký và kiểm lời gọi công cụ desktop. Máy chủ Next ký CallEnvelope bằng callKey của kết nối; Synchro Desktop kiểm lại
// trước khi làm gì. Hai bên phải ra cùng một chuỗi byte, nên JSON được xếp khóa đệ quy (canonical) trước khi băm.
import crypto from "node:crypto";
import type { CallEnvelope } from "./protocol";

export function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map((x) => canonical(x === undefined ? null : x)).join(",")}]`;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
}

export function envelopeMac(key: Buffer | string, env: Omit<CallEnvelope, "mac">): string {
  const rest: Record<string, unknown> = { ...env };
  delete rest.mac;
  return crypto.createHmac("sha256", key).update(canonical(rest)).digest("base64url");
}

export function signEnvelope(key: Buffer | string, env: Omit<CallEnvelope, "mac">): CallEnvelope {
  return { ...env, mac: envelopeMac(key, env) };
}

/** So sánh hằng thời gian: kẻ đoán MAC không đo được đã đúng bao nhiêu ký tự. */
export function macOk(key: Buffer | string, env: CallEnvelope): boolean {
  if (typeof env?.mac !== "string") return false;
  const want = Buffer.from(envelopeMac(key, env));
  const got = Buffer.from(env.mac);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

// callKey của một kết nối: mọi tiến trình Next (xanh/lam) tính lại được từ DESKTOP_SECRET mà không cần lưu ở đâu.
export const callKeyOf = (secret: string, device: string, iat: number) =>
  crypto.createHmac("sha256", secret).update(`${device}|${iat}`).digest("base64url");

// Chuỗi Ed25519 ký khi kết nối: id thiết bị, thời điểm, nonce và mục đích, cách nhau bằng "|".
export const connectMessage = (device: string, ts: number, nonce: string) => `${device}|${ts}|${nonce}|connect`;
// Chuỗi ký khi app nhận phiên đăng nhập trong chính cửa sổ của nó (email và mật khẩu) làm phiên của máy.
export const adoptMessage = (device: string, ts: number, nonce: string) => `${device}|${ts}|${nonce}|adopt`;
// Chuỗi ký khi app gửi gói tệp người dùng vừa đồng ý gửi (đưa lên web, code đã đổi): vé của máy chủ và mã băm của gói.
export const shipMessage = (device: string, ts: number, nonce: string, ticket: string, sha: string) =>
  `${device}|${ts}|${nonce}|ship|${ticket}|${sha}`;
