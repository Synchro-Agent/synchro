// Hạn mức của gói đăng nhập: còn nguyên sau khi khởi động lại và giữa hai tiến trình (db/migrations/013), đọc hạn
// mức gói Google bằng lệnh `agy usage` hoặc bằng màn hình của mọi bản đã biết, không bấm phím vào câu hỏi của người
// dùng, không để trang Mức dùng chờ. Dùng CLI giả lập (tools/mock-cli) trong terminal giả, không cần dev:mock.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 900));
};
const H = 3600e3, D = 24 * H;
const child = process.argv[2];
const tmp = child ? process.env.PL_TMP : fs.mkdtempSync(path.join(os.tmpdir(), "synchro-planlimits-"));
const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin"), DATA = path.join(tmp, "data");
Object.assign(process.env, { DATA_DIR: DATA, SYNCHRO_ENGINE_HOME: HOME, DATA_KEY: "planlimits-key" });
delete process.env.SYNCHRO_ENGINE_USER;

if (child) {
  // Tiến trình khác trên cùng cơ sở dữ liệu: chạy một đoạn lệnh, in kết quả dạng JSON.
  const m = await loadTs(["ai/subs", "ai/planstore", "ai/cli_auth"]);
  const run = new Function("S", "P", "A", `return (async () => (${child}))()`);
  const v = await run(m["ai/subs"], m["ai/planstore"], m["ai/cli_auth"]);
  fs.writeFileSync(path.join(tmp, "out.json"), JSON.stringify(v ?? null));
  process.exit(0);
}

fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(BIN, { recursive: true });
for (const f of fs.readdirSync("tools/mock-cli")) {
  fs.copyFileSync(path.join("tools/mock-cli", f), path.join(BIN, f));
  fs.chmodSync(path.join(BIN, f), 0o755);
}
const cfg = (o = {}) =>
  fs.writeFileSync(path.join(BIN, "mock-cli.json"), JSON.stringify({ base: "http://127.0.0.1:9", ...o }));
cfg();
const warned = [];
console.warn = (...a) => { warned.push(a.join(" ")); };

const mods = await loadTs(["ai/subs", "ai/planstore", "ai/agyusage", "ai/cli_auth", "authstore", "purge",
  "app/api/usage/route", "server/auth/sessions"], { lazy: true });
const { "ai/subs": S, "ai/planstore": P, "ai/agyusage": Q, "ai/cli_auth": A, authstore: AS, purge: PU,
  "app/api/usage/route": R, "server/auth/sessions": SE } = mods;
const other = (code) => new Promise((done, bad) => {
  const p = spawn(process.execPath, [fileURLToPath(import.meta.url), code],
    { env: { ...process.env, PL_TMP: tmp }, stdio: ["ignore", "ignore", "pipe"] });
  let err = "";
  p.stderr.on("data", (d) => { err += d; });
  const read = () => JSON.parse(fs.readFileSync(path.join(tmp, "out.json"), "utf8"));
  p.on("close", (c) => (c ? bad(new Error(err)) : done(read())));
});
const gemDir = (u) => path.join(A.scopeDir("agy", u), ".gemini", "antigravity-cli");
const marker = (cli, u) => path.join(DATA, "engine-tokens", `${cli}-${u}.login`);
const signIn = (cli, u) => {
  fs.mkdirSync(path.dirname(marker(cli, u)), { recursive: true });
  fs.writeFileSync(marker(cli, u), "x");
};
const google = (u, ready = true) => {
  if (!A.everLoggedIn("agy", u)) signIn("agy", u);
  fs.mkdirSync(path.join(gemDir(u), "cache"), { recursive: true });
  fs.writeFileSync(path.join(gemDir(u), "antigravity-oauth-token"), "mock");
  if (ready) fs.writeFileSync(path.join(gemDir(u), "cache", "onboarding.json"), '{"onboardingComplete":true}');
  fs.writeFileSync(path.join(gemDir(u), "..", "mock-sessions.json"), '{"a":3}');
};
const keys = (u) => {
  const f = path.join(gemDir(u), "panel-input.log");
  return fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l)).join("") : "";
};
// Máy bận thì CLI giả lập cũng khởi động chậm: các mốc "dừng sớm" cộng thêm đúng phần chậm đó.
const lag = () => {
  const t0 = Date.now();
  spawnSync(process.execPath, ["-e", "0"]);
  return 6 * (Date.now() - t0);
};
const by = (ws, id) => ws.find((w) => w.window === id);
const user = (id) => ({ id, email: `${id}@t.test`, role: "user" });
const near = (t, ms) => Math.abs(t - Date.now() - ms) < 90_000;

