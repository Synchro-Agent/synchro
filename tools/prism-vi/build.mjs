// SPDX-License-Identifier: GPL-3.0-only
// Dựng bản Obsidian Prism có tiếng Việt từ bản clone upstream: mỗi tệp = upstream + đúng phần chèn tiếng Việt (bản dịch
// ở data/*.json và data/sidebar-vi.txt, chỗ chèn ở wiring.mjs) + một dòng ghi chú thay đổi ở đầu tệp mã (GPL-3.0 mục
// 5a). Ba tệp bảng mới (ADDED) viết tay, cùng bố cục với bảng tiếng Thổ Nhĩ Kỳ tương ứng. NOTICE thêm mục liệt kê.
// Chạy: node tools/prism-vi/build.mjs           so cây vendored với kết quả dựng (thoát 1 nếu khác)
//       node tools/prism-vi/build.mjs --write   ghi vào vendor/obsidian-prism và NOTICE ở public/code-space/prism
// PRISM_UPSTREAM mặc định ../../refs/obsidian-prism (bản clone ở commit trong vendor/README.md).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "./ast.mjs";
import { applyInsertions, applyUnits } from "./apply.mjs";
import { wiring } from "./wiring.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const NOTE = "Modified by Synchro on 2026-12-12: added Vietnamese (vi) translations "
  + "(GPL-3.0 section 5a; see NOTICE).";
export const ADDED = ["src/runtime/i18n-vi-locale.js", "vendor/omni-viewer/workbench-i18n-vi.mjs",
  "vendor/sidebar-studio/greetings-vi.mjs"];
const isJs = (f) => /\.(c|m)?js$/.test(f);

function noticeSection(modified) {
  const list = (a) => a.map((f) => `  - ${f}`).join("\n");
  return `
================================================================================
4. MODIFICATIONS IN THIS COPY (Synchro, GPL-3.0 Section 5(a))
================================================================================

On 2026-12-12 Synchro added Vietnamese (vi) as a tenth interface language. The
change only inserts Vietnamese translations and the lines that register the
"vi" locale next to the existing ones; no upstream text, layout, default or
behaviour was removed or rewritten. Each modified source file begins with a
line saying so (JSON files cannot carry comments and are listed here only).

Modified files:
${list(modified)}

Added files (Vietnamese tables laid out like the matching Turkish ones):
${list(ADDED)}
`;
}

/** Kết quả dựng: Map(tệp → nội dung mới) và danh sách vấn đề (bản dịch thiếu, giữ chỗ lệch, mốc không thấy…). */
export function buildAll(UP) {
  const problems = [], out = new Map();
  const W = wiring(UP);
  const data = Object.fromEntries(fs.readdirSync(path.join(HERE, "data")).filter((f) => f.endsWith(".json"))
    .map((f) => [f.slice(0, -5).replace(/__/g, "/"), JSON.parse(fs.readFileSync(path.join(HERE, "data", f), "utf8"))]));
  for (const file of [...new Set([...Object.keys(data), ...Object.keys(W)])].sort()) {
    const src = fs.readFileSync(path.join(UP, file), "utf8");
    const ins = isJs(file) ? applyUnits(src, file, { ...(data[file] || {}) }, problems) : [];
    for (const w of W[file] || []) {
      if (w.pos !== undefined) { ins.push([w.pos, w.text]); continue; }
      let at = -1, n = 0;
      for (let i = src.indexOf(w.after); i >= 0; i = src.indexOf(w.after, i + 1)) {
        n++;
        if (n === (w.nth ?? 1)) at = i;
      }
      if (at < 0 || (n !== 1 && !w.nth)) {
        problems.push(`${file}: mốc gặp ${n} lần: ${w.after.slice(0, 80)}`);
        continue;
      }
      ins.push([at + w.after.length, w.text]);
    }
    if (!ins.length) continue;
    if (isJs(file)) ins.push([src.startsWith("#!") ? src.indexOf("\n") + 1 : 0, `// ${NOTE}\n`]);
    const text = applyInsertions(src, ins);
    try { if (isJs(file)) parse(text); else JSON.parse(text); }
    catch (e) { problems.push(`${file}: không đọc được sau khi chèn: ${e.message}`); }
    out.set(file, text);
  }
  const notice = fs.readFileSync(path.join(UP, "NOTICE"), "utf8");
  out.set("NOTICE", notice + noticeSection([...out.keys()]));
  return { out, problems };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const UP = path.resolve(process.env.PRISM_UPSTREAM ?? "../../refs/obsidian-prism");
  const trees = [path.resolve("vendor/obsidian-prism"), path.resolve("public/code-space/prism")];
  const { out, problems } = buildAll(UP);
  for (const p of problems) console.log("VẤN ĐỀ", p);
  const write = process.argv.includes("--write");
  let diff = 0;
  for (const [file, text] of out) {
    for (const [i, tree] of trees.entries()) {
      const dst = path.join(tree, file);
      if (i > 0 && !fs.existsSync(dst)) continue; // phía trang chỉ có NOTICE trong số các tệp này
      const same = fs.existsSync(dst) && fs.readFileSync(dst, "utf8") === text;
      if (same) continue;
      if (write) fs.writeFileSync(dst, text);
      else { diff++; console.log("khác bản dựng:", path.relative(process.cwd(), dst)); }
    }
  }
  console.log(`${out.size} tệp có tiếng Việt chèn thêm${write ? ", đã ghi" : diff ? `, ${diff} tệp khác` : ", khớp"}`);
  process.exit(problems.length || diff ? 1 : 0);
}
