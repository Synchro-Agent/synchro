// Giờ, ngày và khoảng thời gian thành chữ, một chỗ duy nhất cho các màn mới của Autopilot.
// Giờ của lần chạy theo múi giờ máy người xem; lịch và "Lần tới" theo múi giờ của việc (zoneWhen).
import { getLang, tf, tr, trc } from "../i18n";
import { tz } from "./time";

const DAY = 86_400_000;
const p2 = (n: number) => String(n).padStart(2, "0");
const WD = {
  vi: [["Chủ nhật", "CN"], ["Thứ Hai", "T2"], ["Thứ Ba", "T3"], ["Thứ Tư", "T4"], ["Thứ Năm", "T5"], ["Thứ Sáu", "T6"],
    ["Thứ Bảy", "T7"]],
  en: [["Sunday", "Sun"], ["Monday", "Mon"], ["Tuesday", "Tue"], ["Wednesday", "Wed"], ["Thursday", "Thu"],
    ["Friday", "Fri"], ["Saturday", "Sat"]],
};
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type Local = { day: string; wd: number; mo: number; d: number; h: number; mi: number; hm: string };
const local = (y: number, mo: number, d: number, wd: number, h: number, mi: number): Local =>
  ({ day: `${y}-${p2(mo)}-${p2(d)}`, wd, mo, d, h, mi, hm: `${p2(h)}:${p2(mi)}` });
const here = (t: number) => {
  const d = new Date(t);
  return local(d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getDay(), d.getHours(), d.getMinutes());
};
const FMT = new Map<string, Intl.DateTimeFormat | null>();
function fmt(zone: string) {
  if (!FMT.has(zone)) {
    let f: Intl.DateTimeFormat | null = null;
    try {
      f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit",
        day: "2-digit", hour: "2-digit", minute: "2-digit" });
    } catch (e) {
      // Múi giờ máy chủ đã nhận nhưng trình duyệt này không biết: hiện theo giờ máy này.
      console.warn("[autopilot] múi giờ lạ", zone, e);
    }
    FMT.set(zone, f);
  }
  return FMT.get(zone)!;
}
/** Ngày, giờ, phút của thời điểm t ở múi giờ zone. */
export function zoned(zone: string, t: number): Local {
  const f = zone === tz() ? null : fmt(zone);
  if (!f) return here(t);
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  const y = +p.year, mo = +p.month, d = +p.day;
  return local(y, mo, d, new Date(Date.UTC(y, mo - 1, d)).getUTCDay(), +p.hour, +p.minute);
}

// Một nơi có thể mang hai tên: trình duyệt gọi "Asia/Ho_Chi_Minh" là "Asia/Saigon".
const canon = (zone: string) => fmt(zone)?.resolvedOptions().timeZone ?? zone;
export const sameZone = (a: string, b: string) => a === b || canon(a) === canon(b);

const date = (x: Local) => (getLang() === "en" ? `${MO[x.mo - 1]} ${x.d}` : `${p2(x.d)}/${p2(x.mo)}`);
export const wdShort = (wd: number) => WD[getLang()][wd][1];
export const hm = (t: number) => here(t).hm;
/** "28/12", tiếng Anh "Dec 28". zone: theo múi giờ của việc, để đứng cạnh giờ cũng lấy ở đó. */
export const dm = (t: number, zone?: string) => date(zone ? zoned(zone, t) : here(t));
// Lệch bao nhiêu ngày so với hôm nay ở cùng múi giờ, chỉ xét hôm qua, hôm nay, ngày mai.
const near = (x: Local, at: (t: number) => Local) => {
  const now = Date.now();
  return x.day === at(now).day ? 0 : x.day === at(now + DAY).day ? 1 : x.day === at(now - DAY).day ? -1 : null;
};
/** "Hôm nay", "Hôm qua", "Ngày mai", "Thứ Sáu 25/12", tiếng Anh "Fri Dec 25". */
export function dayName(t: number) {
  const x = here(t), n = near(x, here);
  if (n !== null) return n > 0 ? trc("Ngày mai", "autopilot") : tr(n < 0 ? "Hôm qua" : "Hôm nay");
  return `${WD[getLang()][x.wd][getLang() === "en" ? 1 : 0]} ${date(x)}`;
}
const say = (x: Local, at: (t: number) => Local) => {
  const n = near(x, at);
  return n === 0 ? x.hm
    : `${x.hm} ${n === 1 ? trc("ngày mai", "autopilot") : n === -1 ? trc("hôm qua", "autopilot") : date(x)}`;
};
/** "10:30" trong hôm nay, "08:30 ngày mai", "09:00 25/12". */
export const whenAt = (t: number) => say(here(t), here);
/** "Asia/Ho_Chi_Minh" là "Việt Nam", còn lại là tên thành phố. */
export const zoneName = (z: string) => (z === "Asia/Ho_Chi_Minh" ? trc("Việt Nam", "autopilot")
  : z.split("/").pop()!.replace(/_/g, " "));
/** Như whenAt nhưng theo múi giờ của việc, kèm tên múi giờ khi giờ ở đó khác giờ máy này: dòng "Khi nào" và "Lần tới"
 *  của cùng một việc không được nói hai giờ khác nhau. */
export function zoneWhen(zone: string, t: number) {
  const x = zoned(zone, t), me = here(t);
  return `${say(x, (u) => zoned(zone, u))}${x.day === me.day && x.hm === me.hm ? "" : ` (${zoneName(zone)})`}`;
}
/** Khoảng thời gian: "48 giây", "2 phút", "1 giờ 12 phút". */
export function dur(ms: number) {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return tf("{n} giây", { n: s });
  const m = Math.round(s / 60);
  if (m < 60) return tf("{n} phút", { n: m });
  return `${tf("{n} giờ", { n: Math.floor(m / 60) })}${m % 60 ? ` ${tf("{n} phút", { n: m % 60 })}` : ""}`;
}
/** Còn bao lâu tới t; từ một ngày trở lên chỉ nói số ngày. */
export const rest = (t: number) => {
  const m = Math.max(1, Math.round((t - Date.now()) / 60_000));
  return m < 1440 ? dur(m * 60_000) : tf("{n} ngày", { n: Math.round(m / 1440) });
};
export const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
