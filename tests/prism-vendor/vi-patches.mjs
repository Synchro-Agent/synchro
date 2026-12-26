// SPDX-License-Identifier: GPL-3.0-only
// Chỗ sửa nhỏ cho các test vệ sinh của upstream khi chạy trên cây vendored có gói tiếng Việt: mỗi mục thay một đoạn
// nguyên văn của test bằng đoạn mới, phải khớp đúng số lần đã ghi, nếu không bộ chạy dừng. Chỉ có ba loại:
//   - danh sách ngôn ngữ thêm "vi" (test vẫn kiểm đủ khóa, không lẫn chữ Hán, cho cả tiếng Việt);
//   - ngân sách byte của kênh / tệp cộng đúng số byte chữ tiếng Việt đo được so với upstream (VI_BYTES, VI_FILES);
//   - dòng ghi chú sửa đổi GPL ở đầu tệp được bỏ qua khi test đọc dòng tiêu đề của upstream.

/** Byte tiếng Việt trong gói đã dựng của từng kênh vượt ngân sách upstream. */
const VI_BYTES = { thought: 3493, homeStudio: 1324, telemetry: 627, prismDock: 7147, projectPartitions: 677 };
/** Byte tiếng Việt trong tệp nguồn. */
const VI_FILES = { storageGuard: 1390, homeStudio: 446, settings: 1607, thought: 1154, view2d: 1513,
  dockLatin: 9451, partitionsUi: 1263, bento3d: 2221 };

const NINE = "['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'tr']";
const LATIN = "['en', 'ko', 'es', 'fr', 'de', 'tr']";
const plusVi = (list) => list.replace("'tr']", "'tr', 'vi']");
const locales = (a, b) => [[`${a} = ${NINE}`, `${a} = ${plusVi(NINE)}`],
  [`${b} = ${LATIN}`, `${b} = ${plusVi(LATIN)}`]];
const viOf = (id) => `(${JSON.stringify(VI_BYTES)}[${id}] || 0)`;

