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
import { exec, sdir, wsConfigured } from "./workspace";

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
