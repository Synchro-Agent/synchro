// SPDX-License-Identifier: GPL-3.0-only
// Phần của daemon Prism chạy trong máy của người dùng. Trên PC, daemon đọc tệp của người dùng ngay trên máy đó; ở
// Synchro, tệp nằm trong container workspace của người dùng (mỗi phiên một thư mục /home/user/work/s<id>), còn daemon
// chạy trên máy chủ. Nên với việc cần tệp (diff trong lượt), máy chủ chạy CHÍNH mã upstream của cây vendored bên trong
// container, như daemon trên PC chạy nó trên máy của người dùng:
//   - các tệp upstream mà inline-diff-service.mjs cần (INLINE_DIFF_FILES) được chép nguyên văn vào
//     ~/.synchro/prism/<mã băm>/ của container, cùng đường dẫn tương đối như trong cây (tệp dữ liệu mà chúng đọc theo
//     import.meta.url nằm đúng chỗ), một lần cho mỗi phiên bản;
//   - mỗi lần đọc chạy `node` một lần trong thư mục phiên của tab gọi: nạp inline-diff-service.mjs từ đó, gọi
//     readSafeInlineDiff(uri, opts) với đúng uri và tùy chọn daemon nhận từ trang, in kết quả JSON.
// Git, os.tmpdir(), quy tắc đường dẫn nhạy cảm… đều là của container. Khác PC: bộ nhớ đệm và hàng đợi của dịch vụ
// sống trong tiến trình của một lần đọc (bộ nhớ đệm của trang vẫn như upstream).
import "server-only";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { exec, sdir, WORK, wsConfigured } from "./workspace";

// inline-diff-service.mjs, các mô-đun nó nạp (inline-diff-filter → omni-server; fs-atomic → utils/fs-atomic.cjs →
// utils/fs-safe.cjs) và tệp chúng đọc (quy tắc đường dẫn nhạy cảm; package.json cho số phiên bản của omni-server).
// tests/prism-host/inline-diff-service.mjs chạy dịch vụ trong một thư mục chỉ có đúng các tệp này.
export const INLINE_DIFF_FILES = ["src/daemon/inline-diff-service.mjs", "src/daemon/inline-diff-filter.mjs",
  "src/daemon/fs-atomic.mjs", "src/utils/fs-atomic.cjs", "src/utils/fs-safe.cjs", "vendor/omni-viewer/omni-server.mjs",
  "sidecars/daemon/sensitive-path-rules.json", "package.json"];
const SERVICE = "src/daemon/inline-diff-service.mjs";
const DONE = ".synchro-complete";
const MISSING = 3;
// Kết quả của dịch vụ có trần số dòng (tối đa 1.200 dòng, mỗi dòng 240 ký tự); quá trần này là kết quả lạ.
const MAX_OUT = 2 * 1024 * 1024;

// Chạy trong container. argv: mã băm, uri, tùy chọn (JSON). Thiếu bộ tệp thì thoát MISSING để máy chủ chép vào.
const RUNNER = `import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { pathToFileURL } from "node:url";
const [h, uri, o] = process.argv.slice(1);
const dir = path.join(os.homedir(), ".synchro", "prism", h);
if (!fs.existsSync(path.join(dir, ${JSON.stringify(DONE)}))) process.exit(${MISSING});
const m = await import(pathToFileURL(path.join(dir, ${JSON.stringify(SERVICE)})).href);
process.stdout.write(JSON.stringify(await m.readSafeInlineDiff(uri, JSON.parse(o))));`;
// Chép bộ tệp (stdin: {tên tương đối: base64}) vào thư mục tạm rồi đổi tên, để lần chạy song song không thấy bộ dở.
const WRITER = `const fs = require("fs"), os = require("os"), path = require("path");
const h = process.argv[1], root = path.join(os.homedir(), ".synchro", "prism"), dir = path.join(root, h);
let b = ""; process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => (b += c)).on("end", () => {
  if (fs.existsSync(path.join(dir, ${JSON.stringify(DONE)}))) return;
  const tmp = dir + ".tmp-" + process.pid;
  for (const [rel, b64] of Object.entries(JSON.parse(b))) {
    const f = path.join(tmp, rel);
    if (!f.startsWith(tmp + path.sep)) throw new Error("tên tệp lạ: " + rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, Buffer.from(b64, "base64"));
  }
  fs.writeFileSync(path.join(tmp, ${JSON.stringify(DONE)}), "");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.renameSync(tmp, dir);
});`;

