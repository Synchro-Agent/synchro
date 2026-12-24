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

  console.log("4. Đổi tài khoản giữa lượt, hãng nói còn hạn mức, gói không báo hạn mức");
  {
    const enter = (cli, u) => {
      signIn(cli, u);
      const dir = A.scopeDir(cli, u);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, ".mock-login"), "1");
    };
    const again = async (cli, u) => {
      await A.logout(cli, u); S.forgetPlan(cli, u);
      await new Promise((r) => setTimeout(r, 20));
      enter(cli, u);
    };
    const ask = (u, text) => S.subTurn({ user: user(u), model: "sub-claude/sonnet", system: "",
      messages: [{ role: "user", content: text }] });
    for (const [u, text, code] of [["m1", "[mock:quota] chào", 429], ["m2", "chào", 200]]) {
      cfg({ startMs: 6000 }); enter("claude", u);
      await A.status("claude", u);
      const going = ask(u, text);
      await new Promise((r) => setTimeout(r, 2500));
      await again("claude", u); P.saveBlock("claude", u, "", Date.now() + H);
      const r = await going, left = P.readLimits("claude", u);
      ok(r.status === code && !left?.windows.length && near(S.planBlock("claude", u), H),
        `lượt của tài khoản cũ xong (${code}): không ghi hạn mức, không chặn hay bỏ chặn tài khoản mới`, { r, left });
    }
    cfg();
    signIn("codex", "m3");
    const login = A.loginTime("codex", "m3");
    await again("codex", "m3");
    P.saveLimits("codex", "m3", [{ window: "seven_day", usedPct: 100 }], { full: true, login });
    ok(S.noteQuota("codex", "m3", "x", "usage limit reached", login) === "plan" && !S.planBlock("codex", "m3")
      && !P.readLimits("codex", "m3"), "số và lần từ chối về muộn sau khi đăng nhập lại: bỏ");
  }
  {
    const wk = (p, more = {}) => (
      { window: "seven_day", usedPct: p, resetsAt: Date.now() + 5 * D, status: "allowed", ...more });
    signIn("codex", "f1");
    P.saveLimits("codex", "f1", [wk(40)], { full: true });
    S.noteQuota("codex", "f1", "x", "You've hit your usage limit. Try again in 3 days 2 hours.");
    const at = Date.now(), later = at + 6 * 60_000;
    P.saveLimits("codex", "f1", [wk(41)], { full: true, from: at - 5000 });
    ok(S.planBlock("codex", "f1") > at + 2 * D, "bảng hỏi trước lần bị từ chối: vẫn chặn");
    P.saveLimits("codex", "f1", [wk(0)], { full: true });
    ok(S.planBlock("codex", "f1") > at + 2 * D, "vừa bị từ chối mà bảng của hãng chưa kịp đổi: vẫn chặn");
    P.saveLimits("codex", "f1", [wk(100, { status: "rejected" })], { full: true, from: later });
    P.saveLimits("codex", "f1", [wk(1)]);
    ok(S.planBlock("codex", "f1") > at + 2 * D, "bảng còn chạm hạn mức, hay chỉ một cửa sổ lẻ: vẫn chặn");
    P.saveLimits("codex", "f1", [wk(1), wk(100, { window: "own:seven_day", group: "Own", status: "rejected" })],
      { full: true, plan: "pro", from: later });
    ok(!(await other(`S.planBlock("codex", "f1")`)), "hãng nói gói còn hạn mức (nâng gói, đặt lại sớm): hết chặn");

    const g = (gid, group, p) => ({ window: `${gid}_weekly`, group, usedPct: p, resetsAt: Date.now() + 5 * D,
      status: p >= 100 ? "rejected" : "allowed" });
    const both = (gem, oth) => [g("gemini", "Gemini models", gem), g("other", "Claude and GPT models", oth)];
    signIn("agy", "f2");
    P.saveBlock("agy", "f2", P.OTHER_GROUP, Date.now() + H);
    P.saveLimits("agy", "f2", both(5, 100), { full: true, from: later });
    ok(near(P.readBlock("agy", "f2", P.OTHER_GROUP), H), "nhóm Claude / GPT còn hết: vẫn chặn nhóm đó");
    P.saveLimits("agy", "f2", both(100, 5), { full: true, from: later });
    ok(!S.agyOtherBlock("f2") && S.planBlock("agy", "f2"),
      "nhóm Claude / GPT còn hạn mức: hết chặn, nhóm Gemini thì không");
    P.saveLimits("agy", "f2", [], { step: null, full: true });
    ok(S.planBlock("agy", "f2"), "lần đọc hỏng: giữ số cũ");
    P.saveLimits("agy", "f2", [], { step: "none", full: true });
    const l = P.readLimits("agy", "f2");
    ok(!l.windows.length && l.step === "none" && !S.planBlock("agy", "f2"), "gói không còn báo hạn mức: bỏ số cũ", l);
    P.saveBlock("agy", "f2", P.OTHER_GROUP, Date.now() + H);
    P.clearBlocks("agy", "f2", "gemini-3.8-flash");
    ok(near(S.agyOtherBlock("f2"), H), "lượt Gemini chạy được: nhóm Claude / GPT vẫn nghỉ");
    P.clearBlocks("agy", "f2", "claude-opus-4-6");
    ok(!S.agyOtherBlock("f2"), "lượt Claude qua gói Google chạy được: cả nhóm hết chặn");
  }

  console.log("5. Đọc bảng: JSON, chữ, đã dùng, còn lại, đổi tên");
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

  console.log("6. Lệnh agy usage");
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

  console.log("7. Màn hình tương tác của bản cũ và bản không có lệnh");
  const old = { agyVersion: "1.4.7", agyUsage: "unknown" };
  for (const how of ["v16", "redraw", "slow", "suggest", "plainbox"]) {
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
  {
    const box = ["╭────╮", "│ >  │", "╰────╯"], tip = "New: read the updated terms and pick a theme";
    const chats = { "khung viền": [tip, ...box], "dòng nhắc phím": [tip, ">", "? for shortcuts"],
      "chữ mờ": [tip, "> Ask anything"], "mẹo đánh số": ["Tips", "1. Ask questions", "2. Edit files", ...box],
      "mẹo ngay trên ô": ["Need help? Type /help to see commands", ...box] };
    for (const [n, rows] of Object.entries(chats)) ok(Q.waitsFor(rows) === null, `ô chat, ${n}: không phải câu hỏi`);
    ok(Q.waitsFor(["Do you trust the files in this folder?", "> 1. Yes", "  2. No", ...box, "? for shortcuts"])
      === "trust", "menu mở phía trên ô chat: vẫn là câu hỏi");
  }
  const asks = { trust: "trust", terms: "first-run", update: "question", yesno: "question", trustline: "trust",
    termsline: "first-run", name: "question", namebox: "question", menu: "question", askfirst: "question" };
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

  {
    const o = (x) => Q.outline(x, 400);
    const hide = { "Signed in as +84 912 345 678": /^Signed in x2 \+#$/, "server 192.168.1.5": /^server #$/,
      "Enter code 4821 9930 on your phone": /^Enter code # on your x5$/,
      "key sk-1234-5678-9012-3456": /^key x2-#$/, "call 912 345 678 left": /^x4 # left$/ };
    for (const [text, want] of Object.entries(hide)) ok(want.test(o(text)), `nhật ký che số: ${text}`, o(text));
    const keep = "Weekly limit 36.5% used resets in 5d 2h 12 minutes 3 requests left";
    ok(o(keep) === keep, "nhật ký giữ phần trăm, thời lượng, số lượt", o(keep));
  }

  console.log("8. Giữ số cũ, đăng xuất giữa chừng, trang không phải chờ");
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
