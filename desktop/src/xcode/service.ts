// Dựng, chạy, kiểm thử dự án Xcode của đoạn chat. Khung Xcode và công cụ của model dùng chung một trạng thái: model
// dựng thì khung thấy nhật ký và lỗi ngay, và ngược lại. Mỗi dự án chỉ có một việc đang chạy.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { guard, type Root } from "../agent/fs/pathguard";
import { type Dest, parseDestinations, parseSims, pickDest, withState } from "./dest";
import { deviceHint, parsePhones, type Phone } from "./device";
import { findXcode, major, NO_XCODE, xcodeApp, type XcodeEnv } from "./env";
import { findProjects, parseList, type Schemes, stampOf, where, type XcodeProject } from "./project";
import { reason, type RunOpts, type RunOut, type Runner, sh } from "./run";
import { XcodeTabs, type TabDeps } from "./tab";
import { parseBuild, parseTests, type Problem, problemsFromLog } from "./xcresult";

export type Action = "build" | "run" | "test";
export type JobState = "building" | "testing" | "booting" | "installing" | "running" | "ok" | "failed" | "stopped";
export type Job = {
  id: string;
  action: Action;
  state: JobState;
  project: string;
  scheme: string;
  config: string;
  dest: Dest;
  tab: string;
  at: number;
  ended?: number;
  problems: Problem[];
  tests?: { passed: number; failed: number; skipped: number };
  /** Một câu nói vì sao dừng ở đây khi không có lỗi nào chỉ được tệp và dòng. */
  note?: string;
  /** App trên máy giả lập đã mở được rồi tự tắt vì lỗi, khác với dựng hỏng. */
  crashed?: boolean;
  /** Việc người dùng cần bấm khi máy thật chưa chịu nhận app. */
  hint?: string;
  app?: { path: string; bundle: string };
  by: "user" | "model";
  chat: string;
};
export type Pick = { scheme: string; config: string; dest: string };
export type Ask = Partial<Pick> & { project?: string; only?: string[]; clean?: boolean };
export type View = {
  env: { state: XcodeEnv["state"]; version: string };
  /** Thư mục đã cấp chứa dự án: đường dẫn trong khung hiện gọn theo nó. */
  root: string;
  projects: XcodeProject[];
  project: string | null;
  schemes: string[];
  configs: string[];
  dests: Dest[];
  pick: Pick;
  /** Dự án iOS mà máy chưa tải iOS cho máy giả lập. */
  noRuntime: boolean;
  /** Xcode cũ hơn 16 không đọc được gói kết quả: lỗi lấy từ nhật ký. */
  old: boolean;
  job: Job | null;
  error?: string;
};
export type XcodeDeps = TabDeps & {
  run: Runner;
  roots(chat: string): Root[];
  deny: string[];
  /** Tệp nhớ lựa chọn của từng dự án. */
  memo: string;
  /** Nơi giữ sản phẩm dựng, tách khỏi DerivedData của Xcode để hai bên không khóa nhau. */
  cache: string;
  halt(): AbortSignal;
  xcode?: { places?: string[]; select?: string };
  free?(dir: string): Promise<number>;
  /** Sắp chạy kiểm thử trên máy giả lập này: trình điều khiển của Synchro phải nhường máy. */
  releaseSim(udid: string): void;
  /** Cài app do model chạy là một bước của model trên máy: chờ người dùng trả máy, khung hiện đang làm gì. */
  asStep?<T>(udid: string, chat: string, signal: AbortSignal, f: () => Promise<T>): Promise<T>;
};
type Live = Job & { log: string; ac: AbortController; asked: boolean; done: Promise<void> };

const LOG_KEEP = 400_000;
const MIN_FREE = 5 * 1024 ** 3;
const KEEP_MS = 14 * 86_400_000;
const LIVE: ReadonlySet<JobState> = new Set(["building", "testing", "booting", "installing", "running"]);
export const isLive = (j: Job | null) => !!j && LIVE.has(j.state);
const EMPTY = { root: "", projects: [], project: null, schemes: [], configs: [], dests: [],
  pick: { scheme: "", config: "", dest: "" }, noRuntime: false, old: false, job: null };
const names = (l: string[]) => l.slice(0, 20).join(", ") + (l.length > 20 ? "…" : "");

/** Lệnh gõ trong Terminal: ngắn khi Xcode này đang là bản được chọn, còn không thì chỉ rõ bản. */
const cli = (env: XcodeEnv, tool: "xcodebuild" | "simctl" | "devicectl") =>
  !env.selected ? ["env", `DEVELOPER_DIR=${env.dev}`, path.join(env.dev, "usr/bin", tool)]
    : tool === "xcodebuild" ? [tool] : ["xcrun", tool];

