// Bản chụp thư mục của phiên Levitate trước và sau mỗi lượt, chỉ để xem: lượt này đổi tệp nào, đổi thế nào, tệp trước
// đó ra sao. Không dựa vào git của dự án: thư mục chưa phải repo vẫn xem được, và model commit giữa lượt không làm mất
// phần cần xem. Bản chụp nằm trong một kho git riêng ở $HOME/.synchro/snap/<phiên> của workspace, ngoài thư mục dự án.
// Phiên mở thư mục trên máy Mac không đi qua đây: app có bản chụp riêng (desktop/src/code/changes.ts).
import "server-only";
import { gunzipSync } from "node:zlib";
import { AuthError } from "./authstore";
import type { Gate } from "./agentgate";
import { isBrowserTool } from "./browsertools";
import type { FileChange, FilePatch } from "../shared/types/code";
import { cleanPath, exec, sdir } from "./workspace";

export type SnapSide = "before" | "after";
export type SnapFile = { content: string; size: number } | { binary: true; size: number; base64?: string }
  | { gone: true };
/** Vì sao một lượt không có bản chụp: quá lớn để chụp, hay đã quá cũ / có từ trước khi Synchro chụp. */
export type SnapMiss = "big" | "none";
/** Phiên so từ bản chụp đầu tiên tới bây giờ, thay cho một lượt. */
export const WHOLE = 0;

const LIMITS = {
  files: 40_000, file: 20 * 1048576, total: 200 * 1048576, turns: 40, lines: 4000, width: 2000, days: 60,
};
const MISS: Record<SnapMiss, string> = {
  big: "Thư mục của phiên quá lớn nên Levitate không chụp lại thay đổi của từng lượt.",
  none: "Levitate không còn bản chụp của lượt này.",
};

