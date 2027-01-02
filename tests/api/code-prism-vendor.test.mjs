// SPDX-License-Identifier: GPL-3.0-only
// Cây máy chủ của Obsidian Prism (vendor/obsidian-prism) phải là bản chép nguyên văn của đúng các tệp upstream cài
// cạnh chủ nhà (trừ các tệp vendor/README.md ghi lý do), giữ từng byte (GPL-3.0, không sửa), nạp được như daemon nạp,
// và không lọt vào bundle trình duyệt. Ngoại lệ duy nhất là gói tiếng Việt Synchro thêm: các tệp có bảng ngôn ngữ
// = upstream + đúng phần chèn tiếng Việt do tools/prism-vi/build.mjs dựng (không byte nào của upstream bị xóa hay đổi),
// cộng ba tệp bảng tiếng Việt mới (ADDED).
// Chạy: node tests/api/code-prism-vendor.test.mjs (không cần Synchro giả lập).
//   PRISM_UPSTREAM=<bản clone upstream>  so từng tệp với bản clone và so tập tệp với danh sách cài của upstream;
//                                         mặc định ../../refs/obsidian-prism; không có thì bỏ qua hai phần đó (CI).
//   PRISM_BUILD_DIR=<thư mục next build>  soát bundle trình duyệt (.next…/static) không chứa mã của cây máy chủ.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { ADDED, PACK, buildAll, noteOf } from "../../tools/prism-vi/build.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x).slice(0, 600));
};

const COMMIT = "f7568cea57672d0d51dcee96d4f2e52b4a87601e";
const TREE = path.resolve("vendor/obsidian-prism");
const PAGE = path.resolve("public/code-space/prism");
// Tệp upstream cài cạnh chủ nhà nhưng không chép, cùng lý do (bảng trong vendor/README.md).
const EXCLUDED = {
  "inject.js": "bộ tiêm CDP vào tiến trình chủ nhà",
  "remove.js": "bộ gỡ CDP khỏi tiến trình chủ nhà",
  "tools/install-plugin.cjs": "bộ cài",
  "plugin.json": "khai báo plugin cho bộ cài của chủ nhà",
  "README.md": "tài liệu", "README.en.md": "tài liệu", "CHANGELOG.md": "tài liệu", "config.example.json": "tài liệu",
  "workbench/app.js": "trang workbench cho nhà phát triển",
};

