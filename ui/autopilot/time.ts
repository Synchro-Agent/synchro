// Lịch, giờ và ngày của Autopilot thành chữ.
import { tf, tr } from "../i18n";
import type { Schedule } from "./types";

// Loại lịch ở form: "at" là việc một lần vào lúc đã hẹn (máy chủ lưu kind "once" kèm at), tách riêng khỏi "Một lần,
// chạy ngay".
export type Kind = Schedule["kind"] | "at";
export const KINDS: [Kind, string][] = [
  ["once", "Một lần, chạy ngay"], ["at", "Một lần, vào lúc đã hẹn"], ["hourly", "Mỗi vài giờ"], ["daily", "Mỗi ngày"],
  ["weekdays", "Thứ Hai – thứ Sáu"], ["weekly", "Mỗi tuần"], ["cron", "Tùy chỉnh (cron)"],
];
// Kế hoạch có at trống: việc một lần vào một lúc Synchro chưa rõ, form mở với ô ngày trống để người dùng chọn.
export const kindOf = (s?: Schedule): Kind => (!s ? "daily" : s.kind === "once" && s.at !== undefined ? "at" : s.kind);
export const DAYS = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
// "2026-11-30T08:00" → "08:00 30/11/2026".
const atText = (at: string) => `${at.slice(11)} ${at.slice(8, 10)}/${at.slice(5, 7)}/${at.slice(0, 4)}`;
// Biểu thức cron hay gặp nhất là "một ngày trong tháng"; loại khác giữ nguyên văn để đọc đúng.
const cronText = (c: string) => {
  const [m, h, d, ...rest] = c.trim().split(/\s+/);
  return rest.join(" ") === "* *" && [m, h, d].every((x) => /^\d+$/.test(x))
    ? tf("Ngày {d} hằng tháng lúc {t}", { d, t: `${h.padStart(2, "0")}:${m.padStart(2, "0")}` }) : `Cron ${c}`;
};
export const scheduleText = (s: Schedule) => s.kind === "once"
  ? (s.at ? `${tr("Một lần lúc")} ${atText(s.at)}` : tr("Một lần"))
  : s.kind === "hourly" ? (s.every && s.every > 1 ? `${tr("Mỗi")} ${s.every} ${tr("giờ")}` : tr("Mỗi giờ"))
  : s.kind === "cron" ? cronText(s.cron ?? "")
  : s.kind === "daily" ? `${tr("Mỗi ngày lúc")} ${s.time}`
  : s.kind === "weekdays" ? `${tr("Thứ Hai – thứ Sáu lúc")} ${s.time}`
  : `${tr(DAYS[s.weekday ?? 1])} ${tr("hằng tuần lúc")} ${s.time}`;
// Múi giờ hay dùng cho ô chọn múi giờ (cộng múi giờ của trình duyệt và của việc đang sửa nếu khác).
export const DEFAULT_TZ = "Asia/Ho_Chi_Minh";
export const ZONES = [
  DEFAULT_TZ, "Asia/Bangkok", "Asia/Singapore", "Asia/Tokyo", "Asia/Seoul", "Australia/Sydney",
  "Europe/London", "Europe/Paris", "America/New_York", "America/Los_Angeles", "UTC",
];
const z = (n: number) => String(n).padStart(2, "0");
// "14:05" trong hôm nay, "14:05 · 26/10" các ngày khác.
export const when = (t: number) => { const d = new Date(t), hm = `${z(d.getHours())}:${z(d.getMinutes())}`; return d.toDateString() === new Date().toDateString() ? hm : `${hm} · ${z(d.getDate())}/${z(d.getMonth() + 1)}`; };
export const dayOf = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const dayLabel = (t: number) => { const today = dayOf(Date.now()); return t === today ? tr("Hôm nay") : t === today - 86_400_000 ? tr("Hôm qua") : `${tr(DAYS[new Date(t).getDay()])}, ${z(new Date(t).getDate())}/${z(new Date(t).getMonth() + 1)}`; };
export const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** Múi giờ mặc định của form việc mới: múi giờ người dùng chọn lần trước (cài đặt theo tài khoản, mọi thiết bị dùng
 *  chung), chưa chọn bao giờ thì Asia/Ho_Chi_Minh. Bộ lên kế hoạch cũng tính giờ theo múi giờ này. */
export const formZone = (last: string) => last || DEFAULT_TZ;
// Ngày theo giờ máy, dạng "YYYY-MM-DD": mặc định của việc một lần vào lúc đã hẹn là ngày mai, sớm nhất là hôm nay.
export const dayStr = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
};
export const tomorrow = () => dayStr(Date.now() + 86_400_000);
/** Lần chạy tới theo múi giờ của việc (cùng múi giờ với nhãn lịch "Mỗi ngày lúc 08:00"), kèm tên múi giờ khi khác múi
 *  giờ của máy này, để thẻ việc không ghi "08:00 · lần tới 02:00". */
export function nextText(zone: string, t: number) {
  if (zone === tz()) return when(t);
  try {
    const f = new Intl.DateTimeFormat("en-US", {
      timeZone: zone, hourCycle: "h23", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    });
    const p = (x: number) => Object.fromEntries(f.formatToParts(new Date(x)).map((q) => [q.type, q.value]));
    const a = p(t), now = p(Date.now());
    const day = a.day === now.day && a.month === now.month ? "" : ` · ${a.day}/${a.month}`;
    return `${a.hour}:${a.minute}${day} (${zone})`;
  } catch (e) {
    // Múi giờ máy chủ đã nhận nhưng trình duyệt này không biết: hiện theo giờ máy này và ghi rõ múi giờ đó.
    console.warn("[autopilot] múi giờ lạ", zone, e);
    return `${when(t)} (${tz()})`;
  }
}
