// Gói tiếng Việt của Prism (tools/prism-vi): kiểm bằng hành vi, nạp mã thật của hai cây và so với nhau.
//   1. Đủ khóa: mọi bảng có "en" thì "vi" cùng hình dạng (cùng khóa, cùng độ dài mảng, chữ không rỗng khi en có chữ);
//      mảng/chuỗi theo cột ngôn ngữ có thêm đúng một cột vi; chuỗi giao diện getUiStrings('vi') đủ khóa như 'en'.
//   2. Chín ngôn ngữ cũ không đổi: mọi giá trị xuất ra của cây vendored, bỏ phần vi, bằng hệt bản upstream.
//   3. Chọn được tiếng Việt: lõi i18n, dịch vụ, usage nhận "vi"/"vi-VN"; tab /code theo ngôn ngữ Synchro.
//   4. Bảng riêng (Sidebar, Omni workbench, lời chào, bảng giao diện) đủ khóa như bảng en / tr tương ứng.
// Chạy: node tests/prism-host/i18n-vi.mjs   (PRISM_UPSTREAM mặc định ../../refs/obsidian-prism)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ADDED, buildAll } from "../../tools/prism-vi/build.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++; else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 900));
};
const UP = path.resolve(process.env.PRISM_UPSTREAM ?? "../../refs/obsidian-prism");
const TREE = path.resolve("vendor/obsidian-prism");
const OLD = ["zh-CN", "zh-TW", "en", "ja", "ko", "es", "fr", "de", "tr"];
const dump = (root) => JSON.parse(execFileSync(process.execPath, ["tests/prism-host/i18n-vi-dump.mjs", root],
  { encoding: "utf8", maxBuffer: 256 << 20, env: { ...process.env, HOME: fs.mkdtempSync("/tmp/prism-vi-home-") } }));

// 0. Bản dựng: mọi đơn vị dịch của upstream có bản tiếng Việt đủ số chuỗi, giữ chỗ khớp en.
const { out: built, problems } = buildAll(UP);
ok(!problems.length, `mọi bảng ngôn ngữ trong ${built.size - 1} tệp có bản tiếng Việt đủ chuỗi, giữ chỗ khớp`,
  problems);

const U = dump(UP), V = dump(TREE);
const isSubseq = (a, b) => { let i = 0; for (let j = 0; j < b.length && i < a.length; j++) if (a[i] === b[j]) i++;
  return i === a.length; };
const shapeIssues = [], changed = [], stats = { objects: 0, columns: 0, strings: 0, sameAsEn: 0 };
function sameShape(en, vi, p) {
  if (typeof en !== typeof vi || Array.isArray(en) !== Array.isArray(vi)) return shapeIssues.push(`${p}: kiểu khác`);
  if (typeof en === "string") {
    stats.strings++;
    if (en.trim() && !vi.trim()) shapeIssues.push(`${p}: rỗng`);
    if (en === vi && /[a-z]{4}/i.test(en)) stats.sameAsEn++;
    return;
  }
  if (!en || typeof en !== "object") return;
  if (Array.isArray(en)) {
    if (en.length !== vi.length) return shapeIssues.push(`${p}: ${en.length} phần tử en, ${vi.length} vi`);
    return en.forEach((x, i) => sameShape(x, vi[i], `${p}[${i}]`));
  }
  const a = Object.keys(en).sort().join(), b = Object.keys(vi).sort().join();
  if (a !== b) return shapeIssues.push(`${p}: khóa khác en`);
  for (const k of Object.keys(en)) sameShape(en[k], vi[k], `${p}.${k}`);
}
// So cây vendored (v) với upstream (u): chỉ được thêm phần tiếng Việt.
function cmp(u, v, p) {
  if (JSON.stringify(u) === JSON.stringify(v)) return;
  if (typeof u === "string" && typeof v === "string") {
    if (isSubseq(u, v)) { stats.columns++; return; }
    return changed.push(p);
  }
  if (Array.isArray(u) && Array.isArray(v)) {
    const last = v[v.length - 1];
    const viItem = last === "vi" || (last && typeof last === "object" && last.id === "vi");
    if (v.length === u.length + 1 && viItem) return u.forEach((x, i) => cmp(x, v[i], `${p}[${i}]`));
    if (v.length === u.length + 1 && u.length >= 8 && u.every((x) => typeof x === "string")) {
      stats.columns++;
      if (u[2]?.trim() && !String(v[u.length]).trim()) shapeIssues.push(`${p}: cột vi rỗng`);
      return u.forEach((x, i) => cmp(x, v[i], `${p}[${i}]`));
    }
    if (v.length !== u.length) return changed.push(`${p}: độ dài ${u.length} → ${v.length}`);
    return u.forEach((x, i) => cmp(x, v[i], `${p}[${i}]`));
  }
  if (u && v && typeof u === "object" && typeof v === "object") {
    const extra = Object.keys(v).filter((k) => !(k in u));
    if (extra.some((k) => k !== "vi") || Object.keys(u).some((k) => !(k in v))) return changed.push(`${p}: khóa`);
    if (extra.length) {
      stats.objects++;
      if ("en" in v) sameShape(v.en, v.vi, `${p}.vi`);
    }
    for (const k of Object.keys(u)) cmp(u[k], v[k], `${p}.${k}`);
    return;
  }
  changed.push(p);
}
for (const f of Object.keys(U.modules)) cmp(U.modules[f], V.modules[f], f);
ok(!changed.length, "mọi giá trị xuất ra cho chín ngôn ngữ cũ giữ nguyên như upstream (chỉ thêm vi)", changed);
ok(!shapeIssues.length, `bảng vi cùng hình dạng với en: ${stats.objects} bảng, ${stats.columns} cột/chuỗi thêm vi, `
  + `${stats.strings} chuỗi`, shapeIssues);
