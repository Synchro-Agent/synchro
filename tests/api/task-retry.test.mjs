// Autopilot tự chạy lại lần lỗi, và việc ghim model hãng đã gỡ. Trên máy chủ thật, một câu trả lời rỗng giờ là lỗi: bộ
// hẹn giờ không được vì thế mà gửi lại bản tin đã gửi. Cơ sở dữ liệu tạm, bộ chạy và CLI giả, không cần dev:mock.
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-taskretry-"));
const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin");
Object.assign(process.env, {
  DATA_DIR: path.join(tmp, "data"), SYNCHRO_ENGINE_HOME: HOME, DATA_KEY: "retry-key", SYNCHRO_TASK_RETRY_MS: "1",
});
delete process.env.SYNCHRO_ENGINE_USER;
for (const d of [process.env.DATA_DIR, BIN]) fs.mkdirSync(d, { recursive: true });
fs.copyFileSync("tools/mock-cli/grok", path.join(BIN, "grok"));
fs.copyFileSync("tools/mock-cli/mock-cli-common.cjs", path.join(BIN, "mock-cli-common.cjs"));
fs.chmodSync(path.join(BIN, "grok"), 0o755);
fs.writeFileSync(path.join(BIN, "mock-cli.json"), JSON.stringify({ base: "http://127.0.0.1:9" }));
const err0 = console.error;
console.error = () => {};
const mods = await loadTs(["authstore", "tasks", "runs", "modelreg", "ai/cli_auth", "shared/i18n-dict"]);
const { authstore: AU, tasks: T, runs: RN, modelreg: G, "ai/cli_auth": A, "shared/i18n-dict": D } = mods;
const en = (t) => D.VI2EN[t] ?? D.RULES_EN.map(([re, f]) => { const m = t.match(re); return m && f(m); })
  .find(Boolean) ?? t;
let ran = [], act = null;
RN.registerExec("chat", async (body) => { ran.push(body); return act(body); });
const mk = (n) => AU.createUser({ email: `${n}@synchro.test`, name: n, verified: true });
const NEWS = { title: "Bản tin", prompt: "Gửi bản tin", schedule: { kind: "once" } };
const task = (u, x = {}) => T.createTask(u.id, { ...NEWS, ...x });
const busy = () => AU.db().prepare("SELECT 1 FROM runs WHERE status = 'running'").get();
/** Vài nhịp của bộ hẹn giờ, chờ lượt của mỗi nhịp xong. */
const ticks = async (n) => {
  for (let i = 0; i < n; i++) {
    await T.tick();
    for (let k = 0; k < 100 && busy(); k++) await sleep(20);
    await sleep(10);
  }
};
const EMPTY = { http: 502, json: { error: "Model trả lời rỗng", empty: true, partialWork: true } };

try {
  console.log("1. Lần lỗi đã làm việc có tác động ra ngoài: không tự chạy lại");
  const u = mk("retry");
  act = () => { RN.markEffect("Gmail: gửi thư tới danh sách"); return EMPTY; };
  task(u);
  await ticks(5);
  ok(ran.length === 1, "bản tin chỉ gửi một lần", ran.length);
  const it = T.inbox(u.id).items[0];
  ok(it.status === "error" && !it.read && /Gmail: gửi thư/.test(it.note) && /không tự chạy lại/.test(it.note),
    "kết quả báo ngay là lỗi, nói đã làm gì và vì sao không chạy lại", it);
  ok(/Gmail/.test(en(it.note)) && /won't rerun/.test(en(it.note)), "ghi chú có bản tiếng Anh", en(it.note));

  console.log("2. Lần lỗi chưa làm gì ra ngoài: vẫn tự chạy lại như trước");
  const v = mk("retry2");
  ran = [];
  act = () => (ran.length < 3 ? EMPTY : { http: 200, json: { text: "Đã xong." } });
  task(v);
  await ticks(6);
  ok(ran.length === 3 && T.inbox(v.id).items[0].status === "done", "lỗi hai lần rồi xong ở lần thứ ba", ran.length);

  console.log("3. Việc ghim model hãng đã gỡ khỏi gói");
  const g = mk("grok");
  const home = path.join(HOME, "logins", "grok", A.safeScope(g.id), ".grok");
  const tokens = path.join(process.env.DATA_DIR, "engine-tokens");
  for (const d of [home, tokens]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(home, "auth.json"), "{}");
  fs.writeFileSync(path.join(tokens, `grok-${A.safeScope(g.id)}.login`), "1");
  const { models } = await A.status("grok", g.id, { fresh: true });
  const L = (ids) => ids.map((id) => ({ id, name: `Tên ${id}` })), H = 3_600_000, T0 = Date.now() - 48 * H;
  const read = (ids, h) => G.syncPlan("sub-grok", L(ids), { by: "admin", valid: true, now: T0 + h * H });
  // Quản trị viên không còn thấy hai model: một đã bị gỡ thật, một vẫn còn trong gói của người này.
  const own = models[1], rest = models.filter((m) => m !== own);
  read([...models, "grok-3-old"], 0);
  for (const h of [10, 20, 30]) read(rest, h);
  act = () => ({ http: 200, json: { text: "Xong." } });
  const runWith = async (who, model) => {
    ran = [];
    task(who, { model });
    await ticks(1);
    return { model: ran[0]?.model, note: T.inbox(who.id).items[0].note };
  };
  let r = await runWith(g, "sub-grok/grok-3-old");
  ok(rest.some((m) => r.model === `sub-grok/${m}`) && /Hãng đã gỡ Tên grok-3-old, lần này chạy bằng Tên /.test(r.note),
    "chạy bằng bản thay thế trong gói, ghi rõ ở kết quả", r);
  ok(/removed Tên grok-3-old, so this run used/.test(en(r.note)), "ghi chú có bản tiếng Anh", en(r.note));
  ok(T.listTasks(g.id)[0].model === "sub-grok/grok-3-old", "lựa chọn đã lưu của người dùng không bị đổi");
  r = await runWith(g, `sub-grok/${own}`);
  ok(r.model === `sub-grok/${own}` && !r.note, "gói của người này còn model đó: giữ nguyên", r);
  r = await runWith(mk("none"), "sub-grok/grok-3-old");
  ok(r.model === "auto" && /Tự động chọn model/.test(r.note), "không có bản thay thế: để Tự động, có ghi chú", r);

  console.log("4. Lần tự chạy lại lỗi sau khi đã gửi thư: giữ cả ghi chú thử lại lẫn lý do dừng");
  const w = mk("retry3");
  ran = [];
  act = () => {
    if (ran.length > 1) RN.markEffect("Gmail: gửi thư lần hai");
    return EMPTY;
  };
  task(w);
  await ticks(5);
  const last = T.inbox(w.id).items[0], lines = String(last.note ?? "").split("\n");
  ok(ran.length === 2 && last.status === "error" && !last.read, "lần thử lại đã gửi thư thì không thử thêm",
    ran.length);
  ok(lines.length === 2 && /^Thử lại lần 1\//.test(lines[0]) && /Gmail: gửi thư lần hai/.test(lines[1]),
    "ghi chú lúc chạy và ghi chú về kết quả nằm trên hai dòng, không dòng nào đè dòng kia", lines);
  ok(lines.every((t) => en(t) !== t), "mỗi dòng đều có bản tiếng Anh", lines.map(en));
} catch (e) {
  ok(false, "lỗi bất ngờ", e.stack);
} finally {
  console.error = err0;
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
