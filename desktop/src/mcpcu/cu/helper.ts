// Trình khách JSON-RPC của synchro-helper (Swift). Helper là tiến trình con của app, nên macOS hỏi và ghi quyền Ghi
// màn hình, Trợ năng, Tự động hóa dưới tên Synchro. Mở lười ở lời gọi đầu, tự mở lại khi helper chết (tối đa 5 lần
// mỗi phút).
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";

// perm: quyền macOS còn thiếu mà người dùng đã từ chối trước đó; cầu nối gửi kèm kết quả để câu trả lời trong chat có
// một dòng ngắn với nút "Mở Cài đặt" (permguard.ts quyết định khi nào gắn).
export type DeskPermRef = { kind: "screen" | "ax" | "automation"; app?: string };
export class HelperError extends Error {
  perm?: DeskPermRef;
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "HelperError";
  }
}

// Cách khắc phục đi kèm lỗi, để model nói lại cho người dùng đúng việc cần làm. Quyền macOS do permguard.ts nói.
const HINT: Record<string, string> = {
  locked: "Mở khóa máy Mac rồi thử lại.",
};

export function explain(code: string, message: string): string {
  return HINT[code] ? `${message}. ${HINT[code]}` : message;
}

export type HelperEvent = { event: string } & Record<string, unknown>;
export type CallOpts = { timeoutMs?: number; signal?: AbortSignal };

export interface HelperApi {
  call<T = unknown>(method: string, params?: Record<string, unknown>, opts?: CallOpts): Promise<T>;
  onEvent(cb: (e: HelperEvent) => void): () => void;
  available(): boolean;
  // Dừng ngay mọi thao tác đang chạy hay đang xếp hàng trong helper (gõ dở, kéo dở, script). Helper xử lý thẳng trên
  // luồng đọc, không chờ việc đang làm xong.
  cancel(): void;
  // Tạm dừng: helper từ chối mọi thao tác chuột, phím, script cho tới khi bỏ tạm dừng, dù tiến trình chính có
  // lỡ gửi.
  pause(on: boolean): void;
  stop(): void;
}

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };

export type HelperOptions = {
  bin: string;
  selfPid: number;
  selfBundles: string[];
  log: (msg: string) => void;
  // Lệnh khác để chạy helper (kiểm thử dùng helper giả viết bằng Node); mặc định chạy thẳng tệp bin.
  argv0?: string[];
};

export class Helper implements HelperApi {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private seq = 0;
  private pending = new Map<number, Pending>();
  private listeners = new Set<(e: HelperEvent) => void>();
  private starts: number[] = [];
  private stopped = false;
  private paused = false;

  constructor(private readonly o: HelperOptions) {}

  available(): boolean {
    return existsSync(this.o.bin);
  }

  onEvent(cb: (e: HelperEvent) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private ensure(): ChildProcessWithoutNullStreams {
    if (this.proc) return this.proc;
    if (this.stopped) throw new HelperError("stopped", "Trình trợ giúp đã dừng");
    if (!this.available()) {
      throw new HelperError("no_helper", "Thiếu trình trợ giúp synchro-helper trong gói ứng dụng");
    }
    const now = Date.now();
    this.starts = this.starts.filter((t) => now - t < 60_000);
    if (this.starts.length >= 5) {
      throw new HelperError("crashing", "Trình trợ giúp dừng liên tục; khởi động lại Synchro rồi thử lại");
    }
    this.starts.push(now);
    const args = ["--self-pid", String(this.o.selfPid)];
    for (const b of this.o.selfBundles) args.push("--self-bundle", b);
    const [cmd, ...pre] = this.o.argv0 ?? [this.o.bin];
    const p = spawn(cmd, [...pre, ...args], { stdio: ["pipe", "pipe", "pipe"] });
    this.proc = p;
    // Helper mới mở lại sau khi chết phải biết app đang tạm dừng.
    if (this.paused) p.stdin.write(JSON.stringify({ method: "pause", params: { on: true } }) + "\n");
    const rl = createInterface({ input: p.stdout });
    rl.on("line", (line) => this.onLine(line));
    p.stderr.on("data", (d: Buffer) => this.o.log(`helper: ${d.toString().trim().slice(0, 500)}`));
    p.on("error", (e) => this.o.log(`helper không chạy được: ${e.message}`));
    p.on("exit", (code, sig) => {
      if (this.proc === p) this.proc = null;
      this.o.log(`helper thoát (mã ${code ?? "-"}, tín hiệu ${sig ?? "-"})`);
      for (const [id, w] of this.pending) {
        clearTimeout(w.timer);
        w.reject(new HelperError("helper_exit", "Trình trợ giúp vừa thoát giữa chừng"));
        this.pending.delete(id);
      }
    });
    return p;
  }

  private onLine(line: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(line) as Record<string, unknown>;
    } catch (e) {
      this.o.log(`helper gửi dòng không phải JSON (${(e as Error).message}): ${line.slice(0, 200)}`);
      return;
    }
    if (typeof msg.event === "string") {
      for (const cb of this.listeners) cb(msg as HelperEvent);
      return;
    }
    const id = typeof msg.id === "number" ? msg.id : -1;
    const w = this.pending.get(id);
    if (!w) return;
    this.pending.delete(id);
    clearTimeout(w.timer);
    const err = msg.error as { code?: string; message?: string } | undefined;
    if (err) {
      const code = err.code ?? "internal";
      w.reject(new HelperError(code, explain(code, err.message ?? "Lỗi không rõ")));
    } else w.resolve(msg.result);
  }

  call<T = unknown>(method: string, params: Record<string, unknown> = {}, opts: CallOpts = {}): Promise<T> {
    if (opts.signal?.aborted) return Promise.reject(new HelperError("aborted", "Đã hủy"));
    let p: ChildProcessWithoutNullStreams;
    try {
      p = this.ensure();
    } catch (e) {
      return Promise.reject(e);
    }
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new HelperError("timeout", `Trình trợ giúp không trả lời ${method} kịp`));
      }, opts.timeoutMs ?? 20_000);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      opts.signal?.addEventListener(
        "abort",
        () => {
          if (!this.pending.delete(id)) return;
          clearTimeout(timer);
          // Hủy phía helper nữa, không chỉ bỏ chờ: nếu không, helper vẫn gõ nốt hay kéo nốt.
          this.cancel();
          reject(new HelperError("aborted", "Đã hủy"));
        },
        { once: true },
      );
      p.stdin.write(JSON.stringify({ id, method, params }) + "\n");
    });
  }

  /** Gửi lệnh điều khiển không cần trả lời; helper chưa chạy thì không có gì để dừng. */
  private control(method: "cancel" | "pause", params: Record<string, unknown> = {}): void {
    const p = this.proc;
    if (!p) return;
    p.stdin.write(JSON.stringify({ method, params }) + "\n");
  }

  cancel(): void {
    this.control("cancel");
  }

  pause(on: boolean): void {
    this.paused = on;
    this.control("pause", { on });
  }

  stop(): void {
    this.stopped = true;
    const p = this.proc;
    this.proc = null;
    if (p) {
      p.stdin.end();
      setTimeout(() => p.kill("SIGTERM"), 500).unref();
    }
  }
}
