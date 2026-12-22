// Gọi git của máy cho phiên Levitate (bản chụp thay đổi, bản làm việc riêng). Không có git thì nói cách cài, không để
// macOS tự bật hộp mời cài Xcode giữa chừng. Git của Synchro không chạy hook hay fsmonitor khai trong repo: đó là lệnh
// do repo đặt sẵn, người dùng chưa đồng ý chạy.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export type GitOpts = { cwd?: string; env?: Record<string, string>; input?: string | Buffer; timeout?: number };
export type GitRun = { code: number; out: Buffer; err: string };
export class GitError extends Error {}

const NO_GIT = "Máy chưa có git. Mở Terminal chạy: xcode-select --install, rồi thử lại.";
const SAFE = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "commit.gpgsign=false",
  "-c", "core.quotepath=false", "-c", "advice.addEmbeddedRepo=false"];
const MAX_OUT = 64 * 1048576;

const ran = (file: string, args: string[]) =>
  new Promise<boolean>((ok) => execFile(file, args, { timeout: 5000 }, (e) => ok(!e)));

export class Git {
  private bin: Promise<string> | null = null;
  constructor(private env: () => Promise<Record<string, string>>) {}

  private async find(): Promise<string> {
    const dirs = ((await this.env()).PATH ?? "").split(":").filter(Boolean);
    const hit = [...dirs, "/usr/bin"].map((d) => path.join(d, "git")).find((p) => fs.existsSync(p));
    // /usr/bin/git trên máy chưa cài công cụ dòng lệnh chỉ là vỏ: gọi nó là bật hộp mời cài của macOS.
    if (!hit || (hit === "/usr/bin/git" && process.platform === "darwin"
      && !(await ran("/usr/bin/xcode-select", ["-p"])))) throw new GitError(NO_GIT);
    return hit;
  }

  /** Chạy git, trả cả mã thoát (nơi gọi tự xét). */
  async run(args: string[], o: GitOpts = {}): Promise<GitRun> {
    this.bin ??= this.find();
    let bin: string;
    try {
      bin = await this.bin;
    } catch (e) {
      // Người dùng có thể cài git rồi thử lại mà không mở lại app.
      this.bin = null;
      throw e;
    }
    // Biến GIT_* sẵn có của người dùng (GIT_DIR, GIT_INDEX_FILE…) làm lệnh chạy nhầm repo: bỏ hết, chỉ dùng của lệnh.
    const user = Object.fromEntries(Object.entries(await this.env()).filter(([k]) => !k.startsWith("GIT_")));
    const env = { ...user, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", ...o.env };
    return new Promise((ok, fail) => {
      const p = execFile(bin, [...SAFE, ...args],
        { cwd: o.cwd, env, timeout: o.timeout ?? 60_000, maxBuffer: MAX_OUT, encoding: "buffer" }, (e, out, err) => {
          const code = e ? (e as { code?: unknown }).code : 0;
          if (typeof code === "number") return ok({ code, out, err: err.toString("utf8") });
          fail(new GitError(e?.killed ? "Thư mục quá lớn: git chạy quá lâu nên đã dừng." : (e?.message ?? "git lỗi")));
        });
      p.stdin?.on("error", (e) => console.warn("[git] ghi vào git:", e.message));
      p.stdin?.end(o.input ?? "");
    });
  }

  /** Chạy git và trả đầu ra dạng chữ; mã thoát khác 0 là lỗi. */
  async text(args: string[], o: GitOpts = {}): Promise<string> {
    const r = await this.run(args, o);
    if (r.code) throw new GitError(r.err.trim().split("\n").slice(-3).join("\n") || `git ${args[0]}: mã ${r.code}`);
    return r.out.toString("utf8");
  }
}

/** Hàng đợi theo khóa: hai việc trên cùng một thư mục không bao giờ chạy chồng nhau. */
export class Lanes {
  private last = new Map<string, Promise<unknown>>();
  run<T>(key: string, f: () => Promise<T>): Promise<T> {
    const p = (this.last.get(key) ?? Promise.resolve()).then(f, f);
    this.last.set(key, p);
    const clear = () => {
      if (this.last.get(key) === p) this.last.delete(key);
    };
    p.then(clear, clear);
    return p;
  }
}
