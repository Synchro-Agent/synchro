// SPDX-License-Identifier: GPL-3.0-only
// Chạy nguyên văn các bộ test của upstream trên cây máy chủ vendored (vendor/obsidian-prism) — test vệ sinh; mặc định
// bundle, pack-deflate-b91, bundle-cache-sharded-and-stat, v107-bundle-cache (bước S1), hoặc các tên truyền vào (vd.
// channel-registry-and-schema channel-hash-sync-parity cho gốc ghép builder). Các tệp test không nằm trong cây
// vendored (upstream không cài test/ cạnh chủ nhà), nên lấy từ bản clone upstream.
//
// Dựng thư mục tạm: <tạm>/tree = bản chép cây vendored, thêm test/<tên>.test.mjs của upstream và các tệp không có
// trong cây mà test cần (FIXTURE_FILES; vd. test v107 và một test của bundle dùng bộ cài upstream để chép cây vào một
// thư mục plugin tạm; bộ cài không chạy trên Synchro). Thư mục tạm được `git init` vì test v107 A2-7 khẳng định cây
// nguồn là kho git (nơi daemon không ghi bộ đệm), giống lúc upstream chạy test trong bản checkout của nó. Không tệp
// nào bị sửa.
//
// Gói tiếng Việt (tools/prism-vi) thêm ngôn ngữ thứ mười: test nào của upstream đếm đúng chín ngôn ngữ thì có bản
// chuyển trong tests/prism-vendor/ported/ (bản upstream + phần tiếng Việt viết như phần tiếng Thổ Nhĩ Kỳ), dùng thay
// bản gốc; test chỉ cần thêm "vi" vào danh sách hay cộng byte tiếng Việt vào ngân sách thì sửa tại chỗ khi chép
// (vi-patches.mjs).
//
// Chạy: node tests/prism-vendor/upstream-tests.mjs [tên…]   (PRISM_UPSTREAM mặc định ../../refs/obsidian-prism)
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { applyViPatches, VI_PATCHES } from "./vi-patches.mjs";

const UP = path.resolve(process.env.PRISM_UPSTREAM ?? "../../refs/obsidian-prism");
const TREE = path.resolve("vendor/obsidian-prism");
const NAMES = process.argv.slice(2).length ? process.argv.slice(2)
  : ["bundle", "pack-deflate-b91", "bundle-cache-sharded-and-stat", "v107-bundle-cache"];
// Tệp không có trong cây vendored mà các test cần: bộ cài (v107, bundle); với channel-registry-and-schema: bộ dựng gói
// cài (so danh sách tệp cài với manifest), cấu hình mẫu và hai client CDP của bộ cài gốc (so khóa với schema.cjs);
// trợ giúp DOM nhỏ của upstream (channel-hash-sync-parity). Chỉ là dữ liệu cho test, không chạy trên Synchro.
// Các test giao diện chạy ở trang (bước đường truyền) còn đọc tệp chỉ có trong kho nguồn: bộ tiêm dòng lệnh inject.js,
// tài liệu docs/*, mẫu báo lỗi, tệp khai báo bộ cài, nhật ký thay đổi, app.js và replica.css của replica, bản 3D của
// bảng chọn tuần hoàn (bộ cài không chép). Các test daemon (Dock, DLC) dựng gói DLC và gói zip Dock mẫu bằng hai script
// dựng của kho nguồn, từ bản 3D của bảng chọn tuần hoàn (đủ các tệp chỉ có ở bản 3D), và đọc quy trình phát hành để
// khẳng định thẻ ổn định chưa ký thì dừng. Các test của thanh đo (Ch13) đọc bộ theo dõi của bộ cài (Windows / macOS)
// để khẳng định daemon và bộ theo dõi cùng hợp đồng lưu trữ, và tệp khai báo plugin, trích dẫn, README để khẳng định
// ghi công. Chỉ là dữ liệu. Test sidebar-studio mở máy chủ của trang thử (workbench/server.cjs) ở cổng tạm để kiểm lớp
// HTTP của dịch vụ thanh bên.
// Test v107-beta2-thought-proxy đọc tệp security-sidecar-hardening.test.mjs (quét mẫu cấm), không chạy nó.
//
// Mục 11 của security-vendor quét các tệp test trong thư mục và cần có ít nhất năm tệp: chạy nó cùng các bộ khác, vd.
// omni-client omni-server omni-viewer omni-portal-and-hit-guard sidebar-studio host-i18n v107-notranslate-deadcode
// security-vendor.
const FIXTURE_FILES = ["scripts/build-dlc-pack.mjs", "scripts/build-agy-dock-zip.mjs",
  ...["pbr-grain-assets", "audio-fx", "oled-cyber-screen", "periodic-i18n-9loc"]
    .map((f) => `vendor/periodic-picker/${f}.js`),
  ...["build-linux", "build-installer", "bump-version", "profile-live-perf"].map((f) => `scripts/${f}.mjs`),
  "workbench/periodic-demo.html", "workbench/styles/v2-components.css", "installer/watcher/FilePicker.cs",
  "test/security-sidecar-hardening.test.mjs",
  ".github/workflows/release.yml", "tools/install-plugin.cjs", "scripts/build-common.mjs", "test/helpers/mini-dom.mjs",
  "config.example.json", "installer/common/CdpClient.cs", "installer/macos/Common/CdpClient.swift",
  "inject.js", "remove.js", "docs/CODE_SIGNING_POLICY.md", "docs/CONTRIBUTORS.md",
  "workbench/app.js", "workbench/replica.css",
  "vendor/periodic-picker/keyboard-3d-gl.js", "vendor/periodic-picker/bento-ui.js",
  ".github/ISSUE_TEMPLATE/bug_report.yml", "installer/setup/app.manifest", "CHANGELOG.md",
  "installer/setup/Program.cs", "installer/watcher/Program.cs", "installer/macos/Watcher/main.swift",
  "installer/macos/Setup/main.swift", "plugin.json",
  "CITATION.cff", "README.md", "README.en.md", "docs/README.zh-CN.md",
  ...["server.cjs", "design-tokens.json", "studio.html", "studio.js", "index.html"].map((f) => `workbench/${f}`)];

