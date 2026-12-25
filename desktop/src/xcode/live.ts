// Đường sống tới máy giả lập: mỗi máy một tiến trình synchro-sim (native/sim) gửi hình liên tục và nhận chạm, phím ngay
// lúc tay đang di. Nhiều khung cùng xem một máy thì chung một tiến trình. Helper hỏng (Xcode đổi nội tình, máy ảo lạ)
// thì nơi gọi nhận LiveOff và tự đi đường dự phòng: ảnh chụp của simctl và trình điều khiển XCUITest.
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import type { XcodeEnv } from "./env";
import { frameHead, Unpacker } from "./wire";

/** ready: đang chạy. waiting: máy chưa bật hoặc đang tắt. off: không dùng được, why nói vì sao. */
export type LiveState = "idle" | "starting" | "ready" | "waiting" | "off";
export type LiveInfo = {
  /** Cỡ gốc của màn hình, điểm ảnh, cầm dọc. */
  w: number;
  h: number;
  turn: number;
  source: string;
  touch: boolean;
  keys: boolean;
  paste: boolean;
  tree: boolean;
};
export type LiveEvent = { udid: string } & (
  | { type: "state"; state: LiveState; why: string }
  | { type: "turn"; turn: number }
  /** Cử chỉ soạn sẵn đang chạy tới đâu (phần của màn hình gốc, 0…1), để khung vẽ chấm chạm. */
  | { type: "touch"; phase: "down" | "move" | "up"; p: number[] });
export type Viewer = {
  /** Đã vẽ xong khung này: helper mới gửi tiếp. */
  ack(seq: number): void;
  /** Cạnh dài cần xem, điểm ảnh thật của màn hình Mac. 0: đang bị che, thôi gửi. */
  size(max: number): void;
  /** Bộ giải nén vừa mở lại: gửi lại từ một khung trọn vẹn. */
  restart(): void;
  close(): void;
};
export type LiveDeps = {
  /** Đường dẫn synchro-sim; "" khi bản này không kèm. */
  bin: string;
  xcode(): XcodeEnv;
  spawn?: typeof spawn;
  startMs?: number;
  idleMs?: number;
  opMs?: number;
};
/** Đường sống không dùng được lúc này: nơi gọi đi đường dự phòng. */
export class LiveOff extends Error {}
/** Lệnh đã tới máy mà không có trả lời: có thể đã chạy, làm lại bằng đường khác là chạm hai lần. */
export class LiveLost extends Error {}
/** Máy nhận lệnh nhưng từ chối (mã của helper): không phải lý do để đi đường khác. */
export class LiveRefused extends Error {
  constructor(readonly code: string, message: string) { super(message || code); }
}

type Reply = Record<string, unknown>;
type Seat = { sink: (b: Buffer) => void; max: number; key: boolean; sent: number; acked: number };
const START_MS = 45_000;
// Không ai xem, không ai dùng: đóng helper để trả bộ nhớ.
const IDLE_MS = 3 * 60_000;
const OP_MS = 20_000;
// Chữ gõ từng phím: máy đang bận thì mỗi ký tự có khi mất hơn chục mili giây.
const CHAR_MS = 15;
// Dán chữ chờ được app đang bận: 5 giây đọc ô, 8 giây đặt bảng nhớ tạm, 12 giây cho chữ vào.
const PASTE_MS = 10_000;
// Helper không chịu thoát khi được bảo thì giết, để app đóng xong là không còn tiến trình nào.
const EXIT_MS = 1000;
// Khung xem chậm hơn khung khác chừng này gói thì tạm thôi nhận, chờ tới khung trọn vẹn sau.
const BEHIND = 8;
// Hỏng nhiều lần liền: thôi thử, để đường dự phòng làm việc cho tới khi người dùng bấm thử lại hay đổi Xcode.
const CRASHES = 3;
const CRASH_MS = 60_000;

class Helper {
  state: LiveState = "idle";
  why = "";
  info: LiveInfo | null = null;
  readonly seats = new Set<Seat>();
  private child: ChildProcess | null = null;
  private seq = 0;
  private wait = new Map<number, { ok(r: Reply | Buffer): void; fail(e: Error): void; timer: NodeJS.Timeout }>();
  private opening: { ok(): void; fail(e: Error): void }[] = [];
  private timer: NodeJS.Timeout | null = null;
  private idle: NodeJS.Timeout | null = null;
  private crashes: number[] = [];
  private dev = "";
  private err = "";
  private shown = "";

