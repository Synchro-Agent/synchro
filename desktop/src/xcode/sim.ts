// Máy giả lập iOS: bật, tắt, xem màn hình, chạm, gõ, xoay, đổi giao diện, mở liên kết, quay phim, đọc nhật ký. Khung
// Xcode và công cụ của model dùng chung. Xem bằng ảnh chụp của simctl nên không cần cửa sổ máy giả lập nào mở và không
// cần quyền ghi màn hình; chạm và gõ đi qua trình điều khiển (driver.ts), idb là đường dự phòng khi máy đã có sẵn.
import { type ChildProcess, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseSims, type SimDevice } from "./dest";
import { Driver, DriverKit, type DriverDeps, type DriverOut, type DriverState } from "./driver";
import { reason, type RunOut } from "./run";
import type { Xcode } from "./service";

/** Hướng máy theo UIDeviceOrientation của Apple. */
export type Orient = "portrait" | "portraitUpsideDown" | "landscapeRight" | "landscapeLeft";
const ORIENT: Record<Orient, number> = { portrait: 1, portraitUpsideDown: 2, landscapeLeft: 3, landscapeRight: 4 };
// Góc xoay (theo chiều kim đồng hồ) để ảnh gốc của máy hiện như đang cầm.
const TURN: Record<Orient, number> = { portrait: 0, landscapeRight: 90, portraitUpsideDown: 180, landscapeLeft: 270 };
export type Size = { w: number; h: number };
export type Point = { x: number; y: number };
export type Shot = { jpeg: Buffer; native: Size; turn: number };
export type Button = "home" | "lock" | "rotate_left" | "rotate_right";
export type Look = { appearance: string; contrast: string; text: string };
export type SimsDeps = DriverDeps & {
  x: Xcode;
  /** Nơi tạm giữ ảnh chụp. */
  tmp?: string;
  /** idb của máy, nếu người dùng đã cài (tìm trong PATH của họ). */
  idb?: () => Promise<string | null>;
};
export type Recording = { file: string; seconds: number };

// Tối đa mười phút: quên bấm dừng thì không đầy ổ đĩa.
const REC_MAX = 10 * 60_000;
const SYSTEM_APPS = ["com.apple.mobilesafari", "com.apple.Preferences", "com.apple.mobileslideshow", "com.apple.Maps",
  "com.apple.MobileAddressBook", "com.apple.mobilecal", "com.apple.reminders", "com.apple.shortcuts"];

/** Cỡ ảnh JPEG từ đầu tệp, không giải mã. */
export function jpegSize(b: Buffer): Size {
  for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc)
      return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error("Ảnh chụp của máy giả lập bị hỏng.");
}
/** Cỡ hiện trên khung (đã xoay). */
export const shown = (s: Size, turn: number): Size => (turn % 180 ? { w: s.h, h: s.w } : s);
/** Điểm trên màn hình đang hiện → điểm trên màn hình gốc của máy (cầm dọc). s: cỡ gốc theo điểm. */
export function toNative(p: Point, s: Size, turn: number): Point {
  if (turn === 90) return { x: p.y, y: s.h - p.x };
  if (turn === 180) return { x: s.w - p.x, y: s.h - p.y };
  if (turn === 270) return { x: s.w - p.y, y: p.x };
  return p;
}
/** Hướng kế tiếp khi xoay. iPhone không có tư thế lộn ngược nên bỏ qua. */
export function nextOrient(o: Orient, dir: "left" | "right", pad: boolean): Orient {
  const ring: Orient[] = pad ? ["portrait", "landscapeLeft", "portraitUpsideDown", "landscapeRight"]
    : ["portrait", "landscapeLeft", "landscapeRight"];
  const i = Math.max(0, ring.indexOf(o));
  return ring[(i + (dir === "left" ? 1 : ring.length - 1)) % ring.length];
}
/** Mã gói trong kết quả listapps: app của người dùng trước, app hệ thống sau. */
export function parseApps(out: string): string[] {
  const user: string[] = [];
  for (const m of out.matchAll(/^ {4}"?([\w.-]+)"? = +\{([\s\S]*?)^ {4}\};/gm))
    if (/ApplicationType = User;/.test(m[2]) && !m[1].startsWith("nz.net.synchro.desktop.simdriver")) user.push(m[1]);
  return user;
}

