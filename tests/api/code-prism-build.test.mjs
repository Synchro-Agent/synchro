// Gốc ghép builder của Prism theo tài khoản (server/prismbuild.mjs) và phép thay bước chặn (server/prismguard.ts).
// Chạy: node tests/api/code-prism-build.test.mjs (không cần Synchro giả lập; vài phút vì dựng bundle nhiều lần).
//   PRISM_UPSTREAM=<bản clone upstream> (mặc định ../../refs/obsidian-prism): "cdp.js thật" là bản chép của bản clone;
//   không có thì chép cây vendored (trùng byte với upstream, xem code-prism-vendor.test).
//
// 1. Tương đương byte: với mỗi cấu hình (cài mới, DEFAULT_CONFIG, mọi kênh bật, ngôn ngữ cố định, auto + vi-VN,
//    auto + zh-CN), cdp.js thật chạy trong tiến trình con với config.json cạnh nó và LANG = ngôn ngữ đó; gốc ghép của
//    Synchro chạy với config.json của tài khoản và gợi ý ngôn ngữ = cùng chuỗi đó. Đầu ra mọi builder (tests/lib/
//    prismdump.mjs) phải trùng từng byte, kể cả __uiSlice (buildRuntimeUiSlicePayload) và lỗi nếu có.
// 2. Mặt tiền có đúng tập khóa của cdp.js.
// 3. Phép thay: số chỗ thay trong mỗi đầu ra = số chỗ bước chặn mà builder nhúng (đếm bằng một host-guard.cjs có dấu
//    riêng trong tiến trình con, cộng 1 cho h() của vỏ Ch1), và ngoài các chỗ đó không byte nào đổi.
// 4. guardHostname: chỉ nối tên máy của Synchro; localhost / 127.0.0.1 / [::1] và tên lạ thì không thay.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { dumpBuilders } from "../lib/prismdump.mjs";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x).slice(0, 900));
};

// Tên máy Synchro cho phần 4 (allowedOriginHosts đọc APP_URL lúc nạp mô-đun).
process.env.APP_URL = "https://synchro.net.nz";
process.env.SYNCHRO_ALLOWED_ORIGINS = "levitate.example.org:8443";
const { "server/prismguard": G } = await loadTs(["server/prismguard"]);
const B = await import("../../server/prismbuild.mjs");

const TREE = path.resolve("vendor/obsidian-prism");
const UP = path.resolve(process.env.PRISM_UPSTREAM ?? "../../refs/obsidian-prism");
const useUp = fs.existsSync(path.join(UP, "cdp.js"));
const SRC = useUp ? UP : TREE;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "prism-build-"));
const CHILD = path.resolve("tests/prism-build/cdp-child.mjs");
const SKIP = /^[/\\](\.git|\.antigravity|node_modules|\.bundle-cache(\.json)?|config\.json|project-partitions\.json)$/;