const walk = (d) => fs.readdirSync(d, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const rel = (root, f) => path.relative(root, f).split(path.sep).join("/");
// Bộ đệm bundle và tệp chạy do daemon ghi trong cây (bị .gitignore bỏ qua) không phải tệp vendored.
const ignoredByGit = (files) => {
  if (!files.length) return new Set();
  const r = spawnSync("git", ["check-ignore", "--stdin"], { input: files.join("\n"), encoding: "utf8" });
  if (r.status !== 0 && r.status !== 1) throw new Error("git check-ignore lỗi: " + r.stderr);
  return new Set(r.stdout.split("\n").filter(Boolean));
};
const allFiles = walk(TREE).map((f) => rel(process.cwd(), f));
const skip = ignoredByGit(allFiles);
const files = allFiles.filter((f) => !skip.has(f)).map((f) => rel(TREE, path.resolve(f))).sort();
const sha = (f) => createHash("sha256").update(fs.readFileSync(f)).digest("hex");

// 1. Danh sách mã băm.
const manifest = new Map(fs.readFileSync("vendor/PRISM.sha256", "utf8").trim().split("\n").map((l) => {
  const [hash, ...rest] = l.trim().split(/\s+/);
  return [rest.join(" "), hash];
}));
const changed = files.filter((f) => manifest.has(f) && manifest.get(f) !== sha(path.join(TREE, f)));
ok(!changed.length, "mọi tệp của cây máy chủ khớp mã băm trong vendor/PRISM.sha256", changed);
const unlisted = files.filter((f) => !manifest.has(f));
ok(!unlisted.length, "không có tệp nào trong cây máy chủ mà danh sách mã băm không biết", unlisted);
const missing = [...manifest.keys()].filter((f) => !files.includes(f));
ok(!missing.length, "danh sách mã băm không nhắc tệp đã mất", missing);
for (const f of ["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md"]) ok(files.includes(f), `có tệp pháp lý ${f}`);
ok(fs.readFileSync("vendor/README.md", "utf8").includes(COMMIT), "vendor/README.md ghi đúng commit gốc của Prism");
const notExcluded = Object.keys(EXCLUDED).filter((f) => files.includes(f));
ok(!notExcluded.length, "không chép bộ tiêm, bộ cài hay tài liệu", notExcluded);

// 2. Ảnh master của hình nền: phía trang (tải bằng URL) cùng byte với cây máy chủ.
for (const m of ["daylight-blinds.avif", "daylight-blinds-depth.png"]) {
  const p = `vendor/wallpaper/masters/${m}`;
  const same = fs.existsSync(path.join(PAGE, p)) && sha(path.join(PAGE, p)) === sha(path.join(TREE, p));
  ok(same, `ảnh ${m} có ở phía trang và trùng byte với cây máy chủ`);
}

// 3. So với bản clone upstream: từng tệp trùng byte, tập tệp = danh sách cài của upstream − EXCLUDED + NOTICE.
const UP = path.resolve(process.env.PRISM_UPSTREAM ?? "../../refs/obsidian-prism");
if (fs.existsSync(path.join(UP, "cdp.js"))) {
  const git = (...a) => execFileSync("git", ["-C", UP, ...a], { encoding: "utf8" }).trim();
  const upHead = git("rev-parse", "HEAD");
  ok(upHead === COMMIT, "bản clone upstream ở đúng commit " + COMMIT.slice(0, 7), upHead);
  // Gói tiếng Việt: tệp có chèn tiếng Việt phải đúng bằng bản dựng lại từ upstream, và upstream phải nằm nguyên trong
  // đó theo thứ tự (chỉ có thêm, không xóa hay đổi byte nào), tệp mã mở đầu bằng dòng ghi chú thay đổi.
  const { out: vi, problems } = buildAll(UP);
  ok(!problems.length, "gói tiếng Việt dựng không vấn đề (đủ bản dịch, giữ chỗ khớp, mốc chèn đúng)", problems);
  const viDiff = [...vi].filter(([f, t]) => !files.includes(f) || fs.readFileSync(path.join(TREE, f), "utf8") !== t);
  ok(!viDiff.length, `${vi.size} tệp có tiếng Việt đúng bằng bản dựng từ upstream`, viDiff.map(([f]) => f));
  const isSubseq = (a, b) => { let i = 0; for (let j = 0; j < b.length && i < a.length; j++) if (a[i] === b[j]) i++;
    return i === a.length; };
  const notOnlyAdded = [...vi.keys()].filter((f) => files.includes(f)
    && !isSubseq(fs.readFileSync(path.join(UP, f), "utf8"), fs.readFileSync(path.join(TREE, f), "utf8")));
  ok(!notOnlyAdded.length, "tệp có tiếng Việt giữ nguyên mọi byte upstream (chỉ chèn thêm)", notOnlyAdded);
  const noNote = [...vi.keys()].filter((f) => /\.(c|m)?js$/.test(f)
    && !fs.readFileSync(path.join(TREE, f), "utf8").replace(/^#!.*\n/, "").startsWith(`// ${noteOf(f)}\n`));
  ok(!noNote.length, "mỗi tệp mã có chèn tiếng Việt mở đầu bằng dòng ghi chú thay đổi", noNote);
  const notice = fs.readFileSync(path.join(TREE, "NOTICE"), "utf8");
  const unlistedVi = [...vi.keys(), ...ADDED].filter((f) => f !== "NOTICE" && !notice.includes(`  - ${f}\n`));
  ok(!unlistedVi.length, "NOTICE liệt kê mọi tệp sửa và thêm cho tiếng Việt", unlistedVi);
  const diff = files.filter((f) => !vi.has(f) && !ADDED.includes(f) && (!fs.existsSync(path.join(UP, f))
    || !fs.readFileSync(path.join(UP, f)).equals(fs.readFileSync(path.join(TREE, f)))));
  ok(!diff.length, `cmp: ${files.length - vi.size - ADDED.length} tệp còn lại trùng từng byte với upstream`, diff);
  const tracked = new Set(git("ls-files").split("\n"));
  // Danh sách cài do chính mã upstream tính (tools/install-plugin.cjs chép SYNC_SUBDIRS + SYNC_ROOT_FILES).
  const req = createRequire(path.join(UP, "package.json"));
  const sm = req("./src/utils/sync-manifest.cjs");
  const pp = req("./src/compiler/part-preprocess.cjs");
  const install = new Set(pp.buildSyncRootFiles(UP));
  for (const f of tracked) {
    const top = f.split("/")[0];
    if (f.includes("/") && sm.DEFAULT_SYNC_SUBDIRS.includes(top) && !sm.shouldExcludeSyncRelPath(f)) install.add(f);
  }
  const want = [...install].filter((f) => !(f in EXCLUDED)).concat("NOTICE", ADDED).sort();
  const lacking = want.filter((f) => !files.includes(f));
  const extra = files.filter((f) => !want.includes(f));
  ok(!lacking.length, `đủ ${want.length} tệp upstream cài cạnh chủ nhà (trừ tệp có lý do)`, lacking);
  ok(!extra.length, "không có tệp ngoài danh sách cài của upstream", extra);
  const stale = Object.keys(EXCLUDED).filter((f) => !install.has(f));
  ok(!stale.length, "mỗi tệp bị loại đúng là tệp upstream cài", stale);
  // Gói bàn phím 3D: đúng bằng gói script của upstream đóng từ cây này, để người cài nhận đúng mã đang có trong kho.
  const { buildPeriodic3dZip } = await import(path.join(UP, "scripts/build-dlc-pack.mjs"));
  const outDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "prism-3d-")));
  const built = buildPeriodic3dZip({ rootDir: TREE, outDir });
  const pack = path.join(`${TREE}-dlc`, PACK);
  // Kho công khai của Levitate chỉ có mã nguồn của gói này, không có tệp đã đóng.
  if (fs.existsSync(pack)) {
    ok(fs.readFileSync(built.zipPath).equals(fs.readFileSync(pack)),
      "gói bàn phím 3D trùng từng byte với gói upstream đóng từ cây này", built.sha256);
  } else console.log("  - bỏ qua tệp đã đóng của gói bàn phím 3D: không có", pack);
  const trust = createRequire(path.join(TREE, "cdp.js"))("./src/config/dlc-trust-roots.cjs");
  const roots = Object.values(trust).find((v) => v?.["bento-ui.js"]) ?? {};
  const unpinned = Object.entries(built.fileHashes).filter(([f, h]) => !roots[f]?.includes(h)
    || !roots[f].includes(sha(path.join(UP, "vendor/periodic-picker", f)))).map(([f]) => f);
  ok(!unpinned.length, "Prism nhận cả tệp 3D có tiếng Việt lẫn tệp gốc của upstream", unpinned);
  fs.rmSync(outDir, { recursive: true, force: true });
} else {
  console.log("  - bỏ qua so với upstream: không có bản clone ở", UP);
}