/** tên test → [[đoạn của upstream, đoạn thay, số lần (mặc định 1)], …] */
export const VI_PATCHES = {
  "agy-dock-zip": [["if (!chReport.ok) throw",
    `if (!chReport.channels.every((c) => c.bytes <= c.budgetBytes + ${viOf("c.id")})) throw`]],
  "channel-hash-sync-parity": [["bytes <= ch.budgetBytes,", `bytes <= ch.budgetBytes + ${viOf("ch.id")},`]],
  "channel-registry-and-schema": [["assert.equal(offReport.ok, true);",
    `assert.ok(offReport.channels.every((c) => c.bytes <= c.budgetBytes + ${viOf("c.id")}));`]],
  "context-guard": [
    ["[0, 1, 2, 3, 4, 5, 6, 7, 8];", "[0, 1, 2, 3, 4, 5, 6, 7, 8, 9];"], [`of ${NINE}`, `of ${plusVi(NINE)}`],
    ["idx >= 0 && idx < 9,", "idx >= 0 && idx < 10,"],
    ["assert.equal(vals.length, 9,", "assert.equal(vals.length, 10,"],
    ["of [2, 5, 6, 7, 8]) {", "of [2, 5, 6, 7, 8, 9]) {"]],
  "custom-css-fonts": locales("CANONICAL_9_LOCALES", "NON_CJK_6_LOCALES"),
  "font-and-reduced-motion": [...locales("CANONICAL_9_LOCALES", "NON_CJK_LOCALES"),
    ["i18nExt.TABLE[k].length, 9,", "i18nExt.TABLE[k].length, 10,"]],
  "host-compat-and-i18n-guard": [["assert.equal(report.ok, true,",
    `assert.equal(report.channels.every((c) => c.bytes <= c.budgetBytes + ${viOf("c.id")}), true,`]],
  "host-settings-bridge": [[`expectedLocales = ${NINE}`, `expectedLocales = ${plusVi(NINE)}`],
    [`new Set(${LATIN})`, `new Set(${plusVi(LATIN)})`]],
  "host-perf-accelerator": [
    ["(homeStudioText, 'utf8') <= 63268)", `(homeStudioText, 'utf8') <= 63268 + ${VI_FILES.homeStudio})`],
    ["(settingsPanelText, 'utf8') <= 187138)", `(settingsPanelText, 'utf8') <= 187138 + ${VI_FILES.settings})`],
    ["(thoughtText, 'utf8') <= 172032)", `(thoughtText, 'utf8') <= 172032 + ${VI_FILES.thought})`],
    ["ch.withinBudget, true", `ch.bytes <= ch.budgetBytes + ${viOf("ch.id")}, true`]],
  "mascot-codex-ui": [...locales("CANONICAL_9", "NON_CJK"),
    ["bondI18n.TABLE[k].length, 9,", "bondI18n.TABLE[k].length, 10,"]],
  "periodic-picker-2d": [["buf.length <= 40960,",
    `buf.length <= 40960 + (path.basename(fp) === 'periodic-2d-view.js' ? ${VI_FILES.view2d} : 0),`]],
  "periodic-picker": [["(bentoSrc, 'utf8') <= 194699,", `(bentoSrc, 'utf8') <= 194699 + ${VI_FILES.bento3d},`]],
  "periodic-picker-interaction": [["bentoStat.size <= 194699,", `bentoStat.size <= 194699 + ${VI_FILES.bento3d},`]],
  "prism-dock-channel": [["bytes <= 294912,", `bytes <= 294912 + ${VI_BYTES.prismDock},`],
    ["buf.length <= 40960, `${rel} size",
      `buf.length <= 40960 + (rel.endsWith('dock-i18n-v2-latin.js') ? ${VI_FILES.dockLatin} : 0), \`\${rel} size`]],
  "prism-dock-rpc-and-migration": [["spSize <= 187138", `spSize <= 187138 + ${VI_FILES.settings}`]],
  "prism-dock-ui": locales("CANONICAL_9_LOCALES", "NON_CJK_LOCALES"),
  "project-partitions": [...locales("CANONICAL_9_LOCALES", "NON_CJK_LOCALES"),
    ["Buffer.byteLength(src, 'utf8') <= 40960,",
      `Buffer.byteLength(src, 'utf8') <= 40960 + (name === 'ui' ? ${VI_FILES.partitionsUi} : 0),`],
    ["ch17Bytes <= 60000,", `ch17Bytes <= 60000 + ${VI_BYTES.projectPartitions},`]],
  "r2-coldstart-and-v8-pool": [["assert.equal(report.ok, true,",
    `assert.equal(report.channels.every((c) => c.bytes <= c.budgetBytes + ${viOf("c.id")}), true,`]],
  "security-fe-slim": [["fs.readFileSync(path.join(ROOT, rel), 'utf8').split(/\\r?\\n/)[0];",
    "fs.readFileSync(path.join(ROOT, rel), 'utf8').split(/\\r?\\n/)" +
      ".find((l) => !l.startsWith('// Modified by Synchro'));"]],
  "service-i18n-locale": locales("CANONICAL_9", "NON_CJK"),
  "side-panel-vtabs": locales("CANONICAL_9_LOCALES", "NON_CJK_LOCALES"),
  "storage-archive-workbench": [[`SUPPORTED_8 = ${NINE}`, `SUPPORTED_8 = ${plusVi(NINE)}`],
    ["NON_CJK_4 = ['en', 'es', 'fr', 'de', 'tr'];", "NON_CJK_4 = ['en', 'es', 'fr', 'de', 'tr', 'vi'];"]],
  "storage-guard-banner-ui": [["STORAGE_GUARD_LOCALES.length, 9)", "STORAGE_GUARD_LOCALES.length, 10)"],
    [`NON_CJK_LOCALES = ${LATIN}`, `NON_CJK_LOCALES = ${plusVi(LATIN)}`],
    ["buf.length <= 40960,", `buf.length <= 40960 + ${VI_FILES.storageGuard},`]],
  "wallpaper-studio": locales("const locales", "const nonCjk"),
};

/** Nội dung test đã sửa; ném lỗi khi một đoạn không khớp đúng số lần (upstream đổi test thì phải xem lại). */
export function applyViPatches(name, src) {
  let out = src;
  for (const [from, to, times = 1] of VI_PATCHES[name] ?? []) {
    const n = out.split(from).length - 1;
    if (n !== times) throw new Error(`vi-patches: "${from}" có ${n} lần trong ${name}, cần ${times}`);
    out = out.replaceAll(from, () => to);
  }
  return out;
}
