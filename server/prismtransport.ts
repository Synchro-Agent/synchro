// Đường truyền thay CDP của Levitate. Trên PC, daemon của Obsidian Prism nối vào cửa sổ Antigravity bằng Chrome
// DevTools
// Protocol: chạy biểu thức trong trang (Runtime.evaluate), đặt hàm binding để trang gọi ngược (Runtime.addBinding →
// Runtime.bindingCalled), đặt script chạy đầu mỗi lần tải trang (Page.addScriptToEvaluateOnNewDocument). Levitate là
// chủ
// nhà, nên daemon upstream chạy NGUYÊN VĂN trong máy chủ Synchro (một thể hiện PrismDaemon cho mỗi tài khoản, từ
// vendor/obsidian-prism) và nói chuyện với từng tab /code qua đúng các phương thức đó. Ở đây chỉ có phần "trình duyệt":
//   - mỗi tab /code là một đích (target); daemon nối vào bằng CdpSession của chính upstream (src/cdp/transport.cjs),
// chỉ
//     khác ổ cắm bên dưới: thay WebSocket tới cổng gỡ lỗi là một ổ cắm trong bộ nhớ trả lời bằng tab qua SSE + POST;
//   - Runtime.evaluate: biểu thức đặt vào kho một lần dùng, id đẩy qua SSE, trang nạp <script src> chứa đúng biểu thức
//     đó bọc ngoài bằng __synPrismRet(id, cờ, function(){return (BIỂU THỨC)}), rồi POST giá trị về (Promise thì chờ);
//   - Runtime.addBinding: trang định nghĩa window.<tên>(chuỗi) gửi lên; máy chủ phát Runtime.bindingCalled;
//   - Page.addScriptToEvaluateOnNewDocument: ghi lại, lần tải sau trang nạp chúng trước mọi script của chính trang;
//   - sự kiện ngữ cảnh và điều hướng (executionContextCreated/Destroyed/Cleared, frameNavigated, domContentLoaded,
//     loadEventFired) phát theo vòng đời tài liệu của tab, như Chrome phát.
// Phương thức khác trả lỗi "wasn't found" như Chrome và được ghi lại (unknownMethods) để kiểm kê.
//
// Phần thay cho vòng lặp daemon (daemon-loop.mjs: tìm cổng, liệt kê trang, khởi động lại Antigravity, đồng bộ lối tắt)
// chỉ là: tab mở thì attachTarget, tab đóng thì đóng phiên, và định kỳ verifyAndHealEntry từng tab với khoảng nghỉ do
// chính DaemonLoop._computeNextPollDelayMs tính. Không gọi daemon.start(): start() chạm máy (khóa pid, máy chủ ảnh nền,
// dọn cửa sổ Wallpaper Engine, theo dõi tệp cổng) mà trên máy chủ Synchro không có nghĩa.
//
// Binding: daemon nhận mọi binding mà trang gọi, nhưng ở bước này đường truyền chỉ chuyển binding cài đặt
// (__agPrismSetting và tên cũ __agClaudeStyleSetting). Các binding khác (Dock, Repo, Usage, Metrics, InlineDiff, Omni…)
// chạy mã upstream đọc tệp, chạy lệnh hệ điều hành hay gọi mạng trên MÁY CHẠY DAEMON, tức máy chủ Synchro; chúng chỉ
// được
// chuyển khi nối kèm các điểm cắm an toàn của upstream cho từng cầu. Lần gọi bị giữ được ghi lại (heldBindings).
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Script } from "node:vm";
import { cleanLocaleHint, createPrismBuildRoot, PRISM_TREE, type PrismBuildRoot } from "./prismbuild";
import { guardForPage } from "./prismguard";

type Json = Record<string, unknown>;
/** Phần của PrismDaemon mà đường truyền dùng (src/daemon/index.mjs). */
type Daemon = {
  _cdp: unknown; running: boolean;
  logger: { logFile: string; log: (m: string) => void };
  sessionRegistry: { sessions: Map<string, Entry> };
  channelOrchestrator: { services: { markStarted: () => void } };
  daemonLoop: { _computeNextPollDelayMs: () => number };
  attachTarget: (t: Json) => Promise<Entry | null>;
  verifyAndHealEntry: (e: Entry, force?: boolean) => Promise<unknown>;
  stop: (clean?: boolean, o?: Json) => Promise<void>;
  log: (m: string) => void;
};
type Entry = { session: { closed: boolean; close: () => void }; pageId?: string };
type Upstream = { PrismDaemon: new (o: Json) => Daemon; CdpSession: new (ws: unknown) => unknown;
  createFreshInstallConfig: () => Json; settingBindings: Set<string> };

/** Lỗi trả về cho phiên CDP, cùng mã Chrome dùng. */
class CdpError extends Error {
  constructor(readonly code: number, message: string) { super(message); }
}

