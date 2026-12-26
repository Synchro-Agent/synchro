// Lõi cầu nối, không phụ thuộc Electron: ghép kho bí mật, nhật ký, chính sách, quyền thư mục, hàng chờ duyệt, tạm dừng,
// công cụ tệp và shell, kênh tới máy chủ. index.ts nối lõi này với Electron (safeStorage, powerMonitor, utilityProcess,
// IPC, cửa sổ); kiểm thử chạy thẳng lõi này bằng Node.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  CallEnvelope,
  CallEvent,
  CallOrigin,
  CallResult,
  DeskErr,
  DeskFolder,
  DeskManifest,
  DeskPlugin,
  DeskState,
} from "../../../shared/desktop/protocol";
import { DESK_LIMITS, DESKTOP_PROTO } from "../../../shared/desktop/protocol";
import type { DeskIssue, DeskPhase, DeskStatus, FolderScan } from "../../../shared/desktop/webapi";
import type { AgentSnapshot, FullPolicy, PermSpec, ToolCtx } from "../contracts";
import { Approvals, type CardView } from "./approvals";
import { Audit } from "./audit";
import { Channel, type ConnectInfo, type Http, type WsLike } from "./channel";
import { Backups } from "./fs/backup";
import { folderTree, fsTools } from "./fs/fstools";
import { guard, inside, realish, type Root } from "./fs/pathguard";
import { FolderScanner } from "./fs/scan";
import { Grants } from "./grants";
import { loginEnv } from "./loginenv";
import { DeviceKeys, type DeviceMeta, type PairResult } from "./pairing";
import { PauseState, type PauseBy } from "./pause";
import { type Mode, Policy, validConv } from "./policy";
import { Registry } from "./registry";
import { type Cipher, Vault } from "./secrets";
import { PtyClient, type Transport } from "./shell/ptyclient";
import { shellTools } from "./shell/shelltools";
import { Signin } from "./signin";
import { bridgeEn } from "../i18n/bridge";
import { CodeSessions } from "../code/sessions";

export type CoreOpts = {
  dataDir: string;
  server: string;
  cipher: Cipher;
  http: Http;
  ws(url: string): WsLike;
  pty(): Transport;
  scripts: string;
  trash(p: string): Promise<void>;
  ui: { show(card: CardView): void; hide(id: string): void; changed(n: number): void };
  confirmElevated(spec: PermSpec): Promise<boolean>;
  meta: DeviceMeta;
  env?(): Promise<Record<string, string>>;
  rg?(): Promise<string | null>;
  /** Thư mục nhà chứa .synchro/worktrees (kiểm thử dùng thư mục tạm). */
  home?: string;
  /** Ngôn ngữ của app (theo web hay theo macOS): tiêu đề thẻ gửi về chat theo ngôn ngữ này. */
  lang?(): "vi" | "en";
  /** Xóa dấu thời gian của sudo (sudo -K) trước mỗi lệnh model gửi vào Terminal. */
  sudoReset(): Promise<void>;
};

