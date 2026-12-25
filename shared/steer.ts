// Tin nhắn thêm khi câu trả lời đang chạy, phần hai bên cùng hiểu: máy chủ (server/runs/addmsg.ts, live.ts) và trình
// duyệt (ui/runlife.ts, ui/home.tsx).

/** Tin (kèm chữ của tệp) dài hơn mức này không ghép vào lượt đang chạy mà gửi thành lượt riêng, đủ từng chữ. Tin tới
 * lúc công cụ đang chạy đi cùng kết quả công cụ, và CLI bỏ cả kết quả khi nó dài quá khoảng 25.000 token. */
export const STEER_MAX = 30_000;

export type Pick = { id: string; label: string };
/** Phần đi kèm chữ của một tin: mã trang gửi đặt cho tin (chữ có thể trùng nhau), tệp và skill người dùng chọn. */
export type SteerMeta = { id?: number; files?: string[]; fids?: Record<string, string>; pick?: Pick[] };
/** Vì sao tin phải chờ thành lượt riêng: có ảnh, quá dài, skill lượt này không mở được, tệp không còn. */
export type SteerWhy = "image" | "long" | "skill" | "file";
/** late: model đang chạy chỉ đọc tin khi xong bước đang làm. */
export type SteerReply = { queued: boolean; why?: SteerWhy; late?: boolean };

const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const str = (v: unknown, max: number) => (typeof v === "string" && v ? v.slice(0, max) : "");
/** Đọc phần đi kèm từ dữ liệu bên kia gửi. null: không có tệp hay skill nào. */
export function steerMeta(v: unknown): SteerMeta | null {
  const o = obj(v), ids = obj(o.fids);
  const files = (Array.isArray(o.files) ? o.files : []).map((n) => str(n, 300)).filter(Boolean).slice(0, 20);
  const fids = Object.fromEntries(files.flatMap((n) => { const x = str(ids[n], 80); return x ? [[n, x]] : []; }));
  const pick = (Array.isArray(o.pick) ? o.pick : []).slice(0, 8)
    .map((k) => ({ id: str(obj(k).id, 200), label: str(obj(k).label, 200) })).filter((k) => k.id && k.label);
  if (!files.length && !pick.length) return null;
  return { ...(typeof o.id === "number" ? { id: o.id } : {}),
    ...(files.length ? { files, fids } : {}), ...(pick.length ? { pick } : {}) };
}
