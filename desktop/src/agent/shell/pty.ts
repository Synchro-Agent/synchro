// Một tab Terminal: shell đăng nhập thật của người dùng trong một PTY (node-pty), dùng chung cho người dùng (khung
// Terminal) và model (shell_run). Chỉ chạy trong PtyHost (utilityProcess riêng) để lỗi native không làm sập app.
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import * as nodePty from "node-pty";
import { type Launch, type Mark, OscParser, PASSWORD_PROMPT, plain } from "./integration";

export type TabInfo = {
  id: string;
  title: string;
  chat: string | null;
  cwd: string;
  busy: boolean;
  program: string;
  atPrompt: boolean;
  mode: "osc" | "fallback";
  alive: boolean;
  /** Tên shell đăng nhập của tab (zsh…): chương trình tiền cảnh trùng tên này là đang ở shell. */
  shell: string;
  /** Lệnh do model chạy còn đang chạy trong tab (đã quá thời gian chờ của shell_run). */
  model: boolean;
};
export type RunResult =
  | { done: true; output: string; code: number; cwd: string; tab: string }
  | { done: false; output: string; tab: string; cwd: string };

// Mã thoát của lệnh bị Ctrl-C, như shell vẫn trả.
const STOPPED = 130;
const AGAIN_MS = 250;
// Lệnh mới gửi chưa lâu hơn chừng này thì chưa chắc đã thật sự nhận được Ctrl-C đầu.
const FRESH_MS = 1000;
const KEEP = 2_000_000;
const NEED_PROMPT_MS = 5_000;

export class Tab {
  readonly id = crypto.randomBytes(5).toString("hex");
  private pty: nodePty.IPty;
  private parser: OscParser;
  private buf = "";
  private dropped = 0;
  private reads = new Map<string, number>();
  private phase: "start" | "prompt" | "run" = "start";
  private dirty = false;
  private cwd0: string;
  private run: { at: number; start: number | null; cut: boolean; done: (code: number) => void } | null = null;
  private marker: string;
  alive = true;
  cols = 120;
  rows = 32;