  constructor(private d: LiveDeps, readonly udid: string, private emit: (e: LiveEvent) => void) {}

  private set(state: LiveState, why = "") {
    if (this.state === state && this.why === why) return;
    this.state = state;
    this.why = why;
    this.emit({ udid: this.udid, type: "state", state, why });
  }

  /** Mở nếu chưa mở; xong khi hình và chạm dùng được. */
  open(): Promise<void> {
    const dev = this.d.xcode().dev;
    // Người dùng vừa đổi sang Xcode khác: helper đang giữ khung của bản cũ.
    if (this.dev && dev && dev !== this.dev) {
      this.crashes = [];
      void this.stop("idle");
    }
    this.rest();
    if (this.state === "ready") return Promise.resolve();
    if (this.state === "off" && this.crashes.length >= CRASHES) return Promise.reject(new LiveOff(this.why));
    const p = new Promise<void>((ok, fail) => { this.opening.push({ ok, fail }); });
    if (!this.child) this.start(dev);
    if (this.opening.length) this.arm();
    return p;
  }
  private arm() {
    if (this.timer) return;
    // Máy đã bật mà helper còn đang chờ tin: chỉ là chậm một nhịp, không phải cả lần mở.
    const ms = this.state === "waiting" ? Math.min(5000, this.d.startMs ?? START_MS) : this.d.startMs ?? START_MS;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.settle(new LiveOff("Máy giả lập chưa trả lời."));
    }, ms);
  }
  private settle(e?: Error) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (const o of this.opening.splice(0)) {
      if (e) o.fail(e);
      else o.ok();
    }
  }

  private start(dev: string) {
    if (!dev || !fs.existsSync(this.d.bin)) {
      this.set("off", dev ? "Bản này không kèm phần xem trực tiếp." : "Máy chưa có Xcode.");
      this.settle(new LiveOff(this.why));
      return;
    }
    this.dev = dev;
    this.err = "";
    this.set("starting");
    // Môi trường tối thiểu: helper không cần biết gì khác của người dùng.
    const c = (this.d.spawn ?? spawn)(this.d.bin, ["--developer-dir", dev, "--udid", this.udid],
      { stdio: ["pipe", "pipe", "pipe"], env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME ?? "",
        TMPDIR: process.env.TMPDIR ?? "", LANG: "en_US.UTF-8" } });
    this.child = c;
    const un = new Unpacker((p) => {
      if (this.child !== c) return;
      if (p.kind === "frame") this.fan(p.bytes);
      else if (p.kind === "bytes") this.done(p.id, p.bytes);
      else this.hear(p.body);
    });
    c.stdout!.on("data", (b: Buffer) => {
      try {
        un.push(b);
      } catch (e) {
        console.warn("[sim]", (e as Error).message);
        c.kill("SIGKILL");
      }
    });
    c.stderr!.on("data", (b: Buffer) => { this.err = (this.err + String(b)).slice(-2000); });
    c.stdin!.on("error", (e) => console.warn("[sim] gửi lệnh cho helper:", e.message));
    c.on("error", (e) => { this.err += e.message; this.gone(c, null, null); });
    c.on("exit", (code, signal) => this.gone(c, code, signal));
  }
  private gone(c: ChildProcess, code: number | null, signal: NodeJS.Signals | null) {
    if (this.child !== c) return;
    this.child = null;
    this.info = null;
    this.drain(new LiveLost("Máy giả lập vừa ngắt kết nối."));
    const now = Date.now();
    this.crashes = [...this.crashes.filter((t) => now - t < CRASH_MS), now];
    const why = this.why || `synchro-sim ${signal ?? code ?? ""}`.trim();
    console.warn("[sim] helper dừng:", signal ?? code, this.err.trim().split("\n").at(-1) ?? "");
    const again = this.crashes.length < CRASHES && (this.seats.size > 0 || this.opening.length > 0);
    if (!again) {
      this.set("off", why);
      this.settle(new LiveOff(why));
      return;
    }
    this.set("starting");
    setTimeout(() => {
      if (!this.child && this.state === "starting") this.start(this.d.xcode().dev);
    }, 400 * this.crashes.length).unref();
  }
  private drain(e: Error) {
    for (const w of this.wait.values()) {
      clearTimeout(w.timer);
      w.fail(e);
    }
    this.wait.clear();
  }

  private hear(m: Reply) {
    if (typeof m.id === "number") return this.done(m.id, m);
    switch (m.ev) {
      case "ready": {
        const s = m.screen as { w: number; h: number; turn: number; source: string };
        this.info = { w: s.w, h: s.h, turn: s.turn, source: s.source, touch: m.touch === true, keys: m.keys === true,
          paste: m.paste === true, tree: m.tree === true };
        this.shown = "";
        for (const v of this.seats) v.key = true;
        this.set("ready");
        this.settle();
        return this.view();
      }
      case "gone":
        this.info = null;
        this.drain(new LiveLost("Máy giả lập vừa tắt."));
        this.set("waiting");
        // Máy tắt: không có gì để chờ. Lúc nó bật lại helper tự nghe và báo ready.
        if (m.why !== "busy") this.settle(new LiveOff("Máy giả lập chưa bật."));
        return;
      case "turn":
        if (this.info?.turn === m.turn) return;
        if (this.info) this.info.turn = Number(m.turn);
        return this.emit({ udid: this.udid, type: "turn", turn: Number(m.turn) });
      case "touch":
        return this.emit({ udid: this.udid, type: "touch", phase: m.phase as "down", p: m.p as number[] });
      case "fatal":
        // Xcode này không có những gì helper cần: mở lại cũng thế.
        this.why = `${String(m.code)} ${String(m.message ?? "")}`.trim();
        if (m.code !== "no_screen" && m.code !== "no_service") this.crashes = Array(CRASHES).fill(Date.now());
        return;
      default:
        console.warn("[sim] helper báo:", JSON.stringify(m).slice(0, 300));
    }
  }
  private done(id: number, r: Reply | Buffer) {
    const w = this.wait.get(id);
    if (!w) return;
    this.wait.delete(id);
    clearTimeout(w.timer);
    if (!Buffer.isBuffer(r) && typeof r.error === "string") w.fail(new LiveRefused(r.error, String(r.message ?? "")));
    else w.ok(r);
  }

  /** Lệnh không cần trả lời (điểm chạm đang di, báo đã nhận khung). */
  post(op: Reply) {
    if (this.child?.stdin?.writable) this.child.stdin.write(`${JSON.stringify(op)}\n`);
  }
  async ask(op: Reply, limit?: number): Promise<Reply | Buffer> {
    const ms = limit ?? (this.d.opMs ?? OP_MS)
      + (typeof op.text === "string" ? PASTE_MS + op.text.length * CHAR_MS : 0);
    await this.open();
    const id = ++this.seq;
    return new Promise((ok, fail) => {
      const timer = setTimeout(() => {
        this.wait.delete(id);
        // Cử chỉ hay chữ còn đang chạy nốt sẽ lẫn vào thao tác sau: dừng nó trước.
        if (op.op === "gesture" || op.op === "text") this.post({ op: "cancel" });
        fail(new LiveLost("Máy giả lập không phản hồi."));
      }, ms);
      this.wait.set(id, { ok, fail, timer });
      this.post({ ...op, id });
    });
  }

  // ---- Người xem
  /** Cỡ gửi ra là cỡ lớn nhất trong các khung đang xem; không ai xem thì helper nghỉ hẳn. */
  private view() {
    if (this.state !== "ready") return;
    const max = Math.max(0, ...[...this.seats].map((s) => s.max));
    const now = `${max}`;
    if (now === this.shown) return;
    this.shown = now;
    this.post({ op: "view", on: max > 0, max });
  }
  private fan(b: Buffer) {
    const h = frameHead(b);
    let took = false;
    for (const s of this.seats) {
      if (!s.max || (s.key && !h.key)) continue;
      if (!h.key && s.sent - s.acked > BEHIND) {
        s.key = true;
        continue;
      }
      if (h.key) s.acked = h.seq - 1;
      s.key = false;
      s.sent = h.seq;
      took = true;
      s.sink(b);
    }
    // Không khung nào nhận được: vẫn phải báo, nếu không helper chờ mãi.
    if (!took) this.post({ op: "ack", seq: h.seq });
    if ([...this.seats].some((s) => s.max && s.key)) this.rekey();
  }
  private keyed: NodeJS.Timeout | null = null;
  private rekey() {
    this.keyed ??= setTimeout(() => {
      this.keyed = null;
      this.post({ op: "key_frame" });
    }, 60);
  }
  watch(max: number, sink: (b: Buffer) => void): Viewer {
    const s: Seat = { sink, max, key: true, sent: 0, acked: 0 };
    this.seats.add(s);
    this.rest();
    this.view();
    this.rekey();
    return {
      ack: (seq) => {
        if (seq <= s.acked) return;
        s.acked = seq;
        this.post({ op: "ack", seq });
      },
      size: (n) => {
        const back = !s.max && n > 0;
        s.max = Math.max(0, Math.min(8192, Math.round(n)));
        if (back) s.key = true;
        this.view();
        if (back) this.rekey();
      },
      restart: () => { s.key = true; this.rekey(); },
      close: () => {
        this.seats.delete(s);
        this.view();
        this.rest();
      },
    };
  }

  /** Hẹn giờ nghỉ; mỗi lần dùng thì hẹn lại. */
  private rest() {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    if (this.seats.size) return;
    this.idle = setTimeout(() => {
      if (!this.seats.size && !this.wait.size) void this.stop("idle");
    }, this.d.idleMs ?? IDLE_MS);
    this.idle.unref();
  }
  /** Gửi lại từ một khung trọn vẹn cho mọi khung đang xem. */
  refresh() {
    for (const s of this.seats) s.key = true;
    if (this.seats.size) this.rekey();
  }
  retry() {
    this.crashes = [];
    if (this.state === "off") this.set("idle");
  }
  /** Đóng helper: stdin đóng thì nó tự nhấc ngón và thoát; quá giờ mới phải giết. */
  stop(state: LiveState = "idle"): Promise<void> {
    const c = this.child;
    this.child = null;
    this.info = null;
    this.dev = "";
    if (this.keyed) clearTimeout(this.keyed);
    this.keyed = null;
    this.drain(new LiveLost("Đã dừng."));
    this.settle(new LiveOff("Đã dừng."));
    this.set(state);
    if (!c || c.exitCode !== null || c.signalCode !== null || !c.pid) return Promise.resolve();
    c.stdin?.end();
    return new Promise((ok) => {
      const t = setTimeout(() => c.kill("SIGKILL"), EXIT_MS);
      c.once("exit", () => {
        clearTimeout(t);
        ok();
      });
    });
  }
}

