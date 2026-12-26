// Hồ tiến trình Claude Code khởi động sẵn (--input-format stream-json): tiến trình đọc xong cấu hình rồi đứng chờ tin nhắn ở stdin, nên lượt chat không
// phải chờ khoảng 1,7 giây khởi động CLI (đo trên máy chủ thật). Mỗi tiến trình gắn chặt với một tài khoản, model, nỗ lực và hướng dẫn hệ thống (các cờ đó chỉ
// đọc lúc khởi động), nên khóa gồm cả đăng nhập: tài khoản này không bao giờ dùng trúng tiến trình của tài khoản khác. Lượt có công cụ dùng được khi cầu nối có địa chỉ sống.
// Giới hạn: số tiến trình toàn máy, số tiến trình mỗi tài khoản, thời gian rảnh, tuổi thọ, bộ nhớ. Hỏng kiểu gì thì lượt rơi về cách cũ (mỗi lượt một tiến trình);
// hỏng liên tiếp (CLI đổi hành vi) thì tạm tắt cả hồ. Synchro tắt thì stdin đóng, CLI tự thoát; không có tiến trình mồ côi.
// SYNCHRO_CLAUDE_POOL_MAX: số tiến trình tối đa (0 là tắt hẳn).
import "server-only";
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import { registerIdle, warmRoom } from "../turngate";
import { redact } from "./errors";
import { dropOldFiles, makeDir, MAX_TURN_MS, spawnCli, writeEngineFile, type Exit, type Proc } from "./cli_runtime";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
/** tool: tiến trình của lượt có công cụ (cầu nối sống của một cuộc trò chuyện, G2.2): chỉ cuộc trò chuyện đó dùng lại được, nên giữ rảnh ít hơn (xem trimTools). */
/** files: tệp CLI đọc lúc khởi động (cấu hình MCP, hướng dẫn quá dài cho một tham số): chỉ ghi khi phải mở tiến trình. */
export type PoolSpec = { bin: string; args: string[]; env: Record<string, string>; cwd: string; account: string;
  tool?: boolean; files?: { path: string; text: string }[] };
type Entry = { key: string; spec: PoolSpec; proc: Proc; session: string | null; spare: boolean; busy: boolean; stale: boolean; born: number; used: number; everUsed: boolean; gone: boolean; dropped: boolean; q: Json[]; wake: (() => void) | null };

const envNum = (k: string, d: number) => { const n = Number(process.env[k]); return process.env[k] !== undefined && Number.isFinite(n) && n >= 0 ? n : d; };
// Hai kiểu câu mở đầu của đường nhanh, đoạn chat có công cụ đang mở, và một bản đợi sẵn cho đoạn chat mới có công cụ.
const PER_ACCOUNT = 4;
// Tiến trình rảnh của lượt có công cụ: tối đa một cho mỗi tài khoản và một nửa hồ cho cả máy. Chúng gắn với một cuộc trò chuyện nên ít được dùng lại hơn
// tiến trình của đường nhanh (dùng cho mọi đoạn chat mới); khởi động sẵn cho đường nhanh được đuổi chúng (makeRoom).
const TOOL_IDLE_PER_ACCOUNT = 1;
const IDLE_MS = 10 * 60_000, LIFE_MS = 60 * 60_000;
const MAX_RSS_KB = 700 * 1024, MIN_FREE = 800 * 1024 * 1024;
// Tổng RAM thật của máy (MB): MemTotal trên Linux (máy chủ thật), nơi khác dùng os.totalmem (máy dev).
function realTotalMB(): number {
  try { const m = /MemTotal:\s+(\d+)\s+kB/.exec(fs.readFileSync("/proc/meminfo", "utf8")); if (m) return Math.round(Number(m[1]) / 1024); } catch { /* không phải Linux */ }
  const t = Math.round(os.totalmem() / 1048576);
  return Number.isFinite(t) && t > 0 ? t : 0;
}
// Số tiến trình khởi động sẵn tối đa, tính một lần lúc khởi động theo RAM thật (trước đây cố định 6): mỗi tiến trình rảnh giữ tới
// MAX_RSS_KB, chừa 2,5 GB cho hệ điều hành và máy chủ web, lấy nửa phần còn lại. Kẹp [2, 16]; đo RAM hỏng thì về mặc định cũ (6).
let poolMaxCached: number | null = null;
function poolMaxDefault(): number {
  if (poolMaxCached !== null) return poolMaxCached;
  const total = realTotalMB(), per = Math.round(MAX_RSS_KB / 1024);
  const n = total > 0 ? Math.floor((total - 2560) * 0.5 / per) : NaN;
  poolMaxCached = Number.isFinite(n) ? Math.max(2, Math.min(16, n)) : 6;
  console.log(`[pool] claude: POOL_MAX=${poolMaxCached} (RAM ${total || "?"} MB, ${per} MB/tiến trình)`);
  return poolMaxCached;
}
// SYNCHRO_CLAUDE_POOL_MAX ghi đè (0 = tắt hẳn); không đặt thì lấy mức theo RAM.
// Mức cố định tính cho lúc xấu nhất (mỗi tiến trình 700 MB, một nửa RAM còn lại): máy 8 GB chỉ được 3, tức cả máy giữ
// đúng một tiến trình của lượt có công cụ. RAM đang trống thật thì được thêm, tới ROOM_MAX, luôn chừa ROOM_KEEP_MB; RAM
// vơi đi thì mức tự tụt và sweep() bỏ bớt tiến trình rảnh. Chỉ tin số RAM trống trên Linux (macOS không tính bộ đệm).
const ROOM_KEEP_MB = 2500, ROOM_MAX = 8;
function maxTotal(): number {
  if (process.env.SYNCHRO_CLAUDE_POOL_MAX !== undefined) return envNum("SYNCHRO_CLAUDE_POOL_MAX", 6);
  const base = poolMaxDefault();
  if (process.platform !== "linux") return base;
  const more = Math.floor((os.freemem() / 1048576 - ROOM_KEEP_MB) * 1024 / MAX_RSS_KB);
  return Math.max(base, Math.min(ROOM_MAX, g.entries.size + more));
}
const STRIKES = 3, STRIKE_WINDOW = 10 * 60_000, PAUSE_MS = 30 * 60_000;