export class Core {
  readonly vault: Vault;
  readonly audit: Audit;
  readonly policy: Policy;
  readonly pause = new PauseState();
  readonly grants: Grants;
  readonly approvals: Approvals;
  readonly registry: Registry;
  readonly backups: Backups;
  readonly code: CodeSessions;
  readonly keys: DeviceKeys;
  readonly signin = new Signin();
  readonly channel: Channel;
  private ptyClient: PtyClient | null = null;
  // Vùng công cụ không bao giờ đụng tới dù nằm trong thư mục đã cấp: dữ liệu của chính app (kho bí mật, quyền, nhật ký,
  // bản sao) và ~/Library (thư, tin nhắn, cookie) khi người dùng cấp cả thư mục nhà.
  readonly deny: string[];
  private scanner = new FolderScanner();
  private who: { id: string; email: string } | null = null;
  private net: "connecting" | "online" | "offline" = "offline";
  // Tự ghép nối: đăng nhập Synchro trong app là máy tự nối với tài khoản, không nút, không mã. pairing: lần đang chạy;
  // issue: vì sao chưa nối được (hiện ở Cài đặt → Máy Mac này); revokedFor: tài khoản vừa gỡ máy này ở trang web,
  // không tự nối lại cho tới khi người dùng đăng nhập lại.
  private pairing: Promise<void> | null = null;
  private adopting: Promise<void> | null = null;
  private pairTimer: NodeJS.Timeout | null = null;
  private pairFails = 0;
  private issue: DeskIssue | null = null;
  private revokedFor: string | null = null;
  private subs = new Set<(s: AgentSnapshot) => void>();
  /** mcpcu gắn vào: plugin theo đoạn chat và quyền macOS của computer use (cho manifest). */
  plugins: (chat: string) => Promise<DeskPlugin[]> = async () => [];
  cu: () => { screen: boolean; ax: boolean } = () => ({ screen: false, ax: false });
  /** Shell báo thẻ Toàn quyền đang mở (main/fullaccess.ts). */
  fullAsking: () => boolean = () => false;

  constructor(private o: CoreOpts) {
    fs.mkdirSync(o.dataDir, { recursive: true, mode: 0o700 });
    const d = fs.realpathSync.native(o.dataDir);
    this.deny = [d, path.join(os.homedir(), "Library")];
    this.vault = new Vault(path.join(d, "vault.bin"), o.cipher);
    this.audit = new Audit(path.join(d, "audit"), (s) => this.vault.redact(s));
    this.policy = new Policy(path.join(d, "policy.json"), () => this.policyKey());
    this.grants = new Grants(path.join(d, "grants.json"), {
      key: () => this.policyKey(),
      protect: [d],
      trees: path.join(realish(o.home ?? os.homedir()), ".synchro", "worktrees"),
      removed: (chat, tree) => this.code.detached(chat, tree),
    });
    this.code = new CodeSessions({
      dir: path.join(d, "code"),
      trees: path.join(realish(o.home ?? os.homedir()), ".synchro", "worktrees"),
      grants: this.grants,
      env: () => this.env(),
      trash: o.trash,
    });
    this.backups = new Backups(path.join(d, "backups"));
    this.keys = new DeviceKeys(this.vault);
    this.approvals = new Approvals({
      show: (c) => o.ui.show(c),
      hide: (id) => o.ui.hide(id),
      changed: (n) => {
        o.ui.changed(n);
        this.emit();
      },
      max: DESK_LIMITS.pendingApprovals,
      waitMs: DESK_LIMITS.approvalWaitMs,
    });
    this.registry = new Registry({
      gateCtx: () => ({
        whoami: this.who ? { uid: this.who.id } : null,
        device: this.keys.id() ? { id: this.keys.id()!, uid: this.keys.uid() ?? "" } : null,
        pause: this.pause.view(),
        remote: this.policy.remote,
      }),
      policy: this.policy,
      approvals: this.approvals,
      audit: this.audit,
      redact: (s) => this.vault.redact(s),
      ctx: (env, signal, progress) => this.ctx(env, signal, progress),
      confirmElevated: (s) => o.confirmElevated(s),
      halt: () => this.pause.signal(),
      tr: (s) => (o.lang?.() === "en" ? bridgeEn(s) : s),
      before: (env) => this.code.before(env.conv, env.turn),
      asking: () => this.fullAsking(),
    });
    this.channel = new Channel({
      http: o.http,
      ws: o.ws,
      device: () => (this.keys.paired() ? { id: this.keys.id()!, sign: (m) => this.keys.sign(m) } : null),
      state: () => ({ state: this.deskState(), rev: this.rev(null), remote: this.policy.remote }),
      hello: () => ({ app: o.meta.app, os: o.meta.os, arch: o.meta.arch }),
      call: (env, cancel, emit) => this.invoke(env, cancel, emit),
      manifest: (conv, origin) => this.manifest(conv, origin),
      rejected: (env, code, why) => this.rejected(env, code, why),
      stopAll: () => this.pause.haltAll("stopall"),
      phase: (p, info) => this.onPhase(p, info),
      bye: (reason) => this.onBye(reason),
    });
    this.pause.onChange((v) => {
      if (v.paused) this.approvals.cancelAll(v.locked ? "locked" : "paused");
      this.channel.sendState();
      this.emit();
    });
    for (const t of [
      ...fsTools({ backups: this.backups, trash: o.trash, rg: o.rg ?? (async () => null) }),
      ...shellTools({
        client: () => this.pty(),
        env: () => this.env(),
        scripts: o.scripts,
        deny: this.deny,
        sudoReset: () => o.sudoReset(),
      }),
    ])
      this.registry.register(t);
    this.pause.onHalt((why) => void this.haltShell(why));
    this.audit.prune();
    this.backups.prune();
    void this.code.prune();
  }

