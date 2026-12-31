// SPDX-License-Identifier: GPL-3.0-only
// Thể hiện daemon Obsidian Prism của mỗi tài khoản đang mở Levitate (/code): một tiến trình Node riêng chạy
// server/prismdaemon.mjs (PrismDaemon của cây vendored, không sửa), như trên PC mỗi người dùng có một daemon Prism chạy
// dưới tài khoản của mình. Tiến trình riêng vì daemon upstream dùng thư mục nhà (os.homedir()) cho dữ liệu của người
// dùng (bản nháp ô soạn, proxy, hồ sơ AI, bộ đệm mức dùng…): trong tiến trình máy chủ chung mọi tài khoản sẽ chung một
// thư mục nhà. Ở đây thư mục nhà là của tài khoản.
//
// Tiến trình được cấp đúng phần máy của tài khoản:
//   - thư mục của tài khoản <DATA>/code-prism/<userId>/: nhà = …/home, tạm = …/tmp, thư mục cài = chỗ bộ cài upstream
//     đặt trong thư mục nhà (installDir; config.json thật, mã là liên kết tới cây vendored); config.json lần đầu =
//     createFreshInstallConfig() của upstream cộng các hiệu ứng mở sẵn (do tiến trình tạo);
//   - môi trường tối thiểu: không khóa bí mật, không đường dẫn dữ liệu của Synchro;
//   - không mở tiến trình, không tự gọi mạng ra ngoài: prismdaemon.mjs từ chối các lệnh đó như hệ điều hành từ chối (lý
//     do ở đầu tệp đó); chỉ các tính năng AI gọi mạng, bằng khóa nhà cung cấp của chính người dùng;
//   - khóa mã hóa riêng của tài khoản, gửi qua IPC lúc khởi động, cho các tệp chứa khóa nhà cung cấp đó.
// Không bật mô hình quyền tệp của Node (--permission): upstream kiểm từng thư mục cha của nơi ghi (vd. xuất cấu hình
// từ chối đường dẫn có liên kết mềm) bằng lstat tới tận gốc ổ đĩa, mà Node chỉ cấp quyền đọc theo cả cây con, nên muốn
// cho phép lstat các thư mục cha thì phải cho đọc cả ổ đĩa; khi bị chặn, các hành động ghi tệp của Dock hỏng.
// Rảnh (không còn tab) thì server/prismtransport.ts dừng tiến trình; tiến trình chết bất thường khi còn tab thì
// server/prismtransport.ts mở lại.
import "server-only";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ensureCh1View } from "./prismbuild.mjs";
import { accountKey } from "./providers";

type Json = Record<string, unknown>;
/** Tin tiến trình daemon gửi về (xem đầu server/prismdaemon.mjs). */
export type DaemonMsg =
  | { t: "ready"; pid: number; home: string; configFile: string }
  | { t: "sopen"; sid: number; wsUrl: string }
  | { t: "send"; sid: number; raw: string }
  | { t: "sclose"; sid: number }
  | { t: "ret"; id: number; ok: boolean; v?: unknown; e?: string }
  | { t: "ws"; id: number; op: string; args: Json }
  | { t: "omni"; port: number }
  | { t: "na"; wsUrl: string; what: string }
  | { t: "fatal"; error: string };

const READY_MS = 30_000;
const CALL_MS = 15_000;
const HEAP_MB = Number(process.env.SYNCHRO_PRISM_HEAP_MB) || 384;

// Tệp và thư mục daemon tự ghi trong thư mục cài (rootDir): cấu hình, bộ đệm bundle, nhật ký, khóa pid, bản sao lưu,
// gói tải thêm, bộ đệm cảnh, gói cài sẵn (dist, xem ensurePacks). Mọi thứ khác là liên kết tới cây vendored.
const OWN_FILES = new Set(["config.json", ".bundle-cache.json", ".bundle-cache", "daemon.log", "daemon.log.1",
  ".daemon.pid", "backups", "dlc", ".cache", ".git", ".prism-ch1-view", "dist"]);

/**
 * Thư mục cài trong thư mục của tài khoản: đúng chỗ bộ cài upstream đặt plugin trong thư mục nhà. Không đặt chỗ khác
 * được: phần viết lại câu nhắn (enhancer-service.mjs) tìm hồ sơ AI ở đường dẫn này, còn Dock ghi hồ sơ vào thư mục cài.
 */
export const installDir = (acctDir: string) =>
  path.join(acctDir, "home", ".gemini", "config", "plugins", "obsidian-prism");

/**
 * Thư mục cài Prism của tài khoản. Trên PC, Prism cài vào một thư mục (mã + config.json + tệp trạng thái) và daemon
 * đọc ghi mọi thứ tương đối với thư mục đó (vd. channel-orchestrator ghi <rootDir>/config.json). Ở đây tệp trạng thái
 * là của tài khoản, còn mã là liên kết tới cây vendored dùng chung (không chép, không sửa). Liên kết được làm lại khi
 * cây vendored đổi chỗ (vd. sau một lần deploy).
 */
