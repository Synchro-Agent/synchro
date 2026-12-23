// Ranh giới giữa phần GPL-3.0 của Levitate và mã đóng của Synchro, và bản xuất cho repo công khai:
// - Mã đóng không nhập tệp GPL nào (import, export from, import(), require(), kiểu, @import của CSS).
// - Hai cây chép từ Obsidian Prism đúng từng byte theo PRISM.sha256, không thừa không thiếu.
// - tools/export-levitate.mjs: chưa có người giữ bản quyền thì dừng; tệp đóng, bí mật, thông tin riêng, tên kế hoạch
//   lọt vào thì dừng và không in bí mật ra; cùng commit thì ra cùng từng byte; không ghi vào thư mục đã có tệp.
// Bản xuất đọc từ một commit, nên bài này gói cây đang có thành commit trong kho đối tượng TẠM (không đụng kho thật).
// Chạy: node tests/api/levitate-boundary.test.mjs
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildExport } from "../../tools/export-levitate.mjs";
import { importsOf, resolveIn } from "../../tools/levitate/imports.mjs";
import { GPL_PATHS, MANIFESTS, isGpl } from "../../tools/levitate/scope.mjs";
import { loadTs } from "../lib/ts.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
process.chdir(ROOT);
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 1200));
};
const git = (args, o = {}) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 << 20, ...o }).trim();
const list = git(["-c", "core.quotepath=off", "ls-files", "--cached", "--others", "--exclude-standard"]).split("\n")
  .filter((f) => fs.existsSync(f));
const known = new Set(list), has = (f) => known.has(f);

console.log("— Mã đóng không nhập phần GPL —");
/** Bài thử và công cụ của nhà phát triển không nằm trong sản phẩm giao cho người dùng. */
const SHIPPED = (f) => /\.(tsx?|[mc]?js|css)$/.test(f) && !/^(tests|tools|public|vendor|catalog)\//.test(f)
  && !/(^|\/)test\//.test(f);
const crossing = (file, src) => importsOf(file, src).map((i) => resolveIn(file, i.spec, has))
  .filter((to) => to && isGpl(to)).map((to) => `${file} → ${to}`);
const closed = list.filter((f) => SHIPPED(f) && !isGpl(f));
ok(closed.length > 500, `soát ${closed.length} tệp đóng`);
const bad = closed.flatMap((f) => crossing(f, fs.readFileSync(f, "utf8")));
ok(!bad.length, "không tệp đóng nào nhập tệp GPL (đưa phần dùng chung ra một tệp trung lập, như shared/spacename.ts)",
  bad);
const FORMS = ['import { x } from "./codespace/name";', 'export * from "./codespace/name";',
  'const x = await import("./codespace/name");', 'const x = require("./codespace/name");',
  'type X = import("./codespace/name").X;', 'import { x } from "@/ui/codespace/name";',
  'import "./codespace/desk/macsteps.css";', 'import { prismId } from "../shared/prismid";'];
const missed = FORMS.filter((s) => crossing("ui/thu.tsx", s).length !== 1);
ok(!missed.length, `nhận ra cả ${FORMS.length} cách nhập`, missed);
ok(crossing("app/_shell/thu.css", '@import "../../public/code-space/adapter/structure.css";').length === 1,
  "nhận ra @import của CSS");
ok(!crossing("ui/thu.tsx", '// import "./codespace/name"\nconst s = "./codespace/name";').length,
  "ghi chú và chuỗi thường không bị tính là nhập");

console.log("— PRISM.sha256 —");
for (const [man, dir] of MANIFESTS) {
  const want = new Map(fs.readFileSync(man, "utf8").trim().split("\n").map((l) => [l.slice(66), l.slice(0, 64)]));
  const real = list.filter((f) => f.startsWith(dir + "/")).map((f) => f.slice(dir.length + 1));
  const diff = [...want].filter(([f, h]) => !fs.existsSync(path.join(dir, f))
    || createHash("sha256").update(fs.readFileSync(path.join(dir, f))).digest("hex") !== h).map(([f]) => f);
  ok(want.size > 0 && !diff.length, `${dir}: ${want.size} tệp đúng mã băm`, diff);
  ok(!real.filter((f) => !want.has(f)).length, `${dir}: không có tệp ngoài danh sách`, real.filter((f) => !want.has(f)));
}

console.log("— Bản xuất —");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "levitate-export-"));
const objects = path.resolve(git(["rev-parse", "--git-path", "objects"]));
fs.mkdirSync(path.join(tmp, "objects"));
Object.assign(process.env, { GIT_OBJECT_DIRECTORY: path.join(tmp, "objects"),
  GIT_ALTERNATE_OBJECT_DIRECTORIES: objects, GIT_INDEX_FILE: path.join(tmp, "index"),
  GIT_AUTHOR_NAME: "Bài thử", GIT_AUTHOR_EMAIL: "noreply@example.com", GIT_AUTHOR_DATE: "2026-01-02T03:04:05Z",
  GIT_COMMITTER_NAME: "Bài thử", GIT_COMMITTER_EMAIL: "noreply@example.com",
  GIT_COMMITTER_DATE: "2026-01-02T03:04:05Z" });