ok(stats.objects >= 15 && stats.columns >= 400, "đã thật sự gặp các bảng có tiếng Việt", stats);
console.log(`    (chuỗi vi trùng hệt en, như tên riêng, đơn vị: ${stats.sameAsEn})`);

// Chuỗi giao diện chính (i18n-locales + bảng gắn thêm) và bảng mở rộng.
for (const l of OLD) {
  ok(JSON.stringify(U.ui[l]) === JSON.stringify(V.ui[l]), `getUiStrings('${l}') giữ nguyên như upstream`);
}
const enK = Object.keys(V.ui.en), viK = Object.keys(V.ui.vi);
ok(enK.length > 300 && enK.join() === viK.join(), `getUiStrings('vi') đủ ${enK.length} khóa như 'en'`,
  enK.filter((k) => !viK.includes(k)));
ok(viK.every((k) => !String(V.ui.en[k]).trim() || String(V.ui.vi[k]).trim()), "không chuỗi giao diện vi nào rỗng");
ok(V.ui.vi.swarmSplitSub === "Chính 40% · Swarm 60%" && V.ui.vi.showMoreN === "Hiện thêm 7",
  "chuỗi giao diện có tham số cũng có bản tiếng Việt", [V.ui.vi.swarmSplitSub, V.ui.vi.showMoreN]);
for (const [f, t] of Object.entries(V.ext)) {
  ok(OLD.every((l) => JSON.stringify(U.ext[f][l]) === JSON.stringify(t[l])), `${f}: chín ngôn ngữ cũ giữ nguyên`);
  const before = { ...shapeIssues };
  sameShape(t.en, t.vi, f + ".getStrings");
  ok(Object.keys(before).length === shapeIssues.length, `${f}: getStrings('vi') đủ khóa như 'en'`,
    shapeIssues.slice(Object.keys(before).length));
}

// 3. Chọn tiếng Việt.
for (const s of ["vi", "vi-VN", "vi_VN"]) {
  ok(V.normalize[s].core === "vi" && V.normalize[s].service === "vi" && V.normalize[s].usage === "vi",
    `"${s}" được nhận là tiếng Việt`, V.normalize[s]);
}
const otherSame = Object.keys(U.normalize).filter((s) => !s.startsWith("vi"))
  .filter((s) => JSON.stringify(U.normalize[s]) !== JSON.stringify(V.normalize[s]));
ok(!otherSame.length, "ngôn ngữ khác vẫn nhận như upstream", otherSame);
ok(V.langOptions.join() === [...OLD, "vi"].join(), "danh sách ngôn ngữ của Prism có Tiếng Việt ở cuối", V.langOptions);
const schemaReq = createRequire(path.join(TREE, "package.json"))("./src/config/schema.cjs");
const langSpec = schemaReq.CONFIG_SCHEMA?.language;
ok(!langSpec || JSON.stringify(langSpec).includes('"vi"') || schemaReq.validateConfigEntry?.("language", "vi")?.ok,
  "cấu hình language = 'vi' hợp lệ theo schema", langSpec);
// Tab /code: navigator.language theo ngôn ngữ giao diện Synchro (p:uilang).
const HOSTLOCALE = pathToFileURL(path.resolve("ui/codespace/hostlocale.ts")).href;
const probe = `import { installHostLocale } from ${JSON.stringify(HOSTLOCALE)};
  const mk = (v) => { const store = { "p:uilang": v }; const w = { navigator: Object.create({ language: "en-US" }),
    localStorage: { getItem: (k) => store[k] ?? null } }; installHostLocale(w); return w; };
  const a = mk('"vi"'), b = mk('"en"');
  console.log(JSON.stringify([a.navigator.language, a.navigator.languages, b.navigator.language]));`;
const host = JSON.parse(execFileSync(process.execPath, ["--experimental-strip-types", "--no-warnings",
  "--input-type=module", "-e", probe], { encoding: "utf8" }));
