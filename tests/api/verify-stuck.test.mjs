// Thư xác minh hết hạn hay thất lạc: lời chỉ dẫn phải làm được. Tài khoản chưa xác minh không đăng nhập được (trả lời
// y như sai mật khẩu, để không lộ email nào đã đăng ký), nên lời báo chỉ sang đặt lại mật khẩu: làm xong thì email
// cũng được xác minh. Kèm thư báo đổi mật khẩu theo ngôn ngữ của app, không theo ngôn ngữ trình duyệt.
// Tự chạy được, không cần dev:mock.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 500));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-stuck-"));
const MAIL = path.join(tmp, "mail"), B = "http://localhost:3200";
Object.assign(process.env, { DATA_DIR: path.join(tmp, "data"), DATA_KEY: "stuck", SYNCHRO_RELAX_LIMITS: "1", APP_URL: B,
  MAIL_CAPTURE_DIR: MAIL });
delete process.env.SYNCHRO_VERIFY_GATE_DEFAULT;
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mails = (to) => (fs.existsSync(MAIL) ? fs.readdirSync(MAIL).sort() : [])
  .map((f) => JSON.parse(fs.readFileSync(path.join(MAIL, f), "utf8"))).filter((m) => m.to === to);
const waitMail = async (to, n) => {
  for (let i = 0; i < 60 && mails(to).length < n; i++) await sleep(50);
  return mails(to);
};
const M = await loadTs(["authstore", "shared/i18n-dict", "api/auth/signup/route", "api/auth/login/route",
  "api/auth/verify/route", "api/auth/forgot/route", "api/auth/reset/route", "api/auth/password/route"]);
const AS = M.authstore;
let ip = 0;
const call = async (route, body, { cookie = "", accept = "en-US" } = {}) => {
  const r = await M[`api/auth/${route}/route`].POST(new Request(`${B}/api/auth/${route}`, { method: "POST",
    headers: { origin: B, host: "localhost:3200", "content-type": "application/json", "user-agent": "t",
      "accept-language": accept, "x-forwarded-for": `7.7.7.${++ip}`, cookie }, body: JSON.stringify(body) }));
  const set = (r.headers.getSetCookie?.() ?? []).find((c) => c.startsWith("synchro_session="));
  return { s: r.status, j: await r.json(), cookie: set?.split(";")[0] ?? "" };
};
const EMAIL = "moi@stuck.test", PW = "Mat-khau-moi-456";

console.log("1. Đường dẫn xác minh hết hạn");
await call("signup", { email: EMAIL, password: PW, lang: "vi",
  profile: { fullName: "Người Mới", birthDate: "2000-01-01" } });
const token = /verify#([\w-]+)/.exec((await waitMail(EMAIL, 1))[0]?.text ?? "")?.[1];
AS.db().prepare("UPDATE email_verifications SET expires_at = 1").run();
const bad = await call("verify", { token, action: "check" });
ok(!!token && bad.s === 400, "đường dẫn hết hạn: 400", bad);
ok(/đặt lại mật khẩu/i.test(bad.j.error) && !/đăng nhập rồi gửi lại/i.test(bad.j.error),
  "lời báo chỉ sang đặt lại mật khẩu, không bảo đăng nhập", bad.j);
const en = M["shared/i18n-dict"].VI2EN[bad.j.error];
ok(/reset your password/i.test(en ?? ""), "có bản tiếng Anh", en);

console.log("2. Đăng nhập không lộ email nào đã đăng ký");
const right = await call("login", { email: EMAIL, password: PW });
const wrong = await call("login", { email: EMAIL, password: "sai-mat-khau-1" });
const none = await call("login", { email: "khong-co@stuck.test", password: PW });
const same = (a, b) => a.s === b.s && JSON.stringify(a.j) === JSON.stringify(b.j) && a.cookie === b.cookie;
ok(right.s === 401 && same(right, wrong) && same(right, none), "mật khẩu đúng, sai và email lạ: cùng một câu trả lời",
  [right, wrong, none]);
const f1 = await call("forgot", { email: EMAIL, lang: "vi" });
const f2 = await call("forgot", { email: "la@stuck.test", lang: "vi" });
ok(same(f1, f2), "xin đặt lại mật khẩu: email có và không có tài khoản trả lời như nhau", [f1, f2]);

console.log("3. Làm theo lời chỉ dẫn thì vào được");
const rt = /reset#([\w-]+)/.exec((await waitMail(EMAIL, 2)).at(-1)?.text ?? "")?.[1];
const done = await call("reset", { token: rt, password: "Mat-khau-hai-789", lang: "vi" });
ok(done.s === 200 && AS.findByEmail(EMAIL).email_verified === 1, "đặt lại mật khẩu xong thì email được xác minh", done);
const inn = await call("login", { email: EMAIL, password: "Mat-khau-hai-789" });
ok(inn.s === 200 && !!inn.cookie, "đăng nhập được bằng mật khẩu mới", inn);

console.log("4. Thư báo đổi mật khẩu theo ngôn ngữ của app");
let n = (await waitMail(EMAIL, 3)).length;
const change = async (current, password, lang, accept) => {
  const r = await call("password", { current, password, lang }, { cookie: inn.cookie, accept });
  const m = (await waitMail(EMAIL, ++n)).at(-1);
  return { r, subject: m?.subject };
};
const vi = await change("Mat-khau-hai-789", "Mat-khau-ba-789", "vi", "en-US,en");
ok(vi.r.s === 200 && /mật khẩu/i.test(vi.subject), "app tiếng Việt, trình duyệt tiếng Anh: thư tiếng Việt", vi);
const eng = await change("Mat-khau-ba-789", "Mat-khau-tu-789", "en", "vi-VN,vi");
ok(eng.r.s === 200 && /password was changed/i.test(eng.subject),
  "app tiếng Anh, trình duyệt tiếng Việt: thư tiếng Anh", eng);
const old = await change("Mat-khau-tu-789", "Mat-khau-nam-789", undefined, "vi-VN,vi");
ok(/mật khẩu/i.test(old.subject), "trang cũ chưa gửi ngôn ngữ: theo trình duyệt như trước", old);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