type Bundle = { hash: string; files: Record<string, string> };
const bundles = new Map<string, Bundle>();
/** Bộ tệp của cây vendored (đọc một lần cho mỗi cây) và mã băm nội dung làm tên thư mục trong container. */
function bundleOf(tree: string): Bundle {
  let b = bundles.get(tree);
  if (b) return b;
  const h = createHash("sha256"), files: Record<string, string> = {};
  for (const rel of INLINE_DIFF_FILES) {
    const buf = fs.readFileSync(path.join(tree, rel));
    h.update(rel).update("\0").update(buf).update("\0");
    files[rel] = buf.toString("base64");
  }
  b = { hash: "inline-diff-" + h.digest("hex").slice(0, 16), files };
  bundles.set(tree, b);
  return b;
}

const tail = (s: string) => s.trim().split("\n").slice(-3).join(" ").slice(0, 300);

/**
 * readSafeInlineDiff của upstream chạy trong máy của người dùng, ở thư mục của phiên `session` (phiên đang mở trong
 * tab gọi binding). Trả nguyên kết quả của upstream; lỗi của việc chạy (workspace tắt, node hỏng…) thì ném, để bộ xử
 * lý binding của upstream trả `internal_error` như với mọi lỗi của bộ đọc.
 */
export async function readInlineDiffInWorkspace(uid: string, session: number | null, tree: string, uri: string,
  opts: Record<string, unknown>): Promise<unknown> {
  if (!wsConfigured()) throw new Error("máy chủ chưa bật workspace");
  if (session === null) throw new Error("tab chưa mở phiên nào");
  const d = sdir(session), b = bundleOf(tree);
  const argv = ["node", "--input-type=module", "-e", RUNNER, b.hash, uri, JSON.stringify(opts)];
  let r = await exec(uid, d, { argv, timeout: 20 });
  if (r.code === MISSING) {
    const w = await exec(uid, d, { argv: ["node", "-e", WRITER, b.hash], stdin: JSON.stringify(b.files), timeout: 60 });
    if (w.code) throw new Error(`không chép được mã diff của Prism vào workspace: ${tail(w.err || w.out)}`);
    r = await exec(uid, d, { argv, timeout: 20 });
  }
  if (r.code) throw new Error(`đọc diff trong workspace hỏng (mã ${r.code}): ${tail(r.err || r.out)}`);
  if (r.out.length > MAX_OUT) throw new Error(`kết quả diff quá lớn (${r.out.length} ký tự)`);
  const v: unknown = JSON.parse(r.out);
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("kết quả diff không phải đối tượng");
  return v;
}

// ── Cổng xem tệp Omni ────────────────────────────────────────────────────────────────────────────────────────────
// omni-server.mjs của upstream chạy trong daemon trên máy chủ; mỗi lần nó mở tệp (server/prismomnifs.mjs) là một lệnh
// nhỏ trong container. Trên PC nó đọc được mọi tệp của người dùng; ở đây chỉ thư mục của phiên đang mở: đường dẫn
// phải nằm trong /home/user/work/s<phiên>, và tên thật của tệp (sau liên kết mềm) cũng phải còn nằm trong thư mục đó.

