// Thay đổi của một phiên Levitate so với lúc người dùng xem lần cuối: từng tệp, từng đoạn, Giữ hay Bỏ. Không dựa vào
// git của dự án (thư mục không phải repo vẫn dùng được, và model commit giữa chừng không làm mất phần cần xem): bản
// chụp nằm trong một kho git riêng ở dữ liệu của app, thư mục dự án không có thêm tệp nào.
// - base: bản người dùng đã đồng ý. Giữ = đưa phần đó vào base; Bỏ = trả tệp trên đĩa về như base.
// - point/<n>: bản chụp trước mỗi lượt và trước mỗi lần Bỏ, để quay lại. Tệp biến mất thì vào Thùng rác.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Git, GitRun } from "./git";
import { GitError, Lanes } from "./git";

export type FileChange = { path: string; state: "new" | "edit" | "gone"; add: number; del: number; binary: boolean };
export type Hunk = { id: string; head: string; lines: string[] };
export type FilePatch = { path: string; binary: boolean; hunks: Hunk[] };
export type Point = { id: string; at: number; label: string };
export type Target = { chat: string; root: string };

const MAX_FILES = 40_000;
const MAX_FILE = 20 * 1048576;
const KEEP_POINTS = 30;
const MAX_LINES = 4000;
const KEEP_DAYS = 60;
// Thư mục sinh ra khi cài gói hay dựng: đổi hàng nghìn tệp mỗi lần, không phải thứ người dùng xem.
const SKIP = ["node_modules/", ".next/", ".venv/", "__pycache__/", ".DS_Store", "DerivedData/", ".build/"];
const STALE = "Tệp vừa thay đổi. Xem lại rồi thử lần nữa.";
const PREFIX = "refs/levitate/";

const hash = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
/** Mẫu trong info/exclude khớp đúng một đường dẫn (ký tự đại diện trong tên tệp không được hiểu thành mẫu). */
const literal = (p: string) => `/${p.replace(/[\\*?[\]!# ]/g, "\\$&")}`;

export class Changes {
  private lanes = new Lanes();
  constructor(
    private dir: string,
    private git: Git,
    private trash: (p: string) => Promise<void>,
  ) {}

  private store(t: Target) {
    return path.join(this.dir, hash(`${t.chat}\n${t.root}`).slice(0, 32));
  }
  private env(t: Target, index?: string): Record<string, string> {
    return {
      GIT_DIR: this.store(t), GIT_WORK_TREE: t.root, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
      GIT_LITERAL_PATHSPECS: "1", ...(index ? { GIT_INDEX_FILE: index } : {}),
    };
  }
  private g(t: Target, args: string[], o: { input?: string | Buffer; index?: string } = {}): Promise<string> {
    return this.git.text(args, { cwd: t.root, env: this.env(t, o.index), input: o.input });
  }
  /** Chạy f với một index tạm nạp từ tree, xong thì xóa. */
  private async withIndex<T>(t: Target, tree: string, f: (index: string) => Promise<T>): Promise<T> {
    const index = path.join(this.store(t), `tmp-${crypto.randomBytes(6).toString("hex")}`);
    try {
      await this.g(t, ["read-tree", tree], { index });
      return await f(index);
    } finally {
      await fs.promises.rm(index, { force: true });
    }
  }

