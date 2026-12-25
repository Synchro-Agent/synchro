// Giới hạn dò mật khẩu còn nguyên sau khi máy chủ khởi động lại và đếm chung giữa hai tiến trình lúc đổi bản; cờ nới
// giới hạn và cờ gọi địa chỉ nội bộ không có tác dụng khi APP_URL là trang công khai. Tiến trình Node thật, một cơ sở
// dữ liệu tạm, không cần máy chủ.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadTs } from "../lib/ts.mjs";

const EMAIL = "nan-nhan@limits.test";
if (process.argv[2] === "login") {
  // Một tiến trình máy chủ: thử sai mật khẩu n lần từ một địa chỉ, in số lần bị trả 401 và 429.
  const { authstore: A } = await loadTs(["authstore"]);
  const [n, ip] = [Number(process.argv[3]), process.argv[4]];
  const req = new Request("https://synchro.example/api/auth/login", { headers: { "x-real-ip": ip } });
  const out = {};
  for (let i = 0; i < n; i++) {
    const s = await A.login(req, EMAIL, `sai-${i}`).then(() => 200, (e) => e.status ?? e.message);
    out[s] = (out[s] ?? 0) + 1;
  }
  console.log(`KQ ${JSON.stringify(out)}`);
  process.exit(0);
}
if (process.argv[2] === "flags") {
  const { safefetch: F, turngate: T, ratelimit: R } = await loadTs(["safefetch", "turngate", "ratelimit"]);
  let free = 0;
  try { for (; free < 200; free++) R.limit("k", 3, 60_000); } catch { /* chạm giới hạn: free là số lần được phép */ }
  console.log(`KQ ${JSON.stringify({ free, priv: F.allowPrivate(), turns: T.accountLimit() })}`);
  process.exit(0);
}

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 600));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-login-"));
const base = { ...process.env, DATA_DIR: path.join(tmp, "data"), DATA_KEY: "limits-key" };
for (const k of ["SYNCHRO_RELAX_LIMITS", "MCP_ALLOW_PRIVATE", "APP_URL"]) delete base[k];
Object.assign(process.env, { DATA_DIR: base.DATA_DIR, DATA_KEY: base.DATA_KEY });
fs.mkdirSync(base.DATA_DIR, { recursive: true });
const run = (args, env = {}) => new Promise((done) => {
  const p = spawn(process.execPath, [fileURLToPath(import.meta.url), ...args], { env: { ...base, ...env } });
  let out = "", err = "";
  p.stdout.on("data", (x) => { out += x; });
  p.stderr.on("data", (x) => { err += x; });
  p.on("exit", () => {
    const m = /^KQ (.+)$/m.exec(out);
    done({ ...(m ? JSON.parse(m[1]) : { lỗi: err.slice(-400) }), err });
  });
});

try {
  const { authstore: A, ratelimit: R } = await loadTs(["authstore", "ratelimit"]);
  A.createUser({ email: EMAIL, name: "N", verified: true });

  console.log("1. Dò mật khẩu qua nhiều tiến trình");
  let r = await run(["login", "8", "5.5.5.5"]);
  ok(r[401] === 8 && !r[429], "tám lần đầu: báo sai mật khẩu", r);
  r = await run(["login", "5", "5.5.5.5"]);
  ok(r[401] === 2 && r[429] === 3, "khởi động lại máy chủ: đếm tiếp, hết 10 lần thì chặn", r);
  const two = await Promise.all([run(["login", "8", "6.6.6.6"]), run(["login", "8", "6.6.6.6"])]);
  const sum = (s) => two.reduce((n, x) => n + (x[s] ?? 0), 0);
  ok(sum(401) === 10 && sum(429) === 6, "hai tiến trình cùng lúc: tổng cộng đúng 10 lần thử", two);
  r = await run(["login", "1", "7.7.7.7"]);
  ok(r[401] === 1, "địa chỉ khác không bị khóa lây: chủ tài khoản vẫn đăng nhập được", r);
  const keys = A.db().prepare("SELECT key FROM rate_limits").all().map((x) => x.key);
  ok(keys.length && keys.every((k) => /^[0-9a-f]{64}$/.test(k)), "không lưu email hay địa chỉ IP", keys.slice(0, 3));

  const from = (h) => A.clientIp(new Request("https://synchro.example/", { headers: h }));
  ok(from({ "x-forwarded-for": "1.1.1.1, 5.5.5.5" }) === "5.5.5.5", "tự khai X-Forwarded-For không đổi được địa chỉ");
  ok(from({ "x-real-ip": "5.5.5.5", "x-forwarded-for": "1.1.1.1" }) === "5.5.5.5", "ưu tiên địa chỉ nginx đặt");

  console.log("2. Hết cửa sổ thì đếm lại");
  const hit = () => { try { R.limitKept("cua-so", 2, 10_000); return "ok"; } catch (e) { return e.status; } };
  ok([hit(), hit(), hit()].join() === "ok,ok,429", "quá mức thì chặn");
  const realNow = Date.now;
  Date.now = () => realNow() + 11_000;
  ok([hit(), hit(), hit()].join() === "ok,ok,429", "sau cửa sổ: được thử lại đúng số lần");
  Date.now = () => realNow() + 3600_000;
  hit();
  Date.now = realNow;
  ok(A.db().prepare("SELECT COUNT(*) AS n FROM rate_limits").get().n === 1, "dòng hết hạn được dọn");

  console.log("3. Cơ sở dữ liệu không ghi được vẫn chặn");
  A.db().exec("ALTER TABLE rate_limits RENAME TO rate_limits_off");
  const err = console.error;
  console.error = () => {};
  const mem = () => { try { R.limitKept("bo-nho", 2, 10_000); return "ok"; } catch (e) { return e.status; } };
  const got = [mem(), mem(), mem()].join();
  console.error = err;
  A.db().exec("ALTER TABLE rate_limits_off RENAME TO rate_limits");
  ok(got === "ok,ok,429", "đếm tạm trong bộ nhớ", got);

  console.log("4. Cờ của máy dev trên trang công khai");
  const on = { SYNCHRO_RELAX_LIMITS: "1", MCP_ALLOW_PRIVATE: "1" };
  for (const [url, dev] of [["http://localhost:3200", true], ["http://127.0.0.1:3400", true], ["", true],
    ["https://synchro.example", false], ["https://localhost.synchro.example", false], ["không-phải-url", false]]) {
    r = await run(["flags"], { ...on, NODE_ENV: "production", ...(url ? { APP_URL: url } : {}) });
    const want = dev ? { free: 150, priv: true, turns: 200 } : { free: 3, priv: false, turns: 4 };
    const same = Object.entries(want).every(([k, v]) => r[k] === v);
    ok(same && (dev || /bỏ qua MCP_ALLOW_PRIVATE/.test(r.err)), `APP_URL ${url || "chưa đặt"}: cờ ${dev ? "có" : "không có"} tác dụng`, r);
  }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
