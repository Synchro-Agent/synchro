// Khóa DESKTOP_SECRET có trước khi bản mới khởi động: chạy thật ops/app-secrets.sh trên tệp tạm, và tiến trình máy chủ đã
// chạy (không có khóa trong process.env) vẫn thấy khóa vừa được thêm vào .env.production mà không cần deploy lần hai.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const root = process.cwd();
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 700)); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-secrets-"));
const run = (f) => spawnSync("bash", [path.join(root, "ops/app-secrets.sh"), f], { encoding: "utf8", timeout: 30_000 });
const lines = (f) => fs.readFileSync(f, "utf8").split("\n").filter((l) => l.startsWith("DESKTOP_SECRET="));

console.log("1. ops/app-secrets.sh");
const fresh = path.join(tmp, "fresh.env");
let r = run(fresh);
ok(r.status === 0, "tệp chưa có: chạy xong", r.stderr);
ok(!/[0-9a-f]{64}/.test(r.stdout + r.stderr), "không in khóa ra màn hình", r.stdout + r.stderr);
const first = lines(fresh);
ok(first.length === 1 && /^DESKTOP_SECRET=[0-9a-f]{64}$/.test(first[0]), "đúng một dòng khóa 64 hex", first);
ok((fs.statSync(fresh).mode & 0o777) === 0o600, "tệp mới chỉ chủ sở hữu đọc được (0600)", (fs.statSync(fresh).mode & 0o777).toString(8));
r = run(fresh);
ok(r.status === 0 && JSON.stringify(lines(fresh)) === JSON.stringify(first), "chạy lần hai: không thêm, không đổi khóa", lines(fresh));
const have = path.join(tmp, "have.env");
fs.writeFileSync(have, "APP_URL=https://x.test\nDESKTOP_SECRET=giu-nguyen-khoa-cu\n");
run(have);
ok(fs.readFileSync(have, "utf8") === "APP_URL=https://x.test\nDESKTOP_SECRET=giu-nguyen-khoa-cu\n", "khóa đã có: giữ nguyên tệp");
const nonl = path.join(tmp, "nonl.env");
fs.writeFileSync(nonl, "APP_URL=https://x.test");
run(nonl);
const nl = fs.readFileSync(nonl, "utf8").split("\n");
ok(nl[0] === "APP_URL=https://x.test" && /^DESKTOP_SECRET=[0-9a-f]{64}$/.test(nl[1]), "tệp thiếu xuống dòng cuối: khóa ở dòng riêng", nl);

console.log("2. Tiến trình đang chạy đọc khóa từ .env.production");
const app = path.join(tmp, "app");
fs.mkdirSync(app);
fs.writeFileSync(path.join(app, ".env.production"), "APP_URL=https://x.test\n");
const child = `
const { loadTs } = await import(${JSON.stringify(path.join(root, "tests/lib/ts.mjs"))});
const m = await loadTs(["server/desktop/devices"]);
process.chdir(${JSON.stringify(app)});
const before = m["server/desktop/devices"].desktopConfigured();
const { spawnSync } = await import("node:child_process");
spawnSync("bash", [${JSON.stringify(path.join(root, "ops/app-secrets.sh"))}, ".env.production"]);
// Lần đọc trước chưa thấy khóa: chờ hết nhịp đọc lại (30 giây) bằng cách lùi đồng hồ.
const now = Date.now(); Date.now = () => now + 31_000;
console.log(JSON.stringify({ before, after: m["server/desktop/devices"].desktopConfigured() }));`;
const env = { PATH: process.env.PATH, HOME: process.env.HOME, WS_AGENT_URL: "http://127.0.0.1:3555", WS_AGENT_SECRET: "w".repeat(64),
  DATA_DIR: path.join(tmp, "data") };
r = spawnSync(process.execPath, ["--input-type=module", "-e", child], { cwd: root, env, encoding: "utf8", timeout: 120_000 });
const out = (() => { try { return JSON.parse(r.stdout.trim().split("\n").pop()); } catch { return null; } })();
ok(out?.before === false && out?.after === true, "không có khóa trong env: thấy khóa mới thêm, không cần khởi động lại", r.stdout + r.stderr);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${fail ? "✗" : "✓"} ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