// Chạy trong workspace bằng node -e: <việc> <giới hạn JSON> [tham số]. Trả một dòng JSON.
const SNAP_JS = String.raw`
const fs = require("fs"), path = require("path"), cp = require("child_process");
const zlib = require("zlib"), crypto = require("crypto");
const [op, lim, node, file, side] = process.argv.slice(1);
const L = JSON.parse(lim), root = process.cwd();
const top = path.join(process.env.HOME, ".synchro", "snap"), dir = path.join(top, path.basename(root));
const SKIP = ["node_modules/", ".next/", ".venv/", "venv/", "__pycache__/", ".cache/", ".turbo/", ".DS_Store",
  ".synchro/"];
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
const base = { ...clean, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
const env = { ...base, GIT_DIR: dir, GIT_WORK_TREE: root, GIT_LITERAL_PATHSPECS: "1", GIT_OPTIONAL_LOCKS: "0" };
const run = (args, o) => cp.spawnSync("git", args, { cwd: root, env, maxBuffer: 1 << 28, ...o });
const git = (args, o) => {
  const r = run(args, o);
  if (r.status !== 0) throw new Error("git " + args[0] + ": " + String(r.stderr || r.error || "").trim().slice(0, 300));
  return r.stdout;
};
const done = (o) => { process.stdout.write(JSON.stringify(o)); process.exit(0); };
const ref = (r) => {
  const x = run(["rev-parse", "-q", "--verify", r]);
  return x.status ? null : String(x.stdout).trim();
};
const skipFile = (n) => path.join(dir, "skip-" + n);

function ensure() {
  if (fs.existsSync(path.join(dir, "ready"))) return;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, "info"), { recursive: true, mode: 0o700 });
  git(["init", "-q"]);
  fs.mkdirSync(path.join(dir, "info"), { recursive: true });
  fs.writeFileSync(path.join(dir, "info", "attributes"), "* -text -filter -ident -working-tree-encoding !diff\n");
  fs.writeFileSync(path.join(dir, "info", "exclude"), SKIP.join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "ready"), root);
}
// Repo clone vào một thư mục con: git chỉ báo "con/" cho cả thư mục, nên hỏi chính repo đó danh sách tệp của nó.
function inside(sub, depth) {
  if (depth > 3) return [];
  const args = ["ls-files", "-z", "-c", "-o", "--exclude-standard", ...SKIP.map((s) => "--exclude=" + s)];
  const r = cp.spawnSync("git", args, { cwd: path.join(root, sub), env: base, maxBuffer: 1 << 28 });
  if (r.status) return [];
  return String(r.stdout).split("\0").filter(Boolean)
    .flatMap((p) => (p.endsWith("/") ? inside(sub + p, depth + 1) : [sub + p]))
    .filter((p) => !SKIP.some((s) => ("/" + p + "/").includes("/" + s.replace(/\/$/, "") + "/")));
}
function snap() {
  const list = [...new Set(String(git(["ls-files", "-z", "-c", "-o", "--exclude-standard"])).split("\0").filter(Boolean)
    .flatMap((p) => (p.endsWith("/") ? inside(p, 0) : [p])))];
  if (list.length > L.files) return null;
  let total = 0;
  const take = [];
  for (const p of list) {
    let st = null;
    try { st = fs.lstatSync(path.join(root, p)); } catch { /* tệp đã xóa: vẫn đưa vào để chỉ mục bỏ nó ra */ }
    if (st && st.isFile()) { if (st.size > L.file) continue; total += st.size; }
    if (total > L.total) return null;
    take.push(p + "\0");
  }
  git(["update-index", "--add", "--remove", "--replace", "-z", "--stdin"], { input: take.join("") });
  return String(git(["write-tree"])).trim();
}
function turns() {
  return String(git(["for-each-ref", "--format=%(refname)", "refs/snap/t"])).split("\n").filter(Boolean)
    .map((r) => r.split("/")).map((p) => ({ n: Number(p[3]), s: p[4] }));
}
const ids = () => [...new Set(turns().filter((t) => t.s === "before").map((t) => t.n))].sort((a, b) => a - b);
function forget() {
  const old = ids().slice(0, -L.turns);
  for (const n of old) for (const s of ["before", "after"]) run(["update-ref", "-d", "refs/snap/t/" + n + "/" + s]);
  // Bản chụp của phiên lâu không dùng tới nữa: dọn cùng lúc, khỏi cần việc định kỳ.
  for (const d of fs.readdirSync(top)) {
    const f = path.join(top, d, "index");
    if (d !== path.basename(root) && fs.existsSync(f) && Date.now() - fs.statSync(f).mtimeMs > L.days * 864e5)
      fs.rmSync(path.join(top, d), { recursive: true, force: true });
  }
  if (old.length) run(["gc", "-q", "--prune=now"]);
}
function take(s) {
  ensure();
  const t = snap();
  if (!t) { fs.writeFileSync(skipFile(node), "big"); return done({ skip: "big" }); }
  // Gửi lại cùng một lượt: giữ mốc đầu tiên, để phần xem gồm cả hai lần chạy.
  if (s === "after" || !ref("refs/snap/t/" + node + "/before")) git(["update-ref", "refs/snap/t/" + node + "/" + s, t]);
  if (!ref("refs/snap/first")) git(["update-ref", "refs/snap/first", t]);
  if (s === "before") forget();
  done({ ok: true });
}
// Hai đầu để so. Lượt đang chạy (hay máy chủ tắt giữa chừng) chưa có bản sau: lấy bản trước của lượt kế, không có thì
// chụp ngay lúc này.
function ends() {
  const whole = node === "0";
  const miss = () => done({ miss: whole || !fs.existsSync(skipFile(node)) ? "none" : "big" });
  if (!fs.existsSync(path.join(dir, "ready"))) return miss();
  const a = ref(whole ? "refs/snap/first" : "refs/snap/t/" + node + "/before");
  if (!a) return miss();
  let b = whole ? null : ref("refs/snap/t/" + node + "/after");
  if (!b && !whole) { const n = ids().find((x) => x > Number(node)); if (n) b = ref("refs/snap/t/" + n + "/before"); }
  b = b || snap();
  return b ? [a, b] : done({ miss: "big" });
}
const TREE = ["diff-tree", "-r", "-z", "--no-renames", "--no-ext-diff", "--no-textconv"];
if (op === "before" || op === "after") take(op);
else if (op === "turns") done({ turns: fs.existsSync(path.join(dir, "ready")) ? ids() : [] });
else if (op === "diff") {
  const [a, b] = ends();
  const names = String(git([...TREE, "--name-status", a, b])).split("\0");
  const nums = new Map(String(git([...TREE, "--numstat", a, b])).split("\0").filter(Boolean).map((l) => {
    const [x, y, ...p] = l.split("\t");
    return [p.join("\t"), { add: Number(x) || 0, del: Number(y) || 0, binary: x === "-" }];
  }));
  const files = [];
  for (let i = 0; i + 1 < names.length; i += 2) {
    const state = names[i] === "A" ? "new" : names[i] === "D" ? "gone" : "edit";
    files.push({ path: names[i + 1], state, ...(nums.get(names[i + 1]) || { add: 0, del: 0, binary: false }) });
  }
  done({ total: files.length, files: files.slice(0, 2000) });
} else if (op === "patch") {
  const [a, b] = ends();
  const raw = String(git(["diff-tree", "-p", "-U3", "--no-renames", "--no-ext-diff", "--no-textconv", "--full-index",
    a, b, "--", file]));
  const at = raw.search(/^@@ /m), head = at < 0 ? raw : raw.slice(0, at);
  let left = L.lines, size = 0;
  const hunks = [];
  for (const p of at < 0 ? [] : raw.slice(at).split(/^(?=@@ )/m)) {
    const l = p.replace(/\n$/, "").split("\n").map((x) => (x.length > L.width ? x.slice(0, L.width) + "…" : x));
    if (left <= 0 || size > 1e6) break;
    const id = crypto.createHash("sha256").update(p).digest("hex").slice(0, 24);
    const h = { id, head: l[0], lines: l.slice(1, left + 1) };
    hunks.push(h);
    left -= l.length; size += h.lines.join("\n").length;
  }
  done({ path: file, binary: /^(Binary files|GIT binary patch)/m.test(head), hunks });
} else if (op === "read") {
  const [a, b] = ends();
  const r = run(["cat-file", "blob", (side === "after" ? b : a) + ":" + file]);
  if (r.status) return done({ gone: true });
  done({ size: r.stdout.length, gz: zlib.gzipSync(r.stdout).toString("base64") });
}
`;

