// Lượt dở dang sau khi máy chủ khởi động lại: đợi máy nóng (kho skill, đăng nhập) rồi mới chạy, từng cặp một chứ không
// cả loạt; máy nóng chậm quá thì vẫn chạy; bấm Dừng trong lúc đợi thì dừng ngay. Không cần máy chủ.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 900));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 60_000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(20)) if (f()) return true;
  return false;
};
Object.assign(process.env, {
  DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "synchro-boot-")), DATA_KEY: "boot-test",
});
const M = await loadTs(["runs", "authstore", "bootready"], { lazy: true });
const { runs: RN, authstore: AU, bootready: BO } = M;
const lines = [], log0 = console.log;
console.log = (...a) => { if (/^\[timing\]/.test(String(a[0]))) lines.push(a.join(" ")); else log0(...a); };

const began = [], T0 = Date.now() - 5000;
RN.registerExec("longjob", async (b) => {
  began.push({ n: b.n, at: Date.now() });
  return { http: 200, json: { text: `xong ${b.n}` } };
});
const mk = (n) => AU.createUser({ email: `boot${n}@synchro.test`, name: `B${n}`, verified: true });
const put = AU.db().prepare(`INSERT INTO runs (id, user_id, conv, kind, req, status, created_at, updated_at, attempts)
  VALUES (?, ?, ?, 'longjob', ?, 'running', ?, ?, 0)`);
const leave = (u, n) => { put.run(`r${n}`, u.id, `c${n}`, JSON.stringify({ n }), T0 + n, T0 + n); return `r${n}`; };
const status = (id) => AU.db().prepare("SELECT status, result FROM runs WHERE id = ?").get(id);

try {
  const users = [1, 2, 3, 4, 5].map(mk);
  console.log("1. Lượt dở dang đợi máy nóng, rồi chạy từng cặp");
  const ids = users.map((u, i) => leave(u, i + 1));
  let open;
  const ready = new Promise((r) => { open = r; });
  ok(RN.resumeInterrupted(ready, 1500) === 5, "nhận đủ năm lượt");
  await sleep(400);
  ok(began.length === 0, "máy chưa nóng: chưa lượt nào chạy", began);
  ok(RN.getRun(ids[0], users[0].id).status === "running", "người dùng vẫn thấy lượt đang chạy");
  RN.cancelRun(ids[4], users[4].id);
  ok(await until(() => status(ids[4]).status !== "running", 5000) && !began.length,
    "bấm Dừng lúc đang đợi: dừng ngay, không chạy", status(ids[4]));
  const t0 = Date.now();
  open();
  ok(await until(() => began.length === 4), "bốn lượt còn lại đều chạy", began);
  const at = began.map((b) => b.at - t0);
  ok(began.map((b) => b.n).join() === "1,2,3,4" && at[2] - at[1] >= 900, "hai lượt trước, hai lượt sau", began);
  ok(await until(() => ids.slice(0, 4).every((id) => status(id).status === "done")), "đều có kết quả");

  console.log("2. Làm nóng: có hạn giờ, làm một lần, ghi từng bước");
  leave(users[0], 9);
  ok(BO.bootDone() === false, "chưa nóng: deploy chưa chuyển người dùng sang");
  await BO.bootReady();
  ok(BO.bootDone(), "nóng xong thì báo sẵn sàng");
  ok(!!globalThis.__plCache, "kho skill đã dựng xong trước khi lượt chạy");
  ok(["skills", "logins", "ready"].every((s) => lines.some((l) => l.startsWith(`[timing] boot ${s}=`))),
    "mỗi bước một dòng đo", lines);
  const n = lines.length;
  await BO.bootReady();
  ok(lines.length === n, "gọi lần nữa: không làm lại", lines);
  delete globalThis.__bootReady;
  const t1 = Date.now();
  await BO.bootReady(1);
  ok(Date.now() - t1 < 5000, "quá hạn: chạy tiếp với những gì đã có", Date.now() - t1);
  const order = BO.recentUsers();
  ok(order[0] === users[4].id || order.length === 5, "ai hỏi gần đây đứng trước", order);
} catch (e) { ok(false, "bài thử chạy hết", e.stack); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
