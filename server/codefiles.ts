// Tệp trong thư mục của phiên Levitate: đọc kèm mã băm, ghi không đè lên bản mà người khác vừa sửa, tìm theo tên trong
// cả cây, tạo / đổi tên không ghi đè, tải lên và tải về. Phần chạy trong workspace là một đoạn node gửi kèm lệnh (không
// nằm trong image của container), nên máy chủ mới dùng được ngay với container cũ.
import "server-only";
import { gunzipSync } from "node:zlib";
import { AuthError } from "./authstore";
import { cleanPath, exec, putFile } from "./workspace";

const READ_MAX = 2_000_000;
export const WRITE_MAX = 5_000_000;
export const UPLOAD_MAX = 100 * 1048576;
const FIND_MAX = 300;
// Một lần đọc khi tải về: dưới giới hạn 2 MB mỗi câu trả lời của dịch vụ workspace, kể cả khi đã mã hóa base64.
const CHUNK = 1_350_000;

const FILES_JS = String.raw`
const fs = require("fs"), path = require("path"), cp = require("child_process");
const zlib = require("zlib"), crypto = require("crypto");
const [op, rel, a, b] = process.argv.slice(1);
const root = process.cwd(), p = path.resolve(root, rel);
const out = (o) => process.stdout.write(JSON.stringify(o));
const fail = (m) => { out({ error: m }); process.exit(0); };
const hash = (x) => crypto.createHash("sha256").update(x).digest("hex").slice(0, 32);
const binary = (x) => x.subarray(0, 8000).includes(0);
const load = () => { try { return fs.readFileSync(p); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };
const inRoot = (x) => x.startsWith(root + path.sep);
// Repo lấy về có thể mang sẵn liên kết trỏ ra ngoài: xét đường thật, của chính nó hay của thư mục gần nhất đã có.
function outside(x) {
  const top = fs.realpathSync(root);
  for (let at = x; ; at = path.dirname(at)) {
    try {
      const to = fs.realpathSync(at);
      return to !== top && !to.startsWith(top + path.sep);
    } catch (e) { if (e.code !== "ENOENT") throw e; }
  }
}
const fold = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
  .toLowerCase();
const gz = (x) => zlib.gzipSync(x).toString("base64");
const view = (x, max) => ({ size: x.length, hash: hash(x),
  ...(binary(x) ? { binary: true } : { gz: gz(x.subarray(0, max)), truncated: x.length > max }) });
// Ghi ra tệp tạm rồi thay cả tệp: máy chủ thử hay trang đang xem không bao giờ đọc phải bản mới ghi dở.
function put(p, data) {
  let to = p, mode = 0o644;
  try { to = fs.realpathSync(p); mode = fs.statSync(to).mode & 0o7777; } catch (e) { if (e.code !== "ENOENT") throw e; }
  const tmp = path.join(path.dirname(to), "." + path.basename(to).slice(0, 80) + "." + process.pid + ".tmp");
  try {
    fs.writeFileSync(tmp, data);
    fs.chmodSync(tmp, mode);
    fs.renameSync(tmp, to);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    // Thư mục không cho tạo tệp mới nhưng tệp thì sửa được: ghi thẳng.
    if (e.code !== "EACCES" && e.code !== "EPERM") throw e;
    fs.writeFileSync(to, data);
  }
}
const TAG = /<REDACTED_KEY_\d+>/g;
const SKIP = new Set([".git", "node_modules", ".next", "dist", "build", ".venv", "venv", "__pycache__", ".cache",
  ".turbo"]);
function walk(dir, list) {
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return list; }
  for (const e of ents) {
    if (list.length >= 40000) break;
    const full = path.join(dir, e.name);
    if (!e.isDirectory()) list.push(path.relative(root, full));
    else if (!SKIP.has(e.name)) walk(full, list);
  }
  return list;
}
function tree() {
  const r = cp.spawnSync("git", ["-c", "core.quotePath=false", "ls-files", "-z", "-c", "-o", "--exclude-standard"],
    { cwd: root, maxBuffer: 1 << 27 });
  const l = r.status === 0 ? String(r.stdout).split("\0").filter(Boolean) : [];
  // Repo con hiện thành "con/": git không liệt kê bên trong, đi thẳng vào thư mục đó. Tệp vừa xóa còn ở chỉ mục.
  if (r.status !== 0) return walk(root, []);
  return [...new Set(l.flatMap((x) => (x.endsWith("/") ? walk(path.join(root, x), []) : [x])))]
    .filter((x) => fs.existsSync(path.join(root, x)));
}
try {
  if (p !== root && !inRoot(p)) fail("Đường dẫn nằm ngoài thư mục làm việc");
  // Chuyển một liên kết thì chính nó đổi chỗ, nơi nó trỏ tới còn nguyên: chỉ xét thư mục chứa nó.
  const at = op === "move" ? path.dirname(p) : p;
  if (["save", "new", "move", "untag"].includes(op) && outside(at)) fail("Tệp này nối tới nơi ngoài thư mục làm việc");
  if (op === "read") {
    if (fs.statSync(p).isDirectory()) fail("Đây là thư mục");
    out(view(fs.readFileSync(p), Number(a)));
  } else if (op === "save") {
    const next = fs.readFileSync(0), cur = load(), now = cur ? hash(cur) : "";
    if (a === "=" && b !== now) {
      out({ conflict: true, ...(cur ? view(cur, ${READ_MAX}) : { gone: true, hash: "" }) });
      process.exit(0);
    }
    fs.mkdirSync(path.dirname(p), { recursive: true });
    put(p, next);
    out({ ok: true, size: next.length, created: !cur, hash: hash(next) });
  } else if (op === "new") {
    if (fs.existsSync(p)) fail("Tên này đã có");
    if (a === "dir") fs.mkdirSync(p, { recursive: true });
    else { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, "", { flag: "wx" }); }
    out({ ok: true });
  } else if (op === "move") {
    const to = path.resolve(root, a);
    if (p === root || !inRoot(to)) fail("Đích nằm ngoài thư mục làm việc");
    if (outside(path.dirname(to))) fail("Đích nằm ngoài thư mục làm việc");
    if (to === p || to.startsWith(p + path.sep)) fail("Không chuyển được một thư mục vào chính nó");
    // Chỉ đổi hoa / thường: trên ổ không phân biệt hoa thường thì "đích đã có" chính là tệp này.
    const same = fs.existsSync(to) && fs.statSync(to).ino === fs.statSync(p).ino;
    if (fs.existsSync(to) && !same) fail("Tên này đã có");
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(p, to);
    out({ ok: true });
  } else if (op === "find") {
    const words = fold(a).split(/\s+/).filter(Boolean), hits = [];
    let more = false;
    for (const f of tree()) {
      const s = fold(f);
      if (!words.every((w) => s.includes(w))) continue;
      if (hits.length >= Number(b)) { more = true; break; }
      hits.push(f);
    }
    // Khớp ở tên tệp đứng trước khớp ở tên thư mục, rồi đường dẫn ngắn trước.
    const inName = (f) => (words.every((w) => fold(path.basename(f)).includes(w)) ? 0 : 1);
    out({ files: hits.sort((x, y) => inName(x) - inName(y) || x.length - y.length || x.localeCompare(y)), more });
  } else if (op === "tags") {
    // Tệp .env thường nằm trong .gitignore nên không có trong danh sách thay đổi: luôn xem thêm ở gốc và một cấp dưới.
    const envs = (dir) => fs.readdirSync(path.join(root, dir)).filter((x) => x.startsWith(".env"))
      .map((x) => path.join(dir, x));
    const subs = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && !SKIP.has(e.name));
    const asked = JSON.parse(String(fs.readFileSync(0))).map((f) => path.relative(root, path.resolve(root, f)));
    const files = [...new Set([...asked, ...[".", ...subs.map((e) => e.name)].flatMap(envs)])].flatMap((f) => {
      const at = path.resolve(root, f);
      const st = inRoot(at) && fs.statSync(at, { throwIfNoEntry: false });
      if (!st || !st.isFile() || st.size > 1 << 20) return [];
      const tags = [...new Set(String(fs.readFileSync(at)).match(TAG) || [])];
      return tags.length ? [{ path: f, tags }] : [];
    });
    out({ files });
  } else if (op === "untag") {
    const values = JSON.parse(String(fs.readFileSync(0)));
    fs.writeFileSync(p, String(fs.readFileSync(p)).replace(TAG, (t) => (Object.hasOwn(values, t) ? values[t] : "")));
    out({ ok: true });
  } else if (op === "part") {
    const st = fs.statSync(p);
    if (!st.isFile()) fail("Chỉ tải được tệp");
    const fd = fs.openSync(p, "r"), buf = Buffer.alloc(Math.max(0, Math.min(Number(b), st.size - Number(a))));
    fs.readSync(fd, buf, 0, buf.length, Number(a));
    out({ size: st.size, part: buf.toString("base64") });
  }
} catch (e) {
  const say = { ENOENT: "Không tìm thấy tệp", EEXIST: "Tên này đã có", EACCES: "Không có quyền ghi vào đây",
    ENOSPC: "Workspace đã đầy", ENOTDIR: "Đường dẫn không hợp lệ" };
  fail(say[e.code] || String(e.message || e));
}
`;