const rid = (n = 16) => randomBytes(n).toString("base64url");
export const TAB_ID = /^[A-Za-z0-9_-]{8,40}$/;
const BINDING_NAME = /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/;
/** Trần một yêu cầu từ trang (giá trị trả về, payload binding). */
export const MAX_POST_BYTES = 4 * 1024 * 1024;
const MAX_TABS_PER_USER = 12;
// Tab tải lại thì SSE cũ đóng trước khi trang mới mở SSE: giữ đích một lúc như Chrome giữ target qua lần điều hướng.
const NAV_GRACE_MS = 20_000;
// Không còn tab nào thì giải phóng thể hiện daemon của tài khoản sau khoảng này.
const IDLE_RELEASE_MS = 10 * 60_000;
// Biểu thức chưa được trang nạp sau khoảng này thì bỏ khỏi kho (bên gọi đã hết hạn chờ từ trước).
const EVAL_TTL_MS = 60_000;

type Job = {
  id: string; uid: string; target: Target; doc: string; script: string; returnByValue: boolean;
  resolve: (r: Json) => void; reject: (e: Error) => void; timer: NodeJS.Timeout; served: boolean; at: number;
};
type Writer = (event: string, data: unknown) => void;

// exprKind: vị trí chèn `return` theo mã băm của mã gửi trang (-1: là biểu thức, -2: chạy nguyên văn).
type G = { __synPrism?: { hosts: Map<string, Promise<Host>>; jobs: Map<string, Job>; exprKind: Map<string, number> } };
const g = globalThis as unknown as G;
// Trạng thái dùng chung giữa các route (mỗi route có thể là một gói riêng của Next).
const S = (g.__synPrism ??= { hosts: new Map(), jobs: new Map(), exprKind: new Map() });

const loaded = new Map<string, Promise<Upstream>>();
function upstream(tree: string): Promise<Upstream> {
  let p = loaded.get(tree);
  if (!p) {
    p = (async () => {
      const req = createRequire(path.join(tree, "cdp.js"));
      const schema = req("./src/config/schema.cjs") as { createFreshInstallConfig: () => Json;
        SETTING_BINDING: string; LEGACY_SETTING_BINDING: string };
      const transport = req("./src/cdp/transport.cjs") as { CdpSession: new (ws: unknown) => unknown };
      // Daemon là ESM; nạp lúc chạy bằng đường dẫn tệp để bản dựng Next không gói cây máy chủ.
      const url = pathToFileURL(path.join(tree, "src", "daemon", "index.mjs")).href;
      const mod = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url)) as
        { PrismDaemon: Upstream["PrismDaemon"] };
      return { PrismDaemon: mod.PrismDaemon, CdpSession: transport.CdpSession,
        createFreshInstallConfig: schema.createFreshInstallConfig,
        settingBindings: new Set([schema.SETTING_BINDING, schema.LEGACY_SETTING_BINDING]) };
    })();
    loaded.set(tree, p);
    p.catch((e: unknown) => { loaded.delete(tree); console.error("[prism] không nạp được daemon upstream", e); });
  }
  return p;
}

type AstNode = { type: string; start: number; end: number; body?: AstNode[] | AstNode; expression?: AstNode };
type Acorn = { parse: (src: string, o: Record<string, unknown>) => AstNode };
let acorn: Acorn | null = null;
/** Bộ phân tích cú pháp JS mà Next đã mang theo (next/dist/compiled/acorn), nạp lúc chạy. */
function parser(): Acorn {
  return (acorn ??= createRequire(path.join(process.cwd(), "package.json"))("next/dist/compiled/acorn") as Acorn);
}

/** Câu lệnh cho giá trị hoàn tất của danh sách câu lệnh (bỏ qua khai báo và câu lệnh rỗng ở cuối, đi vào khối). */
function completionTarget(list: AstNode[]): AstNode | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const n = list[i];
    if (n.type === "EmptyStatement") continue;
    if (n.type === "ExpressionStatement") {
      // Còn khai báo có giá trị khởi tạo phía sau thì không trả sớm được (sẽ bỏ qua tác dụng của chúng).
      return list.slice(i + 1).every((x) => x.type === "EmptyStatement" || x.type === "FunctionDeclaration") ? n : null;
    }
    if (n.type === "BlockStatement" && Array.isArray(n.body)) {
      return list.slice(i + 1).every((x) => x.type === "EmptyStatement") ? completionTarget(n.body) : null;
    }
    return null;
  }
  return null;
}

/**
 * Thân hàm trả về đúng giá trị Runtime.evaluate trả cho mã src: giá trị hoàn tất của chương trình (vd. upstream gửi
 * khối `{const[…]=…;(()=>{…})()}` và đọc giá trị của biểu thức cuối). Biểu thức thì `return (src)`; chương trình thì
 * chèn `return` trước câu lệnh biểu thức cho giá trị hoàn tất. Không xác định được (if/try ở cuối…) thì chạy nguyên văn
 * (giá trị là undefined) và ghi log. Vị trí chèn nhớ theo mã băm, không giữ cả mã.
 */
