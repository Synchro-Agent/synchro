// Máy giả lập iOS: bật, tắt, xem màn hình, chạm, gõ, xoay, đổi giao diện, mở liên kết, quay phim, đọc nhật ký. Khung
// Xcode và công cụ của model dùng chung. Không cần cửa sổ máy giả lập nào mở và không cần quyền ghi màn hình. Mọi việc
// đi đường sống (live.ts) trước; đường ấy không dùng được thì tới simctl và trình điều khiển (driver.ts, chỉ dựng lúc
// ấy), sau cùng là idb khi máy đã có sẵn.
import { type ChildProcess, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseSims, type SimDevice } from "./dest";
import { type Body, readBody } from "./body";
import { Driver, DriverKit, type DriverDeps, type DriverOut, type DriverState, type Node } from "./driver";
import { type Gate, pass, Taken } from "./hands";
import { type Live, LiveLost, LiveOff, LiveRefused } from "./live";
import { reason, type RunOut } from "./run";
import type { Xcode } from "./service";
import { toRaw, toSeen } from "./wire";

/** Hướng máy theo UIDeviceOrientation của Apple. */
export type Orient = "portrait" | "portraitUpsideDown" | "landscapeRight" | "landscapeLeft";
const ORIENT: Record<Orient, number> = { portrait: 1, portraitUpsideDown: 2, landscapeLeft: 3, landscapeRight: 4 };
// Góc xoay (theo chiều kim đồng hồ) để ảnh gốc của máy hiện như đang cầm.
const TURN: Record<Orient, number> = { portrait: 0, landscapeRight: 90, portraitUpsideDown: 180, landscapeLeft: 270 };
const ORIENTS = Object.keys(TURN) as Orient[];
export type Size = { w: number; h: number };
export type Point = { x: number; y: number };
export type Shot = { jpeg: Buffer; native: Size; turn: number };
export type Button = "home" | "lock" | "rotate_left" | "rotate_right" | "volume_up" | "volume_down" | "action"
  | "switcher" | "shake";
