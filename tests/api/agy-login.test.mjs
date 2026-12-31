// Đăng nhập Gemini qua Antigravity CLI: Synchro tự đi qua menu trong terminal dù hãng đổi lời, đổi thứ tự mục hay thêm
// menu, không trả lời thay người dùng điều khoản hay gói trả phí, và người dùng không bao giờ thấy chữ thô của
// terminal.
// Bản 1.6.0 đổi "Google OAuth" thành "Continue with Google": Synchro đứng chờ 20 giây rồi hiện cả màn hình terminal.
// Dùng CLI giả lập (tools/mock-cli/agy) trong terminal giả, không cần dev:mock.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 700));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-agylogin-"));
const HOME = path.join(tmp, "engine"), BIN = path.join(HOME, ".local", "bin"), DATA = path.join(tmp, "data");
Object.assign(process.env, { DATA_DIR: DATA, SYNCHRO_ENGINE_HOME: HOME, DATA_KEY: "agylogin-key" });
delete process.env.SYNCHRO_ENGINE_USER;
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(BIN, { recursive: true });
for (const f of fs.readdirSync("tools/mock-cli")) {
  fs.copyFileSync(path.join("tools/mock-cli", f), path.join(BIN, f));
  fs.chmodSync(path.join(BIN, f), 0o755);
}
const BASE = "http://127.0.0.1:9";
const cfg = (o = {}) => fs.writeFileSync(path.join(BIN, "mock-cli.json"), JSON.stringify({ base: BASE, ...o }));
cfg();
const warned = [];
console.warn = (...a) => { warned.push(a.join(" ")); };

const mods = await loadTs(["ai/cli_screen", "ai/cli_auth", "shared/i18n-dict"]);
const { "ai/cli_screen": S, "ai/cli_auth": A, "shared/i18n-dict": D } = mods;
const VI = /[ăâđêôơưàảãạáằẳẵặắầẩẫậấèẻẽẹéềểễệếìỉĩịíòỏõọóồổỗộốờởỡợớùủũụúừửữựứỳỷỹỵý]/i;
const en = (t) => {
  if (Object.prototype.hasOwnProperty.call(D.VI2EN, t)) return D.VI2EN[t];
  for (const [re, f] of D.RULES_EN) { const m = t.match(re); if (m) return f(m); }
  return t;
};
/** Câu cho người dùng: tiếng Việt, một dòng, không có ký hiệu của terminal, và có bản tiếng Anh. */
const clean = (m) => typeof m === "string" && VI.test(m) && !/[\n↑↓⣷\x1b]|^\s*>|Navigate|Welcome to/.test(m)
  && !VI.test(en(m));
let k = 0;
const user = () => `u${k++}`;
const gem = (u) => path.join(A.scopeDir("agy", u), ".gemini", "antigravity-cli");
const log = (u) => {
  const f = path.join(gem(u), "menu-input.log");
  return fs.existsSync(f) ? fs.readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
};
const keys = (u) => log(u).filter((x) => x.key).map((x) => x.key).join("");
const chosen = (u) => log(u).filter((x) => x.chosen).map((x) => x.chosen).join(" → ");
const T = "Select login method:", FOOT = "↑/↓ Navigate · enter Select";
const screen = (...rows) => S.screenOf(rows.join("\r\n"));
const step = (...rows) => S.loginStep(screen(...rows))?.key;