const copyTree = (to) => fs.cpSync(SRC, to, { recursive: true, filter: (s) => !SKIP.test(s.slice(SRC.length)) });
// Tệp cấu hình như bộ cài upstream ghi (tools/install-plugin.cjs:1572).
const writeCfg = (file, cfg) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + "\n", { mode: 0o600 });
};
const childEnv = (lang) => {
  const env = { ...process.env, LANG: lang };
  delete env.LC_ALL; delete env.LC_MESSAGES;
  return env;
};
function runChild(copy, cfg, lang, extra = []) {
  const cfgFile = path.join(tmp, `cfg-${process.hrtime.bigint()}.json`), out = cfgFile.replace("cfg-", "out-");
  fs.writeFileSync(cfgFile, JSON.stringify(cfg));
  const r = spawnSync(process.execPath, [CHILD, copy, cfgFile, out, ...extra], {
    env: childEnv(lang), encoding: "utf8", timeout: 10 * 60_000, maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(`cdp.js con lỗi (${r.status ?? r.signal}): ${r.stderr.slice(-1500)}`);
  return JSON.parse(fs.readFileSync(out, "utf8"));
}
const firstDiff = (a, b) => {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return `${a.length} vs ${b.length} byte, khác từ ${i}: …${JSON.stringify(a.slice(Math.max(0, i - 60), i + 80))}` +
    ` ≠ …${JSON.stringify(b.slice(Math.max(0, i - 60), i + 80))}`;
};

const req = createRequire(path.join(TREE, "cdp.js"));
const { createFreshInstallConfig, DEFAULT_CONFIG, validateConfigEntry } = req("./src/config/schema.cjs");
const fresh = createFreshInstallConfig();
// Mọi kênh bật: các khóa mặc định tắt một kênh được đặt sang giá trị bật (đều qua validateConfigEntry của upstream).
const allOnPatch = {
  sidebarStudio: "on", thoughtTranslate: "ai", projectPartitions: "on", sidePanelVerticalTabs: "on", customCss: "on",
  userBubbleStyle: "prism", permissionIconTone: "duotone", promptEnhancer: "on", contextGuard: "on",
  composerDrafts: "on", hostLocalization: "on", language: "zh-CN", mascot: "crab", hiddenDockTabs: "",
  periodicModelPicker: "standard",
};
for (const [k, v] of Object.entries(allOnPatch)) {
  ok(validateConfigEntry(k, v), `cấu hình "mọi kênh bật": ${k}=${JSON.stringify(v)} hợp lệ theo schema upstream`);
}
const allOn = { ...DEFAULT_CONFIG, ...allOnPatch,
  features: { ...DEFAULT_CONFIG.features, wallpaper: true, mascot: true, ai: true } };
const CASES = [
  { name: "cài mới (createFreshInstallConfig)", cfg: fresh, lang: "en-US" },
  { name: "DEFAULT_CONFIG", cfg: { ...DEFAULT_CONFIG }, lang: "en-US" },
  { name: "mọi kênh bật", cfg: allOn, lang: "zh-CN" },
  { name: "ngôn ngữ cố định ja, máy en-US", cfg: { ...fresh, language: "ja" }, lang: "en-US" },
  { name: "auto + vi-VN", cfg: { ...fresh, language: "auto" }, lang: "vi-VN" },
  { name: "auto + zh-CN", cfg: { ...fresh, language: "auto", hostLocalization: "auto" }, lang: "zh-CN" },
];

const ours = {};
try {
  console.log(`cdp.js thật: bản chép của ${useUp ? "bản clone upstream" : "cây vendored"} ${SRC}`);
  const copy = path.join(tmp, "real");
  copyTree(copy);

  console.log("── 1. Tương đương byte với cdp.js thật");
  for (const c of CASES) {
    writeCfg(path.join(copy, "config.json"), c.cfg);
    const real = runChild(copy, c.cfg, c.lang);
    const acct = path.join(tmp, "acct", String(CASES.indexOf(c)));
    writeCfg(path.join(acct, "config.json"), c.cfg);
    const root = B.createPrismBuildRoot({ configFile: path.join(acct, "config.json"), localeHint: c.lang });
    const mine = dumpBuilders(root.cdp, root.parts.ch1Templates, c.cfg);
    ours[c.name] = mine;
    const keys = Object.keys(real.out);
    ok(keys.length > 60 && keys.join() === Object.keys(mine).join(), `${c.name}: cùng danh sách ${keys.length} đầu ra`);
    const bad = keys.filter((k) => real.out[k] !== mine[k]);
    const bytes = keys.reduce((n, k) => n + real.out[k].length, 0);
    ok(!bad.length, `${c.name}: mọi đầu ra trùng byte (${(bytes / 1e6).toFixed(1)} MB)`,
      bad.slice(0, 3).map((k) => `${k}: ${firstDiff(real.out[k], mine[k] ?? "")}`).join("\n"));
    const errs = keys.filter((k) => mine[k].startsWith("ERR "));
    if (errs.length) console.log(`    (lỗi giống nhau ở hai bên: ${errs.join(", ")})`);
    if (c.name === "mọi kênh bật") {
      const off = root.cdp.CHANNEL_REGISTRY.filter((ch) => !ch.shouldEnable(c.cfg)).map((ch) => ch.id);
      ok(!off.length, `cả ${root.cdp.CHANNEL_REGISTRY.length} kênh đều bật với cấu hình này`, off.join());
    }
    if (c.name.startsWith("auto + vi")) {
      const s = JSON.parse(mine.uiSlice);
      ok(s.active === "en" && !s.vals.vi, "auto + vi-VN: __uiSlice tiếng Anh (vi không thuộc 9 ngôn ngữ của Prism)",
        mine.uiSlice.slice(0, 200));
    }
    if (c.name === "cài mới (createFreshInstallConfig)") {
      ok(real.keys.join() === Object.keys(root.cdp).join(), `mặt tiền có đúng ${real.keys.length} khóa của cdp.js`);
    }
  }

  console.log("── 2. Phép thay bước chặn");
  const sentCopy = path.join(tmp, "sentinel");
  copyTree(sentCopy);
  writeCfg(path.join(sentCopy, "config.json"), allOn);
  const MARK = "SYNGUARDMARK";
  const sent = runChild(sentCopy, allOn, "zh-CN", ["--sentinel", MARK]).out;
  const mine = ours["mọi kênh bật"];
  const root = B.createPrismBuildRoot({ configFile: path.join(tmp, "acct", "2", "config.json"), localeHint: "zh-CN" });
  const wrapperSites = root.parts.ch1Templates.getInjectWrapperTemplate().split(G.GUARD_PATTERN).length - 1;
  ok(wrapperSites === 1, "vỏ tiêm Ch1 có đúng một bước chặn (h())", wrapperSites);
  const NEW = G.GUARD_PATTERN.replace("\\[::1\\]", "\\[::1\\]|synchro\\.net\\.nz");
  // Các đầu ra là biểu thức Ch1 (vỏ tiêm + bundle).
  const INJECT = new Set(["inject(file)", "inject(cfg)", "cdp.buildInjectExpression()"]);
  let total = 0, nonzero = 0;
  const wrong = [], changed = [];
  for (const [k, v] of Object.entries(mine)) {
    const want = (sent[k] ?? "").split(MARK).length - 1 + (INJECT.has(k) ? wrapperSites : 0);
    const r = G.applyHostGuard(v, "synchro.net.nz");
    if (r.sites !== want) wrong.push(`${k}: thay ${r.sites}, bước chặn ${want}`);
    if (r.expr.split(NEW).join(G.GUARD_PATTERN) !== v || r.expr.split(NEW).length - 1 !== r.sites) changed.push(k);
    total += r.sites; if (r.sites) nonzero++;
  }
  ok(!wrong.length && total > 0, `số chỗ thay = số chỗ bước chặn ở mọi đầu ra (${total} chỗ trong ${nonzero} đầu ra)`,
    wrong.slice(0, 8).join("; "));
  ok(!changed.length, "ngoài các chỗ bước chặn, đầu ra không đổi byte nào", changed.join(", "));
  const kept = G.applyHostGuard(mine["inject(cfg)"], "Synchro.NET.nz");
  ok(kept.expr.includes("|localhost|\\[::1\\]|synchro\\.net\\.nz)"), "tên máy viết thường, dấu chấm được thoát");
  let threw = false;
  try { G.applyHostGuard("x", "evil.com)|(.*"); } catch (e) { threw = /không hợp lệ/.test(e.message); }
  ok(threw, "tên máy có ký tự lạ bị từ chối, không chèn được vào biểu thức chính quy");

  console.log("── 3. Khi nào thay");
  const cases = [["synchro.net.nz", "synchro.net.nz"], ["www.synchro.net.nz", "www.synchro.net.nz"],
    ["levitate.example.org:8443", "levitate.example.org"], ["localhost:3300", null], ["127.0.0.1:3200", null],
    ["[::1]:3300", null], ["evil.example.com", null], ["synchro.net.nz.evil.com", null]];
  for (const [h, want] of cases) ok(G.guardHostname(h) === want, `guardHostname(${h}) = ${want}`, G.guardHostname(h));
  const plain = mine["inject(cfg)"];
  ok(G.guardForPage(plain, "localhost:3300") === plain, "trang localhost (giả lập): biểu thức nguyên văn");
  ok(G.guardForPage(plain, "synchro.net.nz") !== plain, "trang synchro.net.nz: biểu thức đã nối tên máy");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