export class Xcode {
  private env_: XcodeEnv = NO_XCODE;
  private checking: Promise<XcodeEnv> | null = null;
  private tabs: XcodeTabs;
  private jobs = new Map<string, Live>();
  private chosen = new Map<string, string>();
  private has_ = new Map<string, boolean>();
  private lists = new Map<string, { stamp: string; v: Schemes }>();
  private dests = new Map<string, { stamp: string; v: Dest[] }>();
  private memo: Record<string, Pick & { at: number }>;
  private subs = new Set<(project: string) => void>();
  private logs = new Set<(project: string, text: string) => void>();
  private seen = new Set<(chat: string) => void>();
  private boots = new Set<(udid: string, at: number) => void>();
  /** Máy nào do model của đoạn chat nào bật. */
  private lit = new Map<string, string>();

  constructor(private d: XcodeDeps) {
    this.tabs = new XcodeTabs(d);
    this.memo = this.readMemo();
  }

  onChange(f: (project: string) => void) { this.subs.add(f); }
  onLog(f: (project: string, text: string) => void) { this.logs.add(f); }
  /** Đoạn chat vừa có (hay vừa hết) dự án Xcode trong thư mục đã cấp. */
  onProjects(f: (chat: string) => void) { this.seen.add(f); }

  // ---- Xcode trên máy
  /** Bản đã biết, trả ngay: công cụ có được khai cho lượt này không. */
  now() { return this.env_; }
  ready() { return this.env_.state === "ok"; }
  present() { return this.env_.state !== "none"; }
  env(fresh = false): Promise<XcodeEnv> {
    if (!fresh && this.env_.state === "ok") return Promise.resolve(this.env_);
    this.checking ??= findXcode({ run: this.d.run, env: () => this.d.env(), ...this.d.xcode })
      .then((e) => (this.env_ = e))
      .finally(() => { this.checking = null; });
    return this.checking;
  }
  /** Bật một máy giả lập và chờ tới khi dùng được; mỗi bước của máy được báo ra để khung vẽ thanh tiến độ. */
  async boot(udid: string, signal?: AbortSignal, chat?: string) {
    const r = await this.tool("simctl", ["bootstatus", udid, "-b"], { timeout: 300_000, signal, onOut: (s) => {
      // Một cụm chữ có thể chứa vài bước liền nhau: lấy bước sau cùng.
      const at = Number([...s.matchAll(/Status=(\d+)/g)].at(-1)?.[1]);
      if (Number.isFinite(at)) for (const f of this.boots) f(udid, Math.min(at, 5));
    } });
    if (chat && r.code === 0 && !/already booted/i.test(r.out + r.err)) this.lit.set(udid, chat);
    return r;
  }
  /** Máy này do model của đoạn chat ấy bật và chưa ai tắt từ lúc đó. */
  mine(udid: string, chat: string) { return this.lit.get(udid) === chat; }
  /** Máy đã tắt, dù ai tắt: lần bật sau có thể là của người khác. */
  dark(udid: string) { this.lit.delete(udid); }
  /** at: 0 vừa bật, 1 chờ màn hình, 2 chuyển dữ liệu, 4 mở màn hình chính, 5 xong. */
  onBoot(f: (udid: string, at: number) => void) { this.boots.add(f); }
  /** Một công cụ của đúng bản Xcode đang dùng (phần máy giả lập và máy thật dùng chung). */
  async tool(name: string, args: string[], o: Omit<RunOpts, "env"> = {}) {
    const e = this.env_;
    return this.d.run(path.join(e.dev, "usr/bin", name), args,
      { ...o, env: { ...(await this.d.env()), DEVELOPER_DIR: e.dev } });
  }
  async need(): Promise<XcodeEnv> {
    const e = await this.env();
    if (e.state === "none")
      throw new Error("Máy này chưa có Xcode. Người dùng cài Xcode từ App Store, mở một lần, rồi thử lại.");
    if (e.state === "setup")
      throw new Error("Xcode chưa sẵn sàng: người dùng cần mở Xcode một lần để đồng ý giấy phép và cài thành phần.");
    return e;
  }

