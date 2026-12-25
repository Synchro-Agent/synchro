// Khóa của Synchro Desktop (DESKTOP_SECRET, WS_AGENT_URL / WS_AGENT_SECRET) có trước khi bản mới khởi động: chạy thật
// ops/app-secrets.sh trên tệp tạm; máy chủ mới bật với đúng .env.production đó thấy Synchro Desktop đã cấu hình; tiến
// trình đã chạy (không có khóa trong process.env) vẫn thấy DESKTOP_SECRET vừa được thêm mà không cần deploy lần hai.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const root = process.cwd();
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 700));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-secrets-"));
const wsOf = (f) => `${f}.ws`;
const run = (f) => spawnSync("bash", [path.join(root, "ops/app-secrets.sh"), f, wsOf(f)],
  { encoding: "utf8", timeout: 30_000 });
const lines = (f) => fs.readFileSync(f, "utf8").split("\n").filter((l) => l.startsWith("DESKTOP_SECRET="));

console.log("1. ops/app-secrets.sh");
const fresh = path.join(tmp, "fresh.env");
let r = run(fresh);
ok(r.status === 0, "tệp chưa có: chạy xong", r.stderr);
ok(!/[0-9a-f]{64}/.test(r.stdout + r.stderr), "không in khóa ra màn hình", r.stdout + r.stderr);
const first = lines(fresh);
ok(first.length === 1 && /^DESKTOP_SECRET=[0-9a-f]{64}$/.test(first[0]), "đúng một dòng khóa 64 hex", first);
const mode = fs.statSync(fresh).mode & 0o777;
ok(mode === 0o600, "tệp mới chỉ chủ sở hữu đọc được (0600)", mode.toString(8));
r = run(fresh);
ok(r.status === 0 && JSON.stringify(lines(fresh)) === JSON.stringify(first), "chạy lần hai: không thêm, không đổi khóa",
  lines(fresh));
const ws = fs.readFileSync(wsOf(fresh), "utf8").trim();
const envText = fs.readFileSync(fresh, "utf8");
ok(/^WS_AGENT_SECRET=[0-9a-f]{64}$/.test(ws) && envText.includes(`\n${ws}\n`)
  && /^WS_AGENT_URL=http:\/\/127\.0\.0\.1:3555$/m.test(envText),
  "khóa của dịch vụ workspace: tạo tệp của dịch vụ, .env.production có URL và cùng khóa",
  envText.replace(/[0-9a-f]{64}/g, "…"));
ok((fs.statSync(wsOf(fresh)).mode & 0o777) === 0o600, "tệp khóa của dịch vụ chỉ chủ sở hữu đọc được (0600)");
const have = path.join(tmp, "have.env");
const old = "APP_URL=https://x.test\nWS_AGENT_URL=http://127.0.0.1:3555\nWS_AGENT_SECRET=cu\n"
  + "DESKTOP_SECRET=giu-nguyen-khoa-cu\n";
fs.writeFileSync(have, old);
run(have);
ok(fs.readFileSync(have, "utf8") === old, "khóa đã có: giữ nguyên tệp");
const bad = path.join(tmp, "bad.env");
fs.writeFileSync(bad, "APP_URL=https://x.test\n");
for (const [what, body] of [["không có dòng khóa", "KHAC=1\n"], ["dòng khóa trống", "WS_AGENT_SECRET=\n"]]) {
  fs.writeFileSync(wsOf(bad), body);
  r = run(bad);
  ok(r.status === 1 && /thiếu dòng WS_AGENT_SECRET/.test(r.stderr)
    && fs.readFileSync(bad, "utf8") === "APP_URL=https://x.test\n",
    `tệp của dịch vụ workspace ${what}: dừng, nói rõ, không ghi dở`, [r.status, r.stderr]);
}
const nonl = path.join(tmp, "nonl.env");
fs.writeFileSync(nonl, "APP_URL=https://x.test");
run(nonl);
const nl = fs.readFileSync(nonl, "utf8").split("\n");
const stg = path.join(tmp, "stg.env");
r = spawnSync("bash", [path.join(root, "ops/app-secrets.sh"), stg, ""], { encoding: "utf8", timeout: 30_000 });
ok(r.status === 0 && lines(stg).length === 1 && !/WS_AGENT/.test(fs.readFileSync(stg, "utf8")),
  "staging: có khóa Synchro Desktop, không nối vào dịch vụ workspace của production", r.stderr);
