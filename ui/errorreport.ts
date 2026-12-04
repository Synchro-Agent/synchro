"use client";
// Báo lỗi hiển thị về máy chủ của chính Synchro để quản trị viên biết (Cài đặt → Quản trị), thay vì chỉ nằm trong console của người dùng. Chỉ gửi thông báo lỗi và vài dòng vị trí, không gửi tin nhắn.
const seen = new Set<string>();
// Lỗi vừa gửi (tối đa 5, như trần của seen): Cài đặt → Báo lỗi đính kèm khi người dùng để bật thông tin kỹ thuật.
export const recentErrors: { at: number; where: string; message: string }[] = [];
// Địa chỉ của trang nằm sau Cài đặt (#c=…, #v=…): home.tsx ghi lúc mở Cài đặt, báo lỗi biết người dùng đang ở đâu.
export const pageBehind = { hash: "" };
const NOISE = /ResizeObserver loop|Script error\.?$|chrome-extension:|moz-extension:|ChunkLoadError|Loading (CSS )?chunk|dynamically imported module|Importing a module script failed|AbortError/i;

export function reportError(e: unknown, where: string) {
  try {
    const err = e as { message?: unknown; stack?: unknown; digest?: unknown };
    const message = String(err?.message ?? e ?? "").slice(0, 300);
    if (!message || NOISE.test(message) || seen.has(message) || seen.size >= 5) return;
    seen.add(message);
    recentErrors.push({ at: Date.now(), where: `${where} ${location.pathname}`, message });
    const stack = typeof err?.stack === "string" ? err.stack.split("\n").slice(1, 6).map((l) => l.trim()).join(" ") : "";
    void fetch("/api/client-error", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ where: `${where} ${location.pathname}${err?.digest ? ` ${String(err.digest)}` : ""}`, message, stack }) }).catch(() => {});
  } catch {}
}