try {
  console.log("1. Hạn mức và lần bị chặn sống qua khởi động lại");
  {
    signIn("claude", "u1"); signIn("claude", "u2");
    const five = Date.now() + 2 * H, week = Date.now() + 3 * D;
    P.saveLimits("claude", "u1", [
      { window: "five_hour", usedPct: 42, resetsAt: five, status: "allowed", raw: "bí mật" },
      { window: "seven_day", usedPct: 18, resetsAt: week, status: "allowed" }], { plan: "Max" });
    S.noteQuota("claude", "u1", "opus", "You've hit your Opus weekly limit, try again in 3 hours");
    P.saveBlock("agy", "u1", P.OTHER_GROUP, Date.now() + H);
    const v = await other(`{ l: P.readLimits("claude", "u1"), u: await S.subUsage({ id: "u1" }, "claude"),
      plan: S.planBlock("claude", "u1"), opus: S.modelBlock("claude", "u1", "opus"),
      sonnet: S.modelBlock("claude", "u1", "sonnet"), g: S.agyOtherBlock("u1"), two: P.readLimits("claude", "u2") }`);
    const [w0] = v.u.windows;
    ok(v.u.windows.length === 2 && w0.usedPct === 42 && w0.resetsAt === five && v.u.plan === "Max"
      && Date.now() - v.u.at < 60_000, "tiến trình mới: đủ số, giờ đặt lại, tên gói, lúc đọc", v.u);
    ok(near(v.opus, 3 * H) && !v.plan && !v.sonnet && near(v.g, H),
      "model đang bị chặn vẫn bị chặn, model khác thì không", v);
    ok(!v.two, "không lẫn sang người dùng khác", v.two);
    const raw = AS.db().prepare("SELECT windows FROM plan_limits WHERE user_id = 'u1'").get().windows;
    ok(!/bí mật|raw/.test(raw), "chỉ lưu các trường đã rút gọn, không lưu dữ liệu thô của hãng", raw);
  }
  {
    signIn("claude", "old");
    fs.utimesSync(marker("claude", "old"), new Date(Date.now() - 20 * D), new Date(Date.now() - 20 * D));
    const past = Date.now() - 2 * H;
    P.saveLimits("claude", "old", [{ window: "five_hour", usedPct: 100, resetsAt: past, status: "rejected" },
      { window: "seven_day", usedPct: 70, resetsAt: past, status: "allowed" }], { at: Date.now() - 9 * H });
    const u = await other(`S.subUsage({ id: "old" }, "claude")`);
    const s = by(u.windows, "five_hour"), w = by(u.windows, "seven_day");
    ok(s.usedPct === 0 && s.idle && w.usedPct === 0 && w.resetsAt === past + 7 * D && !S.planBlock("claude", "old"),
      "số cũ đã qua mốc đặt lại: phiên về 0, tuần sang mốc sau, gói không còn bị chặn", u);
    ok(near(u.at, -9 * H), "lúc đọc là lúc hãng trả số, không phải lúc khởi động", u.at);
  }

  console.log("2. Hai tiến trình cùng lúc: số mới hơn thắng");
  {
    const win = (p) => [{ window: "seven_day", usedPct: p, resetsAt: Date.now() + D, status: "allowed" }];
    P.saveLimits("claude", "u2", win(30));
    await other(`P.saveLimits("claude", "u2", ${JSON.stringify(win(55))})`);
    ok(P.readLimits("claude", "u2").windows[0].usedPct === 55,
      "tiến trình kia ghi số mới: thấy ngay, không cần tải lại");
    P.saveLimits("claude", "u2", win(10), { at: Date.now() - 60_000, full: true });
    ok(P.readLimits("claude", "u2").windows[0].usedPct === 55, "số đọc trước đó về muộn: không đè số mới");
    P.saveLimits("claude", "u2", [{ window: "five_hour", usedPct: 5, status: "allowed" }]);
    ok(P.readLimits("claude", "u2").windows.length === 2, "lượt chat báo một cửa sổ: cửa sổ kia giữ nguyên");
    await other(`S.noteQuota("claude", "u2", "x", "weekly limit reached, try again in 2 hours")`);
    ok(near(S.planBlock("claude", "u2"), 2 * H), "gói bị chặn ở tiến trình kia: tiến trình này không thử lại");
    P.clearBlocks("claude", "u2", "sonnet");
    ok(!(await other(`S.planBlock("claude", "u2")`)), "lượt chạy được ở tiến trình này: hết chặn ở cả hai");
  }

  console.log("3. Đăng xuất, đăng nhập lại, xóa tài khoản");
  {
    await other(`(async () => { await A.logout("claude", "u1"); S.forgetPlan("claude", "u1"); })()`);
    ok(!P.readLimits("claude", "u1") && !S.modelBlock("claude", "u1", "opus")
      && P.readBlock("agy", "u1", P.OTHER_GROUP),
      "đăng xuất ở tiến trình kia: quên hạn mức và lần chặn của đúng gói đó");
    await new Promise((r) => setTimeout(r, 20));
    P.saveBlock("claude", "u2", "", Date.now() + H);
    await new Promise((r) => setTimeout(r, 20));
    signIn("claude", "u2");
    ok(!P.readLimits("claude", "u2") && !S.planBlock("claude", "u2"),
      "đăng nhập lại (có thể là tài khoản khác): bỏ số cũ");
    const u = AS.createUser({ email: "xoa@t.test", name: "Xóa", verified: true });
    P.saveLimits("codex", u.id, [{ window: "seven_day", usedPct: 1 }]); P.saveBlock("codex", u.id, "", Date.now() + H);
    await PU.purgeUser(u.id);
    const n = (t) => AS.db().prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE user_id = ?`).get(u.id).n;
    ok(n("plan_limits") === 0 && n("plan_blocks") === 0, "xóa tài khoản: không còn dòng nào");
  }

  console.log("4. Đọc bảng: JSON, chữ, đã dùng, còn lại, đổi tên");
  {
    const line = JSON.stringify({ quota: { "gemini-weekly": { remaining_fraction: 0.9378, reset_in_seconds: 7200 },
      "3p-5h": { used_percentage: 12 } } });
    const j = Q.agyJson(`Checking for updates...\n${line}\n`);
    ok(by(j, "gemini_weekly").usedPct === 6.22 && near(by(j, "gemini_weekly").resetsAt, 2 * H)
      && by(j, "other_session").usedPct === 12, "JSON bọc kiểu khác, có dòng chữ phía trước", j);
    ok(Q.agyJson("Weekly 50%") === null, "không phải JSON: báo để đọc như chữ");
    const t = Q.agyWindows("Gemini\n Weekly limit 31% used (69% left)\n Daily limit: 5% used, resets in 6h\nWarp pool\n"
      + " Weekly limit 100% used\n> gemini-4  weekly 88%");
    ok(by(t, "gemini_weekly").usedPct === 31
      && t.some((w) => w.kind === "other" && w.label === "Daily" && w.usedPct === 5)
      && t.find((w) => w.group === "Warp pool")?.status === "rejected", "chữ: đã dùng, cửa sổ ngày, nhóm tên lạ", t);
  }

  console.log("5. Lệnh agy usage");
  const read = async (id, o, ready = true) => {
    cfg(o); google(id, ready); warned.length = 0;
    const extra = lag(), t0 = Date.now(), u = await S.subUsage(user(id), "agy", { fresh: true });
    const ms = Date.now() - t0;
    return { u, ms, extra: extra + lag(), log: warned.filter((x) => x.startsWith("[agy-usage]")), keys: keys(id) };
  };
  const four = (u) => u.windows.length >= 3 && by(u.windows, "gemini_session")?.usedPct === 36
    && by(u.windows, "gemini_weekly")?.usedPct === 12 && by(u.windows, "gemini_weekly").resetsAt > Date.now() + 2 * D;
  for (const [id, o, n] of [["j1", {}, "bản 1.6: agy usage --json"],
    ["j2", { agyVersion: "1.5.10", agyPanel: "odd" }, "bản 1.5.10: agy -p /usage"],
    ["j3", { agyUsage: "text" }, "trả bằng chữ"]]) {
    const r = await read(id, o);
    ok(four(r.u) && !r.log.length && !r.keys && r.ms < 8000 + r.extra,
      `${n}: đủ số, không mở phiên chat (${r.ms} ms)`, r);
  }
  {
    let r = await read("j4", { agyUsage: "own" });
    ok(!S.planBlock("agy", "j4") && S.modelBlock("agy", "j4", "gemini-4-argon") > Date.now()
      && !S.modelBlock("agy", "j4", "gemini-3.8-flash"), "model có hạn mức riêng đã hết: chỉ model đó nghỉ", r.u);
    r = await read("j5", { agyUsage: "odd" });
    ok(by(r.u.windows, "gemini_session").usedPct === undefined && !by(r.u.windows, "gemini_weekly").resetsAt
      && !by(r.u.windows, "other_session"), "mốc 1970, số lượt thay phần trăm, mục đã tắt: không bịa số", r.u);
    r = await read("j6", { agyUsage: "info", agyPanel: "odd" });
    ok(r.u.step === "none" && !r.keys, "gói dùng chung không có số: nói rõ, không mở màn hình", r);
    r = await read("j7", { agyUsage: "signin", agyPanel: "odd" });
    ok(r.u.step === "signin" && !r.keys, "hãng đòi đăng nhập lại", r);
    r = await read("j8", { agyUsage: "fail", agyPanel: "v16" });
    ok(four(r.u), "lệnh hỏng: đọc bằng màn hình", r);
  }

  console.log("6. Màn hình tương tác của bản cũ và bản không có lệnh");
  const old = { agyVersion: "1.4.7", agyUsage: "unknown" };
  for (const how of ["v16", "redraw", "slow", "suggest"]) {
    const r = await read(`p-${how}`, { ...old, agyVersion: "1.1.0", agyPanel: how });
    ok(four(r.u) && !r.log.length, `${how}: đọc được (${r.ms} ms)`, r);
  }
  {
    const r = await read("p-old", { agyVersion: "1.1.0" });
    ok(four(r.u) && r.u.windows.length === 4, `bố cục 1.4.7 (${r.ms} ms)`, r);
    const v = await read("p-used", { agyUsage: "unknown", agyPanel: "used" });
    ok(four(v.u) && v.u.windows.some((w) => w.group === "Nano pool" && w.status === "rejected")
      && by(v.u.windows, "other_weekly")?.usedPct === 0, "nhóm và cửa sổ đổi tên, số là phần đã dùng", v);
  }
  const asks = { trust: "trust", terms: "first-run", update: "question", yesno: "question" };
  for (const [how, step] of Object.entries(asks)) {
    const r = await read(`q-${how}`, { agyUsage: "unknown", agyPanel: how });
    ok(r.u.step === step && !r.keys && r.ms < 12_000 + r.extra,
      `${how}: báo cần người dùng, không bấm phím nào (${r.ms} ms)`, r);
  }
  for (const [how, limit] of [["odd", 14_000], ["deaf", 14_000], ["spin", 25_000], ["die", 12_000]]) {
    const r = await read(`x-${how}`, { agyUsage: "unknown", agyPanel: how });
    const l = r.log[0] ?? "";
    ok(!r.u.windows.length && r.log.length === 1 && r.ms < limit + r.extra
      && !r.keys.includes("\r") === (how !== "spin"),
      `${how}: dừng sớm, một dòng nhật ký (${r.ms} ms)`, r);
    ok(/bản 1\.6\.0/.test(l) && !/nguyen|van a|example|lively|448213|\/home/i.test(l) && !l.includes("\n"),
      `${how}: nhật ký có số bản, không có email, tên, đường dẫn`, l);
    ok([...l.matchAll(/"([^"]*)"/g)].map((m) => m[1]).join("").length <= 400, `${how}: bản phác tối đa 400 ký tự`, l);
    if (process.env.SHOW) console.log("     ", l);
  }

  console.log("7. Giữ số cũ, đăng xuất giữa chừng, trang không phải chờ");
  {
    await read("k1", {});
    const r = await read("k1", { agyUsage: "unknown", agyPanel: "trust" });
    ok(four(r.u) && r.u.step === "trust", "lần đọc sau vướng câu hỏi: vẫn hiện số đọc được gần nhất", r.u);
    cfg({ agyUsage: "hang" }); google("k2");
    const going = S.subUsage(user("k2"), "agy", { fresh: true });
    await new Promise((y) => setTimeout(y, 1500));
    cfg({});
    await A.logout("agy", "k2"); S.forgetPlan("agy", "k2");
    await going;
    ok(!P.readLimits("agy", "k2"), "đăng xuất trong lúc đang đọc: số về muộn không được ghi lại");

    const u = AS.createUser({ email: "trang@t.test", name: "Trang", verified: true });
    const B = "http://localhost:3999", cookie = SE.createSession(u, new Request(B), "password").split(";")[0];
    const get = async (q) => {
      const t0 = Date.now(), x = await R.GET(new Request(`${B}/api/usage?${q}`, { headers: { cookie } }));
      return { j: await x.json(), ms: Date.now() - t0 };
    };
    cfg({ agyVersion: "1.1.0", agyPanel: "slow" }); google(u.id); signIn("claude", u.id);
    P.saveLimits("claude", u.id, [{ window: "seven_day", usedPct: 9, status: "allowed" }]);
    await A.status("agy", u.id);
    const all = await get("all=1&fresh=1"), g = all.j.vendors.find((v) => v.vendor === "google");
    ok(g.sub?.reading && all.ms < 5000 + lag(),
      `trang Mức dùng trả lời ngay, thẻ Gemini báo đang đọc (${all.ms} ms)`, all);
    const one = await get("provider=sub-agy&fresh=1");
    ok(one.j.sub.reading && one.ms < 4000 + lag(), `một hãng: chờ tối đa 3 giây (${one.ms} ms)`, one);
    let last;
    for (let i = 0; i < 40; i++) {
      last = await get("all=1&idle=1");
      if (!last.j.vendors.find((v) => v.vendor === "google").sub.reading) break;
      await new Promise((y) => setTimeout(y, 500));
    }
    const done = last.j.vendors.find((v) => v.vendor === "google").sub;
    ok(!done.reading && four(done), "hỏi lại sau ít giây: có số", done);
  }
} catch (e) {
  fail++;
  console.log("  ✗", e.stack);
} finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
