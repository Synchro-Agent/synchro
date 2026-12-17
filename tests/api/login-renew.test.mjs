// Đăng nhập lại một gói mà hãng đã thu hồi phiên (Cài đặt → Providers): lượt đăng nhập chỉ xong khi chính nó xong, mã
// đang chờ đọc lại được từ máy chủ, và "cần đăng nhập lại" còn nguyên tới khi có đăng nhập mới hoặc một lượt thật
// chạy được.
// Dùng CLI giả lập và một trang đăng nhập giả trong tiến trình, không cần dev:mock.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

// Chạy lại chính tệp này như một tiến trình mới (máy chủ vừa khởi động lại): chỉ in trạng thái đọc được.
const child = process.env.LOGIN_RENEW_CHILD;
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = child ? path.dirname(process.env.DATA_DIR) : fs.mkdtempSync(path.join(os.tmpdir(), "synchro-renew-"));
const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin"), DATA = path.join(tmp, "data");
Object.assign(process.env, {
  DATA_DIR: DATA, SYNCHRO_ENGINE_HOME: HOME, DATA_KEY: "renew-key", SYNCHRO_MOCK_OFFLINE: "1",
});
delete process.env.SYNCHRO_ENGINE_USER;

if (child) {
  const { "ai/cli_auth": A } = await loadTs(["ai/cli_auth"]);
  const s = await A.status("codex", child, { fresh: true });
  console.log(`CHILD ${JSON.stringify({ loggedIn: s.loggedIn, refused: s.refused })}`);
  process.exit(0);
}

fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(BIN, { recursive: true });
for (const f of fs.readdirSync("tools/mock-cli")) {
  fs.copyFileSync(path.join("tools/mock-cli", f), path.join(BIN, f));
  fs.chmodSync(path.join(BIN, f), 0o755);
}
// Trang của hãng: mã nào được cho phép thì CLI mới đăng nhập xong.
const allowed = new Set();
const site = http.createServer((q, res) => {
  const code = new URL(q.url, "http://x").searchParams.get("code");
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ approved: allowed.has(code) }));
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
fs.writeFileSync(path.join(BIN, "mock-cli.json"), JSON.stringify({
  base: `http://127.0.0.1:${site.address().port}`, startMs: 20 }));

const log0 = console.log;
console.log = (...a) => { if (!/^\[(timing|design|bg-pause)\]/.test(String(a[0]))) log0(...a); };
console.warn = () => {};
const mods = await loadTs(["authstore", "ai/cli_auth", "ai/bgpause", "ai/anymodel", "ai/subs", "ai/imagegen"]);
const { authstore: AU, "ai/cli_auth": A, "ai/bgpause": BG, "ai/anymodel": AM } = mods;
const { "ai/subs": SUBS, "ai/imagegen": IMG } = mods;
let k = 0;
const mk = () => AU.createUser({ email: `renew${k++}@synchro.test`, name: "R", verified: true });
const dir = (cli, u) => A.scopeDir(cli, u.id);
const TOKEN = { codex: "auth.json", grok: ".grok/auth.json", agy: ".gemini/antigravity-cli/antigravity-oauth-token" };
const fresh = (cli, u) => A.status(cli, u.id, { fresh: true });
const until = async (f, ms = 15_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const v = await f(); if (v) return v; }
  return null;
};
/** Đăng nhập xong bằng mã thiết bị (codex, grok) qua trang của hãng. */
const device = async (cli, u) => {
  const l = await A.startLogin(cli, u.id);
  allowed.add(l.userCode);
  await until(async () => (await A.status(cli, u.id)).login?.state === "done");
};
const say = (u, cli, text) => SUBS.subTurn({ user: u, model: `sub-${cli}/default`, system: "",
  messages: [{ role: "user", content: text }] });