export function functionBody(src: string): string {
  // Mã rỗng: Chrome trả undefined.
  if (!src.trim()) return "";
  const key = createHash("sha1").update(src).digest("base64");
  let at = S.exprKind.get(key);
  if (at === undefined) {
    try { new Script(`(function(){return (\n${src}\n)})`, { filename: "prism-eval.js" }); at = -1; }
    catch (e) {
      // Không phải một biểu thức: là chương trình, tìm câu lệnh cho giá trị hoàn tất.
      at = -2;
      try {
        const prog = parser().parse(src, { ecmaVersion: "latest", sourceType: "script" });
        const t = completionTarget(Array.isArray(prog.body) ? prog.body : []);
        if (t?.expression) at = t.expression.start;
      } catch (pe) { console.warn("[prism] không phân tích được mã gửi trang", (pe as Error).message); }
      if (at === -2) {
        console.warn("[prism] mã gửi trang không có giá trị hoàn tất rõ, chạy nguyên văn:", src.length, "ký tự",
          (e as Error).message);
      }
    }
    if (S.exprKind.size > 2000) S.exprKind.clear();
    S.exprKind.set(key, at);
  }
  if (at === -1) return `return (\n${src}\n)`;
  if (at === -2) return `\n${src}\n`;
  return `${src.slice(0, at)}return ${src.slice(at)}`;
}

/** Ổ cắm trong bộ nhớ có đúng phần giao diện WebSocket mà CdpSession của upstream dùng. */
class Socket {
  private ls = new Map<string, Set<{ f: (e: unknown) => void; once: boolean }>>();
  closed = false;
  page = false;
  runtime = false;
  constructor(private t: Target) {}
  addEventListener(type: string, f: (e: unknown) => void, o?: { once?: boolean }) {
    let s = this.ls.get(type);
    if (!s) this.ls.set(type, (s = new Set()));
    s.add({ f, once: Boolean(o?.once) });
  }
  removeEventListener(type: string, f: (e: unknown) => void) {
    for (const h of this.ls.get(type) ?? []) if (h.f === f) this.ls.get(type)!.delete(h);
  }
  private fire(type: string, e: unknown) {
    for (const h of [...(this.ls.get(type) ?? [])]) {
      if (h.once) this.ls.get(type)!.delete(h);
      try { h.f(e); } catch (err) { console.error("[prism] lỗi trong bộ nghe CDP", type, err); }
    }
  }
  send(raw: string) {
    if (this.closed) throw new Error("socket closed");
    let m: { id?: number; method?: string; params?: Json };
    try { m = JSON.parse(raw); } catch (e) { console.error("[prism] tin CDP hỏng", e); return; }
    void this.t.handle(this, m);
  }
  /** Trả lời một lệnh (bất đồng bộ như qua mạng, để thứ tự với sự kiện giống Chrome). */
  reply(id: number | undefined, result?: Json, error?: { code: number; message: string }) {
    if (this.closed || typeof id !== "number") return;
    const msg = error ? { id, error } : { id, result: result ?? {} };
    setImmediate(() => { if (!this.closed) this.fire("message", { data: JSON.stringify(msg) }); });
  }
  event(method: string, params: Json) {
    if (this.closed) return;
    this.fire("message", { data: JSON.stringify({ method, params }) });
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.t.sockets.delete(this);
    this.fire("close", {});
  }
}

/** Một tab /code, nhìn từ daemon như một target CDP loại page. */
class Target {
  readonly frameId = rid(12).toUpperCase();
  readonly wsUrl: string;
  doc: string | null = null;
  /** Tài liệu gần nhất đã nối (còn giữ khi SSE tạm đứt), để biết lần nối sau là nối lại hay tải trang mới. */
  lastDoc: string | null = null;
  ctx = 0;
  url = "";
  title = "";
  pageHost = "";
  writer: Writer | null = null;
  bindings = new Set<string>();
  newDoc = new Map<string, string>();
  sockets = new Set<Socket>();
  closed = false;
  private ndSeq = 0;
  private waitDoc: Array<() => void> = [];
  private grace: NodeJS.Timeout | null = null;
  constructor(readonly host: Host, readonly id: string) {
    this.wsUrl = `synchro-prism://${host.uid}/${id}`;
  }

  descriptor(): Json {
    return { id: this.id, type: "page", url: this.url, title: this.title, attached: true,
      webSocketDebuggerUrl: this.wsUrl };
  }
  private contextDesc(): Json {
    let origin = "";
    try { origin = new URL(this.url).origin; } catch (e) { console.warn("[prism] địa chỉ tab không hợp lệ", e); }
    return { id: this.ctx, origin, name: "", uniqueId: `${this.frameId}.${this.ctx}`,
      auxData: { isDefault: true, type: "default", frameId: this.frameId } };
  }
  private frame(): Json {
    let origin = "";
    try { origin = new URL(this.url).origin; } catch (e) { console.warn("[prism] địa chỉ tab không hợp lệ", e); }
    return { id: this.frameId, loaderId: `L${this.ctx}`, url: this.url, domainAndRegistry: "",
      securityOrigin: origin, mimeType: "text/html", secureContextType: "Secure", crossOriginIsolatedContextType:
      "NotIsolated", gatedAPIFeatures: [] };
  }
  private emit(domain: "page" | "runtime", method: string, params: Json) {
    for (const s of this.sockets) if (s[domain]) s.event(method, params);
  }
  /** Gửi một sự kiện xuống trang qua SSE (không có tài liệu sống thì bỏ: trang mới sẽ nhận trạng thái đủ khi chào). */
  push(event: string, data: unknown) { this.writer?.(event, data); }