  // ---- Dự án trong thư mục đã cấp
  /** Chưa tìm xong dự án thì coi như có: lượt đầu của phiên không bị thiếu công cụ. */
  maybe(chat: string) { return this.has_.get(chat) !== false; }
  has(chat: string | null) { return !!chat && this.has_.get(chat) === true; }
  async projects(chat: string): Promise<XcodeProject[]> {
    const list = (await Promise.all(this.d.roots(chat).map((r) => findProjects(r.root)))).flat();
    const was = this.has_.get(chat);
    this.has_.set(chat, list.length > 0);
    if (was !== list.length > 0) for (const f of this.seen) f(chat);
    return list;
  }
  forget(chat: string) { this.has_.delete(chat); }
  /** Dự án của lời gọi: theo tên hay đường dẫn, bỏ trống thì dự án đang chọn. Thẻ duyệt và lúc dựng dùng chung. */
  async project(chat: string, want?: string): Promise<XcodeProject> {
    const list = await this.projects(chat);
    if (!list.length) throw new Error("Chưa thấy dự án Xcode (.xcodeproj, .xcworkspace, Package.swift) trong thư mục.");
    const key = want ?? this.chosen.get(chat);
    const hit = key ? list.find((p) => p.path === key || p.name === key || path.dirname(p.path) === key) : list[0];
    if (hit) return hit;
    if (!want) return list[0];
    throw new Error(`Không có dự án ${want}. Các dự án: ${names(list.map((p) => p.path))}`);
  }
  choose(chat: string, project: string) { this.chosen.set(chat, project); }

  private dd(p: XcodeProject) {
    return path.join(this.d.cache, crypto.createHash("sha256").update(p.path).digest("hex").slice(0, 16));
  }
  private async schemes(p: XcodeProject): Promise<Schemes> {
    const stamp = stampOf(p);
    const c = this.lists.get(p.path);
    if (c && c.stamp === stamp) return c.v;
    const w = where(p);
    // -list không nhận -derivedDataPath (chỉ dùng được khi đã có -scheme).
    const r = await this.tool("xcodebuild", ["-list", "-json", ...w.args], { cwd: w.cwd, timeout: 180_000 });
    const v = parseList(r);
    if (!v) throw new Error(`Xcode không đọc được dự án: ${reason(r) || "không rõ lý do"}`);
    if (!v.schemes.length) throw new Error("Dự án chưa có scheme nào. Mở bằng Xcode một lần để Xcode tạo scheme.");
    this.lists.set(p.path, { stamp, v });
    return v;
  }
  private async destinations(p: XcodeProject, scheme: string): Promise<Dest[]> {
    const sims = await this.tool("simctl", ["list", "-j", "devices"], { timeout: 30_000 });
    let list: ReturnType<typeof parseSims> = [];
    try {
      list = parseSims(sims.out);
    } catch (e) {
      // Dịch vụ máy giả lập đang khởi động lại: vẫn còn máy Mac và mục "chỉ dựng".
      console.warn("[xcode] danh sách máy giả lập:", (e as Error).message, reason(sims));
    }
    const phones = await this.phones();
    const key = `${p.path}\n${scheme}`;
    const stamp = `${stampOf(p)}|${[...list, ...phones.filter((q) => q.ready)].map((s) => s.udid).join()}`;
    let c = this.dests.get(key);
    if (!c || c.stamp !== stamp) {
      const w = where(p);
      const r = await this.tool("xcodebuild",
        ["-showdestinations", ...w.args, "-scheme", scheme, "-derivedDataPath", this.dd(p)],
        { cwd: w.cwd, timeout: 180_000 });
      const v = parseDestinations(r.out);
      if (!v.length) throw new Error(`Xcode không đưa ra nơi chạy nào cho ${scheme}: ${reason(r)}`);
      c = { stamp, v };
      this.dests.set(key, c);
    }
    return withState(c.v, list);
  }
  /** iPhone, iPad thật mà máy này biết, kể cả máy đang tắt hay chưa cắm. */
  async phones(): Promise<Phone[]> {
    const r = await this.tool("devicectl",
      ["list", "devices", "-q", "--omit-deprecated-fields-in-json", "-j", "-"], { timeout: 20_000 });
    try {
      return parsePhones(r.out);
    } catch (e) {
      // Xcode 14 trở xuống không có devicectl: coi như không có máy thật nào.
      console.warn("[xcode] danh sách máy thật:", (e as Error).message, reason(r));
      return [];
    }
  }

