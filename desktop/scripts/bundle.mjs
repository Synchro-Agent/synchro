// Dựng Synchro Desktop vào desktop/dist bằng esbuild:
// - dist/main/main.js: tiến trình chính (CommonJS, Node). Tệp src/**/*.process.ts (utilityProcess như PtyHost) thành
//   dist/main/<tên>.js. Tệp không phải .ts trong src/ (script tích hợp shell…) được chép nguyên đường dẫn vào
//   dist/main/.
// - dist/preload/{web,local}.js: preload chạy trong sandbox, chỉ require("electron").
// - dist/ui/**: mỗi trang cục bộ là ui/<đường>/index.html (+ main.ts, + *.css). main.ts thành main.js (CSS nó nhập
//   thành main.css) cạnh index.html. dist/ui/_shared có token, màu và phông chép từ web: một nguồn token cho cả hai.
// - dist/assets: biểu tượng khay. --tests: thêm test/**/*.test.ts → dist-test/*.test.cjs cho node --test.
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WEB = join(ROOT, "..");
const DIST = join(ROOT, "dist");
const tests = process.argv.includes("--tests");
const prod = process.argv.includes("--prod");

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

// Electron và mô-đun native / có tệp phụ (worker, wasm) không gộp vào bundle: electron-builder đóng gói chúng trong
// node_modules.
const EXTERNAL = ["electron", "node-pty", "electron-updater", "pdfjs-dist", "pdfjs-dist/*"];
const common = { bundle: true, sourcemap: prod ? false : "linked", logLevel: "warning", legalComments: "none" };

function extractBlock(css, selector) {
  const i = css.indexOf(selector);
  if (i < 0) throw new Error(`Không thấy ${selector} trong CSS của web`);
  const open = css.indexOf("{", i);
  let depth = 0;
  for (let j = open; j < css.length; j++) {
    if (css[j] === "{") depth++;
    else if (css[j] === "}" && --depth === 0) return css.slice(open + 1, j);
  }
  throw new Error(`Khối ${selector} không đóng`);
}

/** Màu sáng / tối lấy thẳng từ CSS của web (globals.css, synchro-ds.css) để giao diện cục bộ cùng một bộ token. */
function sharedCss() {
  const out = join(DIST, "ui", "_shared");
  mkdirSync(join(out, "fonts"), { recursive: true });
  const shell = join(WEB, "app", "_shell");
  const tokens = readFileSync(join(shell, "tokens.css"), "utf8");
  const globals = readFileSync(join(shell, "globals.css"), "utf8");
  const ds = readFileSync(join(shell, "synchro-ds.css"), "utf8");
  const gLight = extractBlock(globals, ':root, :where(:root)[data-theme="light"] {');
  const gDark = extractBlock(globals, ':where(:root)[data-theme="dark"] {');
  const dsLight = extractBlock(ds, ":root{\n  --ds-bg");
  const dsDark = extractBlock(ds, '[data-theme="dark"]{\n  --ds-plate');
  const colors = [
    "/* Sinh tự động bởi desktop/scripts/bundle.mjs từ app/_shell/globals.css và synchro-ds.css. Đừng sửa tay. */",
    `:root{${gLight}}`,
    `[data-theme="dark"]{${gDark}}`,
    `:root{${dsLight}}`,
    `[data-theme="dark"]{${dsDark}}`,
  ].join("\n");
  writeFileSync(join(out, "colors.css"), colors);
  writeFileSync(join(out, "tokens.css"), tokens);
  const fonts = join(WEB, "public", "fonts");
  for (const f of readdirSync(fonts)) {
    // Giấy phép OFL phải đi cùng tệp phông.
    if (f.endsWith(".woff2") || /^OFL-.*\.txt$/.test(f)) cpSync(join(fonts, f), join(out, "fonts", f));
  }
  // Khung nằm trong trang Levitate dùng đúng phông của trang (ui/panels/levitate.css): cùng tệp, không giữ hai bản.
  const lev = join(WEB, "public", "code-space", "fonts");
  for (const f of readdirSync(lev))
    if (/^(OFL-)?GoogleSansFlex[-.]/.test(f)) cpSync(join(lev, f), join(DIST, "ui", "kit", "levitate", f));
  cpSync(join(WEB, "public", "brand", "synchro-mark-adaptive.svg"), join(out, "mark.svg"));
}

function copyStatic(fromDir, toDir, skip) {
  for (const f of walk(fromDir)) {
    if (skip(f)) continue;
    const dest = join(toDir, relative(fromDir, f));
    mkdirSync(dirname(dest), { recursive: true });
    cpSync(f, dest);
  }
}

async function main() {
  rmSync(DIST, { recursive: true, force: true });
  const src = join(ROOT, "src");
  const procs = walk(src).filter((f) => f.endsWith(".process.ts"));
  await build({
    ...common,
    entryPoints: [join(src, "main", "main.ts"), ...procs],
    outdir: join(DIST, "main"),
    entryNames: "[name]",
    platform: "node",
    format: "cjs",
    target: "node22",
    external: EXTERNAL,
  });
  copyStatic(src, join(DIST, "main"), (f) => f.endsWith(".ts"));
  // Mã tìm cơ sở dữ liệu: khung Dữ liệu đưa nguyên tệp này cho node của người dùng (src/ship/data.ts).
  cpSync(join(WEB, "shared", "datawalk.cjs"), join(DIST, "main", "datawalk.cjs"));
  await build({
    ...common,
    entryPoints: [join(src, "preload", "web.ts"), join(src, "preload", "local.ts")],
    outdir: join(DIST, "preload"),
    platform: "browser",
    format: "cjs",
    target: "chrome140",
    external: ["electron"],
  });
  const ui = join(ROOT, "ui");
  const pages = walk(ui).filter((f) => f.endsWith(`${sep}main.ts`));
  if (pages.length) {
    await build({
      ...common,
      entryPoints: Object.fromEntries(pages.map((f) => [relative(ui, f).replace(/\.ts$/, ""), f])),
      outdir: join(DIST, "ui"),
      platform: "browser",
      format: "esm",
      target: "chrome140",
      loader: { ".woff2": "file", ".svg": "text" },
      minify: prod,
    });
  }
  copyStatic(ui, join(DIST, "ui"), (f) => f.endsWith(".ts"));
  sharedCss();
  // Ô sửa mã (Monaco, MIT) gộp vào khung Tệp nên giấy phép phải đi cùng app.
  for (const f of ["LICENSE", "ThirdPartyNotices.txt"])
    cpSync(join(WEB, "node_modules", "monaco-editor", f), join(DIST, "licenses", "monaco-editor", f));
  mkdirSync(join(DIST, "assets"), { recursive: true });
  for (const f of ["trayTemplate.png", "trayTemplate@2x.png"]) {
    const p = join(ROOT, "build", f);
    if (existsSync(p)) cpSync(p, join(DIST, "assets", f));
  }
  if (tests) {
    const out = join(ROOT, "dist-test");
    rmSync(out, { recursive: true, force: true });
    const files = walk(join(ROOT, "test")).filter((f) => f.endsWith(".test.ts"));
    await build({
      ...common,
      entryPoints: Object.fromEntries(files.map((f) => [relative(join(ROOT, "test"), f).replace(/\.ts$/, ""), f])),
      outdir: out,
      outExtension: { ".js": ".cjs" },
      platform: "node",
      format: "cjs",
      target: "node22",
      external: EXTERNAL,
    });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
