// SPDX-License-Identifier: GPL-3.0-only
// Đường truyền thay CDP của Levitate. Trên PC, daemon của Obsidian Prism nối vào cửa sổ Antigravity bằng Chrome
// DevTools Protocol: chạy biểu thức trong trang (Runtime.evaluate), đặt hàm binding để trang gọi ngược
// (Runtime.addBinding → Runtime.bindingCalled), đặt script chạy đầu mỗi lần tải trang
// (Page.addScriptToEvaluateOnNewDocument). Levitate là chủ nhà, nên daemon upstream chạy NGUYÊN VĂN trên máy chủ
// Synchro, mỗi tài khoản một tiến trình (server/codeprism.ts, server/prismdaemon.mjs), và nói chuyện với từng tab /code
// qua đúng các phương thức đó. Ở đây chỉ có phần "trình duyệt":
//   - mỗi tab /code là một đích (target); daemon nối vào bằng CdpSession của chính upstream (src/cdp/transport.cjs),
//     chỉ khác ổ cắm bên dưới: thay WebSocket tới cổng gỡ lỗi là kênh IPC tới tiến trình daemon, trả lời bằng tab qua
//     SSE + POST;
//   - Runtime.evaluate: biểu thức đặt vào kho một lần dùng, id đẩy qua SSE, trang nạp <script src> chứa đúng biểu thức
//     đó bọc ngoài bằng __synPrismRet(id, cờ, function(){return (BIỂU THỨC)}), rồi POST giá trị về (Promise thì chờ);
//   - Runtime.addBinding: trang định nghĩa window.<tên>(chuỗi) gửi lên; máy chủ phát Runtime.bindingCalled;
//   - Page.addScriptToEvaluateOnNewDocument: ghi lại, lần tải sau trang nạp chúng trước mọi script của chính trang;
//   - sự kiện ngữ cảnh và điều hướng (executionContextCreated/Destroyed/Cleared, frameNavigated, domContentLoaded,
//     loadEventFired) phát theo vòng đời tài liệu của tab, như Chrome phát.
// Phương thức khác trả lỗi "wasn't found" như Chrome và được ghi lại (unknownMethods) để kiểm kê. Binding nào được
// chuyển cho bộ xử lý upstream là việc của tiến trình daemon (bảng định tuyến ở server/prismdaemon.mjs).
//
// Mỗi đích còn mang phiên Levitate đang mở trong tab (trang báo khi đổi phiên), như daemon trên PC biết workspace của
// từng cửa sổ: việc của daemon cần tệp của người dùng (diff trong lượt) chạy trong workspace của phiên đó
// (server/prismworkspace.ts).
//
// Ảnh master của ảnh nền (Ch7): upstream đưa cho trang URL loopback của máy chủ studio ảnh nền trong
// daemon (wallpaper-theme-rpc.mjs buildStudioMasterMeta: http://127.0.0.1:<cổng>/masters/<tệp>), và trang chỉ nhận
// URL loopback hoặc blob: (stage-bridge.js isSafeLoopbackAssetUrl). Trên PC cổng đó ở cùng máy với cửa sổ; trang web
// thì không tới được cổng loopback của máy chủ. Nên với mỗi tài liệu, lần đầu một biểu thức nhắc tới ảnh master,
// đường truyền xin trang tải đúng tệp đó từ bản vendored cùng origin (/code-space/prism/vendor/wallpaper/masters/,
// trùng byte với tệp máy chủ studio phát) và tạo URL blob:, rồi thay URL loopback của ảnh master trong biểu thức bằng
// URL blob: đó.
// Chỉ đổi đúng các URL ảnh master; mọi thứ khác của biểu thức giữ nguyên, thứ tự giao giữ nguyên.
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { Script } from "node:vm";
import { AccountDaemon, type DaemonMsg } from "./codeprism";
import { cleanLocaleHint, PRISM_TREE } from "./prismbuild.mjs";
import { guardForPage } from "./prismguard";
import { claimPrismUsageCache } from "../shared/prismusage";
import { inWork, omniRoot, omniTarget, readInlineDiffInWorkspace } from "./prismworkspace";
import { onDrain } from "./drain";
import { onSpacePurge } from "./spacehooks";

