// Lần chạy lỗi của việc tự động trong Autopilot: lý do một dòng, khi nào có nút "Chạy lại". Hàm thuần, không cần máy
// chủ.
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x).slice(0, 600)); };
const { taskerr: T, chaterror: E, "i18n-dict": D } = await loadTs(["taskerr", "chaterror", "i18n-dict"]);
const en = (t) => { if (Object.prototype.hasOwnProperty.call(D.VI2EN, t)) return D.VI2EN[t]; for (const [re, f] of D.RULES_EN) { const m = t.match(re); if (m) return f(m); } return t; };

console.log("1. Lý do một dòng");
const line = (raw) => T.failLine(T.failInfo(raw).text);
ok(line("fetch failed") === "Mất kết nối tới model.", "mất mạng: câu đầu của lời giải thích, không lộ lỗi thô", line("fetch failed"));
ok(line("spawn claude ENOENT") === "Model chưa khởi động được trên máy chủ." && !/ENOENT/.test(line("spawn claude ENOENT")), "lỗi khởi động CLI", line("spawn claude ENOENT"));
ok(line("") === "Lần chạy này không hoàn thành nhưng không ghi lại lý do." && line(undefined) === line("") && line("  ") === line(""), "không có lý do: câu trung tính, không đoán \"mất kết nối\", không để trống", line(""));
ok(!/kết nối|model/i.test(T.failInfo("").text) && T.failInfo("").detail === undefined, "không có lý do: không đoán nguyên nhân", JSON.stringify(T.failInfo("")));
const quota = "Gói Claude của bạn đã hết hạn mức. Hạn mức hồi lúc 14:00.";
ok(line(quota) === "Gói Claude của bạn đã hết hạn mức.", "câu của máy chủ giữ nguyên (câu đầu)", line(quota));
const long = "Lỗi " + "rất dài ".repeat(40);
ok(T.failLine(long).length <= 120 && T.failLine(long).endsWith("…"), "dài quá thì cắt, có dấu …", T.failLine(long).length);
const info = T.failInfo("TypeError: x is not a function\n    at f (a.js:1:2)");
ok(info.detail?.includes("TypeError") && !/TypeError/.test(info.text), "lỗi lập trình: câu đọc được, nguyên văn ở phần chi tiết", JSON.stringify(info));
ok(T.failInfo("Credit balance is too low", (s) => E.isForeign(s, s, "vi")).text === E.FOREIGN_ERR, "lỗi tiếng Anh của hãng trên giao diện tiếng Việt: câu chung");
for (const raw of ["fetch failed", "spawn claude ENOENT", "", "CLI killed by SIGKILL", "TypeError: x"])
  ok(!/[ăâđêôơư]/i.test(T.failLine(en(T.failInfo(raw).text))), `có bản tiếng Anh: ${raw || "(trống)"}`, en(T.failInfo(raw).text));
for (const raw of ["529 overloaded_error: Overloaded.", "API: rate_limit_error", "503 Service Unavailable"])
  ok(T.rawCode(raw), "mã máy không làm tiêu đề, kể cả trên giao diện tiếng Anh: " + raw);
for (const s of ["Credit balance is too low", quota, "The model stopped after 529 steps."])
  ok(!T.rawCode(s), "câu đọc được thì giữ: " + s);

console.log("2. Kết quả đang mở: khi nào có nút Chạy lại");
// Lần chưa xong nào còn cần người dùng thì máy chủ quyết (stuckRuns, tests/api/autopilot-needs.test.mjs).
ok(T.canRunAgain({ status: "error", kind: "task" }) && T.canRunAgain({ status: "done", kind: "task" }),
  "lần đã kết thúc: có nút");
ok(!T.canRunAgain({ status: "running" }) && !T.canRunAgain({ status: "waiting" }), "đang chạy, đang chờ: không có nút");
ok(!T.canRunAgain({ status: "error", kind: "notice" }) && !T.canRunAgain({ status: "done", kind: "action" }),
  "thông báo, việc đã duyệt: không có nút");
ok(T.isExpired({ status: "expired" }) && T.isExpired({ status: "error", error: T.TOO_OLD })
  && !T.isExpired({ status: "error", error: "fetch failed" }),
"kết quả quá cũ (cả dòng cũ còn ghi status error) là hết hạn, không phải lỗi");
ok(Object.prototype.hasOwnProperty.call(D.VI2EN, T.TOO_OLD) && Object.prototype.hasOwnProperty.call(D.VI2EN, T.NO_REASON) && Object.prototype.hasOwnProperty.call(D.VI2EN, "Kết quả đã quá cũ, không còn lưu"), "có bản tiếng Anh cho câu hết hạn và câu không rõ lý do");

console.log("3. Chữ trên giao diện (cách hiện trên dòng và phần mở ra: tests/ui/autopilot-offline.mjs)");
for (const s of ["Lần chạy gần nhất chưa xong", "Chạy lại", "Xem nguyên văn lỗi"]) ok(Object.prototype.hasOwnProperty.call(D.VI2EN, s), `có bản tiếng Anh: ${s}`);

console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
