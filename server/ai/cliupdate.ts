// Tự cập nhật CLI của các gói (Claude Code, Codex, Antigravity, Grok) mỗi tuần, có lưới an toàn (chủ sở hữu bật / tắt ở Cài đặt → Providers):
// - Cài bản mới cạnh bản đang chạy, mỗi bản một thư mục: <engine home>/.local/versions/<cli>/<bản>-<mốc>/bin/<cli>. Bản đang chạy không bị đụng tới.
// - Kiểm tra bản mới trước khi dùng: `--version`, rồi lệnh xem đăng nhập (auth status / login status / models) bằng chính đăng nhập sẵn có của
//   quản trị viên. Không gửi tin chat nào nên không tốn hạn mức của gói. Bản cũ đang đăng nhập được mà bản mới không thì không dùng.
// - Đạt thì đổi lối vào <engine home>/.local/bin/<cli> thành liên kết tới bản mới (đổi tên một lần, lượt đang chạy vẫn chạy bản cũ tới hết).
//   Bản trước được giữ để trả lại tức thì; các bản cũ hơn thì xóa.
// - Theo dõi các lượt chat thật đầu tiên: chính CLI hỏng (chết, không phản hồi, chặn công cụ của Synchro) thì tự trả về
//   bản trước và tạm không cài lại đúng bản đó (BAD_MS). Mất đăng nhập, hạn mức, hãng từ chối nội dung, mạng: không
//   tính.
// - Thư mục đăng nhập của từng tài khoản (logins/, engine-tokens/) không bao giờ bị chép, chuyển hay xóa: chỉ lối vào của lệnh đổi.
// - Hãng ra model Claude mà bản Claude Code đang cài chưa biết (sổ model thấy ở khóa API): không chờ hết tuần, cập nhật
//   sớm trong vài phút, mỗi ngày thử lại tới khi CLI biết model đó. Bản phát hành chỉ cần đủ EARLY_COOLDOWN_MS; mọi
//   lưới an toàn khác giữ nguyên, và bản nào vẫn chưa biết model thì không đổi sang.
// - Kết quả vào Autopilot của quản trị viên. Tắt hẳn: SYNCHRO_CLI_AUTOUPDATE=0 (cả nút "Cập nhật ngay"), hoặc tắt "Cập
// nhật hằng tuần" ở Providers.
// - SYNCHRO_CLI_UPDATE_SOURCE=<thư mục> (chỉ máy giả lập / kiểm thử): lấy bản phát hành từ <thư mục>/<cli>/latest và <thư mục>/<cli>/<bản>/ thay vì npm
//   và script cài của hãng.
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR, db, getSetting, getUser, isAdmin, isOwner, setSetting, type UserRow } from "../authstore";
import { agySignedOut, engineEnvReady, forget, scopeDir } from "./cli_auth";
import { retireAll } from "./cli_pool";
import { retireCodexServers } from "./codex_server";
import { AGY_INSTALLER, basePath, binDir, CLIS, type Cli, engineHome, GROK_INSTALLER, NPM_PKG, runCli, stripAnsi } from "./cli_runtime";
import { notCliFault, redact } from "./errors";
import { agyOwnTool } from "../stall";
import { parseId, versionCmp } from "../../shared/modelrules";
import { CLAUDE_LINES, claudeIdsOf, claudeName, type ClaudeIds } from "./climodels";
import { isDraining } from "../drain";

export const CLI_NAME: Record<Cli, string> = { claude: "Claude Code", codex: "Codex", agy: "Antigravity", grok: "Grok CLI" };
const KEY = "cli_update";
const WEEK = 7 * 86_400_000;
const every = () => Number(process.env.SYNCHRO_CLI_UPDATE_EVERY_MS) || WEEK;
/** Tắt bằng biến môi trường: không hẹn giờ, nút "Cập nhật ngay" cũng không chạy. */
export const envOff = () => process.env.SYNCHRO_CLI_AUTOUPDATE === "0";

export type Outcome = "updated" | "same" | "failed" | "smoke_failed" | "skipped" | "rolled_back" | "not_installed";
export type CliResult = { cli: Cli; outcome: Outcome; from: string | null; to: string | null; detail: string; at: number };
type Rel = { target: string; version: string | null; at: number };
type Probation = { since: number; ok: number; fail: number; errors: string[] };
// bad: các bản bị chặn (chỉ số phiên bản: tiến trình bản cũ và giao diện đọc trường này). badInfo: ngày và
// lý do của từng bản.
type CliState = { active: Rel | null; prev: Rel | null; probation: Probation | null; bad: string[];
  badInfo?: Record<string, { at: number; why: string }>; last: CliResult | null };
/**
 * Lần cập nhật Claude Code sớm đang chờ. want: model CLI chưa biết; at: lần chạy tới; tried: bản đã cài thử mà vẫn
 * chưa biết model nào trong want (không tải lại); told: lỗi đã báo quản trị viên (mỗi ngày thử lại, không báo lại y
 * như vậy); last: lần thử gần nhất, để chỉ thử lại sớm khi có bản vừa đủ tuổi sau lần đó.
 */
type Early = { want: string[]; at: number; last?: number; tried?: string; told?: string };
type State = {
  on: boolean; lastRun: number | null; nextAt: number | null; running: boolean; clis: Partial<Record<Cli, CliState>>;
  early: Early | null;
};

// ---------------------------------------------------------------- trạng thái (một bản trong bộ nhớ, ghi xuống settings mỗi khi đổi)
const g = globalThis as { __synchroCliUpdate?: { st: State | null; job: Promise<CliResult[]> | null; timer: NodeJS.Timeout | null } };
const mem = (g.__synchroCliUpdate ??= { st: null, job: null, timer: null });
function state(): State {
  if (!mem.st) {
    let j: Partial<State> = {};
    try { j = JSON.parse(getSetting(KEY, "{}")) as Partial<State>; } catch (e) {
      console.warn("[cli-update] trạng thái đã lưu không đọc được, dùng mặc định:", (e as Error).message);
    }
    mem.st = { on: j.on !== false, lastRun: j.lastRun ?? null, nextAt: j.nextAt ?? null, running: false,
      clis: j.clis ?? {}, early: j.early ?? null };
    healBad(mem.st);
  }
  return mem.st;
}
// Một bản chỉ bị chặn tạm thời: lỗi có thể do máy chủ hay hãng lúc đó, và chặn mãi thì CLI kẹt ở bản cũ.
const BAD_MS = 14 * 86_400_000;
/**
 * Các bản còn bị chặn: còn hạn và lý do là lỗi của chính CLI. Dấu không có lý do là của bản Synchro trước, khi
 * đăng nhập bị thu hồi của một thành viên cũng bị tính là lỗi của bản CLI (Codex bị chặn oan ba bản, kẹt ở 0.169.0):
 * không tin được.
 */