/** Mọi đường sống của app. */
export class Live {
  private all = new Map<string, Helper>();
  private subs = new Set<(e: LiveEvent) => void>();
  constructor(private d: LiveDeps) {}

  on(f: (e: LiveEvent) => void) { this.subs.add(f); return () => this.subs.delete(f); }
  private of(udid: string) {
    let h = this.all.get(udid);
    if (!h) {
      h = new Helper(this.d, udid, (e) => { for (const f of this.subs) f(e); });
      this.all.set(udid, h);
    }
    return h;
  }
  /** Bản này có kèm helper không. */
  bin() { return !!this.d.bin && fs.existsSync(this.d.bin); }
  state(udid: string): { state: LiveState; why: string } {
    const h = this.all.get(udid);
    return { state: h?.state ?? "idle", why: h?.why ?? "" };
  }
  info(udid: string) { return this.all.get(udid)?.info ?? null; }
  open(udid: string) { return this.of(udid).open(); }
  async ask<T = Reply>(udid: string, op: Reply, ms?: number) { return await this.of(udid).ask(op, ms) as T; }
  async bytes(udid: string, op: Reply) {
    const b = await this.of(udid).ask(op);
    if (!Buffer.isBuffer(b)) throw new LiveOff("Máy giả lập không trả ảnh.");
    return b;
  }
  post(udid: string, op: Reply) { this.all.get(udid)?.post(op); }
  watch(udid: string, max: number, sink: (b: Buffer) => void) { return this.of(udid).watch(max, sink); }
  /** Người dùng bấm thử lại, hay Xcode vừa đổi. */
  retry(udid?: string) { for (const [k, h] of this.all) if (!udid || k === udid) h.retry(); }
  refresh() { for (const h of this.all.values()) h.refresh(); }
  async stopAll() { await Promise.all([...this.all.values()].map((h) => h.stop())); }
}