export class Sims {
  private kit: DriverKit;
  private drivers = new Map<string, Driver>();
  private orients = new Map<string, Orient>();
  private scales = new Map<string, number>();
  private shots = new Map<string, Promise<Shot>>();
  private opened = new Map<string, string[]>();
  private recs = new Map<string, { file: string; at: number; child: ChildProcess; end: Promise<void>;
    timer: NodeJS.Timeout }>();
  private picked = new Map<string, string>();
  private subs = new Set<(udid: string) => void>();
  readonly states = new Map<string, DriverState>();

  constructor(private d: SimsDeps) { this.kit = new DriverKit(d); }

  /** Trạng thái của một máy đổi: đang chuẩn bị trình điều khiển, đang quay, vừa xoay. */
  onChange(f: (udid: string) => void) { this.subs.add(f); }
  private emit(udid: string) { for (const f of this.subs) f(udid); }

  // ---- Danh sách, chọn máy
  async list(): Promise<SimDevice[]> {
    await this.d.x.need();
    const r = await this.d.x.tool("simctl", ["list", "-j", "devices"], { timeout: 30_000 });
    try {
      return parseSims(r.out);
    } catch (e) {
      throw new Error(`Không đọc được danh sách máy giả lập: ${reason(r) || (e as Error).message}`, { cause: e });
    }
  }
  choose(chat: string, udid: string) { this.picked.set(chat, udid); }
  chosen(chat: string) { return this.picked.get(chat) ?? null; }
  /** Máy cho một lời gọi: đúng máy được nêu tên, không thì máy đang xem, không thì máy duy nhất đang bật. */
  async pick(chat: string, want?: string): Promise<SimDevice> {
    const list = await this.list();
    const name = (d: SimDevice) => `${d.name} (${d.os})`;
    if (want) {
      const k = want.trim().toLowerCase();
      const hits = list.filter((d) => [d.udid, d.name, name(d), `${d.name} ${d.os}`]
        .some((v) => v.toLowerCase() === k));
      const hit = hits.find((d) => d.booted) ?? hits.at(-1);
      if (hit) return hit;
      throw new Error(`Không có máy giả lập "${want}". Đang có: ${list.map(name).slice(0, 20).join(", ")}`);
    }
    const on = list.filter((d) => d.booted);
    const mine = on.find((d) => d.udid === this.picked.get(chat)) ?? (on.length === 1 ? on[0] : null);
    if (mine) return mine;
    throw new Error(on.length ? `Có ${on.length} máy đang bật, hãy nêu rõ máy nào: ${on.map(name).join(", ")}`
      : "Chưa có máy giả lập nào đang bật. Bật một máy trước (sim_boot).");
  }

  private async ctl(args: string[], what: string, o: { timeout?: number; signal?: AbortSignal } = {}): Promise<RunOut> {
    const r = await this.d.x.tool("simctl", args, { timeout: 30_000, ...o });
    if (r.code === 0) return r;
    if (o.signal?.aborted) throw new Error("Đã dừng.");
    if (r.code === 148) throw new Error("Máy giả lập này không còn. Chọn máy khác.");
    if (/current state: Shutdown|not booted|Shutdown/i.test(r.err + r.out) || r.code === 60)
      throw new Error("Máy giả lập chưa bật.");
    throw new Error(`${what}: ${reason(r)}`);
  }
  async boot(udid: string, signal?: AbortSignal) {
    await this.ctl(["bootstatus", udid, "-b"], "Không bật được máy giả lập", { timeout: 300_000, signal });
    this.emit(udid);
  }
  async shutdown(udid: string) {
    this.release(udid);
    await this.stopRec(udid);
    await this.ctl(["shutdown", udid], "Không tắt được máy giả lập", { timeout: 60_000 });
    this.orients.delete(udid);
    this.emit(udid);
  }

