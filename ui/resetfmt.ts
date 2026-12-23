// Giờ đặt lại hạn mức: một nguồn cho thẻ Mức dùng (usagecard.tsx, câu dài resetSentence), thẻ báo hết hạn mức dưới câu
// trả lời (page.tsx), hộp hỏi chuyển sang khóa API và ghi chú gói ở bộ chọn model, trang Providers. Trước đây bảng Mức
// dùng ghi "Đặt lại T5 12:15" còn thẻ lỗi ghi "Thu 09:55 PM" (mỗi nơi tự gọi toLocaleString với tùy chọn khác nhau).
// Giờ theo đồng hồ máy người dùng.
export type ResetLang = "vi" | "en";
const VI_DAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

/** Thứ và giờ: "Thu 9:55 PM" / "T5 21:55". */
export function resetClock(t: number, lang: ResetLang): string {
  const d = new Date(t);
  return lang === "en"
    ? d.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" })
    : `${VI_DAYS[d.getDay()]} ${d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false })}`;
}

/**
 * Giờ đặt lại tuyệt đối: "Resets Thu 9:55 PM" / "Đặt lại T5 21:55". Không đếm ngược, nên không cũ đi: dùng cho thông
 * báo và thẻ báo hết hạn mức dưới câu trả lời (MsgRow là memo(), không có đồng hồ, chuỗi đếm ngược sẽ cũ).
 */
// Giữ ngôn ngữ truyền vào thay cho tf: hàm thuần, không cần từ điển (kiểm thử chạy không cần trình duyệt, nạp được qua tests/lib/ts.mjs).
export function resetAt(t: number, lang: ResetLang): string {
  return lang === "en" ? `Resets ${resetClock(t, lang)}` : `Đặt lại ${resetClock(t, lang)}`;
}

const VI_DAYS_LONG = ["Chủ Nhật", "thứ Hai", "thứ Ba", "thứ Tư", "thứ Năm", "thứ Sáu", "thứ Bảy"];
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;

/** "2 giờ 15 phút" / "2 hr 15 min". Làm tròn lên: còn 10 giây vẫn là 1 phút, không phải "0 phút". */
function span(ms: number, lang: ResetLang): string {
  const mins = Math.max(1, Math.ceil(ms / MINUTE)), h = Math.floor(mins / 60), m = mins % 60;
  const [hr, min] = lang === "en" ? ["hr", "min"] : ["giờ", "phút"];
  return [h ? `${h} ${hr}` : "", m ? `${m} ${min}` : ""].filter(Boolean).join(" ");
}

/** Tuổi của số đang hiện, chỉ nói khi đã quá một giờ: "Cập nhật 3 giờ trước" / "Updated 3 hr ago". */
export function ageText(at: number, lang: ResetLang, now = Date.now()): string {
  const h = Math.floor((now - at) / HOUR), d = Math.floor(h / 24), en = lang === "en";
  if (h < 1) return "";
  const n = d ? `${d} ${en ? (d > 1 ? "days" : "day") : "ngày"}` : `${h} ${en ? "hr" : "giờ"}`;
  return en ? `Updated ${n} ago` : `Cập nhật ${n} trước`;
}

/**
 * Câu đặt lại của thẻ Mức dùng (thẻ có đồng hồ riêng nên đếm ngược không cũ): dưới một ngày thì đếm ngược, dưới một
 * tuần thì thứ và giờ, xa hơn thì ngày. back: cửa sổ đã chạm giới hạn, câu nói lúc dùng lại được.
 */
export function resetSentence(t: number, lang: ResetLang, now = Date.now(), back = false): string {
  const en = lang === "en", lead = en ? (back ? "Back" : "Resets") : back ? "Mở lại" : "Đặt lại";
  const left = t - now;
  if (left < DAY) return `${lead} ${en ? "in" : "sau"} ${span(left, lang)}`;
  const d = new Date(t);
  const clock = d.toLocaleTimeString(en ? "en-US" : "vi-VN",
    en ? { hour: "numeric", minute: "2-digit" } : { hour: "2-digit", minute: "2-digit", hour12: false });
  const day = left <= 7 * DAY
    ? en ? d.toLocaleDateString("en-US", { weekday: "long" }) : VI_DAYS_LONG[d.getDay()]
    : en ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" })
      : `ngày ${d.getDate()} tháng ${d.getMonth() + 1}`;
  return `${lead} ${day}, ${clock}`;
}