type G = { entries: Set<Entry>; strikes: number[]; pausedUntil: number; sweep: NodeJS.Timeout | null;
  spares: Map<string, SpareBook> };
const g: G = ((globalThis as { __synchroClaudePool?: G }).__synchroClaudePool ??= { entries: new Set(), strikes: [],
  pausedUntil: 0, sweep: null, spares: new Map() });

const poolKey = (s: PoolSpec) => crypto.createHash("sha256").update(JSON.stringify([s.bin, s.args, s.cwd, Object.entries(s.env).sort()])).digest("hex");
// macOS tính "free" rất thấp dù còn nhiều bộ nhớ; Linux trả MemAvailable.
const lowMem = () => process.platform === "linux" && os.freemem() < MIN_FREE;
export const poolOn = () => maxTotal() > 0 && Date.now() >= g.pausedUntil;
const usable = (e: Entry) => !e.gone && !e.dropped && !e.stale && Date.now() - e.born < LIFE_MS;
const idlest = () => [...g.entries].filter((e) => !e.busy).sort((a, b) => a.used - b.used);
const idleTools = () => idlest().filter((e) => e.spec.tool);
const toolShare = () => Math.max(1, Math.floor(maxTotal() / 2));

function drop(e: Entry) {
  if (e.dropped) return;
  e.dropped = true;
  g.entries.delete(e);
  e.proc.kill();
}
// Cổng lượt tính tiến trình rảnh vào mức của cả máy: lượt thật cần chỗ thì tiến trình rảnh lâu nhất nhường.
registerIdle({ count: () => idlest().length, evict: () => { const v = idlest()[0]; if (v) drop(v); return !!v; } });
/** Tiến trình hỏng hoặc CLI không làm đúng như kỳ vọng: đếm; nhiều lần liên tiếp thì tạm tắt hồ, mọi lượt quay về cách mỗi lượt một tiến trình. */
export function poolStrike(why: string) {
  const now = Date.now();
  g.strikes = [...g.strikes.filter((t) => now - t < STRIKE_WINDOW), now];
  console.warn(`[pool] claude: ${why} (${g.strikes.length}/${STRIKES})`);
  if (g.strikes.length < STRIKES) return;
  g.strikes = []; g.pausedUntil = now + PAUSE_MS;
  for (const e of [...g.entries]) if (!e.busy) drop(e);
  console.warn(`[pool] claude: tạm tắt hồ tiến trình ${PAUSE_MS / 60_000} phút`);
}

