// Trình điều khiển máy giả lập: gói kiểm thử giao diện nhỏ (simdriver/) chạy trên chính máy giả lập, nhận lệnh chạm,
// vuốt, gõ qua một kết nối trong máy. Dựng một lần cho mỗi bản Xcode bằng Xcode của người dùng, rồi chạy khi cần: lần
// đầu chờ khoảng một phút, các lần sau vài giây. Mỗi máy giả lập một tiến trình, tự tắt khi Synchro đóng.
import { type ChildProcess, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { major, type XcodeEnv } from "./env";
import { reason, type Runner } from "./run";

export type DriverOp = { op: string } & Record<string, unknown>;
export type DriverOut = { error?: string; app?: string; list?: Node[] };
export type Node = { t: number; l: string; i: string; v: string; on: boolean; f: [number, number, number, number] };
export type DriverState = "off" | "building" | "starting" | "ready";
export type DriverDeps = {
  run: Runner;
  env(): Promise<Record<string, string>>;
  xcode(): XcodeEnv;
  cache: string;
  /** Thư mục mã nguồn của gói (dist/main/xcode/simdriver, có thể nằm trong app.asar). */
  source: string;
  /** Thời gian chờ máy giả lập mở gói. */
  startMs?: number;
};
const PING_MS = 20_000;
const START_MS = 180_000;
const OP_MS = 60_000;

/** Đọc đệ quy bằng fs của tiến trình chính: xcodebuild là tiến trình ngoài, không đọc được bên trong app.asar. */
async function copy(from: string, to: string) {
  await fs.promises.mkdir(to, { recursive: true });
  for (const e of await fs.promises.readdir(from, { withFileTypes: true })) {
    const [a, b] = [path.join(from, e.name), path.join(to, e.name)];
    if (e.isDirectory()) await copy(a, b);
    else await fs.promises.writeFile(b, await fs.promises.readFile(a));
  }
}
async function stamp(dir: string): Promise<string> {
  const h = crypto.createHash("sha256");
  for (const f of (await fs.promises.readdir(dir, { recursive: true })).map(String).sort()) {
    const p = path.join(dir, f);
    if ((await fs.promises.stat(p)).isFile()) h.update(f).update(await fs.promises.readFile(p));
  }
  return h.digest("hex").slice(0, 12);
}
const freePort = () => new Promise<number>((ok, fail) => {
  const s = net.createServer().once("error", fail);
  s.listen(0, "127.0.0.1", () => {
    const { port } = s.address() as net.AddressInfo;
    s.close(() => ok(port));
  });
});

const none = (e: NodeJS.ErrnoException): string[] => {
  if (e.code !== "ENOENT") console.warn("[sim] gói điều khiển:", e.message);
  return [];
};

/** Gói đã dựng dùng chung cho mọi máy giả lập. */
export class DriverKit {
  private building: Promise<string> | null = null;
  constructor(readonly d: DriverDeps) {}

  /** Tệp .xctestrun của bản Xcode đang dùng; dựng nếu chưa có. onBuild: báo là phải dựng (lâu hơn hẳn). */
  async testrun(onBuild: () => void): Promise<string> {
    const x = this.d.xcode();
    if (major(x) < 15) throw new Error("Cần Xcode 15 trở lên để bấm và gõ vào máy giả lập.");
    const name = `driver-${x.build || x.version}-${await stamp(this.d.source)}`;
    const dir = path.join(this.d.cache, name);
    const have = await this.find(dir);
    if (have) return have;
    onBuild();
    this.building ??= this.build(dir, name).finally(() => { this.building = null; });
    return this.building;
  }
  private async find(dir: string) {
    const prod = path.join(dir, "Build/Products");
    const list = await fs.promises.readdir(prod).catch(none);
    const f = list.find((n) => n.endsWith(".xctestrun"));
    return f && fs.existsSync(path.join(dir, ".ok")) ? path.join(prod, f) : null;
  }
  private async build(dir: string, name: string): Promise<string> {
    const x = this.d.xcode();
    // Bản của Xcode cũ hay của Synchro cũ: chỉ giữ bản đang dùng.
    for (const n of await fs.promises.readdir(this.d.cache).catch(none))
      if (/^driver-(?!run-)/.test(n) && n !== name)
        await fs.promises.rm(path.join(this.d.cache, n), { recursive: true, force: true });
    await fs.promises.rm(dir, { recursive: true, force: true });
    await copy(this.d.source, path.join(dir, "src"));
    const r = await this.d.run(path.join(x.dev, "usr/bin/xcodebuild"), ["build-for-testing",
      "-project", path.join(dir, "src/Driver.xcodeproj"), "-scheme", "Driver",
      "-destination", "generic/platform=iOS Simulator", "-derivedDataPath", dir,
      `ARCHS=${process.arch === "arm64" ? "arm64" : "x86_64"}`],
    { env: { ...(await this.d.env()), DEVELOPER_DIR: x.dev }, timeout: 600_000 });
    if (r.code !== 0) throw new Error(`Không dựng được phần điều khiển máy giả lập: ${reason(r)}`);
    await fs.promises.writeFile(path.join(dir, ".ok"), "");
    // Chỉ giữ sản phẩm (dưới 2 MB); bộ đệm biên dịch của Xcode nặng gấp mấy chục lần.
    const waste = (await fs.promises.readdir(dir)).filter((n) => n !== "Build" && n !== ".ok");
    for (const n of [...waste, "Build/Intermediates.noindex"])
      await fs.promises.rm(path.join(dir, n), { recursive: true, force: true });
    const f = await this.find(dir);
    if (!f) throw new Error("Không dựng được phần điều khiển máy giả lập: Xcode không tạo tệp chạy.");
    return f;
  }
}

/** Trình điều khiển của một máy giả lập. Lệnh chạy lần lượt: gói chỉ làm một thao tác một lúc. */
export class Driver {
  state: DriverState = "off";
  private child: ChildProcess | null = null;
  private sock: net.Socket | null = null;
  private starting: Promise<void> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private wait = new Map<number, (r: DriverOut) => void>();
  private seq = 0;
  private ping: NodeJS.Timeout | null = null;
  private log = "";
  private ended = false;
  /** Thư mục của các xcodebuild chưa thoát hẳn. */
  private runs = new Set<string>();
  constructor(private kit: DriverKit, readonly udid: string, private changed: (s: DriverState) => void) {}

  private set(s: DriverState) {
    if (this.state === s) return;
    this.state = s;
    this.changed(s);
  }

  call(op: DriverOp): Promise<DriverOut> {
    const job = this.queue.then(async () => {
      await this.ready();
      try {
        return await this.send(op);
      } catch (e) {
        // Hết giờ mà gói vẫn sống: thao tác có thể đã tới máy, làm lại là chạm hai lần.
        if (this.sock && !this.sock.destroyed) throw e;
        // Gói vừa chết (máy giả lập khởi động lại, người dùng chạy kiểm thử): mở lại đúng một lần.
        console.warn("[sim] mở lại trình điều khiển:", (e as Error).message);
        this.drop();
        await this.ready();
        return this.send(op);
      }
    });
    this.queue = job.catch(() => undefined);
    return job;
  }
  ready(): Promise<void> {
    if (this.ended) return Promise.reject(new Error("Trình điều khiển đã tắt."));
    if (this.state === "ready") return Promise.resolve();
    this.starting ??= this.start().catch((e: Error) => {
      this.drop();
      throw e;
    }).finally(() => { this.starting = null; });
    return this.starting;
  }

  private async start() {
    this.set("starting");
    const run = await this.kit.testrun(() => this.set("building"));
    this.set("starting");
    const port = await freePort();
    const token = crypto.randomBytes(24).toString("hex");
    const x = this.kit.d.xcode();
    // Mỗi lần chạy một thư mục riêng: xcodebuild cũ còn đang thoát thì chỉ dọn thư mục của chính nó.
    const mine = `driver-run-${this.udid}`;
    for (const n of await fs.promises.readdir(this.kit.d.cache).catch(none))
      if (n.startsWith(mine) && !this.runs.has(n))
        await fs.promises.rm(path.join(this.kit.d.cache, n), { recursive: true, force: true });
    const name = `${mine}-${crypto.randomBytes(4).toString("hex")}`;
    const res = path.join(this.kit.d.cache, name);
    this.log = "";
    // xcodebuild chỉ chuyển cho gói những biến có tiền tố TEST_RUNNER_. Không nhân bản máy: chạy đúng máy đang xem.
    if (this.ended) throw new Error("Trình điều khiển đã tắt.");
    const c = spawn(path.join(x.dev, "usr/bin/xcodebuild"), ["test-without-building", "-xctestrun", run,
      "-destination", `platform=iOS Simulator,id=${this.udid}`, "-parallel-testing-enabled", "NO",
      "-derivedDataPath", res, "-resultBundlePath", path.join(res, "run.xcresult")], {
      env: { ...(await this.kit.d.env()), DEVELOPER_DIR: x.dev, TEST_RUNNER_SYNCHRO_SIM_PORT: String(port),
        TEST_RUNNER_SYNCHRO_SIM_TOKEN: token },
      stdio: ["ignore", "pipe", "pipe"] });
    this.child = c;
    this.runs.add(name);
    const note = (b: Buffer) => { this.log = (this.log + String(b)).slice(-8000); };
    c.stdout.on("data", note);
    c.stderr.on("data", note);
    let gone = false;
    c.on("error", (e) => { gone = true; this.runs.delete(name); note(Buffer.from(`error: ${e.message}\n`)); });
    c.on("exit", () => {
      gone = true;
      if (this.child === c) this.drop();
      this.runs.delete(name);
      fs.promises.rm(res, { recursive: true, force: true })
        .catch((e: Error) => console.warn("[sim] dọn kết quả của trình điều khiển:", e.message));
    });
    const end = Date.now() + (this.kit.d.startMs ?? START_MS);
    while (Date.now() < end) {
      if (gone) {
        const why = reason({ code: 1, out: this.log, err: "" });
        throw new Error(`Máy giả lập không mở được phần điều khiển: ${why}`);
      }
      const s = await this.dial(port, token);
      if (s) {
        this.sock = s;
        this.set("ready");
        this.ping = setInterval(() => void this.send({ op: "ping" })
          .catch((e: Error) => console.warn("[sim] trình điều khiển không trả lời:", e.message)), PING_MS);
        return;
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    throw new Error("Máy giả lập không mở được phần điều khiển: quá thời gian chờ.");
  }

  /** Nối và thử một lệnh rỗng; null khi gói chưa nghe. */
  private dial(port: number, token: string): Promise<net.Socket | null> {
    return new Promise((ok) => {
      const s = net.connect(port, "127.0.0.1");
      let buf = "";
      const no = () => { s.destroy(); ok(null); };
      s.setTimeout(5000, no);
      s.on("error", (e: NodeJS.ErrnoException) => {
        if (e.code !== "ECONNREFUSED") console.warn("[sim] nối trình điều khiển:", e.message);
        no();
      });
      s.on("close", () => {
        ok(null);
        if (this.sock === s) this.drop();
      });
      s.on("data", (d) => {
        buf += String(d);
        for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          this.hear(line, () => { s.setTimeout(0); ok(s); });
        }
      });
      s.on("connect", () => s.write(`${JSON.stringify({ token })}\n${JSON.stringify({ op: "ping", id: 0 })}\n`));
    });
  }
  private hear(line: string, first: () => void) {
    try {
      const { id, ...r } = JSON.parse(line) as DriverOut & { id: number };
      if (id === 0) return first();
      this.wait.get(id)?.(r);
      this.wait.delete(id);
    } catch (e) {
      console.warn("[sim] trả lời lạ từ trình điều khiển:", (e as Error).message);
    }
  }
  private send(op: DriverOp): Promise<DriverOut> {
    const s = this.sock;
    if (!s || s.destroyed) return Promise.reject(new Error("Trình điều khiển đã tắt."));
    const id = ++this.seq;
    return new Promise((ok, fail) => {
      const t = setTimeout(() => {
        this.wait.delete(id);
        fail(new Error("Máy giả lập không phản hồi."));
      }, OP_MS);
      const end = (r: DriverOut) => {
        clearTimeout(t);
        if (r.error === "gone") fail(new Error("Trình điều khiển đã tắt."));
        else ok(r);
      };
      this.wait.set(id, end);
      s.write(`${JSON.stringify({ ...op, id })}\n`);
    });
  }
  /** App đang đóng: thao tác còn dở không được mở lại trình điều khiển. */
  end() {
    this.ended = true;
    this.drop();
  }
  /** Tắt và trả máy giả lập về như cũ (trước khi chạy kiểm thử của dự án). */
  drop() {
    if (this.ping) clearInterval(this.ping);
    this.ping = null;
    const [c, s] = [this.child, this.sock];
    this.child = null;
    this.sock = null;
    for (const f of this.wait.values()) f({ error: "gone" });
    this.wait.clear();
    s?.destroy();
    if (c && c.exitCode === null) c.kill("SIGINT");
    this.set("off");
  }
}