const HOLDER = "Người giữ bản quyền (bài thử)";
git(["read-tree", "HEAD"]);
git(["add", "-A", "--", ...GPL_PATHS.map(([p]) => p), "tools/levitate", "shared/spacename.ts"]);
const base = git(["write-tree"]);
/** Commit của cây đang có, cộng các tệp thêm vào: { đường dẫn: nội dung } hoặc { đường dẫn: [mode, nội dung] }. */
const commitOf = (extra = {}) => {
  git(["read-tree", base]);
  for (const [f, v] of Object.entries(extra)) {
    const [mode, body] = Array.isArray(v) ? v : ["100644", v];
    const id = git(["hash-object", "-w", "--stdin"], { input: body });
    git(["update-index", "--add", "--cacheinfo", `${mode},${id},${f}`]);
  }
  return git(["commit-tree", git(["write-tree"]), "-m", "thử"]);
};
try {
  const ref = commitOf(), one = buildExport({ ref, holder: HOLDER });
  ok(!one.problems.length, "cây hiện tại xuất được, không vấn đề nào", one.problems);
  const wrong = [...one.files.keys()].filter((f) => known.has(f) && !isGpl(f)
    && one.files.get(f).equals(fs.readFileSync(f)));
  ok(!wrong.length, "không tệp đóng nào trong bản xuất", wrong);
  const need = ["LICENSE", "NOTICE", "README.md", "THIRD_PARTY_NOTICES.md", "PRISM.sha256", "HOST_INTERFACES.md",
    "SOURCE.json", "package.json", ".gitignore"].filter((f) => !one.files.get(f)?.length);
  ok(!need.length, "có đủ giấy phép, ghi công, README và mã băm", need);
  ok(one.files.get("NOTICE").toString().includes(HOLDER), "NOTICE ghi người giữ bản quyền");
  const { CODE_SPACE_SOURCE } = (await loadTs(["shared/spacename"]))["shared/spacename"];
  ok(JSON.parse(one.files.get("package.json")).repository.url === `git+${CODE_SPACE_SOURCE}.git`,
    "package.json trỏ về đúng địa chỉ mà link trong Cài đặt mở");
  const two = buildExport({ ref, holder: HOLDER });
  ok(two.files.size === one.files.size && [...one.files].every(([f, b]) => two.files.get(f)?.equals(b)),
    `chạy lại ra đúng cùng ${one.files.size} tệp, từng byte`);

  const none = buildExport({ ref, holder: "" });
  ok(none.problems.length === 1 && /COPYRIGHT_HOLDER/.test(none.problems[0]),
    "chưa có người giữ bản quyền thì dừng, nói rõ điền ở đâu", none.problems);

  const HEAD = "// SPDX-License-Identifier: GPL-3.0-only\n";
  const key = "sk-" + "a1B2".repeat(8), closedCode = fs.readFileSync("ui/spacename.ts", "utf8");
  const mail = ["ai.do", "vidu.example.com"].join("@");
  const cases = [
    ["tệp đóng đặt vào thư mục GPL", { "ui/codespace/thu.ts": "export const a = 1;\n" }, /thiếu dòng SPDX.*thu\.ts/],
    ["bản sao của một tệp đóng", { "ui/codespace/thu.ts": closedCode }, /trùng từng byte với tệp đóng ui\/spacename/],
    ["khóa bí mật", { "ui/codespace/thu.ts": `${HEAD}const k = "${key}";\n` }, /giống khóa bí mật: .*thu\.ts:2/],
    ["thư mục máy cá nhân", { "ui/codespace/thu.ts": `${HEAD}// /Users/${"ai"}/du-an\n` }, /đường dẫn nội bộ/],
    ["tên kế hoạch", { "server/prismthu.ts": `${HEAD}// theo Blueprint A3\n` }, /tên kế hoạch nội bộ/],
    ["địa chỉ thư", { "app/code/thu.ts": `${HEAD}// hỏi ${mail}\n` }, /địa chỉ thư/],
    ["địa chỉ máy chủ", { "app/code/thu.ts": `${HEAD}// http://203.0.114.9/x\n` }, /địa chỉ máy chủ/],
    ["loại tệp lạ", { "ui/codespace/ghi.sqlite": "x" }, /loại tệp lạ/],
    ["liên kết mềm", { "ui/codespace/thu.ts": ["120000", "../../server/config.ts"] }, /không phải tệp thường/],
    ["tệp Prism bị sửa", { "vendor/obsidian-prism/LICENSE": "khác\n" }, /khác mã băm.*LICENSE/],
    ["tệp thêm vào cây Prism", { "vendor/obsidian-prism/them.js": "1\n" }, /không có trong vendor\/PRISM.sha256/],
    ["README công khai có tên kế hoạch", { "tools/levitate/public/README.md": "PROGRESS.md\n" }, /tên kế hoạch/],
  ];
  for (const [name, extra, re] of cases) {
    const { problems } = buildExport({ ref: commitOf(extra), holder: HOLDER });
    ok(problems.some((p) => re.test(p)) && !problems.some((p) => p.includes(key)), `dừng khi có ${name}`, problems);
  }

  const run = (dir) => spawnSync(process.execPath, ["tools/export-levitate.mjs", dir, "--ref", commitOf({
    "ui/codespace/thu.ts": "export const a = 1;\n" })], { encoding: "utf8" });
  const full = path.join(tmp, "co-tep"), empty = path.join(tmp, "trong");
  fs.mkdirSync(full);
  fs.writeFileSync(path.join(full, "a"), "của người khác");
  const r1 = run(full);
  ok(r1.status === 2 && fs.readdirSync(full).join() === "a", "thư mục đã có tệp: không ghi, không xóa", r1.stderr);
  const r2 = run(empty);
  ok(r2.status === 1 && /thiếu dòng SPDX/.test(r2.stderr) && !fs.existsSync(empty),
    "có vấn đề thì thoát 1 và không ghi tệp nào", r2.stderr);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
