// npm test trong desktop/: dựng từng tệp test/**/*.test.ts bằng esbuild (Node, CommonJS) rồi chạy bằng node:test,
// gồm cả kiểm thử của shell, cầu nối và mcpcu (kiểm thử trong Electron thật nằm ở test/mcpcu/electron.test.ts).
// Tham số: chuỗi lọc tên tệp (ví dụ `npm test -- pathguard`). Gói native (node-pty) và Electron để ngoài bundle.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "dist-test");
const filter = process.argv[2] ?? "";
const files = fs
  .globSync("test/**/*.test.ts", { cwd: root })
  .filter((f) => f.includes(filter))
  .sort();
if (!files.length) {
  console.error(`Không có tệp kiểm thử khớp "${filter}".`);
  process.exit(1);
}
fs.rmSync(out, { recursive: true, force: true });
const common = {
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  sourcemap: "inline",
  logLevel: "warning",
  // Gói trong node_modules giữ là require ngoài: kiểm thử dùng đúng gói thật (node-pty bản native, playwright-core đọc
  // package.json của chính nó).
  packages: "external",
  external: ["electron"],
  // Kiểm thử Electron của mcpcu dùng import.meta.url; bản CommonJS không có, nên thay bằng URL của chính tệp dựng.
  define: { "import.meta.url": "__importMetaUrl" },
  banner: { js: 'const __importMetaUrl = require("node:url").pathToFileURL(__filename).href;' },
};
// Tiến trình PtyHost và tiến trình đọc dữ liệu được kiểm thử fork như utilityProcess của app.
await build({
  ...common,
  entryPoints: { "ptyhost.process": path.join(root, "src/agent/shell/ptyhost.process.ts"),
    "data.process": path.join(root, "src/ship/data.process.ts") },
  outdir: out,
});
await build({
  ...common,
  entryPoints: files.map((f) => path.join(root, f)),
  outdir: out,
  outbase: path.join(root, "test"),
});
const outs = files.map((f) => path.join(out, f.replace(/^test\//, "").replace(/\.ts$/, ".js")));
const r = spawnSync(process.execPath, ["--test", "--test-reporter=spec", "--test-concurrency=2", ...outs], {
  stdio: "inherit",
  cwd: root,
  env: { ...process.env, SYNCHRO_TEST_OUT: out, SYNCHRO_DESKTOP_ROOT: root },
});
process.exit(r.status ?? 1);
