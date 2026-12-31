// Đăng nhập CLI chính chủ theo từng tài khoản Synchro (ADR 0001, bước 4).
// - Mỗi tài khoản một thư mục cấu hình quyền 0700: <home>/logins/<cli>/<scope> (scope = id người dùng).
//   claude → CLAUDE_CONFIG_DIR, codex → CODEX_HOME, agy → HOME (agy lưu đăng nhập trong thư mục nhà).
// - Claude: `claude setup-token` (mặc định; token lưu mã hóa, chỉ truyền cho CLI qua CLAUDE_CODE_OAUTH_TOKEN)
//   hoặc `claude auth login --claudeai`. Cả hai in link, người dùng dán mã trả về.
// - Codex: `codex login --device-auth` in link và mã một lần; người dùng nhập mã trên trang của OpenAI, CLI tự thoát khi xong.
// - Antigravity: `agy` không có lệnh login, lần chạy đầu đòi đăng nhập trong terminal: chạy qua pty, chọn tài khoản
//   Google trong menu (cli_screen.ts), dán mã.
// - Grok: `grok login --device-auth` in link và mã thiết bị (ra stderr); người dùng xác nhận trên trang của xAI, CLI tự thoát khi xong.
//   Đăng nhập lưu ở GROK_HOME/auth.json (GROK_HOME = <thư mục của tài khoản>/.grok).
// - status() nhớ kết quả 60 giây. Đầu ra CLI gửi về trình duyệt luôn qua redact().
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { openSecret, sealSecret } from "../providers";
import { DATA_DIR } from "../authstore";
import { opsEvent } from "../ops";
import { type Cli, engineHome, find, makeDir, removeDir, runCli, spawnCli, stripAnsi, type Proc, version } from "./cli_runtime";
import { dropAccount } from "./cli_pool";
import { dropCodexServer } from "./codex_server";
import { redact } from "./errors";
import { runLater } from "./later";
import { accountCheck, asksUser, linkText, loginStep, screenOf, vendorSentence } from "./cli_screen";

export type Method = "token" | "oauth" | "chatgpt" | "apikey" | "google" | "grok" | null;
export type LoginState = {
  state: "starting" | "open_url" | "verifying" | "verify_account" | "done" | "error";
  method: Method;
  url?: string;
  /** Mã một lần người dùng nhập trên trang của hãng (codex). */
  userCode?: string;
  /** Người dùng phải dán mã trang đăng nhập trả về (claude, agy). */
  needsCode: boolean;
  /** Hãng đòi chủ tài khoản xác minh trước (agy). url: trang xác minh của hãng; tries: số lần đã kiểm tra lại. */
  verify?: { url: string; tries: number };
  message?: string;
  startedAt: number;
};
/** plan: gói của tài khoản khi CLI cho biết (claude auth status: subscriptionType "pro" / "max"). */
/**
 * refused: hãng đã từ chối phiên đăng nhập này và từ đó chưa có lần đăng nhập mới hay lượt nào chạy được: thẻ ở
 *   Cài đặt → Providers nói "Cần đăng nhập lại" theo cờ này, dù CLI (chỉ đọc tệp trên máy) vẫn báo đã đăng nhập.
 * relogin: như trên nhưng chỉ trong ít phút sau lần từ chối: việc tự chọn gói (Tự động, việc phụ, tạo ảnh) tránh nó.
 */
export type Status = {
  cli: Cli; installed: boolean; version: string | null; loggedIn: boolean; method: Method; plan?: string | null;
  models?: string[]; detail?: string;
  relogin?: boolean; refused?: boolean; login: LoginState | null; checkedAt: number;
};

export const LOGIN_TTL_MS = 15 * 60_000;
const STATUS_TTL_MS = 60_000;

export const safeScope = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64) || "default";

/** Đường dẫn thư mục cấu hình riêng của tài khoản: chỉ tính đường dẫn, không tạo. Trước khi chạy CLI với thư mục này: ensureScopeDir / engineEnvReady. */
export function scopeDir(cli: Cli, scope: string) {
  return path.join(engineHome(), "logins", cli, safeScope(scope));
}
/**
 * Tạo thư mục cấu hình của tài khoản nếu chưa có (quyền 0700 từ logins/ trở xuống) rồi trả đường dẫn. Bất đồng bộ (W23-19): lần đầu mỗi tài khoản + CLI
 * là sudo mkdir chạy nền, không chặn vòng sự kiện của máy chủ web như spawnSync trước đây; đã có thì chỉ là vài lần kiểm tra tồn tại.
 */
export async function ensureScopeDir(cli: Cli, scope: string): Promise<string> {
  const root = path.join(engineHome(), "logins"), d = scopeDir(cli, scope);
  for (const p of [root, path.join(root, cli), d]) await makeDir(p);
  return d;
}
/** engineEnv sau khi thư mục đăng nhập chắc chắn đã có: dùng trước mọi lần chạy CLI. */
export async function engineEnvReady(cli: Cli, scope: string): Promise<Record<string, string>> {
  await ensureScopeDir(cli, scope);
  return engineEnv(cli, scope);
}

// ---------------------------------------------------------------- token Claude (mã hóa)
// Lưu trong thư mục dữ liệu của Synchro (không phải thư mục engine): chỉ Synchro đọc được, CLI chỉ nhận token qua biến môi trường.
const tokenFile = (scope: string) => {
  const d = path.join(DATA_DIR, "engine-tokens");
  fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  return path.join(d, `claude-${safeScope(scope)}.enc`);
};
function readToken(scope: string): string | null {
  try { return openSecret(fs.readFileSync(tokenFile(scope), "utf8").trim()); } catch { return null; }
}
function saveToken(scope: string, token: string) {
  fs.writeFileSync(tokenFile(scope), sealSecret(token), { mode: 0o600 });
}

// Dấu "tài khoản này đã đăng nhập CLI qua Synchro": để bộ chọn model không phải chạy CLI của những người chưa từng đăng nhập.
const marker = (cli: Cli, scope: string) => {
  const d = path.join(DATA_DIR, "engine-tokens");
  fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  return path.join(d, `${cli}-${safeScope(scope)}.login`);
};
export const everLoggedIn = (cli: Cli, scope: string) => fs.existsSync(marker(cli, scope));
/** Lúc tài khoản đăng nhập CLI gần nhất (để đọc lại danh sách model sau khi đăng nhập lại), hoặc 0. */
export const loginTime = (cli: Cli, scope: string) => { try { return fs.statSync(marker(cli, scope)).mtimeMs; } catch { return 0; } };
// Lần hãng từ chối phiên đăng nhập gần nhất: giờ sửa của một tệp cạnh dấu đăng nhập, nội dung là lúc hết thời gian
// việc tự chọn gói tránh gói này. Nằm trên đĩa vì bộ nhớ tiến trình mất sau mỗi lần deploy: phiên đã chết lại hiện "Đã
// đăng nhập" mà người dùng không có nút Đăng nhập để sửa.
const refusedFile = (cli: Cli, scope: string) => marker(cli, scope).replace(/login$/, "refused");