  /** Kho đã có thì thôi; chưa có thì lập và lấy trạng thái hiện tại của thư mục làm bản gốc. */
  private async ensure(t: Target): Promise<void> {
    const dir = this.store(t);
    if (fs.existsSync(path.join(dir, "ready"))) return;
    // Lần lập trước dở dang (app tắt giữa chừng): làm lại từ đầu, chưa có gì của người dùng trong đó.
    await fs.promises.rm(dir, { recursive: true, force: true });
    await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
    await this.g(t, ["init", "-q"]);
    await fs.promises.mkdir(path.join(dir, "info"), { recursive: true });
    // Chụp đúng từng byte: không đổi ký tự xuống dòng, không chạy bộ lọc khai trong .gitattributes của dự án.
    await fs.promises.writeFile(path.join(dir, "info", "attributes"),
      "* -text -filter -ident -working-tree-encoding !diff\n");
    await fs.promises.writeFile(path.join(dir, "info", "exclude"), `${SKIP.join("\n")}\n`);
    const list = (await this.g(t, ["ls-files", "-z", "--others", "--exclude-standard"])).split("\0").filter(Boolean);
    if (list.length > MAX_FILES)
      throw new GitError(`Thư mục có hơn ${MAX_FILES} tệp nên chưa theo dõi thay đổi được. Mở thư mục con cần làm.`);
    const big: string[] = [];
    for (const p of list) {
      const st = await fs.promises.lstat(path.join(t.root, p)).catch(() => null);
      if (st && st.isFile() && st.size > MAX_FILE) big.push(literal(p));
    }
    if (big.length) await fs.promises.appendFile(path.join(dir, "info", "exclude"), `${big.join("\n")}\n`);
    await this.g(t, ["update-ref", `${PREFIX}base`, await this.snap(t)]);
    await fs.promises.writeFile(path.join(dir, "ready"), t.root);
  }
  /** Chụp thư mục hiện tại thành một tree. */
  private async snap(t: Target): Promise<string> {
    await this.g(t, ["add", "-A", "--", "."]);
    return (await this.g(t, ["write-tree"])).trim();
  }
  private async files(t: Target, from: string, to: string): Promise<FileChange[]> {
    const args = ["diff-tree", "-r", "-z", "--no-renames", "--no-ext-diff", "--no-textconv"];
    const names = (await this.g(t, [...args, "--name-status", from, to])).split("\0");
    const nums = (await this.g(t, [...args, "--numstat", from, to])).split("\0").filter(Boolean);
    const count = new Map(nums.map((l) => {
      const [a, d, ...p] = l.split("\t");
      return [p.join("\t"), { add: Number(a) || 0, del: Number(d) || 0, binary: a === "-" }] as const;
    }));
    const out: FileChange[] = [];
    for (let i = 0; i + 1 < names.length; i += 2) {
      const p = names[i + 1];
      const state = names[i] === "A" ? "new" : names[i] === "D" ? "gone" : "edit";
      out.push({ path: p, state, ...(count.get(p) ?? { add: 0, del: 0, binary: false }) });
    }
    return out;
  }
  private async diff(t: Target, from: string, to: string, file: string) {
    const raw = await this.g(t, ["diff-tree", "-p", "-U3", "--no-renames", "--no-ext-diff", "--no-textconv",
      "--full-index", from, to, "--", file]);
    const at = raw.search(/^@@ /m);
    const head = at < 0 ? raw : raw.slice(0, at);
    const parts = at < 0 ? [] : raw.slice(at).split(/^(?=@@ )/m);
    return { head, parts, binary: /^(Binary files|GIT binary patch)/m.test(head) };
  }

  /** Các tệp khác với bản đã đồng ý. */
  list(t: Target): Promise<FileChange[]> {
    return this.lanes.run(this.store(t), async () => {
      await this.ensure(t);
      return this.files(t, `${PREFIX}base`, await this.snap(t));
    });
  }
  patch(t: Target, file: string): Promise<FilePatch> {
    return this.lanes.run(this.store(t), async () => {
      await this.ensure(t);
      const d = await this.diff(t, `${PREFIX}base`, await this.snap(t), file);
      let left = MAX_LINES;
      const hunks: Hunk[] = [];
      for (const p of d.parts) {
        const l = p.replace(/\n$/, "").split("\n");
        if (left <= 0) break;
        hunks.push({ id: hash(p).slice(0, 24), head: l[0], lines: l.slice(1, left + 1) });
        left -= l.length;
      }
      return { path: file, binary: d.binary, hunks };
    });
  }