  /** Mọi thứ khung cần vẽ. Lỗi đọc dự án nằm trong error để khung vẫn hiện được phần còn lại. */
  async view(chat: string, fresh = false): Promise<View> {
    const env = await this.env(fresh);
    const base: View = { ...EMPTY, env: { state: env.state, version: env.version },
      old: env.state === "ok" && major(env) < 16 };
    const projects = await this.projects(chat);
    if (!projects.length) return base;
    const p = await this.project(chat);
    const root = this.d.roots(chat).map((r) => r.root).find((r) => p.path.startsWith(r + path.sep)) ?? "";
    const some = { ...base, root, projects, project: p.path, job: this.job(p.path) };
    if (env.state !== "ok") return some;
    try {
      const o = await this.options(p);
      return { ...some, ...o };
    } catch (e) {
      return { ...some, error: (e as Error).message };
    }
  }
  private async options(p: XcodeProject, want: Partial<Pick> = {}) {
    const s = await this.schemes(p);
    const m = this.memo[p.path];
    const one = (list: string[], a: string | undefined, b: string | undefined, what: string) => {
      if (a && !list.includes(a)) throw new Error(`Không có ${what} "${a}". Đang có: ${names(list)}`);
      return a || (b && list.includes(b) ? b : list[0]);
    };
    const own = s.schemes.includes(p.name) ? p.name : undefined;
    const scheme = one(s.schemes, want.scheme, m?.scheme ?? own, "scheme");
    const config = one(s.configs, want.config, m?.config ?? "Debug", "cấu hình");
    const dests = await this.destinations(p, scheme);
    let dest = dests.find((x) => x.id === m?.dest) ?? pickDest(dests, p.kind === "package");
    if (want.dest) {
      const k = want.dest.trim().toLowerCase();
      const hits = dests.filter((x) => [x.id, x.udid, x.name, `${x.name} (${x.os})`, `${x.name} ${x.os}`]
        .some((v) => v?.toLowerCase() === k));
      // Cùng tên ở hai bản iOS: lấy máy đang bật, rồi bản mới nhất (xcodebuild liệt kê cũ trước).
      dest = hits.find((x) => x.booted) ?? hits.at(-1) ?? null;
      if (!dest) throw new Error(`Không có nơi chạy "${want.dest}". Đang có: ${names(dests.map((x) => x.udid
        ? `${x.name} (${x.os})` : x.id))}`);
    }
    if (!dest) throw new Error("Chưa có nơi nào để chạy dự án này.");
    const noRuntime = p.kind !== "package" && !dests.some((x) => x.kind === "sim" || x.kind === "mac")
      && dests.some((x) => x.platform === "iOS Simulator");
    return { schemes: s.schemes, configs: s.configs, dests, noRuntime, pick: { scheme, config, dest: dest.id } };
  }
  /** Người dùng đổi scheme, cấu hình, nơi chạy: nhớ cho lần sau. */
  async set(chat: string, want: Ask): Promise<View> {
    const p = await this.project(chat, want.project);
    this.choose(chat, p.path);
    if (want.scheme || want.config || want.dest) {
      const { pick } = await this.options(p, want);
      this.remember(p.path, pick);
    }
    return this.view(chat);
  }
  private readMemo(): Record<string, Pick & { at: number }> {
    try {
      return JSON.parse(fs.readFileSync(this.d.memo, "utf8")) as Record<string, Pick & { at: number }>;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT")
        console.warn("[xcode] lựa chọn đã nhớ:", (e as Error).message);
      return {};
    }
  }
  private remember(project: string, pick: Pick) {
    this.memo[project] = { ...pick, at: Date.now() };
    const keep = Object.entries(this.memo).sort((a, b) => b[1].at - a[1].at).slice(0, 100);
    this.memo = Object.fromEntries(keep);
    fs.writeFileSync(this.d.memo, JSON.stringify(this.memo), { mode: 0o600 });
  }

  // ---- Việc đang chạy
  job(project: string): Job | null {
    const j = this.jobs.get(project);
    if (!j) return null;
    const { log: _l, ac: _a, asked: _s, done: _d, ...v } = j;
    return v;
  }
  log(project: string) { return this.jobs.get(project)?.log ?? ""; }
  private live(project: string) {
    const j = this.jobs.get(project);
    return j && LIVE.has(j.state) ? j : null;
  }
  private set_(j: Live, s: Partial<Job>) {
    Object.assign(j, s);
    if (!LIVE.has(j.state)) j.ended = Date.now();
    for (const f of this.subs) f(j.project);
  }
  private write(j: Live, s: string) {
    j.log = (j.log + s).slice(-LOG_KEEP);
    for (const f of this.logs) f(j.project, s);
  }