  // R3: tạm dừng, khóa máy hay "Dừng mọi việc" cũng dừng lệnh model đã chạy mà còn chạy sau thời gian chờ của
  // shell_run (Ctrl-C, rồi SIGTERM), và ghi lại trong nhật ký.
  private async haltShell(why: string) {
    const c = this.ptyClient;
    if (!c) return;
    let done: { tab: string; chat: string | null; how: string }[];
    try {
      done = await c.call<{ tab: string; chat: string | null; how: string }[]>({ op: "halt" });
    } catch (e) {
      console.error("[core] dừng lệnh đang chạy:", (e as Error).message);
      return;
    }
    for (const h of done) {
      this.audit.append({
        uid: this.who?.id ?? "",
        device: this.keys.id() ?? "",
        chat: h.chat,
        turn: "",
        origin: "desktop",
        tool: "shell_run",
        cls: "none",
        target: `tab ${h.tab}`,
        decision: "paused",
        ms: 0,
        ok: true,
        summary: `Dừng lệnh còn chạy (${why}): ${h.how}`,
      });
    }
  }

  private policyKey() {
    let k = this.vault.get("policy.key");
    if (!k) {
      k = crypto.randomBytes(32).toString("base64url");
      this.vault.set("policy.key", k);
    }
    return k;
  }
  env(): Promise<Record<string, string>> {
    return this.o.env ? this.o.env() : loginEnv();
  }
  /** PtyHost mở khi cần lần đầu; chết thì lần gọi sau mở lại. */
  pty(): PtyClient {
    if (!this.ptyClient) {
      const t = this.o.pty();
      const c = new PtyClient(t);
      this.ptyClient = c;
      c.on((e) => this.ptyEvents.forEach((f) => f(e)));
    }
    return this.ptyClient;
  }
  ptyEvents = new Set<(e: Parameters<Parameters<PtyClient["on"]>[0]>[0]) => void>();
  ptyDied(reason: string) {
    this.ptyClient?.fail(reason);
    this.ptyClient = null;
  }

