// Credit của phiên nói trực tiếp (chép lời bằng micro, cuộc gọi Realtime). Trình duyệt nối thẳng tới ElevenLabs nên lúc
// mở phiên máy chủ chưa biết sẽ dài bao lâu: giữ trước một khoản, đóng phiên thì tính lại theo thời lượng thật.
import "server-only";
import crypto from "node:crypto";
import { db } from "./authstore";
import { addSpend, adjustSpend, spendDay } from "./speechapi";
import { costFor } from "./speechfollow";
import { AGENT_CREDIT_PER_MIN, STT_CREDIT_PER_MIN } from "../shared/speech/data";

export const HOLD = {
  live: { credits: 300, perMin: STT_CREDIT_PER_MIN, refunds: 40 },
  call: { credits: 1000, perMin: AGENT_CREDIT_PER_MIN, refunds: 6 },
} as const;
// Thời lượng do trình duyệt báo nên phải có giới hạn: mỗi phiên tính ít nhất chừng này, và mỗi người mỗi ngày chỉ được
// hoàn số phiên ghi ở refunds. Quá số đó thì khoản giữ trước giữ nguyên, kẻo ai đó báo 0 giây mãi để dùng hết credit
// chung. Cuộc gọi dài tới 60 phút và đắt hơn nên được ít lần hơn hẳn một lần chạm micro.
export const HOLD_MIN = 10;

/** Giá mỗi phút của đúng model đang nối; danh mục chưa biết giá thì theo bảng trên. */
function rateOf(kind: keyof typeof HOLD, model?: string): number {
  const cost = model ? costFor(kind === "call" ? "agent" : "live", model) : null;
  return cost?.per === "min" ? cost.credits : cost?.per === "sec" ? cost.credits * 60 : HOLD[kind].perMin;
}
export function openHold(uid: string, kind: keyof typeof HOLD, model?: string): string {
  const id = crypto.randomBytes(12).toString("base64url"), { credits } = HOLD[kind], perMin = rateOf(kind, model);
  const d = db();
  d.prepare("DELETE FROM speech_holds WHERE day < ?").run(spendDay(Date.now() - 3 * 86400_000));
  d.prepare("INSERT INTO speech_holds (id, user_id, day, credits, per_min, at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(id, uid, spendDay(), credits, perMin, Date.now());
  addSpend(uid, credits);
  return id;
}
/** Đóng phiên: trả về credit tính cho phiên, null khi không có khoản giữ nào (đã đóng, của người khác). Số giây báo lên
 *  không bao giờ dài hơn thời gian đã trôi qua ở máy chủ; không báo thì tính cả khoảng đó. */
export function closeHold(uid: string, id: string, seconds?: number): number | null {
  const d = db();
  const r = d.prepare("SELECT day, credits, per_min, at FROM speech_holds WHERE id = ? AND user_id = ? AND done = 0")
    .get(id, uid) as { day: string; credits: number; per_min: number; at: number } | undefined;
  if (!r) return null;
  const passed = Math.max(0, (Date.now() - r.at) / 1000);
  const sec = seconds === undefined ? passed : Math.min(passed, Math.max(0, seconds));
  const real = Math.max(HOLD_MIN, Math.ceil((sec * r.per_min) / 60));
  const { n } = d.prepare(`SELECT COUNT(*) AS n FROM speech_holds WHERE user_id = ? AND day = ? AND done = 1
    AND credits = ?`).get(uid, r.day, r.credits) as { n: number };
  const { refunds } = r.credits === HOLD.call.credits ? HOLD.call : HOLD.live;
  const cost = n >= refunds ? Math.max(real, r.credits) : real;
  d.prepare("UPDATE speech_holds SET done = 1 WHERE id = ?").run(id);
  adjustSpend(uid, cost - r.credits, r.day);
  return cost;
}