  /** Kiểm mọi lựa chọn trước, chạy sau: gõ sai scheme thì báo ngay tên đúng chứ không mở Terminal. */
  async start(chat: string, action: Action, ask: Ask, by: Job["by"],
    signal?: AbortSignal): Promise<{ job: Job; done: Promise<void> }> {
    const env = await this.need();
    const p = await this.project(chat, ask.project);
    const o = await this.options(p, ask);
    const dest = o.dests.find((x) => x.id === o.pick.dest)!;
    if (dest.kind === "any" && action !== "build") {
      throw new Error(`${dest.name} chỉ dùng để dựng. Chọn một máy cụ thể để ${
        action === "test" ? "kiểm thử" : "chạy"}.`);
    }
    if (action === "test" && dest.kind === "sim") this.d.releaseSim(dest.udid!);
    if (action === "run" && p.kind === "package" && dest.kind !== "mac")
      throw new Error("Gói Swift chỉ chạy được trên máy Mac này: chọn máy Mac làm nơi chạy.");
    for (const t of ask.only ?? [])
      if (!/^[^\s/][^/\x00-\x1f]*(?:\/[^/\x00-\x1f]+){0,2}$/.test(t))
        throw new Error(`Tên kiểm thử không hợp lệ: ${t}`);
    const prev = this.live(p.path);
    if (prev && prev.state !== "running") throw new Error("Dự án này đang dựng dở. Đợi xong hoặc dừng trước đã.");
    if (prev) await this.stop(p.path);
    await fs.promises.mkdir(this.d.cache, { recursive: true });
    const free = await (this.d.free ?? freeBytes)(this.d.cache);
    if (free < MIN_FREE)
      throw new Error(`Ổ đĩa chỉ còn ${(free / 1024 ** 3).toFixed(1)} GB trống, cần ít nhất 5 GB để dựng.`);
    this.choose(chat, p.path);
    this.remember(p.path, o.pick);
    // Đọc dự án lần đầu có thể mất hàng chục giây: người dùng bấm Dừng trong lúc ấy thì không dựng nữa.
    if (signal?.aborted) throw new Error("Đã dừng.");
    // Hai lời gọi tới cùng lúc: lời gọi sau thấy việc vừa giữ chỗ ở đây.
    if (this.live(p.path)) throw new Error("Dự án này đang dựng dở. Đợi xong hoặc dừng trước đã.");
    const j: Live = { id: crypto.randomBytes(5).toString("hex"), action,
      state: action === "test" ? "testing" : "building",
      project: p.path, scheme: o.pick.scheme, config: o.pick.config, dest, tab: "", at: Date.now(), problems: [], by,
      chat, log: "", ac: new AbortController(), asked: false, done: Promise.resolve() };
    this.jobs.set(p.path, j);
    this.set_(j, {});
    const halt = this.d.halt();
    const onHalt = () => { j.asked = true; j.ac.abort(); };
    halt.addEventListener("abort", onHalt, { once: true });
    j.done = this.work(env, p, j, chat, ask)
      .catch((e: Error) => {
        console.error("[xcode]", action, e.message);
        this.set_(j, j.asked ? { state: "stopped" }
          : { state: "failed", note: e.message, ...this.hint(j, e.message) });
      })
      .finally(() => halt.removeEventListener("abort", onHalt));
    return { job: this.job(p.path)!, done: j.done };
  }

  private async work(env: XcodeEnv, p: XcodeProject, j: Live, chat: string, ask: Ask) {
    const w = where(p);
    const dd = this.dd(p);
    const res = path.join(dd, "Results", `${j.id}.xcresult`);
    // Gói kết quả của lần trước có thể nặng hàng trăm MB: mỗi dự án chỉ giữ bản mới nhất.
    await fs.promises.rm(path.dirname(res), { recursive: true, force: true });
    await fs.promises.mkdir(path.dirname(res), { recursive: true });
    await fs.promises.writeFile(path.join(dd, ".used"), "");
    const common = [...w.args, "-scheme", j.scheme, "-configuration", j.config, "-destination", j.dest.id,
      "-derivedDataPath", dd];
    const verb = [...(ask.clean ? ["clean"] : []), j.action === "test" ? "test" : "build"];
    // Máy bật song song với lúc dựng: dựng xong là mở app được ngay, và người dùng thấy máy đang lên.
    const chatOf = j.by === "model" ? chat : undefined;
    const boot = j.action === "run" && j.dest.kind === "sim"
      ? this.boot(j.dest.udid!, j.ac.signal, chatOf).catch((e: Error) => {
        // Lúc mở app còn bật lại một lần nữa và báo lỗi cho người dùng ở đó.
        console.warn("[xcode] bật máy trước:", e.message);
      }) : Promise.resolve();
    const only = j.action === "test" ? (ask.only ?? []).map((t) => `-only-testing:${t}`) : [];
    const bin = cli(env, "xcodebuild");
    const cmd = sh([...bin, ...verb, ...common, ...only, "-resultBundlePath", res]);
    j.tab = await this.tabs.open(chat, w.cwd);
    if (j.asked) return this.set_(j, { state: "stopped" });
    this.write(j, `$ xcodebuild ${verb.join(" ")} · ${j.scheme} · ${j.config} · ${j.dest.name}\n`);
    const r = await this.tabs.exec(j.tab, `cd ${sh([w.cwd])} && ${cmd}`, (s) => this.write(j, s));
    const cut = j.asked || r.code === 130 || r.code === 143 || /\*\* \w+ INTERRUPTED \*\*/.test(j.log.slice(-4000));
    if (cut) return this.set_(j, { state: "stopped" });
    const got = await this.results(env, j, res, r.code);
    if (!got.ok) {
      const why = (got.set.problems ?? []).filter((x) => x.kind !== "warning").map((x) => x.message).join("\n");
      return this.set_(j, { ...got.set, ...this.hint(j, why || (got.set.note ?? "")), state: "failed" });
    }
    if (j.action !== "run") return this.set_(j, { ...got.set, state: "ok" });
    this.set_(j, got.set);
    await this.launch(env, p, j, common, w.cwd, chat, boot);
  }