  draftDir(chat: string | null) {
    // Tên thư mục là băm của mã đoạn chat: không ký tự nào của mã (".", "/") đi được vào đường dẫn.
    const name = crypto.createHash("sha256").update(`draft\n${chat ?? ""}`).digest("hex").slice(0, 32);
    const d = path.join(this.deny[0], "drafts", name);
    fs.mkdirSync(d, { recursive: true });
    return fs.realpathSync.native(d);
  }
  ctx(env: CallEnvelope, signal: AbortSignal, progress: (t: string) => void): ToolCtx {
    const chat = env.conv ?? "";
    const draftDir = this.draftDir(env.conv);
    const grants = () => this.grants.views(chat);
    return {
      env,
      signal,
      progress,
      grants,
      draftDir,
      resolve: async (p, need) => {
        const roots: Root[] = [
          ...grants().map((g) => ({ root: g.root, mode: g.mode })),
          { root: draftDir, mode: "rw" },
        ];
        return guard(p, roots, need, undefined, this.deny);
      },
    };
  }
  invoke(env: CallEnvelope, cancel: AbortSignal, emit: (e: CallEvent) => void): Promise<CallResult> {
    return this.registry.invoke(env, cancel, emit);
  }
  private rejected(env: CallEnvelope, code: DeskErr, why: string) {
    this.audit.append({
      uid: String(env?.uid ?? ""),
      device: String(env?.device ?? ""),
      chat: env?.conv ?? null,
      turn: String(env?.turn ?? ""),
      origin: env?.origin ?? "remote",
      tool: String(env?.tool ?? ""),
      cls: "none",
      target: "",
      decision: code === "expired" ? "expired" : code === "bad_input" ? "bad_input" : "bad_mac",
      ms: 0,
      ok: false,
      err: why,
      summary: "",
    });
  }

  deskState(): DeskState {
    const v = this.pause.view();
    return v.locked ? "locked" : v.paused ? "paused" : "online";
  }
  rev(conv: string | null) {
    const parts = [
      this.deskState(),
      this.policy.mode,
      this.policy.remote,
      this.policy.fullFor({ origin: "desktop", conv }),
      ...this.registry.listFor(conv).map((t) => t.name),
      ...this.grants.list(conv ?? "").map((g) => g.id + g.mode),
    ];
    return crypto.createHash("sha256").update(parts.join("|")).digest("base64url").slice(0, 16);
  }
  /**
   * Quét lại mọi thư mục của đoạn chat (trang gọi trước mỗi lượt và khi bấm Làm mới). Vùng cấm chỉ áp cho thư mục
   * nằm ngoài nó, như pathguard: người dùng tự chọn đúng một thư mục con của ~/Library thì quét được thư mục đó.
   */
  async scanFolders(chat: string): Promise<FolderScan[]> {
    const out: FolderScan[] = [];
    for (const g of this.grants.list(chat)) {
      const deny = this.deny.filter((d) => !inside(g.path, d, true));
      const base = { ...g, at: Date.now() };
      try {
        out.push({ ...base, ...(await this.scanner.scan(g.path, { secrets: !!g.secrets, deny })) });
      } catch (e) {
        // Thư mục bị xóa, đổi tên hay ổ ngoài đã rút: trang báo cho người dùng chọn lại.
        console.warn("[core] không quét được thư mục", g.path, (e as Error).message);
        const error = (e as NodeJS.ErrnoException).code ?? "EIO";
        out.push({ ...base, entries: [], truncated: false, skipped: 0, error });
      }
    }
    return out;
  }

  async manifest(conv0: string | null, origin: CallOrigin): Promise<DeskManifest> {
    // Mã đoạn chat lạ: khai như lượt không gắn đoạn chat; lời gọi mang mã đó cũng bị cổng từ chối.
    const conv = validConv(conv0) ? conv0 : null;
    const chat = conv ?? "";
    const views = this.grants.views(chat);
    const draft = this.draftDir(conv);
    const st = this.deskState();
    const folders: DeskFolder[] = views.map((g) => ({
      id: g.id,
      name: g.name,
      path: g.root,
      mode: g.mode,
      scope: g.scope,
    }));
    return {
      proto: DESKTOP_PROTO,
      rev: this.rev(conv),
      state: st,
      remote: this.policy.remote,
      device: { name: this.o.meta.name, os: this.o.meta.os, arch: this.o.meta.arch, app: this.o.meta.app },
      // Tạm dừng hay khóa máy: không khai công cụ nào, máy chủ nói cho model biết.
      tools: st === "online" ? this.registry.listFor(conv) : [],
      folders,
      plugins: await this.plugins(chat).catch((e) => {
        console.error("[core] plugin của manifest:", e);
        return [];
      }),
      tree: st === "online" ? await folderTree(views, draft) : "",
      draft,
      cu: this.cu(),
      ...(this.policy.fullFor({ origin, conv }) ? { full: true } : {}),
    };
  }

