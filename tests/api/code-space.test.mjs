// SPDX-License-Identifier: GPL-3.0-only
// Tệp của Obsidian Prism trong public/code-space/prism/ phải giữ nguyên từng byte như bản gốc (GPL-3.0: không sửa mà
// không ghi chú, README nói các tệp không bị sửa), đủ ba tệp pháp lý, và không có phần nào của Prism mà Synchro không
// được mang theo (bộ cài, bộ chèn vào ứng dụng khác, tiến trình nền, công cụ). Ngoại lệ là gói tiếng Việt chủ sở hữu
// duyệt: tệp nào có chèn tiếng Việt thì trùng byte với chính tệp đó ở cây máy chủ (vendor/obsidian-prism), nơi
// tests/api/code-prism-vendor.test.mjs kiểm nó = upstream + đúng phần tiếng Việt.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x).slice(0, 600));
};

const ROOT = "public/code-space/prism";
const walk = (d) => fs.readdirSync(d, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk(ROOT).map((f) => path.relative(ROOT, f).split(path.sep).join("/")).sort();
const manifest = new Map(fs.readFileSync("public/code-space/PRISM.sha256", "utf8").trim().split("\n").map((l) => {
  const [hash, ...rest] = l.trim().split(/\s+/);
  return [rest.join(" ").replace(/^\*/, "").replace(/^\.\//, ""), hash];
}));

const sha = (f) => createHash("sha256").update(fs.readFileSync(path.join(ROOT, f))).digest("hex");
const changed = files.filter((f) => manifest.has(f) && manifest.get(f) !== sha(f));
ok(!changed.length, "mọi tệp của Prism giữ nguyên từng byte như bản gốc", changed);
const unlisted = files.filter((f) => !manifest.has(f));
ok(!unlisted.length, "không có tệp nào trong prism/ mà danh sách mã băm không biết", unlisted);
const missing = [...manifest.keys()].filter((f) => !files.includes(f));
ok(!missing.length, "danh sách mã băm không nhắc tệp đã mất", missing);

for (const f of ["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md"]) ok(files.includes(f), `có tệp pháp lý ${f}`);
const NOTE = "// Modified by Synchro on 2026-12-12: added Vietnamese (vi) translations";
const viFiles = files.filter((f) => f === "NOTICE" || fs.readFileSync(path.join(ROOT, f), "latin1").startsWith(NOTE));
const viOff = viFiles.filter((f) => !fs.readFileSync(path.join(ROOT, f))
  .equals(fs.readFileSync(path.join("vendor/obsidian-prism", f))));
ok(!viOff.length, `${viFiles.length} tệp có tiếng Việt trùng byte với cây máy chủ`, viOff);
const readme = fs.readFileSync("public/code-space/README.md", "utf8");
ok(readme.includes("f7568cea57672d0d51dcee96d4f2e52b4a87601e"), "README ghi đúng commit gốc của Prism");

const BANNED = [/^installer\//, /(^|\/)cdp\.js$/, /(^|\/)inject\.js$/, /(^|\/)remove\.js$/, /^tools\//, /^scripts\//,
  /^sidecars\//, /^src\/(daemon|cdp|compiler)\//, /^workbench\//];
const banned = files.filter((f) => BANNED.some((r) => r.test(f)));
ok(!banned.length, "không mang theo bộ cài, bộ chèn, tiến trình nền hay công cụ của Prism", banned);

console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