export type Look = { appearance: string; contrast: string; text: string };
export type SimsDeps = DriverDeps & {
  x: Xcode;
  /** Đường sống tới máy; thiếu thì mọi thứ đi đường dự phòng. */
  live?: Live;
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

// Mã HID của nút cứng (trang, mã), đúng như hồ sơ máy của Xcode ghi.
const HARD: Partial<Record<Button, [number, number]>> = { home: [12, 0x40], lock: [12, 0x30], volume_up: [12, 0xe9],
  volume_down: [12, 0xea], action: [11, 0x2d] };
// Đường sống không làm được việc này trên máy này: đi đường dự phòng.
const MISSING = new Set(["off", "no_touch", "no_keys", "no_button", "no_rotate", "no_tree", "no_paste", "no_shake",
  "no_answer", "no_picture"]);
const REFUSED: Record<string, string> = {
  bad_point: "Điểm chạm nằm ngoài màn hình.",
  not_typed: "Chữ chưa vào ô: app không nhận chữ dán, hoặc đang bận. Xem lại màn hình rồi gõ lại." };
// Vai trò trợ năng của macOS → loại phần tử của trình điều khiển, để hai đường cho ra cùng một danh sách.
const ROLE: Record<string, number> = { AXButton: 9, AXPopUpButton: 9, AXMenuButton: 9, AXStaticText: 48, AXHeading: 48,
  AXTextField: 49, AXTextArea: 52, AXCheckBox: 40, AXSwitch: 40, AXSlider: 33, AXLink: 42, AXImage: 43, AXCell: 75,
  AXTabGroup: 22, AXRadioButton: 9 };
type AxNode = { r: string; s: string; l: string; v: string; i: string; on: boolean; f: Node["f"] };
type AxTree = { app: string; list: AxNode[]; size: [number, number]; cut: boolean };
const kind = (n: { r: string; s: string }) => (n.s === "AXSecureTextField" ? 50 : n.s === "AXSearchField" ? 45
  : n.s === "AXSwitch" ? 40 : ROLE[n.r] ?? 0);
// Dài hơn chừng này thì dán cả đoạn thay vì gõ từng phím.
const PASTE_FROM = 200;
const NO_FOCUS = "Chưa có ô nhập nào đang chọn trên máy giả lập. Chạm vào ô cần gõ trước.";
const SECURE = "Đây là ô mật khẩu: người dùng tự gõ trong khung Xcode.";
export type Tree = { app?: string; list: Node[]; cut?: boolean };
/** Chấm chạm của model khi đường sống không tự báo (chạm qua trình điều khiển). */
export type Tip = { phase: "down" | "move" | "up"; p: number[] };
/** role: vai trò của phần tử đang nhận phím, "" khi không có phần tử nào. */
export type Focus = { kind: "none" | "field" | "secure"; role: string; label: string; value: string };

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
  private bodies = new Map<string, Body>();
  private shots = new Map<string, Promise<Shot>>();
  private opened = new Map<string, string[]>();
  private recs = new Map<string, { file: string; at: number; child: ChildProcess; end: Promise<void>;
    timer: NodeJS.Timeout }>();
  private picked = new Map<string, string>();
  private subs = new Set<(udid: string) => void>();
  private tips = new Set<(udid: string, t: Tip) => void>();
  readonly states = new Map<string, DriverState>();

  constructor(private d: SimsDeps) { this.kit = new DriverKit(d); }

  /** Danh sách đọc gần nhất: đủ để biết một máy là máy nào mà không phải hỏi lại simctl (một phần mười giây). */
  private known: SimDevice[] = [];

  /** Trạng thái của một máy đổi: đang chuẩn bị trình điều khiển, đang quay, vừa xoay. */
  onChange(f: (udid: string) => void) { this.subs.add(f); }
  private emit(udid: string) { for (const f of this.subs) f(udid); }
  onTip(f: (udid: string, t: Tip) => void) { this.tips.add(f); return () => this.tips.delete(f); }
  /** Làm một cú chạm qua trình điều khiển; của model (on) thì khung thấy chấm ở đúng chỗ trong lúc ấy. */
  private async point(udid: string, on: boolean, ps: Point[], f: () => Promise<unknown>) {
    const say = (phase: Tip["phase"], q: Point) => {
      if (on) for (const g of this.tips) g(udid, { phase, p: [q.x, q.y] });
    };
    say("down", ps[0]);
    try {
      await f();
      if (ps.length > 1) say("move", ps.at(-1)!);
    } finally {
      say("up", ps.at(-1)!);
    }
  }

  // ---- Danh sách, chọn máy
  async list(): Promise<SimDevice[]> {
    await this.d.x.need();
    const r = await this.d.x.tool("simctl", ["list", "-j", "devices"], { timeout: 30_000 });
    try {
      return this.known = parseSims(r.out);
    } catch (e) {
      throw new Error(`Không đọc được danh sách máy giả lập: ${reason(r) || (e as Error).message}`, { cause: e });
    }
  }
  async device(udid: string | undefined): Promise<SimDevice> {
    const find = (list: SimDevice[]) => list.find((q) => q.udid === udid);
    const d = find(this.known) ?? find(await this.list());
    if (!d) throw new Error("Máy giả lập này không còn. Chọn máy khác.");
    return d;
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
    return this.fine(await this.d.x.tool("simctl", args, { timeout: 30_000, ...o }), what, o.signal);
  }
  private fine(r: RunOut, what: string, signal?: AbortSignal): RunOut {
    if (r.code === 0) return r;
    if (signal?.aborted) throw new Error("Đã dừng.");
    if (r.code === 148) throw new Error("Máy giả lập này không còn. Chọn máy khác.");
    if (/current state: Shutdown|not booted|Shutdown/i.test(r.err + r.out) || r.code === 60)
      throw new Error("Máy giả lập chưa bật.");
    throw new Error(`${what}: ${reason(r)}`);
  }
  async boot(udid: string, signal?: AbortSignal, chat?: string) {
    this.fine(await this.d.x.boot(udid, signal, chat), "Không bật được máy giả lập", signal);
    this.emit(udid);
  }
  async shutdown(udid: string, gate?: Gate) {
    pass(gate);
    this.release(udid);
    await this.stopRec(udid);
    await this.ctl(["shutdown", udid], "Không tắt được máy giả lập", { timeout: 60_000 });
    this.orients.delete(udid);
    this.d.x.dark(udid);
    this.emit(udid);
  }

  // ---- Đường sống
  /** Thử đường sống; null: không có đường ấy lúc này. read: làm lại bằng đường khác không gây hại. */
  private async direct<T>(udid: string, f: (l: Live) => Promise<T>, read = false): Promise<T | null> {
    const l = this.d.live;
    if (!l) return null;
    try {
      return await f(l);
    } catch (e) {
      if (e instanceof LiveRefused && e.code === "cancelled") throw new Taken(true);
      const off = e instanceof LiveOff || (e instanceof LiveRefused && MISSING.has(e.code))
        || (read && e instanceof LiveLost);
      if (!off && e instanceof LiveRefused)
        throw new Error(REFUSED[e.code] ?? `Máy giả lập không làm được thao tác này: ${e.code}`, { cause: e });
      if (!off) throw e;
      console.warn("[sim] đi đường dự phòng:", e.message);
      return null;
    }
  }
  private info(udid: string) {
    return this.direct(udid, async (l) => {
      await l.open(udid);
      return l.info(udid);
    }, true);
  }
  /** Góc xoay hình hiện tại, và cỡ gốc theo điểm. */
  private async stance(d: SimDevice): Promise<{ pt: Size; turn: number }> {
    const i = await this.info(d.udid);
    if (i) {
      const { w, h } = await this.body(d);
      return { pt: { w, h }, turn: i.turn };
    }
    const s = await this.shot(d.udid);
    return { pt: await this.points(d, s), turn: s.turn };
  }
  /** Chờ màn hình thôi thay đổi. */
  async settle(d: SimDevice) {
    const r = await this.direct(d.udid, (l) => l.ask(d.udid, { op: "settle", quiet: 300, timeout: 4000 }), true);
    if (!r) await new Promise((ok) => setTimeout(ok, 600));
  }
  /** Dừng cử chỉ hay chữ đang gửi dở. */
  cancel(udid: string) { this.d.live?.post(udid, { op: "cancel" }); }

  // ---- Màn hình
  /** Hình dáng của loại máy này (đọc từ hồ sơ máy của Xcode). */
  async body(d: SimDevice): Promise<Body> {
    const known = this.bodies.get(d.type);
    if (known) return known;
    const r = await this.d.x.tool("simctl", ["list", "-j", "devicetypes"], { timeout: 30_000 });
    // Máy Mac quá tải thì simctl hết giờ và không in gì.
    if (r.code !== 0) throw new Error(`Không đọc được cỡ màn hình của ${d.name}: ${reason(r)}`);
    const types = (JSON.parse(r.out) as { devicetypes: { identifier: string; bundlePath: string }[] }).devicetypes;
    const dir = types.find((t) => t.identifier === d.type)?.bundlePath;
    const b = dir ? await readBody(this.d.run, dir) : null;
    if (!b) throw new Error(`Không đọc được cỡ màn hình của ${d.name}.`);
    this.bodies.set(d.type, b);
    return b;
  }
  /** Cỡ màn hình gốc theo điểm. */
  async points(d: SimDevice, s: Shot): Promise<Size> {
    const k = (await this.body(d)).scale;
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
    const { w, h } = await this.body(d);
    const live = await this.direct(d.udid, async (l) => {
      const b = await l.bytes(d.udid, { op: "shot", w, h });
      return { data: b.toString("base64"), size: jpegSize(b) };
    }, true);
    if (live) return live;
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
  private async act(d: SimDevice, op: Parameters<Driver["call"]>[0], idb: string[] | null,
    gate?: Gate): Promise<DriverOut> {
    let r: DriverOut;
    try {
      // Lần đầu phải dựng trình điều khiển, có khi cả phút: xong rồi mới hỏi còn được làm không.
      await this.driver(d.udid).ready();
      pass(gate);
      r = await this.driver(d.udid).call(op);
    } catch (e) {
      const bin = !(e instanceof Taken) && idb && (await this.d.idb?.());
      if (!bin) throw e;
      pass(gate);
      console.warn("[sim] dùng idb thay trình điều khiển:", (e as Error).message);
      return this.idb(bin, d.udid, idb);
    }
    if (r.error === "no_focus")
      throw new Error(NO_FOCUS);
    if (r.error === "secure") throw new Error(SECURE);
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
    const { pt, turn } = await this.stance(d);
    const see = shown(pt, turn);
    for (const p of ps)
      if (!(p.x >= 0 && p.y >= 0 && p.x <= see.w && p.y <= see.h))
        throw new Error(`Điểm (${p.x}, ${p.y}) nằm ngoài màn hình ${see.w}×${see.h}.`);
    return { wide: see.w > see.h, native: ps.map((p) => toNative(p, pt, turn)),
      raw: ps.map((p) => toRaw({ x: p.x / see.w, y: p.y / see.h }, turn)) };
  }
  // gate: có khi bước do model làm. Bấm Dừng hay người dùng chạm vào máy trong lúc còn đang tìm chỗ thì không gửi nữa.
  async tap(d: SimDevice, p: Point, o: { hold?: number; count?: number; gate?: Gate } = {}) {
    const { wide, native: [n], raw: [q] } = await this.at(d, p);
    const hold = Math.min(Math.max(o.hold ?? 0, 0), 10);
    const once = [[0, q.x, q.y], [Math.max(60, hold * 1000), q.x, q.y]];
    const done = await this.direct(d.udid, async (l) => {
      for (let i = 0; i < (o.count === 2 ? 2 : 1); i++) {
        await l.open(d.udid);
        pass(o.gate, i > 0);
        await l.ask(d.udid, { op: "gesture", steps: once });
      }
      return true;
    });
    if (done) return;
    const xy = [n.x, n.y].map((v) => String(Math.round(v)));
    await this.point(d.udid, !!o.gate, [q], () => this.act(d,
      { op: "tap", ...p, nx: n.x, ny: n.y, wide, hold, count: o.count === 2 ? 2 : 1 },
      o.count === 2 ? null : ["tap", ...(hold ? ["--duration", String(hold)] : []), ...xy], o.gate));
  }
  async swipe(d: SimDevice, a: Point, b: Point, ms = 300, gate?: Gate) {
    const { wide, native: [n, m], raw: [p, q] } = await this.at(d, a, b);
    const secs = Math.min(Math.max(ms, 50), 5000) / 1000;
    if (await this.direct(d.udid, async (l) => {
      await l.open(d.udid);
      pass(gate);
      return l.ask(d.udid, { op: "gesture", steps: [[0, p.x, p.y], [secs * 1000, q.x, q.y]] });
    })) return;
    const speed = Math.max(50, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / secs));
    await this.point(d.udid, !!gate, [p, q], () => this.act(d,
      { op: "swipe", ...a, nx: n.x, ny: n.y, x2: b.x, y2: b.y, nx2: m.x, ny2: m.y, wide, speed },
      ["swipe", "--duration", String(secs), ...[n.x, n.y, m.x, m.y].map((v) => String(Math.round(v)))], gate));
  }
  /** App có thể đang ở trước: app Synchro vừa mở, app người dùng cài, rồi vài app hệ thống hay gặp. */
  private async apps(udid: string): Promise<string[]> {
    const r = await this.ctl(["listapps", udid], "Không đọc được danh sách app");
    return [...new Set([...(this.opened.get(udid) ?? []), ...parseApps(r.out), ...SYSTEM_APPS])].slice(0, 60);
  }
  /** secure: chính người dùng gõ trong khung thì được gõ vào ô mật khẩu, model thì không. */
  async type(d: SimDevice, text: string,
    o: { submit?: boolean; secure?: boolean; erase?: number; gate?: Gate } = {}) {
    const all = text + (o.submit ? "\n" : "");
    if (!all && !o.erase) return;
    // Không hỏi được ô nào đang chọn thì không gõ mù: trình điều khiển tự kiểm trước khi gõ.
    let f = o.secure ? null : await this.focus(d);
    // Vừa chạm vào ô: app cần một nhịp mới nhận ô ấy.
    for (let i = 0; f?.kind === "none" && i < 4; i++) {
      await new Promise((ok) => setTimeout(ok, 400));
      f = await this.focus(d);
    }
    if (!o.secure) {
      if (f?.kind === "none") throw new Error(NO_FOCUS);
      if (f?.kind === "secure") throw new Error(SECURE);
    }
    if ((o.secure || f) && await this.direct(d.udid, async (l) => {
      await l.open(d.udid);
      pass(o.gate);
      // Chữ dài thì dán một lần: gõ từng phím mất hàng chục giây, và app tự sửa chữ giữa chừng.
      return l.ask(d.udid, { op: "text", text: all, erase: o.erase ?? 0, paste: all.length > PASTE_FROM });
    })) return;
    if (!all) throw new Error("Chưa xóa được chữ trên máy này.");
    await this.act(d, { op: "type", text: all, apps: await this.apps(d.udid), secure: o.secure === true },
      // idb không cho biết ô đang chọn có phải ô mật khẩu không: chỉ dùng khi chính người dùng gõ.
      o.secure ? ["text", all] : null, o.gate);
  }
  /** Ô đang nhận phím; null khi không hỏi được máy. */
  async focus(d: SimDevice): Promise<Focus | null> {
    const f = await this.direct(d.udid, (l) => l.ask<AxNode>(d.udid, { op: "focus" }), true);
    if (!f) return null;
    const k = f.r ? kind(f) : 0;
    return { kind: k === 50 ? "secure" : k === 49 || k === 52 || k === 45 ? "field" : "none", role: f.r ?? "",
      label: f.l ?? "", value: f.v ?? "" };
  }
  /** Nút, chữ, ô nhập đang hiện; tọa độ theo điểm của màn hình đang hiện, như trong ảnh. */
  async tree(d: SimDevice): Promise<Tree> {
    const { w, h } = await this.body(d);
    const t = await this.direct(d.udid, (l) => l.ask<AxTree>(d.udid, { op: "tree", w, h }), true);
    if (!t) {
      const r = await this.act(d, { op: "tree", apps: await this.apps(d.udid) }, null);
      return { app: r.app, list: r.list ?? [] };
    }
    const { pt, turn } = await this.stance(d);
    // App chỉ chạy dọc trên máy đang nằm ngang: khung của phần tử tính theo màn hình dọc, ảnh thì nằm ngang.
    const lay = turn % 180 !== 0 && t.size[0] < t.size[1];
    const see = shown(pt, turn);
    const fit = (f: Node["f"]): Node["f"] => {
      if (!lay) return f;
      const [a, b] = [[f[0], f[1]], [f[0] + f[2], f[1] + f[3]]]
        .map(([x, y]) => toSeen({ x: x / pt.w, y: y / pt.h }, turn));
      return [Math.min(a.x, b.x) * see.w, Math.min(a.y, b.y) * see.h, Math.abs(a.x - b.x) * see.w,
        Math.abs(a.y - b.y) * see.h];
    };
    return { app: t.app, cut: t.cut, list: t.list.map((n) => ({ t: kind(n), l: n.l, i: n.i, v: n.v, on: n.on,
      f: fit(n.f) })) };
  }
  canLock() {
    const l = this.d.live;
    return l && l.bin() ? Promise.resolve("live") : this.d.idb?.() ?? Promise.resolve(null);
  }
  async button(d: SimDevice, b: Button, gate?: Gate) {
    pass(gate);
    const hard = HARD[b === "switcher" ? "home" : b];
    if (hard) {
      const [page, usage] = hard;
      const press = (l: Live) => l.ask(d.udid, { op: "button", page, usage, ms: 80 });
      if (await this.direct(d.udid, async (l) => (b === "switcher" ? press(l).then(() => press(l)) : press(l)))) return;
    }
    if (b === "home") return void await this.act(d, { op: "home" }, ["button", "HOME"]);
    if (b === "lock") {
      const bin = await this.d.idb?.();
      if (!bin) throw new Error("Xcode không có lệnh khóa máy giả lập. Bấm nút khóa ở cửa sổ máy giả lập của Xcode.");
      return void await this.idb(bin, d.udid, ["button", "LOCK"]);
    }
    if (b === "shake" && await this.direct(d.udid, (l) => l.ask(d.udid, { op: "shake" }))) return;
    if (b !== "rotate_left" && b !== "rotate_right")
      throw new Error("Bản Xcode này không cho bấm nút ấy từ Synchro. Mở cửa sổ máy giả lập của Xcode để bấm.");
    const live = await this.info(d.udid);
    const now = live ? ORIENTS.find((o) => TURN[o] === live.turn)! : await this.orient(d.udid);
    const next = nextOrient(now, b === "rotate_left" ? "left" : "right", d.name.startsWith("iPad"));
    if (await this.direct(d.udid, (l) => l.ask(d.udid, { op: "rotate", to: ORIENT[next] }))) {
      this.orients.set(d.udid, next);
      return this.emit(d.udid);
    }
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
  async launch(d: SimDevice, o: { app?: string; bundle?: string; args?: string[] }, gate?: Gate) {
    pass(gate);
    const signal = gate?.signal;
    let id = o.bundle ?? "";
    if (o.app) {
      await this.ctl(["install", d.udid, o.app], "Không cài được app vào máy giả lập", { timeout: 180_000, signal });
      const r = await this.d.run("/usr/bin/plutil", ["-extract", "CFBundleIdentifier", "raw", "-o", "-",
        path.join(o.app, "Info.plist")]);
      id ||= r.out.trim();
    }
    if (!/^[\w.-]{3,200}$/.test(id)) throw new Error("Thiếu mã gói (bundle id) hợp lệ của app.");
    pass(gate);
    const r = await this.ctl(["launch", "--terminate-running-process", d.udid, id, ...(o.args ?? [])],
      "Không mở được app", { timeout: 60_000, signal });
    this.note(d.udid, id);
    return { bundle: id, pid: Number(/: (\d+)\s*$/.exec(r.out)?.[1]) || null };
  }
  /** App vừa được mở trên máy: gõ chữ và đọc giao diện sẽ tìm app này trước. */
  note(udid: string, bundle: string) {
    this.opened.set(udid, [bundle, ...(this.opened.get(udid) ?? []).filter((b) => b !== bundle)].slice(0, 10));
  }
  async openUrl(d: SimDevice, url: string, gate?: Gate) {
    pass(gate);
    if (!/^[a-z][a-z0-9+.-]*:\S+$/i.test(url) || /^(?:file|javascript|data):/i.test(url))
      throw new Error("Liên kết không hợp lệ. Ví dụ: https://… hoặc tenapp://…");
    await this.ctl(["openurl", d.udid, url], "Không mở được liên kết");
  }
  async look(udid: string): Promise<Look> {
    const get = async (k: string) => (await this.ctl(["ui", udid, k], "Không đọc được giao diện")).out.trim();
    return { appearance: await get("appearance"), contrast: await get("increase_contrast"),
      text: await get("content_size") };
  }
  async setLook(udid: string, s: Partial<Look>, gate?: Gate) {
    pass(gate);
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
    if (o.drivers) for (const v of this.drivers.values()) v.end();
    await Promise.all([o.drivers ? this.d.live?.stopAll() : null, ...[...this.recs.keys()].map((u) => this.stopRec(u)
      .catch((e: Error) => console.warn("[sim] dừng quay:", e.message)))]);
  }
}