/** Tệp của hồ trong thư mục làm việc: địa chỉ cầu nối, hướng dẫn hệ thống (có hồ sơ, bộ nhớ, tài liệu dự án). */
export const POOL_FILE = ".synchro-live-";
// CLI đọc tệp một lần lúc khởi động, và mở lại tiến trình thì readySpec ghi lại tệp. Nên khi một tiến trình thoát, mọi tệp
// đã qua chừng này phút đều hết việc: xóa, không để hướng dẫn cũ (kể cả ghi chú người dùng đã xóa) nằm lại trên đĩa.
const FILE_OLD_MIN = 5;
function cleanFiles(spec: PoolSpec) {
  if (!spec.files?.length) return;
  void dropOldFiles(spec.cwd, POOL_FILE, FILE_OLD_MIN)
    .catch((e) => console.warn("[cli-pool] dọn tệp cấu hình cũ:", redact((e as Error).message)));
}
function launch(spec: PoolSpec, resume?: string): Entry {
  const proc = spawnCli(spec.bin, [...spec.args, ...(resume ? ["--resume", resume] : [])], { env: spec.env,
    cwd: spec.cwd, timeoutMs: LIFE_MS + MAX_TURN_MS });
  const e: Entry = { key: poolKey(spec), spec, proc, session: resume ?? null, spare: false, busy: false, stale: false, born: Date.now(), used: Date.now(), everUsed: false, gone: false, dropped: false, q: [], wake: null };
  g.entries.add(e);
  // Đọc liên tục ngay từ đầu: readline bỏ mất các dòng tới trước khi có người đọc. Chỉ giữ dòng của lượt đang chạy.
  void (async () => {
    for await (const l of proc.lines) {
      const t = l.trim();
      if (!e.busy || !t.startsWith("{")) continue;
      try { e.q.push(JSON.parse(t) as Json); e.wake?.(); } catch {}
    }
  })().catch(() => {});
  void proc.done.then((x) => {
    e.gone = true; g.entries.delete(e); e.wake?.();
    cleanFiles(spec);
    // Chết khi chưa ai dùng mà không phải do Synchro tắt: thường là cờ không còn được CLI nhận.
    if (!e.dropped && !e.everUsed && x.code) poolStrike(`tiến trình đợi sẵn thoát với mã ${x.code}`);
  });
  startSweep();
  return e;
}
/** Dọn chỗ cho một tiến trình mới. evict: được đuổi tiến trình rảnh của tài khoản khác (có lượt thật đang cần); khởi động sẵn thì không,
 *  trừ tiến trình rảnh của lượt có công cụ (gắn với một cuộc trò chuyện, ít khi được dùng lại hơn chỗ cho đường nhanh). */
function makeRoom(account: string, evict: boolean) {
  const idle = (mine: boolean) => [...g.entries].filter((e) => !e.busy && (!mine || e.spec.account === account)).sort((a, b) => a.used - b.used);
  while ([...g.entries].filter((e) => e.spec.account === account).length >= PER_ACCOUNT) { const v = idle(true)[0]; if (!v) return false; drop(v); }
  const max = maxTotal();
  while (g.entries.size >= max) { const v = evict ? idle(false)[0] : idleTools()[0]; if (!v) return false; drop(v); }
  return true;
}
/** Sau khi một tiến trình của lượt có công cụ về rảnh: giữ trong mức TOOL_IDLE_PER_ACCOUNT của tài khoản và toolShare() của cả máy (bỏ cái lâu chưa dùng nhất). */
function trimTools(keep: Entry) {
  const mine = idleTools().filter((e) => e !== keep && !e.spare && e.spec.account === keep.spec.account);
  for (const e of mine.slice(0, Math.max(0, mine.length - (TOOL_IDLE_PER_ACCOUNT - 1)))) drop(e);
  const all = idleTools().filter((e) => e !== keep);
  for (const e of all.slice(0, Math.max(0, all.length - (toolShare() - 1)))) drop(e);
}
/** Một tiến trình vừa nhận / vừa trả phiên `session`: tiến trình khác của tài khoản còn giữ phiên đó không biết lượt này, không được dùng lại
 *  (vd. lượt nhanh và lượt có công cụ xen kẽ trong một cuộc trò chuyện: hai khóa hồ khác nhau, cùng một phiên). */
