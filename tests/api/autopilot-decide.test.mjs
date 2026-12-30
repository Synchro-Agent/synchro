// Autopilot: quyết thay cho việc đang chờ Chrome, thử lại công cụ đã duyệt mà lỗi, mức nỗ lực riêng của việc, đã dùng
// gì,
// và lịch sử các lần chạy của một việc. Lượt chạy thật, bộ chạy chat là hàm của bài thử.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const J = JSON.stringify;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 500));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-apdecide-"));
Object.assign(process.env, { DATA_DIR: tmp, SYNCHRO_ENGINE_HOME: path.join(tmp, "engine"), DATA_KEY: "ap-key" });
const { authstore: A, tasks: T, runs: R, "shared/apline": L } =
  await loadTs(["authstore", "tasks", "runs", "shared/apline"]);
const warn0 = console.warn, err0 = console.error;
// Bài thử không nạp bộ chạy chat thật; bộ chạy lượt ghi lại điều đó mỗi lần.
console.warn = console.error = () => {};
const refused = (p) => p.then(() => null, (e) => ({ status: e.status, message: e.message }));
const idle = async () => { for (let i = 0; i < 300 && R.liveRunCount(); i++) await new Promise((r) => setTimeout(r,
  10)); };

try {
  const u = A.createUser({ email: "d@synchro.test", name: "D", verified: true }), d = A.db(), sent = [];
  const other = A.createUser({ email: "o@synchro.test", name: "O", verified: true });
  R.getRun("", u.id);
  R.registerExec("chat", async (body) => {
    sent.push(body);
    for (const t of ["Đang tìm trên web “FPT”", "Đang tìm trên web “VNM”", "Đang dùng Google Sheets · append_row"]) {
      R.progress("tool", t);
    }
    return { http: 200, json: { text: "FPT tăng 2,1%.\n\nChi tiết" } };
  });
  const make = (title, o = {}) => T.createTask(u.id, { title, prompt: "Làm", ...o,
    schedule: { kind: "daily", time: "08:00", tz: "Asia/Ho_Chi_Minh" } });
  const raw = (id) => d.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
  const wait = (id) => d.prepare("UPDATE tasks SET wait_since = ? WHERE id = ?").run(Date.now() - 60_000, id);

  console.log("1. Việc đang chờ Chrome");
  const a = make("A", { browser: "user" });
  ok((await refused(T.endWait(u.id, a.id, "run")))?.status === 409, "không còn chờ thì từ chối, không chạy thêm");
  wait(a.id);
  ok((await refused(T.endWait(other.id, a.id, "run")))?.status === 404, "người khác không quyết thay được");
  const two = await Promise.all([1, 2].map(() => T.endWait(u.id, a.id, "run").catch((e) => e.status)));
  await idle();
  ok(two.filter((x) => x.run).length === 1 && two.includes(409), "bấm đúp: chạy đúng một lượt", two);
  ok(sent.length === 1 && sent[0].task.chrome === false && /không chờ Chrome/.test(sent[0].system),
    "lượt đó biết phải dùng trình duyệt của Synchro", sent[0]?.task);
  ok(!raw(a.id).wait_since && raw(a.id).enabled && raw(a.id).next_run_at > Date.now(), "lịch vẫn như cũ");
  wait(a.id);
  const skip = await T.endWait(u.id, a.id, "skip");
  await T.tick();
  ok(!skip.run && sent.length === 1 && !raw(a.id).wait_since && raw(a.id).enabled, "bỏ lần này: không chạy, lịch còn",
    skip);

  console.log("2. Mức nỗ lực riêng của việc");
  ok(sent[0].effort === "auto" && a.effort === null, "chưa chọn thì để Synchro chọn", sent[0].effort);
  const b = make("B", { effort: "high" });
  ok(b.effort === "high" && make("B2", { effort: "vô cùng" }).effort === null, "lưu mức đã chọn, bỏ mức không có thật");
  await T.runNow(u.id, b.id); await idle();
  ok(sent.at(-1).effort === "high", "lần chạy dùng đúng mức đó", sent.at(-1).effort);
  ok(T.updateTask(u.id, b.id, { title: "B mới" }).effort === "high", "đổi tên thì mức nỗ lực giữ nguyên");
  ok(T.updateTask(u.id, b.id, { effort: "auto" }).effort === null, "chọn lại Tự động");

  console.log("3. Đã dùng gì và các lần chạy");
  T.archiveInbox();
  const it = T.inbox(u.id).items.find((x) => x.task === b.id);
  ok(JSON.stringify(it?.used) === JSON.stringify([{ k: "search", n: 2 }, { k: "connector", n: 1,
    name: "Google Sheets" }]),
    "lưu gọn cùng kết quả", it?.used);
  d.prepare("DELETE FROM run_events").run();
  ok(T.inbox(u.id).items.find((x) => x.task === b.id)?.used?.length === 2, "nhật ký đã dọn thì vẫn còn");
  d.prepare(`INSERT INTO task_runs (run_id, task_id, owner, title, at, kind, read, retried, result)
    VALUES ('old', ?, ?, 'B', 1000, 'run', 1, 2,
      ?)`).run(b.id, u.id, JSON.stringify({ status: "error", error: "529" }));
  const runs = T.taskRuns(u.id, b.id);
  ok(runs.length === 2 && runs[0].line === "FPT tăng 2,1%." && runs[0].end >= runs[0].at && runs[0].text === undefined,
    "mới nhất trước, có câu đầu và lúc xong, không kèm cả bài", runs);
  ok(runs[1].status === "error" && runs[1].error === "529" && runs[1].read, "lần lỗi có lý do", runs[1]);
  ok(T.taskRuns(u.id, b.id, 1).length === 1, "giới hạn số lần");
  let no = 0;
  try { T.taskRuns(other.id, b.id); } catch (e) { no = e.status; }
  ok(no === 404, "người khác không xem được", no);

  console.log("4. Đã cho phép mà công cụ báo lỗi");
  const p = T.propose(u.id, { task: b.id, run: null, kind: "tool", key: "k", title: "k", summary: "", payload: {} });
  T.claimProposal(u.id, p.id, "running");
  ok(!T.claimProposal(u.id, p.id, "running"), "đang làm: không nhận thêm lệnh nào");
  T.settleProposal(u.id, p.id, "failed", "Lỗi");
  ok(T.claimProposal(u.id, p.id, "running") && !T.claimProposal(u.id, p.id, "running"), "thử lại được, đúng một lần");
  T.settleProposal(u.id, p.id, "failed", "Lỗi");
  ok(T.claimProposal(u.id, p.id, "rejected") && T.getProposal(u.id, p.id).status === "rejected", "hoặc bỏ qua");

  console.log("5. Câu đã làm tiêu đề không lặp lại trong bài");
  const more = "Khối lượng cao hơn trung bình hai mươi phiên, ".repeat(4).trim();
  for (const [text, want] of [
    ["FPT tăng 2,1%.\n\nChi tiết", "Chi tiết"], [`FPT tăng 2,1%. ${more}\n\nThêm`, `${more}\n\nThêm`],
    [`# Báo cáo\n\n**FPT tăng 2,1% trong phiên sáng nay.** ${more}`, `# Báo cáo\n\n${more}`],
    ["- FPT tăng 2,1%.\n- VNM đi ngang.", "- FPT tăng 2,1%.\n- VNM đi ngang."], ["FPT tăng 2,1%.", ""],
  ]) ok(L.afterLine(text, L.firstLine(text)) === want, J(want), L.afterLine(text, L.firstLine(text)));
  const long = "từ ".repeat(100);
  ok(L.afterLine(long, L.firstLine(long)) === long, "câu quá dài bị cắt ở tiêu đề: bài vẫn đủ chữ");
} finally {
  console.warn = warn0; console.error = err0;
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