async function run<T>(u: string, d: string, args: string[], stdin?: string): Promise<T> {
  const r = await exec(u, d, { argv: ["node", "-e", FILES_JS, ...args], stdin, timeout: 60 });
  let j: { error?: string };
  try {
    j = JSON.parse(r.out);
  } catch {
    throw new AuthError((r.err || r.out || "Lỗi thao tác tệp").trim().slice(0, 300), 500);
  }
  if (j.error) throw new AuthError(j.error, 400);
  return j as T;
}
const own = (path: unknown) => {
  const p = cleanPath(path);
  if (p === ".") throw new AuthError("Thiếu tên tệp.", 400);
  return p;
};

type Raw = { gz?: string; size: number; truncated?: boolean; hash: string; binary?: true; gone?: true };
/** hash là mã băm của cả tệp, kể cả khi nội dung bị cắt; tệp chưa có thì hash rỗng. */
export type FileRead = {
  hash: string; size?: number; content?: string; truncated?: boolean; binary?: true; gone?: true;
};
const opened = ({ gz, ...r }: Raw): FileRead =>
  (gz === undefined ? r : { ...r, content: gunzipSync(Buffer.from(gz, "base64")).toString("utf8") });

export const readFile = async (u: string, d: string, path: unknown) =>
  opened(await run<Raw>(u, d, ["read", own(path), String(READ_MAX)]));