  socket(): Socket {
    const s = new Socket(this);
    this.sockets.add(s);
    return s;
  }

  // ── Lệnh CDP ──────────────────────────────────────────────────────────────────────────────────────────────────
  async handle(sock: Socket, m: { id?: number; method?: string; params?: Json }) {
    try { sock.reply(m.id, await this.exec(sock, String(m.method ?? ""), m.params ?? {})); }
    catch (e) {
      const err = e instanceof CdpError ? { code: e.code, message: e.message }
        : { code: -32000, message: String((e as Error)?.message ?? e) };
      sock.reply(m.id, undefined, err);
    }
  }

  private async exec(sock: Socket, method: string, p: Json): Promise<Json> {
    switch (method) {
      case "Page.enable": sock.page = true; return {};
      case "Page.disable": sock.page = false; return {};
      case "Runtime.enable":
        sock.runtime = true;
        // Chrome báo các ngữ cảnh đang có ngay khi bật miền Runtime, trước khi trả lời lệnh.
        if (this.doc) sock.event("Runtime.executionContextCreated", { context: this.contextDesc() });
        return {};
      case "Runtime.disable": sock.runtime = false; return {};
      case "Page.getFrameTree": return { frameTree: { frame: this.frame(), childFrames: [] } };
      case "Runtime.evaluate": return this.evaluate(p);
      case "Runtime.addBinding": {
        const name = String(p.name ?? "");
        if (!BINDING_NAME.test(name)) throw new CdpError(-32602, "Invalid parameters");
        this.bindings.add(name);
        this.push("bind", { name });
        return {};
      }
      // Như Chrome: hàm vẫn ở trong trang, chỉ thôi phát Runtime.bindingCalled.
      case "Runtime.removeBinding": this.bindings.delete(String(p.name ?? "")); return {};
      case "Page.addScriptToEvaluateOnNewDocument": {
        const identifier = String(++this.ndSeq);
        this.newDoc.set(identifier, String(p.source ?? ""));
        return { identifier };
      }
      case "Page.removeScriptToEvaluateOnNewDocument": this.newDoc.delete(String(p.identifier ?? "")); return {};
      default:
        this.host.unknownMethods.add(method);
        throw new CdpError(-32601, `'${method}' wasn't found`);
    }
  }

  /** Chờ tới khi tab có tài liệu sống (giữa hai lần tải trang), tối đa ms. */
  private untilDoc(ms: number): Promise<boolean> {
    if (this.doc) return Promise.resolve(true);
    if (this.closed) return Promise.resolve(false);
    return new Promise((ok) => {
      const done = () => { clearTimeout(t); ok(Boolean(this.doc)); };
      const t = setTimeout(() => { this.waitDoc = this.waitDoc.filter((f) => f !== done); ok(false); }, ms);
      this.waitDoc.push(done);
    });
  }

  private async evaluate(p: Json): Promise<Json> {
    const expression = String(p.expression ?? "");
    if (typeof p.contextId === "number" && p.contextId !== this.ctx) {
      throw new CdpError(-32000, "Cannot find context with specified id");
    }
    if (!(await this.untilDoc(4000)) || !this.doc) throw new CdpError(-32000, "Cannot find default execution context");
    const doc = this.doc;
    const body = guardForPage(expression, this.pageHost);
    const id = rid(18);
    const flags = (p.awaitPromise ? 1 : 0) | (p.returnByValue ? 2 : 0);
    const head = `__synPrismRet(${JSON.stringify(id)},${flags},function(){`;
    const script = `${head}${functionBody(body)}});\n`;
    return new Promise<Json>((resolve, reject) => {
      const timer = setTimeout(() => this.host.dropJob(id, new CdpError(-32000, "Execution context was destroyed.")),
        EVAL_TTL_MS);
      S.jobs.set(id, { id, uid: this.host.uid, target: this, doc, script, returnByValue: Boolean(p.returnByValue),
        resolve, reject, timer, served: false, at: Date.now() });
      this.push("ev", { id });
    });
  }