function forgetOthers(keep: Entry, session: string) {
  for (const e of [...g.entries]) if (e !== keep && e.spec.account === keep.spec.account && e.session === session) { if (e.busy) e.stale = true; else drop(e); }
}
function sweep() {
  const now = Date.now();
  for (const e of [...g.entries]) if (!e.busy && (now - e.used > IDLE_MS || now - e.born > LIFE_MS)) drop(e);
  // Thiếu bộ nhớ: bỏ một nửa số tiến trình rảnh, từ tiến trình lâu chưa dùng. Mỗi lần một tiến trình, 30 giây một lần thì không kịp khi các lượt đang chạy lớn dần.
  if (lowMem()) { const v = idlest(); for (const e of v.slice(0, Math.ceil(v.length / 2))) drop(e); }
  // RAM trống vơi đi nên mức chung tụt: bỏ phần vượt mức, từ cái lâu chưa dùng.
  for (const e of idlest().slice(0, Math.max(0, g.entries.size - maxTotal()))) drop(e);
  const tools = idleTools();
  for (const e of tools.slice(0, Math.max(0, tools.length - toolShare()))) drop(e);
  if (!g.entries.size) return;
  // Bộ nhớ từng tiến trình (cả cây con: sudo, bwrap, node): đọc ở nền để không chặn các lượt khác.
  execFile("ps", ["-A", "-o", "pid=,ppid=,rss="], { timeout: 5000, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
    if (err) return;
    const kids = new Map<number, number[]>(), rss = new Map<number, number>();
    for (const l of out.split("\n")) {
      const [p, pp, r] = l.trim().split(/\s+/).map(Number);
      if (!p) continue;
      rss.set(p, r || 0);
      const k = kids.get(pp) ?? []; k.push(p); kids.set(pp, k);
    }
    for (const e of [...g.entries]) {
      if (e.busy || !e.proc.child.pid) continue;
      let sum = 0;
      for (const st = [e.proc.child.pid]; st.length;) { const p = st.pop()!; sum += rss.get(p) ?? 0; st.push(...(kids.get(p) ?? [])); }
      if (sum > MAX_RSS_KB) { console.warn(`[pool] claude: tắt tiến trình dùng ${Math.round(sum / 1024)} MB`); drop(e); }
    }
  });
}
function startSweep() {
  if (g.sweep) return;
  g.sweep = setInterval(sweep, 30_000);
  g.sweep.unref?.();
}

export type TurnEnd = "done" | "aborted" | "silent" | "died";
export type Lease = {
  /** Có sẵn tiến trình đang chờ (true) hay vừa phải khởi động (false). */
  hit: boolean;
  proc: Proc;
  send: (line: string) => void;
  /** Sự kiện của lượt này, kết thúc ở "result". firstMs: không có dòng nào sau chừng này thì coi như CLI không xử lý được stream-json. */
  events: (signal: AbortSignal | undefined, firstMs: number) => AsyncGenerator<Json, void, unknown>;
  ended: () => TurnEnd | null;
  /** Lượt xong tốt: giữ tiến trình cho câu tiếp theo của đoạn chat này. */
  release: (session: string | null) => void;
  /** Bỏ tiến trình (lỗi, Dừng, lượt báo lỗi). */
  discard: () => void;
  done: () => Promise<Exit>;
};