  setWho(u: { id: string; email: string } | null) {
    const changed = (u?.id ?? null) !== (this.who?.id ?? null);
    this.who = u;
    // Đổi tài khoản trong view web: hủy mọi việc đang chạy của tài khoản cũ.
    if (changed) {
      this.pause.haltAll("account");
      this.revokedFor = null;
      this.issue = null;
    }
    if (u) this.autoPair();
    // Cookie phiên vừa đổi (đăng nhập bằng email và mật khẩu trong app, đăng xuất rồi đăng nhập lại): phiên mới thành
    // phiên của máy, để lượt gửi từ cửa sổ này có công cụ của máy như phiên tạo qua trình duyệt hệ thống.
    if (u && !this.pairing && this.keys.paired() && this.keys.uid() === u.id) void this.adopt();
    this.emit();
  }
  /** Nhận phiên trong view web làm phiên của máy; lỗi thì ghi lại, lần đổi cookie sau thử lại. */
  adopt(): Promise<void> {
    this.adopting ??= this.keys
      .adopt(this.o.http)
      .then((r) => {
        if (!r.ok) console.error(`[core] chưa nhận được phiên trong app làm phiên của máy (${r.status}):`, r.error);
      })
      .catch((e: Error) => console.error("[core] nhận phiên trong app:", e.message))
      .finally(() => {
        this.adopting = null;
      });
    return this.adopting;
  }
  /**
   * Nối máy này với tài khoản đang đăng nhập nếu chưa nối (hay đang nối với tài khoản khác). force: người dùng vừa đăng
   * nhập lại có chủ đích, kể cả sau khi máy bị gỡ ở trang web.
   */
  autoPair(force = false) {
    const who = this.who;
    if (!who || this.pairing) return;
    if (force) this.revokedFor = null;
    if (this.revokedFor === who.id) return;
    if (this.keys.paired() && this.keys.uid() === who.id) return;
    if (this.pairTimer) clearTimeout(this.pairTimer);
    this.pairTimer = null;
    this.pairing = this.pairOnce().finally(() => {
      this.pairing = null;
      this.emit();
    });
    this.emit();
  }
  private async pairOnce() {
    // Khóa của tài khoản khác (người dùng đổi tài khoản trong app): bỏ, máy nối lại với tài khoản đang đăng nhập.
    if (this.keys.paired()) {
      this.channel.stop();
      this.keys.forget();
    }
    let r: PairResult;
    try {
      r = await this.pair();
    } catch (e) {
      r = { ok: false, error: (e as Error).message || "Không tới được máy chủ Synchro.", status: 0 };
    }
    if (r.ok && r.uid && r.uid !== this.who?.id) {
      // Tài khoản đổi trong lúc đang nối: khóa vừa tạo thuộc tài khoản cũ, nối lại cho tài khoản mới.
      console.warn("[core] tài khoản đổi trong lúc ghép nối, nối lại");
      this.pairTimer = setTimeout(() => this.autoPair(), 0);
      return;
    }
    if (r.ok) {
      this.issue = null;
      this.pairFails = 0;
      await this.adopt();
      return;
    }
    console.error(`[core] chưa tự ghép nối được (${r.status}):`, r.error);
    this.issue = { text: r.error, signin: !!r.reauth || r.status === 401 };
    // Máy chủ từ chối hẳn (cần đăng nhập lại, tài khoản bị khóa tính năng, quá số máy, máy chủ chưa bật): chờ người
    // dùng. Lỗi mạng hay máy chủ bận: tự thử lại, giãn dần tới 10 phút.
    if (r.reauth || (r.status >= 400 && r.status < 500 && r.status !== 429) || r.status === 501) return;
    const wait = Math.min(10 * 60_000, 15_000 * 2 ** this.pairFails++);
    this.pairTimer = setTimeout(() => this.autoPair(), wait);
    this.pairTimer.unref?.();
  }
  get whoami() {
    return this.who;
  }
  // R1: chỉ phiên đăng nhập thật trong view web (setWho) quyết định ai đang đăng nhập trên máy. Kết nối lại không
  // bao giờ tự điền tài khoản: đã đăng xuất thì cổng vẫn từ chối dù kênh nối lại được bằng khóa của máy.
  private onPhase(p: "connecting" | "online" | "offline", _info?: ConnectInfo) {
    this.net = p;
    this.emit();
  }
  private onBye(reason: "replaced" | "revoked" | "signed_out") {
    if (reason === "revoked") {
      this.channel.stop();
      this.keys.forget();
      // Người dùng gỡ máy này ở trang web: tôn trọng, không tự nối lại ngay; đăng nhập lại thì nối lại.
      this.revokedFor = this.who?.id ?? null;
      this.issue = { text: "Máy này đã được gỡ khỏi tài khoản. Đăng nhập lại để dùng Synchro trên máy này.",
        signin: true };
    }
    if (reason === "signed_out") this.setWho(null);
    this.net = "offline";
    this.emit();
  }
  start() {
    if (this.keys.paired()) this.channel.start();
  }
  async pair(): Promise<PairResult> {
    const r = await this.keys.pair(this.o.http, this.o.meta);
    if (r.ok) this.channel.start();
    this.emit();
    return r;
  }