  private hint(j: Live, text: string): Partial<Job> {
    const hint = j.dest.platform.endsWith("Simulator") || j.dest.kind === "mac" ? "" : deviceHint(text);
    return hint ? { hint } : {};
  }

  /** Lỗi, cảnh báo, kết quả kiểm thử; gói kết quả không đọc được thì lấy từ nhật ký. */
  private async results(env: XcodeEnv, j: Live, res: string, code: number):
    Promise<{ ok: boolean; set: Partial<Job> }> {
    let problems: Problem[] = [];
    let tests: Job["tests"];
    let ok = code === 0;
    const read = async <T>(args: string[], f: (s: string) => T): Promise<T | null> => {
      const r = await this.tool("xcresulttool", ["get", ...args, "--path", res, "--compact"], { timeout: 120_000 });
      try {
        if (r.code !== 0) throw new Error(reason(r));
        return f(r.out);
      } catch (e) {
        console.warn("[xcode] không đọc được gói kết quả:", args[0], (e as Error).message);
        return null;
      }
    };
    const b = major(env) >= 16 && fs.existsSync(res) ? await read(["build-results"], parseBuild) : null;
    if (b) problems = b.problems;
    if (!b || (code !== 0 && !b.problems.some((x) => x.kind === "error"))) {
      const more = problemsFromLog(j.log).filter((x) => x.kind === "error" || !b);
      problems = [...problems, ...more];
    }
    if (j.action === "test" && b) {
      const t = await read(["test-results", "tests"], parseTests);
      if (t && t.passed + t.failed + t.skipped > 0) {
        tests = { passed: t.passed, failed: t.failed, skipped: t.skipped };
        // Kiểm thử hỏng cũng nằm trong lỗi dựng dưới dạng khác: giữ bản có tên kiểm thử và dòng.
        const said = new Set(t.problems.map((x) => `${x.file}:${x.line}`));
        problems = [...t.problems, ...problems.filter((x) => !said.has(`${x.file}:${x.line}`))];
        ok = ok && t.failed === 0;
      }
    }
    problems = await Promise.all(problems.slice(0, 200).map(async (x) => {
      if (!x.file) return x;
      // xcodebuild ghi đường dẫn theo liên kết (/tmp): đưa về đường dẫn thật để so với thư mục đã cấp.
      const file = await fs.promises.realpath(x.file).catch((e: NodeJS.ErrnoException) => {
        console.warn("[xcode] tệp trong lỗi không còn:", e.code);
        return x.file!;
      });
      return { ...x, file };
    }));
    const bad = problems.some((x) => x.kind !== "warning");
    const tail = j.log.trimEnd().split("\n").slice(-12).join("\n");
    return { ok, set: { problems, ...(tests ? { tests } : {}),
      ...(ok || bad ? {} : { note: tail || `xcodebuild thoát với mã ${code}` }) } };
  }