const lanes = new Map<string, Promise<unknown>>();
/** Mỗi phiên chụp và so lần lượt: hai lệnh git cùng ghi một chỉ mục thì lệnh sau hỏng. */
function inLane<T>(key: string, f: () => Promise<T>): Promise<T> {
  const p = (lanes.get(key) ?? Promise.resolve()).then(f, f);
  const quiet = p.catch(() => undefined);
  lanes.set(key, quiet);
  void quiet.then(() => { if (lanes.get(key) === quiet) lanes.delete(key); });
  return p;
}
const nodeId = (v: unknown) => {
  const s = String(v ?? WHOLE);
  if (!/^\d{1,16}$/.test(s)) throw new AuthError("Lượt không hợp lệ.", 400);
  return s;
};
async function snap<T>(uid: string, sid: unknown, args: string[]): Promise<T> {
  const d = sdir(sid), [op, ...rest] = args;
  return inLane(`${uid}:${d}`, async () => {
    const r = await exec(uid, d, { argv: ["node", "-e", SNAP_JS, op, JSON.stringify(LIMITS), ...rest], timeout: 90 });
    let j: { miss?: SnapMiss } & Record<string, unknown>;
    try {
      j = JSON.parse(r.out);
    } catch {
      console.warn("[codesnap]", op, r.code, (r.err || r.out).trim().slice(0, 400));
      throw new AuthError("Chưa đọc được thay đổi của phiên. Thử lại sau ít giây.", 500);
    }
    if (j.miss) throw new AuthError(MISS[j.miss], 404, { snap: j.miss });
    return j as T;
  });
}

export const before = (uid: string, sid: unknown, node: unknown) => snap(uid, sid, ["before", nodeId(node)]);
export const after = (uid: string, sid: unknown, node: unknown) => snap(uid, sid, ["after", nodeId(node)]);
/** Các lượt còn bản chụp, cũ trước. */
export const turnsOf = async (uid: string, sid: unknown) =>
  (await snap<{ turns: number[] }>(uid, sid, ["turns"])).turns;
/** Tệp đã đổi trong lượt node (WHOLE: cả phiên tới bây giờ). */
export const turnDiff = async (uid: string, sid: unknown, node: unknown): Promise<FileChange[]> =>
  (await snap<{ files: FileChange[] }>(uid, sid, ["diff", nodeId(node)])).files;
export const turnPatch = (uid: string, sid: unknown, node: unknown, path: string): Promise<FilePatch> =>
  snap<FilePatch>(uid, sid, ["patch", nodeId(node), cleanPath(path)]);
/** Nội dung một tệp ở đầu hay cuối lượt. base64: xin cả nội dung nhị phân (ảnh để xem trước / sau). */
export async function readAt(uid: string, sid: unknown, node: unknown, path: string, side: SnapSide,
  o: { base64?: boolean } = {}): Promise<SnapFile> {
  type Read = { gone?: true; size: number; gz: string };
  const r = await snap<Read>(uid, sid, ["read", nodeId(node), cleanPath(path), side]);
  if (r.gone) return { gone: true };
  const buf = gunzipSync(Buffer.from(r.gz, "base64"));
  if (!buf.subarray(0, 8000).includes(0)) return { content: buf.toString("utf8"), size: r.size };
  return { binary: true, size: r.size, ...(o.base64 ? { base64: buf.toString("base64") } : {}) };
}

// Công cụ chỉ đọc: chạy được ngay khi bản chụp trước lượt còn đang làm.
const READS = new Set(["read_file", "list_files", "grep", "update_plan", "open_pane", "load_skill", "read_skill_file",
  "search_skills"]);
/**
 * Chụp trước lượt song song với việc chuẩn bị lượt, không bắt người dùng chờ; công cụ đầu tiên có thể ghi tệp thì đợi
 * bản chụp xong. Chụp lỗi thì lượt vẫn chạy, chỉ thiếu phần xem thay đổi.
 */
export function turnSnap(uid: string, sid: unknown, node: unknown) {
  const quiet = (what: string) => (e: Error) => console.warn(`[codesnap] ${what} ${String(sid)}:`, e.message);
  const ready = before(uid, sid, node).catch(quiet("trước lượt"));
  return {
    guard: (g: Gate): Gate => ({
      ...g,
      check: async (name, input) => {
        const no = await g.check(name, input);
        if (no === null && !READS.has(name) && !isBrowserTool(name)) await ready;
        return no;
      },
    }),
    end: () => { void after(uid, sid, node).catch(quiet("sau lượt")); },
  };
}
