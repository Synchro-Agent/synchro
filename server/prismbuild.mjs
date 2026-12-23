// SPDX-License-Identifier: GPL-3.0-only
// Gốc ghép builder của Obsidian Prism theo tài khoản. Levitate là chủ nhà; Prism dựng biểu thức tiêm bằng chính các
// factory của nó (vendor/obsidian-prism, nguyên văn). cdp.js của upstream ghép các factory này một lần, gắn với
// config.json nằm cạnh cdp.js (cdp.js:40) và với ngôn ngữ hệ thống của máy chạy daemon (cdp.js:42). Trên PC đó là máy
// và cấu hình của đúng một người; trên máy chủ Synchro mỗi tài khoản có cấu hình riêng, và vài builder đọc readConfig()
// bất kể cfg truyền vào (builders-ch18-ch19.cjs:132, builders-ch23-ch24.cjs:398, builders-ch25.cjs:306,
// builders-prism-dock.cjs:596, builders-mascot-bond.cjs:87), nên không gọi thẳng cdp.js được.
//
// Ở đây ghép lại đúng các factory đó, đúng thứ tự và tham số của cdp.js:36-90, chỉ khác những gì gắn với "máy":
//   - readConfig: kho cấu hình upstream (createConfigStore) với configFile = config.json của tài khoản (store.cjs:9).
//   - detectSystemUiLocale: ngôn ngữ trình duyệt của trang (navigator.language) thay ngôn ngữ của máy chủ
//     (locale-dialog.cjs:88-106); trang tự chọn ngôn ngữ theo navigator.language (ui-runtime.js:238-245).
//   - rootDir của createCh1Templates: một thư mục "góc nhìn bản cài" chỉ có hai liên kết, config.json -> tệp của tài
//     khoản và i18n-locales.js -> tệp vendored, vì ch1-templates.cjs:73 đọc thẳng <rootDir>/config.json (biết người
//     dùng có tự đặt performanceMode không) và :136 nạp <rootDir>/i18n-locales.js. Trên PC hai tệp đó nằm cùng thư mục.
// Mọi thứ không gắn với tài khoản (hằng số, schema, hàm nền tảng) lấy nguyên từ cdp.js. Kiểm thử
// tests/api/code-prism-build.test.mjs so từng byte đầu ra với cdp.js thật chạy trong tiến trình con.
//
// Tệp JavaScript thuần (không qua bản dựng Next): daemon của mỗi tài khoản chạy trong một tiến trình Node riêng
// (server/prismdaemon.mjs) và nạp thẳng tệp này; máy chủ Next chỉ dùng PRISM_TREE và cleanLocaleHint.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

export const PRISM_TREE = () => path.join(process.cwd(), "vendor", "obsidian-prism");

const loaded = new Map();
/** Các factory upstream mà cdp.js ghép (cdp.js:10-35), cùng tên. */
function upstream(tree) {
  const hit = loaded.get(tree);
  if (hit) return hit;
  // createRequire với đường dẫn lúc chạy: bản dựng Next không gói cây máy chủ, Node nạp nó như daemon nạp.
  const req = createRequire(path.join(tree, "cdp.js"));
  const u = {
    cdp: req("./cdp.js"),
    fsSafe: req("./src/utils/fs-safe.cjs"),
    createConfigStore: req("./src/config/store.cjs").createConfigStore,
    createCh1Templates: req("./src/compiler/ch1-templates.cjs").createCh1Templates,
    createCh1Compiler: req("./src/compiler/ch1-bundle.cjs").createCh1Compiler,
    createInitialBundleCacheStats: req("./src/compiler/bundle-cache.cjs").createInitialBundleCacheStats,
    createBundleCache: req("./src/compiler/bundle-cache.cjs").createBundleCache,
    createAllChannelBuilders: req("./src/channels/builders-all.cjs").createAllChannelBuilders,
    createChannelRegistry: req("./src/channels/registry.cjs").createChannelRegistry,
    teardown: req("./src/channels/teardown.cjs"),
  };
  loaded.set(tree, u);
  return u;
}

/** Gợi ý ngôn ngữ từ trình duyệt: chỉ nhận dạng thẻ ngôn ngữ (vd. vi-VN, zh-Hant-TW), không thì coi như không có. */
export function cleanLocaleHint(raw) {
  const s = typeof raw === "string" ? raw.trim() : "";
  return s.length <= 35 && /^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{1,8})*$/.test(s) ? s : "";
}

/** Thư mục "góc nhìn bản cài" cho createCh1Templates (lý do ở đầu tệp), nằm cạnh config.json của tài khoản để không
 *  bị dọn như thư mục tạm. Tạo lại liên kết khi đích đổi (vd. cây vendored ở đường dẫn khác sau một lần deploy).
 *  Máy chủ gọi trước khi mở tiến trình daemon (tiến trình đó không được tạo liên kết); liên kết đã đúng thì không
 *  làm gì. */