  // ---- Chạy app vừa dựng
  private async product(p: XcodeProject, j: Live, common: string[], cwd: string) {
    if (p.kind === "package") {
      const dir = path.join(this.dd(p), "Build/Products", j.config);
      const list = (await fs.promises.readdir(dir, { withFileTypes: true }))
        .filter((e) => e.isFile() && !path.extname(e.name) && (fs.statSync(path.join(dir, e.name)).mode & 0o111) !== 0)
        .map((e) => e.name);
      const exe = list.find((n) => n === j.scheme) ?? (list.length === 1 ? list[0] : undefined);
      if (exe) return { app: "", bundle: "", exe: path.join(dir, exe) };
      throw new Error(list.length ? `Gói có nhiều chương trình (${names(list)}): chọn scheme cùng tên để chạy.`
        : "Gói này là thư viện, không có chương trình để chạy. Dùng Kiểm thử.");
    }
    const r = await this.tool("xcodebuild", ["-showBuildSettings", "-json", ...common],
      { cwd, timeout: 180_000, signal: j.ac.signal });
    const at = r.out.indexOf("[\n");
    type T = { target: string; buildSettings: Record<string, string | undefined> };
    let all: T[] = [];
    try {
      all = JSON.parse(r.out.slice(Math.max(0, at))) as T[];
    } catch (e) {
      throw new Error(`Đã dựng xong nhưng không tìm được app để chạy: ${reason(r) || (e as Error).message}`,
        { cause: e });
    }
    const runs = all.filter((t) =>
      /product-type\.(application|tool)(\.|$)/.test(t.buildSettings.PRODUCT_TYPE ?? ""));
    const s = (runs.find((t) => t.target === j.scheme) ?? runs[0])?.buildSettings;
    if (!s?.TARGET_BUILD_DIR || !s.EXECUTABLE_PATH) throw new Error("Scheme này không dựng ra app nào để chạy.");
    const isApp = !!s.WRAPPER_NAME?.endsWith(".app");
    return { app: isApp ? path.join(s.TARGET_BUILD_DIR, s.WRAPPER_NAME!) : "",
      bundle: s.PRODUCT_BUNDLE_IDENTIFIER ?? "",
      exe: path.join(s.TARGET_BUILD_DIR, s.EXECUTABLE_PATH) };
  }
  private async launch(env: XcodeEnv, p: XcodeProject, j: Live, common: string[], cwd: string, chat: string,
    boot: Promise<unknown>) {
    const t = await this.product(p, j, common, cwd);
    if (t.app) j.app = { path: t.app, bundle: t.bundle };
    let line = sh([t.exe]);
    const step = async (state: JobState, name: "simctl" | "devicectl", args: string[], ms: number, fail: string,
      go: () => Promise<RunOut> = () => this.tool(name, args, { timeout: ms, signal: j.ac.signal })) => {
      if (j.asked) return;
      this.set_(j, { state });
      this.write(j, `$ ${name} ${args.slice(0, name === "simctl" ? 2 : 3).join(" ")}\n`);
      const r = await go();
      if (r.code !== 0 && !j.asked) throw new Error(`${fail}: ${reason(r)}`);
    };
    if (j.dest.kind === "sim") {
      const id = j.dest.udid!;
      await step("booting", "simctl", ["bootstatus", id, "-b"], 300_000, "Không bật được máy giả lập",
        async () => {
          await boot;
          // Người dùng có thể đã tắt máy trong lúc dựng.
          return this.boot(id, j.ac.signal, j.by === "model" ? chat : undefined);
        });
      const put = () => this.tool("simctl", ["install", id, t.app], { timeout: 180_000, signal: j.ac.signal });
      await step("installing", "simctl", ["install", id, t.app], 180_000, "Không cài được app vào máy giả lập",
        () => (j.by === "model" && this.d.asStep ? this.d.asStep(id, chat, j.ac.signal, put) : put()));
      const sim = cli(env, "simctl");
      line = sh([...sim, "launch", "--console-pty", "--terminate-running-process", id, t.bundle]);
    }
    if (j.dest.kind === "device") {
      const id = j.dest.udid!;
      await step("installing", "devicectl", ["device", "install", "app", "-q", "-d", id, t.app], 300_000,
        "Không cài được app vào máy");
      line = sh([...cli(env, "devicectl"), "device", "process", "launch", "-q", "-d", id, "--console",
        "--terminate-existing", t.bundle]);
    }
    if (j.asked) return this.set_(j, { state: "stopped" });
    this.set_(j, { state: "running" });
    this.write(j, `$ ${path.basename(t.app || t.exe)}\n`);
    const from = Date.now();
    const r = await this.tabs.exec(j.tab, line, (s) => this.write(j, s));
    if (!r.done) return this.set_(j, { state: "ok", note: "App chạy đã quá một ngày, Synchro thôi theo dõi." });
    // Ctrl-C gửi thẳng tới app: thoát vì bị dừng không phải là app hỏng.
    if (j.asked || r.code === 130 || r.code === 143) return this.set_(j, { state: "stopped" });
    if (j.dest.kind === "sim" && r.code === 0) {
      const sig = await this.killer(j.dest.udid!, t.bundle, from, j.ac.signal);
      if (j.asked) return this.set_(j, { state: "stopped" });
      if (sig) return this.set_(j, { state: "failed", crashed: true,
        note: `App dừng đột ngột (${sig}). Xem nhật ký.` });
    }
    // Máy thật khóa màn hình hay chưa tin cậy tài khoản: devicectl thoát ngay kèm lý do ở cuối nhật ký.
    this.set_(j, r.code === 0 ? { state: "ok" }
      : { state: "failed", note: `App thoát với mã ${r.code}. Xem nhật ký.`, ...this.hint(j, j.log.slice(-3000)) });
  }

