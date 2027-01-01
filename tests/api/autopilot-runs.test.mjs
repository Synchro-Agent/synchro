// Autopilot, phần bộ hẹn giờ và lượt chạy thật (bộ chạy chat được thay bằng hàm của bài thử, không gọi model nào):
// việc hẹn giờ thiếu ngày không chạy ngay; việc đang chờ Chrome sửa được mà không mất; lượt lỗi đã làm việc có tác động
// ra ngoài không tự chạy lại; dừng và xóa việc thì lượt đang chạy dừng thật; nhớ kết quả cũ hơn 7 ngày; đề xuất khác
// nhau không bị coi là trùng; model lên kế hoạch lỗi thì không tự biến việc một lần thành việc hằng ngày.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-apruns-"));
const MAIL = path.join(tmp, "mail");
Object.assign(process.env, {
  DATA_DIR: tmp, SYNCHRO_ENGINE_HOME: path.join(tmp, "engine"), DATA_KEY: "ap-key", MAIL_CAPTURE_DIR: MAIL,
  APP_URL: "https://synchro.test", SYNCHRO_TASK_RETRY_MS: "1",
});
const err0 = console.error, warn0 = console.warn;
console.error = console.warn = () => {};
const mods = await loadTs(["authstore", "tasks", "automate", "runs", "tasktools", "sendlock",
  "shared/i18n-dict"]);
const { authstore: A, tasks: T, automate: AT, runs: R, tasktools: TT, sendlock: LK, "shared/i18n-dict": DICT } = mods;
// Câu cố định nằm trong VI2EN; câu có phần thay đổi (ghi chú nêu việc đã làm) dịch bằng luật RULES_EN.
const en = (s) => !!DICT.VI2EN[s] || DICT.RULES_EN.some(([re]) => re.test(s));
const d = A.db();
const HCM = "Asia/Ho_Chi_Minh", DAY = 86_400_000;
const u = A.createUser({ email: "ap@synchro.test", name: "A", verified: true });
const throws = (f) => { try { f(); return ""; } catch (e) { return String(e.message); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 5000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(10)) if (f()) return true;
  return false;
};
const raw = (id) => d.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
const runsOf = (id) => d.prepare("SELECT * FROM task_runs WHERE task_id = ? ORDER BY at, rowid").all(id);
const item = (run) => T.inbox(u.id).items.find((x) => x.run === run);
const mails = () => (fs.existsSync(MAIL) ? fs.readdirSync(MAIL) : []).length;

// Bộ chạy chat của bài thử: mỗi việc (tên việc nằm trong lời nhắc) có cách chạy riêng.
const how = new Map(), asks = new Map();
R.registerExec("chat", async (body) => {
  const title = /Việc: (.+)/.exec(body.system)?.[1] ?? "";
  asks.set(title, body);
  return (how.get(title) ?? (async () => ({ http: 200, json: { text: "Xong" } })))(body);
});
const make = (title, schedule, o = {}) => T.createTask(u.id, { title, prompt: "Làm việc", schedule, ...o });
const once = { kind: "once", tz: HCM };
const stop = (fallback) => new Promise((r) => {
  const s = R.runSignal();
  if (s.aborted) r(fallback);
  s.addEventListener("abort", () => r(fallback));
});