const waiting = (spec: PoolSpec, session: string | null) => {
  const key = poolKey(spec);
  return [...g.entries].find((x) => x.key === key && !x.busy && usable(x) && x.session === session);
};
/** Ghi thư mục và tệp mà tiến trình đọc lúc khởi động. Đang có tiến trình đợi sẵn đúng cấu hình thì không cần gì. */
export async function readySpec(spec: PoolSpec, resume?: string): Promise<void> {
  if (waiting(spec, resume ?? null)) return;
  await makeDir(spec.cwd);
  await Promise.all((spec.files ?? []).map((f) => writeEngineFile(f.path, Buffer.from(f.text, "utf8"))));
}
/** Lấy tiến trình cho một lượt: đang chờ sẵn đúng phiên (hoặc chưa gắn phiên nào cho đoạn chat mới), không có thì khởi động mới. null: hồ đã đầy, dùng cách cũ. */
export function takeProcess(spec: PoolSpec, resume?: string): Lease | null {
  if (!poolOn()) return null;
  let e = waiting(spec, resume ?? null);
  const hit = !!e;
  if (!e) { if (!makeRoom(spec.account, true)) return null; e = launch(spec, resume); }
  const it = e;
  it.busy = true; it.spare = false; it.everUsed = true; it.used = Date.now(); it.q.length = 0;
  if (resume) forgetOthers(it, resume);
  let end: TurnEnd | null = null, finished = false;
  const close = () => { finished = true; it.busy = false; it.used = Date.now(); };
  return {
    hit, proc: it.proc,
    send: (line) => it.proc.write(line),
    ended: () => end,
    release: (session) => {
      if (finished) return;
      close();
      if (session) { it.session = session; forgetOthers(it, session); }
      if (it.gone || it.stale) drop(it); else if (it.spec.tool) trimTools(it);
    },
    discard: () => { if (finished && it.dropped) return; close(); drop(it); },
    done: () => it.proc.done,
    events: async function* (signal, firstMs) {
      const t0 = Date.now();
      let any = false;
      for (;;) {
        if (signal?.aborted) { end = "aborted"; return; }
        const o = it.q.shift();
        if (o) {
          any = true;
          yield o;
          if (o.type === "result") { end = "done"; return; }
          continue;
        }
        if (it.gone) { end = "died"; return; }
        if (!any && Date.now() - t0 > firstMs) { end = "silent"; return; }
        await new Promise<void>((ok) => {
          const t = setTimeout(fin, 500);
          function fin() { clearTimeout(t); it.wake = null; signal?.removeEventListener("abort", fin); ok(); }
          it.wake = fin;
          signal?.addEventListener("abort", fin, { once: true });
        });
      }
    },
  };
}
/** Khởi động sẵn một tiến trình cho đoạn chat mới kế tiếp, nếu còn chỗ và còn bộ nhớ. Không tốn lượt nào của gói: chưa có tin nhắn thì CLI chưa gọi model. */
export function prestart(spec: PoolSpec) {
  if (!poolOn() || lowMem()) return;
  // Đã có sẵn: người dùng còn ở trang thì giữ nó khỏi bị dọn vì rảnh (mở tab mười phút rồi mới gõ câu đầu không phải khởi động lại).
  const have = waiting(spec, null);
  if (have) { have.used = Date.now(); return; }
  if (warmRoom() && makeRoom(spec.account, false)) launch(spec);
}

// ---------------------------------------------------------------- bản đợi sẵn cho đoạn chat mới có công cụ
// Câu đầu của một đoạn chat mới có công cụ từng luôn khởi động lạnh: hướng dẫn, bộ công cụ và địa chỉ cầu nối nằm trong
// tham số khởi động, mà địa chỉ thì theo từng đoạn chat. Sau mỗi lượt có công cụ, giữ thêm một tiến trình đúng cấu hình
// lượt đó, trên một địa chỉ để dành chưa thuộc đoạn chat nào (chỉ liệt kê công cụ, từ chối mọi lời gọi). Lượt đầu của
// đoạn chat mới khớp từng chữ thì nhận cả tiến trình lẫn địa chỉ; lệch một chữ thì bỏ, khởi động như thường. Không gửi
// tin nào nên không tốn lượt của gói. Đoán trượt SPARE_MISS lần liền thì nghỉ SPARE_OFF_MS, khỏi phí CPU và RAM.
type SpareLive = { url: string; key: string };
type SpareBook = { cur: { spec: PoolSpec; live: SpareLive; at: number } | null; redo: () => Promise<void>; seen: number;
  misses: number; offUntil: number; opening: boolean };
const SPARE_MISS = 3, SPARE_OFF_MS = 30 * 60_000, SPARE_GAP_MS = 60_000, SPARE_BOOKS = 50;
/** Cách dựng bản đợi sẵn: make ra cấu hình với một địa chỉ; reserve để dành một địa chỉ; key: mã bộ công cụ. */
export type SpareMake = { key: string; make: (l: SpareLive) => PoolSpec; reserve: () => SpareLive | null };