  /**
   * Tín hiệu đã làm app trên máy giả lập dừng, rỗng nếu app tự thoát hay bị đóng. simctl luôn trả mã 0 kể cả khi app
   * hỏng, nên phải hỏi nhật ký của chính máy đó.
   */
  private async killer(udid: string, bundle: string, from: number, signal: AbortSignal): Promise<string> {
    // Mốc cố định, không phải "mấy giây vừa qua": máy bận thì lệnh này mở chậm, tính lùi sẽ lọt mất dòng cần tìm.
    const since = Math.floor(Math.max(from, Date.now() - 60_000) / 1000);
    const r = await this.tool("simctl", ["spawn", udid, "log", "show", "--style", "compact", "--start", `@${since}`,
      "--predicate", 'process == "launchd_sim" AND eventMessage CONTAINS "exited due to"'],
      { timeout: 60_000, signal });
    if (r.code !== 0) console.warn("[xcode] không rõ vì sao app dừng:", reason(r));
    const last = r.out.split("\n").filter((l) => l.includes(`UIKitApplication:${bundle}[`)).at(-1);
    const sig = /exited due to (SIG[A-Z]+)/.exec(last ?? "")?.[1] ?? "";
    // Vuốt bỏ app, mở app khác đè lên hay tắt máy cũng dừng app bằng hai tín hiệu này: không phải app hỏng.
    return sig === "SIGTERM" || sig === "SIGKILL" ? "" : sig;
  }

  async stop(project: string): Promise<boolean> {
    const j = this.live(project);
    if (!j) return false;
    j.asked = true;
    j.ac.abort();
    if (j.tab) await this.tabs.stop(j.tab, () => LIVE.has(j.state));
    await j.done;
    return true;
  }
  /** Dừng việc của dự án đang mở ở đoạn chat này. */
  async halt(chat: string) {
    const p = await this.project(chat);
    return this.stop(p.path);
  }

  /** Tải iOS cho máy giả lập (nhiều GB): chỉ chạy khi chính người dùng bấm, trong Terminal để thấy tiến độ. */
  async runtime(chat: string): Promise<string> {
    const env = await this.need();
    const cwd = this.d.roots(chat)[0]?.root;
    if (!cwd) throw new Error("Chưa mở thư mục nào.");
    const tab = await this.tabs.open(chat, cwd);
    const bin = cli(env, "xcodebuild");
    this.tabs.exec(tab, sh([...bin, "-downloadPlatform", "iOS"]), () => {})
      .then(() => { this.dests.clear(); for (const f of this.subs) f(""); })
      .catch((e: Error) => console.error("[xcode] tải iOS cho máy giả lập:", e.message));
    return tab;
  }

  // ---- Đi tới chỗ lỗi
  private file(chat: string, f: string) { return guard(f, this.d.roots(chat), "ro", undefined, this.d.deny); }
  /** Vài dòng quanh chỗ lỗi, chỉ với tệp trong thư mục đã cấp. */
  async excerpt(chat: string, file: string, line: number): Promise<{ from: number; lines: string[] }> {
    const real = this.file(chat, file);
    if ((await fs.promises.stat(real)).size > 2 * 1048576) throw new Error("Tệp quá lớn để xem ở đây.");
    const all = (await fs.promises.readFile(real, "utf8")).split("\n");
    const from = Math.max(1, Math.min(line, all.length) - 4);
    return { from, lines: all.slice(from - 1, from + 8).map((l) => l.replace(/\r$/, "").slice(0, 400)) };
  }
  async openAt(chat: string, file: string, line?: number) {
    await this.need();
    const real = this.file(chat, file);
    const r = await this.tool("xed", [...(line ? ["--line", String(line)] : []), real], { timeout: 30_000 });
    if (r.code !== 0) throw new Error(`Xcode không mở được tệp: ${reason(r)}`);
  }
  async openProject(chat: string) {
    const env = await this.env();
    if (env.state === "none") throw new Error("Máy này chưa có Xcode.");
    const target = env.state === "ok" ? [(await this.project(chat)).path] : [];
    const r = await this.d.run("/usr/bin/open", ["-a", xcodeApp(env), ...target], { timeout: 30_000 });
    if (r.code !== 0) throw new Error(`Không mở được Xcode: ${reason(r)}`);
  }

  /** Sản phẩm dựng của dự án lâu không dùng: xóa sau 14 ngày (chỉ thư mục do app tạo). */
  async prune() {
    const list = await fs.promises.readdir(this.d.cache).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") console.warn("[xcode] dọn sản phẩm dựng:", e.message);
      return [];
    });
    for (const n of list.filter((x) => /^[0-9a-f]{16}$/.test(x))) {
      const dir = path.join(this.d.cache, n);
      const at = fs.statSync(path.join(dir, ".used"), { throwIfNoEntry: false })?.mtimeMs
        ?? fs.statSync(dir, { throwIfNoEntry: false })?.mtimeMs ?? Date.now();
      if (Date.now() - at > KEEP_MS && !this.busy(dir)) await fs.promises.rm(dir, { recursive: true, force: true });
    }
  }
  private busy(dir: string) {
    return [...this.jobs.values()]
      .some((j) => LIVE.has(j.state) && this.dd({ path: j.project } as XcodeProject) === dir);
  }
}

async function freeBytes(dir: string) {
  const s = await fs.promises.statfs(dir);
  return s.bavail * s.bsize;
}