type Json = Record<string, unknown>;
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
// Không còn tab nào thì dừng tiến trình daemon của tài khoản sau khoảng này.
const IDLE_RELEASE_MS = 10 * 60_000;
// Mỗi daemon là một tiến trình Node cỡ 60 tới 120 MB. Cả máy chủ chỉ mở số daemon vừa với một phần tư bộ nhớ: đủ rồi
// thì dừng daemon rảnh lâu nhất (không còn tab), không có cái nào rảnh thì người mới chờ, không kéo sập máy chủ.
const HOST_MB = 120;
export const maxHosts = (bytes = os.totalmem()) => Math.max(4, Math.floor(bytes / 4 / (HOST_MB * 1024 * 1024)));
/** Đã đủ daemon và cái nào cũng có tab đang mở. */
export class HostsFull extends Error {
  constructor() {
    super("Đã đủ số daemon Prism của máy chủ.");
  }
}
// Tiến trình daemon chết bất thường khi còn tab: mở lại, tối đa chừng này lần trong RESTART_WINDOW_MS (tránh vòng
// chết liên tục).
const MAX_RESTARTS = 3;
const RESTART_WINDOW_MS = 5 * 60_000;
// Biểu thức chưa được trang nạp sau khoảng này thì bỏ khỏi kho (bên gọi đã hết hạn chờ từ trước).
const EVAL_TTL_MS = 60_000;
// Trang tạo URL blob: cho ảnh master trong khoảng này; quá thì giao biểu thức như cũ (ảnh nền dùng phần dựng sẵn).
const MASTERS_WAIT_MS = 8_000;

// URL ảnh master trong biểu thức, ở cả ba dạng upstream sinh: "/" trần (JSON.stringify), "\u002f"
// (serializeJsonForEval của fs-atomic.cjs) và "\\u002f" (formatJsonArgForEval bọc JSON.parse quanh chuỗi đó).
const SEP = String.raw`(?:/|\\u002[fF]|\\\\u002[fF])`;
const MASTER_FILE = String.raw`[A-Za-z0-9_-]{1,64}\.(?:avif|png|webp|jpe?g)`;
const MASTER_URL = new RegExp(
  String.raw`http:${SEP}${SEP}127\.0\.0\.1:\d{1,5}${SEP}masters${SEP}(${MASTER_FILE})`, "g");
/** Tên các tệp master mà biểu thức nhắc tới. */
export function masterFiles(expr: string): string[] {
  return [...new Set([...expr.matchAll(MASTER_URL)].map((m) => m[1]))];
}
/** Thay URL loopback của ảnh master bằng URL blob: của trang (tệp chưa có URL thì giữ nguyên). */
export function withMasterBlobs(expr: string, urls: Record<string, string>): string {
  return expr.replace(MASTER_URL, (all, file: string) => urls[file] ?? all);
}
// URL blob: trang gửi lên: đúng origin của trang, không có ký tự nào làm hỏng chuỗi JS chứa nó.
const BLOB_URL = /^blob:https?:\/\/[A-Za-z0-9.:[\]_-]+\/[A-Za-z0-9-]{8,64}$/;

type Job = {
  id: string; uid: string; target: Target; doc: string; script: string; returnByValue: boolean;
  resolve: (r: Json) => void; reject: (e: Error) => void; timer: NodeJS.Timeout; served: boolean; at: number;
};
/** Gửi một sự kiện SSE cho tài liệu; end (nếu có) đóng kết nối SSE đó. */
type Writer = ((event: string, data: unknown) => void) & { end?: () => void };

// exprKind: vị trí chèn `return` theo mã băm của mã gửi trang (-1: là biểu thức, -2: chạy nguyên văn).
type G = { __synPrism?: { hosts: Map<string, Promise<Host>>; jobs: Map<string, Job>; exprKind: Map<string, number> } };
const g = globalThis as unknown as G;
// Trạng thái dùng chung giữa các route (mỗi route có thể là một gói riêng của Next).
const S = (g.__synPrism ??= { hosts: new Map(), jobs: new Map(), exprKind: new Map() });

type AstNode = { type: string; start: number; end: number; body?: AstNode[] | AstNode; expression?: AstNode };
type Acorn = { parse: (src: string, o: Record<string, unknown>) => AstNode };
let acorn: Acorn | null = null;
/** Bộ phân tích cú pháp JS mà Next đã mang theo (next/dist/compiled/acorn), nạp lúc chạy. Lấy createRequire qua
 *  getBuiltinModule: webpack tự phân tích createRequire được import, gặp đường dẫn chỉ biết lúc chạy thì thay cả lời
 *  gọi bằng (void 0), và chỉ bản build production hỏng. */