  /** Đồng ý luôn một loạt tệp (phần vừa nhập về từ bản làm việc riêng, người dùng đã xem ở đó). */
  async keepAll(t: Target, files: string[]): Promise<void> {
    const open = new Set((await this.list(t)).map((f) => f.path));
    for (const f of files) if (open.has(f)) await this.keep(t, f);
  }
  /** Giữ: phần này thành bản đã đồng ý. Không có file: giữ hết; không có hunk: giữ cả tệp. Đĩa không đổi. */
  keep(t: Target, file?: string, hunk?: string): Promise<void> {
    return this.lanes.run(this.store(t), async () => {
      await this.ensure(t);
      const now = await this.snap(t);
      if (!file) return void (await this.g(t, ["update-ref", `${PREFIX}base`, now]));
      await this.withIndex(t, `${PREFIX}base`, async (index) => {
        if (hunk) {
          await this.g(t, ["apply", "--cached", "--whitespace=nowarn", "-"],
            { index, input: await this.one(t, now, file, hunk) });
        } else {
          const row = /^(\d+) \w+ (\w+)\t/.exec(await this.g(t, ["ls-tree", now, "--", file]));
          await this.g(t, row ? ["update-index", "--add", "--cacheinfo", `${row[1]},${row[2]},${file}`]
            : ["update-index", "--force-remove", "--", file], { index });
        }
        await this.g(t, ["update-ref", `${PREFIX}base`, (await this.g(t, ["write-tree"], { index })).trim()]);
      });
    });
  }
  /** Bản vá chỉ gồm đúng một đoạn, theo nội dung đoạn đó: tệp vừa đổi khác đi thì báo, không áp nhầm chỗ. */
  private async one(t: Target, now: string, file: string, hunk: string): Promise<string> {
    const d = await this.diff(t, `${PREFIX}base`, now, file);
    const part = d.parts.find((p) => hash(p).slice(0, 24) === hunk);
    if (!part) throw new GitError(STALE);
    return d.head + part;
  }

  /** Bỏ: trả phần này về bản đã đồng ý, chụp lại trước đó để hoàn tác được. */
  drop(t: Target, file?: string, hunk?: string): Promise<void> {
    return this.lanes.run(this.store(t), async () => {
      await this.ensure(t);
      const now = await this.snap(t);
      if (file && hunk) {
        const patch = await this.one(t, now, file, hunk);
        // Tệp mới chỉ có một đoạn: bỏ đoạn đó là bỏ cả tệp, đi đường Thùng rác bên dưới.
        if (/^new file/m.test(patch)) return this.whole(t, now, file);
        await this.point(t, now, `Trước khi bỏ một đoạn trong ${file}`);
        const r: GitRun = await this.git.run(["apply", "-R", "--whitespace=nowarn", "-"],
          { cwd: t.root, env: this.env(t), input: patch });
        if (r.code) throw new GitError(STALE);
        return;
      }
      await this.whole(t, now, file);
    });
  }
  private async whole(t: Target, now: string, file?: string): Promise<void> {
    await this.point(t, now, file ? `Trước khi bỏ ${file}` : "Trước khi bỏ mọi thay đổi");
    await this.back(t, now, `${PREFIX}base`, file);
  }

  /** Đưa đĩa từ now về tree to (chỉ những tệp khác nhau). */
  private async back(t: Target, now: string, to: string, file?: string): Promise<void> {
    const all = (await this.files(t, to, now)).filter((f) => !file || f.path === file);
    if (file && !all.length) throw new GitError(STALE);
    for (const f of all) if (f.state === "new") await this.toTrash(t, f.path);
    const put = all.filter((f) => f.state !== "new").map((f) => f.path);
    if (put.length) {
      await this.withIndex(t, to, (index) =>
        this.g(t, ["checkout-index", "-f", "-z", "--stdin"], { index, input: `${put.join("\0")}\0` }));
    }
  }
  private async toTrash(t: Target, rel: string): Promise<void> {
    const p = path.join(t.root, rel);
    await this.trash(p);
    // Thư mục do model tạo chỉ để chứa tệp này: bỏ luôn khi đã trống.
    for (let d = path.dirname(p); d !== t.root && d.startsWith(t.root + path.sep); d = path.dirname(d)) {
      const empty = await fs.promises.rmdir(d).then(() => true, () => false);
      if (!empty) break;
    }
  }