/**
 * Ghi tệp. base là mã băm lúc người dùng mở tệp ("" nghĩa là lúc đó chưa có tệp): tệp đã khác đi thì không ghi, trả 409
 * kèm bản đang có để người dùng chọn. Không có base thì ghi thẳng như trước (nơi gọi cũ, agent).
 */
export async function saveFile(u: string, d: string, path: unknown, content: unknown, base?: unknown) {
  if (typeof content !== "string" || content.length > WRITE_MAX) throw new AuthError("Nội dung không hợp lệ.", 400);
  if (base !== undefined && (typeof base !== "string" || !/^[0-9a-f]{0,32}$/.test(base)))
    throw new AuthError("Mã băm không hợp lệ.", 400);
  type Saved = { ok: true; size: number; created: boolean; hash: string };
  const args = ["save", own(path), ...(base === undefined ? [] : ["=", base])];
  const r = await run<Saved | (Raw & { conflict: true })>(u, d, args, content);
  if (!("conflict" in r)) return r;
  const { conflict: _, ...now } = r;
  throw new AuthError("Tệp đã được sửa ở nơi khác sau khi bạn mở.", 409, { ...opened(now), conflict: true });
}
export const newPath = async (u: string, d: string, path: unknown, dir: boolean) =>
  run<{ ok: true }>(u, d, ["new", own(path), dir ? "dir" : "file"]);