ok(host[0] === "vi-VN" && host[1].join() === "vi-VN,vi" && host[2] === "en-US",
  "tab /code: Synchro tiếng Việt thì Prism đọc vi-VN, tiếng Anh thì en-US", host);

// Bảng chữ của Prism qua cửa sổ Levitate: hai mục menu đường dẫn nói việc web làm, mọi chữ khác như cũ, kể cả khi Prism
// thay bảng rút gọn bằng bảng đủ.
const HOSTWORDS = pathToFileURL(path.resolve("ui/codespace/hostwords.ts")).href;
const words = JSON.parse(execFileSync(process.execPath, ["--experimental-strip-types", "--no-warnings",
  "--input-type=module", "-e", `import { installHostWords } from ${JSON.stringify(HOSTWORDS)};
  import { createRequire } from "node:module";
  const full = createRequire(${JSON.stringify(path.resolve(TREE) + "/")})("./i18n-locales.js");
  const attr = {}, de = { getAttribute: (k) => attr[k] ?? null, setAttribute: (k, v) => { attr[k] = v; } };
  const w = { document: { documentElement: de } };
  installHostWords(w); installHostWords(w);
  const none = w.__agCsLocales === undefined;
  w.__agCsLocales = { __isLiteShim: true, getUiStrings: () => ({ a: "1", omniRevealFolder: "x" }) };
  const lite = w.__agCsLocales.getUiStrings("vi");
  const own = Object.fromEntries(full.LANG_IDS.map((l) => [l, full.getUiStrings(l)]));
  w.__agCsLocales = full;
  const same = full.LANG_IDS.every((l) => { const x = w.__agCsLocales.getUiStrings(l);
    return Object.keys(x).every((k) => k === "omniRevealFolder" || k === "omniOpenExternal"
      ? x[k] && x[k] !== own[l][k] : String(x[k]) === String(own[l][k])); });
  const en = new Set(full.LANG_IDS.map((l) => w.__agCsLocales.getUiStrings(l).omniRevealFolder)).size;
  console.log(JSON.stringify({ none, lite, same, langs: full.LANG_IDS.length, en, full: w.__agCsLocales === full }));`],
{ encoding: "utf8" }));
ok(words.none && words.lite.omniRevealFolder === "Hiện trong cây tệp" && words.lite.omniOpenExternal === "Tải tệp về"
  && words.lite.a === "1" && words.same && words.full && words.en === words.langs,
"tab /code: menu đường dẫn nói việc web làm, ở đủ các ngôn ngữ; chữ khác của Prism giữ nguyên", words);

// 4. Bảng riêng.
const req = createRequire(path.join(TREE, "package.json"));
const keysOf = (o) => Object.keys(o).join();
ok(keysOf(req("./src/runtime/i18n-vi-locale.js")) === keysOf(req("./src/runtime/i18n-tr-locale.js")),
  "src/runtime/i18n-vi-locale.js đủ khóa như bảng tr");
const imp = (f) => import(pathToFileURL(path.join(TREE, f)).href);
const wvi = (await imp("vendor/omni-viewer/workbench-i18n-vi.mjs")).WORKBENCH_I18N_VI;
const wtr = (await imp("vendor/omni-viewer/workbench-i18n-tr.mjs")).WORKBENCH_I18N_TR;
ok(keysOf(wvi) === keysOf(wtr) && Object.values(wvi).every((s) => s.trim()),
  "workbench-i18n-vi.mjs đủ khóa như bảng tr");
const g = await imp("vendor/sidebar-studio/greetings-vi.mjs");
const sm = await imp("vendor/sidebar-studio/state-machine.mjs");
const before = shapeIssues.length;
sameShape(sm.GREETING_POOLS.en, g.VI_GREETING_POOL, "greetings.vi");
sameShape(sm.HERO_GREETING_POOLS.en, g.VI_HERO_GREETING_POOL, "hero.vi");
ok(shapeIssues.length === before && sm.GREETING_POOLS.vi === g.VI_GREETING_POOL,
  "lời chào Sidebar Studio tiếng Việt cùng hình dạng với en và được dùng", shapeIssues.slice(before));
const sb = JSON.parse(fs.readFileSync(path.join(TREE, "vendor/sidebar-studio/sidebar-i18n.json"), "utf8"));
const sbU = JSON.parse(fs.readFileSync(path.join(UP, "vendor/sidebar-studio/sidebar-i18n.json"), "utf8"));
ok(keysOf(sb.vi) === keysOf(sb.en) && !/[一-鿿]/.test(JSON.stringify(sb.vi)),
  `sidebar-i18n.json: khối vi đủ ${Object.keys(sb.en).length} khóa như en, không lẫn chữ Hán`);
ok(OLD.every((l) => JSON.stringify(sb[l]) === JSON.stringify(sbU[l])), "sidebar-i18n.json: chín khối cũ giữ nguyên");
ok(ADDED.every((f) => fs.existsSync(path.join(TREE, f))), "có đủ ba tệp bảng tiếng Việt mới");

console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
