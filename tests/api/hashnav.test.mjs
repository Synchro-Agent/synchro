// Địa chỉ #s=<mục> của Cài đặt (R5, R6, LIVE-8): giải mã an toàn, push khi mở / replace khi đổi mục / back khi đóng về trang cũ,
// mục đổi trong Cài đặt báo lên trang. Không cần máy chủ.
import fs from "node:fs";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x)); };
const { hashnav: H } = await loadTs(["hashnav"]);

ok(H.decodeSettingsTab("%") === "General" && H.decodeSettingsTab("%E0") === "General", "R6: mã hóa hỏng về General, không ném lỗi");
ok(H.decodeSettingsTab("Synchro%20Code") === "Synchro Code" && H.decodeSettingsTab("") === "General", "giải mã tên có dấu cách, rỗng về General");
ok(H.settingsHash("This Mac") === "#s=This%20Mac", "địa chỉ mã hóa, so được với location.hash");
ok(H.hashStep("#c=17", "#s=General", null, false) === "push", "LIVE-8: mở Cài đặt từ đoạn chat thêm mục lịch sử");
ok(H.hashStep("#s=General", "#s=Usage", "#c=17", false) === "replace", "R5: đổi mục chỉ thay địa chỉ");
ok(H.hashStep("#s=Usage", "#c=17", "#c=17", false) === "back", "đóng về đúng trang cũ: history.back()");
ok(H.hashStep("#s=Usage", "#v=code", "#c=17", false) === "replace", "đóng để sang trang khác: replace, không lùi về trang cũ");
ok(H.hashStep("#s=Usage", "#c=17", null, false) === "replace", "Cài đặt mở từ liên kết: đóng thì replace");
ok(H.hashStep("#v=bogus", "", null, true) === "replace" && H.hashStep("", "#v=code", null, false) === "push", "R6: lần ghi đầu replace, sau đó push");
ok(H.hashStep("#c=1", "#c=1", null, false) === "none", "đã khớp: không làm gì");

ok(H.viewHash("projects", 17) === "#v=projects&p=17" && H.viewHash("projects", null) === "#v=projects",
  "địa chỉ của một dự án có mã dự án");
const at = (h) => JSON.stringify(H.readViewHash(h));
ok(at(H.viewHash("projects", 17)) === '{"view":"projects","project":17}' && at("#v=brain") === '{"view":"brain","project":null}',
  "tải lại trang: đọc lại đúng mục, đúng dự án", at("#v=projects&p=17"));
ok([at("#v=projects&p=x"), at("#v=projects&p="), at("#c=1"), at("")].every((x) => x === "null"), "địa chỉ hỏng: bỏ qua");

ok(["Skill Hub", "Skills", "Plugins"].every((x) => H.settingsPage(x) === "hub")
  && H.settingsPage("Connectors") === "connectors" && H.settingsPage("General") === null, "mục cũ của Kho kỹ năng và Connectors trỏ tới trang riêng");

const page = fs.readFileSync("ui/home.tsx", "utf8"), mo = fs.readFileSync("ui/modals.tsx", "utf8");
ok(!/decodeURIComponent\(h\.slice\(3\)\)/.test(page), "page.tsx không còn giải mã #s= trần");
ok(/<Settings initial=\{settingsTab\} onTab=\{setSettingsTab\}/.test(page) && !/<Settings key=\{settingsTab\}/.test(page), "Settings báo mục lên trang, không gắn lại khi đổi mục");
ok(/const setTab = \(t: string\) => \{ setTabState\(t\); onTab\?\.\(t\); \}/.test(mo) && /useEffect\(\(\) => \{ setTabState\(initial\); \}, \[initial\]\)/.test(mo), "Settings: đổi mục gọi onTab, mở từ ngoài thì theo initial");
ok(/if \(!known\) setTab\("General"\)/.test(mo), "R6: mục lạ / không được phép về General");
ok(H.settingsRedirect("Synchro%20Code") === "/code#settings" && H.settingsRedirect("General") === null
  && H.settingsRedirect("%E0") === null, "địa chỉ cũ của mục Synchro Code chuyển sang Cài đặt của không gian Code");

console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