export function ensureInstallView(acctDir: string, tree: string) {
  const root = installDir(acctDir);
  for (const d of [root, path.join(acctDir, "tmp")]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  const names = new Set(fs.readdirSync(tree).filter((n) => !OWN_FILES.has(n)));
  for (const n of fs.readdirSync(root)) {
    if (OWN_FILES.has(n) || names.has(n)) continue;
    // Liên kết tới tệp mà bản vendored mới không còn: bỏ, như bộ cài upstream dọn tệp cũ khi nâng cấp.
    if (fs.lstatSync(path.join(root, n)).isSymbolicLink()) fs.rmSync(path.join(root, n), { force: true });
  }
  for (const n of names) {
    const p = path.join(root, n), target = path.join(tree, n);
    let cur = "";
    try { cur = fs.readlinkSync(p); }
    catch (e) {
      // Chưa có là bình thường lần đầu; có mà không phải liên kết thì là thứ lạ trong thư mục cài: thay bằng liên kết.
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") fs.rmSync(p, { recursive: true, force: true });
    }
    if (cur === target) continue;
    fs.rmSync(p, { force: true });
    fs.symlinkSync(target, p);
  }
  ensureCh1View(tree, path.join(root, "config.json"));
  ensurePacks(root, tree);
}

/**
 * Gói bàn phím 3D của bảng chọn mô hình. Upstream tải nó từ mạng; daemon ở đây không gọi mạng ra ngoài, và khi không
 * tải được thì chính upstream (installPack) dùng gói nằm ở <thư mục cài>/dist/dlc. Gói để cạnh cây vendored
 * (<cây>-dlc), dựng từ mã của kho Prism (tools/prism-vi/build.mjs). Phải là tệp thật: upstream từ chối gói nằm sau liên
 * kết mềm hay liên kết cứng. Người dùng vẫn tự bấm Cài trong Dock, và upstream vẫn kiểm mã băm từng tệp.
 */
function ensurePacks(root: string, tree: string) {
  const from = `${tree}-dlc`, to = path.join(root, "dist", "dlc");
  if (!fs.existsSync(from)) return;
  fs.mkdirSync(to, { recursive: true, mode: 0o700 });
  const packs = fs.readdirSync(from).filter((n) => n.endsWith(".zip"));
  for (const n of fs.readdirSync(to)) if (!packs.includes(n)) fs.rmSync(path.join(to, n), { recursive: true });
  for (const n of packs) {
    const src = fs.readFileSync(path.join(from, n)), dst = path.join(to, n);
    if (fs.existsSync(dst) && fs.readFileSync(dst).equals(src)) continue;
    fs.writeFileSync(`${dst}.tmp`, src, { mode: 0o600 });
    fs.renameSync(`${dst}.tmp`, dst);
  }
}

const real = (p: string) => {
  try { return fs.realpathSync(p); }
  catch (e) {
    // Chưa có (thư mục sắp tạo): dùng đường dẫn như đã cho.
    console.info("[prism] chưa có đường dẫn thật", p, (e as Error).message);
    return p;
  }
};

/** LANG của tiến trình theo ngôn ngữ trang (thông báo phía máy chủ của upstream đọc ngôn ngữ hệ thống). */
const langOf = (hint: string) => (/^[A-Za-z]{2,3}([-_][A-Za-z0-9]+)?$/.test(hint)
  ? `${hint.replace("-", "_")}.UTF-8` : "C.UTF-8");

/** Môi trường tối thiểu: nhà và tạm là của tài khoản; không có khóa bí mật hay đường dẫn dữ liệu của Synchro. */
export function daemonEnv(acctDir: string, localeHint: string): NodeJS.ProcessEnv {
  const home = path.join(acctDir, "home"), tmp = path.join(acctDir, "tmp");
  return { HOME: home, USERPROFILE: home, TMPDIR: tmp, TMP: tmp, TEMP: tmp, LANG: langOf(localeHint),
    NODE_ENV: "production", PATH: "" } as NodeJS.ProcessEnv;
}

/** Tiến trình daemon của một tài khoản. */
export class AccountDaemon {
  private proc: ChildProcess | null = null;
  private seq = 0;
  private calls = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void; timer: NodeJS.Timeout }>();
  private listeners = new Set<(m: DaemonMsg) => void>();
  private exitFns = new Set<(code: number | null) => void>();
  ready: { pid: number; home: string; configFile: string } | null = null;
  exited = false;

  constructor(readonly o: { uid: string; acctDir: string; tree: string; localeHint: string;
    /** Địa chỉ công khai của cổng xem tệp Omni (route cùng origin), không có "/" cuối. */
    omniBase?: string }) {}

  /** Mở tiến trình và chờ daemon sẵn sàng. */
  start(): Promise<void> {
    // Đường dẫn thật: upstream từ chối ghi vào đường dẫn có thư mục cha là liên kết mềm (vd. xuất cấu hình), nên thư
    // mục cài không được nằm sau một liên kết (vd. DATA_DIR trỏ qua liên kết).
    fs.mkdirSync(this.o.acctDir, { recursive: true, mode: 0o700 });
    const acctDir = real(this.o.acctDir), tree = real(this.o.tree);
    const serverDir = real(path.join(process.cwd(), "server"));
    ensureInstallView(acctDir, tree);
    const args = [`--max-old-space-size=${HEAP_MB}`, path.join(serverDir, "prismdaemon.mjs")];
    const proc = spawn(process.execPath, args, { cwd: installDir(acctDir), env: daemonEnv(acctDir, this.o.localeHint),
      stdio: ["ignore", "pipe", "pipe", "ipc"], serialization: "json" });
    this.proc = proc;
    const tag = `[prism:${this.o.uid.slice(0, 8)}]`;
    // Nhật ký của daemon upstream đã qua redact (logger.mjs) trước khi in; ở đây chỉ gắn nhãn tài khoản.
    const pipe = (s: NodeJS.ReadableStream | null, warn: boolean) => {
      let buf = "";
      s?.setEncoding("utf8");
      s?.on("data", (d: string) => {
        buf += d;
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const l of lines) if (l.trim()) (warn ? console.warn : console.info)(tag, l.slice(0, 2000));
      });
    };
    pipe(proc.stdout, false);
    pipe(proc.stderr, true);
    proc.on("message", (m: DaemonMsg) => this.onMessage(m));
    proc.on("exit", (code, sig) => {
      this.exited = true;
      if (code || sig) console.warn(tag, "daemon dừng", code ?? sig);
      for (const [, c] of this.calls) { clearTimeout(c.timer); c.no(new Error("daemon Prism đã dừng")); }
      this.calls.clear();
      for (const f of this.exitFns) f(code);
    });
    return new Promise<void>((ok, no) => {
      const timer = setTimeout(() => { no(new Error("daemon Prism không khởi động kịp")); this.kill(); }, READY_MS);
      const off = this.on((m) => {
        if (m.t === "ready") { clearTimeout(timer); off(); this.ready = m; ok(); }
        if (m.t !== "fatal") return;
        clearTimeout(timer);
        off();
        no(new Error(`daemon Prism hỏng khi khởi động: ${m.error}`));
      });
      this.onExit(() => { clearTimeout(timer); off(); no(new Error("daemon Prism thoát khi đang khởi động")); });
      proc.on("error", (e) => { clearTimeout(timer); off(); no(e); });
      this.post({ t: "init", rootDir: installDir(acctDir), tree, localeHint: this.o.localeHint,
        omniBase: this.o.omniBase ?? "",
        secretKey: accountKey(this.o.uid, "prism-ai").toString("base64"),
        // Mô hình chạy ngay trên máy chủ (vd. Ollama của máy một người dùng): cổng do quản trị máy chủ khai.
        localPorts: process.env.SYNCHRO_PRISM_LOCAL_PORTS ?? "" });
    });
  }

  private onMessage(m: DaemonMsg) {
    if (m?.t === "ret") {
      const c = this.calls.get(m.id);
      if (!c) return;
      this.calls.delete(m.id);
      clearTimeout(c.timer);
      if (m.ok) c.ok(m.v); else c.no(new Error(m.e ?? "daemon Prism báo lỗi không kèm nội dung"));
      return;
    }
    for (const f of this.listeners) {
      try { f(m); } catch (e) { console.error("[prism] lỗi khi xử lý tin daemon", m?.t, e); }
    }
  }

  on(f: (m: DaemonMsg) => void) { this.listeners.add(f); return () => { this.listeners.delete(f); }; }
  onExit(f: (code: number | null) => void) { this.exitFns.add(f); }

  post(m: Json) {
    if (!this.proc?.connected) return;
    try { this.proc.send(m); }
    catch (e) { console.warn("[prism] không gửi được tới daemon", (e as Error).message); }
  }

  /** Thao tác của máy chủ trên daemon (state, migrate, stop). */
  call<T = unknown>(op: string, args: Json = {}, ms = CALL_MS): Promise<T> {
    if (!this.proc?.connected) return Promise.reject(new Error("daemon Prism không chạy"));
    const id = ++this.seq;
    return new Promise<T>((ok, no) => {
      const timer = setTimeout(() => { this.calls.delete(id); no(new Error(`daemon Prism không trả lời ${op}`)); }, ms);
      this.calls.set(id, { ok: ok as (v: unknown) => void, no, timer });
      this.post({ t: "call", id, op, args });
    });
  }

  kill() {
    if (this.proc && !this.exited) this.proc.kill("SIGKILL");
  }

  /** Dừng như daemon upstream dừng (không lưu trữ khi thoát); không kịp thì giết. */
  async stop() {
    if (!this.proc || this.exited) return;
    await this.call("stop", {}, 8000).catch((e: unknown) => console.warn("[prism] dừng daemon", (e as Error).message));
    this.proc.disconnect?.();
    await new Promise<void>((ok) => {
      if (this.exited) return ok();
      const t = setTimeout(() => { this.kill(); ok(); }, 3000);
      this.onExit(() => { clearTimeout(t); ok(); });
    });
  }
}