  // ── Vòng đời tài liệu (do route SSE gọi) ─────────────────────────────────────────────────────────────────────
  /** Một tài liệu của tab vừa mở SSE. Trả ngữ cảnh hiện tại. */
  connectDoc(o: { doc: string; url: string; title: string; pageHost: string; writer: Writer }): number {
    if (this.grace) { clearTimeout(this.grace); this.grace = null; }
    const navigated = this.lastDoc !== o.doc;
    this.lastDoc = o.doc;
    this.writer = o.writer;
    this.url = o.url;
    this.title = o.title;
    this.pageHost = o.pageHost;
    const first = this.ctx === 0;
    this.doc = o.doc;
    this.ctx = this.host.nextCtx();
    if (!first) {
      // Tải lại (tài liệu mới) hay nối lại SSE của cùng tài liệu: Chrome báo khung chính đổi (khi điều hướng), rồi ngữ
      // cảnh mới và hai mốc tải; daemon nghe các mốc đó để soát và tự lành (session-registry: healOnNav).
      if (navigated) this.emit("page", "Page.frameNavigated", { frame: this.frame(), type: "Navigation" });
      this.emit("runtime", "Runtime.executionContextCreated", { context: this.contextDesc() });
      const ts = Date.now() / 1000;
      this.emit("page", "Page.domContentLoadedEventFired", { timestamp: ts });
      this.emit("page", "Page.loadEventFired", { timestamp: ts });
    }
    for (const f of this.waitDoc.splice(0)) f();
    return this.ctx;
  }

  /** SSE của tài liệu doc đóng (tải lại, đóng tab, mất mạng). writer: chỉ khi đó vẫn là kết nối hiện tại (SSE nối lại
   *  có thể mở trước khi kết nối cũ báo đóng). */
  disconnectDoc(doc: string, writer: Writer) {
    if (this.doc !== doc || this.writer !== writer) return;
    const old = this.ctx;
    this.doc = null;
    this.writer = null;
    this.emit("runtime", "Runtime.executionContextDestroyed", { executionContextId: old });
    this.emit("runtime", "Runtime.executionContextsCleared", {});
    for (const j of [...S.jobs.values()]) {
      if (j.target !== this || j.doc !== doc) continue;
      this.host.dropJob(j.id, new CdpError(-32000, "Execution context was destroyed."));
    }
    this.grace = setTimeout(() => this.host.closeTarget(this), NAV_GRACE_MS);
  }

  /** Trang gọi một binding. Chỉ binding daemon đã đặt và còn nghe, đúng tài liệu hiện tại. */
  bindingCalled(doc: string, name: string, payload: string) {
    if (this.closed || doc !== this.doc || !this.bindings.has(name)) return;
    this.host.noteCall(name, payload);
    if (!this.host.forwarded(name)) {
      if (!this.host.heldBindings.has(name)) console.info("[prism] binding chưa nối ở máy chủ, giữ lại:", name);
      this.host.heldBindings.add(name);
      return;
    }
    this.emit("runtime", "Runtime.bindingCalled", { name, payload, executionContextId: this.ctx });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    if (this.grace) clearTimeout(this.grace);
    for (const f of this.waitDoc.splice(0)) f();
    for (const j of [...S.jobs.values()]) {
      if (j.target === this) this.host.dropJob(j.id, new CdpError(-32000, "Target closed"));
    }
    for (const s of [...this.sockets]) s.close();
  }
}

/** Thể hiện daemon upstream của một tài khoản và các tab /code của nó. */
class Host {
  targets = new Map<string, Target>();
  unknownMethods = new Set<string>();
  heldBindings = new Set<string>();
  private attaching = new Set<string>();
  private ctxSeq = 0;
  private healTimer: NodeJS.Timeout | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private stopped = false;
  constructor(readonly uid: string, readonly acctDir: string, readonly localeHint: string,
    readonly root: PrismBuildRoot, readonly daemon: Daemon, private settingBindings: Set<string>) {}

  /** Các lần trang gọi binding gần đây (tên, hành động, cỡ), cho kiểm kê: không giữ nội dung. */
  calls: { t: number; name: string; action: string; bytes: number }[] = [];
  noteCall(name: string, payload: string) {
    let action = "";
    try {
      const j = JSON.parse(payload) as { action?: unknown; key?: unknown };
      action = typeof j.action === "string" ? j.action : typeof j.key === "string" ? "set:" + j.key : "";
    } catch (e) {
      action = "(payload không phải JSON)";
      console.info("[prism] payload binding không phải JSON", name, e);
    }
    this.calls.push({ t: Date.now(), name, action, bytes: payload.length });
    if (this.calls.length > 200) this.calls.splice(0, this.calls.length - 200);
  }
  nextCtx() { return ++this.ctxSeq; }
  forwarded(name: string) { return this.settingBindings.has(name); }
  liveTabs() { return [...this.targets.values()].filter((t) => !t.closed).length; }

  dropJob(id: string, err: Error) {
    const j = S.jobs.get(id);
    if (!j) return;
    S.jobs.delete(id);
    clearTimeout(j.timer);
    j.reject(err);
  }

