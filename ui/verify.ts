import { getLang } from "./i18n";

/** Gửi lại thư xác minh email (dải nhắc và các mục đang khóa chờ xác minh). false: chưa gửi được. */
export async function resendVerify(): Promise<boolean> {
  try {
    const r = await fetch("/api/auth/verify", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ resend: true, lang: getLang() }) });
    return r.ok;
  } catch (e) {
    console.warn("[verify] không gửi lại được thư:", (e as Error).message);
    return false;
  }
}