  private async point(t: Target, tree: string, label: string): Promise<void> {
    const list = await this.refs(t);
    // Không có gì đổi từ điểm gần nhất: thêm một điểm giống hệt chỉ làm dài danh sách.
    if (list[0]?.tree === tree) return;
    const id = `${Date.now()}-${crypto.randomBytes(2).toString("hex")}`;
    await this.g(t, ["update-ref", `${PREFIX}point/${id}`, tree]);
    await fs.promises.writeFile(path.join(this.store(t), `label-${id}`), label);
    for (const old of list.slice(KEEP_POINTS - 1)) await this.forget(t, old.id);
  }
  private async forget(t: Target, id: string): Promise<void> {
    await this.g(t, ["update-ref", "-d", `${PREFIX}point/${id}`]);
    await fs.promises.rm(path.join(this.store(t), `label-${id}`), { force: true });
  }
  private async refs(t: Target): Promise<(Point & { tree: string })[]> {
    const out = await this.g(t, ["for-each-ref", "--format=%(refname) %(objectname)", `${PREFIX}point`]);
    const rows = out.split("\n").filter(Boolean).map((l) => {
      const [ref, tree] = l.split(" ");
      const id = ref.slice(`${PREFIX}point/`.length);
      return { id, tree, at: Number(id.split("-")[0]) || 0, label: "" };
    });
    rows.sort((a, b) => b.at - a.at || b.id.localeCompare(a.id));
    for (const r of rows) {
      r.label = await fs.promises.readFile(path.join(this.store(t), `label-${r.id}`), "utf8").catch(() => "");
    }
    return rows;
  }

  /** Chụp trước lượt đầu tiên có việc sửa: điểm để quay lại nếu cả lượt không như ý. */
  mark(t: Target, label: string): Promise<void> {
    return this.lanes.run(this.store(t), async () => {
      await this.ensure(t);
      await this.point(t, await this.snap(t), label);
    });
  }
  points(t: Target): Promise<Point[]> {
    return this.lanes.run(this.store(t), async () => {
      await this.ensure(t);
      return (await this.refs(t)).map(({ id, at, label }) => ({ id, at, label }));
    });
  }
  /** Quay lại một điểm; trạng thái ngay trước đó cũng thành một điểm. */
  restore(t: Target, id: string): Promise<void> {
    return this.lanes.run(this.store(t), async () => {
      await this.ensure(t);
      const p = (await this.refs(t)).find((x) => x.id === id);
      if (!p) throw new GitError("Điểm khôi phục này không còn.");
      const now = await this.snap(t);
      await this.point(t, now, "Trước khi quay lại");
      await this.back(t, now, p.tree);
    });
  }

  /** Bỏ bản chụp của một thư mục (phiên ngắt kết nối thư mục đó). */
  clear(t: Target): Promise<void> {
    return this.lanes.run(this.store(t), () => fs.promises.rm(this.store(t), { recursive: true, force: true }));
  }
  /** Dọn bản chụp lâu không dùng. */
  async prune(now = Date.now()): Promise<void> {
    const names = await fs.promises.readdir(this.dir).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") console.warn("[changes] dọn bản chụp:", e.message);
      return [] as string[];
    });
    for (const n of names) {
      const p = path.join(this.dir, n);
      const st = await fs.promises.stat(path.join(p, "index")).catch(() => null);
      if (st && now - st.mtimeMs > KEEP_DAYS * 86_400_000) await fs.promises.rm(p, { recursive: true, force: true });
    }
  }
}