function parser(): Acorn {
  const { createRequire } = process.getBuiltinModule("node:module");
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

/**
 * Một phiên CDP trên một đích. Phiên của tiến trình daemon (sid) đi qua IPC: tin gửi xuống phiên được chuyển cho tiến
 * trình. Không có sid (kiểm thử trong cùng tiến trình) thì là ổ cắm trong bộ nhớ có đúng phần giao diện WebSocket mà
 * CdpSession của upstream dùng.
 */
class Socket {
  private ls = new Map<string, Set<{ f: (e: unknown) => void; once: boolean }>>();
  closed = false;
  page = false;
  runtime = false;
  constructor(private t: Target, readonly sid?: number) {}
  addEventListener(type: string, f: (e: unknown) => void, o?: { once?: boolean }) {
    let s = this.ls.get(type);
    if (!s) this.ls.set(type, (s = new Set()));
    s.add({ f, once: Boolean(o?.once) });
  }
  removeEventListener(type: string, f: (e: unknown) => void) {
    for (const h of this.ls.get(type) ?? []) if (h.f === f) this.ls.get(type)!.delete(h);
  }
  private fire(type: string, e: unknown) {
    if (this.sid !== undefined) {
      if (type === "message") this.t.host.daemon.post({ t: "msg", sid: this.sid, data: (e as { data: string }).data });
      else if (type === "close") this.t.host.daemon.post({ t: "sclose", sid: this.sid });
      return;
    }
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
  /** Daemon tự đóng phiên: không báo ngược lại cho nó. */
  dropped() {
    this.closed = true;
    this.t.sockets.delete(this);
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
  /** Phiên Levitate đang mở trong tab (null: chưa mở phiên nào). */
  session: number | null = null;
  writer: Writer | null = null;
  bindings = new Set<string>();
  newDoc = new Map<string, string>();
  sockets = new Set<Socket>();
  closed = false;
  private ndSeq = 0;
  private waitDoc: Array<() => void> = [];
  /** Giao "ev" xuống trang theo đúng thứ tự daemon gửi (một biểu thức có thể chờ URL blob: của ảnh master). */
  private pushChain: Promise<void> = Promise.resolve();
  /** URL blob: của ảnh master theo tài liệu: tài liệu → tên tệp → URL (tải lại trang là tài liệu mới). */
  private masterUrls = new Map<string, Record<string, string>>();
  private masterAsks = new Map<string, { doc: string; done: (urls: Record<string, string>) => void }>();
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

  socket(sid?: number): Socket {
    const s = new Socket(this, sid);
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
    const files = masterFiles(body);
    return new Promise<Json>((resolve, reject) => {
      const timer = setTimeout(() => {
        const unserved = S.jobs.get(id)?.served === false;
        this.host.dropJob(id, new CdpError(-32000, "Execution context was destroyed."));
        // Trang không nạp biểu thức suốt EVAL_TTL_MS: kết nối SSE của tài liệu đó đã đứt mà máy chủ không được báo
        // (đứt mạng không có gói đóng). Xử lý như SSE đóng, để daemon thôi soát một trang đã đi (và tiến trình của tài
        // khoản được dừng khi rảnh); trang còn sống thì EventSource tự nối lại cùng doc và daemon giao lại.
        const w = this.writer;
        if (unserved && this.doc === doc && w) {
          console.info("[prism] tài liệu không nạp biểu thức, coi như SSE đã đóng", this.id);
          this.disconnectDoc(doc, w);
          w.end?.();
        }
      }, EVAL_TTL_MS);
      const job: Job = { id, uid: this.host.uid, target: this, doc, script: "", returnByValue: Boolean(p.returnByValue),
        resolve, reject, timer, served: false, at: Date.now() };
      S.jobs.set(id, job);
      this.pushChain = this.pushChain.then(async () => {
        const ready = files.length ? withMasterBlobs(body, await this.mastersFor(doc, files)) : body;
        job.script = `${head}${functionBody(ready)}});\n`;
        if (S.jobs.get(id) === job && this.doc === doc) this.push("ev", { id });
      }).catch((e: unknown) => console.error("[prism] không giao được biểu thức", e));
    });
  }

  /** URL blob: của các ảnh master cho tài liệu doc: xin trang tạo phần còn thiếu (một lần mỗi tài liệu). */
  private async mastersFor(doc: string, files: string[]): Promise<Record<string, string>> {
    const have = this.masterUrls.get(doc) ?? {};
    const missing = files.filter((f) => !have[f]);
    if (!missing.length || this.doc !== doc) return have;
    const req = rid(12);
    const got = await new Promise<Record<string, string>>((ok) => {
      const t = setTimeout(() => {
        this.masterAsks.delete(req);
        console.warn("[prism] trang không tạo URL blob: cho ảnh master, giao biểu thức với URL gốc", missing.join());
        ok({});
      }, MASTERS_WAIT_MS);
      this.masterAsks.set(req, { doc, done: (u) => { clearTimeout(t); this.masterAsks.delete(req); ok(u); } });
      this.push("masters", { req, files: missing });
    });
    const next = { ...(this.masterUrls.get(doc) ?? {}), ...got };
    if (this.doc === doc) this.masterUrls.set(doc, next);
    return next;
  }

  /** Trang gửi URL blob: của ảnh master đã tạo (chỉ nhận đúng tệp đã xin, đúng tài liệu, URL đúng dạng). */
  mastersReady(doc: string, req: string, urls: Record<string, unknown>): boolean {
    const ask = this.masterAsks.get(req);
    if (!ask || ask.doc !== doc || this.doc !== doc) return false;
    const clean: Record<string, string> = {};
    for (const [f, u] of Object.entries(urls)) {
      if (typeof u === "string" && BLOB_URL.test(u) && new RegExp(`^${MASTER_FILE}$`).test(f)) {
        clean[f] = u;
      }
    }
    ask.done(clean);
    return true;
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
    this.host.syncTargets();
    return this.ctx;
  }

  /** SSE của tài liệu doc đóng (tải lại, đóng tab, mất mạng). writer: chỉ khi đó vẫn là kết nối hiện tại (SSE nối lại
   *  có thể mở trước khi kết nối cũ báo đóng). */
  disconnectDoc(doc: string, writer: Writer) {
    if (this.closed || this.doc !== doc || this.writer !== writer) return;
    const old = this.ctx;
    this.doc = null;
    this.writer = null;
    this.masterUrls.delete(doc);
    this.emit("runtime", "Runtime.executionContextDestroyed", { executionContextId: old });
    this.emit("runtime", "Runtime.executionContextsCleared", {});
    for (const j of [...S.jobs.values()]) {
      if (j.target !== this || j.doc !== doc) continue;
      this.host.dropJob(j.id, new CdpError(-32000, "Execution context was destroyed."));
    }
    this.grace = setTimeout(() => this.host.closeTarget(this), NAV_GRACE_MS);
    this.host.syncTargets();
  }

  /** Trang gọi một binding. Chỉ binding daemon đã đặt và còn nghe, đúng tài liệu hiện tại. */
  bindingCalled(doc: string, name: string, payload: string) {
    if (this.closed || doc !== this.doc || !this.bindings.has(name)) return;
    this.host.noteCall(name, payload);
    this.emit("runtime", "Runtime.bindingCalled", { name, payload, executionContextId: this.ctx });
  }

  /** Đóng SSE của trang: EventSource tự nối lại, sau khi deploy thì tới tiến trình mới. */
  endStream() { this.writer?.end?.(); }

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

/** Các tab /code của một tài khoản và tiến trình daemon upstream của nó. */
class Host {
  targets = new Map<string, Target>();
  unknownMethods = new Set<string>();
  private ctxSeq = 0;
  private idleTimer: NodeJS.Timeout | null = null;
  /** Lúc tab cuối cùng đóng; 0 khi còn tab, hay daemon vừa mở và tab đầu tiên chưa kịp vào. */
  idleSince = 0;
  private stopped = false;
  private restarts: number[] = [];
  /** Cổng loopback của Omni trong tiến trình daemon (0: chưa chạy). */
  omniPort = 0;
  constructor(readonly uid: string, readonly acctDir: string, public localeHint: string, readonly tree: string,
    readonly origin: string, readonly omniKey: string, public daemon: AccountDaemon) {
    this.wire(daemon);
  }

  /** Các lần trang gọi binding gần đây (tên, hành động, cỡ), cho kiểm kê: không giữ nội dung. */
  calls: { t: number; name: string; action: string; bytes: number }[] = [];
  noteCall(name: string, payload: string) {
    let action = "";
    try {
      const j = JSON.parse(payload) as { action?: unknown; key?: unknown };
      action = typeof j.action === "string" ? j.action : typeof j.key === "string" ? "set:" + j.key : "";
    } catch (e) {
      action = "(payload không phải JSON)";
      console.info("[prism] payload binding không phải JSON", name, (e as Error).message);
    }
    this.calls.push({ t: Date.now(), name, action, bytes: payload.length });
    if (this.calls.length > 200) this.calls.splice(0, this.calls.length - 200);
  }
  nextCtx() { return ++this.ctxSeq; }
  liveTabs() { return [...this.targets.values()].filter((t) => !t.closed).length; }
  /** Có trang đang nối thật: không tính tab vừa đi hay đang tải lại (còn giữ chỗ NAV_GRACE_MS). */
  hasPage() { return [...this.targets.values()].some((t) => !t.closed && t.doc); }

  /** Tin từ tiến trình daemon: phiên CDP mở / gửi lệnh / đóng. */
  private wire(d: AccountDaemon) {
    const socks = new Map<number, Socket>();
    d.on((m: DaemonMsg) => {
      if (d !== this.daemon) return;
      if (m.t === "sopen") {
        const t = [...this.targets.values()].find((x) => x.wsUrl === m.wsUrl && !x.closed);
        if (!t) { d.post({ t: "sclose", sid: m.sid }); return; }
        socks.set(m.sid, t.socket(m.sid));
      } else if (m.t === "send") {
        const s = socks.get(m.sid);
        if (!s || s.closed) return;
        try { s.send(m.raw); }
        catch (e) { console.info("[prism] phiên đã đóng", (e as Error).message); }
      } else if (m.t === "sclose") {
        socks.get(m.sid)?.dropped();
        socks.delete(m.sid);
      } else if (m.t === "omni") {
        this.omniPort = Number.isInteger(m.port) && m.port > 0 && m.port < 65536 ? m.port : 0;
      } else if (m.t === "na") {
        // Trang nói lý do bằng thông báo của chủ nhà; câu trả lời trong mặt Prism là của chính upstream.
        const t = [...this.targets.values()].find((x) => x.wsUrl === m.wsUrl && !x.closed);
        t?.push("host", { op: "na", what: m.what });
      } else if (m.t === "ws") {
        void this.workspaceCall(m).then((v) => d.post({ t: "wsret", id: m.id, ok: true, v }), (e: unknown) => {
          console.warn("[prism] việc của daemon trong workspace hỏng", m.op, (e as Error)?.message ?? e);
          d.post({ t: "wsret", id: m.id, ok: false, e: String((e as Error)?.message ?? e) });
        });
      }
    });
    d.onExit(() => {
      for (const s of socks.values()) s.dropped();
      socks.clear();
      if (d !== this.daemon) return;
      this.omniPort = 0;
      void this.restart();
    });
  }

  /** Việc daemon xin chạy trong máy của người dùng, ở phiên đang mở trong tab đã gọi binding. */
  private workspaceCall(m: { op: string; args: Json }) {
    const a = m.args ?? {};
    const t = [...this.targets.values()].find((x) => x.wsUrl === a.wsUrl && !x.closed);
    if (m.op === "omni-look" || m.op === "omni-read") {
      // Lời gọi từ một tab chỉ thấy phiên của tab đó; yêu cầu HTTP của trang xem (không gắn tab) thấy các phiên đang
      // mở trong những tab còn sống của chính người dùng.
      const open = a.wsUrl ? (t ? [t] : []) : [...this.targets.values()].filter((x) => !x.closed);
      const sessions = open.flatMap((x) => (x.session === null ? [] : [x.session]));
      return omniTarget(this.uid, sessions, m.op, a);
    }
    if (!t) return Promise.reject(new Error("tab gọi đã đóng"));
    if (m.op === "omni-root") return Promise.resolve(omniRoot(t.session));
    if (m.op === "omni-show") {
      // Chỉ tệp trong phiên tab đang mở; địa chỉ tải về chỉ là cổng Omni của chính tài khoản này.
      const at = inWork(String(a.path ?? "")), url = String(a.url ?? "");
      if (!at || at.session !== t.session) return Promise.reject(new Error("tệp không thuộc phiên đang mở"));
      const own = omniBase(this.origin, this.omniKey) + "/stream?";
      if (url && !url.startsWith(own)) return Promise.reject(new Error("địa chỉ tệp lạ"));
      t.push("host", url ? { op: "download", path: at.rel, url } : { op: "reveal", path: at.rel });
      return Promise.resolve(true);
    }
    if (m.op !== "inline-diff") return Promise.reject(new Error(`việc lạ: ${m.op}`));
    const opts = a.opts && typeof a.opts === "object" && !Array.isArray(a.opts) ? a.opts as Json : {};
    return readInlineDiffInWorkspace(this.uid, t.session, this.tree, String(a.uri ?? ""), opts);
  }

  /** Tiến trình daemon chết khi còn tab: mở lại như một lần daemon upstream khởi động lại, rồi báo lại các tab. */
  private async restart() {
    if (this.stopped) return;
    const now = Date.now();
    this.restarts = this.restarts.filter((x) => now - x < RESTART_WINDOW_MS);
    if (this.liveTabs() === 0 || this.restarts.length >= MAX_RESTARTS) {
      console.error("[prism] daemon của tài khoản dừng, không mở lại", this.uid.slice(0, 8), this.restarts.length);
      if ((await S.hosts.get(this.uid)?.catch(() => null)) === this) S.hosts.delete(this.uid);
      await this.stop();
      return;
    }
    this.restarts.push(now);
    const d = this.replace();
    try { await d.start(); this.syncTargets(); }
    catch (e) { console.error("[prism] mở lại daemon hỏng", e); }
  }

  private replace() {
    const d = new AccountDaemon({ uid: this.uid, acctDir: this.acctDir, tree: this.tree, localeHint: this.localeHint,
      omniBase: omniBase(this.origin, this.omniKey) });
    this.daemon = d;
    this.wire(d);
    return d;
  }

  // Ngôn ngữ mỗi tài liệu đã báo: nối lại đường truyền với ngôn ngữ cũ không phải là người dùng vừa đổi.
  private langs = new Map<string, string>();
  private turning: Promise<void> | null = null;
  /** Tài liệu doc báo ngôn ngữ của nó. Trang mới mở, hay trang vừa đổi ngôn ngữ, thì daemon theo ngôn ngữ đó: một phần
   *  chữ của Prism (câu gợi ý của ô soạn, Dock) được dựng sẵn theo ngôn ngữ lúc daemon khởi động. Các trang khác đang
   *  mở giữ nguyên chỗ, daemon mới vẽ lại chữ cho chúng. */
  async follow(doc: string, hint: string) {
    const fresh = this.langs.get(doc) !== hint;
    this.langs.delete(doc);
    this.langs.set(doc, hint);
    if (this.langs.size > 100) this.langs.delete(this.langs.keys().next().value!);
    while (this.turning) await this.turning;
    if (!fresh || this.stopped || this.localeHint === hint) return;
    this.localeHint = hint;
    const old = this.daemon, d = this.replace();
    this.turning = old.stop().then(() => d.start()).then(() => this.syncTargets(),
      (e: unknown) => console.error("[prism] đổi ngôn ngữ daemon hỏng", e)).finally(() => { this.turning = null; });
    await this.turning;
  }

  /** Báo tiến trình daemon danh sách tab (như danh sách trang daemon upstream liệt kê từ cổng gỡ lỗi). */
  syncTargets() {
    const list = [...this.targets.values()].filter((t) => !t.closed)
      .map((t) => ({ desc: t.descriptor(), live: Boolean(t.doc) }));
    this.daemon.post({ t: "targets", list });
  }

  dropJob(id: string, err: Error) {
    const j = S.jobs.get(id);
    if (!j) return;
    S.jobs.delete(id);
    clearTimeout(j.timer);
    j.reject(err);
  }

  /** Mở (hoặc nối lại) tab: tạo đích nếu chưa có rồi báo daemon. Trả { tab, ctx } — tab có thể là id mới khi id cũ
   *  đang có một tài liệu khác sống (tab nhân bản mang cùng sessionStorage). */
  open(o: { tab: string; doc: string; url: string; title: string; pageHost: string; writer: Writer }) {
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
    this.idleSince = 0;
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
    return { tab, ctx, target: t };
  }

  closeTarget(t: Target) {
    t.close();
    if (this.targets.get(t.id) === t) this.targets.delete(t.id);
    this.syncTargets();
    if (this.liveTabs() === 0 && !this.idleTimer && !this.stopped) {
      this.idleSince = Date.now();
      this.idleTimer = setTimeout(() => void releaseHost(this), IDLE_RELEASE_MS);
      this.idleTimer.unref?.();
    }
  }

  async stop() {
    if (this.stopped) return;
    this.stopped = true;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    for (const t of this.targets.values()) t.close();
    this.targets.clear();
    await this.daemon.stop();
  }
}

async function releaseHost(h: Host) {
  if (h.liveTabs() > 0) return;
  if ((await S.hosts.get(h.uid)?.catch(() => null)) === h) S.hosts.delete(h.uid);
  await h.stop().catch((e: unknown) => console.error("[prism] dừng daemon hỏng", e));
}

/** Địa chỉ cùng origin của cổng xem tệp Omni; khóa ngẫu nhiên chỉ đúng thể hiện daemon của một tài khoản. */
const omniBase = (origin: string, key: string) => (origin ? `${origin}/api/code/prism/omni/${key}` : "");

async function createHost(o: { uid: string; acctDir: string; localeHint: string; tree: string; origin: string }) {
  const key = rid(18);
  const d = new AccountDaemon({ ...o, omniBase: omniBase(o.origin, key) });
  // Cổng Omni có thể được báo ngay khi daemon sẵn sàng, trước khi Host nghe tin.
  let port = 0;
  const off = d.on((m) => { if (m.t === "omni") port = m.port; });
  try { await d.start(); }
  catch (e) { d.kill(); throw e; }
  const h = new Host(o.uid, o.acctDir, o.localeHint, o.tree, o.origin, key, d);
  off();
  h.omniPort = port;
  return h;
}

/** Còn chỗ cho một daemon nữa: đủ trần thì dừng daemon rảnh lâu nhất; không có cái nào rảnh thì ném HostsFull. */
async function makeRoom(max: number) {
  if (S.hosts.size < max) return;
  // Daemon còn đang khởi động (promise chưa xong) tính là bận, không chờ nó.
  const later = () => new Promise<null>((ok) => { setImmediate(ok, null); });
  const hosts = await Promise.all([...S.hosts.values()].map((p) => Promise.race([p.catch(() => null), later()])));
  const idle = hosts.filter((h): h is Host => !!h?.idleSince).sort((a, b) => a.idleSince - b.idleSince)[0];
  if (!idle) throw new HostsFull();
  console.info("[prism] đủ số daemon, dừng daemon rảnh lâu nhất", idle.uid.slice(0, 8));
  S.hosts.delete(idle.uid);
  await idle.stop().catch((e: unknown) => console.error("[prism] dừng daemon hỏng", e));
}

/** Thể hiện daemon của tài khoản (tạo khi tab đầu tiên mở). Không trang nào đang nối thì ngôn ngữ hay origin khác là mở
 *  thể hiện mới; đang có trang thì giữ thể hiện, chỉ đổi ngôn ngữ theo trang mới nhất (Host.follow). */
export async function hostFor(o: {
  uid: string; acctDir: string; localeHint?: string; tree?: string; origin?: string; max?: number;
  /** Tài liệu đang xin nối (không có: không đổi ngôn ngữ của daemon đang phục vụ trang khác). */
  doc?: string;
}): Promise<Host> {
  const tree = path.resolve(o.tree ?? PRISM_TREE());
  const localeHint = cleanLocaleHint(o.localeHint), origin = o.origin ?? "";
  const cur = S.hosts.get(o.uid);
  if (cur) {
    const h = await cur.catch(() => null);
    if (h && !h.daemon.exited && ((h.localeHint === localeHint && h.origin === origin) || h.hasPage())) {
      if (o.doc) await h.follow(o.doc, localeHint);
      return h;
    }
    if (h) {
      S.hosts.delete(o.uid);
      await h.stop().catch((e: unknown) => console.error("[prism] dừng daemon hỏng", e));
    }
  }
  await makeRoom(o.max ?? maxHosts());
  // Trong lúc chờ dừng daemon khác, một tab khác của chính tài khoản này có thể đã mở xong.
  const other = S.hosts.get(o.uid);
  if (other) return other;
  const p = createHost({ uid: o.uid, acctDir: o.acctDir, localeHint, tree, origin });
  S.hosts.set(o.uid, p);
  p.catch(() => { if (S.hosts.get(o.uid) === p) S.hosts.delete(o.uid); });
  return p;
}

/** Host đang chạy của tài khoản (không tạo mới). */
export async function existingHost(uid: string): Promise<Host | null> {
  return (await S.hosts.get(uid)?.catch(() => null)) ?? null;
}

/** Cổng Omni đang chạy ứng với khóa trong địa chỉ công khai của nó (null: khóa lạ hoặc daemon không còn). */
export async function omniHost(key: string): Promise<{ uid: string; port: number } | null> {
  for (const p of [...S.hosts.values()]) {
    const h = await p.catch(() => null);
    if (h && h.omniKey === key && !h.daemon.exited) return { uid: h.uid, port: h.omniPort };
  }
  return null;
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
  // Bộ đệm mức dùng của Prism trong trình duyệt thuộc đúng tài khoản này, trước khi script nào của Prism chạy.
  const claim = `(${claimPrismUsageCache.toString()})(${JSON.stringify(uid)},localStorage,`
    + `typeof indexedDB==="undefined"?undefined:indexedDB);\n`;
  const head = claim
    + `window.__synPrismHost=window.__synPrismHost||{tab:${JSON.stringify(tab)},doc:${JSON.stringify(docId)},`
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

/** Trang gửi URL blob: của ảnh master mà đường truyền đã xin cho tài liệu doc. */
export async function mastersReady(uid: string,
  o: { tab: string; doc: string; req: string; urls: Record<string, unknown> }) {
  const t = (await existingHost(uid))?.targets.get(o.tab);
  return Boolean(t && !t.closed && t.mastersReady(o.doc, o.req, o.urls));
}

/** Trang báo phiên Levitate đang mở trong tab (null: chưa có phiên). Chỉ cho đúng tài liệu đang sống của tab. */
export async function setTargetSession(uid: string, o: { tab: string; doc: string; session: number | null }) {
  const t = (await existingHost(uid))?.targets.get(o.tab);
  if (!t || t.closed || t.doc !== o.doc) return false;
  t.session = o.session;
  return true;
}

/**
 * Chuyển một lần các khóa cấu hình Prism mà người dùng đã tự chọn ở kho cũ trong trình duyệt vào config.json của tài
 * khoản (chỉ khóa hợp lệ theo validateConfigEntry của upstream; daemon ghi rồi giao lại cho mọi tab).
 */
export async function migrateLegacy(uid: string, entries: Record<string, unknown>) {
  const h = await existingHost(uid);
  if (!h) throw new Error("chưa có daemon Prism cho tài khoản này");
  return h.daemon.call<{ ok: boolean; applied: string[]; rejected: string[]; error?: string }>("migrate", { entries });
}

/** Tình trạng đường truyền và daemon của tài khoản, cho kiểm thử và chẩn đoán. */
export async function transportState(uid: string) {
  const h = await existingHost(uid);
  if (!h) return null;
  const daemon = await h.daemon.call<Record<string, unknown>>("state", {}, 5000).catch((e: unknown) => {
    console.warn("[prism] không hỏi được daemon", (e as Error).message);
    return null;
  });
  return {
    tabs: [...h.targets.values()].map((t) => ({ id: t.id, live: Boolean(t.doc), ctx: t.ctx, session: t.session,
      bindings: [...t.bindings].sort(), newDocScripts: t.newDoc.size })),
    sessions: (daemon?.sessions as number | undefined) ?? 0,
    unknownMethods: [...h.unknownMethods].sort(),
    heldBindings: (daemon?.heldBindings as string[] | undefined) ?? [],
    calls: h.calls.slice(-100),
    // Biểu thức đang chờ trang: đã nạp script chưa, chờ bao lâu (thấy được biểu thức treo).
    pending: [...S.jobs.values()].filter((j) => j.uid === uid)
      .map((j) => ({ served: j.served, ageMs: Date.now() - j.at, bytes: j.script.length })),
    localeHint: h.localeHint,
    daemon,
  };
}

/** Dừng daemon của một tài khoản (tài khoản bị xóa). */
export async function dropHost(uid: string) {
  const p = S.hosts.get(uid);
  S.hosts.delete(uid);
  // Daemon không khởi động được thì không có gì để dừng; lỗi đó đã được ghi lúc khởi động.
  await (await p?.catch(() => null))?.stop();
}
onSpacePurge("prism", dropHost);

/**
 * Dừng mọi daemon (kiểm thử, tắt máy chủ). Mỗi tài khoản: daemon thoát hẳn rồi mới đóng SSE của các tab, để tab nối lại
 * tới tiến trình mới khi không còn ai ghi config.json của tài khoản đó.
 */
export async function stopAllHosts() {
  const all = await Promise.all([...S.hosts.values()].map((p) => p.catch(() => null)));
  S.hosts.clear();
  await Promise.all(all.map(async (h) => {
    if (!h) return;
    const tabs = [...h.targets.values()];
    await h.stop().catch((e: unknown) => console.error("[prism] dừng daemon hỏng", e));
    for (const t of tabs) t.endStream();
  }));
}
onDrain(() => void stopAllHosts());

export type { Host, Target };