export const movePath = async (u: string, d: string, path: unknown, to: unknown) =>
  run<{ ok: true }>(u, d, ["move", own(path), own(to)]);
/** Tìm theo tên trong cả cây (theo .gitignore nếu là repo), không phân biệt dấu và hoa thường. */
export const findFiles = (u: string, d: string, q: unknown) =>
  run<{ files: string[]; more: boolean }>(u, d, ["find", ".", String(q ?? "").slice(0, 200), String(FIND_MAX)]);

/** Trong các tệp này, tệp nào còn mang nhãn của khóa đã che (trình duyệt che khóa trước khi gửi cho model). */
export const taggedFiles = (u: string, d: string, paths: string[]) =>
  run<{ files: { path: string; tags: string[] }[] }>(u, d, ["tags", "."], JSON.stringify(paths.slice(0, 500)));
/** Thay nhãn bằng khóa thật người dùng vừa cho phép điền; nhãn không có khóa thì để trống. */
export function untagFile(u: string, d: string, path: unknown, values: unknown) {
  const v = Object.entries(values && typeof values === "object" ? values : {})
    .filter(([k, x]) => /^<REDACTED_KEY_\d+>$/.test(k) && typeof x === "string" && x.length < 20_000);
  return run<{ ok: true }>(u, d, ["untag", own(path)], JSON.stringify(Object.fromEntries(v)));
}

/** Tải lên: tên đã có thì thêm số vào sau, không đè lên tệp của người dùng. */
export async function uploadFile(u: string, d: string, dir: unknown, name: string, buf: Buffer): Promise<string> {
  if (buf.length > UPLOAD_MAX) throw new AuthError("Tệp quá lớn (tối đa 100 MB).", 413);
  const clean = cleanPath(name), at = clean.lastIndexOf("/") + 1, dot = clean.lastIndexOf(".");
  const cut = dot > at ? dot : clean.length;
  for (let i = 1; i <= 50; i++) {
    const p = own(`${cleanPath(dir)}/${i === 1 ? clean : `${clean.slice(0, cut)} (${i})${clean.slice(cut)}`}`);
    const free = await newPath(u, d, p, false).then(() => true, (e: AuthError) => {
      if (e.message === "Tên này đã có") return false;
      throw e;
    });
    if (!free) continue;
    await putFile(u, d, p, buf);
    return p;
  }
  throw new AuthError("Đã có quá nhiều tệp trùng tên này.", 409);
}
/** Tải về theo từng khúc, không giữ cả tệp trong bộ nhớ máy chủ. */
export async function downloadFile(u: string, d: string, path: unknown) {
  const p = own(path);
  type Part = { size: number; part: string };
  const read = (at: number) => run<Part>(u, d, ["part", p, String(at), String(CHUNK)]);
  const first = await read(0);
  let at = 0, next: Part | null = first;
  const body = new ReadableStream<Uint8Array>({
    async pull(c) {
      const buf = Buffer.from((next ?? await read(at)).part, "base64");
      next = null;
      at += buf.length;
      if (buf.length) c.enqueue(new Uint8Array(buf));
      // Tệp ngắn đi giữa chừng thì dừng ở chỗ đọc được, không xin mãi một khúc rỗng.
      if (!buf.length || at >= first.size) c.close();
    },
  });
  return { name: p.slice(p.lastIndexOf("/") + 1), size: first.size, body };
}
