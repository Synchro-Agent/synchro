// Autopilot: các lần chạy sắp tới của một lịch (bảy ngày trong tờ việc, vạch tương lai) và phần "đã dùng" gom từ nhật ký
// bước. Hàm thuần, không cần máy chủ.
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 600));
};
const { "server/schedule": S, taskused: U } = await loadTs(["server/schedule", "taskused"]);
const tz = "Asia/Ho_Chi_Minh", H = 3600_000, DAY = 24 * H;
const vn = (y, mo, d, h, mi = 0) => Date.UTC(y, mo - 1, d, h - 7, mi);
// Thứ Hai 28/12/2026, 10:42 giờ Việt Nam.
const now = vn(2026, 12, 28, 10, 42);

console.log("1. Các lần chạy sắp tới");
const work = S.fires({ kind: "weekdays", time: "08:30", tz }, now);
ok(work.length === 5 && work[0] === vn(2026, 12, 29, 8, 30) && work.at(-1) === vn(2027, 1, 4, 8, 30),
  "ngày làm việc: năm lần, bỏ thứ Bảy và Chủ nhật, sang được năm mới", work.map((t) => new Date(t)));
const hourly = S.fires({ kind: "hourly", every: 6, tz }, now);
ok(hourly[0] === now + 6 * H && hourly[1] - hourly[0] === 6 * H, "mỗi 6 giờ: tính từ lúc tạo, không tròn giờ", hourly);
const kept = S.fires({ kind: "hourly", every: 6, tz }, now, { first: now + H });
ok(kept[0] === now + H && kept[1] === now + 7 * H, "việc đang bật: đi từ lần kế tiếp đã hẹn", kept);
ok(S.fires({ kind: "hourly", every: 1, tz }, now, { days: 7, max: 20 }).length === 20, "có trần số lần");
ok(S.fires({ kind: "once", tz }, now).length === 0, "chạy ngay: không có lần hẹn nào");
const at = S.fires({ kind: "once", at: "2026-12-29T14:00", tz }, now);
ok(at.length === 1 && at[0] === vn(2026, 12, 29, 14), "một lần đã hẹn: đúng một lần", at);
ok(!S.fires({ kind: "once", at: "2027-03-01T14:00", tz }, now).length, "một lần ngoài bảy ngày: không có");
ok(!S.fires({ kind: "once", at: "2026-12-01T14:00", tz }, now).length, "giờ hẹn đã qua: không có");
const month = S.fires({ kind: "cron", cron: "0 9 1 * *", tz }, now);
ok(month.length === 1 && month[0] === vn(2027, 1, 1, 9), "cron ngày 1 hằng tháng", month);
ok(S.fires({ kind: "daily", time: "08:00", tz }, now).every((t) => t < now + 7 * DAY), "không vượt bảy ngày");

console.log("2. Đã dùng những gì");
const kind = (t) => { const r = U.stepKind(t); return r.name ? `${r.k}:${r.name}` : r.k; };
const cases = {
  "Đang tìm trên web: giá cổ phiếu FPT": "search", "Đang đọc trang web: https://cafef.vn/fpt": "read",
  "Đang mở shopee.vn trên Chrome của bạn": "chrome", "Đang đọc trang": "browser", "Đang bấm “Tải về”": "browser",
  "Đang tìm “giá” trên trang": "browser", "Đang chạy code python": "code", "Đang chạy lệnh: npm test": "command",
  "Đang tạo ảnh: lọ gốm": "image", "Đang nhớ lại: lần trước": "brain", "Đang đọc skill docx": "skill",
  "Đang dùng Google Sheets · Đọc trang tính": "connector:Google Sheets",
  "Đang dùng Notion: Create page": "connector:Notion",
  "Đang gửi đề xuất vào mục Cần duyệt của Autopilot": "ask", "Đang kiểm tra hiển thị artifact": "artifact",
  "Đang làm gì đó lạ": "tool",
};
for (const [t, want] of Object.entries(cases)) ok(kind(t) === want, `${t} → ${want}`, kind(t));
const used = U.usedOf([
  { kind: "tool", text: "Đang tìm trên web: a" }, { kind: "say", text: "xong một phần" },
  { kind: "tool", text: "Đang tìm trên web: b" }, { kind: "tool", text: "Đang dùng Gmail · tìm thư" },
]);
ok(JSON.stringify(used) === JSON.stringify([{ k: "search", n: 2 }, { k: "connector", n: 1, name: "Gmail" }]),
  "gộp theo loại, chỉ tính bước công cụ", used);

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