/** Lượt đầu của đoạn chat mới: nhận bản đợi sẵn nếu cấu hình khớp hoàn toàn. Trả về cấu hình mang địa chỉ đã nhận. */
export function claimSpare(account: string, o: Pick<SpareMake, "key" | "make">, adopt: (url: string) => boolean) {
  const b = g.spares.get(account), c = b?.cur;
  if (!b || !c) return null;
  b.cur = null;
  const e = waiting(c.spec, null);
  if (!e) return null;
  if (c.live.key === o.key) {
    const spec = o.make(c.live);
    if (poolKey(spec) === e.key && adopt(c.live.url)) { b.misses = 0; return spec; }
  }
  drop(e);
  if (++b.misses >= SPARE_MISS) { b.misses = 0; b.offUntil = Date.now() + SPARE_OFF_MS; }
  return null;
}
async function openSpare(account: string, o: SpareMake, b: SpareBook) {
  const now = Date.now();
  if (b.opening || now < b.offUntil || !poolOn() || lowMem()) return;
  const e = b.cur && waiting(b.cur.spec, null);
  if (b.cur && e) {
    if (b.cur.live.key === o.key && poolKey(o.make(b.cur.live)) === e.key) { e.used = now; return; }
    // Vừa mở mà cấu hình đã đổi: chưa thay vội, các lượt liền nhau đổi qua lại thì mỗi lượt lại mở một CLI.
    if (now - b.cur.at < SPARE_GAP_MS) return;
    drop(e);
  }
  b.cur = null;
  // Không đuổi ai để lấy chỗ: đoạn chat đang mở của người khác cần tiến trình của nó hơn.
  const room = () => warmRoom() && g.entries.size < maxTotal() && idleTools().length < toolShare()
    && [...g.entries].filter((x) => x.spec.account === account).length < PER_ACCOUNT;
  if (!room()) return;
  const live = o.reserve();
  if (!live) return;
  const spec = o.make(live);
  b.opening = true;
  try {
    await readySpec(spec);
    if (g.spares.get(account) !== b || !room()) return;
    launch(spec).spare = true;
    b.cur = { spec, live, at: now };
  } finally { b.opening = false; }
}
/** Sau một lượt có công cụ: giữ sẵn một tiến trình cùng cấu hình cho đoạn chat mới kế tiếp của tài khoản. */
export async function keepSpare(account: string, o: SpareMake): Promise<void> {
  const now = Date.now();
  for (const [k, b] of g.spares) if (now - b.seen > LIFE_MS) g.spares.delete(k);
  let b = g.spares.get(account);
  if (b) g.spares.delete(account);
  else if (g.spares.size >= SPARE_BOOKS) g.spares.delete(g.spares.keys().next().value!);
  b ??= { cur: null, redo: async () => {}, seen: now, misses: 0, offUntil: 0, opening: false };
  b.seen = now;
  const mine = b;
  b.redo = () => openSpare(account, o, mine);
  g.spares.set(account, b);
  await b.redo();
}
/** Người dùng còn ở trang: giữ tiến trình của đoạn chat đang mở khỏi bị dọn, mở lại bản đợi sẵn nếu đã mất. */
export async function touchTools(account: string): Promise<void> {
  const now = Date.now(), b = g.spares.get(account);
  for (const e of idleTools()) if (e.spec.account === account) e.used = now;
  if (b && now - b.seen < LIFE_MS) await b.redo();
}

/** Có lượt chạy kiểu khác nối tiếp phiên này (lượt có công cụ): tiến trình đang giữ phiên đó không còn biết hết hội thoại, không được dùng lại. */
export function forgetSession(account: string, session: string) {
  for (const e of [...g.entries]) if (e.spec.account === account && e.session === session) { if (e.busy) e.stale = true; else drop(e); }
}
/** Đăng xuất, đăng nhập lại, token bị thu hồi: tắt mọi tiến trình của tài khoản (chúng giữ đăng nhập cũ). */
export function dropAccount(account: string) {
  g.spares.delete(account);
  for (const e of [...g.entries]) if (e.spec.account === account) { if (e.busy) e.stale = true; else drop(e); }
}
export const poolSize = () => g.entries.size;
/** Số tiến trình rảnh của lượt có công cụ (kiểm thử, trang Sức khỏe). */
export const poolToolIdle = () => idleTools().length;
/** Tài khoản này đang có bản đợi sẵn cho đoạn chat mới có công cụ không (kiểm thử). */
export const poolSpare = (account: string) => idleTools().some((e) => e.spare && e.spec.account === account);
/** CLI vừa đổi bản (server/ai/cliupdate.ts): tiến trình dựng sẵn đang chạy bản cũ; cái đang rảnh tắt ngay, cái đang dùng tắt khi xong lượt. */
export function retireAll() { for (const e of [...g.entries]) { if (e.busy) e.stale = true; else drop(e); } }
export function dropAll() { for (const e of [...g.entries]) drop(e); g.spares.clear(); g.strikes = []; g.pausedUntil = 0; }
