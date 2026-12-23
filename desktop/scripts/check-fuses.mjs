// Kiểm bản đã dựng: đọc dây fuse của từng out/mac*/Synchro.app và báo lỗi (thoát 1) nếu fuse nào lệch bảng REQUIRED
// của fuses.cjs, chữ ký không còn hợp lệ sau khi lật fuse, hay thiếu app-update.yml (thiếu nó thì electron-updater
// báo lỗi ở lần tải bản mới đầu tiên, khi app đã nằm trên máy người dùng). build-dmg.sh chạy sau electron-builder;
// chạy tay: node scripts/check-fuses.mjs [đường dẫn .app …].
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const fuses = require("@electron/fuses");
const { fuseProblems } = require("./fuses.cjs");

function builtApps() {
  const out = join(ROOT, "out");
  if (!existsSync(out)) return [];
  return readdirSync(out)
    .filter((d) => /^mac(-|$)/.test(d))
    .map((d) => join(out, d, "Synchro.app"))
    .filter((p) => existsSync(p));
}

const apps = process.argv.length > 2 ? process.argv.slice(2) : builtApps();
if (!apps.length) {
  console.error("Không thấy bản dựng nào trong out/mac*/Synchro.app");
  process.exit(1);
}
let bad = 0;
for (const app of apps) {
  const problems = fuseProblems(fuses, await fuses.getCurrentFuseWire(app));
  try {
    execFileSync("codesign", ["--verify", "--deep", "--strict", app], { stdio: "pipe" });
  } catch (e) {
    problems.push(`chữ ký hỏng: ${String(e.stderr || e.message).trim()}`);
  }
  if (!existsSync(join(app, "Contents", "Resources", "app-update.yml"))) problems.push("thiếu app-update.yml");
  if (problems.length) {
    bad++;
    console.error(`✗ ${app}\n  ${problems.join("\n  ")}`);
  } else {
    console.log(`✓ ${app}: fuse đúng, chữ ký hợp lệ, có app-update.yml`);
  }
}
process.exit(bad ? 1 : 0);
