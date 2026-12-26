// Autopilot: bấm Chạy ngay hai lần chỉ có một lượt; gói bị hãng từ chối đăng nhập thì không thử lại, hai lần liền thì
// tạm dừng và báo một lần, đăng nhập lại là tự chạy tiếp; dữ liệu sai gửi lên bị từ chối kèm lý do; tên đoạn chat kết
// quả của các lần trong cùng một ngày không trùng nhau. Cơ sở dữ liệu tạm, bộ chạy giả, không cần dev:mock.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-tasklogin-"));
Object.assign(process.env, {
  DATA_DIR: path.join(tmp, "data"), SYNCHRO_ENGINE_HOME: path.join(tmp, "engine"), DATA_KEY: "login-key",
  SYNCHRO_TASK_RETRY_MS: "1", MAIL_CAPTURE_DIR: path.join(tmp, "mail"),
});
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const err0 = console.error, warn0 = console.warn;
console.error = console.warn = () => {};
const { authstore: AU, tasks: T, runs: RN, "ai/cli_auth": A, chatstore: C,
  "shared/i18n-dict": D } = await loadTs(["authstore", "tasks", "runs", "ai/cli_auth", "chatstore", "shared/i18n-dict"]);
const d = AU.db();
const en = (t) => D.VI2EN[t] ?? D.RULES_EN.map(([re, f]) => { const m = t.match(re); return m && f(m); }).find(Boolean);
const mk = (n, verified = true) => AU.createUser({ email: `${n}@synchro.test`, name: n, verified });
const DAILY = { kind: "daily", time: "08:00", tz: "Asia/Ho_Chi_Minh" };
const make = (u, x = {}) => T.createTask(u.id, { title: "Bản tin", prompt: "Gửi bản tin", schedule: DAILY, ...x });
let ran = 0, act = async () => ({ http: 200, json: { text: "Xong." } });
RN.registerExec("chat", async (body) => { ran++; return act(body); });
const quiet = async () => {
  for (let k = 0; k < 150 && d.prepare("SELECT 1 FROM runs WHERE status = 'running'").get(); k++) await sleep(20);
  await sleep(20);
};
const ticks = async (n, at) => { for (let i = 0; i < n; i++) { await T.tick(at); await quiet(); } };
const runs = (id) => d.prepare("SELECT COUNT(*) AS n FROM task_runs WHERE task_id = ?").get(id).n;
const get = (u, id) => T.listTasks(u.id).find((t) => t.id === id);
const notices = (u) => T.inbox(u.id).items.filter((x) => x.kind === "notice");
const refuses = async (f, re, name) => {
  let m = "", s = 0;
  try { await f(); } catch (e) { m = e.message; s = e.status; }
  ok(s === 400 && re.test(m) && !!en(m), name, `${s} ${m}`);
};
const signIn = (u, cli, at) => {
  const dir = path.join(process.env.DATA_DIR, "engine-tokens"), f = path.join(dir, `${cli}-${A.safeScope(u.id)}.login`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(f, "1");
  fs.utimesSync(f, at / 1000, at / 1000);
};

try {
  console.log("1. Bấm Chạy ngay hai lần");
  const u = mk("twice");
  let free;
  act = () => new Promise((r) => { free = () => r({ http: 200, json: { text: "Xong." } }); });
  const a = make(u);
  const [x, y] = await Promise.all([T.runNow(u.id, a.id), T.runNow(u.id, a.id)]);
  ok(x.run === y.run && runs(a.id) === 1, "hai lệnh cùng lúc nhận cùng một lượt", [x, y, runs(a.id)]);
  ok(!x.already !== !y.already, "đúng một lệnh được báo là việc đang chạy rồi", [x, y]);
  await sleep(50);
  const z = await T.runNow(u.id, a.id);
  ok(z.run === x.run && z.already === true, "bấm lại khi đang chạy: vẫn lượt đó", z);
  free();
  await quiet();
  act = async () => ({ http: 200, json: { text: "Xong." } });
  const again = await T.runNow(u.id, a.id);
  ok(again.run !== x.run && !again.already, "chạy xong rồi thì bấm là lượt mới", again);
  await quiet();
  const b = make(u, { schedule: { kind: "once", tz: DAILY.tz } });
  await T.runNow(u.id, b.id);
  await ticks(2);
  ok(runs(b.id) === 1, "việc chạy ngay vừa tạo, bấm Chạy ngay trước nhịp hẹn giờ: chỉ một lượt", runs(b.id));

  console.log("2. Tên đoạn chat kết quả trong cùng một ngày");
  const long = make(u, { title: "Một việc có tên rất dài để xem phần ngày giờ ở cuối có còn nguyên hay không khi cắt ngắn" });
  for (let i = 0; i < 2; i++) { await T.runNow(u.id, long.id); await quiet(); }
  T.inbox(u.id);
  await sleep(50);
  const titles = C.itemsByKey(u.id, d.prepare("SELECT id FROM user_items WHERE user_id = ? AND kind = 'chat'")
    .all(u.id).map((r) => `chat:${r.id}`)).map((r) => JSON.parse(r.data).title).filter((t) => /^Một việc/.test(t));
  ok(titles.length === 2 && titles.every((t) => t.length <= 80 && /\d\d\/\d\d$/.test(t)), "giữ nguyên ngày ở cuối", titles);
  ok(titles.filter((t) => / · \d\d:\d\d \d\d\/\d\d$/.test(t)).length === 1, "lần thứ hai có thêm giờ", titles);

  console.log("3. Hãng từ chối đăng nhập gói");
  const g = mk("grok"), T0 = Date.now() - 3_600_000;
  signIn(g, "grok", T0);
  act = async () => ({ http: 409, json: { error: "Phiên đăng nhập đã hết hạn.", relogin: "grok" } });
  const p = make(g), q = make(g, { title: "Việc hai", model: "sub-grok/grok-4" });
  ran = 0;
  await T.runNow(g.id, p.id);
  await quiet();
  await ticks(4);
  ok(ran === 1, "không tự thử lại", ran);
  const row = T.inbox(g.id).items.find((i) => i.task === p.id);
  ok(row?.relogin === true && !row.read && !row.note, "kết quả nói cần đăng nhập lại, báo ngay", row);
  ok(get(g, p.id).enabled && !notices(g).length, "một lần từ chối thì việc chưa dừng");
  for (const id of [p.id, q.id, q.id]) { await T.runNow(g.id, id); await quiet(); T.inbox(g.id); }
  const P = get(g, p.id), Q = get(g, q.id);
  ok(!P.enabled && !Q.enabled && P.relogin && Q.relogin, "hai lần liền: tạm dừng, nêu tên gói", [P, Q]);
  ok(P.hold === undefined, "không lộ ghi chép nội bộ ra ngoài");
  const n = notices(g);
  ok(n.length === 1 && n[0].link === "settings:Providers" && !!en(n[0].title) && !!en(n[0].text),
    "hai việc cùng gói: đúng một thông báo, có bản tiếng Anh", n);
  await ticks(1);
  ok(!get(g, p.id).enabled, "chưa đăng nhập lại thì vẫn dừng");
  T.updateTask(g.id, q.id, { model: "auto" });
  ok(get(g, q.id).enabled && !get(g, q.id).relogin, "đổi sang model khác: việc chạy tiếp ngay", get(g, q.id));
  signIn(g, "grok", Date.now() + 1000);
  act = async () => ({ http: 200, json: { text: "Xong." } });
  await ticks(1);
  const back = get(g, p.id);
  ok(back.enabled && !back.relogin && back.next_run_at > Date.now(), "đăng nhập lại: tự chạy tiếp theo lịch", back);
  const h = mk("byhand");
  signIn(h, "grok", T0);
  const off = make(h);
  T.updateTask(h.id, off.id, { enabled: false });
  signIn(h, "grok", Date.now() + 1000);
  await ticks(1);
  ok(!get(h, off.id).enabled, "việc người dùng tự tạm dừng không bị bật lại");

  console.log("4. Dữ liệu sai gửi lên bị từ chối kèm lý do");
  const v = mk("bad"), t = make(v);
  await refuses(() => make(v, { schedule: { ...DAILY, tz: "Mars/Base" } }), /Múi giờ/, "múi giờ không có thật");
  await refuses(() => make(v, { schedule: { ...DAILY, kind: "moonly" } }), /Lịch chạy/, "loại lịch không có thật");
  await refuses(() => T.updateTask(v.id, t.id, { prompt: "  " }), /trống hoặc quá dài/, "sửa: yêu cầu trống");
  await refuses(() => T.updateTask(v.id, t.id, { prompt: "a".repeat(8001) }), /quá dài/, "sửa: yêu cầu quá dài");
  await refuses(() => T.updateTask(v.id, t.id, { title: "" }), /cần có tên/, "sửa: tên trống");
  await refuses(() => T.checkModel(v.id, "sub-grok/khong-co"), /không có model này/, "model không có thật");
  await T.checkModel(v.id, "auto", t.id);
  ok(get(v, t.id).prompt === "Gửi bản tin", "việc giữ nguyên sau các lần bị từ chối");
  const w = mk("mail", false);
  await refuses(() => make(w, { email: true }), /xác minh email/, "bật gửi email khi email chưa xác minh");
  ok(make(w, { email: false }).email === false, "không bật email thì vẫn tạo được");

  console.log("5. Đề xuất đã quyết hết thì không còn đếm là chờ duyệt");
  const run = d.prepare("SELECT run_id FROM task_runs WHERE owner = ? LIMIT 1").get(g.id).run_id;
  const cols = d.prepare("PRAGMA table_info(proposals)").all();
  const add = (id, status, owner = g.id) => {
    const set = { id, owner, run_id: owner === g.id ? run : null, status, at: Date.now(), payload: "{}" };
    for (const c of cols) if (c.notnull && c.dflt_value === null && !(c.name in set)) set[c.name] = c.type === "TEXT" ? "x" : 0;
    const k = Object.keys(set);
    d.prepare(`INSERT INTO proposals (${k}) VALUES (${k.map(() => "?")})`).run(...Object.values(set));
  };
  add("pa", "pending");
  add("pb", "done");
  const it = () => T.inbox(g.id).items.find((i) => i.run === run);
  ok(it().proposals === 2 && it().waiting === 1, "một chờ, một đã xong", it());
  d.prepare("UPDATE proposals SET status = 'dismissed' WHERE id = 'pa'").run();
  ok(it().proposals === 2 && it().waiting === 0, "không còn cái nào chờ", it());

  console.log("6. Danh sách dài không mất mục");
  const li = mk("long");
  for (let i = 0; i < 6; i++) {
    d.prepare(`INSERT INTO notices (id, owner, title, text, at) VALUES (?, ?, ?, '', ?)`).run(`n${i}`, li.id, `Tin ${i}`, 1000 + Math.floor(i / 3));
  }
  const p1 = T.inbox(li.id, { limit: 2 }), p2 = T.inbox(li.id, { limit: 2, before: p1.items.at(-1).at });
  ok(new Set([...p1.items, ...p2.items].map((i) => i.run)).size === 6 && p1.more && !p2.more,
    "sang trang: các dòng cùng một mili giây không bị bỏ sót", [p1, p2]);
  for (let i = 0; i < 150; i++) add(`lp${i}`, "pending", li.id);
  ok(T.listProposals(li.id).length === 150, "150 đề xuất đang chờ: hiện đủ", T.listProposals(li.id).length);

  console.log("7. Lời thử lại dịch cả lý do bên trong");
  const why = "Hãng của model này đang quá tải. Hãy thử lại sau ít phút hoặc chọn model khác.";
  const say = en(`Thử lại lần 1/2 vì lần trước lỗi: ${why}`);
  ok(say.endsWith(D.VI2EN[why]), "lý do cũng là tiếng Anh", say);
} catch (e) { fail++; console.log("  ✗ lỗi bất ngờ", e); } finally {
  console.error = err0; console.warn = warn0;
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