  phase(): DeskPhase {
    const v = this.pause.view();
    if (!this.who && !this.keys.paired()) return "signed-out";
    if (!this.keys.paired()) return this.pairing ? "connecting" : "unpaired";
    if (v.locked) return "locked";
    if (v.paused) return "paused";
    return this.net === "online" ? "online" : this.net === "connecting" ? "connecting" : "offline";
  }
  status(): DeskStatus {
    const id = this.keys.paired() ? this.keys.id() : null;
    return {
      phase: this.phase(),
      device: id ? { id, name: this.o.meta.name } : null,
      user: this.who,
      pending: this.approvals.count(),
      server: this.o.server,
      issue: this.issue,
    };
  }
  snapshot(): AgentSnapshot {
    return { ...this.status(), mode: this.policy.mode };
  }
  onState(cb: (s: AgentSnapshot) => void) {
    this.subs.add(cb);
    return () => {
      this.subs.delete(cb);
    };
  }
  emit() {
    const s = this.snapshot();
    for (const f of this.subs) f(s);
  }
  setMode(m: Mode) {
    this.policy.setMode(m);
    this.channel.sendState();
    this.emit();
  }
  setRemote(on: boolean) {
    this.policy.setRemote(on);
    this.channel.sendState();
  }
  setFull(on: boolean, chat: string | null = null) {
    this.policy.setFull(on, chat);
    this.channel.sendState();
    this.emit();
  }
  lower(chat: string) {
    this.policy.lower(chat);
    this.channel.sendState();
    this.emit();
  }
  /** Phần quyền cho thẻ Toàn quyền và cho trang đọc (main/fullaccess.ts). */
  fullAccess(): FullPolicy {
    const p = this.policy;
    return {
      state: (chat) => ({
        full: p.full === true && p.mode === "auto" && !p.isLowered(chat), granted: p.full, mode: p.mode,
      }),
      set: (on, chat) => this.setFull(on, chat),
      lower: (chat) => this.lower(chat),
    };
  }
  doPause(by: PauseBy) {
    this.pause.pause(by);
  }
  async shutdown() {
    if (this.pairTimer) clearTimeout(this.pairTimer);
    this.channel.stop();
    this.ptyClient?.close();
    this.ptyClient = null;
  }
}

export const deviceName = () => os.hostname().replace(/\.local$/, "");