if (!fs.existsSync(path.join(UP, "cdp.js"))) {
  console.error("Không có bản clone upstream ở", UP, "(đặt PRISM_UPSTREAM).");
  process.exit(2);
}
const head = execFileSync("git", ["-C", UP, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "prism-upstream-tests-"));
// HOME giả nằm ngoài thư mục tạm của hệ điều hành: test ảnh nền khẳng định tệp cấu hình ngoài ~/.gemini bị từ chối, mà
// upstream cho phép mọi thứ trong thư mục tạm (test của nó chạy với HOME thật).
const stage = path.join(tmp, "tree"), home = fs.mkdtempSync(path.resolve(".prism-test-home-"));
let status = 1;
try {
  // Bộ đệm bundle mà daemon có thể đã ghi trong cây vendored (bị .gitignore bỏ qua) không chép theo.
  fs.cpSync(TREE, stage, { recursive: true,
    filter: (src) => !/^[/\\](\.bundle-cache(\.json)?|config\.json)$/.test(src.slice(TREE.length)) });
  fs.mkdirSync(path.join(stage, "test"));
  const PORTED = path.resolve("tests/prism-vendor/ported");
  for (const n of NAMES) {
    const ported = path.join(PORTED, `${n}.test.mjs`);
    if (fs.existsSync(ported)) console.log(`  ${n}: dùng bản chuyển có tiếng Việt (tests/prism-vendor/ported)`);
    if (VI_PATCHES[n]) console.log(`  ${n}: ${VI_PATCHES[n].length} chỗ sửa cho tiếng Việt (vi-patches.mjs)`);
    const src = fs.readFileSync(fs.existsSync(ported) ? ported : path.join(UP, "test", `${n}.test.mjs`), "utf8");
    fs.writeFileSync(path.join(stage, "test", `${n}.test.mjs`), applyViPatches(n, src));
  }
  // PRISM_ALL_FIXTURES=1: lượt rà mọi test còn lại của upstream, chép thêm mọi tệp kho nguồn không có trong cây (in số
  // tệp mã chạy trong số đó, để thấy test nào dựa vào phần Synchro không giao).
  const all = process.env.PRISM_ALL_FIXTURES
    ? execFileSync("git", ["-C", UP, "ls-files"], { encoding: "utf8" }).split("\n")
      .filter((f) => f && !/^test\/[^/]*\.test\.mjs$/.test(f) && !f.startsWith(".git")) : [];
  if (all.length) {
    const absent = all.filter((f) => !fs.existsSync(path.join(stage, f)));
    console.log(`  tệp chỉ có ở kho nguồn: ${absent.length}; trong src/, sidecars/: ${
      absent.filter((f) => /^(src|sidecars)\//.test(f)).join(", ") || "không"}`);
  }
  for (const f of new Set([...FIXTURE_FILES, ...all])) {
    // Tệp đã có trong cây vendored thì giữ bản vendored (bản đang chạy thật), không đè bằng bản của kho nguồn.
    if (fs.existsSync(path.join(stage, f))) continue;
    fs.mkdirSync(path.dirname(path.join(stage, f)), { recursive: true });
    fs.copyFileSync(path.join(UP, f), path.join(stage, f));
  }
  execFileSync("git", ["init", "-q"], { cwd: stage });
  console.log(`upstream ${head.slice(0, 7)} · cây vendored ${TREE} · test: ${NAMES.join(", ")}`);
  // Upstream chạy test trên Node 22 mới nhất của CI, nơi node:sqlite không cần cờ (từ 22.13); Node 22 cũ hơn cần cờ, và
  // còn thiếu StatementSync.iterate mà thống kê trên đĩa (DiskStatistics) dùng: các test đó cần Node >= 22.13.
  const [maj, min] = process.versions.node.split(".").map(Number);
  const sqliteFlag = maj === 22 && min < 13 ? ["--experimental-sqlite"] : [];
  // require() một mô-đun ESM (test/helpers/mini-dom.mjs trong các test ảnh nền) không cần cờ từ Node 22.12.
  const requireFlag = maj === 22 && min < 12 ? ["--experimental-require-module"] : [];
  const r = spawnSync(process.execPath, [...sqliteFlag, ...requireFlag, "--test", "--test-concurrency=1",
    ...NAMES.map((n) => `test/${n}.test.mjs`)], {
    cwd: stage, stdio: "inherit", 
    env: { ...process.env, HOME: home, USERPROFILE: home, PRISM_UPSTREAM: UP }, timeout: 15 * 60_000 });
  status = r.status ?? 1;
  if (r.error) console.error("không chạy được node --test:", r.error.message);
} finally {
  for (const d of [tmp, home]) fs.rmSync(d, { recursive: true, force: true });
}
process.exit(status);