  /** Mở (hoặc nối lại) tab: tạo đích nếu chưa có rồi gắn daemon vào. Trả { tab, ctx } — tab có thể là id mới khi id cũ
   *  đang có một tài liệu khác sống (tab nhân bản mang cùng sessionStorage). */
  open(o: { tab: string; doc: string; url: string; title: string; pageHost: string; writer: Writer }) {
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
    // EventSource tự nối lại bằng đúng địa chỉ lần đầu (có thể chưa có tab): nhận ra tài liệu qua doc.
    let t = TAB_ID.test(o.tab) ? this.targets.get(o.tab) : undefined;
    t ??= [...this.targets.values()].find((x) => !x.closed && x.lastDoc === o.doc);
    if (t && (t.closed || (t.doc && t.doc !== o.doc))) t = undefined;
    let tab = t?.id ?? (TAB_ID.test(o.tab) && !this.targets.has(o.tab) ? o.tab : rid(12));
    if (!t) {
      if (this.liveTabs() >= MAX_TABS_PER_USER) throw new Error("quá nhiều tab /code đang mở");
      if (this.targets.has(tab)) tab = rid(12);
      t = new Target(this, tab);
      this.targets.set(tab, t);
    }
    const ctx = t.connectDoc(o);
    this.scheduleHeal(0);
    return { tab, ctx, target: t };
  }

  closeTarget(t: Target) {
    t.close();
    if (this.targets.get(t.id) === t) this.targets.delete(t.id);
    if (this.liveTabs() === 0 && !this.idleTimer && !this.stopped) {
      this.idleTimer = setTimeout(() => void releaseHost(this), IDLE_RELEASE_MS);
      this.idleTimer.unref?.();
    }
  }

  /** Vòng soát định kỳ: verifyAndHealEntry từng tab đang gắn, khoảng nghỉ theo DaemonLoop của upstream. */
  scheduleHeal(delayMs?: number) {
    if (this.stopped) return;
    if (this.healTimer) clearTimeout(this.healTimer);
    let next = delayMs;
    if (next === undefined) {
      try { next = this.daemon.daemonLoop._computeNextPollDelayMs(); }
      catch (e) { console.error("[prism] tính khoảng soát hỏng", e); next = 3000; }
    }
    this.healTimer = setTimeout(() => void this.heal(), next);
    this.healTimer.unref?.();
  }
  // Như một vòng của DaemonLoop upstream sau khi liệt kê trang: target chưa có phiên thì attachTarget, có rồi thì
  // verifyAndHealEntry; phiên của target đã đi thì đóng. Phiên daemon tự đóng (vd. soát hỏng giữa hai lần tải trang)
  // được gắn lại ở vòng sau, như upstream gắn lại khi trang vẫn còn trong danh sách.
  private async heal() {
    this.healTimer = null;
    if (this.stopped) return;
    const reg = this.daemon.sessionRegistry;
    const live = [...this.targets.values()].filter((t) => !t.closed && t.doc);
    const urls = new Set([...this.targets.values()].filter((t) => !t.closed).map((t) => t.wsUrl));
    for (const [wsUrl, e] of reg.sessions) {
      if (!urls.has(wsUrl)) { e.session.close(); reg.sessions.delete(wsUrl); }
    }
    const res = await Promise.allSettled(live.map((t) => {
      const e = reg.sessions.get(t.wsUrl);
      if (e && !e.session.closed) return this.daemon.verifyAndHealEntry(e);
      if (this.attaching.has(t.wsUrl)) return null;
      const p = this.daemon.attachTarget(t.descriptor()).finally(() => this.attaching.delete(t.wsUrl));
      this.attaching.add(t.wsUrl);
      return p;
    }));
    for (const r of res) if (r.status === "rejected") console.error("[prism] gắn hoặc soát tab hỏng", r.reason);
    if (this.liveTabs() > 0) this.scheduleHeal();
  }

  async stop() {
    if (this.stopped) return;
    this.stopped = true;
    if (this.healTimer) clearTimeout(this.healTimer);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    for (const t of this.targets.values()) t.close();
    this.targets.clear();
    // Đúng lối dừng của chế độ --once của upstream: không lưu trữ hội thoại khi thoát.
    await this.daemon.stop(false, { skipAutoArchive: true });
  }
}

async function releaseHost(h: Host) {
  if (h.liveTabs() > 0) return;
  if ((await S.hosts.get(h.uid)?.catch(() => null)) === h) S.hosts.delete(h.uid);
  await h.stop().catch((e: unknown) => console.error("[prism] dừng daemon hỏng", e));
}

// Tệp và thư mục daemon tự ghi trong thư mục cài (rootDir): cấu hình, bộ đệm bundle, nhật ký, khóa pid, bản sao lưu,
// gói tải thêm, bộ đệm cảnh. Thư mục cài của tài khoản giữ chúng thật; mọi thứ khác là liên kết tới cây vendored.
const OWN_FILES = new Set(["config.json", ".bundle-cache.json", ".bundle-cache", "daemon.log", "daemon.log.1",
  ".daemon.pid", "backups", "dlc", ".cache", ".git", ".prism-ch1-view"]);