const liveBad = (c: CliState | undefined, now = Date.now()) => (c?.bad ?? []).filter((v) => {
  const i = c?.badInfo?.[v];
  return !!i && now - i.at < BAD_MS && !notCliFault(i.why);
});
/** Gỡ các dấu chặn không còn giá trị khi khởi động; có gỡ thì thử cập nhật ngay đêm tới, không chờ hết chu kỳ tuần. */
function healBad(s: State) {
  let freed = false;
  for (const cli of CLIS) {
    const c = s.clis[cli];
    if (!c?.bad?.length) continue;
    const keep = liveBad(c), drop = c.bad.filter((v) => !keep.includes(v));
    if (!drop.length) continue;
    setBad(c, keep);
    freed = true;
    console.log(`[cli-update] ${cli}: bỏ dấu chặn của ${drop.join(", ")} (quá hạn, hoặc không phải lỗi của CLI)`);
  }
  if (!freed) return;
  if (s.on && s.nextAt) s.nextAt = Math.min(s.nextAt, nextSlot(Date.now()));
  save();
}
/**
 * Một lượt thật vừa bị từ chối vì CLI đang cài quá cũ so với model: cập nhật ngay đêm tới, không chờ hết chu kỳ tuần.
 * Bản mới chưa đủ tuổi (COOLDOWN_MS) thì lượt bị từ chối kế tiếp lại hẹn đêm sau.
 */
export function cliBehind(cli: Cli) {
  const s = state(), at = nextSlot(Date.now());
  if (!s.on || !s.nextAt || s.nextAt <= at) return;
  s.nextAt = at;
  save();
  console.log(`[cli-update] ${cli}: model cần bản CLI mới hơn, cập nhật đêm tới`);
}
function setBad(c: CliState, list: string[]) {
  c.bad = list;
  c.badInfo = Object.fromEntries(list.flatMap((v) => (c.badInfo?.[v] ? [[v, c.badInfo[v]]] : [])));
}
const save = () => { const s = state(); setSetting(KEY, JSON.stringify({ ...s, running: false })); };
const isBad = (c: CliState | undefined, v: string | null | undefined) => {
  const n = versionNum(v);
  return !!n && liveBad(c).includes(n);
};
const cliState = (cli: Cli): CliState => (state().clis[cli] ??= { active: null, prev: null, probation: null, bad: [], last: null });
/** Bật cập nhật hằng tuần (mặc định bật; tắt ở Providers hoặc SYNCHRO_CLI_AUTOUPDATE=0). */
export const autoOn = () => !envOff() && state().on;

// ---------------------------------------------------------------- tệp trong nhà engine (ghi bằng user của engine khi có)
const versionsDir = (cli: Cli) => path.join(engineHome(), ".local", "versions", cli);
const entry = (cli: Cli) => path.join(binDir(), cli);
const env = () => ({ HOME: engineHome(), PATH: basePath(), LANG: process.env.LANG || "C.UTF-8" });
async function sh(script: string, args: string[], ms = 120_000) {
  const r = await runCli("/bin/sh", ["-c", script, "sh", ...args], { env: env(), timeoutMs: ms });
  return { ok: r.code === 0, out: stripAnsi(`${r.stdout}${r.stderr}`).trim() };
}
const inEngine = (p: string) => { const home = path.resolve(engineHome()); return path.resolve(p).startsWith(home + path.sep); };
/** Lối vào hiện tại: đích của liên kết (như readlink), hay chính tệp (bản cài cũ của agy là tệp thật). null: chưa cài. */
function currentTarget(cli: Cli): { kind: "link" | "file"; target: string } | null {
  try {
    const st = fs.lstatSync(entry(cli));
    return st.isSymbolicLink() ? { kind: "link", target: fs.readlinkSync(entry(cli)) } : { kind: "file", target: entry(cli) };
  } catch { return null; }
}
/** Đường dẫn thật của một đích liên kết (đích tương đối tính từ thư mục bin). */
const resolveTarget = (t: string) => (path.isAbsolute(t) ? t : path.resolve(binDir(), t));
/** Thư mục phiên bản chứa một đích (để biết bản nào còn dùng khi dọn). */
const versionRoot = (cli: Cli, t: string) => { const rel = path.relative(versionsDir(cli), resolveTarget(t)); return rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? path.join(versionsDir(cli), rel.split(path.sep)[0]) : null; };

// ---------------------------------------------------------------- phiên bản
export const versionNum = (s: string | null | undefined) => /\d+(?:\.\d+)+(?:[-+][\w.]+)?/.exec(s ?? "")?.[0] ?? null;
async function versionOf(bin: string): Promise<{ ok: boolean; line: string; num: string | null }> {
  const r = await runCli(bin, ["--version"], { env: env(), timeoutMs: 30_000 }).catch((e) => ({ code: 1, stdout: "", stderr: String((e as Error).message) }));
  const line = stripAnsi(r.stdout).split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return { ok: r.code === 0 && !!line, line: line || stripAnsi(r.stderr).trim().slice(0, 200), num: versionNum(line) };
}
// Khóa theo chính lối vào trên đĩa (đích liên kết + inode + thời điểm sửa của tệp thật): đổi bản (cập nhật, trả về) ở bất kỳ đâu (route khác,
// tiến trình xanh/lam khác) là khóa đổi, nên không bao giờ hiện bản cũ còn nhớ. Bộ nhớ trong một tiến trình chỉ để khỏi chạy --version mỗi lần xem.
const liveVersions = new Map<Cli, { at: number; key: string; v: string | null }>();
function entryKey(cli: Cli): string {
  const cur = currentTarget(cli);
  if (!cur) return "";
  try { const st = fs.statSync(entry(cli)); return `${cur.kind}:${cur.target}:${st.ino}:${st.mtimeMs}:${st.size}`; } catch { return `${cur.kind}:${cur.target}`; }
}
/** Bản đang chạy (đọc bằng --version, nhớ 5 phút khi lối vào không đổi). */
export async function liveVersion(cli: Cli, fresh = false): Promise<string | null> {
  const key = entryKey(cli), hit = liveVersions.get(cli);
  if (!fresh && hit && hit.key === key && Date.now() - hit.at < 5 * 60_000) return hit.v;
  const v = key ? (await versionOf(entry(cli))).line || null : null;
  // Lối vào đổi trong lúc đang đọc: đọc lại, không nhớ kết quả của bản cũ.
  if (entryKey(cli) !== key) return liveVersion(cli, true);
  liveVersions.set(cli, { at: Date.now(), key, v });
  return v;
}

