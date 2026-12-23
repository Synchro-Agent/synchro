// Bản làm việc riêng của một phiên (git worktree): model sửa trong một thư mục riêng, thư mục gốc của người dùng không
// đổi cho tới khi họ bấm Nhập về. Nhập về là đưa đúng phần thay đổi vào thư mục gốc, chưa commit, để họ xem rồi tự
// commit; có một chỗ không khớp thì không đụng gì. Không bước nào làm mất việc: phần chưa commit luôn được commit vào
// nhánh của phiên trước, thư mục riêng vào Thùng rác.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { GitError, type Git } from "./git";

/** repo: thư mục người dùng đã cấp. top: gốc repo. dir: gốc của bản làm việc. base: commit lúc tách. */
export type Tree = { repo: string; top: string; dir: string; branch: string; base: string };
export type RepoInfo = { top: string; branch: string; commit: boolean };

const slug = (s: string) => s.normalize("NFD").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "du-an";

export class Worktrees {
  constructor(
    private home: string,
    private git: Git,
    private trash: (p: string) => Promise<void>,
  ) {}

  /** Repo chứa thư mục, hoặc null khi thư mục không nằm trong repo git nào. */
  async info(root: string): Promise<RepoInfo | null> {
    const r = await this.git.run(["rev-parse", "--show-toplevel"], { cwd: root });
    if (r.code) return null;
    const top = await fs.promises.realpath(r.out.toString("utf8").replace(/\n$/, ""));
    const head = await this.git.run(["rev-parse", "-q", "--verify", "HEAD"], { cwd: root });
    const branch = (await this.git.run(["branch", "--show-current"], { cwd: root })).out.toString("utf8").trim();
    return { top, branch, commit: head.code === 0 };
  }

  /** Tách bản làm việc riêng từ commit hiện tại. left: số tệp chưa commit ở thư mục gốc, không có trong bản riêng. */
  async create(repo: string, sid: string): Promise<{ tree: Tree; root: string; left: number }> {
    const info = await this.info(repo);
    if (!info) throw new GitError("Thư mục này chưa phải repo git nên chưa tách bản làm việc riêng được.");
    if (!info.commit) throw new GitError("Repo chưa có commit nào. Commit lần đầu rồi thử lại.");
    const base = (await this.git.text(["rev-parse", "HEAD"], { cwd: repo })).trim();
    const id = `${sid.slice(-6)}-${crypto.randomBytes(2).toString("hex")}`;
    const branch = `levitate/${id}`;
    const dir = path.join(this.home, `${slug(path.basename(info.top))}-${id}`);
    await fs.promises.mkdir(this.home, { recursive: true, mode: 0o700 });
    await this.git.text(["worktree", "add", "-q", "-b", branch, dir, base], { cwd: info.top, timeout: 300_000 });
    const real = await fs.promises.realpath(dir);
    const root = path.join(real, path.relative(info.top, repo));
    const tree = { repo, top: info.top, dir: real, branch, base };
    if (!fs.existsSync(root)) {
      // Thư mục con chưa từng được commit: bản riêng không có nó, nên không có gì để làm việc.
      await this.remove(tree, true);
      throw new GitError("Thư mục này chưa được commit trong repo. Commit rồi thử lại.");
    }
    const st = await this.git.text(["status", "--porcelain", "-z", "--", "."], { cwd: repo });
    return { tree, root, left: st.split("\0").filter(Boolean).length };
  }

  /** Các tệp khác với lúc tách (cả phần đã commit và chưa commit), đường dẫn tính từ gốc repo. */
  async paths(t: Tree): Promise<string[]> {
    await this.git.text(["add", "-A"], { cwd: t.dir });
    const out = await this.git.text(["diff", "--cached", "--name-only", "-z", "--no-renames", t.base],
      { cwd: t.dir });
    return out.split("\0").filter(Boolean);
  }
  /** Commit phần đang dở vào nhánh của phiên; repo chưa khai tên và email thì dùng tên Synchro cho riêng commit này. */
  private async commit(t: Tree): Promise<void> {
    await this.git.text(["add", "-A"], { cwd: t.dir });
    const clean = await this.git.run(["diff", "--cached", "--quiet"], { cwd: t.dir });
    if (clean.code === 0) return;
    const who = (await this.git.run(["config", "user.email"], { cwd: t.dir })).code === 0 ? []
      : ["-c", "user.name=Synchro", "-c", "user.email=levitate@localhost"];
    await this.git.text([...who, "commit", "-q", "--no-verify", "-m", "Levitate: phần đang làm"], { cwd: t.dir });
  }

  /**
   * Đưa thay đổi của phiên vào thư mục gốc (chưa commit). Có tệp không khớp (người dùng đã sửa cùng chỗ) thì liệt kê
   * và không đụng gì. kept: nhánh được giữ lại vì trong đó có commit riêng.
   */
  async merge(t: Tree): Promise<{ files: string[]; clash: string[]; kept: string | null }> {
    const own = (await this.git.text(["rev-list", "--count", `${t.base}..HEAD`], { cwd: t.dir })).trim() !== "0";
    const files = await this.paths(t);
    if (files.length) {
      // Cờ hiện rõ đè lên cấu hình git của người dùng (diff.noprefix, color.ui…): bản vá luôn đúng một dạng để áp lại.
      const patch = (await this.git.run(["diff", "--binary", "--no-renames", "--no-ext-diff", "--no-textconv",
        "--no-color", "--src-prefix=a/", "--dst-prefix=b/", "-U3", "--submodule=short", "--no-relative",
        "--full-index", "--cached", t.base], { cwd: t.dir })).out;
      const args = ["apply", "--whitespace=nowarn"];
      const test = await this.git.run([...args, "--check", "-"], { cwd: t.top, input: patch });
      if (test.code) {
        const clash = new Set<string>();
        for (const m of test.err.matchAll(/^error: (?:patch failed: )?(.+?)(?::\d+$|: .+$)/gm)) clash.add(m[1]);
        return { files, clash: clash.size ? [...clash] : [test.err.trim().slice(0, 300)], kept: t.branch };
      }
      await this.git.text([...args, "-"], { cwd: t.top, input: patch });
    }
    await this.remove(t, !own);
    return { files, clash: [], kept: own ? t.branch : null };
  }

  /** Bỏ bản làm việc riêng. dropBranch: xóa cả nhánh (nội dung thư mục vẫn còn trong Thùng rác). */
  async remove(t: Tree, dropBranch: boolean): Promise<void> {
    if (fs.existsSync(t.dir)) {
      if (!dropBranch) await this.commit(t);
      await this.trash(t.dir);
    }
    await this.git.text(["worktree", "prune"], { cwd: t.top });
    if (dropBranch) {
      const r = await this.git.run(["branch", "-D", t.branch], { cwd: t.top });
      if (r.code) console.warn("[worktree] nhánh chưa xóa được:", t.branch, r.err.trim());
    }
  }
}