try {
  console.log("Dựng lại màn hình terminal");
  {
    ok(S.screenOf("mot\r\nhai\x1b[1A\rMOT\x1b[1B\r\x1b[2Kba").join("|") === "MOT|ba", "vẽ đè một dòng, xóa dòng");
    ok(S.screenOf("a\x1b[3;5Hb\x1b[H\x1b[2Cc").join("|") === "a c||    b", "nhảy con trỏ tới ô bất kỳ");
    ok(S.screenOf("cũ\x1b[2J\x1b[Hmới\x1b[?1049hphụ").join("|") === "phụ", "xóa màn hình, chuyển màn hình phụ");
    ok(S.screenOf("\x1b]0;tựa\x07chữ\x1b[1").join("|") === "chữ", "bỏ tựa đề và mã điều khiển in dở");
    const many = S.screenOf(Array.from({ length: 80 }, (_, i) => `d${i}`).join("\r\n"));
    ok(many.length === 50 && many.at(-1) === "d79", "cuộn khi quá 50 dòng", many.length);
    // Hàm chạy trong bộ hẹn giờ của máy chủ: đầu ra méo mó tới đâu cũng không được ném lỗi.
    const bits = ["\x1b[", "\x1b]8;;", "\x07", "A", "B", "H", "J", "K", "L", "M", "P", "@", "X", "b", "u", "s", "1", 
      "49", "999999", ";", "?", "\n", "\r", "\t", "\b", "\x1b", "chữ", "> 1. Google", "\x1b[1M",
      "\x1b[2J", "\x1b[5L", "\x1bM"];
    let threw = "", seed = 7;
    const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let i = 0; i < 3000 && !threw; i++) {
      const raw = Array.from({ length: 40 }, () => bits[rnd(bits.length)]).join("");
      try { const s = S.screenOf(raw); S.loginStep(s); S.linkText(raw, s); S.asksUser(s); S.vendorSentence(raw); }
      catch (e) { threw = `${e.message}: ${JSON.stringify(raw)}`; }
    }
    ok(!threw, "3000 đầu ra ngẫu nhiên: không ném lỗi", threw);
  }

  console.log("Chọn mục trong menu");
  {
    const W = " Welcome to the Antigravity CLI. You are currently not signed in.";
    ok(step(W, ` ${T}`, " > 1. Continue with Google", "   2. Use enterprise SSO", ` ${FOOT}`) === "\r", "bản 1.6.0");
    ok(step(W, ` ${T}`, " > 1. Google OAuth", "   2. Use a Google Cloud project", ` ${FOOT}`) === "\r", "bản cũ");
    ok(step(T, "> 1. Use enterprise SSO", "  2. Use an API key", "  3. Google account", FOOT) === "\x1b[B",
      "Google không ở đầu: đi xuống");
    ok(step(T, "  1. Sign in with Google", "❯ 2. Google Cloud project", FOOT) === "\x1b[A", "đang ở mục sau: đi lên");
    ok(step("How would you like to log in?", "", "❯ Personal Google account", "  Google Workspace (SSO)", "",
      "Press enter to confirm") === "\r", "lời khác hẳn, không đánh số");
    ok(step("╭─────────────────────────────╮", `│ ${T}        │`, "│   ○ Enterprise SSO          │",
      "│   ● Continue with Google    │", `│ ${FOOT} │`, "╰─────────────────────────────╯") === "\r",
    "menu trong khung");
    ok(step(T, "  1. Continue with Google", "  2. SSO", FOOT) === "\r"
      && step(T, "  1. SSO", "  2. Continue with Google", FOOT) === null, "không thấy dấu chọn: chỉ nhận mục đầu");
    ok(S.pickOption(["Continue with email", "Use enterprise SSO"]) === 0, "không có mục Google: mục đầu");
    ok(S.pickOption(["Upgrade to a paid plan ($20)", "Free, personal account"]) === 1
      && S.pickOption(["Buy credits", "Cancel"]) === -1, "không chọn mục trả phí");
    ok(step("Account type", "> 1. Personal", "  2. Work or school", FOOT) === "\r", "menu loại tài khoản");
    ok(step("Sign in", "Press Enter to open the browser") === "\r", "nhắc bấm Enter để mở trình duyệt");
    ok(step(T, "> 1. Continue with Google", "  2. SSO", FOOT, "Press Enter to open your browser") === "\r",
      "nhắc bấm Enter nằm dưới menu đã chọn");
    const closed = [
      ["Terms of Service", "> 1. Accept and sign in", "  2. Decline", FOOT],
      ["Choose your color scheme:", "> terminal", "  light", "[Next]", "↑/↓ Navigate · enter Confirm"],
      ["Do you trust the files in this folder?", "> 1. Yes", "  2. No", FOOT],
      ["Your account needs a plan", "> 1. Upgrade now", "  2. Exit", FOOT],
      ["By signing in you agree to the Terms.", "Press Enter to continue"],
      ["Help improve Antigravity?", "> [x] Share usage data with Google", "  [ ] No", FOOT],
      ["By signing in with Google you accept the Terms of Service.", "", "Continue with Google?", "> 1. Yes", "  2. No",
        FOOT],
      ["Terms of Service", ...Array.from({ length: 12 }, (_, i) => `Clause ${i + 1}.`), "", "Sign in to continue",
        "Press Enter to continue"],
      ["Share usage data with Google?", "> 1. Yes", "  2. No", FOOT],
      ["Allow Google to use your prompts and code to improve its products?", "> 1. Continue", "  2. Exit", FOOT],
    ];
    const other = [
      ["Allow Antigravity to control your browser?", "> 1. Yes", "  2. No", FOOT],
      ["Use your Google account photo?", "> 1. Yes", "  2. No", FOOT],
      ["Open the browser when a task is done?", "> 1. Always", "  2. Never", FOOT],
      ["Sign in to see your projects", "> 1. OK", "  2. Later", FOOT],
    ];
    ok(!other.some((c) => step(...c) !== null), "câu hỏi khác có nhắc Google, trình duyệt: không bấm gì",
      other.filter((c) => step(...c) !== null));
    const bad = closed.filter((c) => step(...c) !== null);
    ok(!bad.length, "điều khoản, bảng màu, tin thư mục, gói trả phí, chia sẻ dữ liệu: không bấm gì", bad);
    ok(!closed.some((c, i) => i !== 3 && !S.asksUser(screen(...c))),
      "màn hình làm quen: nhận ra là đang hỏi người dùng");
    ok(!S.loginStep(screen("Welcome back to the Antigravity CLI.", "> Ask anything")) && !S.asksUser(
      screen("Welcome back to the Antigravity CLI.", "> Ask anything")), "màn hình chat: không phải menu");
  }

  console.log("Link đăng nhập trong đầu ra");
  {
    const url = "https://accounts.google.com/o/oauth2/auth?access_type=offline&client_id=1071006060591-abc.apps."
      + "googleusercontent.com&code_challenge=Zk3-x_9&code_challenge_method=S256&prompt=consent&redirect_uri="
      + "https%3A%2F%2Fantigravity.google%2Foauth-callback&response_type=code&scope=openid+email&state=Q2hh-bG9";
    const found = (raw) => S.linkText(raw).split("\n").map((l) => /https:\/\/accounts\S+/.exec(l)?.[0]).find(Boolean);
    // Thư viện terminal ngắt sau dấu gạch nối: mỗi đoạn dài một khác.
    const g = "https://accounts.google.com/o/oauth2/auth?access_type=offline&client_id=1071006060591-tmhssin2h21lcre23"
      + "5vtolojh4g403ep.apps.googleusercontent.com&prompt=consent&redirect_uri=https%3A%2F%2Fantigravity.google%2Fcb";
    const cut = g.indexOf("-") + 1;
    ok(found(`${g.slice(0, cut)}\r\n${g.slice(cut)}\r\n\r\nauthorization code...`) === g,
      "link ngắt ở dấu gạch nối vẫn đủ");
    ok(!S.asksUser(S.screenOf(`${g}\r\nWelcome back\r\n`)), "chữ consent trong link không phải câu xin đồng ý");
    const wrap = (n) => url.match(new RegExp(`.{1,${n}}`, "g"));
    ok(found(`If not: ${url}\r\n\r\nPaste the code:`) === url, "một dòng");
    ok([60, 78, 80, 100].every((n) => found(`Open:\r\n${wrap(n).join("\r\n")}\r\nWaiting...`) === url), "bị ngắt dòng");
    ok(found(`${wrap(70).map((l) => `│ ${l.padEnd(70)} │`).join("\r\n")}\r\n╰──╯`) === url, "bị ngắt trong khung");
    ok(found(`\x1b]8;;${url}\x07Click here\x1b]8;;\x07`) === url
      && found(`\x1b]8;id=1;${url}\x1b\\${url.slice(0, 60)}…\x1b]8;;\x1b\\`) === url, "trong siêu liên kết OSC 8");
    ok(["or", "-----------", "Waiting", "code"].every((x) => found(`${url}\r\n${x}\r\n`) === url),
      "chữ đứng một mình dưới link không dính vào link", found(`${url}\r\nor\r\n`));
    ok(found(`\r\n${wrap(80).join("\r\n")}\r\nor\r\n`) === url, "link bị ngắt dòng, dưới có chữ: đủ, không thừa");
    ok(found(`${url}\x1b[2;1HSigning in`) === url, "chữ kế tiếp đặt bằng con trỏ không dính vào link");
  }

  console.log("Câu lỗi của hãng");
  {
    const V = S.vendorSentence;
    ok(V("Device code expired. Run `grok login --device-auth` again.") === "Device code expired.", "giữ câu đọc được");
    ok(V("\n OAuth error: Request failed with status code 400 Press Enter to retry.")
      === "OAuth error: Request failed with status code 400", "bỏ phần nhắc phím");
    ok(V(`Welcome\n${T}\n> 1. Continue with Google\n${FOOT}`) === null
      && V("Error: open /home/x/.gemini/token: permission denied") === null
      && V("panic: runtime error: invalid token index") === null
      && V("Login failed: see https://x.test/err") === null
      && V("Token expired\nAccount not eligible") === null, "chữ thô, đường dẫn, lỗi lập trình, nhiều câu: bỏ");
    const leaks = ["Invalid client secret GOCSPX-abcdefg12345 for this account.", "Token ya29A0ARrdaM expired.",
      "Invalid code abcdefghijklmnopqrstuvwxyz."].map(V);
    ok(!leaks.some(Boolean), "câu có mã hay khóa của ai đó: bỏ cả câu", leaks);
  }

  console.log("Đăng nhập thật qua terminal giả");
  const run = async (name, c, want, wantKeys) => {
    cfg(c);
    const u = user(), l = await A.startLogin("agy", u);
    ok(l.state === "open_url" && l.url.startsWith(`${BASE}/mock-login/agy?`) && chosen(u) === want
      && (wantKeys === undefined || keys(u) === wantKeys), name, [l, log(u)]);
    return [u, l];
  };
  {
    const [u] = await run("menu 1.6.0: bấm Enter đúng một lần, có link", {}, "Continue with Google",
      "\x1b[B\x1b[A\r");
    const d = await A.submitCode("agy", u, "MOCK-AGY-OK");
    ok(d.state === "done" && (await A.status("agy", u, { fresh: true })).loggedIn
      && !fs.existsSync(path.join(gem(u), "onboarding-input.log")),
    "dán mã: đăng nhập xong, không bấm màn hình làm quen", d);
    await run("menu bản cũ", { agyMenu: "1.5" }, "Google OAuth", "\x1b[B\x1b[A\r");
    await run("phím đầu bị mất: thử lại, vẫn Enter một lần", { agyLoseKeys: 1 }, "Continue with Google",
      "\x1b[B\x1b[A\r");
    await run("Google ở mục thứ ba, phím mũi tên đầu bị mất", { agyLoseKeys: 1, agyMenus: [
      { title: "How do you want to sign in?", options: ["Enterprise SSO", "API key", "Google"], right: 2 }] },
    "Google", "\x1b[B\x1b[B\x1b[B\r");
    await run("menu thứ hai rồi lời nhắc mở trình duyệt", { agyMenus: [
      { title: T, options: ["Continue with Google", "Use enterprise SSO"] },
      { title: "Choose an account type:", options: ["Google Workspace", "Personal Google account"], right: 1 },
      { press: "Press Enter to open the browser and sign in" }] },
    "Continue with Google → Personal Google account", "\x1b[B\x1b[A\r\x1b[B\r\r");
    await run("CLI chậm 4,5 giây sau khi chọn: không gõ thêm", { agyMenus: [
      { title: T, options: ["Continue with Google", "Use enterprise SSO"], wait: 4500 }] },
    "Continue with Google", "\x1b[B\x1b[A\r");
    const long = /code_challenge_method=S256$/;
    for (const [agyLink, name] of [["wrap", "link bị ngắt dòng"], ["osc8", "link trong OSC 8"],
      ["slow", "link in làm hai khúc"]]) {
      const [, l] = await run(name, { agyLink }, "Continue with Google");
      ok(long.test(l.url), `${name}: đủ tới cuối`, l.url);
    }
  }

  console.log("Lỗi: câu tiếng Việt, chữ thô chỉ vào nhật ký");
  {
    cfg({ agyMenus: [{ title: "Terms of Service: sign in with Google", options: ["I accept", "Decline"] }] });
    let u = user(), t0 = Date.now(), l = await A.startLogin("agy", u);
    ok(l.state === "error" && /chính bạn trả lời/.test(l.message) && clean(l.message) && !keys(u)
      && Date.now() - t0 < 12_000, "điều khoản trước khi đăng nhập: không bấm gì, nói rõ phải làm gì", [l, log(u)]);
    // CLI nhận Enter rồi đứng im: phím bấm thừa sẽ nằm chờ và trả lời luôn màn hình điều khoản kế tiếp.
    cfg({ agyMenus: [{ title: T, options: ["Continue with Google", "Use enterprise SSO"], wait: 4500 },
      { before: ["Terms of Service", "", "You must accept to go on.", ""], title: "Sign in with Google",
        options: ["Yes", "No"] }] });
    u = user(); l = await A.startLogin("agy", u);
    ok(l.state === "error" && /chính bạn trả lời/.test(l.message) && chosen(u) === "Continue with Google"
      && keys(u) === "\x1b[B\x1b[A\r", "điều khoản hiện chậm sau menu: không phím nào tới đó", [l, log(u)]);
    cfg({ agyMenus: [{ title: T, options: ["Continue with Google", "Use enterprise SSO"], right: 1 }] });
    u = user(); l = await A.startLogin("agy", u);
    ok(l.state === "error" && /không đưa ra link đăng nhập/.test(l.message) && clean(l.message),
      "không có link: câu tiếng Việt, không phải màn hình terminal", l);
    ok(keys(u) === "\x1b[B\x1b[A\r", "CLI đã nhận phím và in thêm chữ: không bấm nữa", log(u));
    ok(warned.some((w) => /Enter your organization domain/.test(w)), "nhật ký máy chủ có đoạn cuối đầu ra");
    cfg({ agyFail: "Error: Your account is not eligible for Antigravity in this region." });
    l = await A.startLogin("agy", user());
    ok(l.state === "error" && /“Your account is not eligible for Antigravity in this region\.”/.test(l.message)
      && clean(l.message), "hãng nói rõ lý do: giữ câu đó trong lời báo", l);
    cfg({ agyFail: "panic: runtime error: index out of range\ngoroutine 1 [running]:\nmain.go:12 +0x1d" });
    l = await A.startLogin("agy", user());
    ok(l.state === "error" && clean(l.message) && !/panic|goroutine|main\.go/.test(l.message),
      "CLI hỏng: không lộ chữ thô", l);
    cfg();
    u = user(); await A.startLogin("agy", u);
    l = await A.submitCode("agy", u, "SAI-MA");
    ok(l.state === "error" && /^Mã không đúng/.test(l.message) && clean(l.message) && !/SAI-MA/.test(l.message),
      "mã sai", l);
    u = user(); await A.startLogin("claude", u);
    l = await A.submitCode("claude", u, "sai");
    ok(l.state === "error" && /^Mã không đúng.*OAuth error/.test(l.message) && clean(l.message), "Claude: mã sai", l);
  }
  console.log("Google đòi xác minh tài khoản sau khi dán mã");
  {
    // Đúng các dòng bản 1.6.4 in ra trên máy chủ thật, link phía trên bị ngắt dòng.
    const real = (mark) => screen(" Please verify your account in your browser to continue:",
      " https://accounts.google.com/signin/continue?sarp=1&scc=1&plt=AKgnsbs", "",
      " Verification links expire after a few minutes. Select Retry after verifying or to get a fresh link.",
      ...["Other plan options", "Retry", "Sign out"].flatMap((o, i) => [` ${i === mark ? ">" : " "} ${i + 1}. ${o}`,
        ...(i ? [] : ["      Use a Gemini Enterprise plan or a Google Cloud project."])]), ` ${FOOT}`);
    ok([0, 1, 2, -1].map((i) => S.accountCheck(real(i))?.key).join("|") === "\x1b[B|\r|\x1b[A|", "biết phím tới Retry",
      [0, 1, 2, -1].map((i) => S.accountCheck(real(i))));
    ok(!S.accountCheck(screen(T, "> 1. Continue with Google", "  2. Use enterprise SSO", FOOT))
      && !S.accountCheck(screen("Network error", "> 1. Retry", "  2. Exit", FOOT)), "menu khác: không nhầm");
    const link = /\/mock-verify\/agy\?n=(\d)&continue=x{90}$/;
    const paste = async (agyVerify) => {
      cfg({ agyVerify });
      const u = user();
      await A.startLogin("agy", u);
      return [u, await A.submitCode("agy", u, "MOCK-AGY-OK")];
    };
    for (const kind of ["plain", "osc8"]) {
      const [u, l] = await paste({ link: kind });
      ok(l.state === "verify_account" && link.exec(l.verify?.url)?.[1] === "0" && l.verify.tries === 0, `${kind}: đưa link`, l);
      ok((await A.status("agy", u, { fresh: true })).login?.state === "verify_account", "tải lại trang vẫn còn link");
      const d = await A.confirmAccount("agy", u);
      ok(d.state === "done" && (await A.status("agy", u, { fresh: true })).loggedIn && chosen(u).endsWith("→ Retry"),
        `${kind}: xác minh xong là đăng nhập xong`, [d, chosen(u)]);
    }
    {
      const [u] = await paste({ times: 2 });
      const l = await A.confirmAccount("agy", u);
      ok(l.state === "verify_account" && link.exec(l.verify?.url)?.[1] === "1" && l.verify.tries === 1,
        "bấm khi chưa xác minh: vẫn ở lượt này, có link mới", l);
      ok((await A.confirmAccount("agy", u)).state === "done", "lần sau xác minh xong: đăng nhập được");
      ok(await A.confirmAccount("agy", u).catch((e) => /không còn/.test(e.message)), "lượt đã xong: không kiểm tra lại");
    }
    {
      const [u] = await paste({ silent: 6000 });
      const l = await A.confirmAccount("agy", u);
      ok(l.state === "done", "CLI im lặng 6 giây khi hỏi Google: chờ câu trả lời", l);
    }
    {
      const [u] = await paste({});
      await A.cancelLogin("agy", u);
      ok(!(await A.status("agy", u, { fresh: true })).login, "hủy giữa lúc xác minh");
      const [, l] = await paste({ link: null });
      ok(l.state === "error" && /không đưa ra link/.test(l.message) && clean(l.message), "không có link: nói cách làm", l);
    }
    cfg();
    const u = user(); await A.startLogin("agy", u);
    const l = await A.submitCode("agy", u, "MOCK-AGY-OLD");
    ok(l.state === "error" && /^Mã không đúng/.test(l.message) && clean(l.message) && !/invalid_grant/.test(l.message),
      "mã cũ (invalid_grant): nói đúng là mã, không lộ chữ thô", l);
    ok(!warned.some((w) => /MOCK-AGY-O|mock-verify\/agy\?/.test(w)), "nhật ký không có mã hay link xác minh");
  }
  for (const cli of ["codex", "grok", "claude"]) {
    const bin = path.join(BIN, cli), real = fs.readFileSync(bin);
    const say = async (text) => {
      const echo = `printf '%b\\n' '${text}'`;
      fs.writeFileSync(bin, `#!/bin/sh\n${echo}\n${echo} >&2\nexit 1\n`, { mode: 0o755 });
      return A.startLogin(cli, user());
    };
    const raw = await say("\\033[1mUsage\\033[0m: --flag <x>\\n  at Object.run (/opt/cli/main.js:3:1)");
    const said = await say("Error: Device code expired. Run login again.");
    fs.writeFileSync(bin, real, { mode: 0o755 });
    ok(raw.state === "error" && clean(raw.message) && !/Usage|main\.js/.test(raw.message)
      && said.state === "error" && clean(said.message) && /“Device code expired\.”/.test(said.message),
    `${cli}: chữ thô thành câu tiếng Việt, câu "hết hạn" của hãng còn nguyên`, [raw, said]);
  }
} finally {
  for (let i = 0; i < k; i++) for (const c of ["agy", "claude", "codex", "grok"]) await A.cancelLogin(c, `u${i}`);
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