  // ---- Màn hình
  /** Số điểm ảnh trên một điểm của loại máy này (đọc từ hồ sơ máy của Xcode). */
  private async scale(d: SimDevice): Promise<number> {
    const known = this.scales.get(d.udid);
    if (known) return known;
    const r = await this.d.x.tool("simctl", ["list", "-j", "devicetypes"], { timeout: 30_000 });
    const types = (JSON.parse(r.out) as { devicetypes: { identifier: string; bundlePath: string }[] }).devicetypes;
    const dir = types.find((t) => t.identifier === d.type)?.bundlePath;
    let n = 0;
    for (const f of dir ? ["capabilities.plist", "profile.plist"] : []) {
      const p = await this.d.run("/usr/bin/plutil", ["-convert", "xml1", "-o", "-",
        path.join(dir!, "Contents/Resources", f)]);
      n ||= Number(/<key>(?:main-screen-scale|mainScreenScale)<\/key>\s*<(?:integer|real)>([\d.]+)</.exec(p.out)?.[1]);
    }
    if (!n) throw new Error(`Không đọc được cỡ màn hình của ${d.name}.`);
    this.scales.set(d.udid, n);
    return n;
  }
  /** Cỡ màn hình gốc theo điểm. */
  async points(d: SimDevice, s: Shot): Promise<Size> {
    const k = await this.scale(d);
    return { w: Math.round(s.native.w / k), h: Math.round(s.native.h / k) };
  }
  private async orient(udid: string): Promise<Orient> {
    const known = this.orients.get(udid);
    if (known) return known;
    // Hỏi máy một lần: người dùng có thể đã xoay nó ở ngoài. Xcode cũ không có lệnh này thì coi như đang đứng dọc.
    const r = await this.d.x.tool("devicectl", ["device", "orientation", "get", "--device", udid, "-q", "-j", "-"],
      { timeout: 15_000 });
    const o = (/"(portraitUpsideDown|portrait|landscapeLeft|landscapeRight)"/.exec(r.out)?.[1] ?? "portrait") as Orient;
    if (r.code !== 0) console.warn("[sim] không đọc được hướng máy:", reason(r));
    this.orients.set(udid, o);
    return o;
  }
  /** Ảnh màn hình gốc. Khung và model xin cùng lúc thì dùng chung một lần chụp. */
  shot(udid: string): Promise<Shot> {
    const now = this.shots.get(udid);
    if (now) return now;
    const p = this.capture(udid).finally(() => this.shots.delete(udid));
    this.shots.set(udid, p);
    return p;
  }
  private temp(ext: string) {
    return path.join(this.d.tmp ?? os.tmpdir(), `synchro-sim-${crypto.randomBytes(6).toString("hex")}.${ext}`);
  }
  private async capture(udid: string): Promise<Shot> {
    const f = this.temp("jpg");
    try {
      const turn = TURN[await this.orient(udid)];
      await this.ctl(["io", udid, "screenshot", "--type=jpeg", f], "Không chụp được màn hình", { timeout: 15_000 });
      const jpeg = await fs.promises.readFile(f);
      const native = jpegSize(jpeg);
      // Có bản Xcode chụp máy nằm ngang ra ảnh đã xoay sẵn: ảnh gốc luôn đứng dọc, nằm ngang thì đừng xoay nữa.
      return { jpeg, native, turn: native.w > native.h ? 0 : turn };
    } finally {
      await fs.promises.rm(f, { force: true });
    }
  }
  /** Ảnh cho model: đúng hướng, một điểm ảnh là một điểm của máy, nên tọa độ trong ảnh dùng thẳng để chạm. */
  async picture(d: SimDevice): Promise<{ data: string; size: Size }> {
    const s = await this.shot(d.udid);
    const pt = await this.points(d, s);
    const [a, b] = [this.temp("jpg"), this.temp("jpg")];
    try {
      await fs.promises.writeFile(a, s.jpeg);
      const r = await this.d.run("/usr/bin/sips", [...(s.turn ? ["-r", String(s.turn)] : []), "-z", String(pt.h),
        String(pt.w), "-s", "format", "jpeg", "-s", "formatOptions", "75", a, "--out", b], { timeout: 20_000 });
      if (r.code !== 0) throw new Error(`Không thu nhỏ được ảnh chụp: ${reason(r)}`);
      return { data: (await fs.promises.readFile(b)).toString("base64"), size: shown(pt, s.turn) };
    } finally {
      await Promise.all([a, b].map((f) => fs.promises.rm(f, { force: true })));
    }
  }