try {
  console.log("1. Việc một lần hẹn giờ nhưng thiếu ngày hoặc giờ");
  for (const at of ["T08:00", "2027-03-01T", "", "mai"]) {
    const m = throws(() => make("Thiếu", { kind: "once", at, tz: HCM }));
    ok(/ngày và giờ/.test(m) && en(m), `từ chối "${at}", có cả bản tiếng Anh`, m);
  }
  ok(!T.listTasks(u.id).length, "không việc nào được tạo để chạy ngay");
  const keep = make("Còn nguyên", { kind: "once", at: "2099-01-01T09:00", tz: HCM });
  const m1 = throws(() => T.updateTask(u.id, keep.id, { schedule: { kind: "once", at: "T09:00", tz: HCM } }));
  ok(/ngày và giờ/.test(m1) && raw(keep.id).next_run_at === keep.next_run_at, "sửa việc cũng từ chối, lịch cũ còn", m1);
  ok(make("Ngay", once).next_run_at <= Date.now(), "chọn chạy ngay (không gửi giờ hẹn) thì vẫn chạy ngay");
  d.prepare("DELETE FROM tasks").run();

  console.log("2. Việc một lần đang chờ Chrome của người dùng");
  const wait = async (title, o = {}) => {
    const t = make(title, once, { browser: "user", ...o });
    await T.tick();
    return t;
  };
  const a = await wait("Chờ A"), b = await wait("Chờ B"), c = await wait("Chờ C");
  ok(raw(a.id).wait_since && !runsOf(a.id).length, "Chrome chưa kết nối: việc nằm chờ", raw(a.id));
  const ed = T.updateTask(u.id, a.id, { title: "Chờ A mới", schedule: once, browser: "user" });
  ok(ed.wait_since && ed.title === "Chờ A mới", "đổi tên: vẫn chờ Chrome", ed);
  T.updateTask(u.id, b.id, { schedule: once, browser: "synchro" });
  await T.tick();
  const rb = runsOf(b.id);
  ok(rb.length === 1 && !rb[0].note && !runsOf(a.id).length,
    "đổi sang trình duyệt của Synchro: chạy ngay nhịp sau, không ghi chú chờ Chrome; việc kia vẫn chờ", rb);
  await T.tick();
  ok(runsOf(b.id).length === 1, "chỉ chạy một lần");
  const onA = T.updateTask(u.id, a.id, { enabled: true });
  ok(onA.wait_since, "bật lại một việc đang chờ: không làm mất lần chờ", onA);
  T.updateTask(u.id, c.id, { enabled: false });
  await T.tick(Date.now() + 2 * DAY);
  ok(runsOf(a.id).length === 1, "chờ quá lâu thì chạy bằng trình duyệt của Synchro", runsOf(a.id));
  ok(!runsOf(c.id).length && !raw(c.id).wait_since, "việc đã tạm dừng thì không chạy nữa", raw(c.id));
  // Tạm dừng rồi bật lại (nút trên thẻ hai lần, hay "Tạm dừng" rồi "Chạy tiếp theo lịch"): việc không được mất.
  const h = await wait("Chờ H");
  T.updateTask(u.id, h.id, { enabled: false });
  const back = T.updateTask(u.id, h.id, { enabled: true });
  ok(back.enabled && back.next_run_at !== null, "tạm dừng rồi bật lại việc đang chờ Chrome: vẫn còn lần chạy", back);
  await T.tick();
  ok(raw(h.id).wait_since && !runsOf(h.id).length, "… nhịp sau lại chờ Chrome như trước khi dừng", raw(h.id));
  await T.tick(Date.now() + 2 * DAY);
  await T.tick(Date.now() + 2 * DAY);
  ok(runsOf(h.id).length === 1, "… và chạy đúng một lần", runsOf(h.id));
  const e = await wait("Chờ E");
  const daily = T.updateTask(u.id, e.id, { schedule: { kind: "daily", time: "08:00", tz: HCM } });
  ok(daily.enabled && daily.next_run_at > Date.now() && !daily.wait_since,
    "việc đang chờ đổi thành hằng ngày: theo lịch mới, không chạy hai lần", daily);
  const f = make("Chờ F", { kind: "daily", time: "08:00", tz: HCM }, { browser: "user" });
  d.prepare("UPDATE tasks SET next_run_at = ? WHERE id = ?").run(Date.now() - 1, f.id);
  await T.tick();
  ok(raw(f.id).wait_since, "việc hằng ngày cũng chờ");
  T.updateTask(u.id, f.id, { browser: "auto" });
  await T.tick();
  ok(runsOf(f.id).length === 1 && !raw(f.id).wait_since, "đổi sang Tự chọn: thôi chờ, chạy luôn", raw(f.id));
  // Việc bị xóa đúng lúc bộ hẹn giờ đang hỏi trạng thái Chrome.
  const g = make("Xóa giữa chừng", once);
  const beat = T.tick();
  T.deleteTask(u.id, g.id);
  await beat;
  ok(!asks.has("Xóa giữa chừng"), "việc bị xóa trong lúc chuẩn bị thì không chạy");
  await until(() => !R.liveRunCount());
  d.prepare("DELETE FROM tasks").run();

  console.log("3. Lượt lỗi: chỉ tự chạy lại khi chưa làm gì ra bên ngoài");
  how.set("Gửi thư", async () => {
    R.markEffect("Gmail: gửi thư cho anh Minh");
    return { http: 502, json: { error: "fetch failed" } };
  });
  how.set("Chỉ đọc", async () => ({ http: 502, json: { error: "fetch failed" } }));
  const s1 = make("Gửi thư", once, { email: true }), s2 = make("Chỉ đọc", once);
  const before = mails();
  await T.tick();
  await until(() => !R.liveRunCount());
  T.archiveInbox();
  await sleep(50);
  ok(mails() === before + 1, "lượt sẽ không chạy lại: báo lỗi ngay bằng email", mails() - before);
  const kept = item(runsOf(s1.id)[0].run_id);
  ok(kept.status === "error" && /không tự chạy lại/.test(kept.note ?? "") && en(kept.note),
    "kết quả nói rõ vì sao Synchro không chạy lại, có cả bản tiếng Anh", kept);
  for (let i = 0; i < 4; i++) { await sleep(5); await T.tick(); await until(() => !R.liveRunCount()); }
  ok(runsOf(s1.id).length === 1, "đã gửi thư rồi mới lỗi: không chạy lại lần nào", runsOf(s1.id).length);
  ok(runsOf(s2.id).length === 1 + T.MAX_RETRY, "chưa làm gì ra ngoài: vẫn tự chạy lại như trước", runsOf(s2.id).length);
  how.set("Send mail", how.get("Gửi thư"));
  make("Send mail", once, { email: true, lang: "en" });
  await T.tick();
  const sentEn = () => fs.readdirSync(MAIL).some((f) =>
    /Synchro won[^t]{0,8}t repeat it on its own/.test(fs.readFileSync(path.join(MAIL, f), "utf8")));
  ok(await until(() => { T.archiveInbox(); return sentEn(); }), "email tiếng Anh cũng nói vì sao không tự chạy lại");
  how.set("Hằng ngày lỗi", async () => ({ http: 502, json: { error: "fetch failed" } }));
  const s3 = make("Hằng ngày lỗi", { kind: "daily", time: "08:00", tz: HCM });
  d.prepare("UPDATE tasks SET next_run_at = ? WHERE id = ?").run(Date.now() - 1, s3.id);
  await T.tick();
  await until(() => !R.liveRunCount());
  T.updateTask(u.id, s3.id, { enabled: false });
  await sleep(5);
  await T.tick();
  ok(runsOf(s3.id).length === 1, "người dùng đã tạm dừng việc: lần lỗi không tự chạy lại", runsOf(s3.id).length);

  console.log("4. Dừng và xóa việc đang chạy");
  how.set("Chạy lâu", () => stop({ http: 200, json: { text: "Được một nửa", cancelled: true } }));
  how.set("Chạy lâu lỗi", () => stop({ http: 502, json: { error: "This operation was aborted" } }));
  const sent = mails();
  for (const title of ["Chạy lâu", "Chạy lâu lỗi"]) {
    const t = make(title, once, { email: true });
    await T.tick();
    const id = runsOf(t.id)[0].run_id;
    await until(() => asks.has(title));
    ok(R.getRun(id, u.id).status === "running", `${title}: đang chạy`);
    R.cancelRun(id, u.id);
    await until(() => !R.liveRunCount());
    const n = T.inboxCount(u.id);
    const it = item(id);
    ok(it.status === "stopped" && !it.chat && !it.error, "bấm Dừng: ghi là đã dừng, không phải xong hay lỗi", it);
    ok(!n.fresh.some((x) => x.run === id), "không thông báo lại điều người dùng vừa tự làm", n.fresh);
    await sleep(5);
    await T.tick();
    ok(runsOf(t.id).length === 1, "lượt đã dừng không tự chạy lại");
    ok(T.listTasks(u.id).find((x) => x.id === t.id).last.status === "stopped", "thẻ việc cũng ghi đã dừng");
  }
  ok(mails() === sent, "không gửi email cho lượt người dùng tự dừng");
  const del = make("Chạy lâu", once);
  await T.tick();
  const dr = runsOf(del.id)[0].run_id;
  ok(T.deleteTask("u_khac", del.id) === false && R.getRun(dr).status === "running", "người khác xóa không được");
  T.deleteTask(u.id, del.id);
  ok(await until(() => R.getRun(dr).status !== "running", 2000), "xóa việc: lượt đang chạy dừng theo", R.getRun(dr));

  console.log("5. Nhớ kết quả các lần trước khi lượt cũ đã bị dọn");
  const w = make("Tuần", { kind: "weekly", weekday: 1, time: "08:00", tz: HCM });
  const past = d.prepare(`INSERT INTO task_runs (run_id, task_id, owner, title, at, kind, result)
    VALUES (?, ?, ?, 'Tuần', ?, 'run', ?)`);
  const old = (id, ago, k) => past.run(id, w.id, u.id, Date.now() - ago * DAY, JSON.stringify(k));
  old("w1", 14, { status: "done", text: "Giá vàng 80 triệu" });
  old("w2", 8, { status: "stopped", text: "Nửa chừng thôi" });
  old("w3", 9, { status: "expired", error: "Kết quả này đã quá cũ nên không còn lưu." });
  await T.runNow(u.id, w.id);
  await until(() => asks.has("Tuần"));
  const sentAsk = JSON.stringify(asks.get("Tuần")?.messages ?? "");
  ok(/<previous_runs>/.test(sentAsk) && /80 triệu/.test(sentAsk), "lần sau nhận kết quả của lần trước", sentAsk);
  ok(T.keptText(u.id, "w1") === "Giá vàng 80 triệu", "nút tải trình chiếu cũng lấy được kết quả đã chép");
  ok(T.keptText("u_khac", "w1") === null, "người khác không đọc được kết quả đó");
  ok(!/Nửa chừng/.test(sentAsk), "không đưa lượt đã dừng giữa chừng");
  await until(() => !R.liveRunCount());

  console.log("6. Đề xuất có phần đầu giống nhau");
  const ctx = { id: w.id, browser: "auto", chrome: false };
  const body = "Kính gửi anh Minh, ".repeat(20);
  const mail = (x) => LK.hold(u.id, ctx, { tool: "gmail_send", input: { to: "minh@x.vn", body: body + x },
    connector: "Gmail", act: "Gửi thư" });
  const m2 = mail("báo giá"), m3 = mail("hóa đơn"), m4 = mail("hóa đơn");
  const pend = () => T.listProposals(u.id).filter((p) => p.task === w.id);
  ok(pend().length === 2 && m2 === m3, "hai thư khác nhau: cả hai vào Cần duyệt", pend().length);
  ok(m4 !== m3, "đúng thư đó lần nữa thì báo là đã có", m4);
  const cmd = (x) => TT.queueAsk(u.id, ctx, { id: "x", kind: "bash", tool: "bash", key: "bash:node", title: "Chạy lệnh",
    detail: `node send.js ${"--opt ".repeat(50)}${x}` });
  cmd("mot"); cmd("hai"); cmd("hai");
  ok(pend().filter((p) => p.kind === "action").length === 2, "lệnh cần duyệt cũng vậy", pend().length);

  console.log("7. Model lên kế hoạch không trả lời được");
  // Máy chủ bài thử không có model nào nên mọi lần gọi đều lỗi: dùng kế hoạch tối thiểu.
  const plan = async (text) => (await AT.planAutomation(u, text, HCM));
  for (const t of ["Một lần, 9h sáng mai gửi báo cáo cho sếp", "Tomorrow at 9am send the report",
    "20:00 ngày 30/11 nhắc tôi gọi cho mẹ", "Tối nay tổng hợp tin bóng đá"]) {
    const r = await plan(t);
    ok(r.model === null && r.plan.schedule.kind === "once" && r.plan.schedule.at === "",
      `"${t}": một lần, để trống ngày cho người dùng chọn`, r);
  }
  const now = await plan("Làm ngay bây giờ: tóm tắt tin AI");
  ok(now.plan.schedule.kind === "once" && now.plan.schedule.at === undefined, "chạy ngay thì là chạy ngay", now);
  for (const t of ["Mỗi sáng tóm tắt tin", "Hằng ngày xem giá vàng", "Every day check the gold price",
    "Mỗi ngày báo tôi lịch ngày mai"]) {
    ok((await plan(t)).plan.schedule.kind === "daily", `"${t}": vẫn mỗi ngày 08:00`);
  }
  const p = (x, t = "Một lần 9h sáng mai gửi báo cáo") => AT.planSchedule(x, t, HCM);
  ok(p({ kind: "once", at: "9h sáng mai" }).at === "", "model ghi giờ hẹn không đọc được: không thành chạy ngay");
  ok(p({ kind: "once", at: "2099-01-01 09:00" }).at === "2099-01-01T09:00", "giờ hẹn đúng thì giữ nguyên");
  ok(p({ kind: "once" }, "Làm ngay").at === undefined, "model nói chạy ngay thì chạy ngay");
  ok(p({ kind: "monthly" }, "Mỗi tháng tổng kết").kind === "daily", "loại lịch lạ: không thành chạy ngay");
  ok(/ngày và giờ/.test(throws(() => make("Kế hoạch", p(undefined)))), "kế hoạch thiếu ngày không lưu được");

  console.log("8. Lệnh của Synchro Code có tác động ra ngoài");
  const out = (cmd2) => TT.outsideWork("bash", { command: cmd2 });
  for (const x of ["git push origin main", "npm test && git push", "curl -X POST https://x.vn -d a", "node send.js",
    "gh pr create", "npm publish", "echo $(node send.js)", "npm run deploy", "ls\npython gui.py"]) {
    ok(out(x), `không chạy lại được: ${x.replace("\n", " ⏎ ")}`);
  }
  for (const x of ["ls -la", "npm test", "npm ci && npm run build", "git status", "git add -A && git commit -m 'sửa; xong'",
    "cd app && npx tsc --noEmit", "grep -rn x . | head -5"]) ok(!out(x), `chạy lại được: ${x}`);
  ok(TT.outsideWork("git_push", {}) && TT.outsideWork("create_pull_request", {}) && TT.outsideWork("browser_click", {})
    && !TT.outsideWork("browser_read", {}) && !TT.outsideWork("write_file", {}) && !TT.outsideWork("read_file", {}),
  "đẩy code, mở pull request, bấm trên trang là có tác động; đọc và sửa tệp trong workspace thì không");
} finally {
  console.error = err0; console.warn = warn0;
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