/**
 * Thư mục cài Prism của tài khoản. Trên PC, Prism cài vào một thư mục (mã + config.json + tệp trạng thái) và daemon
 * đọc ghi mọi thứ tương đối với thư mục đó (vd. channel-orchestrator ghi <rootDir>/config.json). Ở đây mỗi tài khoản
 * có một thư mục như vậy: tệp trạng thái là của tài khoản, còn mã là liên kết tới cây vendored dùng chung (không chép,
 * không sửa). Liên kết được làm lại khi cây vendored đổi chỗ (vd. sau một lần deploy).
 */
export function ensureInstallView(acctDir: string, tree: string) {
  fs.mkdirSync(acctDir, { recursive: true, mode: 0o700 });
  const names = new Set(fs.readdirSync(tree).filter((n) => !OWN_FILES.has(n)));
  for (const n of fs.readdirSync(acctDir)) {
    if (OWN_FILES.has(n) || names.has(n)) continue;
    // Liên kết tới tệp mà bản vendored mới không còn: bỏ, như bộ cài upstream dọn tệp cũ khi nâng cấp.
    if (fs.lstatSync(path.join(acctDir, n)).isSymbolicLink()) fs.rmSync(path.join(acctDir, n), { force: true });
  }
  for (const n of names) {
    const p = path.join(acctDir, n), target = path.join(tree, n);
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
}

/** config.json của tài khoản: chưa có thì tạo như bộ cài upstream tạo cho bản cài mới (tools/install-plugin.cjs). */
export function ensureAccountConfig(acctDir: string, fresh: () => Json): string {
  const file = path.join(acctDir, "config.json");
  fs.mkdirSync(acctDir, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(file)) {
    const tmp = `${file}.${process.pid}.${rid(6)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(fresh(), null, 2) + "\n", { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
  return file;
}

// Điểm cắm của Omni (vendor/omni-viewer/omni-server.mjs: execHooks): trên máy chủ Synchro không mở thư mục hay ứng
// dụng của hệ điều hành; có hook thì upstream không tự gọi open/explorer/xdg-open.
const NO_OS_EXEC = {
  revealInFolder: async () => { throw new Error("Không áp dụng trên web: máy chủ không mở thư mục."); },
  openExternal: async () => { throw new Error("Không áp dụng trên web: máy chủ không mở ứng dụng ngoài."); },
};

async function createHost(o: { uid: string; acctDir: string; localeHint: string; tree: string }): Promise<Host> {
  const U = await upstream(o.tree);
  ensureInstallView(o.acctDir, o.tree);
  const configFile = ensureAccountConfig(o.acctDir, U.createFreshInstallConfig);
  const root = createPrismBuildRoot({ configFile, localeHint: o.localeHint, tree: o.tree });
  let host: Host | null = null;
  // Phần "phiên" của cdp.js (src/cdp/transport.cjs) thay bằng đường truyền: CdpSession chính là lớp của upstream, ổ
  // cắm bên dưới là của Levitate. Không có phiên mức trình duyệt (khám phá target): tab tự báo khi mở và đóng.
  const CdpSession = {
    connect: async (wsUrl: string) => {
      const t = host && [...host.targets.values()].find((x) => x.wsUrl === wsUrl && !x.closed);
      if (!t) throw new Error("CDP connect failed");
      return new U.CdpSession(t.socket());
    },
  };
  const cdp = {
    ...root.cdp,
    CdpSession,
    listPages: async () => (host ? [...host.targets.values()].filter((t) => !t.closed).map((t) => t.descriptor()) : []),
    listSwarmTargets: async () => [],
    getBrowserWsUrl: async () => null,
  };
  // rootDir là thư mục cài của tài khoản: cấu hình, nhật ký, bộ đệm của daemon ghi vào đó, không vào cây vendored.
  const daemon = new U.PrismDaemon({
    rootDir: o.acctDir, enableAutoUpdateTimer: false, enableStorageGuardTimer: false, omniExecHooks: NO_OS_EXEC,
  });
  daemon._cdp = cdp;
  daemon.channelOrchestrator.services.markStarted();
  daemon.running = true;
  host = new Host(o.uid, o.acctDir, o.localeHint, root, daemon, U.settingBindings);
  return host;
}

/** Thể hiện daemon của tài khoản (tạo khi tab đầu tiên mở). Ngôn ngữ gợi ý chỉ đổi khi chưa tab nào mở. */
export async function hostFor(o: { uid: string; acctDir: string; localeHint?: string; tree?: string }): Promise<Host> {
  const tree = path.resolve(o.tree ?? PRISM_TREE());
  const localeHint = cleanLocaleHint(o.localeHint);
  const cur = S.hosts.get(o.uid);
  if (cur) {
    const h = await cur.catch(() => null);
    if (h && (h.localeHint === localeHint || h.liveTabs() > 0)) return h;
    if (h) {
      S.hosts.delete(o.uid);
      await h.stop().catch((e: unknown) => console.error("[prism] dừng daemon hỏng", e));
    }
  }
  const p = createHost({ uid: o.uid, acctDir: o.acctDir, localeHint, tree });
  S.hosts.set(o.uid, p);
  p.catch(() => { if (S.hosts.get(o.uid) === p) S.hosts.delete(o.uid); });
  return p;
}

/** Host đang chạy của tài khoản (không tạo mới). */
export async function existingHost(uid: string): Promise<Host | null> {
  return (await S.hosts.get(uid)?.catch(() => null)) ?? null;
}

/** Lấy (một lần) script của một biểu thức đang chờ, chỉ cho đúng chủ tài khoản. */
export function takeEvalScript(uid: string, id: string): string | null {
  const j = S.jobs.get(id);
  if (!j || j.uid !== uid || j.served) return null;
  j.served = true;
  return j.script;
}

/** Kết quả trang gửi về cho một biểu thức. */
export type EvalResult = { s: "ok" | "undef" | "err"; t?: string; v?: unknown; e?: string };
export function settleEval(uid: string, id: string, r: EvalResult): boolean {
  const j = S.jobs.get(id);
  if (!j || j.uid !== uid) return false;
  S.jobs.delete(id);
  clearTimeout(j.timer);
  if (r.s === "err") {
    const description = String(r.e ?? "Error").slice(0, 4000);
    const exception = { type: "object", subtype: "error", className: "Error", description };
    j.resolve({ result: exception,
      exceptionDetails: { exceptionId: 1, text: "Uncaught", lineNumber: 0, columnNumber: 0, exception } });
  } else if (r.s === "undef") {
    j.resolve({ result: { type: "undefined" } });
  } else {
    const type = typeof r.t === "string" ? r.t : typeof r.v;
    j.resolve({ result: j.returnByValue || type !== "object" ? { type, value: r.v } : { type } });
  }
  return true;
}

/** Script chạy đầu tài liệu cho tab: định nghĩa các binding đang có rồi chạy các script "new document" theo thứ tự. */
export async function newDocument(uid: string, tab: string, docId: string): Promise<string> {
  const h = await existingHost(uid);
  const t = h?.targets.get(tab);
  const binds = t && !t.closed ? [...t.bindings] : [];
  const scripts = t && !t.closed ? [...t.newDoc.values()].map((s) => guardForPage(s, t.pageHost)) : [];
  const head = `window.__synPrismHost=window.__synPrismHost||{tab:${JSON.stringify(tab)},doc:${JSON.stringify(docId)},`
    + `q:[],send:null,bound:{}};(function(H){`
    + `function mk(n){return function(p){if(typeof p!=="string")throw new Error("Invalid arguments: should be `
    + `exactly one string.");if(H.send)H.send(n,p);else H.q.push([n,p]);}.bind(null);}`
    + `${JSON.stringify(binds)}.forEach(function(n){if(!H.bound[n]){H.bound[n]=1;window[n]=mk(n);}});`
    + `})(window.__synPrismHost);\n`;
  // Mỗi script là một <script> riêng chèn đồng bộ (như Chrome chạy từng script riêng: một cái ném lỗi không chặn các
  // cái sau), trước mọi script còn lại của trang.
  const run = scripts.map((s) => `(function(){var e=document.createElement("script");e.textContent=${
    JSON.stringify(s)};(document.head||document.documentElement).appendChild(e);e.remove();})();\n`).join("");
  return head + run;
}

/** Trang gọi binding. */
export async function bindingCall(uid: string, o: { tab: string; doc: string; name: string; payload: string }) {
  const h = await existingHost(uid);
  h?.targets.get(o.tab)?.bindingCalled(o.doc, o.name, o.payload);
}

/** Tình trạng đường truyền của tài khoản, cho kiểm thử và chẩn đoán. */
export async function transportState(uid: string) {
  const h = await existingHost(uid);
  if (!h) return null;
  return {
    tabs: [...h.targets.values()].map((t) => ({ id: t.id, live: Boolean(t.doc), ctx: t.ctx,
      bindings: [...t.bindings].sort(),
      newDocScripts: t.newDoc.size })),
    sessions: h.daemon.sessionRegistry.sessions.size,
    unknownMethods: [...h.unknownMethods].sort(),
    heldBindings: [...h.heldBindings].sort(),
    calls: h.calls.slice(-100),
    // Biểu thức đang chờ trang: đã nạp script chưa, chờ bao lâu (thấy được biểu thức treo).
    pending: [...S.jobs.values()].filter((j) => j.uid === uid)
      .map((j) => ({ served: j.served, ageMs: Date.now() - j.at, bytes: j.script.length })),
    configFile: h.root.configFile,
    localeHint: h.localeHint,
  };
}

/** Dừng mọi daemon (kiểm thử, tắt máy chủ). */
export async function stopAllHosts() {
  const all = await Promise.all([...S.hosts.values()].map((p) => p.catch(() => null)));
  S.hosts.clear();
  await Promise.all(all.map((h) => h?.stop().catch((e: unknown) => console.error("[prism] dừng daemon hỏng", e))));
}

export type { Host, Target };
