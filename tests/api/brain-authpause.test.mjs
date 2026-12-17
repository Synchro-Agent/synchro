// Bộ não khi hãng thu hồi phiên đăng nhập gói: không gọi lại mãi vào phiên đã hỏng, học thay bằng gói khác của chính
// người dùng, không gói nào thì giữ nguyên hàng chờ, báo đúng một lần, và tự học tiếp ngay khi họ đăng nhập lại.
// Dùng CLI giả lập (auth.json có revoked) và một trang đăng nhập giả trong tiến trình, không cần dev:mock.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-brainauth-"));
const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin"), DATA = path.join(tmp, "data");
Object.assign(process.env, {
  DATA_DIR: DATA, SYNCHRO_ENGINE_HOME: HOME, DATA_KEY: "brain-auth-key", SYNCHRO_MOCK_OFFLINE: "1",
  SYNCHRO_BRAIN_IDLE_MS: "1", SYNCHRO_BRAIN_WAIT_MS: "5000", SYNCHRO_HELPER_BASE: "30",
});
delete process.env.SYNCHRO_ENGINE_USER;
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(BIN, { recursive: true });
for (const f of fs.readdirSync("tools/mock-cli")) {
  fs.copyFileSync(path.join("tools/mock-cli", f), path.join(BIN, f));
  fs.chmodSync(path.join(BIN, f), 0o755);
}
// Trang đăng nhập giả của Codex (mã nào cũng được duyệt ngay) và API giả của Anthropic cho khóa chung của máy chủ.
let apiCalls = 0;
const login = http.createServer((q, res) => {
  res.setHeader("content-type", "application/json");
  if (q.url.startsWith("/mock-login/")) return res.end(JSON.stringify({ approved: true }));
  if (q.url.includes("/models")) {
    return res.end(JSON.stringify({ data: [{ id: "claude-haiku-5-5", display_name: "Claude Haiku 5.5" }] }));
  }
  apiCalls++;
  res.end(JSON.stringify({ content: [{ type: "text", text: "OK" }], usage: { input_tokens: 1, output_tokens: 1 } }));
});
await new Promise((r) => login.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${login.address().port}`;
fs.writeFileSync(path.join(BIN, "mock-cli.json"), JSON.stringify({ base, startMs: 20 }));

const lines = [], log0 = console.log, warn0 = console.warn, err0 = console.error;
console.log = (...a) => {
  const s = a.join(" ");
  if (s.startsWith("[timing]")) lines.push(s); else if (!s.startsWith("[design]")) log0(...a);
};
console.warn = console.error = () => {};
const runs = (cli) => lines.filter((l) => l.includes(`${cli} `) && l.includes("job=brain")).length;
const mods = await loadTs(["authstore", "brain", "providers", "ai/anymodel", "ai/cli_auth", "skillstudio"]);
const { authstore: AU, brain: BR, providers: P, "ai/anymodel": AM, "ai/cli_auth": A, skillstudio: ST } = mods;
ST.getTag("x");
const d = AU.db();
let k = 0;
const mk = () => AU.createUser({ email: `brauth${k++}@synchro.test`, name: "B", verified: true });
const authFile = (u) => path.join(HOME, "logins", "codex", A.safeScope(u.id), "auth.json");
const codexIn = async (u) => {
  const before = A.loginTime("codex", u.id);
  await A.startLogin("codex", u.id, "device");
  for (let i = 0; i < 100 && A.loginTime("codex", u.id) === before; i++) await sleep(100);
  await A.status("codex", u.id, { fresh: true });
};
const revoke = (u) => fs.writeFileSync(authFile(u), JSON.stringify({ mock: true, revoked: true }));
const grokIn = async (u) => {
  const f = path.join(HOME, "logins", "grok", A.safeScope(u.id), ".grok/auth.json");
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
  fs.writeFileSync(f, "{}");
  fs.writeFileSync(path.join(DATA, "engine-tokens", `grok-${A.safeScope(u.id)}.login`), "1");
  A.forget("grok", u.id);
  await A.status("grok", u.id, { fresh: true });
};
const chat = (u, id) => BR.importChats(u, [{ id, title: id, msgs: [
  { role: "user", text: `Mình đang học lập trình Python, đoạn chat ${id}` }, { role: "ai",
    text: "Đây là kế hoạch." }] }]);
const stats = (u) => BR.brainGraph(u).stats;
const notices = (u) => d.prepare("SELECT title, link FROM notices WHERE owner = ?").all(u.id);
const queued = (u) => d.prepare("SELECT conv, tries FROM brain_queue WHERE user_id = ? ORDER BY conv").all(u.id);
/** Nhịp của bộ lập lịch; người này tới hạn chăm sóc ở mọi nhịp, như tài khoản thật bị gọi lại mỗi 30 phút. */
const ticks = async (u, n) => {
  for (let i = 0; i < n; i++) {
    d.prepare("UPDATE brain_state SET garden_at = 0, dirty = MAX(dirty, 3) WHERE user_id = ?").run(u.id);
    await BR.distillPending();
  }
};
// Hết giờ tạm nghỉ của đợt này (không chờ thật 30 phút).
const expire = (u) => {
  const key = `bg_pause:${u.id}`, r = JSON.parse(AU.getSetting(key, "{}"));
  for (const p of Object.values(r.clis ?? {})) p.until = 1;
  AU.setSetting(key, JSON.stringify(r));
};

try {
  console.log("1. Chỉ có gói ChatGPT và phiên đã bị thu hồi");
  const C = mk();
  await codexIn(C);
  chat(C, "c1");
  await sleep(20);
  await BR.distillPending();
  ok(stats(C).chats === 1 && !stats(C).relogin.plans.length, "phiên còn tốt: học bình thường, không báo gì", stats(C));
  revoke(C);
  // Đoạn chat đã hết ba lần thử vì chính lỗi này (như trên máy chủ thật) và một đoạn mới.
  chat(C, "c2"); chat(C, "c3");
  d.prepare("UPDATE brain_queue SET tries = 3 WHERE user_id = ? AND conv = 'c2'").run(C.id);
  await sleep(20);
  lines.length = 0;
  await ticks(C, 8);
  ok(runs("codex") === 1, "tám nhịp: chỉ một lần gọi vào phiên đã hỏng", lines.length ? lines : "không gọi lần nào");
  ok(JSON.stringify(queued(C)) === JSON.stringify([{ conv: "c2", tries: 0 }, { conv: "c3", tries: 0 }]),
    "hàng chờ giữ nguyên, không mất lượt thử, đoạn đã hết lượt cũng được giữ để học lại", queued(C));
  const r1 = stats(C).relogin;
  ok(r1.halted && r1.plans.join() === "ChatGPT", "trang Bộ não biết gói nào cần đăng nhập lại và việc học đang dừng",
    r1);
  ok(notices(C).length === 0, "một lần từ chối có thể chỉ là trục trặc: chưa gửi thông báo");
  await BR.distillPending({ uid: C.id, now: true });
  ok(runs("codex") === 1 && stats(C).failed === 0, "bấm Học lại khi chưa đăng nhập: không gọi vào phiên hỏng", lines);
  expire(C);
  await ticks(C, 4);
  ok(runs("codex") === 2, "hết giờ nghỉ: thử lại đúng một lần rồi nghỉ tiếp", lines);
  ok(notices(C).length === 1 && /ChatGPT/.test(notices(C)[0].title) && notices(C)[0].link === "settings:Providers",
    "bị từ chối lần hai: một thông báo có tên gói, mở đúng chỗ đăng nhập", notices(C));
  expire(C);
  await ticks(C, 4);
  ok(notices(C).length === 1, "không gửi lại thông báo", notices(C));

  console.log("2. Đăng nhập lại thì tự học tiếp");
  await codexIn(C);
  ok(!stats(C).relogin.plans.length, "dải nhắc hết ngay khi đăng nhập xong", stats(C).relogin);
  lines.length = 0;
  for (let i = 0; i < 3 && queued(C).length; i++) await BR.distillPending();
  ok(queued(C).length === 0 && stats(C).chats === 3, "các đoạn chat đang chờ được học hết", [queued(C), stats(C)]);
  ok(AU.getSetting(`bg_pause:${C.id}`, "") === "", "không còn dấu tạm nghỉ");

  console.log("3. Có gói khác của chính người dùng");
  const D = mk();
  await codexIn(D);
  await grokIn(D);
  revoke(D);
  chat(D, "d1");
  await sleep(20);
  lines.length = 0;
  await ticks(D, 3);
  ok(runs("codex") === 1 && runs("grok") >= 1, "gói ChatGPT hỏng: học ngay bằng gói Grok, không gọi lại ChatGPT",
    lines);
  ok(queued(D).length === 0 && stats(D).chats === 1, "đoạn chat được học ngay trong lúc chờ đăng nhập lại", queued(D));
  const r3 = stats(D).relogin;
  ok(!r3.halted && r3.plans.join() === "ChatGPT", "vẫn nhắc đăng nhập lại gói hỏng, việc học không dừng", r3);

  console.log("4. Người bị dừng không chiếm chỗ của người khác");
  const E1 = mk(), E2 = mk();
  await codexIn(E1);
  revoke(E1);
  for (const id of ["e1", "e2", "e3", "e4"]) chat(E1, id);
  await ticks(E1, 1);
  await codexIn(E2);
  chat(E2, "f1");
  await sleep(20);
  await BR.distillPending({ max: 1 });
  ok(queued(E2).length === 0 && queued(E1).length === 4, "người kế tiếp được học ngay dù chỉ còn một chỗ",
    [queued(E1), queued(E2)]);

  console.log("5. Lượt chat chạy được bằng gói đó thì hết tạm nghỉ");
  ok(stats(E1).relogin.halted, "đang dừng", stats(E1).relogin);
  const body = { skills: true, conv: "live1", messages: [{ role: "user", content: "Chào, mình cần học Python" }] };
  BR.afterTurn(AU.getUser(E1.id), body, { text: "Chào bạn", model: "sub-codex/gpt-6-luna" });
  ok(!stats(E1).relogin.plans.length, "dải nhắc hết", stats(E1).relogin);

  console.log("6. Đoạn chat hết lượt thử vì chưa có gói nào: đăng nhập là học");
  const F = mk();
  chat(F, "g1");
  for (let i = 0; i < 3; i++) await BR.distillPending({ uid: F.id, now: true });
  ok(stats(F).failed === 1, "chưa có model nào: thôi thử sau ba lần", stats(F));
  await sleep(20);
  await codexIn(F);
  await BR.distillPending();
  ok(stats(F).failed === 0 && queued(F).length === 0, "đăng nhập gói xong: tự học, không phải bấm Học lại", queued(F));

  console.log("7. Khóa API chung của máy chủ không trả thay gói hỏng");
  await P.saveProvider({ id: "anthropic", key: "sk-ant-mock-brain-0001", baseUrl: base });
  const G = mk();
  await codexIn(G);
  const { allowed } = await AM.usableModels(G);
  ok(allowed.some((m) => !m.startsWith("sub-")), "tài khoản này được dùng model khóa chung trong chat", allowed);
  revoke(G);
  chat(G, "h1");
  await ticks(G, 4);
  ok(stats(G).relogin.halted && apiCalls === 0 && queued(G).length === 1,
    "bộ não chờ đăng nhập lại, không gọi khóa chung",
    [stats(G).relogin, apiCalls, queued(G)]);

  console.log("8. Lượt chat gặp phiên đã chết trước bộ não");
  const K = mk();
  await codexIn(K);
  revoke(K);
  A.markRelogin("codex", K.id);
  chat(K, "k1");
  lines.length = 0;
  await ticks(K, 4);
  ok(apiCalls === 0 && runs("codex") === 0 && queued(K).length === 1,
    "không gọi khóa chung, cũng không gọi lại phiên vừa bị từ chối", [apiCalls, lines, queued(K)]);
  ok(stats(K).relogin.halted && stats(K).relogin.plans.join() === "ChatGPT", "dải nhắc đăng nhập lại hiện ngay",
    stats(K).relogin);
  expire(K);
  await ticks(K, 4);
  ok(apiCalls === 0 && runs("codex") === 1, "hết giờ nghỉ: thử lại chính gói đó một lần, vẫn không gọi khóa chung",
    [apiCalls, lines]);
  await codexIn(K);
  await BR.distillPending();
  ok(apiCalls === 0 && queued(K).length === 0, "đăng nhập lại: học bằng gói", [apiCalls, queued(K)]);
} finally {
  console.log = log0; console.warn = warn0; console.error = err0;
  login.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