  // ---- Chạm, vuốt, gõ
  private driver(udid: string) {
    let v = this.drivers.get(udid);
    if (!v) {
      v = new Driver(this.kit, udid, (s) => {
        this.states.set(udid, s);
        this.emit(udid);
      });
      this.drivers.set(udid, v);
    }
    return v;
  }
  /** Tắt trình điều khiển của máy này (trước khi dự án chạy kiểm thử trên cùng máy). */
  release(udid: string) { this.drivers.get(udid)?.drop(); }

  /** Chạy một thao tác; trình điều khiển không lên được mà máy có idb thì đi đường idb. */
  private async act(d: SimDevice, op: Parameters<Driver["call"]>[0], idb: string[] | null): Promise<DriverOut> {
    let r: DriverOut;
    try {
      r = await this.driver(d.udid).call(op);
    } catch (e) {
      const bin = idb && (await this.d.idb?.());
      if (!bin) throw e;
      console.warn("[sim] dùng idb thay trình điều khiển:", (e as Error).message);
      return this.idb(bin, d.udid, idb);
    }
    if (r.error === "no_focus")
      throw new Error("Chưa có ô nhập nào đang chọn trên máy giả lập. Chạm vào ô cần gõ trước.");
    if (r.error === "secure") throw new Error("Đây là ô mật khẩu: người dùng tự gõ trong khung Xcode.");
    if (r.error) throw new Error(`Máy giả lập không làm được thao tác này: ${r.error.slice(0, 300)}`);
    return r;
  }
  private async idb(bin: string, udid: string, args: string[]): Promise<DriverOut> {
    const r = await this.d.run(bin, ["ui", args[0], "--udid", udid, ...args.slice(1)],
      { env: await this.d.env(), timeout: 30_000 });
    if (r.code !== 0) throw new Error(`Máy giả lập không làm được thao tác này: ${reason(r)}`);
    return {};
  }
  /** Đổi điểm trên màn hình đang hiện sang cả hai hệ tọa độ mà trình điều khiển có thể cần. */
  private async at(d: SimDevice, ...ps: Point[]) {
    const s = await this.shot(d.udid);
    const pt = await this.points(d, s);
    const see = shown(pt, s.turn);
    for (const p of ps)
      if (!(p.x >= 0 && p.y >= 0 && p.x <= see.w && p.y <= see.h))
        throw new Error(`Điểm (${p.x}, ${p.y}) nằm ngoài màn hình ${see.w}×${see.h}.`);
    return { wide: see.w > see.h, native: ps.map((p) => toNative(p, pt, s.turn)) };
  }
  async tap(d: SimDevice, p: Point, o: { hold?: number; count?: number } = {}) {
    const { wide, native: [n] } = await this.at(d, p);
    const hold = Math.min(Math.max(o.hold ?? 0, 0), 10);
    const xy = [n.x, n.y].map((v) => String(Math.round(v)));
    await this.act(d, { op: "tap", ...p, nx: n.x, ny: n.y, wide, hold, count: o.count === 2 ? 2 : 1 },
      o.count === 2 ? null : ["tap", ...(hold ? ["--duration", String(hold)] : []), ...xy]);
  }
  async swipe(d: SimDevice, a: Point, b: Point, ms = 300) {
    const { wide, native: [n, m] } = await this.at(d, a, b);
    const secs = Math.min(Math.max(ms, 50), 5000) / 1000;
    const speed = Math.max(50, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / secs));
    await this.act(d, { op: "swipe", ...a, nx: n.x, ny: n.y, x2: b.x, y2: b.y, nx2: m.x, ny2: m.y, wide, speed },
      ["swipe", "--duration", String(secs), ...[n.x, n.y, m.x, m.y].map((v) => String(Math.round(v)))]);
  }
  /** App có thể đang ở trước: app Synchro vừa mở, app người dùng cài, rồi vài app hệ thống hay gặp. */
  private async apps(udid: string): Promise<string[]> {
    const r = await this.ctl(["listapps", udid], "Không đọc được danh sách app");
    return [...new Set([...(this.opened.get(udid) ?? []), ...parseApps(r.out), ...SYSTEM_APPS])].slice(0, 60);
  }
  /** secure: chính người dùng gõ trong khung thì được gõ vào ô mật khẩu, model thì không. */
  async type(d: SimDevice, text: string, o: { submit?: boolean; secure?: boolean } = {}) {
    const all = text + (o.submit ? "\n" : "");
    if (!all) return;
    await this.act(d, { op: "type", text: all, apps: await this.apps(d.udid), secure: o.secure === true },
      // idb không cho biết ô đang chọn có phải ô mật khẩu không: chỉ dùng khi chính người dùng gõ.
      o.secure ? ["text", all] : null);
  }
  async tree(d: SimDevice) { return this.act(d, { op: "tree", apps: await this.apps(d.udid) }, null); }
  canLock() { return this.d.idb?.() ?? Promise.resolve(null); }
  async button(d: SimDevice, b: Button) {
    if (b === "home") return void await this.act(d, { op: "home" }, ["button", "HOME"]);
    if (b === "lock") {
      const bin = await this.canLock();
      if (!bin) throw new Error("Xcode không có lệnh khóa máy giả lập. Bấm nút khóa ở cửa sổ máy giả lập của Xcode.");
      return void await this.idb(bin, d.udid, ["button", "LOCK"]);
    }
    const now = await this.orient(d.udid);
    const next = nextOrient(now, b === "rotate_left" ? "left" : "right", d.name.startsWith("iPad"));
    const r = await this.d.x.tool("devicectl", ["device", "orientation", "set", "--device", d.udid, next, "-q"],
      { timeout: 20_000 });
    if (r.code !== 0) {
      console.warn("[sim] devicectl không xoay được, dùng trình điều khiển:", reason(r));
      await this.act(d, { op: "rotate", to: ORIENT[next] }, null);
    }
    this.orients.set(d.udid, next);
    this.emit(d.udid);
  }

  // ---- App, liên kết, giao diện
  async launch(d: SimDevice, o: { app?: string; bundle?: string; args?: string[] }, signal?: AbortSignal) {
    let id = o.bundle ?? "";
    if (o.app) {
      await this.ctl(["install", d.udid, o.app], "Không cài được app vào máy giả lập", { timeout: 180_000, signal });
      const r = await this.d.run("/usr/bin/plutil", ["-extract", "CFBundleIdentifier", "raw", "-o", "-",
        path.join(o.app, "Info.plist")]);
      id ||= r.out.trim();
    }
    if (!/^[\w.-]{3,200}$/.test(id)) throw new Error("Thiếu mã gói (bundle id) hợp lệ của app.");
    const r = await this.ctl(["launch", "--terminate-running-process", d.udid, id, ...(o.args ?? [])],
      "Không mở được app", { timeout: 60_000, signal });
    this.note(d.udid, id);
    return { bundle: id, pid: Number(/: (\d+)\s*$/.exec(r.out)?.[1]) || null };
  }
  /** App vừa được mở trên máy: gõ chữ và đọc giao diện sẽ tìm app này trước. */
  note(udid: string, bundle: string) {
    this.opened.set(udid, [bundle, ...(this.opened.get(udid) ?? []).filter((b) => b !== bundle)].slice(0, 10));
  }
  async openUrl(d: SimDevice, url: string) {
    if (!/^[a-z][a-z0-9+.-]*:\S+$/i.test(url) || /^(?:file|javascript|data):/i.test(url))
      throw new Error("Liên kết không hợp lệ. Ví dụ: https://… hoặc tenapp://…");
    await this.ctl(["openurl", d.udid, url], "Không mở được liên kết");
  }
  async look(udid: string): Promise<Look> {
    const get = async (k: string) => (await this.ctl(["ui", udid, k], "Không đọc được giao diện")).out.trim();
    return { appearance: await get("appearance"), contrast: await get("increase_contrast"),
      text: await get("content_size") };
  }
  async setLook(udid: string, s: Partial<Look>) {
    const set = (k: string, v: string) => this.ctl(["ui", udid, k, v], "Không đổi được giao diện");
    if (s.appearance) await set("appearance", s.appearance);
    if (s.contrast) await set("increase_contrast", s.contrast);
    if (s.text) await set("content_size", s.text);
    this.emit(udid);
  }

  // ---- Quay phim, nhật ký
  recording(udid: string) { return this.recs.get(udid)?.at ?? null; }
  async record(udid: string, dir: string): Promise<void> {
    if (this.recs.has(udid)) throw new Error("Máy này đang được quay.");
    const x = await this.d.x.need();
    const file = path.join(dir, `may-gia-lap-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}.mp4`);
    const c = spawn(path.join(x.dev, "usr/bin/simctl"), ["io", udid, "recordVideo", "--codec=h264", "--force", file],
      { env: { ...(await this.d.env()), DEVELOPER_DIR: x.dev }, stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    const end = new Promise<void>((ok) => c.once("close", () => ok()));
    const rec = { file, at: Date.now(), child: c, end, timer: setTimeout(() => {
      this.stopRec(udid).catch((e: Error) => console.warn("[sim] tự dừng quay:", e.message));
    }, REC_MAX) };
    this.recs.set(udid, rec);
    const started = await new Promise<boolean>((ok) => {
      const t = setTimeout(() => ok(false), 15_000);
      const done = (v: boolean) => { clearTimeout(t); ok(v); };
      c.stderr.on("data", (b: Buffer) => {
        err = (err + String(b)).slice(-2000);
        if (/Recording started/i.test(err)) done(true);
      });
      c.once("error", (e) => { err += `error: ${e.message}`; done(false); });
      c.once("close", () => done(false));
    });
    if (!started) {
      clearTimeout(rec.timer);
      this.recs.delete(udid);
      if (c.exitCode === null) c.kill("SIGINT");
      throw new Error(`Không quay được màn hình: ${reason({ code: 1, out: "", err }) || "máy không trả lời"}`);
    }
    rec.at = Date.now();
    this.emit(udid);
  }
  /** Dừng quay: phải để simctl ghi nốt phần cuối, giết ngang thì tệp không mở được. */
  async stopRec(udid: string): Promise<Recording | null> {
    const r = this.recs.get(udid);
    if (!r) return null;
    this.recs.delete(udid);
    clearTimeout(r.timer);
    const seconds = Math.round((Date.now() - r.at) / 1000);
    r.child.kill("SIGINT");
    const late = await Promise.race([r.end.then(() => false),
      new Promise<boolean>((ok) => setTimeout(() => ok(true), 20_000).unref())]);
    if (late) r.child.kill("SIGTERM");
    this.emit(udid);
    if (!fs.existsSync(r.file)) throw new Error("Không lưu được đoạn quay.");
    return { file: r.file, seconds };
  }
  async log(d: SimDevice, bundle: string, o: { lines?: number; minutes?: number; debug?: boolean } = {}) {
    if (!/^[\w.-]{3,200}$/.test(bundle)) throw new Error("Thiếu mã gói (bundle id) hợp lệ của app.");
    const at = await this.ctl(["get_app_container", d.udid, bundle, "app"], "App chưa cài trên máy này");
    const name = path.basename(at.out.trim()).replace(/["\\]/g, "\\$&");
    const mins = Math.min(Math.max(Math.round(o.minutes ?? 5), 1), 60);
    const r = await this.ctl(["spawn", d.udid, "log", "show", "--style", "compact", "--last", `${mins}m`, "--info",
      ...(o.debug ? ["--debug"] : []), "--predicate", `processImagePath CONTAINS "/${name}/"`],
    "Không đọc được nhật ký", { timeout: 60_000 });
    const lines = r.out.trimEnd().split("\n");
    return lines.slice(-Math.min(Math.max(Math.round(o.lines ?? 200), 1), 2000)).join("\n");
  }

  /** Dừng hết khi đóng app hay tạm dừng: không để lại đoạn quay dở hay tiến trình thừa. */
  async stopAll(o: { drivers: boolean }) {
    if (o.drivers) for (const v of this.drivers.values()) v.drop();
    await Promise.all([...this.recs.keys()].map((u) => this.stopRec(u)
      .catch((e: Error) => console.warn("[sim] dừng quay:", e.message))));
  }
}