const KEYS = /^(WS_AGENT_URL|WS_AGENT_SECRET|DESKTOP_SECRET)=/;
ok(nl[0] === "APP_URL=https://x.test" && nl.slice(1, -1).every((l) => KEYS.test(l))
  && nl.some((l) => /^DESKTOP_SECRET=[0-9a-f]{64}$/.test(l)), "tệp thiếu xuống dòng cuối: mỗi khóa ở dòng riêng",
  nl.map((l) => l.replace(/[0-9a-f]{64}/, "…")));

console.log("2. Máy chủ mới: bật sau app-secrets.sh là thấy Synchro Desktop");
{
  const app = path.join(tmp, "new");
  fs.mkdirSync(app);
  const f = path.join(app, ".env.production");
  run(f);
  // Next nạp .env.production lúc khởi động: dựng đúng môi trường đó cho tiến trình con.
  const loaded = Object.fromEntries(fs.readFileSync(f, "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  const code = `
const { loadTs } = await import(${JSON.stringify(path.join(root, "tests/lib/ts.mjs"))});
const m = await loadTs(["server/desktop/devices"]);
console.log(JSON.stringify({ on: m["server/desktop/devices"].desktopConfigured() }));`;
  const r2 = spawnSync(process.execPath, ["--input-type=module", "-e", code], { cwd: root, encoding: "utf8",
    timeout: 120_000,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, DATA_DIR: path.join(tmp, "data2"), ...loaded } });
  const o = (() => { try { return JSON.parse(r2.stdout.trim().split("\n").pop()); } catch { return null; } })();
  ok(o?.on === true, "lần khởi động đầu tiên đã có đủ khóa: desktop đã cấu hình", r2.stdout + r2.stderr);
}

console.log("3. Tiến trình đang chạy đọc khóa từ .env.production");
const app = path.join(tmp, "app");
fs.mkdirSync(app);
fs.writeFileSync(path.join(app, ".env.production"), "APP_URL=https://x.test\n");
const child = `
const { loadTs } = await import(${JSON.stringify(path.join(root, "tests/lib/ts.mjs"))});
const m = await loadTs(["server/desktop/devices"]);
process.chdir(${JSON.stringify(app)});
const before = m["server/desktop/devices"].desktopConfigured();
const { spawnSync } = await import("node:child_process");
spawnSync("bash", [${JSON.stringify(path.join(root, "ops/app-secrets.sh"))}, ".env.production", "ws.env"]);
// Lần đọc trước chưa thấy khóa: chờ hết nhịp đọc lại (30 giây) bằng cách lùi đồng hồ.
const now = Date.now(); Date.now = () => now + 31_000;
console.log(JSON.stringify({ before, after: m["server/desktop/devices"].desktopConfigured() }));`;
const env = { PATH: process.env.PATH, HOME: process.env.HOME, WS_AGENT_URL: "http://127.0.0.1:3555",
  WS_AGENT_SECRET: "w".repeat(64),
  DATA_DIR: path.join(tmp, "data") };
r = spawnSync(process.execPath, ["--input-type=module", "-e", child],
  { cwd: root, env, encoding: "utf8", timeout: 120_000 });
const out = (() => { try { return JSON.parse(r.stdout.trim().split("\n").pop()); } catch { return null; } })();
ok(out?.before === false && out?.after === true, "không có khóa trong env: thấy khóa mới thêm, không cần khởi động lại",
  r.stdout + r.stderr);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${fail ? "✗" : "✓"} ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