  constructor(
    private l: Launch,
    cwd: string,
    readonly title: string,
    readonly chat: string | null,
    private onData: (tab: string, data: string) => void,
    private onExit: (tab: string) => void,
  ) {
    this.cwd0 = cwd;
    this.parser = new OscParser(l.nonce);
    this.marker = `__SYNCHRO_DONE_${l.nonce}`;
    this.pty = nodePty.spawn(l.file, l.args, {
      name: "xterm-256color",
      cwd,
      env: l.env,
      cols: this.cols,
      rows: this.rows,
    });
    this.pty.onData((d) => this.feed(d));
    this.pty.onExit(() => {
      this.alive = false;
      this.run?.done(-1);
      this.onExit(this.id);
    });
    if (l.mode === "fallback") this.phase = "prompt";
  }
  get pid() {
    return this.pty.pid;
  }
  private feed(d: string) {
    const { text, parts } = this.parser.push(d);
    for (const p of parts) {
      if (typeof p === "string") this.append(p);
      else this.mark(p);
    }
    if (this.l.mode === "fallback" && this.run) {
      const m = new RegExp(`${this.marker}_(\\d+)`).exec(plain(this.buf.slice(-4000)));
      if (m) this.run.done(Number(m[1]));
    }
    // Khung Terminal nhận đúng những gì người dùng sẽ thấy: dấu OSC 633 đã được tách ra.
    if (text) this.onData(this.id, text);
  }
  private append(s: string) {
    this.buf += s;
    if (this.buf.length > KEEP) {
      const cut = this.buf.length - KEEP;
      this.buf = this.buf.slice(cut);
      this.dropped += cut;
    }
  }
  private pos() {
    return this.dropped + this.buf.length;
  }
  private slice(from: number, to = this.pos()) {
    return this.buf.slice(Math.max(0, from - this.dropped), Math.max(0, to - this.dropped));
  }
  private mark(m: Mark) {
    if (m.k === "B") {
      this.phase = "prompt";
      this.dirty = false;
      // Ctrl-C đúng lúc shell đang đọc hay sắp chạy dòng lệnh: dòng ấy bị bỏ, chỉ có dấu nhắc mới, không có mã thoát.
      // Có mã thoát (D) trước đó thì lệnh đã xong từ dấu ấy, lời gọi này không đổi gì.
      if (this.run && (this.run.cut || this.run.start !== null)) this.run.done(STOPPED);
    } else if (m.k === "C") {
      this.phase = "run";
      if (this.run) this.run.start = this.pos();
    } else if (m.k === "D") {
      this.phase = "start";
      this.run?.done(m.code);
    } else if (m.k === "P") this.cwd0 = m.cwd;
  }
  /** Phím người dùng gõ ở khung Terminal: ô lệnh không còn trống, model không chen lệnh vào. */
  userInput(s: string) {
    if (this.phase === "prompt") this.dirty = true;
    this.pty.write(s);
  }
  resize(cols: number, rows: number) {
    this.cols = Math.max(2, Math.min(cols | 0, 500));
    this.rows = Math.max(2, Math.min(rows | 0, 300));
    this.pty.resize(this.cols, this.rows);
  }
  info(): TabInfo {
    return {
      id: this.id,
      title: this.title,
      chat: this.chat,
      cwd: this.cwd0,
      busy: this.phase === "run" || !!this.run,
      program: this.pty.process,
      atPrompt: this.ready(),
      mode: this.l.mode,
      alive: this.alive,
      shell: path.basename(this.l.file).replace(/^-/, ""),
      model: !!this.run,
    };
  }
  /** Ở dấu nhắc, ô lệnh trống, không có lệnh nào của model đang chạy. */
  ready() {
    return this.alive && this.phase === "prompt" && !this.dirty && !this.run;
  }
  async waitReady(ms = NEED_PROMPT_MS) {
    const end = Date.now() + ms;
    while (!this.ready() && Date.now() < end && this.alive) await new Promise((r) => setTimeout(r, 50));
    return this.ready();
  }
  get cwd() {
    return this.cwd0;
  }
  /** Chạy lệnh như người dùng gõ (vào lịch sử shell). Quá waitMs thì trả "đang chạy", lệnh vẫn chạy tiếp. */
  async exec(command: string, waitMs: number, signal: AbortSignal): Promise<RunResult> {
    const startAt = this.pos();
    const done = new Promise<number>((ok) => {
      this.run = { at: Date.now(), start: null, cut: false, done: ok };
    });
    // Nhiều dòng hay có Tab: dán theo chế độ dán (bracketed paste) để zsh nhận đúng nguyên văn, Tab không thành
    // tự hoàn thành tên tệp (sẽ đổi lệnh sau khi đã được phân loại).
    const multi = command.includes("\n") || command.includes("\t");
    let line = multi ? `\x1b[200~${command}\x1b[201~` : command;
    if (this.l.mode === "fallback") line += `; printf '\\n${this.marker}_%s\\n' $?`;
    this.pty.write(`${line}\r`);
    const stop = () => this.interrupt();
    signal.addEventListener("abort", stop, { once: true });
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<null>((ok) => {
      timer = setTimeout(() => ok(null), waitMs);
    });
    const code = await Promise.race([done, late]);
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
    const from = this.run?.start ?? startAt;
    const out = plain(this.slice(from))
      .replace(new RegExp(`\\n?${this.marker}_\\d+\\n?`), "\n")
      .trim();
    if (code === null) {
      // Lệnh còn chạy: khi xong, tab trở lại rảnh; đầu ra mới đọc bằng shell_read.
      void done.then(() => {
        this.run = null;
      });
      this.reads.set("model", this.pos());
      return { done: false, output: out, tab: this.id, cwd: this.cwd0 };
    }
    this.run = null;
    this.reads.set("model", this.pos());
    return { done: true, output: out, code, cwd: this.cwd0, tab: this.id };
  }
  /** Đầu ra mới kể từ lần đọc trước của người đọc này. */
  read(who = "model", max = 100_000) {
    const from = this.reads.get(who) ?? Math.max(this.dropped, this.pos() - max);
    this.reads.set(who, this.pos());
    return plain(this.slice(from)).slice(-max);
  }
  /** Màn hình hiện tại cho khung Terminal vừa mở lại (phần cuối của bộ đệm, giữ nguyên mã màu). */
  scrollback(max = 200_000) {
    return this.buf.slice(-max);
  }
  lastLine() {
    const t = plain(this.buf.slice(-2000)).split("\n");
    return t[t.length - 1] ?? "";
  }
  waitingPassword() {
    return PASSWORD_PROMPT.test(this.lastLine());
  }
  send(s: string) {
    this.pty.write(s);
  }
  interrupt() {
    const r = this.run;
    if (r) r.cut = true;
    this.pty.write("\x03");
    if (!r || Date.now() - r.at > FRESH_MS) return;
    // Lệnh vừa gửi: Ctrl-C ấy có thể chỉ xóa mất phím Enter shell chưa đọc, hoặc rơi vào chính shell ngay trước khi
    // lệnh mở. Nhấn thêm một lần để dòng lệnh không nằm lại ở dấu nhắc hay chạy tiếp như chưa có gì.
    setTimeout(() => {
      if (this.alive && this.run === r) this.pty.write("\x03");
    }, AGAIN_MS);
  }
  /** Tạm dừng / khóa máy / Dừng mọi việc: dừng lệnh model đã chạy mà còn đang chạy (R3). */
  async halt(): Promise<string | null> {
    if (!this.run) return null;
    return this.kill();
  }
  /** SIGINT (Ctrl-C), chờ 2 giây, còn chạy thì SIGTERM nhóm tiến trình đang ở tiền cảnh của PTY. */
  async kill() {
    this.interrupt();
    await new Promise((r) => setTimeout(r, 2000));
    if (this.info().program === path.basename(this.l.file)) {
      // Tiền cảnh là chính shell mà vẫn chưa có mã thoát: shell đã bỏ dòng lệnh giữa chừng (bash cũ, shell không có dấu
      // lệnh). Coi như đã dừng, nếu không nơi gọi chờ mãi.
      this.run?.done(STOPPED);
      return "Đã dừng bằng Ctrl-C.";
    }
    const pgid = await foreground(this.pty.pid);
    if (pgid && pgid !== this.pty.pid) {
      try {
        process.kill(-pgid, "SIGTERM");
        return "Đã dừng (SIGTERM).";
      } catch (e) {
        return `Không dừng được: ${(e as Error).message}`;
      }
    }
    return "Đã gửi Ctrl-C.";
  }
  close() {
    try {
      this.pty.kill();
    } catch (e) {
      console.error("[pty] đóng tab:", (e as Error).message);
    }
  }
}