// 4. Nạp được như daemon nạp, trong tiến trình riêng với HOME trống; nạp không ghi gì vào cây.
const home = fs.mkdtempSync(path.join(os.tmpdir(), "prism-vendor-home-"));
const before = walk(TREE).length;
const MODULES = ["src/daemon/prism-dock-rpc.mjs", "src/daemon/rpc-dispatcher.mjs", "src/daemon/channel-sync-engine.mjs",
  "src/daemon/telemetry-service.mjs", "src/daemon/inline-diff-service.mjs", "vendor/omni-viewer/omni-server.mjs"];
const probe = `
  const path = require('node:path'); const { pathToFileURL } = require('node:url');
  const T = ${JSON.stringify(TREE)};
  (async () => {
    const out = { cdp: Object.keys(require(path.join(T, 'cdp.js'))).length };
    for (const m of ${JSON.stringify(MODULES)}) {
      out[m] = Object.keys(await import(pathToFileURL(path.join(T, m)).href)).length;
    }
    console.log(JSON.stringify(out));
    process.exit(0);
  })().catch((e) => { console.error(e && e.stack || e); process.exit(1); });`;
const r = spawnSync(process.execPath, ["-e", probe], { encoding: "utf8", timeout: 120000,
  env: { ...process.env, HOME: home, USERPROFILE: home } });
let loaded = null;
try { loaded = JSON.parse(r.stdout.trim().split("\n").pop()); }
catch (e) { console.log("  (không đọc được kết quả nạp:", e.message, r.stderr.slice(0, 400), ")"); }
ok(r.status === 0 && loaded && loaded.cdp > 50, "nạp được cdp.js", r.stderr);
for (const m of MODULES) ok(loaded && loaded[m] > 0, `nạp được ${m}`, r.stderr);
ok(walk(TREE).length === before, "nạp mô-đun không ghi tệp nào vào cây");
fs.rmSync(home, { recursive: true, force: true });

// 5. Bundle trình duyệt không chứa mã của cây máy chủ (sau next build). Dấu hiệu là chuỗi chỉ có trong cây máy chủ,
//    không có trong tệp phía trang, và còn nguyên sau khi rút gọn (hằng chuỗi).
const BUILD = process.env.PRISM_BUILD_DIR;
if (BUILD) {
  const MARKERS = ["AG_PRISM_BUNDLE_CACHE_PATH", "OBSIDIAN_PRISM_ADDONS_LAB", "invalid_manifest_entry",
    "Runtime.addBinding"];
  const pageText = walk(PAGE).map((f) => fs.readFileSync(f, "latin1")).join("\n");
  const treeText = walk(TREE).filter((f) => /\.(c|m)?js$/.test(f)).map((f) => fs.readFileSync(f, "utf8")).join("\n");
  const usable = MARKERS.filter((m) => treeText.includes(m) && !pageText.includes(m));
  ok(usable.length === MARKERS.length, "các dấu hiệu chỉ có trong cây máy chủ",
    MARKERS.filter((m) => !usable.includes(m)));
  const chunks = walk(path.join(BUILD, "static")).filter((f) => f.endsWith(".js"));
  ok(chunks.length > 0, `có bundle trình duyệt để soát (${chunks.length} tệp)`, BUILD);
  const hits = chunks.filter((f) => {
    const t = fs.readFileSync(f, "utf8");
    return usable.some((m) => t.includes(m));
  });
  ok(!hits.length, "bundle trình duyệt không chứa mã của cây máy chủ", hits.map((f) => rel(BUILD, f)));
}

console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
