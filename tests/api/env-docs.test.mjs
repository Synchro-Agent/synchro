// docs/bien-moi-truong.md kể đủ mọi biến môi trường mà máy chủ web đọc và không kể biến đã bỏ: thêm một biến mà không
// ghi ý nghĩa thì người vận hành không có chỗ nào để tra. Đây là danh mục nên đọc mã nguồn, không cần máy chủ.
import fs from "node:fs";
import path from "node:path";

const DOC = "docs/bien-moi-truong.md";
// Do hệ điều hành, Node hay Next đặt, không phải cấu hình của Synchro.
const SYSTEM = new Set(["PATH", "HOME", "LANG", "TZ", "NODE_ENV", "NEXT_RUNTIME"]);

function* files(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) yield* files(path.join(dir, e.name));
    else if (/\.(tsx?|mjs|cjs)$/.test(e.name)) yield path.join(dir, e.name);
  }
}
const root = fs.readdirSync(".").filter((f) => /^(instrumentation.*|next\.config|middleware)\.(ts|mjs)$/.test(f));
const used = new Map();
// Đọc thẳng process.env.TÊN, env.SYNCHRO_TÊN (hàm nhận env làm tham số), và các hàm đọc số / cờ theo tên.
const READ = /process\.env\.([A-Z][A-Z0-9_]+)|\benv\.(SYNCHRO_[A-Z0-9_]+)|\b(?:env|num|envMs|envMin|envNum|devFlag)\(\s*"([A-Z][A-Z0-9_]+)"/g;
for (const f of [...root, ...["app", "server", "ui", "shared"].flatMap((d) => [...files(d)])]) {
  for (const m of fs.readFileSync(f, "utf8").matchAll(READ)) used.set(m[1] ?? m[2] ?? m[3], f);
}
const src = ["app", "server"].flatMap((d) => [...files(d)]).map((f) => fs.readFileSync(f, "utf8")).join("\n");
const rows = fs.readFileSync(DOC, "utf8").split("\n").filter((l) => /^\| `/.test(l));
const listed = rows.flatMap((l) => [...l.split("|")[1].matchAll(/`([A-Z][A-Z0-9_]+)`/g)].map((m) => m[1]));
const doc = new Set(listed);

const missing = [...used].filter(([k]) => !doc.has(k) && !SYSTEM.has(k)).map(([k, f]) => `${k} (${f})`);
// Vài khóa đọc theo tên lấy từ bảng (server/providers.ts ENV_KEY): chỉ cần tên còn xuất hiện trong mã.
const stale = [...doc].filter((k) => !used.has(k) && !src.includes(`"${k}"`));
const twice = listed.filter((k, i) => listed.indexOf(k) !== i);
const empty = rows.filter((l) => l.split("|").slice(1, 4).some((c) => !c.trim()));

let fail = 0;
for (const [name, bad] of [
  ["mọi biến máy chủ đọc đều có trong bảng", missing],
  ["không còn biến đã bỏ", stale],
  ["mỗi biến một dòng", twice],
  ["dòng nào cũng có mặc định và ý nghĩa", empty],
]) {
  if (bad.length) fail++;
  console.log(bad.length ? "  ✗" : "  ✓", name, bad.join("; "));
}
console.log(`\n${4 - fail} đạt, ${fail} lỗi (${used.size} biến)`);
process.exit(fail ? 1 : 0);
