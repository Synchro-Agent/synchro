// Đề xuất Autopilot đang làm mà máy chủ tắt giữa chừng: tự về "chờ duyệt" để duyệt lại được, việc đã chạy rồi thì không
// mời duyệt lần hai. Và bộ hẹn giờ: một việc lỗi không chặn việc khác, việc chưa bắt đầu được thì không mất.
// Cơ sở dữ liệu tạm, không gọi model nào, không cần dev:mock.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-proprec-"));
Object.assign(process.env, { DATA_DIR: tmp, SYNCHRO_ENGINE_HOME: path.join(tmp, "engine"), DATA_KEY: "prop-key" });
const err0 = console.error, warn0 = console.warn;
console.error = console.warn = () => {};
const mods = await loadTs(["authstore", "tasks", "automate", "runs", "skillstore", "shared/i18n-dict"]);
const { authstore: AU, tasks: T, automate: AT, "shared/i18n-dict": DICT } = mods;
const d = AU.db();
const u = AU.createUser({ email: "prop@synchro.test", name: "P", verified: true });
const MIN = 60_000;
const md = (n) => `---\nname: ${n}\ndescription: Dùng khi cần viết báo cáo tuần theo mẫu.\n---\n`
  + `# ${n}\n\nViết báo cáo tuần theo mẫu.\n`;
const prop = (kind, key, payload) =>
  T.propose(u.id, { task: null, run: null, kind, key, title: key, summary: "s", payload }).id;
/** Tiến trình tắt ngay sau khi giành đề xuất: dòng nằm lại ở "running" từ ago phút trước. */
const cut = (id, ago) => {
  T.claimProposal(u.id, id, "running");
  d.prepare("UPDATE proposals SET decided_at = ? WHERE id = ?").run(Date.now() - ago * MIN, id);
};
const get = (id) => T.getProposal(u.id, id);

try {
  console.log("1. Đề xuất skill kẹt ở 'đang làm'");
  const a = prop("skill", "bao-cao-tuan", { name: "bao-cao-tuan", skill_md: md("bao-cao-tuan"), files: [] });
  const b = prop("skill", "bien-ban", { name: "bien-ban", skill_md: md("bien-ban"), files: [] });
  cut(a, 60 * 24 * 39);
  cut(b, 2);
  await T.tick();
  ok(get(a).status === "pending", "nhịp đầu sau khi khởi động: trở lại chờ duyệt", get(a));
  ok(T.listProposals(u.id).some((p) => p.id === a), "hiện lại ở mục Cần duyệt");
  const why = get(a).result;
  ok(why?.startsWith("Lỗi:") && !!DICT.VI2EN[why], "kèm lý do, có cả bản tiếng Anh", why);
  ok(get(b).status === "running", "đề xuất vừa bấm duyệt (tiến trình khác có thể còn đang làm) thì để yên", get(b));
  await T.tick(Date.now() + 20 * MIN);
  ok(get(b).status === "pending", "quá thời gian chờ thì cũng trở lại chờ duyệt", get(b));
  const r = await AT.decideProposal(u, a, "approve");
  ok(r.proposal.status === "done" && /bao-cao-tuan/.test(r.proposal.result), "duyệt lại thì tạo được skill",
    r.proposal);

  console.log("2. Việc đã duyệt đã chạy rồi mới bị ngắt");
  const c = prop("action", "Gửi bản tin", { instructions: "Gửi bản tin" });
  cut(c, 30);
  d.prepare(`INSERT INTO task_runs (run_id, task_id, owner, title, at, kind)
    VALUES ('run_x', 'manual', ?, ?, ?, 'action')`)
    .run(u.id, "Đã duyệt: Gửi bản tin", Date.now() - 29 * MIN);
  const e = prop("action", "Đăng bài", { instructions: "Đăng bài" });
  cut(e, 30);
  T.recoverProposals();
  ok(get(c).status === "done", "đã có lượt chạy: chốt là đã làm, không mời gửi lần hai", get(c));
  ok(get(e).status === "pending", "chưa có lượt chạy: trở lại chờ duyệt", get(e));

  console.log("3. Bộ hẹn giờ");
  const plan = { title: "Việc", prompt: "Tóm tắt tin", schedule: { kind: "daily", time: "08:00",
    tz: "Asia/Ho_Chi_Minh" } };
  const t1 = T.createTask(u.id, { ...plan, title: "Hỏng" }), t2 = T.createTask(u.id, { ...plan, title: "Tốt" });
  const now = Date.now();
  d.prepare("UPDATE tasks SET schedule = '{', next_run_at = ? WHERE id = ?").run(now - 2000, t1.id);
  d.prepare("UPDATE tasks SET next_run_at = ? WHERE id = ?").run(now - 1000, t2.id);
  await T.tick(now).catch(() => {});
  const ran = (id) => d.prepare("SELECT COUNT(*) AS n FROM task_runs WHERE task_id = ?").get(id).n;
  ok(ran(t2.id) === 1, "việc có lịch hỏng không chặn việc sau nó", ran(t2.id));
  // Việc chạy một lần, đúng lúc cơ sở dữ liệu không ghi được lượt chạy.
  const t3 = T.createTask(u.id, { ...plan, title: "Một lần", schedule: { kind: "once", tz: "Asia/Ho_Chi_Minh" } });
  d.prepare("UPDATE tasks SET next_run_at = ?, enabled = 1 WHERE id = ?").run(now - 1000, t3.id);
  d.exec("CREATE TRIGGER no_runs BEFORE INSERT ON runs BEGIN SELECT RAISE(ABORT, 'database is locked'); END");
  await T.tick(now).catch(() => {});
  d.exec("DROP TRIGGER no_runs");
  const row = d.prepare("SELECT enabled, next_run_at AS at FROM tasks WHERE id = ?").get(t3.id);
  ok(ran(t3.id) === 0 && row.enabled === 1 && row.at > now, "chưa bắt đầu được: hẹn lại, không mất việc", row);
  await T.tick(row.at + 1);
  ok(ran(t3.id) === 1, "lần hẹn lại thì chạy");
} finally {
  console.error = err0; console.warn = warn0;
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