export function ensureCh1View(tree, configFile) {
  const dir = path.join(path.dirname(configFile), ".prism-ch1-view");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const link = (name, target) => {
    const p = path.join(dir, name);
    let cur = "";
    try { cur = fs.readlinkSync(p); }
    catch (e) {
      // Chưa có liên kết là bình thường lần đầu; lỗi khác (vd. là tệp thường) thì xóa rồi tạo lại.
      if (e?.code !== "ENOENT") fs.rmSync(p, { force: true });
    }
    if (cur === target) return;
    fs.rmSync(p, { force: true });
    fs.symlinkSync(target, p);
  };
  link("config.json", configFile);
  link("i18n-locales.js", path.join(tree, "i18n-locales.js"));
  return dir;
}

/**
 * Ghép một gốc builder: configFile là config.json của tài khoản, localeHint là navigator.language của trang. Trả
 * { cdp, configFile, localeHint, parts }: cdp là mặt tiền cùng hình dạng module.exports của cdp.js nhưng các phần gắn
 * với tài khoản là của gốc này; parts là các thể hiện upstream (kiểm thử và bộ giao dùng đúng đối tượng).
 */
export function createPrismBuildRoot(o) {
  const tree = path.resolve(o.tree ?? PRISM_TREE());
  const configFile = path.resolve(o.configFile);
  const localeHint = cleanLocaleHint(o.localeHint);
  const U = upstream(tree);
  const ROOT_DIR = tree;
  // Từ đây xuống tới registry theo đúng cdp.js:37-87.
  const PLUGIN_VERSION = U.fsSafe.readPkgVersionSafe(ROOT_DIR);
  const configStore = U.createConfigStore({ rootDir: ROOT_DIR, configFile });
  // Không có gợi ý thì trả chuỗi rỗng (builder tự rơi về 'en'), không dùng ngôn ngữ của máy chủ.
  const detectSystemUiLocale = () => localeHint;
  const bundleStats = U.createInitialBundleCacheStats();
  let bundleCache = null;
  const ch1Templates = U.createCh1Templates({
    rootDir: ensureCh1View(tree, configFile),
    pluginVersion: PLUGIN_VERSION,
    readConfig: configStore.readConfig,
    resolveCurrentBundleCodeHash: () => bundleCache.resolveCurrentBundleCodeHash(),
    detectSystemUiLocale,
  });
  const ch1Compiler = U.createCh1Compiler({
    rootDir: ROOT_DIR,
    stats: bundleStats,
    getInjectWrapperTemplate: () => ch1Templates.getInjectWrapperTemplate(),
  });
  bundleCache = U.createBundleCache({
    rootDir: ROOT_DIR,
    pluginVersion: PLUGIN_VERSION,
    stats: bundleStats,
    readConfig: configStore.readConfig,
    compiler: ch1Compiler,
    templates: ch1Templates,
  });
  const allBuilders = U.createAllChannelBuilders({
    rootDir: ROOT_DIR,
    pluginVersion: PLUGIN_VERSION,
    readConfig: configStore.readConfig,
    readProjectPartitionsData: configStore.readProjectPartitionsData,
    detectSystemUiLocale,
    bundleCache,
  });
  // custom.css của người dùng nằm trong thư mục cài plugin, cạnh config.json (install-manifest.cjs:41 xếp nó vào tệp
  // của người dùng; custom-css-loader.mjs tạo mẫu / đọc trạng thái ở thư mục cài của daemon). Trên PC thư mục cài cũng
  // là gốc mã nên builder Ch19 đọc nó ở gốc mã; ở đây gốc mã là cây vendored dùng chung, nên builder nhận thư mục của
  // tài khoản qua tham số customCssRootDir có sẵn của chính nó (builders-ch18-ch19.cjs:115,361). Phải gắn trước khi
  // dựng registry vì registry giữ hàm lúc tạo (registry.cjs:76).
  const acctRoot = path.dirname(configFile);
  const buildCustomAssets = allBuilders.buildCustomAssetsChannel;
  // Mọi lời gọi trong daemon và registry truyền cấu hình ở tham số đầu (channel-orchestrator.mjs:419,436).
  allBuilders.buildCustomAssetsChannel = (cfg = null, opts = null) =>
    buildCustomAssets(cfg, { customCssRootDir: acctRoot, ...(opts ?? {}) });
  const registry = U.createChannelRegistry({
    builders: allBuilders,
    readConfig: configStore.readConfig,
    teardownMap: U.teardown.CHANNEL_TEARDOWN_MAP,
  });
  // Mặt tiền: mỗi khóa mà cdp.js xuất, nếu một thể hiện của gốc này có khóa cùng tên thì lấy của gốc này (cdp.js xuất
  // chúng dưới đúng tên đó: cdp.js:202-234), còn lại (hằng số, hàm nền tảng) là chính giá trị của cdp.js.
  const own = {
    ...configStore, ...ch1Compiler, ...ch1Templates, ...bundleCache, ...allBuilders, ...registry, detectSystemUiLocale,
  };
  const cdp = {};
  for (const k of Object.keys(U.cdp)) cdp[k] = Object.prototype.hasOwnProperty.call(own, k) ? own[k] : U.cdp[k];
  return {
    cdp, configFile, localeHint,
    parts: { configStore, ch1Templates, ch1Compiler, bundleCache, allBuilders, registry },
  };
}