/** Hết thời gian việc tự chọn gói tránh gói này (không chờ thật 10 phút). */
const later = (cli, u) => {
  const f = path.join(DATA, "engine-tokens", `${cli}-${A.safeScope(u.id)}.refused`);
  const t = fs.statSync(f);
  fs.writeFileSync(f, String(Date.now() - 1000));
  fs.utimesSync(f, t.atime, t.mtime);
};
const usable = async (cli, u) => (await AM.usableModels(u)).usable.some((m) => m.startsWith(`sub-${cli}/`));

try {
  for (const cli of ["codex", "grok"]) {
    console.log(`${cli}: phiên bị thu hồi, đăng nhập lại bằng mã một lần`);
    const u = mk();
    await device(cli, u);
    ok((await fresh(cli, u)).loggedIn && !(await fresh(cli, u)).refused, "lần đầu: đăng nhập xong");
    A.markRelogin(cli, u.id);
    BG.pausePlan(u.id, cli, Date.now());
    const dead = await fresh(cli, u);
    ok(dead.loggedIn && dead.refused, "CLI vẫn báo đã đăng nhập, Synchro nói cần đăng nhập lại", dead);
    const l = await A.startLogin(cli, u.id);
    ok(l.state === "open_url" && !!l.userCode, "bấm Đăng nhập: có mã một lần", l);
    await sleep(2500);
    const wait = await A.status(cli, u.id), wait2 = await fresh(cli, u);
    ok(wait.login?.state === "open_url" && wait2.login?.state === "open_url" && wait2.login.userCode === l.userCode
      && wait2.login.startedAt === l.startedAt && wait2.loggedIn && wait2.refused,
    "chưa cho phép: lượt vẫn chờ với đúng mã đó, chưa ai coi là xong", wait2);
    ok(BG.pausedPlans(u.id).includes(cli), "việc nền vẫn nghỉ gói này");
    allowed.add(l.userCode);
    ok(await until(async () => (await A.status(cli, u.id)).login?.state === "done"),
      "cho phép trên trang: lượt báo xong");
    const s = await fresh(cli, u);
    ok(s.loggedIn && !s.refused && !s.relogin && A.loginTime(cli, u.id) >= l.startedAt, "gói dùng lại được", s);
    ok(!BG.pausedPlans(u.id).length && !BG.pauseInfo(u.id).plans.length, "việc nền dùng lại gói này ngay");
  }

  console.log("Dấu từ chối không tự hết");
  {
    const u = mk(), f = path.join(dir("codex", u), TOKEN.codex);
    await device("codex", u);
    const good = fs.readFileSync(f, "utf8");
    fs.writeFileSync(f, JSON.stringify({ mock: true, revoked: true }));
    const r = await say(u, "codex", "chào");
    ok(r.status === 409 && r.json.relogin === "codex", "lượt thật bị từ chối đăng nhập", r);
    ok(!(await usable("codex", u)), "ngay sau đó Tự động tránh gói này");
    A.retryPlan("codex", u.id);
    const s1 = await fresh("codex", u);
    ok(s1.refused && !s1.relogin && (await usable("codex", u)),
      "bấm làm mới: thẻ vẫn nói cần đăng nhập lại, Tự động được thử lại gói", s1);
    await say(u, "codex", "chào");
    later("codex", u);
    const s2 = await fresh("codex", u);
    ok(s2.refused && !s2.relogin && (await usable("codex", u)),
      "hơn 10 phút sau: thẻ vẫn nói cần đăng nhập lại, Tự động được thử lại gói", s2);
    const plan = (await SUBS.mergedProviders(u, [])).find((p) => p.plan?.cli === "codex")?.plan;
    ok(plan?.refused === true && plan.relogin === false,
      "bộ chọn model: ghi chú cần đăng nhập lại theo dấu từ chối, không mất sau 10 phút", plan);
    const env = { ...process.env, LOGIN_RENEW_CHILD: u.id };
    const c = spawnSync(process.execPath, ["tests/api/login-renew.test.mjs"], { env, encoding: "utf8" });
    ok(/CHILD \{"loggedIn":true,"refused":true\}/.test(c.stdout),
      "máy chủ khởi động lại: vẫn nhớ", c.stdout + c.stderr);
    fs.writeFileSync(f, good);
    const r2 = await say(u, "codex", "chào");
    const s3 = await fresh("codex", u);
    ok(r2.status === 200 && !s3.refused && !s3.relogin, "báo nhầm: một lượt chạy được là tự hết", [r2, s3]);
    A.markRelogin("codex", u.id);
    await A.logout("codex", u.id);
    ok(!(await fresh("codex", u)).refused, "đăng xuất: hết dấu");
  }
  {
    const u = mk();
    await device("codex", u);
    A.markRelogin("codex", u.id);
    A.retryPlan("codex", u.id);
    const r = await IMG.generateImages({ uid: u.id, prompt: "một quả táo", aspect: "1:1", count: 1 });
    ok(r.ok && r.cli === "codex" && !(await fresh("codex", u)).refused, "tạo được ảnh bằng gói đó: cũng hết dấu", r);
  }
  for (const cli of ["grok", "agy"]) {
    const u = mk(), f = path.join(dir(cli, u), TOKEN[cli]);
    fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
    fs.writeFileSync(f, "{}");
    A.markRelogin(cli, u.id);
    const s = await fresh(cli, u);
    ok(s.loggedIn && s.models.length > 0 && s.refused,
      `${cli}: đọc được danh sách model không chứng minh đăng nhập còn tốt`, s);
  }

  console.log("Antigravity: phiên cũ còn trên đĩa");
  {
    const u = mk(), f = path.join(dir("agy", u), TOKEN.agy);
    fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
    fs.writeFileSync(f, "phien-cu");
    A.markRelogin("agy", u.id);
    const l = await A.startLogin("agy", u.id);
    ok(l.state === "open_url" && !!l.url, "vẫn ra trang đăng nhập, không vào thẳng phiên cũ", l);
    await A.cancelLogin("agy", u.id);
    ok(fs.readFileSync(f, "utf8") === "phien-cu" && (await fresh("agy", u)).refused,
      "bấm Hủy: phiên cũ về chỗ, vẫn cần đăng nhập lại");
    await A.startLogin("agy", u.id);
    const bad = await A.submitCode("agy", u.id, "SAI-MA");
    await until(() => fs.existsSync(f), 5000);
    ok(bad.state === "error" && fs.readFileSync(f, "utf8") === "phien-cu" && (await fresh("agy", u)).refused,
      "mã sai: báo lỗi, không nhận nhầm phiên cũ là đăng nhập xong", bad);
    await A.startLogin("agy", u.id);
    const good = await A.submitCode("agy", u.id, "MOCK-AGY-OK");
    await A.cancelLogin("agy", u.id);
    const s = await fresh("agy", u);
    ok(good.state === "done" && s.loggedIn && !s.refused && fs.readFileSync(f, "utf8") === "mock-token"
      && !fs.existsSync(`${f}.old`), "mã đúng: phiên mới thay phiên cũ", [good, s]);
  }

  console.log("Hủy, hai tab, việc đang chạy dở");
  {
    const u = mk(), f = path.join(dir("agy", u), TOKEN.agy);
    fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
    fs.writeFileSync(f, "phien-cu");
    A.markRelogin("agy", u.id);
    await A.startLogin("agy", u.id);
    const check = A.submitCode("agy", u.id, "MOCK-AGY-OK");
    await sleep(100);
    await A.cancelLogin("agy", u.id);
    const r = await check, s = await fresh("agy", u);
    ok(r.state === "error" && !A.loginTime("agy", u.id) && s.refused && !s.login,
      "agy: bấm Hủy khi đang kiểm tra mã: không đọc phiên cũ rồi báo đăng nhập xong", [r, s]);
  }
  for (const cli of ["codex", "agy"]) {
    const u = mk(), f = path.join(dir(cli, u), TOKEN[cli]);
    if (cli === "agy") {
      fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
      fs.writeFileSync(f, "phien-cu");
    }
    const two = await Promise.all([A.startLogin(cli, u.id), A.startLogin(cli, u.id)]);
    const l = (await A.status(cli, u.id)).login, open = two.filter((x) => x.state === "open_url");
    ok(open.length === 1 && l.state === "open_url" && l.url === open[0].url && l.userCode === open[0].userCode
      && two.some((x) => x.state === "error" && /bị hủy/.test(x.message)),
    `${cli}: hai tab cùng bấm Đăng nhập: còn đúng một lượt, tab kia được báo`, [two, l]);
    if (cli === "codex") allowed.add(l.userCode); else await A.submitCode(cli, u.id, "MOCK-AGY-OK");
    const done = await until(async () => (await A.status(cli, u.id)).login?.state === "done");
    await A.cancelLogin(cli, u.id);
    ok(done && (await fresh(cli, u)).loggedIn && (cli === "codex" || fs.readFileSync(f, "utf8") === "mock-token"),
      `${cli}: lượt còn lại chạy tới nơi, phiên mới còn nguyên`);
  }
  {
    const u = mk(), t0 = Date.now();
    await device("codex", u);
    A.markRelogin("codex", u.id, t0);
    ok(!(await fresh("codex", u)).refused, "lượt bắt đầu trước khi đăng nhập lại bị từ chối: không phải phiên mới");
    A.markRelogin("codex", u.id, Date.now() + 1);
    ok((await fresh("codex", u)).refused, "lượt bắt đầu sau đó bị từ chối: đúng là phiên này");
  }
  {
    // CLI đọc trạng thái chậm đúng lúc lượt đăng nhập xong: kết quả đọc dở là của lúc trước, không được nhớ lại.
    const u = mk(), bin = path.join(BIN, "codex"), real = `${bin}.real`;
    const l = await A.startLogin("codex", u.id);
    fs.renameSync(bin, real);
    const sh = ["#!/bin/sh", `out=$("${real}" "$@" 2>&1); c=$?`, "sleep 3", 'echo "$out"', "exit $c", ""];
    fs.writeFileSync(bin, sh.join("\n"), { mode: 0o755 });
    const slow = fresh("codex", u);
    await sleep(1000);
    allowed.add(l.userCode);
    const old = await slow;
    fs.renameSync(real, bin);
    const s = await A.status("codex", u.id);
    ok(!old.loggedIn && old.login?.state === "done" && s.loggedIn,
      "đọc trạng thái dở lúc đăng nhập xong: lần hỏi sau đã thấy đăng nhập", [old, s]);
  }

  console.log("Claude: token dài hạn bị từ chối, chuyển sang tài khoản claude.ai");
  {
    const u = mk();
    await A.startLogin("claude", u.id);
    await A.submitCode("claude", u.id, "MOCK-CLAUDE-OK");
    ok(!!A.engineEnv("claude", u.id).CLAUDE_CODE_OAUTH_TOKEN, "đăng nhập lần đầu bằng token");
    A.markRelogin("claude", u.id);
    const l = await A.startLogin("claude", u.id, "oauth");
    await sleep(1000);
    const w = await fresh("claude", u);
    ok(l.state === "open_url" && w.login?.url === l.url && w.login.needsCode && w.loggedIn && w.refused,
      "chưa dán mã: lượt vẫn chờ với đúng link đó", w);
    const d = await A.submitCode("claude", u.id, "MOCK-CLAUDE-OK"), s = await fresh("claude", u);
    const left = A.engineEnv("claude", u.id).CLAUDE_CODE_OAUTH_TOKEN;
    ok(d.state === "done" && s.method === "oauth" && !s.refused && !left,
      "xong: lượt sau chạy bằng tài khoản mới, không dùng lại token đã chết", [d, s]);
  }
} finally {
  site.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
