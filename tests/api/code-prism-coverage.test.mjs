// Không sót tệp nào của Obsidian Prism: mỗi tệp trong kho upstream phải có chỗ đứng trên Levitate, đo bằng chính mã
// đang chạy, hoặc có lý do ghi ở đây. Chạy: node tests/api/code-prism-coverage.test.mjs
//   - tệp trong cây vendored: được một kênh đọc khi dựng gói cho trang (bật mọi tính năng), hoặc tới được từ daemon
//     (nạp tĩnh, nạp chậm, hay tên tệp ghi trong mã), hoặc nằm trong UNUSED kèm lý do;
//   - tệp còn lại của kho: khớp một nhóm trong OUTSIDE kèm lý do.
// Cần bản clone upstream (PRISM_UPSTREAM, mặc định ../../refs/obsidian-prism) cho phần thứ hai; không có thì bỏ qua.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { ADDED } from "../../tools/prism-vi/build.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 1200));
};
const TREE = path.resolve("vendor/obsidian-prism");
const UP = path.resolve(process.env.PRISM_UPSTREAM ?? "../../refs/obsidian-prism");

const UNUSED = {
  LICENSE: "giấy phép, đi kèm mã", NOTICE: "giấy phép, đi kèm mã", "THIRD_PARTY_NOTICES.md": "giấy phép, đi kèm mã",
  "assets/logo.svg": "ảnh của tài liệu upstream; trang vẽ dấu Prism từ assets/brand-mark-svg.js",
  "sidecars/daemon/sidecar.json": "khai báo cho Antigravity tự bật daemon; ở đây máy chủ Synchro bật",
  "src/utils/install-summary-i18n.cjs": "câu tổng kết của bộ cài trên máy tính",
};
const OUTSIDE = [
  [/^test\//, "bộ kiểm thử: chạy trên cây vendored bằng tests/prism-vendor/upstream-tests.mjs"],
  [/^(inject|remove)\.js$|^scripts\/(win\/|agy-dock-entry)/, "gắn vào ứng dụng Antigravity trên máy tính"],
  [/^installer\/|^plugin\.json$|^tools\/install-plugin\.cjs$/, "bộ cài trên máy tính; Levitate cập nhật theo Synchro"],
  [/^scripts\/build-(dlc-pack|common)\.mjs$/, "chạy lúc đóng gói bàn phím 3D (tools/prism-vi/build.mjs)"],
  [/^scripts\//, "đóng gói, đo đạc, kiểm tra của người phát triển upstream"],
  [/^tools\/wgc-scene-bridge\//, "chương trình Windows quay cảnh Wallpaper Engine"],
  [/^workbench\//, "trang thử của upstream: bản tham chiếu mà tests/prism-ref và tests/prism-host so cùng"],
  [/^docs\/|^assets\/screenshots\/|^\.github\/|^(AGENTS|CHANGELOG|README(\.en)?)\.md$|^CITATION\.cff$/, "tài liệu"],
  [/^config\.example\.json$|^\.git(attributes|ignore)$/, "mẫu cấu hình và cấu hình kho"],
];

const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory()
  ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk(TREE).map((f) => path.relative(TREE, f).split(path.sep).join("/"))
  .filter((f) => !f.startsWith(".") && f !== "config.json" && !f.endsWith(".log"));
const known = new Set(files);

// 1. Tệp mà các kênh đọc khi dựng gói cho trang, mọi tính năng bật.
const page = new Set();
const cfs = createRequire(import.meta.url)("node:fs"), read = cfs.readFileSync;
const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "prism-cover-")));
const { createPrismBuildRoot } = await import(path.resolve("server/prismbuild.mjs"));
const { DEFAULT_CONFIG } = createRequire(path.join(TREE, "cdp.js"))("./src/config/schema.cjs");
const cfg = { ...DEFAULT_CONFIG, sidebarStudio: "on", thoughtTranslate: "ai", projectPartitions: "on",
  sidePanelVerticalTabs: "on", customCss: "on", userBubbleStyle: "prism", permissionIconTone: "duotone",
  promptEnhancer: "on", contextGuard: "on", composerDrafts: "on", hostLocalization: "on", language: "vi",
  mascot: "crab", hiddenDockTabs: "",
  features: { ...DEFAULT_CONFIG.features, wallpaper: true, mascot: true, ai: true } };
fs.writeFileSync(path.join(home, "config.json"), JSON.stringify(cfg));
const { cdp } = createPrismBuildRoot({ configFile: path.join(home, "config.json"), localeHint: "vi-VN" });
cfs.readFileSync = function (p, ...a) {
  const f = typeof p === "string" ? path.relative(TREE, path.resolve(p)).split(path.sep).join("/") : "";
  if (known.has(f)) page.add(f);
  return read.call(this, p, ...a);
};
try {
  cdp.buildInjectExpression(cfg);
  for (const c of cdp.CHANNEL_REGISTRY) c._buildForReport(cfg, { noDiskCache: true });
} finally {
  cfs.readFileSync = read;
  fs.rmSync(home, { recursive: true, force: true });
}

// 2. Tệp tới được từ các lối vào của daemon: mọi chuỗi trong mã trỏ tới một tệp của cây, theo thư mục của tệp đang đọc,
//    theo gốc cây, hay theo tên tệp (path.join(dir, "ten.js")).
const byName = new Map();
for (const f of files) byName.set(path.posix.basename(f), [...(byName.get(path.posix.basename(f)) ?? []), f]);
const reach = new Set(), queue = ["cdp.js", "sidecars/daemon/main.mjs", "src/daemon/index.mjs", ...page];
while (queue.length) {
  const f = queue.pop();
  if (reach.has(f)) continue;
  reach.add(f);
  if (!/\.[cm]?js$/.test(f)) continue;
  for (const [, s] of fs.readFileSync(path.join(TREE, f), "utf8").matchAll(/["'`]([\w./-]+\.[a-z]{2,5})["'`]/g)) {
    const at = [path.posix.join(path.posix.dirname(f), s), path.posix.normalize(s)].filter((x) => known.has(x));
    queue.push(...(at.length ? at : s.includes("/") ? [] : byName.get(s) ?? []));
  }
}
const lost = files.filter((f) => !page.has(f) && !reach.has(f) && !(f in UNUSED));
ok(page.size > 150, `${page.size} tệp được đọc khi dựng gói cho trang`);
ok(!lost.length, `${files.length} tệp của cây: mỗi tệp chạy ở trang hay daemon, hoặc có lý do`, lost);
const stale = Object.keys(UNUSED).filter((f) => !known.has(f) || page.has(f));
ok(!stale.length, "lý do không dùng còn đúng", stale);

// 3. Phần còn lại của kho upstream.
if (fs.existsSync(path.join(UP, "cdp.js"))) {
  const all = execFileSync("git", ["-C", UP, "ls-files"], { encoding: "utf8" }).trim().split("\n");
  const rest = all.filter((f) => !known.has(f));
  const groupOf = (f) => OUTSIDE.findIndex(([re]) => re.test(f));
  const none = rest.filter((f) => groupOf(f) < 0);
  ok(!none.length, `${all.length} tệp của kho: ${all.length - rest.length} trong cây, ${rest.length} có lý do`, none);
  const own = files.filter((f) => !all.includes(f) && !ADDED.includes(f));
  ok(!own.length, "cây chỉ có thêm ba bảng tiếng Việt", own);
  for (const [i, [, why]] of OUTSIDE.entries()) {
    console.log(`    ${String(rest.filter((f) => groupOf(f) === i).length).padStart(3)}  ${why}`);
  }
} else {
  console.log("  - bỏ qua phần kho upstream: không có bản clone ở", UP);
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
