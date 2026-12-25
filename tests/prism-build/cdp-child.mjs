// Tiến trình con của tests/api/code-prism-build.test.mjs: chạy cdp.js thật của một bản chép Prism (config.json nằm
// cạnh cdp.js, ngôn ngữ máy lấy từ LANG như trên PC) và ghi đầu ra mọi builder ra tệp JSON.
// Dùng: node tests/prism-build/cdp-child.mjs <thư mục bản chép> <cfg.json> <out.json> [--sentinel <dấu>]
// --sentinel: trước khi nạp cdp.js, thay mô-đun host-guard.cjs trong bộ nhớ (require.cache, không sửa tệp) bằng bản có
// thêm <dấu> vào nhóm loopback, để đếm số chỗ bước chặn mà mỗi builder nhúng vào đầu ra.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { dumpBuilders } from "../lib/prismdump.mjs";

const [tree, cfgFile, outFile, flag, mark] = process.argv.slice(2);
const req = createRequire(path.join(tree, "cdp.js"));
if (flag === "--sentinel") {
  const file = req.resolve("./src/channels/host-guard.cjs");
  const real = req(file);
  const lb = "(127\\.0\\.0\\.1|localhost|\\[::1\\])";
  const swap = (s) => {
    const n = s.split(lb).length - 1;
    if (n !== 1) throw new Error(`host-guard: nhóm loopback xuất hiện ${n} lần trong một hằng (chờ 1)`);
    return s.replace(lb, () => lb.slice(0, -1) + `|${mark})`);
  };
  const fake = { ...real };
  for (const k of Object.keys(real)) if (typeof real[k] === "string") fake[k] = swap(real[k]);
  req.cache[file].exports = fake;
}
const cdp = req("./cdp.js");
const { createCh1Templates } = req("./src/compiler/ch1-templates.cjs");
// buildRuntimeUiSlicePayload không được cdp.js xuất: dựng từ factory upstream như cdp.js:52-58 (rootDir là bản chép,
// readConfig và detectSystemUiLocale của chính cdp.js), rồi gọi với cấu hình của config.json.
const ch1 = createCh1Templates({
  rootDir: tree, pluginVersion: cdp.PLUGIN_VERSION, readConfig: cdp.readConfig,
  resolveCurrentBundleCodeHash: () => cdp.resolveCurrentBundleCodeHash(),
  detectSystemUiLocale: cdp.detectSystemUiLocale,
});
const cfg = JSON.parse(fs.readFileSync(cfgFile, "utf8"));
fs.writeFileSync(outFile, JSON.stringify({ keys: Object.keys(cdp), out: dumpBuilders(cdp, ch1, cfg) }));