/** Bản Claude Code đang cài và các mã model nó biết. ids null: chưa đọc được tệp chạy, không suy đoán. */
export async function claudeCli(): Promise<{ ver: string | null; ids: ClaudeIds | null }> {
  const ver = versionNum(await liveVersion("claude"));
  if (!ver) return { ver, ids: null };
  try { return { ver, ids: await claudeIdsOf(fs.realpathSync(entry("claude")), ver) }; } catch (e) {
    console.warn("[cli-update] lối vào của Claude Code không mở được:", (e as Error).message);
    return { ver, ids: null };
  }
}

// ---------------------------------------------------------------- nguồn bản mới
const SOURCE = () => process.env.SYNCHRO_CLI_UPDATE_SOURCE || "";
type NpmView = { time?: Record<string, string>; "dist-tags"?: { latest?: string } };
async function npmView(pkg: string) {
  const npm = path.join(path.dirname(process.execPath), "npm");
  const r = await runCli(fs.existsSync(npm) ? npm : "npm",
    ["view", pkg, "time", "dist-tags", "--json", `--registry=${REGISTRY()}`], { env: env(), timeoutMs: 60_000 });
  let j: NpmView = {};
  // Không phải JSON (lỗi mạng, npm hỏng): nơi gọi thấy danh sách rỗng và tự báo bằng mã thoát, chữ lỗi của npm.
  try { j = JSON.parse(r.stdout); } catch { /* j giữ rỗng */ }
  return { r, j };
}
/** Bản mới nhất mà không phải cài (npm view, hoặc tệp latest của nguồn thử nghiệm). null: phải cài thử mới biết (agy, grok). */
async function latestKnown(cli: Cli, cooldown = COOLDOWN_MS()): Promise<{ v: string | null; error?: string }> {
  if (SOURCE()) {
    try { return { v: fs.readFileSync(path.join(SOURCE(), cli, "latest"), "utf8").trim() || null }; } catch { return { v: null, error: "Nguồn thử nghiệm không có bản phát hành." }; }
  }
  const pkg = NPM_PKG[cli];
  if (!pkg) return { v: null };
  const { r, j } = await npmView(pkg);
  const v = r.code === 0 ? pickRelease(j.time ?? {}, j["dist-tags"]?.latest, Date.now(), cooldown) : null;
  if (v) return { v };
  if (r.code === 0 && versionNum(j["dist-tags"]?.latest)) {
    const h = Math.round(cooldown / 3_600_000);
    return { v: null, error: `npm ${pkg}: chưa có bản nào phát hành đủ ${h} giờ; chờ lần sau.` };
  }
  return { v: null, error: `npm view ${pkg}: ${redact(stripAnsi(r.stderr || r.stdout)).slice(0, 200) || "không đọc được bản mới nhất"}` };
}
// Kho npm chính thức ghi rõ (không theo .npmrc trong nhà engine). Chỉ nhận bản đã phát hành đủ lâu: bản bị chiếm quyền phát hành thường bị gỡ trong vài giờ / ngày,
// cài ngay khi vừa ra thì máy chủ chạy nó cả tuần với đăng nhập gói của mọi người.
const REGISTRY = () => process.env.SYNCHRO_NPM_REGISTRY || "https://registry.npmjs.org/";
const COOLDOWN_MS = () => (Number(process.env.SYNCHRO_CLI_UPDATE_COOLDOWN_H) || 72) * 3_600_000;
// Riêng lần cập nhật sớm vì model mới: 24 giờ. Gói bị chiếm quyền thường bị phát hiện và gỡ trong ngày đầu, còn chờ đủ
// 72 giờ thì gói Claude của mọi người chạy model cũ thêm hai ngày sau khi hãng đã ra model mới.
export const EARLY_COOLDOWN_MS = 24 * 3_600_000;
const earlyCooldown = () => Math.min(COOLDOWN_MS(), EARLY_COOLDOWN_MS);
const semver = (v: string) => v.split(".").map(Number);
const newer = (a: string, b: string) => { const x = semver(a), y = semver(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
/** Bản chính thức (x.y.z, không -beta…) mới nhất đã phát hành đủ COOLDOWN_MS và không mới hơn thẻ latest; time: trường "time" của npm view. */
export function pickRelease(time: Record<string, string>, latest: string | undefined, now = Date.now(), cooldown = COOLDOWN_MS()): string | null {
  let best: string | null = null;
  for (const [v, t] of Object.entries(time)) {
    if (!/^\d+\.\d+\.\d+$/.test(v) || !(Date.parse(t) <= now - cooldown)) continue;
    if (latest && /^\d+\.\d+\.\d+$/.test(latest) && newer(v, latest)) continue;
    if (!best || newer(v, best)) best = v;
  }
  return best;
}
/** Mốc sớm nhất sau `since` mà một bản mới hơn `than` (không vượt thẻ latest) phát hành đủ cooldown. */
export function nextRipe(
  time: Record<string, string>, latest: string | undefined, than: string | null, since: number, cooldown: number,
): number | null {
  let best: number | null = null;
  for (const [v, t] of Object.entries(time)) {
    const at = Date.parse(t) + cooldown;
    if (!RELEASE.test(v) || !(at > since) || (than && RELEASE.test(than) && !newer(v, than))) continue;
    if (latest && RELEASE.test(latest) && newer(v, latest)) continue;
    if (best === null || at < best) best = at;
  }
  return best;
}
const RELEASE = /^\d+\.\d+\.\d+$/;
/** Cài một bản vào thư mục riêng; trả đường dẫn lệnh trong thư mục đó. */
async function installTo(cli: Cli, dir: string, want: string | null): Promise<{ bin: string | null; output: string }> {
  const bin = path.join(dir, "bin", cli);
  const mk = await sh('umask 022; mkdir -p "$1/bin"', [dir]);
  if (!mk.ok) return { bin: null, output: mk.out };
  let out = "";
  if (SOURCE()) {
    const src = path.join(SOURCE(), cli, want ?? "");
    if (!want || !fs.existsSync(src)) return { bin: null, output: "Nguồn thử nghiệm không có bản này." };
    const r = await sh('cp -R "$1"/. "$2/bin/" && chmod 755 "$2/bin/$3"', [src, dir, cli]);
    out = r.out;
  } else if (cli === "claude" || cli === "codex") {
    const npm = path.join(path.dirname(process.execPath), "npm");
    // Codex không cần script cài (tệp chạy nằm trong gói theo nền tảng) nên không chạy script nào của gói; Claude Code cần postinstall để đặt tệp chạy gốc.
    const r = await runCli(fs.existsSync(npm) ? npm : "npm", ["install", "-g", "--prefix", dir, "--no-audit", "--no-fund", `--registry=${REGISTRY()}`, ...(cli === "codex" ? ["--ignore-scripts"] : []), `${NPM_PKG[cli]}@${want ?? "latest"}`], { env: env(), timeoutMs: 10 * 60_000 });
    out = `${r.stdout}${r.stderr}`;
  } else {
    const res = await fetch(cli === "agy" ? AGY_INSTALLER : GROK_INSTALLER, { signal: AbortSignal.timeout(60_000) }).catch((e) => ({ ok: false, status: String((e as Error).message) }) as const);
    if (!res.ok) return { bin: null, output: `Không tải được script cài (${"status" in res ? res.status : ""}).` };
    const script = await (res as Response).text();
    // agy: --dir là nơi đặt lệnh. grok: bản build tải về $HOME/.grok/downloads nên HOME trỏ vào thư mục của bản này (không đè bản đang chạy),
    // GROK_BIN_DIR là nơi đặt liên kết lệnh grok.
    const r = cli === "agy"
      ? await runCli("/bin/bash", ["-s", "--", "--dir", path.join(dir, "bin")], { env: env(), stdin: script, timeoutMs: 10 * 60_000 })
      : await runCli("/bin/bash", ["-s", "--"], { env: { ...env(), HOME: path.join(dir, "home"), PATH: [path.join(dir, "bin"), path.dirname(process.execPath), "/usr/bin", "/bin"].join(":"), GROK_BIN_DIR: path.join(dir, "bin"), GROK_DISABLE_AUTOUPDATER: "1" }, stdin: script, timeoutMs: 10 * 60_000 });
    out = `${r.stdout}${r.stderr}`;
  }
  // User của Synchro phải đi qua được để kiểm tra phiên bản và tìm lệnh (như thư mục .local/bin).
  await sh('chmod -R go+rX "$1" 2>/dev/null; true', [dir]);
  try { fs.accessSync(bin, fs.constants.X_OK); if (!inEngine(fs.realpathSync(bin))) return { bin: null, output: "Lệnh cài xong nằm ngoài thư mục engine." }; }
  catch { return { bin: null, output: redact(stripAnsi(out)).slice(-1500) || "Cài xong nhưng không thấy lệnh." }; }
  return { bin, output: out };
}

// ---------------------------------------------------------------- kiểm tra bản mới bằng đăng nhập sẵn có
/** Tài khoản quản trị đã đăng nhập gói này (chủ sở hữu trước): kiểm tra bằng chính đăng nhập đó. */
function checkScope(cli: Cli): UserRow | null {
  let names: string[] = [];
  try { names = fs.readdirSync(path.join(DATA_DIR, "engine-tokens")); } catch {}
  const users = names.map((n) => new RegExp(`^${cli}-([A-Za-z0-9_-]+)\\.login$`).exec(n)?.[1]).filter((x): x is string => !!x).map((id) => getUser(id)).filter((u): u is UserRow => !!u && isAdmin(u));
  return users.find(isOwner) ?? users[0] ?? null;
}
type Login = { sane: boolean; loggedIn: boolean; detail: string };
async function loginCheck(cli: Cli, bin: string, u: UserRow): Promise<Login> {
  const e = await engineEnvReady(cli, u.id), cwd = scopeDir(cli, u.id);
  const args = cli === "claude" ? ["auth", "status"] : cli === "codex" ? ["login", "status"] : ["models"];
  const r = await runCli(bin, args, { env: e, cwd, timeoutMs: 45_000 }).catch((x) => ({ code: 1, stdout: "", stderr: String((x as Error).message) }));
  const out = stripAnsi(`${r.stdout}\n${r.stderr}`), detail = redact(out.trim()).slice(0, 300);
  if (cli === "claude") {
    try { const j = JSON.parse(r.stdout) as { loggedIn?: boolean }; return { sane: typeof j === "object" && j !== null && "loggedIn" in j, loggedIn: !!j.loggedIn, detail }; }
    catch { return { sane: false, loggedIn: false, detail }; }
  }
  if (cli === "codex") return { sane: /logged in/i.test(out), loggedIn: r.code === 0 && /logged in/i.test(out) && !/not logged in/i.test(out), detail };
  if (cli === "grok") return { sane: /logged in|not authenticated|log in|sign in/i.test(out), loggedIn: /You are logged in with/i.test(out) && !/not authenticated/i.test(out), detail };
  const signIn = agySignedOut(out);
  return { sane: r.code === 0 || signIn, loggedIn: r.code === 0 && !signIn, detail };
}
/** Đạt khi: --version chạy, lệnh xem đăng nhập trả lời bình thường, và tài khoản đang đăng nhập được bằng bản cũ thì bản mới cũng vậy. */
async function smoke(cli: Cli, bin: string): Promise<{ ok: boolean; version: string | null; detail: string }> {
  const v = await versionOf(bin);
  if (!v.ok) return { ok: false, version: null, detail: `--version lỗi: ${redact(v.line).slice(0, 200)}` };
  const u = checkScope(cli);
  if (!u) return { ok: true, version: v.line, detail: "Chưa quản trị viên nào đăng nhập gói này: chỉ kiểm tra được --version." };
  // Lần lượt, không song song: hai bản cùng đọc một thư mục đăng nhập một lúc thì có thể giẫm lên nhau.
  const now = currentTarget(cli) ? await loginCheck(cli, entry(cli), u) : null;
  const next = await loginCheck(cli, bin, u);
  if (!next.sane) return { ok: false, version: v.line, detail: `Bản mới không trả lời được lệnh xem đăng nhập: ${next.detail || "không có đầu ra"}` };
  if (now?.loggedIn && !next.loggedIn) return { ok: false, version: v.line, detail: `Bản mới không đọc được đăng nhập sẵn có của quản trị viên: ${next.detail}` };
  return { ok: true, version: v.line, detail: next.loggedIn ? "Đăng nhập sẵn có của quản trị viên vẫn dùng được."
    : "Tài khoản kiểm tra chưa đăng nhập: đã kiểm tra lệnh chạy được." };
}

// ---------------------------------------------------------------- đổi bản, trả lại, dọn
/** Đổi lối vào sang đích mới bằng một lần đổi tên. Lối vào cũ là tệp thật (bản cài cũ của agy, CLI giả lập): giữ nó cạnh đó làm bản trước. */
async function point(cli: Cli, target: string): Promise<{ ok: boolean; prev: string | null; out: string }> {
  const cur = currentTarget(cli);
  let prev = cur?.kind === "link" ? cur.target : null;
  if (cur?.kind === "file") {
    const keep = `${entry(cli)}.synchro-prev`;
    const r = await sh('mv -f "$1" "$2"', [entry(cli), keep]);
    if (!r.ok) return { ok: false, prev: null, out: r.out };
    prev = keep;
  }
  const r = await sh('ln -sfn "$1" "$2.synchro-new" && mv -f "$2.synchro-new" "$2"', [target, entry(cli)]);
  if (!r.ok && cur?.kind === "file" && prev) await sh('[ -e "$2" ] || mv -f "$1" "$2"', [prev, entry(cli)]);
  return { ok: r.ok, prev, out: r.out };
}
/** Xóa các bản cài cũ trong versions/<cli> không còn là bản đang chạy hay bản trước. Không bao giờ đụng ngoài thư mục đó. */
async function prune(cli: Cli) {
  const s = cliState(cli), keep = new Set([s.active?.target, s.prev?.target].filter((x): x is string => !!x).map((t) => versionRoot(cli, t)).filter(Boolean));
  let names: string[] = [];
  try { names = fs.readdirSync(versionsDir(cli)); } catch { return; }
  for (const n of names) {
    const d = path.join(versionsDir(cli), n);
    if (!keep.has(d) && inEngine(d)) await sh('rm -rf -- "$1"', [d]);
  }
  // Bản cài cũ để cạnh lối vào (.synchro-prev) mà không còn là bản trước: xóa.
  const old = `${entry(cli)}.synchro-prev`;
  if (s.prev?.target !== old && s.active?.target !== old && fs.existsSync(old)) await sh('rm -f -- "$1"', [old]);
}
/** Bản đổi lối vào: báo các phần khác (trạng thái đăng nhập, danh sách model của gói, tiến trình Claude Code dựng sẵn) đọc lại từ bản mới. */
async function afterSwitch(cli: Cli) {
  liveVersions.delete(cli);
  forget(cli);
  retireAll();
  retireCodexServers();
  try { (await import("./subs")).forgetAllSubModels(cli); } catch (e) {
    console.warn(`[cli-update] ${cli}: chưa bỏ được danh sách model đã nhớ (tự hết hạn sau 10 phút):`,
      (e as Error).message);
  }
}

/** Trả về bản trước (tự động khi lượt thật đầu tiên lỗi, hoặc chủ sở hữu bấm). */
export async function rollback(cli: Cli, why: string, by: "auto" | "owner" = "auto"): Promise<CliResult> {
  const s = cliState(cli), at = Date.now();
  if (!s.prev) return { cli, outcome: "failed", from: null, to: null, detail: "Không có bản trước để trả lại.", at };
  if (!fs.existsSync(resolveTarget(s.prev.target))) return { cli, outcome: "failed", from: null, to: null, detail: "Bản trước không còn trên máy.", at };
  if (isBad(s, s.prev.version)) return { cli, outcome: "failed", from: null, to: null, detail: "Bản trước đã bị trả lại vì lỗi.", at };
  const from = s.active?.version ?? null, to = s.prev.version;
  const r = await point(cli, s.prev.target);
  if (!r.ok) return { cli, outcome: "failed", from, to, detail: `Không trả lại được: ${r.out.slice(0, 200)}`, at };
  const bad = versionNum(from);
  const res: CliResult = { cli, outcome: "rolled_back", from, to, detail: why, at };
  // Bản bị trả lại không được cài lại trong BAD_MS (chờ bản mới hơn); bản đó vẫn là "bản trước" để chuyển lại nếu cần.
  const [was, back] = [s.active, s.prev];
  if (bad) s.badInfo = { ...s.badInfo, [bad]: { at, why: redact(why).slice(0, 400) } };
  setBad(s, [...new Set([...(bad ? [bad] : []), ...liveBad(s)])].slice(0, 20));
  s.active = back; s.prev = was; s.probation = null; s.last = res;
  save();
  await afterSwitch(cli);
  console.log(`[cli-update] ${cli}: trả về ${to ?? "?"} (${by}): ${why}`);
  await notify([res], by === "auto" ? "auto" : "owner");
  return res;
}

// ---------------------------------------------------------------- theo dõi lượt thật đầu tiên sau khi đổi bản
const PROBATION_MAX = 5, PROBATION_MS = 3 * 86_400_000;
/**
 * Kết quả một lượt chat thật bằng CLI này (subs.ts gọi sau mỗi lượt). Chỉ tính trong thời gian thử bản mới.
 * auth: lượt lỗi vì đăng nhập gói không còn hợp lệ. Đăng nhập hết hạn hay bị thu hồi, hết hạn mức, hãng từ chối
 * nội dung, mạng hỏng là chuyện của tài khoản, của hãng hay của máy chủ: bản cũ cũng gặp y như vậy nên không bao giờ
 * tính cho bản mới.
 * Bản mới không đọc được đăng nhập sẵn có đã bị chặn từ bước kiểm tra trước khi đổi (smoke).
 */
export function noteCliOutcome(cli: Cli, ok: boolean, detail = "", o: { uid?: string; auth?: boolean } = {}) {
  const p = state().clis[cli]?.probation;
  if (!p) return;
  if (Date.now() - p.since > PROBATION_MS) { cliState(cli).probation = null; save(); return; }
  if (!ok && (o.auth || notCliFault(detail))) return;
  if (ok) p.ok++; else { p.fail++; if (detail) p.errors = [...p.errors, redact(detail).slice(0, 200)].slice(-3); }
  // Hai lượt đầu đều lỗi, hoặc lỗi nhiều hơn chạy được sau 3 lượt: bản mới hỏng với lượt thật.
  if ((p.fail >= 2 && p.ok === 0) || (p.fail >= 3 && p.fail > p.ok)) {
    void rollback(cli, `Các lượt chat đầu tiên với bản mới bị lỗi (${p.fail} lỗi, ${p.ok} chạy được)${p.errors.length ? `: ${p.errors[p.errors.length - 1]}` : ""}.`).catch((e) => console.error("[cli-update]", e));
    return;
  }
  if (p.ok + p.fail >= PROBATION_MAX) cliState(cli).probation = null;
  save();
}
/**
 * Phân loại kết quả của subTurn: lỗi do chính CLI (chết, không phản hồi) thì tính; mất đăng nhập, hết hạn mức, bị giới
 * hạn tốc độ, hãng từ chối nội dung, mạng, người dùng dừng thì không.
 * tooled: lượt có cầu nối công cụ của Synchro. Việc phụ không công cụ (đặt tên, bộ não) chạy được cả khi bản mới
 * chặn mọi công cụ: agy 1.5.22 từng qua thời gian thử nhờ hàng chục lượt như vậy trong khi mọi lượt chat có công cụ
 * đều hỏng, nên lượt thành công của chúng không tính. Lỗi của chúng (CLI chết, treo) vẫn tính: đó vẫn là dấu hiệu bản
 * mới hỏng. Lượt "chạy được" mà CLI chặn chính công cụ của Synchro (denied) là lỗi của bản CLI.
 */
export function classifyTurn(r: { status: number; json: Record<string, unknown> }, o: { tooled?: boolean } = {}):
  boolean | null {
  const denied = Array.isArray(r.json.denied) ? (r.json.denied as unknown[]).map(String) : [];
  if (r.status === 200 && denied.some(agyOwnTool)) return false;
  if (r.status === 200) return r.json.cancelled || o.tooled === false ? null : true;
  if (r.status === 502) return notCliFault(String(r.json.detail ?? r.json.error ?? "")) ? null : false;
  if (r.status === 503 && (r.json.stalled || /chưa được cài/.test(String(r.json.error ?? "")))) return false;
  return null;
}

// ---------------------------------------------------------------- một lần cập nhật
async function updateOne(cli: Cli, early: Early | null = null): Promise<CliResult> {
  const at = Date.now(), s = cliState(cli), cur = currentTarget(cli), before = early?.last ?? 0;
  if (early) { early.last = at; save(); }
  if (!cur) return { cli, outcome: "not_installed", from: null, to: null, detail: "CLI chưa được cài trên máy chủ (cài ở Providers trước).", at };
  const fromLine = await liveVersion(cli, true), from = versionNum(fromLine);
  const latest = await latestKnown(cli, early ? earlyCooldown() : COOLDOWN_MS());
  // Kho npm không trả lời thì chưa thử bản nào: bản vừa đủ tuổi vẫn được tính ở lần xem sau (sooner).
  if (early && latest.error && !latest.v) early.last = before;
  if (latest.error && !latest.v) return { cli, outcome: SOURCE() ? "skipped" : "failed", from: fromLine, to: null, detail: latest.error, at };
  const want = latest.v;
  if (want && from && versionNum(want) === from) return { cli, outcome: "same", from: fromLine, to: fromLine, detail: "Đã là bản mới nhất.", at };
  // Bản đủ lâu mới nhất cũ hơn bản đang chạy (bản đang chạy cài tay ở Providers khi vừa ra): không bao giờ hạ cấp.
  if (want && from && /^\d+\.\d+\.\d+$/.test(want) && /^\d+\.\d+\.\d+$/.test(from) && !newer(want, from)) return { cli, outcome: "same", from: fromLine, to: fromLine, detail: "Đã là bản mới nhất.", at };
  const waiting = "Bản này đã bị trả lại trước đây vì lỗi; chờ bản sau.";
  if (want && isBad(s, want)) return { cli, outcome: "skipped", from: fromLine, to: want, detail: waiting, at };
  const notYet = `Bản này chưa có ${(early?.want ?? []).map(claudeName).join(", ")}; chờ bản sau.`;
  if (early?.tried && early.tried === versionNum(want)) {
    return { cli, outcome: "skipped", from: fromLine, to: want, detail: notYet, at };
  }
  const dir = path.join(versionsDir(cli), `${(want ?? "latest").replace(/[^\w.-]/g, "_")}-${at.toString(36)}`);
  const drop = () => sh('rm -rf -- "$1"', [dir]);
  const ins = await installTo(cli, dir, want);
  if (!ins.bin) { await drop(); return { cli, outcome: "failed", from: fromLine, to: want, detail: `Không cài được: ${redact(stripAnsi(ins.output)).slice(-300)}`, at }; }
  const sm = await smoke(cli, ins.bin);
  const toNum = versionNum(sm.version);
  if (sm.ok && toNum && from && toNum === from) { await drop(); return { cli, outcome: "same", from: fromLine, to: sm.version, detail: "Đã là bản mới nhất.", at }; }
  if (sm.ok && isBad(s, toNum)) {
    await drop();
    return { cli, outcome: "skipped", from: fromLine, to: sm.version, detail: waiting, at };
  }
  if (!sm.ok) { await drop(); return { cli, outcome: "smoke_failed", from: fromLine, to: sm.version ?? want, detail: `${sm.detail.replace(/[\s.]*$/, ".")} Vẫn dùng bản đang chạy.`, at }; }
  if (early && toNum) {
    const ids = await claudeIdsOf(fs.realpathSync(ins.bin), toNum);
    if (!ids || unknownTo(ids, early.want).length === early.want.length) {
      await drop();
      early.tried = toNum;
      return { cli, outcome: "skipped", from: fromLine, to: sm.version, detail: notYet, at };
    }
  }
  const p = await point(cli, ins.bin);
  if (!p.ok) { await drop(); return { cli, outcome: "failed", from: fromLine, to: sm.version, detail: `Không đổi được sang bản mới: ${p.out.slice(0, 200)}`, at }; }
  const st = cliState(cli);
  st.prev = { target: p.prev ?? st.active?.target ?? "", version: fromLine, at: st.active?.at ?? at };
  st.active = { target: ins.bin, version: sm.version, at };
  st.probation = { since: at, ok: 0, fail: 0, errors: [] };
  if (!st.prev.target) st.prev = null;
  save();
  await afterSwitch(cli);
  await prune(cli);
  return { cli, outcome: "updated", from: fromLine, to: sm.version, detail: sm.detail, at };
}

/** Cập nhật mọi CLI đã cài (lần lượt từng cái). Đang chạy thì trả về lần đang chạy. */
export function runUpdate(reason: "timer" | "owner" | "early", only?: Cli): Promise<CliResult[]> {
  if (mem.job) return mem.job;
  const s = state(), early = reason === "early" ? s.early : null;
  s.running = true;
  // Hẹn lần sau trước khi chạy: máy chủ khởi động lại giữa chừng thì cũng không thử lại liên tục.
  if (early) { early.at = Date.now() + EARLY_RETRY_MS; save(); }
  mem.job = (async () => {
    const out: CliResult[] = [];
    for (const cli of only ? [only] : CLIS) {
      let r: CliResult;
      try { r = await updateOne(cli, early); } catch (e) {
        const detail = redact(String((e as Error).message)).slice(0, 300);
        r = { cli, outcome: "failed", from: null, to: null, detail, at: Date.now() };
      }
      // Lần sớm không đổi được gì thì giữ kết quả lần hằng tuần ở Cài đặt.
      if (!early || r.outcome === "updated") cliState(cli).last = r;
      out.push(r);
      console.log(`[cli-update] ${cli}: ${r.outcome} ${r.from ?? "?"} → ${r.to ?? "?"} ${r.outcome === "same" ? "" : r.detail}`.trim());
    }
    if (!early) {
      s.lastRun = Date.now();
      s.nextAt = nextSlot(s.lastRun + every());
    }
    const tell = !early || earlyWorth(early, out[0]);
    if (early && out[0]?.outcome !== "updated") await sooner(early);
    save();
    if (tell) await notify(out, reason, early?.want);
    // Bản mới có thể đọc được model mới của gói: sổ model (server/modelreg.ts) dò lại ngay.
    if (out.some((r) => r.outcome === "updated")) void import("../modelreg").then((m) => m.discoverModels("timer")).catch((e) => console.error("[cli-update] sổ model:", e));
    return out;
  })().finally(() => { s.running = false; mem.job = null; });
  return mem.job;
}

// ---------------------------------------------------------------- cập nhật sớm vì model Claude mới
const EARLY_DELAY_MS = 5 * 60_000, EARLY_RETRY_MS = 86_400_000;
/** Model mới hơn mọi model cùng dòng mà bản CLI biết. Dòng không đọc được trong CLI thì không kết luận. */
export function unknownTo(ids: ClaudeIds, models: string[]): string[] {
  const ver = (id: string) => parseId(id).version;
  return CLAUDE_LINES.flatMap((line) => {
    const newest = models.filter((id) => id.startsWith(`claude-${line}-`) && !parseId(id).preview)
      .sort((a, b) => versionCmp(ver(b), ver(a)))[0], own = ids[line];
    return newest && own && versionCmp(ver(newest), ver(own)) > 0 ? [newest] : [];
  });
}
/**
 * Bản biết model mới thường chưa đủ tuổi ở lần thử đầu: thử lại ngay khi nó đủ tuổi, không chờ trọn một ngày nữa. Chỉ
 * tính bản đủ tuổi sau lần thử trước, nên một bản cài hỏng hay làm máy chủ khởi động lại không bị thử liên tục.
 */
async function sooner(early: Early): Promise<void> {
  const pkg = NPM_PKG.claude;
  if (SOURCE() || !pkg) return;
  try {
    const { r, j } = await npmView(pkg);
    if (r.code !== 0) throw new Error(redact(stripAnsi(r.stderr || r.stdout)).slice(0, 200) || "npm không trả lời");
    const than = early.tried ?? versionNum(await liveVersion("claude"));
    const since = early.last ?? early.at - EARLY_RETRY_MS;
    const ripe = nextRipe(j.time ?? {}, j["dist-tags"]?.latest, than, since, earlyCooldown());
    if (ripe !== null) early.at = Math.min(early.at, Math.max(ripe, Date.now() + EARLY_DELAY_MS));
  } catch (e) {
    console.warn("[cli-update] chưa xem được mốc bản Claude Code kế tiếp, giữ lịch thử lại mỗi ngày:",
      (e as Error).message);
  }
}
/** Lần sớm: báo khi đã cập nhật, và một lần cho mỗi lỗi của mỗi bản. Chưa có bản nào giúp được thì im lặng chờ. */
function earlyWorth(early: Early, r: CliResult | undefined): boolean {
  if (!r || r.outcome === "same" || r.outcome === "skipped" || r.outcome === "not_installed") return false;
  if (r.outcome === "updated") return true;
  const id = `${r.outcome} ${r.to ?? ""}`;
  if (early.told === id) return false;
  early.told = id;
  return true;
}
/**
 * Sổ model gọi sau mỗi lượt dò, models: mọi mã model Claude đang biết. Có model mà bản đang cài chưa biết thì hẹn cập
 * nhật sau vài phút; cùng những model đó thì giữ mốc đã hẹn (mỗi ngày một lần, sớm hơn khi có bản vừa đủ tuổi). Tắt
 * tự cập nhật thì không hẹn gì.
 */
export async function wantClaudeModels(models: string[]): Promise<string[]> {
  if (!autoOn() || !currentTarget("claude")) return [];
  const { ver, ids } = await claudeCli();
  if (!ids) return [];
  const s = state(), want = unknownTo(ids, models);
  if (want.join() === (s.early?.want ?? []).join()) {
    // Mốc hẹn còn xa: có bản vừa đủ tuổi sau lần thử trước thì kéo mốc về gần.
    if (s.early && !mem.job && s.early.at - Date.now() > EARLY_DELAY_MS) { await sooner(s.early); save(); }
    return want;
  }
  s.early = want.length ? { want, at: Date.now() + EARLY_DELAY_MS } : null;
  save();
  if (want.length) console.log(`[cli-update] Claude Code ${ver} chưa biết ${want.join(", ")}: hẹn cập nhật sớm`);
  return want;
}

// ---------------------------------------------------------------- báo quản trị viên
const LINE: Record<Outcome, (r: CliResult) => string> = {
  updated: (r) => `${CLI_NAME[r.cli]}: đã cập nhật ${r.from ?? "?"} → ${r.to ?? "?"}. ${r.detail} Bản trước được giữ để trả lại ngay nếu cần.`,
  same: (r) => `${CLI_NAME[r.cli]}: đã là bản mới nhất (${r.to ?? r.from ?? "?"}).`,
  failed: (r) => `${CLI_NAME[r.cli]}: chưa cập nhật được. ${r.detail}`,
  smoke_failed: (r) => `${CLI_NAME[r.cli]}: bản ${r.to ?? "mới"} không qua kiểm tra, vẫn dùng ${r.from ?? "bản đang chạy"}. ${r.detail}`,
  skipped: (r) => `${CLI_NAME[r.cli]}: bỏ qua. ${r.detail}`,
  rolled_back: (r) => `${CLI_NAME[r.cli]}: đã trả về ${r.to ?? "bản trước"} (bản ${r.from ?? "mới"} lỗi). ${r.detail}`,
  not_installed: (r) => `${CLI_NAME[r.cli]}: chưa cài trên máy chủ.`,
};
const adminIds = () => (db().prepare("SELECT * FROM users WHERE status = 'active' AND email_verified = 1").all() as UserRow[]).filter(isAdmin).map((u) => u.id);
async function notify(rs: CliResult[], reason: "timer" | "owner" | "auto" | "early", want: string[] = []) {
  const worth = rs.filter((r) => r.outcome !== "same" && r.outcome !== "not_installed" && !(r.outcome === "skipped" && SOURCE() && !r.to));
  // Lần hằng tuần mà mọi CLI đã mới nhất: không báo (khỏi một thư mỗi tuần). Chủ sở hữu tự bấm thì luôn báo.
  if (!worth.length && reason !== "owner") return;
  const changed = rs.filter((r) => r.outcome === "updated"), back = rs.filter((r) => r.outcome === "rolled_back"), bad = rs.filter((r) => r.outcome === "failed" || r.outcome === "smoke_failed");
  const title = back.length ? `Đã trả ${back.map((r) => CLI_NAME[r.cli]).join(", ")} về bản trước` : changed.length ? `Đã cập nhật ${changed.map((r) => CLI_NAME[r.cli]).join(", ")}${bad.length ? `; ${bad.map((r) => CLI_NAME[r.cli]).join(", ")} chưa cập nhật được` : ""}` : bad.length ? `Chưa cập nhật được ${bad.map((r) => CLI_NAME[r.cli]).join(", ")}` : "CLI của các gói đã là bản mới nhất";
  const HEAD = {
    auto: "Synchro tự trả về bản trước vì các lượt chat thật đầu tiên với bản mới bị lỗi. "
      + "Đăng nhập gói của mọi người vẫn giữ nguyên.",
    owner: "Kết quả lần cập nhật CLI bạn vừa chạy:",
    early: "Synchro cập nhật Claude Code sớm hơn lịch hằng tuần vì bản đang cài chưa có "
      + `${want.map(claudeName).join(", ")}:`,
    timer: "Kết quả lần cập nhật CLI hằng tuần:",
  };
  const head = HEAD[reason];
  const text = `${head}\n${rs.map((r) => `- ${LINE[r.outcome](r)}`).join("\n")}`;
  try { const { addNotice } = await import("../tasks"); for (const id of adminIds()) addNotice(id, title, text,
    "settings:Providers"); } catch (e) { console.error("[cli-update] Autopilot:", e); }
}

// ---------------------------------------------------------------- hẹn giờ
/** Mốc chạy: 04:00 giờ máy chủ của ngày đến hạn (ít người dùng), lệch ngẫu nhiên tới 40 phút. */
export function nextSlot(due: number, now = Date.now()) {
  const d = new Date(due);
  d.setHours(4, Math.floor(Math.random() * 40), 0, 0);
  if (d.getTime() < due - 12 * 3_600_000) d.setDate(d.getDate() + 1);
  // 04:xx của ngày đến hạn đã qua (khởi động hay bật lại lúc 09:00 thì hạn là 10:00 cùng ngày): sang 04:xx hôm sau, không cài lúc ban ngày.
  while (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}
/** Bộ hẹn giờ (unref: không giữ tiến trình sống): xem mỗi 15 phút đã tới hạn chưa. */
export function startCliUpdates() {
  if (envOff() || mem.timer) return;
  const s = state();
  if (!s.nextAt) { s.nextAt = nextSlot(Date.now() + (s.lastRun ? Math.max(0, s.lastRun + every() - Date.now()) : 3_600_000)); save(); }
  const tick = () => {
    const st = state();
    if (!st.on || mem.job || isDraining()) return;
    const due = (at: number | null | undefined) => !!at && Date.now() >= at;
    if (due(st.nextAt)) void runUpdate("timer").catch((e) => console.error("[cli-update]", e));
    else if (due(st.early?.at)) void runUpdate("early", "claude").catch((e) => console.error("[cli-update]", e));
  };
  // Đọc sẵn mã model của bản đang cài để lần mở bộ chọn model đầu tiên không phải chờ.
  if (currentTarget("claude")) void claudeCli();
  mem.timer = setInterval(tick, Number(process.env.SYNCHRO_CLI_UPDATE_TICK_MS) || 15 * 60_000);
  mem.timer.unref?.();
}

// ---------------------------------------------------------------- cho Cài đặt → Providers
export type CliView = { cli: Cli; name: string; installed: boolean; version: string | null; managed: boolean; prev: string | null; canRollback: boolean; probation: { ok: number; fail: number } | null; last: CliResult | null; bad: string[] };
/** early: lần cập nhật Claude Code sớm đang chờ và các model cần bản mới hơn (hẹn ở wantClaudeModels). */
export type CliUpdateView = { on: boolean; envOff: boolean; running: boolean; lastRun: number | null; nextAt: number | null;
  early: { at: number; models: string[] } | null; clis: CliView[] };
export async function cliUpdateView(): Promise<CliUpdateView> {
  const s = state();
  const clis = await Promise.all(CLIS.map(async (cli): Promise<CliView> => {
    const c = s.clis[cli], cur = currentTarget(cli);
    return {
      cli, name: CLI_NAME[cli], installed: !!cur, version: cur ? await liveVersion(cli) : null, managed: !!cur && cur.kind === "link" && !!versionRoot(cli, cur.target),
      // Bản trước là bản vừa bị trả lại vì lỗi: không hiện như một bản để quay về.
      prev: c?.prev && !isBad(c, c.prev.version) ? c.prev.version : null,
      canRollback: !!c?.prev && fs.existsSync(resolveTarget(c.prev.target)) && !isBad(c, c.prev.version),
      probation: c?.probation ? { ok: c.probation.ok, fail: c.probation.fail } : null,
      last: c?.last ?? null, bad: liveBad(c),
    };
  }));
  const early = autoOn() && s.early?.want.length ? { at: s.early.at, models: s.early.want.map(claudeName) } : null;
  return { on: s.on, envOff: envOff(), running: !!mem.job, lastRun: s.lastRun, nextAt: autoOn() ? s.nextAt : null, early, clis };
}
export function setAutoUpdate(on: boolean) {
  const s = state();
  s.on = on;
  if (on && (!s.nextAt || s.nextAt < Date.now())) s.nextAt = nextSlot(Date.now() + (s.lastRun ? Math.max(3_600_000, s.lastRun + every() - Date.now()) : 3_600_000));
  save();
}
