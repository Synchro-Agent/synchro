// Nạp các bảng ngôn ngữ của Prism từ một cây (đối số 1) trong tiến trình riêng và in JSON những gì chúng xuất ra
// (hàm in thành "ƒ"), cùng chuỗi giao diện theo từng ngôn ngữ. i18n-vi.mjs chạy tệp này với bản clone upstream và với
// cây vendored rồi so hai kết quả (hai cây cùng gắn biến toàn cục nên không nạp chung một tiến trình được).
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(process.argv[2]);
const LANGS = ["zh-CN", "zh-TW", "en", "ja", "ko", "es", "fr", "de", "tr", "vi"];
const req = createRequire(path.join(ROOT, "package.json"));
const CJS = ["i18n-core.js", "i18n-locales.js", "usage-core.js", "src/runtime/i18n-ext-beta4.js",
  "src/runtime/mascot-bond-i18n.js", "vendor/custom-assets/custom-assets-i18n.js", "src/utils/service-locale.cjs",
  "src/utils/install-summary-i18n.cjs", "src/utils/service-messages-core.cjs", "src/utils/service-messages-storage.cjs",
  "src/utils/service-messages-archive-cli.cjs", "vendor/effort-slider/effort-i18n.js",
  "vendor/context-guard/context-guard-i18n.js", "vendor/prompt-enhancer/prompt-enhancer-i18n.js",
  "vendor/wallpaper/hud-i18n.js", "vendor/wallpaper/settings-ui-i18n.js", "vendor/prism-dock/dock-i18n-latin.js",
  "vendor/prism-dock/dock-i18n-v2-latin.js", "src/config/schema.cjs"];
const ESM = ["sidecars/daemon/archive-workbench-i18n.mjs", "src/daemon/dock-human-errors.mjs",
  "src/daemon/dock-archive-errors.mjs", "src/dlc/dlc-errors.mjs", "sidecars/daemon/storage-guard-ui.mjs",
  "vendor/sidebar-studio/state-machine.mjs", "vendor/thought-translator/translator-service.mjs",
  "vendor/prompt-suggester/suggester-service.mjs", "vendor/omni-viewer/omni-server.mjs"];

const plain = (v, seen = new Set()) => {
  if (typeof v === "function") return "ƒ";
  if (!v || typeof v !== "object") return v;
  if (seen.has(v)) return "↺";
  seen.add(v);
  const out = Array.isArray(v) ? v.map((x) => plain(x, seen))
    : Object.fromEntries(Object.keys(v).map((k) => [k, plain(v[k], seen)]));
  seen.delete(v);
  return out;
};
const out = { modules: {}, ui: {}, ext: {}, normalize: {} };
for (const f of CJS) out.modules[f] = plain(req("./" + f));
for (const f of ESM) out.modules[f] = plain(await import(pathToFileURL(path.join(ROOT, f)).href));
const loc = req("./i18n-locales.js"), core = req("./i18n-core.js");
for (const l of LANGS) {
  const s = loc.getUiStrings(l);
  out.ui[l] = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === "function"
    ? String(v.length === 2 ? v(40, 60) : v(7)) : v]));
  for (const f of ["src/runtime/i18n-ext-beta4.js", "src/runtime/mascot-bond-i18n.js",
    "vendor/custom-assets/custom-assets-i18n.js"]) (out.ext[f] ||= {})[l] = plain(req("./" + f).getStrings(l));
}
const SAMPLES = ["vi", "vi-VN", "vi_VN", "vietnamese", "tr-TR", "turkish", "de-DE", "zh-HK", "ja", "en-GB", "pt-BR",
  "auto", ""];
const svc = req("./src/utils/service-locale.cjs");
for (const s of SAMPLES) {
  out.normalize[s] = { core: core.normalizeLanguage(s, "en"), service: svc.normalizeServiceLocale(s, "en"),
    usage: req("./usage-core.js").resolveLang(s) };
}
out.langOptions = core.LANG_OPTIONS.map((o) => o.id);
process.stdout.write(JSON.stringify(out));
