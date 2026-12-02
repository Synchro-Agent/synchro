// Kiểm tham số IPC từ các view: trang web hay view cục bộ đều không đáng tin hoàn toàn, nên mọi giá trị được ép kiểu và
// giới hạn độ dài trước khi dùng.
export type Obj = Record<string, unknown>;
export const obj = (p: unknown): Obj => (p && typeof p === "object" && !Array.isArray(p) ? (p as Obj) : {});
export const s = (v: unknown, max = 2000): string => (typeof v === "string" ? v.slice(0, max) : "");

/** Mã đoạn chat từ preload web: chuỗi, hoặc { chat }, hoặc [chat, …]. Chỉ nhận id ngắn, không ký tự lạ. */
export function chatArg(p: unknown): string {
  const raw = typeof p === "string" ? p : Array.isArray(p) ? p[0] : obj(p).chat;
  if (typeof raw !== "string" || !/^[\w:.-]{1,120}$/.test(raw)) throw new Error("Mã đoạn chat không hợp lệ");
  return raw;
}

export function setPluginArgs(p: unknown): { chat: string; id: string; on: boolean } {
  const [chat, id, on] = Array.isArray(p) ? p : [obj(p).chat, obj(p).id, obj(p).on];
  if (typeof id !== "string" || !/^[\w-]{1,64}$/.test(id) || typeof on !== "boolean") {
    throw new Error("Tham số bật/tắt plugin không hợp lệ");
  }
  return { chat: chatArg(chat), id, on };
}

