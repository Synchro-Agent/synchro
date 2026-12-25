// Trần chi mỗi ngày của khóa API chung: 30 tài khoản cùng tiêu không vượt trần tổng, lời báo đủ ý ở hai ngôn ngữ,
// quản trị viên không bị chặn, xóa tài khoản không đưa trần về 0, lời gọi không gắn tài khoản phải lộ ra ở nhật ký.
// Chạy thật usage.ts trên cơ sở dữ liệu tạm, không cần máy chủ.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x).slice(0, 700)); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-total-"));
process.env.DATA_DIR = path.join(tmp, "data");
process.env.DATA_KEY = "shared-total-key";
process.env.ADMIN_EMAILS = "owner@total.test";
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const { usage: U, limitmsg: L, authstore: AS, purge: P, "i18n-dict": D } =
  await loadTs(["usage", "limitmsg", "authstore", "purge", "i18n-dict"]);
const en = (s) => { for (const [re, f] of D.RULES_EN) { const m = s.match(re); if (m) return f(m); } return null; };
const VI_ONLY = /[ạảãâấầậẩẫăắằặẳẵẹẻẽêếềệểễỉĩịọỏõôốồộổỗơớờợởỡụủũưứừựửữỳỵỷỹđ]/i;

const MODEL = "anthropic/claude-sonnet-5-5";
// Một lượt 100.000 token đầu ra của model này.
const TURN = { input_tokens: 10, output_tokens: 100_000 };
const turnUsd = U.costOf({ input: 10, output: 100_000, cacheRead: 0, cacheWrite: 0 }, U.priceOf(MODEL));
const spend = (u) => U.withUsage(u.id, "chat", () => U.recordUsage(MODEL, TURN));
const member = (i) => AS.createUser({ email: `m${i}@total.test`, name: `M${i}`, verified: true });

console.log("1. Mặc định và cấu hình");
const def = U.getConfig();
ok(def.daily === null && def.total > 0, "có sẵn trần tổng, không tự đặt trần ngày cho từng người", JSON.stringify(def));
const rows = U.usageState(member("new")).limits.map((l) => l.key);
ok(rows.join() === "session,weekly", "chưa ai đặt gì: chỉ có hạn mức phiên và tuần", rows.join());
U.setConfig({ session: null, weekly: null, daily: null, total: 10 });
ok(U.getConfig().total === 10 && U.getConfig().session === null, "quản trị viên đổi được");
U.setConfig({ total: "abc" });
ok(U.getConfig().total === 10, "giá trị lạ không đổi trần");

console.log("2. 30 tài khoản cùng chạy");
const people = Array.from({ length: 30 }, (_, i) => member(i));
const owner = AS.createUser({ email: "owner@total.test", name: "Owner", verified: true });
for (let i = 0; i < 5; i++) spend(owner);
ok(U.totalState().used === 0, "quản trị viên tiêu không tính vào trần chung", U.totalState().used);
// Mỗi vòng cả 30 người cùng xin chạy, tối đa 5 lượt cùng lúc: kiểm hạn mức trước, ghi chi phí khi lượt xong.
const LANES = 5;
let started = 0, refused = 0;
for (let round = 0; round < 5; round++) {
  for (let i = 0; i < people.length; i += LANES) {
    const go = people.slice(i, i + LANES).filter((u) => (U.overLimit(u) ? (refused++, false) : true));
    started += go.length;
    go.forEach(spend);
  }
}
const used = U.totalState().used;
ok(used >= 10 && used < 10 + LANES * turnUsd, `dừng ở trần, chỉ các lượt đang chạy kịp xong (${used} USD)`, used);
ok(refused > 0 && started < 150, "các lượt sau bị từ chối", `${started}/${refused}`);

console.log("3. Lời báo");
const fresh = member("fresh");
for (const alt of ["pick", "plans", "code", "task"]) {
  const m = U.overLimit(fresh, alt) ?? "";
  const e = en(m) ?? "";
  ok(Object.values(L.limitParts(m)).every(Boolean) && /mọi tài khoản/.test(m), `${alt}: nói trần nào, bao giờ hồi, làm gì`, m);
  ok(!!e && Object.values(L.limitParts(e)).every(Boolean) && !VI_ONLY.test(e), `${alt}: bản tiếng Anh đủ ý`, e);
}
ok(U.overLimit(owner) === null, "quản trị viên vẫn chạy được");
U.setOverride(fresh.id, { session: null, weekly: null, daily: null });
ok(U.overLimit(fresh) !== null, "gỡ hạn mức riêng của một người không gỡ được trần chung");
U.setConfig({ admins: true });
ok(U.overLimit(owner) !== null, "bật áp dụng cho quản trị viên thì họ cũng theo trần chung");
U.setConfig({ admins: false });

console.log("4. Xóa tài khoản rồi đăng ký lại");
const before = U.totalState().used;
for (const u of people) { U.keepDaySpend(u.id); P.purgeRows(u.id); AS.db().prepare("DELETE FROM users WHERE id = ?").run(u.id); }
ok(Math.abs(U.totalState().used - before) < 0.001, "phần đã tiêu hôm nay vẫn còn", `${before} → ${U.totalState().used}`);
U.keepDaySpend(owner.id);
ok(Math.abs(U.totalState().used - before) < 0.001, "xóa quản trị viên không cộng thêm vào trần chung");

console.log("5. Bỏ trần, ngày mới");
U.setConfig({ total: null });
ok(U.overLimit(fresh) === null, "để trống là không giới hạn");
U.setConfig({ total: 0 });
ok(U.overLimit(fresh) !== null, "đặt 0 là tắt khóa chung với tài khoản thường");
U.setConfig({ total: 10 });
const realNow = Date.now;
Date.now = () => realNow() + 86_400_000;
ok(U.overLimit(fresh) === null && U.totalState().used === 0, "sang ngày UTC mới thì chạy lại được");
Date.now = realNow;

console.log("6. Lời gọi không gắn với tài khoản");
const lines = [], error = console.error;
console.error = (...a) => lines.push(a.map(String).join(" "));
U.recordUsage(MODEL, TURN);
U.recordUsage(MODEL, { input_tokens: 0, output_tokens: 0 });
console.error = error;
ok(lines.length === 1 && lines[0].includes(MODEL), "ghi một dòng lỗi cho lời gọi có tốn token", lines.join("\n"));

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
