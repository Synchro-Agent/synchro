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

console.log("2. Khi nào có nút Chạy lại trên dòng");
const it = (run, task, status, at, kind = "task") => ({ run, task, status, at, kind });
const failed = it("r1", "t1", "error", 100);
ok(T.canRerun(failed, [failed], true), "lần chạy lỗi, việc còn: có nút");
ok(!T.canRerun(failed, [failed], false), "việc đã xóa: không có nút");
ok(!T.canRerun(it("r2", "t1", "done", 100), [], true) && !T.canRerun(it("r3", "t1", "running", 100), [], true), "xong / đang chạy: không có nút");
ok(!T.canRerun(it("n1", "", "error", 100, "notice"), [], true) && !T.canRerun(it("a1", "t1", "error", 100, "action"), [], true), "thông báo / việc đã duyệt: không có nút");
ok(!T.canRerun(failed, [failed, it("r4", "t1", "running", 200)], true), "đã chạy lại (lần mới hơn đang chạy): nút trên dòng cũ ẩn");
ok(!T.canRerun(failed, [failed, it("w", "t1", "waiting", 150)], true), "đang chờ Chrome để chạy lần mới: nút ẩn");
ok(T.canRerun(failed, [failed, it("r5", "t1", "done", 50), it("r6", "t2", "done", 300), it("a2", "t1", "done", 400, "action")], true), "lần cũ hơn, việc khác, việc đã duyệt không làm ẩn nút");
const gone = { ...it("r7", "t1", "expired", 300), error: T.TOO_OLD }, goneOld = { ...it("r8", "t1", "error", 300), error: T.TOO_OLD };
ok(T.isExpired(gone) && T.isExpired(goneOld) && !T.isExpired(failed), "kết quả quá cũ (cả dòng cũ còn ghi status error) là hết hạn, không phải lỗi");
ok(!T.canRerun(gone, [gone], true), "kết quả quá cũ: không có nút Chạy lại");
ok(Object.prototype.hasOwnProperty.call(D.VI2EN, T.TOO_OLD) && Object.prototype.hasOwnProperty.call(D.VI2EN, T.NO_REASON) && Object.prototype.hasOwnProperty.call(D.VI2EN, "Kết quả đã quá cũ, không còn lưu"), "có bản tiếng Anh cho câu hết hạn và câu không rõ lý do");

console.log("3. Chữ trên giao diện (cách hiện trên dòng và phần mở ra: tests/ui/autopilot-offline.mjs)");
for (const s of ["Lỗi", "Chạy lại", "Chi tiết kỹ thuật"]) ok(Object.prototype.hasOwnProperty.call(D.VI2EN, s), `có bản tiếng Anh: ${s}`);

console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
