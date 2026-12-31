// Trục giờ của Autopilot (server/apview.ts): vạch của các lần đã chạy, lần mới nhất của từng việc, các giờ sắp chạy, và mở
// đúng một kết quả cũ theo mã lượt.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 500));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-apview-"));
Object.assign(process.env, { DATA_DIR: tmp, SYNCHRO_ENGINE_HOME: path.join(tmp, "engine"), DATA_KEY: "ap-key" });
const { authstore: A, tasks: T, runs: R, apview: V } = await loadTs(["authstore", "tasks", "runs", "apview"]);
const HOUR = 3_600_000, now = Date.now();
try {
  const u = A.createUser({ email: "v@synchro.test", name: "V", verified: true });
  const v = A.createUser({ email: "w@synchro.test", name: "W", verified: true });
  R.getRun("", u.id);
  const mk = (title, schedule) => T.createTask(u.id, { title, prompt: "Làm", schedule: { tz: "UTC", ...schedule } });
  const six = mk("Mỗi sáu giờ", { kind: "hourly", every: 6 }), off = mk("Tạm dừng", { kind: "daily", time: "08:00" });
  T.updateTask(u.id, off.id, { enabled: false });
  const add = (id, task, at, status, text = "") => A.db().prepare(`INSERT INTO task_runs
    (run_id, task_id, owner, title, at, read, kind, result) VALUES (?, ?, ?, 'x', ?, 0, 'run', ?)`)
    .run(id, task, u.id, at, JSON.stringify({ status, text, end: at + 5000 }));
  add("r-old", six.id, now - 40 * HOUR, "done", "Cũ rồi.");
  add("r-bad", six.id, now - 10 * HOUR, "error");
  add("r-new", six.id, now - 4 * HOUR, "done", "Giá giảm 2%.\n\nChi tiết");

  const day = V.apView(u.id, { back: 18, ahead: 18 }, now);
  ok(day.marks.map((m) => m.run).join() === "r-new,r-bad", "chỉ có vạch trong 18 giờ qua", day.marks);
  ok(day.marks[1].status === "error" && !("text" in day.marks[0]), "vạch có trạng thái, không có chữ kết quả", day.marks);
  ok(day.latest[six.id]?.line === "Giá giảm 2%." && !day.latest[off.id], "kết quả gần nhất của từng việc", day.latest);
  ok(day.fires[six.id]?.length === 2, "việc mỗi sáu giờ, vừa tạo: hai lần trước khi hết 18 giờ", day.fires);
  ok(day.fires[six.id][0] === T.getTask(u.id, six.id).next_run_at, "lần đầu đúng giờ bộ hẹn giờ sẽ chạy", day.fires);
  ok(!day.fires[off.id], "việc đang tạm dừng không có giờ sắp chạy", day.fires);
  const week = V.apView(u.id, { back: 96, ahead: 96 }, now);
  ok(week.marks.length === 3 && week.fires[six.id].length === 15, "góc nhìn tuần: bốn ngày trước, bốn ngày sau",
    [week.marks.length, week.fires[six.id].length]);
  ok(V.apView(u.id, { back: "x", ahead: 1e9 }, now).fires[six.id].length === 27, "số giờ lạ: về mặc định, tối đa bảy ngày");
  ok(!V.apView(v.id, {}, now).marks.length, "người khác không thấy vạch nào");

  ok(V.oneItem(u.id, "r-old")?.line === "Cũ rồi.", "mở một kết quả cũ theo mã lượt", V.oneItem(u.id, "r-old"));
  ok(V.oneItem(v.id, "r-old") === null && V.oneItem(u.id, "khong-co") === null, "của người khác hay không còn: null");
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