/** Biến môi trường cho CLI của tài khoản này (đi qua bộ lọc của cli_runtime khi spawn). */
export function engineEnv(cli: Cli, scope: string): Record<string, string> {
  const dir = scopeDir(cli, scope);
  if (cli === "claude") {
    const t = readToken(scope);
    // SYNCHRO_CLAUDE_QUIET=1: CLI không gọi các dịch vụ phụ (đo lường, tự cập nhật) lúc khởi động. Mặc định tắt: chưa đo trên CLI thật nên chưa biết có nhanh hơn không và tên model viết tắt có còn đúng không.
    return { CLAUDE_CONFIG_DIR: dir, ...(t ? { CLAUDE_CODE_OAUTH_TOKEN: t } : {}), ...(process.env.SYNCHRO_CLAUDE_QUIET === "1" ? { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" } : {}) };
  }
  if (cli === "codex") return { CODEX_HOME: dir };
  if (cli === "grok") return { HOME: dir, GROK_HOME: path.join(dir, ".grok"), GROK_DISABLE_AUTOUPDATER: "1" };
  return { HOME: dir };
}

/** Ký ức riêng CLI tự ghi cho tài khoản (Claude Code: projects/<thư mục làm việc>/memory; Antigravity: .gemini/GEMINI.md).
 *  Xóa cùng bộ não để không model nào còn nhớ gì về người dùng; phiên đăng nhập và lịch sử từng đoạn chat giữ nguyên. */
/** Bỏ danh sách model và gói CLI tự nhớ trên đĩa, để lần đọc sau hỏi lại hãng. Chỉ xóa tệp đệm đã biết, không đụng tệp đăng nhập. */
export async function refreshVendorCache(cli: Cli, scope: string) {
  const dir = await ensureScopeDir(cli, scope), files = cli === "codex" ? ["models_cache.json"] : cli === "grok" ? [".grok/models_cache.json", ".grok/settings_cache.json"] : [];
  forget(cli, scope);
  if (files.length) await runCli("/bin/rm", ["-f", ...files.map((f) => path.join(dir, f))], { env: engineEnv(cli, scope), cwd: dir, timeoutMs: 10_000 }).catch(() => {});
}

export async function forgetCliMemory(scope: string) {
  const root = path.join(engineHome(), "logins"), s = safeScope(scope);
  // Thư mục của CLI thuộc user riêng của engine (Synchro không ghi được): xóa bằng chính user đó, như lúc chạy CLI.
  await runCli("/bin/sh", ["-c", 'rm -rf "$1"/*/memory; rm -f "$2"', "sh", path.join(root, "claude", s, "projects"), path.join(root, "agy", s, ".gemini", "GEMINI.md")], { timeoutMs: 20_000 }).catch(() => null);
}

// ---------------------------------------------------------------- trạng thái
type G = {
  cache: Map<string, Status>; pending: Map<string, Pending>;
  probing: Map<string, Promise<Status>>; restoring: Map<string, Promise<void>>;
};
const g: G = ((globalThis as { __synchroCliAuth?: G }).__synchroCliAuth ??=
  { cache: new Map(), pending: new Map(), probing: new Map(), restoring: new Map() });
g.probing ??= new Map();
g.restoring ??= new Map();
const key = (cli: Cli, scope: string) => `${cli}:${safeScope(scope)}`;
/** Bỏ trạng thái đã nhớ, kể cả lần đọc đang chạy dở: nó bắt đầu trước thay đổi này (vừa đăng nhập xong, vừa đăng xuất)
 *  nên kết quả là của lúc trước; từng được nhớ thêm 60 giây, thẻ vừa báo đăng nhập xong lại hiện "Chưa đăng nhập". */
export const forget = (cli: Cli, scope?: string) => {
  const hit = scope === undefined ? (k: string) => k.startsWith(`${cli}:`) : (k: string) => k === key(cli, scope);
  for (const m of [g.cache, g.probing]) for (const k of m.keys()) if (hit(k)) m.delete(k);
};

async function probe(cli: Cli, scope: string, bin: string): Promise<Pick<Status, "loggedIn" | "method" | "plan" | "models" | "detail">> {
  const env = await engineEnvReady(cli, scope), cwd = scopeDir(cli, scope);
  if (cli === "claude") {
    if (env.CLAUDE_CODE_OAUTH_TOKEN) return { loggedIn: true, method: "token" };
    const r = await runCli(bin, ["auth", "status"], { env, cwd, timeoutMs: 20_000 });
    try {
      const j = JSON.parse(r.stdout) as { loggedIn?: boolean; authMethod?: string; subscriptionType?: string | null };
      return { loggedIn: !!j.loggedIn, method: j.loggedIn ? (j.authMethod === "oauth_token" ? "token" : "oauth") : null, plan: typeof j.subscriptionType === "string" ? j.subscriptionType : null };
    } catch { return { loggedIn: false, method: null, detail: redact(stripAnsi(r.stdout + r.stderr)).slice(0, 300) }; }
  }
  if (cli === "codex") {
    const r = await runCli(bin, ["login", "status"], { env, cwd, timeoutMs: 20_000 });
    const out = r.stdout + r.stderr;
    if (r.code === 0 && /logged in/i.test(out) && !/not logged in/i.test(out)) return { loggedIn: true, method: /api key/i.test(out) ? "apikey" : "chatgpt" };
    return { loggedIn: false, method: null };
  }
  if (cli === "grok") {
    // `grok models` in "You are logged in with …." (hoặc "You are not authenticated.") rồi danh sách "  * mã (default)" / "  - mã".
    const r = await runCli(bin, ["models"], { env, cwd, timeoutMs: 30_000 });
    const g = grokModels(stripAnsi(r.stdout + r.stderr));
    return g.loggedIn ? { loggedIn: true, method: "grok", plan: g.plan, models: g.models } : { loggedIn: false, method: null };
  }
  // agy không có lệnh status: `agy models` liệt kê model khi đã đăng nhập, ngược lại nhắc đăng nhập.
  const r = await runCli(bin, ["models"], { env, cwd, timeoutMs: 30_000 });
  const out = stripAnsi(r.stdout + r.stderr);
  if (r.code !== 0 || agySignedOut(out)) return { loggedIn: false, method: null };
  // Mỗi dòng "mã<TAB>Tên"; bỏ dòng "Fetching available models..." và các dòng thông báo.
  const models = out.split("\n").map((l) => l.trim()).filter((l) => /^[a-z][\w.-]*(\t|$)/i.test(l) && !/^(fetching|error|warning|please)\b/i.test(l) && l.length < 160);
  return { loggedIn: true, method: "google", models };
}

/** Đầu ra `agy models` nhắc đăng nhập thay vì liệt kê model. */
export const agySignedOut = (out: string) =>
  /(?:sign|log)[ -]?in\b|not (?:signed|logged) in|login method|authentication required/i.test(out);

/** Đầu ra `grok models`: đã đăng nhập gói chưa, tên gói (khi CLI ghi rõ, vd. SuperGrok) và mã các model (model mặc định trước). */
export function grokModels(out: string): { loggedIn: boolean; plan: string | null; models: string[] } {
  const who = /You are logged in with ([^\n]+?)\.?\s*$/im.exec(out)?.[1]?.trim() ?? "";
  const plan = /(SuperGrok(?: Heavy)?|X Premium\+?|Premium\+?|Grok (?:Pro|Business|Enterprise))/i.exec(who)?.[1] ?? null;
  const ids: string[] = [];
  for (const m of out.matchAll(/^\s*([*-])\s+([A-Za-z0-9][\w.:-]*)(\s+\(default\))?\s*$/gm)) { if (m[1] === "*" || m[3]) ids.unshift(m[2]); else ids.push(m[2]); }
  return { loggedIn: !!who && !/not authenticated/i.test(out), plan, models: [...new Set(ids)] };
}

// Một lần 401 có thể chỉ là trục trặc tạm thời phía hãng: sau RELOGIN_TTL việc tự chọn gói thử lại gói đó (từng biến
// mất khỏi Tự động tới khi dùng tay hoặc khởi động lại). Token hỏng thật thì lượt thử kế tiếp lại đánh dấu, Tự động
// chuyển model ngay. Thẻ Providers thì không hết theo giờ: chờ lâu không làm phiên đã chết sống lại.
const RELOGIN_TTL = 10 * 60_000;
/**
 * Hãng từ chối đăng nhập trong một lượt (401/403): nhớ tới khi đăng nhập xong, đăng xuất hoặc một lượt chạy được.
 * t0: lúc lượt đó bắt đầu. Người dùng đăng nhập lại trong khi lượt còn chạy (việc nền, việc dài) thì lần từ chối là của
 * phiên cũ, không được đánh dấu phiên vừa đăng nhập là hỏng.
 */
export const markRelogin = (cli: Cli, scope: string, t0?: number) => {
  if (t0 && Math.floor(loginTime(cli, scope)) > t0) return;
  fs.writeFileSync(refusedFile(cli, scope), String(Date.now() + RELOGIN_TTL), { mode: 0o600 });
  forget(cli, scope);
  if (cli === "claude") dropAccount(scopeDir(cli, scope));
  if (cli === "codex") dropCodexServer(scopeDir(cli, scope));
  opsEvent("cli_auth", cli, "", scope);
};
/** Phiên đang dùng bị hãng từ chối (cho thẻ Providers). Từ chối cũ hơn lần đăng nhập gần nhất là của phiên trước. */
export const loginRefused = (cli: Cli, scope: string) =>
  (fs.statSync(refusedFile(cli, scope), { throwIfNoEntry: false })?.mtimeMs ?? 0) > loginTime(cli, scope);
/** Vừa bị từ chối: việc tự chọn gói tránh gói này lúc này. */
export const needsRelogin = (cli: Cli, scope: string) => loginRefused(cli, scope)
  && Date.now() < Number(fs.readFileSync(refusedFile(cli, scope), "utf8"));
/** Một lượt vừa chạy được: hãng nhận đăng nhập, lần từ chối trước đó (nếu có) không còn đúng. */
export const clearRelogin = (cli: Cli, scope: string) => fs.rmSync(refusedFile(cli, scope), { force: true });
/** Người dùng bấm làm mới: việc tự chọn gói thử lại ngay, nhưng chưa có lượt nào chạy được nên thẻ vẫn nói thật. */
export const retryPlan = (cli: Cli, scope: string) => {
  if (loginRefused(cli, scope)) fs.writeFileSync(refusedFile(cli, scope), "0", { mode: 0o600 });
};

/** stale: có kết quả cũ thì trả ngay và kiểm tra lại ở nền (bộ chọn model không phải chờ CLI). */
export async function status(cli: Cli, scope: string, o: { fresh?: boolean; stale?: boolean } = {}): Promise<Status> {
  const k = key(cli, scope), hit = g.cache.get(k);
  // Đọc lúc trả về, không đọc trước khi chạy CLI: lượt đăng nhập có thể vừa xong trong mấy giây chờ đó.
  const full = (s: Status): Status => ({ ...s, login: loginState(cli, scope), relogin: needsRelogin(cli, scope),
    refused: loginRefused(cli, scope) });
  if (!o.fresh && hit && Date.now() - hit.checkedAt < STATUS_TTL_MS) return full(hit);
  if (o.stale && hit && !o.fresh) {
    runLater(`status:${k}`, () => status(cli, scope, { fresh: true }));
    return full(hit);
  }
  // Nhiều lời gọi cùng lúc (bộ chọn model của mọi thẻ đang mở, lượt chat) dùng chung một lần chạy CLI.
  let run = g.probing.get(k);
  if (!run) {
    run = (async (): Promise<Status> => {
      const bin = find(cli), login = null;
      if (!bin) return { cli, installed: false, version: null, loggedIn: false, method: null, login, checkedAt: Date.now() };
      const [v, p] = await Promise.all([version(cli), probe(cli, scope, bin).catch((e) => ({ loggedIn: false, method: null, detail: redact(String((e as Error).message)) }))]);
      return { cli, installed: true, version: v, ...p, login, checkedAt: Date.now() };
    })().then((s) => { if (g.probing.get(k) === run) g.cache.set(k, s); return s; })
      .finally(() => { if (g.probing.get(k) === run) g.probing.delete(k); });
    g.probing.set(k, run);
  }
  // Đọc được danh sách model không chứng minh đăng nhập còn tốt: CLI có thể đọc tệp hay danh sách cũ còn trên đĩa. Chỉ
  // lần đăng nhập mới hoặc lượt chạy được mới bỏ dấu từ chối.
  return full(await run);
}

/**
 * Kiểm tra sẵn trạng thái đăng nhập CLI của mọi tài khoản từng đăng nhập, ngay khi máy chủ khởi động. Lần kiểm tra đầu chạy CLI
 * (`auth status`, `models`…) mất tới 20–30 giây khi máy vừa build xong; không làm sẵn thì bộ chọn model của người mở trang đầu tiên sau
 * deploy chờ trống chừng ấy. Chạy lần lượt từng cái để không dồn tải. first: người dùng làm trước, theo thứ tự.
 */
export async function warmStatuses(first: string[] = []) {
  let names: string[] = [];
  try { names = fs.readdirSync(path.join(DATA_DIR, "engine-tokens")); } catch { return; }
  const rank = new Map(first.map((u, i) => [safeScope(u), i]));
  const all = names.map((n) => /^(claude|codex|agy|grok)-([A-Za-z0-9_-]+)\.login$/.exec(n)).filter((m) => m !== null)
    .sort((a, b) => (rank.get(a[2]) ?? Infinity) - (rank.get(b[2]) ?? Infinity) || a[0].localeCompare(b[0]));
  for (const m of all) await status(m[1] as Cli, m[2]).catch(() => null);
}

// ---------------------------------------------------------------- đăng nhập
/** pastedAt: độ dài đầu ra lúc dán mã (chỉ xét lỗi in ra sau đó); tokenSeen: lúc thấy đầu token. */
type Pending = { cli: Cli; scope: string; proc: Proc; raw: string; st: LoginState; timer: NodeJS.Timeout; onChange: Set<() => void>; hide: string[]; pastedAt: number; tokenSeen: number };

// Link đăng nhập của từng hãng; thêm trang đăng nhập giả lập ở máy cục bộ (tools/mock-cli, chỉ có khi chạy dev:mock).
const mock = (cli: Cli) => String.raw`|http:\/\/(?:127\.0\.0\.1|localhost):\d+\/mock-login\/${cli}\S*`;
const URL_RE: Record<Cli, RegExp> = {
  claude: new RegExp(String.raw`https:\/\/(?:claude\.(?:ai|com)|platform\.claude\.com|console\.anthropic\.com)\/\S*oauth\S*` + mock("claude"), "g"),
  codex: new RegExp(String.raw`https:\/\/auth\.openai\.com\/\S+` + mock("codex"), "g"),
  agy: new RegExp(String.raw`https:\/\/accounts\.google\.com\/o\/oauth2\/\S+` + mock("agy"), "g"),
  grok: new RegExp(String.raw`https:\/\/(?:[\w-]+\.)*(?:x\.ai|grok\.com)\/\S+` + mock("grok"), "g"),
};
const CODE_RE = /\b[A-Z0-9]{4,5}-[A-Z0-9]{4,6}\b/;
// Token Claude Code in ra sau "Your OAuth token (valid for …):" và trước "Store this token securely…". Chỉ lấy khi đã in xong
// (có câu "Store this token" phía sau, hoặc đã quá 2 giây), bỏ khoảng trắng / viền khung nếu bị xuống dòng.
// Giao diện terminal của Claude Code có lúc in liền không dấu cách ("Storethistokensecurely"): so khớp bỏ qua khoảng trắng.
const TOKEN_END = /Store\s*this\s*token|Use\s*this\s*token|won'?t\s*be\s*able\s*to\s*see/i;
export function extractToken(text: string, settled = false): string | null {
  const i = text.search(/sk-ant-oat/);
  if (i < 0) return null;
  const rest = text.slice(i, i + 1200);
  const end = rest.search(TOKEN_END);
  if (end < 0 && !settled) return null;
  const tok = (end < 0 ? rest : rest.slice(0, end)).replace(/[\s│┃|]+/g, "").match(/^sk-ant-oat[0-9A-Za-z_-]+/)?.[0];
  return tok && tok.length >= 40 ? tok : null;
}
// Lỗi CLI in ra sau khi dán mã (mã sai, hết hạn, không khớp link đang mở…): báo ngay thay vì chờ hết giờ.
const CODE_ERROR = /(token\s*exchange\s*failed[^\n]*|invalid_grant|OAuth\s*error[^\n]*|Invalid\s*code[^\n]*|invalid\s*authorization\s*code[^\n]*|Login\s*failed[^\n]*|Authentication\s*failed[^\n]*)/i;

function loginState(cli: Cli, scope: string): LoginState | null {
  const p = g.pending.get(key(cli, scope));
  return p ? { ...p.st } : null;
}

function update(p: Pending, patch: Partial<LoginState>) {
  Object.assign(p.st, patch);
  for (const f of p.onChange) f();
}

/** Lượt đã có kết quả cuối: xong, lỗi hoặc bị hủy. */
const over = (p: Pending) => p.st.state === "done" || p.st.state === "error";

/** Chờ tới khi điều kiện đúng (theo dõi thay đổi trạng thái đăng nhập) hoặc hết thời gian. */
function waitFor(p: Pending, ok: () => boolean, ms: number) {
  return new Promise<void>((done) => {
    if (ok()) return done();
    const f = () => { if (ok()) { clearTimeout(t); p.onChange.delete(f); done(); } };
    const t = setTimeout(() => { p.onChange.delete(f); done(); }, ms);
    p.onChange.add(f);
  });
}

function argsFor(cli: Cli, method: Method): { args: string[]; pty: boolean; needsCode: boolean; method: Method } {
  if (cli === "claude") return method === "oauth"
    ? { args: ["auth", "login", "--claudeai"], pty: true, needsCode: true, method: "oauth" }
    : { args: ["setup-token"], pty: true, needsCode: true, method: "token" };
  if (cli === "codex") return { args: ["login", "--device-auth"], pty: false, needsCode: false, method: "chatgpt" };
  if (cli === "grok") return { args: ["login", "--device-auth"], pty: false, needsCode: false, method: "grok" };
  return { args: [], pty: true, needsCode: true, method: "google" };
}

// Antigravity không có lệnh đăng nhập hay đăng xuất: còn tệp phiên cũ (đã bị Google từ chối) thì `agy` vào thẳng màn
// hình chat, không in link, và `agy models` sau khi dán mã vẫn đọc phiên cũ nên báo nhầm là xong. Cất tệp cũ trong lúc
// đăng nhập; không xong hoặc hủy thì trả lại (lần từ chối có thể chỉ là trục trặc phía hãng).
const AGY_TOKEN = path.join(".gemini", "antigravity-cli", "antigravity-oauth-token");
const agySession = async (scope: string, sh: string) => {
  const dir = await ensureScopeDir("agy", scope), args = ["-c", sh, "sh", path.join(dir, AGY_TOKEN)];
  // Thư mục của CLI thuộc user riêng của engine: làm bằng chính user đó.
  const r = await runCli("/bin/sh", args, { env: engineEnv("agy", scope), cwd: dir, timeoutMs: 10_000 })
    .catch((e) => ({ code: -1, stderr: (e as Error).message }));
  if (r.code !== 0) console.warn("[engine-login] agy: không đổi được tệp phiên:", redact(r.stderr).slice(0, 200));
};
const agyStash = (scope: string) => agySession(scope, 'if [ -f "$1" ]; then mv -f "$1" "$1.old"; fi');
const agyRestore = (scope: string) =>
  agySession(scope, 'if [ -f "$1.old" ] && [ ! -e "$1" ]; then mv "$1.old" "$1"; else rm -f "$1.old"; fi');
/** Trả lại phiên agy đã cất, sau khi tiến trình đăng nhập dừng hẳn. Lượt đăng nhập kế tiếp chờ việc này xong. */
function giveBack(p: Pending) {
  if (p.cli !== "agy") return;
  const k = key(p.cli, p.scope);
  const run = p.proc.done.catch(() => null).then(() => agyRestore(p.scope)).then(() => {
    forget(p.cli, p.scope);
    if (g.restoring.get(k) === run) g.restoring.delete(k);
  });
  g.restoring.set(k, run);
}

/** Link đăng nhập đầu ra CLI in ra. Claude in cả link chuyển về localhost (cho máy có trình duyệt) và link thủ công: lấy link thủ công. */
function pickUrl(cli: Cli, text: string): string | undefined {
  const all = [...text.matchAll(URL_RE[cli])].map((m) => m[0].replace(/[)\].,'"]+$/, ""));
  return all.find((u) => !/redirect_uri=http%3A%2F%2Flocalhost/i.test(u)) ?? all[0];
}

const LOGIN_LATE = "Hết thời gian đăng nhập (15 phút). Bắt đầu lại nhé.";
const VIA: Record<Cli, string> = { claude: "Claude Code", codex: "Codex", agy: "Antigravity", grok: "Grok" };
const RETRY = "Bấm Đăng nhập để thử lại";
const NOT_SAVED = "Antigravity đã nhận mã nhưng chưa đăng nhập xong. Bấm Đăng nhập để thử lại với link mới.";
const NO_VERIFY_LINK = "Google đòi xác minh tài khoản này trước nhưng không đưa ra link. Hãy mở Gmail bằng đúng tài "
  + "khoản đó, làm theo yêu cầu xác minh của Google rồi bấm Đăng nhập lại ở đây.";
const RECHECK_FAILED = "Synchro chưa hỏi lại Google được. Bấm Đăng nhập để thử lại với link mới.";
const LOGIN_GONE = "Lượt đăng nhập này không còn (máy chủ vừa khởi động lại hoặc đã hết hạn). Hãy bấm Đăng nhập lại.";
const ASKS_YOU = "Antigravity đang hỏi một điều cần chính bạn trả lời (như điều khoản hay gói trả phí) nên Synchro "
  + "không chọn thay. Hãy mở Antigravity trên máy của bạn, trả lời bằng cùng tài khoản Google rồi bấm Đăng nhập lại "
  + "ở đây.";
const BAD_CODE = "Mã không đúng, đã hết hạn hoặc là mã của một lần đăng nhập trước. Bấm Đăng nhập để lấy link mới rồi "
  + "dán mã của đúng trang đó.";
const LOGIN_DROPPED = "Lượt đăng nhập này đã bị hủy hoặc được bắt đầu lại ở nơi khác.";
/** Câu người dùng đọc khi đăng nhập hỏng. Chữ thô của terminal chỉ vào nhật ký (finish), trừ câu lỗi đọc được. */
function failText(p: Pending, sentence?: string): string {
  const via = VIA[p.cli], said = vendorSentence(output(p));
  const what = sentence ?? (p.st.state === "starting" ? `${via} không đưa ra link đăng nhập.`
    : `Đăng nhập ${via} không thành công.`);
  if (said) return `${what} ${via} báo: “${said}”${sentence ? "" : ` ${RETRY}.`}`;
  return sentence ?? `${what} ${RETRY}; nếu vẫn vậy, hãy báo quản trị viên kiểm tra ${via} trên máy chủ.`;
}

const TICK_MS = 300, WAIT_MS = 3000, MAX_ARROWS = 4, MAX_NUDGES = 2;
// Link nằm ngay cuối đầu ra: có thể CLI còn in tiếp phần sau, chờ thêm rồi mới đưa cho người dùng.
const LINK_SETTLE = 5;
/** Màn hình đã thấy: con trỏ ở mục nào, đã gõ mấy phím mũi tên từ lúc nó ở đó, CLI có làm theo phím không. */
type Seen = { cur?: number; n: number; time: number; reads: boolean; entered: boolean };
/**
 * agy: đi qua các menu chọn cách đăng nhập tới khi có link. Chỉ bấm khi màn hình đã đứng yên hai nhịp (đã vẽ xong).
 * Mỗi màn hình chỉ nhận MỘT phím Enter: phím bấm lại nằm chờ trong bộ đệm của terminal, và nếu CLI đã nhận phím đầu mà
 * chưa kịp vẽ (mạng chậm) thì phím thừa trả lời luôn màn hình kế tiếp, có khi là điều khoản. Phím gõ lúc CLI chưa đọc
 * bàn phím lại bị mất, nên trước khi Enter phải thấy con trỏ đi theo phím mũi tên; phím mũi tên thì gõ lại được vì nó
 * không chọn gì.
 */
function walkMenus(p: Pending) {
  const menus = new Map<string, Seen>();
  let last = "", still = 0, url = "", same = 0;
  const timer = setInterval(() => {
    // Có link rồi vẫn theo dõi tới lúc dán mã: CLI in nốt phần sau thì sửa lại link, link cụt mở ra trang lỗi.
    if (p.st.state !== "starting" && p.st.state !== "open_url") { clearInterval(timer); return; }
    const screen = screenOf(p.raw), link = pickUrl("agy", linkText(p.raw, screen));
    if (link) {
      same = link === url ? same + 1 : 0;
      url = link;
      const tail = stripAnsi(p.raw).trimEnd().endsWith(link.slice(-12));
      if (same >= (tail ? LINK_SETTLE : 1) && p.st.url !== url) update(p, { url, state: "open_url" });
      return;
    }
    if (p.st.state !== "starting") return;
    const step = loginStep(screen);
    still = step && step.at === last ? still + 1 : 0;
    last = step?.at ?? "";
    if (!step || !still) return;
    if (step.key === null) {
      if (still * TICK_MS >= WAIT_MS) finish(p, false, ASKS_YOU);
      return;
    }
    const s = menus.get(step.id) ?? { cur: step.cur, n: 0, time: 0, reads: false, entered: false };
    menus.set(step.id, s);
    if (s.entered) return;
    if (s.cur !== step.cur) Object.assign(s, { cur: step.cur, n: 0, time: 0, reads: true });
    const enter = step.key === "\r";
    if (s.n && Date.now() - s.time < WAIT_MS) return;
    // Con trỏ không đi theo dù đã thử: menu này không dùng phím mũi tên, vẫn Enter đúng một lần.
    if (enter && (s.reads || !step.nudge || s.n >= MAX_NUDGES)) {
      s.entered = true;
      p.proc.write("\r");
      return;
    }
    if (!enter && s.n >= MAX_ARROWS) return;
    s.n++;
    s.time = Date.now();
    // Lần thử sau đi ngược lại: nếu CLI chỉ chậm chứ không bỏ phím nào, hai phím triệt tiêu nhau và Enter vẫn đúng mục.
    p.proc.write(!enter ? step.key : s.n === 1 ? step.nudge! : step.nudge === "\x1b[B" ? "\x1b[A" : "\x1b[B");
  }, TICK_MS);
}

export async function startLogin(cli: Cli, scope: string, method: Method = null): Promise<LoginState> {
  const bin = find(cli);
  if (!bin) throw new Error("CLI chưa được cài trên máy chủ.");
  const k = key(cli, scope), a = argsFor(cli, method);
  let dir: string;
  // Hai tab (hay bấm hai lần) cùng bắt đầu: lượt kia có thể chen vào trong lúc chờ. Lượt sau thay lượt trước, không để
  // một tiến trình CLI mồ côi chờ 15 phút với mã mà không ai theo dõi.
  do {
    await cancelLogin(cli, scope);
    dir = await ensureScopeDir(cli, scope);
    if (cli === "agy" && !g.pending.has(k)) await agyStash(scope);
  } while (g.pending.has(k));
  // Đăng nhập lại Claude bằng token mới: bỏ token cũ để CLI không dùng nó trong lúc đăng nhập.
  const env = engineEnv(cli, scope); delete env.CLAUDE_CODE_OAUTH_TOKEN;
  const proc = spawnCli(bin, a.args, { env, cwd: dir, pty: a.pty, timeoutMs: LOGIN_TTL_MS * (cli === "agy" ? 4 : 1) });
  const p: Pending = {
    cli, scope, proc, raw: "", timer: setTimeout(() => finish(p, false, LOGIN_LATE), LOGIN_TTL_MS),
    st: { state: "starting", method: a.method, needsCode: a.needsCode, startedAt: Date.now() },
    onChange: new Set(), hide: [], pastedAt: -1, tokenSeen: 0,
  };
  g.pending.set(k, p);
  const onData = (d: Buffer) => {
    const all = p.raw + d.toString(), cut = Math.max(0, all.length - 200_000);
    p.raw = all.slice(cut);
    if (cut && p.pastedAt >= 0) p.pastedAt = Math.max(0, p.pastedAt - cut);
    // Đã hủy hay đã có kết quả: chữ CLI còn in nốt trước khi bị dừng không được đổi gì nữa (kể cả lưu token).
    if (over(p)) return;
    const text = stripAnsi(p.raw);
    const patch: Partial<LoginState> = {};
    // agy: walkMenus lấy link từ màn hình đã dựng lại (link có thể bị ngắt dòng hay nằm trong siêu liên kết).
    const url = cli === "agy" ? undefined : pickUrl(cli, text);
    if (url && p.st.url !== url) patch.url = url;
    // Mã thiết bị của codex / grok in ngay sau link (grok: dòng sau "enter this code:" / "Confirm this code in your browser:").
    const at = url ? text.indexOf(url) : -1;
    if ((cli === "codex" || cli === "grok") && at >= 0) {
      const after = text.slice(at + url!.length);
      const c = CODE_RE.exec(after)?.[0] ?? (cli === "grok" ? /this code[^:\n]*:\s*\n\s*([A-Za-z0-9-]{4,24})\s*$/m.exec(after)?.[1] : undefined);
      if (c && c !== p.st.userCode) patch.userCode = c;
    }
    if (p.st.state === "starting" && (patch.url ?? p.st.url)) patch.state = "open_url";
    if (cli === "claude" && a.method === "token") {
      if (!p.tokenSeen && /sk-ant-oat/.test(text)) {
        p.tokenSeen = Date.now();
        setTimeout(() => {
          const t = extractToken(stripAnsi(p.raw), true);
          if (!t || over(p)) return;
          saveToken(scope, t); p.raw = p.raw.split(t).join("[đã che]"); finish(p, true);
        }, 2000);
      }
      const tok = extractToken(text);
      if (tok) { saveToken(scope, tok); p.raw = p.raw.split(tok).join("[đã che]"); finish(p, true); return; }
    }
    // Sau khi dán mã: CLI báo mã sai / hết hạn rồi đứng chờ ("Press Enter to retry") → báo ngay cho người dùng.
    if (p.pastedAt >= 0 && p.st.state === "verifying") {
      const err = CODE_ERROR.exec(stripAnsi(p.raw.slice(p.pastedAt)))?.[1];
      if (err) {
        finish(p, false, p.st.verify ? failText(p) : failText(p, BAD_CODE));
        return;
      }
    }
    if (Object.keys(patch).length) update(p, patch);
  };
  proc.child.stdout!.on("data", onData);
  if (cli === "agy") walkMenus(p);
  // Grok in link và mã đăng nhập ra stderr.
  if (cli === "grok") proc.child.stderr!.on("data", onData);
  void proc.done.then((e) => {
    if (over(p)) return;
    // setup-token in token xong là thoát ngay: đọc token lần cuối trước khi kết luận.
    if (cli === "claude" && a.method === "token") {
      const t = extractToken(stripAnsi(p.raw), true);
      if (t) { saveToken(scope, t); p.raw = p.raw.split(t).join("[đã che]"); finish(p, true); return; }
    }
    // agy: submitCode tự cho tiến trình thoát rồi mới kiểm tra đăng nhập bằng một tiến trình mới.
    if (cli === "agy" && p.st.state === "verifying") return;
    // codex, grok và `claude auth login` thoát 0 khi đăng nhập xong; setup-token chỉ thành công khi đã đọc được token (xử lý ở trên).
    const ok = e.code === 0 && (cli === "codex" || cli === "grok" || a.method === "oauth");
    finish(p, ok, e.timedOut ? LOGIN_LATE : undefined);
  });
  await waitFor(p, () => p.st.state !== "starting", 20_000);
  if (p.st.state === "starting") finish(p, false);
  return { ...p.st };
}

/** Chữ CLI đã in, che khóa và mã người dùng dán (terminal in lại mã đó). Dán mã rồi thì chỉ phần in ra từ lúc ấy. */
function output(p: Pending) {
  const raw = p.pastedAt >= 0 ? p.raw.slice(p.pastedAt) : p.raw;
  // agy vẽ lại menu bằng cách dời con trỏ: nối các chữ đã in thì câu lỗi dính vào đuôi menu. Đọc đúng như trên màn hình.
  let s = (p.cli === "agy" ? `${screenOf(raw).join("\n")}\n` : stripAnsi(raw)) + stripAnsi(p.proc.stderr());
  for (const h of p.hide) s = s.split(h).join("[đã che]");
  // Mã của Google có khi bị terminal ngắt dòng nên không khớp nguyên văn; link xác minh là của riêng tài khoản đó.
  return redact(s.replace(/\b4\/[\w-]{8,}/g, "[đã che]").replace(/(https?:\/\/[^/\s]+\/)\S+/g, "$1…"));
}
/** Đoạn cuối đầu ra, chỉ để ghi nhật ký máy chủ. */
const tail = (p: Pending) =>
  output(p).split("\n").map((l) => l.trim()).filter(Boolean).slice(-6).join("\n").slice(-600);

function finish(p: Pending, ok: boolean, message?: string) {
  clearTimeout(p.timer);
  // Đã có kết quả (hết giờ, CLI vừa thoát và người dùng vừa dán mã có thể tới cùng lúc): kết quả đầu là kết quả.
  if (over(p)) return;
  const text = ok ? undefined : message ?? failText(p);
  // Ghi lại đoạn cuối đầu ra (đã che token, mã dán vào) để chẩn đoán khi đăng nhập không thành công.
  if (!ok) console.warn(`[engine-login] ${p.cli} không thành công: ${text}\n${tail(p)}`);
  forget(p.cli, p.scope);
  // Đăng nhập mới: tiến trình đang đợi sẵn của tài khoản giữ đăng nhập cũ.
  if (ok && p.cli === "claude") dropAccount(scopeDir(p.cli, p.scope));
  // app-server của Codex (G2.3) giữ đăng nhập cũ trong bộ nhớ.
  if (ok && p.cli === "codex") dropCodexServer(scopeDir(p.cli, p.scope));
  // Đổi từ token dài hạn sang tài khoản claude.ai: token cũ còn đó thì mọi lượt vẫn chạy bằng nó, đăng nhập mới vô ích.
  if (ok && p.cli === "claude" && p.st.method === "oauth") fs.rmSync(tokenFile(p.scope), { force: true });
  if (ok) {
    clearRelogin(p.cli, p.scope);
    fs.writeFileSync(marker(p.cli, p.scope), String(Date.now()), { mode: 0o600 });
  }
  giveBack(p);
  update(p, { state: ok ? "done" : "error", message: text });
  p.proc.kill();
  // Giữ trạng thái cuối một lúc để giao diện đọc được, rồi dọn.
  setTimeout(() => { if (g.pending.get(key(p.cli, p.scope)) === p) g.pending.delete(key(p.cli, p.scope)); }, 60_000).unref?.();
}

const sleep = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });
const checking = (p: Pending) => p.st.state === "verifying" && p.proc.child.exitCode === null;
/** Chờ màn hình đứng yên 2,5 giây (nhiều nhất 30 giây). */
async function quiet(p: Pending) {
  let size = -1, still = 0;
  for (let t = 0; t < 30_000 && still < 2500 && checking(p); t += 250) {
    await sleep(250);
    if (p.raw.length === size) still += 250; else { size = p.raw.length; still = 0; }
  }
}

// Trang xác minh chỉ được là trang của Google: link này hiện thành nút cho người dùng bấm.
const GOOGLE_PAGE = new RegExp(String.raw`https:\/\/(?:[\w-]+\.)*(?:google\.com|google|g\.co|goo\.gle)\/[^\s"'<>]+`
  + String.raw`|http:\/\/(?:127\.0\.0\.1|localhost):\d+\/mock-verify\/\S*`, "g");
/** Link xác minh tài khoản đang hiện; link mới nhất đứng trước, trang trợ giúp chỉ dùng khi không có link nào khác. */
function verifyLink(p: Pending): string | undefined {
  const screen = screenOf(p.raw);
  for (const raw of [p.raw.slice(p.pastedAt), p.raw]) {
    const all = [...linkText(raw, screen).matchAll(GOOGLE_PAGE)].map((m) => m[0].replace(/[)\].,'"]+$/, ""))
      .filter((u) => !/\/o\/oauth2\//.test(u));
    const link = all.findLast((u) => /^https:\/\/accounts\./.test(u))
      ?? all.findLast((u) => !/^https:\/\/support\./.test(u)) ?? all.at(-1);
    if (link) return link;
  }
  return undefined;
}

/**
 * agy sau khi dán mã hoặc sau khi hỏi lại Google. agy không tự thoát khi đăng nhập xong (vào màn hình làm quen hoặc màn
 * hình chat) và chỉ ghi phiên xuống đĩa khi đã xong hẳn: `agy models` lúc tiến trình này còn chạy có thể báo nhầm. Chờ
 * màn hình đứng yên, cho agy thoát (/exit ở màn hình chat; màn hình làm quen thì không gõ phím nào vì đó là lựa chọn của
 * người dùng), rồi kiểm tra bằng tiến trình mới.
 */
async function concludeAgy(p: Pending) {
  await quiet(p);
  // Đã báo lỗi mã (mã sai, hết hạn) trong lúc chờ: dừng ở đây.
  if (p.st.state !== "verifying") return;
  const alive = p.proc.child.exitCode === null, screen = screenOf(p.raw);
  if (alive && accountCheck(screen)) {
    const url = verifyLink(p);
    if (!url) return finish(p, false, NO_VERIFY_LINK);
    // Xác minh ở trang của Google (điện thoại, mã SMS) có thể lâu: tính lại 15 phút từ đây.
    clearTimeout(p.timer);
    p.timer = setTimeout(() => finish(p, false, LOGIN_LATE), LOGIN_TTL_MS);
    return update(p, { state: "verify_account", verify: { url, tries: p.st.verify ? p.st.verify.tries + 1 : 0 } });
  }
  const asks = asksUser(screen);
  if (alive) {
    if (!asks && !/invalid|error/i.test(stripAnsi(p.raw).slice(-300))) { p.proc.write("\x1b"); p.proc.write("/exit\r"); }
    const exited = !asks && (await Promise.race([p.proc.done.then(() => true), sleep(8000).then(() => false)]));
    if (!exited) { p.proc.kill(); await p.proc.done; }
  }
  const s = await probe("agy", p.scope, find("agy")!).catch(() => null);
  if (s?.loggedIn) finish(p, true);
  else finish(p, false, asks ? ASKS_YOU : failText(p, NOT_SAVED));
}

/** Đưa con trỏ tới mục kiểm tra lại rồi Enter đúng một lần; false khi không tới được mục đó. */
async function pressRetry(p: Pending): Promise<boolean> {
  let at = -1, sent = 0, again = false;
  for (const end = Date.now() + 15_000; Date.now() < end && checking(p); await sleep(TICK_MS)) {
    const c = accountCheck(screenOf(p.raw));
    if (!c || c.key === null) return false;
    const late = Date.now() - sent >= WAIT_MS;
    if (c.key === "\r") {
      // Đã gõ lại mũi tên thì phím trước có thể chỉ tới chậm: Enter ngay lúc này dễ rơi vào mục "Sign out" bên dưới.
      if (again && !late) continue;
      p.pastedAt = p.raw.length;
      p.proc.write("\r");
      return true;
    }
    if (c.cur === at && !late) continue;
    again ||= c.cur === at;
    at = c.cur;
    sent = Date.now();
    p.proc.write(c.key);
  }
  return false;
}

/** Người dùng báo đã xác minh tài khoản ở trang của Google: bảo CLI hỏi lại Google rồi đọc kết quả. */
export async function confirmAccount(cli: Cli, scope: string): Promise<LoginState> {
  const p = g.pending.get(key(cli, scope));
  if (!p || p.st.state !== "verify_account") throw new Error(LOGIN_GONE);
  update(p, { state: "verifying" });
  if (await pressRetry(p)) {
    // CLI có thể im lặng trong lúc hỏi Google. Màn hình cũ còn nguyên thì chưa phải câu trả lời, chờ thêm đã.
    const shown = () => screenOf(p.raw).join("\n"), before = shown();
    for (let t = 0; t < 12_000 && checking(p) && shown() === before; t += TICK_MS) await sleep(TICK_MS);
    await concludeAgy(p);
  } else finish(p, false, RECHECK_FAILED);
  return { ...p.st };
}

/** Dán mã trang đăng nhập trả về (claude, agy) rồi chờ CLI xác nhận. */
export async function submitCode(cli: Cli, scope: string, code: string): Promise<LoginState> {
  const p = g.pending.get(key(cli, scope));
  if (!p || p.st.state !== "open_url" || !p.st.needsCode) throw new Error(LOGIN_GONE);
  const c = code.trim();
  if (!c || c.length > 2048 || /[\x00-\x1f\x7f]/.test(c)) throw new Error("Mã không hợp lệ.");
  // Trạng thái đổi trong lúc chờ (đầu ra CLI, tiến trình thoát): đọc lại mỗi lần.
  const state = (): LoginState["state"] => p.st.state;
  update(p, { state: "verifying" });
  p.hide.push(c);
  p.pastedAt = p.raw.length;
  // Gõ mã rồi mới nhấn Enter (giao diện terminal coi chuỗi gõ liền là dán, Enter dính vào chuỗi dán có thể bị bỏ qua).
  p.proc.write(c);
  await new Promise((r) => setTimeout(r, 400));
  p.proc.write("\r");
  if (cli === "agy") await concludeAgy(p);
  else await waitFor(p, () => state() !== "verifying", 45_000);
  if (state() === "verifying") finish(p, false, "CLI không phản hồi sau khi dán mã. Bấm Đăng nhập để thử lại với link mới.");
  return { ...p.st };
}

/** Hủy lượt đăng nhập đang chờ; xong khi phiên cũ (nếu có) đã về chỗ. */
export async function cancelLogin(cli: Cli, scope: string) {
  const p = g.pending.get(key(cli, scope));
  if (p) {
    clearTimeout(p.timer);
    p.proc.kill();
    g.pending.delete(key(cli, scope));
    if (!over(p)) {
      giveBack(p);
      // Nơi đang chờ lượt này (đang lấy link, đang kiểm tra mã vừa dán) phải thôi ngay. Với agy, việc kiểm tra mã từng
      // chạy tiếp, đọc phiên cũ vừa được trả về chỗ rồi báo đăng nhập xong cho một lượt đã hủy.
      update(p, { state: "error", message: LOGIN_DROPPED });
    }
  }
  await g.restoring.get(key(cli, scope));
}

/** Đăng xuất: chạy lệnh đăng xuất của CLI (nếu có) rồi xóa hẳn thư mục cấu hình của tài khoản (kể cả token đã lưu). */
export async function logout(cli: Cli, scope: string) {
  await cancelLogin(cli, scope);
  if (cli === "claude") dropAccount(scopeDir(cli, scope));
  if (cli === "codex") dropCodexServer(scopeDir(cli, scope));
  const bin = find(cli), dir = scopeDir(cli, scope), env = engineEnv(cli, scope);
  // Thư mục chưa từng có (chưa đăng nhập lần nào): không có gì để đăng xuất bằng CLI, không tạo ra chỉ để xóa đi.
  if (bin && cli !== "agy" && fs.existsSync(dir)) await runCli(bin, cli === "claude" ? ["auth", "logout"] : ["logout"], { env, cwd: dir, timeoutMs: 20_000 }).catch(() => null);
  await removeDir(dir);
  if (cli === "claude") fs.rmSync(tokenFile(scope), { force: true });
  clearRelogin(cli, scope);
  fs.rmSync(marker(cli, scope), { force: true });
  forget(cli, scope);
}