function foreground(pid: number): Promise<number | null> {
  return new Promise((ok) => {
    execFile("ps", ["-o", "tpgid=", "-p", String(pid)], (err, out) => {
      if (err) {
        console.error("[pty] không đọc được nhóm tiến trình:", err.message);
        return ok(null);
      }
      const n = Number.parseInt(String(out).trim(), 10);
      ok(Number.isFinite(n) && n > 0 ? n : null);
    });
  });
}

// node-pty cài từ npm đôi khi mất quyền chạy của spawn-helper (tarball không giữ bit x): mọi lần mở PTY sẽ báo
// "posix_spawnp failed". Sửa một lần lúc khởi động PtyHost.
export function fixSpawnHelper() {
  const dirs = [
    path.join(
      path.dirname(require.resolve("node-pty/package.json")),
      "prebuilds",
      `${process.platform}-${process.arch}`,
    ),
    path.join(path.dirname(require.resolve("node-pty/package.json")), "build", "Release"),
  ];
  for (const d of dirs) {
    const f = path.join(d.replace("app.asar", "app.asar.unpacked"), "spawn-helper");
    try {
      const st = fs.statSync(f);
      if (!(st.mode & 0o111)) fs.chmodSync(f, 0o755);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error("[pty] spawn-helper:", (e as Error).message);
    }
  }
}