// argv: đường dẫn tương đối. In {rel, size, mtimeMs, file, dir} hoặc {code}.
const LOOK = `const fs = require("fs"), path = require("path");
let o;
try {
  const root = fs.realpathSync("."), real = fs.realpathSync(process.argv[1]), rel = path.relative(root, real);
  if (rel === ".." || rel.startsWith("../") || path.isAbsolute(rel)) o = { code: "EACCES" };
  else {
    const s = fs.statSync(real);
    o = { rel, size: s.size, mtimeMs: s.mtimeMs, file: s.isFile(), dir: s.isDirectory() };
  }
} catch (e) { o = { code: e.code || "EIO" }; }
process.stdout.write(JSON.stringify(o));`;
// argv: đường dẫn tương đối, vị trí, số byte. Kiểm lại tên thật ngay trước khi mở; không đọc tệp không thường (ống,
// thiết bị) vì lần đọc sẽ treo. In {data: base64} hoặc {code}.
const READ = `const fs = require("fs"), path = require("path");
let o;
try {
  const root = fs.realpathSync("."), real = fs.realpathSync(process.argv[1]), rel = path.relative(root, real);
  if (!rel || rel === ".." || rel.startsWith("../") || path.isAbsolute(rel)) o = { code: "EACCES" };
  else {
    const fd = fs.openSync(real, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    if (!fs.fstatSync(fd).isFile()) o = { code: "EINVAL" };
    else {
      const b = Buffer.alloc(Number(process.argv[3]));
      let n = 0, k = 1;
      while (n < b.length && k > 0) { k = fs.readSync(fd, b, n, b.length - n, Number(process.argv[2]) + n); n += k; }
      o = { data: b.subarray(0, n).toString("base64") };
    }
  }
} catch (e) { o = { code: e.code || "EIO" }; }
process.stdout.write(JSON.stringify(o));`;
const READ_MAX = 1_400_000;

/** Tách đường dẫn tuyệt đối thành phiên và phần tương đối; null nếu không nằm trong thư mục làm việc nào. */
export function inWork(p: string): { session: number; rel: string } | null {
  if (p.includes("\0") || path.posix.normalize(p) !== p) return null;
  const m = /^\/home\/user\/work\/s(\d{1,16})(?:\/([\s\S]*))?$/.exec(p);
  return m ? { session: Number(m[1]), rel: m[2] || "." } : null;
}

/** Gốc của đường dẫn tương đối trong tab: thư mục của phiên đang mở; chưa có phiên thì nơi chứa các phiên, để đường
 *  dẫn không bao giờ rơi vào thư mục của máy chủ. */
export const omniRoot = (session: number | null) => (session === null ? WORK : path.posix.join(WORK, sdir(session)));

/** Một lần hỏi (omni-look) hay đọc (omni-read) của Omni, chỉ trong các phiên `sessions`. Từ chối là một mã lỗi như của
 *  hệ điều hành, để omni-server.mjs trả đúng câu "không có tệp" của nó; workspace hỏng thì ném. */
export async function omniTarget(uid: string, sessions: number[], op: "omni-look" | "omni-read",
  a: Record<string, unknown>): Promise<unknown> {
  const at = typeof a.path === "string" ? inWork(a.path) : null;
  if (!at || !sessions.includes(at.session)) return { code: "ENOENT" };
  if (!wsConfigured()) throw new Error("máy chủ chưa bật workspace");
  const d = sdir(at.session);
  const argv = ["node", "-e", op === "omni-look" ? LOOK : READ, "--", at.rel];
  if (op === "omni-read") {
    const start = Number(a.start), length = Number(a.length);
    const good = Number.isSafeInteger(start) && start >= 0 && Number.isSafeInteger(length) && length > 0;
    if (!good) return { code: "EINVAL" };
    argv.push(String(start), String(Math.min(length, READ_MAX)));
  }
  const r = await exec(uid, d, { argv, timeout: 20 });
  if (r.code) throw new Error(`đọc tệp trong workspace hỏng (mã ${r.code}): ${tail(r.err || r.out)}`);
  const v = JSON.parse(r.out) as Record<string, unknown>;
  if (op === "omni-look" && typeof v.rel === "string") v.real = path.posix.join(WORK, d, v.rel);
  return v;
}
