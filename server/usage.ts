// Mức dùng model của từng tài khoản (chỉ chạy ở máy chủ). Synchro gọi model qua API nên mức dùng tính theo chi phí API thật:
// mỗi lần gọi, đọc số token nhà cung cấp trả về (input, output, cache) rồi nhân với giá của model đó.
// Giới hạn giống Claude: "phiên" 5 giờ tính từ tin nhắn đầu tiên, và "hằng tuần" đặt lại vào cùng giờ mỗi tuần.
// Quản trị viên đặt hạn mức (USD) cho mọi người, từng người, và sửa bảng giá nếu nhà cung cấp đổi giá.
// Ngoài ra ghi lại hạn mức gọi API mà nhà cung cấp báo trong header (Anthropic, OpenAI) để biết API còn bao nhiêu.
import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { adminRole, db, getSetting, getUser, isAdmin, setSetting, type UserRow } from "./authstore";
import { vendorOf } from "./router";
import { familyKey, parseId, versionCmp } from "../shared/modelrules";
import { providerPriceOf } from "./modelreg";
import { nextUtcDay, usageLimitMsg, type UsageAlt } from "./limitmsg";
import { DEFAULT_SHARED, sharedRule, TIERS } from "./auth/sharedkey";
import type { Tier } from "../shared/modelrules";

export const SESSION_MS = 5 * 3600_000;
export const WEEK_MS = 7 * 86_400_000;

// ---------------------------------------------------------------- bảng giá (USD / 1 triệu token)
// official: theo trang giá của hãng; estimate: chưa có giá chính thức, quản trị viên nên kiểm tra và sửa.
// long: giá của yêu cầu dài. Prompt (gồm cả phần đọc và ghi cache) từ `from` token trở lên thì cả yêu cầu tính theo giá
// này, không chỉ phần vượt.
type Rates = { in: number; out: number; cache: number };
export type Price = Rates & { long?: Rates & { from: number }; src: "official" | "estimate" | "custom" };
// Mã mẫu (cột cuối): một model cụ thể của dòng, để model mới cùng dòng mà chưa có giá chính thức kế thừa giá của bản gần nhất (ước tính).
const DEFAULT_PRICES: [RegExp, Omit<Price, "src">, Price["src"], string?][] = [
  // Bản nhỏ ra sau (Opus 5.7, Fable 5.3…) chưa có dòng ở đây thì lấy giá bản gần nhất cùng dòng (priceOf), ghi là ước
  // tính: giá hãng có đổi giữa hai bản nhỏ (Fable 5.1 → 5.2), không ghi "official" cho bản chưa biết giá.
  [/^anthropic\/claude-fable-5-2/, { in: 8, out: 40, cache: 0.2 }, "official", "anthropic/claude-fable-5-2"],
  [/^anthropic\/claude-fable-5-1/, { in: 10, out: 50, cache: 0.25 }, "official", "anthropic/claude-fable-5-1"],
  [/^anthropic\/claude-opus-5-[56]/, { in: 4, out: 20, cache: 0.2 }, "official", "anthropic/claude-opus-5-5"],
  [/^anthropic\/claude-sonnet-5-[56]/, { in: 2, out: 10, cache: 0.1 }, "official", "anthropic/claude-sonnet-5-5"],
  // Hãng ghi "prompts over 100,000 tokens": đúng 100.000 vẫn là giá thường.
  [/^anthropic\/claude-haiku-5-5/, { in: 0.1, out: 0.5, cache: 0.01,
    long: { from: 100_001, in: 0.5, out: 2.5, cache: 0.05 } }, "official", "anthropic/claude-haiku-5-5"],
  [/^anthropic\/claude-fable/, { in: 10, out: 50, cache: 1 }, "estimate"],
  [/^anthropic\/claude-opus/, { in: 5, out: 25, cache: 0.5 }, "estimate"],
  [/^anthropic\/claude-sonnet/, { in: 3, out: 15, cache: 0.3 }, "estimate"],
  [/^anthropic\/claude-haiku/, { in: 1, out: 5, cache: 0.1 }, "estimate"],
  [/^openai\/gpt-6(\.\d+)?-astra/, { in: 10, out: 50, cache: 1 }, "estimate", "openai/gpt-6-astra"],
  [/^openai\/gpt-6(\.\d+)?-sol/, { in: 2, out: 10, cache: 0.2 }, "estimate", "openai/gpt-6.1-sol"],
  [/^openai\/gpt-6(\.\d+)?-luna/, { in: 0.1, out: 0.5, cache: 0.01 }, "estimate", "openai/gpt-6-luna"],
  // Mã của Helium không có số phiên bản ("gemini-helium"), nên phải đứng trước và không đòi số.
  [/^google\/gemini-([\d.]+-)?(hydrogen|helium)/, { in: 1.5, out: 7.5, cache: 0.075 }, "official"],
  [/^google\/gemini-4-carbon/, { in: 4, out: 20, cache: 0.2 }, "official", "google/gemini-4-carbon"],
  [/^google\/gemini-4-neon/, { in: 3, out: 15, cache: 0.15 }, "official", "google/gemini-4-neon"],
  [/^google\/gemini-4/, { in: 2.5, out: 15, cache: 0.25 }, "estimate", "google/gemini-4-argon"],
  [/^google\/gemini-[\d.]+-pro/, { in: 2, out: 12, cache: 0.2 }, "estimate", "google/gemini-3.1-pro-preview"],
  [/^google\/gemini-[\d.]+-flash-lite/, { in: 0.25, out: 1.5, cache: 0.025 }, "estimate", "google/gemini-3.5-flash-lite"],
  [/^google\/gemini-[\d.]+-flash/, { in: 1.5, out: 9, cache: 0.15 }, "estimate", "google/gemini-3.8-flash"],
  // xAI (docs.x.ai): từ đúng 200 nghìn token cả yêu cầu tính gấp đôi.
  [/^xai\/grok-4\.[67]\b/, { in: 2, out: 6, cache: 0.5, long: { from: 200_000, in: 4, out: 12, cache: 1 } },
    "official", "xai/grok-4.7"],
  [/^xai\/grok-4\.5\b/, { in: 2, out: 6, cache: 0.3, long: { from: 200_000, in: 4, out: 12, cache: 0.6 } },
    "official", "xai/grok-4.5"],
  [/^xai\/grok-4\.(3|20)\b/, { in: 1.25, out: 2.5, cache: 0.2,
    long: { from: 200_000, in: 2.5, out: 5, cache: 0.4 } }, "official"],
  // Đời cũ: danh sách model hiện tại của xAI (docs.x.ai/docs/models, 2026-11-27) không còn grok-build-0.1. Giữ giá
  // cho khóa API nào còn liệt kê nó và cho lượt đã ghi trước đây; mã mẫu ở đây và trong bài thử là mã đời cũ đó.
  [/^xai\/grok-build/, { in: 1, out: 2, cache: 0.2 }, "official", "xai/grok-build-0.1"],
  [/^xai\//, { in: 2, out: 6, cache: 0.5 }, "estimate"],
  // DeepSeek (api-docs.deepseek.com): giá giờ cao điểm; ngoài giờ cao điểm và cuối tuần hãng tính một nửa, nên đây là mức trần.
  [/^deepseek\/deepseek-(v[\d.]+-)?flash/, { in: 0.3, out: 1.2, cache: 0.006 }, "official", "deepseek/deepseek-flash"],
  [/^deepseek\/deepseek-v[\d.]+-pro/, { in: 1.32, out: 3.96, cache: 0.044 }, "official", "deepseek/deepseek-v4-pro"],
  [/^deepseek\//, { in: 1.32, out: 3.96, cache: 0.044 }, "estimate"],
  // Embedding (tìm kiếm ngữ nghĩa của bộ não và tài liệu dự án): chỉ tính token đầu vào.
  [/\/text-embedding-3-small$/, { in: 0.02, out: 0, cache: 0 }, "official"],
  [/\/text-embedding-3-large$/, { in: 0.13, out: 0, cache: 0 }, "official"],
  [/\/gemini-embedding-001$/, { in: 0.15, out: 0, cache: 0 }, "official"],
  [/\/[\w.-]*embedding[\w.-]*$/, { in: 0.15, out: 0, cache: 0 }, "estimate"],
  [/./, { in: 3, out: 15, cache: 0.3 }, "estimate"],
];

// ---------------------------------------------------------------- cấu hình của quản trị viên
// session / weekly / daily: hạn mức USD mặc định cho mọi người (null = không giới hạn; daily: theo ngày UTC). admins: có áp hạn mức cho quản trị viên không.
// sharedKey / sharedTop: tài khoản thường có được dùng khóa API chung không, và tới hạng model nào (auth/sharedkey.ts; mặc định tới hạng cân bằng, không Opus).
// daily để trống sẵn: mỗi người chỉ có hạn mức phiên và tuần, quản trị viên đặt thì mới thêm dòng "Hôm nay".
// total: trần USD mỗi ngày (UTC) của khóa API chung, cộng mọi tài khoản mà hạn mức áp vào. Đăng ký đang mở nên hạn mức
// từng người không chặn được nhiều tài khoản cùng tiêu.
type PriceMap = Record<string, { in: number; out: number; cache: number }>;
export type UsageConfig = {
  session: number | null; weekly: number | null; daily: number | null; total: number | null;
  admins: boolean; sharedKey: boolean; sharedTop: Tier; prices: PriceMap;
};
const DEFAULT_CONFIG: UsageConfig = {
  session: 2, weekly: 20, daily: null, total: 25, admins: false,
  sharedKey: DEFAULT_SHARED.shared, sharedTop: DEFAULT_SHARED.top, prices: {},
};
type Override = { session?: number | null; weekly?: number | null; daily?: number | null; shared?: boolean; top?: Tier };
const isTier = (v: unknown): v is Tier => typeof v === "string" && (TIERS as string[]).includes(v);

let ready = false;
function init() {
  const d = db();
  if (!ready) {
    // Bảng usage_events, usage_users, usage_config: db/migrations/001_baseline.sql.
    // Giữ 60 ngày lịch sử là đủ cho giới hạn tuần và thống kê.
    d.prepare("DELETE FROM usage_events WHERE at < ?").run(Date.now() - 60 * 86_400_000);
    ready = true;
  }
  return d;
}

const num = (v: unknown) => (typeof v === "number" && isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null);
export function getConfig(): UsageConfig {
  const r = init().prepare("SELECT json FROM usage_config WHERE id = 1").get() as { json: string } | undefined;
  let j: Partial<UsageConfig> = {};
  try { j = r ? JSON.parse(r.json) : {}; } catch {}
  return { ...DEFAULT_CONFIG, ...j, prices: { ...(j.prices ?? {}) } };
}
export function setConfig(patch: Partial<UsageConfig>): UsageConfig {
  const c = getConfig();
  if ("session" in patch) c.session = patch.session === null ? null : num(patch.session) ?? c.session;
  if ("weekly" in patch) c.weekly = patch.weekly === null ? null : num(patch.weekly) ?? c.weekly;
  if ("daily" in patch) c.daily = patch.daily === null ? null : num(patch.daily) ?? c.daily;
  if ("total" in patch) c.total = patch.total === null ? null : num(patch.total) ?? c.total;
  if (typeof patch.admins === "boolean") c.admins = patch.admins;
  if (typeof patch.sharedKey === "boolean") c.sharedKey = patch.sharedKey;
  if (isTier(patch.sharedTop)) c.sharedTop = patch.sharedTop;
  if (patch.prices && typeof patch.prices === "object") {
    for (const [k, v] of Object.entries(patch.prices)) {
      if (!/^[a-z0-9-]+\/[\w.:-]{1,120}$/.test(k)) continue;
      if (v === null) { delete c.prices[k]; continue; }
      const p = { in: num(v?.in), out: num(v?.out), cache: num(v?.cache) };
      if (p.in !== null && p.out !== null) c.prices[k] = { in: p.in, out: p.out, cache: p.cache ?? p.in / 10 };
    }
  }
  init().prepare("INSERT INTO usage_config (id, json) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json").run(JSON.stringify(c));
  return c;
}

/**
 * Giá của một model: giá quản trị viên sửa → giá chính thức trong bảng → giá hãng tự báo trong danh sách model (sổ model) →
 * giá của bản gần nhất cùng dòng (model hãng vừa ra: "claude-opus-6" lấy giá Opus 5.5, đánh dấu ước tính) → giá ước tính theo mẫu. Không bao giờ là 0.
 */
export function priceOf(model: string, cfg = getConfig()): Price {
  const o = cfg.prices[model];
  if (o) return { ...o, src: "custom" };
  const row = DEFAULT_PRICES.find(([re]) => re.test(model))!;
  if (row[2] === "official") return { ...row[1], src: "official" };
  const own = (() => { try { return providerPriceOf(model); } catch { return null; } })();
  if (own && own.in > 0 && own.out > 0) return { ...own, src: "official" };
  const fam = familyKey(model), ver = parseId(model).version;
  const known: [string, Omit<Price, "src">][] = [...DEFAULT_PRICES.filter((r) => r[3]).map((r) => [r[3]!, r[1]] as [string, Omit<Price, "src">]), ...Object.entries(cfg.prices)];
  const near = known.filter(([k]) => k !== model && familyKey(k) === fam && versionCmp(parseId(k).version, ver) <= 0)
    .sort(([a], [b]) => versionCmp(parseId(b).version, parseId(a).version))[0];
  if (near && near[1].in > 0) return { ...near[1], src: "estimate" };
  return { ...row[1], src: row[2] };
}

// ---------------------------------------------------------------- ghi nhận mỗi lần gọi model
// Mọi lời gọi model trong một yêu cầu (chat, artifact, Synchro Code…) được tính cho tài khoản đang gọi.
// tap: nơi gọi muốn biết token và tiền của chính các lời gọi trong phạm vi này (Orchestra hiện số token của từng
// thành viên, giữ trần chi phí của một việc theo số thật thay vì ước lượng).
// sid / sub: lời gọi thuộc một phiên Levitate (và agent con của phiên, vd. một thành viên Orchestra): ghi thêm vào
// code_usage cho Home Studio của Prism (server/prismls.ts). turn: mốc bắt đầu lượt, để mỗi lần nhóm chạy là một agent
// con riêng như mỗi lần gọi agent con của chủ nhà gốc là một cuộc hội thoại riêng.
type UsageCtx = { uid: string; feature: string; tap?: (tokens: number, usd: number) => void; sid?: number; sub?: string;
  turn?: number };
export const usageScope = new AsyncLocalStorage<UsageCtx>();
export const withUsage = <T,>(uid: string, feature: string, fn: () => T, link?: { sid: number }) =>
  usageScope.run({ uid, feature, ...(link ? { sid: link.sid, turn: Date.now() } : {}) }, fn);

type Tok = { input: number; output: number; cacheRead: number; cacheWrite: number };
// Số token theo định dạng của từng API: Anthropic Messages, OpenAI Responses, Chat Completions (OpenAI / Gemini).
export function readTokens(u: Record<string, unknown> | undefined | null): Tok | null {
  if (!u || typeof u !== "object") return null;
  const n = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : 0);
  if ("input_tokens" in u && ("cache_read_input_tokens" in u || "cache_creation_input_tokens" in u || !("input_tokens_details" in u))) {
    // Anthropic: input_tokens không gồm phần đọc/ghi cache.
    return { input: n(u.input_tokens), output: n(u.output_tokens), cacheRead: n(u.cache_read_input_tokens), cacheWrite: n(u.cache_creation_input_tokens) };
  }
  if ("input_tokens" in u) {
    const cached = n((u.input_tokens_details as Record<string, unknown> | undefined)?.cached_tokens);
    return { input: Math.max(0, n(u.input_tokens) - cached), output: n(u.output_tokens), cacheRead: cached, cacheWrite: 0 };
  }
  if ("prompt_tokens" in u) {
    // DeepSeek báo phần đọc từ cache ở prompt_cache_hit_tokens; các hãng khác ở prompt_tokens_details.cached_tokens.
    const cached = "prompt_cache_hit_tokens" in u ? n(u.prompt_cache_hit_tokens) : n((u.prompt_tokens_details as Record<string, unknown> | undefined)?.cached_tokens);
    // Grok tính token suy nghĩ riêng, ngoài completion_tokens (chỉ có trong total_tokens): cộng phần chênh vào đầu ra.
    const think = Math.max(0, n(u.total_tokens) - n(u.prompt_tokens) - n(u.completion_tokens));
    return { input: Math.max(0, n(u.prompt_tokens) - cached), output: n(u.completion_tokens) + think, cacheRead: cached, cacheWrite: 0 };
  }
  return null;
}
/** Tiền của một yêu cầu. Bậc giá tính theo từng yêu cầu, nên không gọi với số token cộng dồn của nhiều yêu cầu. */
export function costOf(t: Tok, p: Price) {
  const r = p.long && t.input + t.cacheRead + t.cacheWrite >= p.long.from ? p.long : p;
  return (t.input * r.in + t.cacheWrite * r.in * 1.25 + t.cacheRead * r.cache + t.output * r.out) / 1e6;
}

function windows(uid: string, now: number) {
  const d = init();
  const r = d.prepare("SELECT session_start, week_anchor, override FROM usage_users WHERE user_id = ?").get(uid) as { session_start: number | null; week_anchor: number | null; override: string | null } | undefined;
  let ov: Override = {};
  try { ov = r?.override ? JSON.parse(r.override) : {}; } catch {}
  const sessionStart = r?.session_start && now < r.session_start + SESSION_MS ? r.session_start : null;
  const anchor = r?.week_anchor ?? null;
  const weekStart = anchor === null ? null : anchor + Math.floor((now - anchor) / WEEK_MS) * WEEK_MS;
  return { sessionStart, anchor, weekStart, override: ov, exists: !!r };
}

/**
 * Thời gian của một lời gọi model: start là lúc gửi yêu cầu, first là lúc chữ đầu tiên về khi lời gọi chạy dạng luồng
 * (không có với lời gọi trả một lần). Mốc kết thúc là lúc ghi bản ghi (đã có đủ câu trả lời và số token).
 */
export type CallTime = { start: number; first?: number };

export function recordUsage(model: string, usage: unknown, time?: CallTime) {
  const s = usageScope.getStore();
  const t = readTokens(usage as Record<string, unknown>);
  if (!t || (!t.input && !t.output && !t.cacheRead && !t.cacheWrite)) return;
  if (!s) {
    // Lời gọi ngoài withUsage tốn tiền thật mà không hạn mức nào thấy: phải lộ ra ở nhật ký để sửa nơi gọi.
    console.error(`[usage] lời gọi ${model} không gắn với tài khoản nào nên không được tính`,
      { input: t.input, output: t.output, stack: new Error().stack?.split("\n").slice(2, 6).join("\n") });
    return;
  }
  const now = Date.now();
  const d = init();
  const w = windows(s.uid, now);
  // Tin nhắn đầu tiên sau khi phiên cũ hết hạn bắt đầu phiên 5 giờ mới; lần dùng đầu tiên đặt mốc cho tuần.
  d.prepare(`INSERT INTO usage_users (user_id, session_start, week_anchor) VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET session_start = excluded.session_start, week_anchor = COALESCE(usage_users.week_anchor, excluded.week_anchor)`)
    .run(s.uid, w.sessionStart ?? now, w.anchor ?? now);
  const cost = costOf(t, priceOf(model));
  d.prepare("INSERT INTO usage_events (user_id, at, model, feature, input, output, cache_read, cache_write, cost) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(s.uid, now, model, s.feature, t.input, t.output, t.cacheRead, t.cacheWrite, cost);
  recordCodeTokens(s, now, model, t, thinkTokens(usage as Record<string, unknown>), false, time);
  s.tap?.(t.input + t.output + t.cacheRead + t.cacheWrite, cost);
}

/** Token suy nghĩ khi API báo riêng (đã nằm trong phần đầu ra readTokens tính). */
function thinkTokens(u: Record<string, unknown> | null | undefined): number {
  if (!u || typeof u !== "object") return 0;
  const n = (v: unknown) => (typeof v === "number" && isFinite(v) && v > 0 ? v : 0);
  const det = (k: string) => (u[k] && typeof u[k] === "object" ? u[k] as Record<string, unknown> : null);
  const r = n(det("output_tokens_details")?.reasoning_tokens) || n(det("completion_tokens_details")?.reasoning_tokens);
  if (r) return r;
  // Grok: phần suy nghĩ chỉ có trong total_tokens (xem readTokens).
  return "prompt_tokens" in u ? Math.max(0, n(u.total_tokens) - n(u.prompt_tokens) - n(u.completion_tokens)) : 0;
}

/**
 * Ghi lời gọi vào code_usage khi nó thuộc một phiên Levitate (bảng: db/migrations/009_code_usage.sql, thời gian:
 * 010_code_usage_timing.columns.json). Không đo được thời gian thì để NULL, không đoán.
 */
function recordCodeTokens(s: UsageCtx, at: number, model: string, t: Tok, think: number, plan: boolean,
  time?: CallTime) {
  if (!s.sid) return;
  const ms = time && time.start <= at ? at - time.start : null;
  const first = time?.first;
  const ttft = time && first !== undefined && first >= time.start && first <= at ? first - time.start : null;
  try {
    db().prepare(`INSERT INTO code_usage (user_id, sid, sub, at, model, input, output, cache_read, cache_write, think,
      plan, ms, ttft) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(s.uid, s.sid, s.sub ?? "", at, model, t.input, t.output, t.cacheRead, t.cacheWrite, think, plan ? 1 : 0,
        ms, ttft);
  } catch (e) {
    // Bản ghi theo phiên chỉ phục vụ thống kê: lỗi ghi không được làm hỏng lượt đang chạy.
    console.error("[usage] không ghi được token của phiên", e);
  }
}

/**
 * Token của một lượt chạy bằng gói đăng nhập (CLI của hãng báo usage cuối lượt). Gói không tính tiền API nên không vào
 * usage_events / hạn mức chi phí; chỉ ghi theo phiên khi lượt thuộc một phiên Levitate.
 */
type PlanUsage = { input: number; output: number; cacheRead?: number; cacheWrite?: number };
export function recordPlanTokens(model: string, u: PlanUsage) {
  const s = usageScope.getStore();
  if (!s?.sid || !(u.input || u.output || u.cacheRead || u.cacheWrite)) return;
  const t = { input: u.input || 0, output: u.output || 0, cacheRead: u.cacheRead || 0, cacheWrite: u.cacheWrite || 0 };
  recordCodeTokens(s, Date.now(), model, t, 0, true);
}

/** Tổng chi phí (USD) một tính năng đã dùng của một người từ mốc since (hạn mức riêng cho việc nền như embedding). */
export const featureCost = (uid: string, feature: string, since: number) =>
  (init().prepare("SELECT COALESCE(SUM(cost), 0) AS c FROM usage_events WHERE user_id = ? AND feature = ? AND at >= ?").get(uid, feature, since) as { c: number }).c;

// ---------------------------------------------------------------- hạn mức gọi API của nhà cung cấp (từ header)
export type RateInfo = { provider: string; limit: number; remaining: number; resetAt: number; at: number };
const g = globalThis as { __synchroRate?: Map<string, RateInfo> };
const rates = (g.__synchroRate ??= new Map());
// "6m0s", "1.5s", "120ms" (OpenAI) hoặc thời điểm RFC 3339 (Anthropic) → mốc thời gian.
function resetTime(v: string | null, now: number) {
  if (!v) return now + 60_000;
  const t = Date.parse(v);
  if (!isNaN(t) && /\d{4}-\d\d-\d\d/.test(v)) return t;
  let ms = 0;
  for (const [, n, u] of v.matchAll(/([\d.]+)(ms|h|m|s)/g)) ms += Number(n) * (u === "ms" ? 1 : u === "s" ? 1000 : u === "m" ? 60_000 : 3_600_000);
  return now + (ms || 60_000);
}
export function recordRate(provider: string, h: Headers) {
  const now = Date.now();
  const pick = (...k: string[]) => k.map((x) => h.get(x)).find((x) => x !== null) ?? null;
  const limit = Number(pick("anthropic-ratelimit-tokens-limit", "anthropic-ratelimit-input-tokens-limit", "x-ratelimit-limit-tokens"));
  const remaining = Number(pick("anthropic-ratelimit-tokens-remaining", "anthropic-ratelimit-input-tokens-remaining", "x-ratelimit-remaining-tokens"));
  if (!limit || !isFinite(limit) || !isFinite(remaining)) return;
  rates.set(provider, { provider, limit, remaining, resetAt: resetTime(pick("anthropic-ratelimit-tokens-reset", "anthropic-ratelimit-input-tokens-reset", "x-ratelimit-reset-tokens"), now), at: now });
}
// Gọi sau mỗi phản hồi thành công của nhà cung cấp. time: lúc gửi (và lúc có chữ đầu tiên) của lời gọi, khi nơi gọi đo.
export function noteResponse(provider: string, model: string, body: { usage?: unknown } | null, headers: Headers,
  time?: CallTime) {
  try {
    recordRate(provider, headers);
    recordUsage(`${provider}/${model}`, body?.usage, time);
  } catch (e) { console.error("[usage]", e); }
}

// ---------------------------------------------------------------- số dư API đã nạp (quản trị viên nhập)
// Hãng không có API báo số dư cho khóa, nên quản trị viên nhập số tiền đã nạp; Synchro trừ dần theo chi phí thật
// của mọi lượt gọi tới hãng đó (của mọi tài khoản) kể từ lúc nhập, để vòng tròn mức dùng báo khi sắp hết hoặc đã hết.
export type Credit = { provider: string; amount: number; since: number; spent: number; remaining: number; pct: number };
type CreditRow = { amount: number; since: number };
const creditRows = (): Record<string, CreditRow> => { try { const v = JSON.parse(getSetting("api_credit", "{}")); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
const cents = (v: number) => Math.round(v * 10000) / 10000;
export function creditOf(provider: string): Credit | null {
  const r = creditRows()[provider];
  if (!r) return null;
  const spent = (init().prepare("SELECT COALESCE(SUM(cost), 0) AS c FROM usage_events WHERE model LIKE ? AND at >= ?").get(`${provider}/%`, r.since) as { c: number }).c;
  return { provider, amount: r.amount, since: r.since, spent: cents(spent), remaining: cents(Math.max(0, r.amount - spent)), pct: r.amount > 0 ? Math.min(100, (spent / r.amount) * 100) : 100 };
}
export const credits = () => Object.keys(creditRows()).map(creditOf).filter((c): c is Credit => !!c);
/** amount: đặt lại số dư (null = bỏ theo dõi); add: nạp thêm vào số dư còn lại. */
export function setCredit(provider: string, o: { amount?: number | null; add?: number }) {
  if (!/^[a-z0-9-]{1,40}$/.test(provider)) throw new Error("Nhà cung cấp không hợp lệ.");
  const all = creditRows();
  if (o.amount === null) delete all[provider];
  else {
    const v = typeof o.amount === "number" ? o.amount : (creditOf(provider)?.remaining ?? 0) + (o.add ?? 0);
    if (!isFinite(v) || v < 0 || v > 1e7) throw new Error("Số tiền không hợp lệ.");
    all[provider] = { amount: Math.round(v * 100) / 100, since: Date.now() };
  }
  setSetting("api_credit", JSON.stringify(all));
  return creditOf(provider);
}

// ---------------------------------------------------------------- trạng thái để hiện vòng tròn và để chặn khi hết hạn mức
/** turn: phần chi phí của chính lượt người dùng (chat, code, artifact…) trong cửa sổ này, không gồm việc nền (BACKGROUND_FEATURES): vòng trong
 *  "khóa API chung" chỉ hiện khi có lượt người dùng thật sự chạy bằng khóa API, không phải khi chỉ có rút bộ nhớ / embedding chạy nền. */
export type Limit = { key: "session" | "weekly" | "daily"; used: number; turn: number; limit: number | null; pct: number; resetAt: number | null; active: boolean };
export type UsageState = { limits: Limit[]; rate: (RateInfo & { pct: number }) | null; admin: boolean; plan: string; credit: Credit | null };

function limitsFor(u: UserRow, cfg: UsageConfig, ov: Override) {
  const exempt = isAdmin(u) && !cfg.admins;
  const pick = (k: "session" | "weekly" | "daily") => (k in ov ? ov[k] ?? null : exempt ? null : cfg[k] ?? null);
  return { session: pick("session"), weekly: pick("weekly"), daily: pick("daily") };
}
/** 0 giờ UTC hôm nay: hạn mức theo ngày tính từ đây (cùng mốc với credit giọng AI). */
const utcDay = (now: number) => nextUtcDay(now) - 86_400_000;
const sumSince = (uid: string, since: number) => (init().prepare("SELECT COALESCE(SUM(cost), 0) AS c FROM usage_events WHERE user_id = ? AND at >= ?").get(uid, since) as { c: number }).c;
/** Việc nền người dùng không gửi (đặt tên, rút bộ nhớ, chưng cất: "internal"; tìm theo nghĩa: "embed"; xếp lại kết quả gọi lại; thử khóa). */
export const BACKGROUND_FEATURES = ["internal", "embed", "brain-rerank", "test"] as const;
const turnSince = (uid: string, since: number) => (init().prepare(`SELECT COALESCE(SUM(cost), 0) AS c FROM usage_events WHERE user_id = ? AND at >= ? AND feature NOT IN (${BACKGROUND_FEATURES.map(() => "?").join(", ")})`)
  .get(uid, since, ...BACKGROUND_FEATURES) as { c: number }).c;

export function usageState(u: UserRow, provider?: string): UsageState {
  const now = Date.now();
  const cfg = getConfig();
  const w = windows(u.id, now);
  const lim = limitsFor(u, cfg, w.override);
  const sUsed = w.sessionStart ? sumSince(u.id, w.sessionStart) : 0;
  const wUsed = w.weekStart !== null ? sumSince(u.id, w.weekStart) : 0;
  // Hạn mức theo ngày chỉ hiện khi đã đặt (không đặt thì không thêm một dòng "Không giới hạn" vào vòng tròn).
  const dUsed = lim.daily !== null ? sumSince(u.id, utcDay(now)) : 0;
  const r4 = (v: number) => Math.round(v * 10000) / 10000;
  const mk = (key: Limit["key"], used: number, since: number | null, limit: number | null, resetAt: number | null, active: boolean): Limit =>
    ({ key, used: r4(used), turn: since !== null && used > 0 ? r4(turnSince(u.id, since)) : 0, limit, pct: limit ? Math.min(100, (used / limit) * 100) : 0, resetAt, active });
  const r = provider ? rates.get(provider) : undefined;
  const rate = r && now - r.at < 10 * 60_000 && r.resetAt > now ? { ...r, pct: Math.min(100, Math.max(0, (1 - r.remaining / r.limit) * 100)) } : null;
  return {
    limits: [mk("session", sUsed, w.sessionStart || null, lim.session, w.sessionStart ? w.sessionStart + SESSION_MS : null, !!w.sessionStart), mk("weekly", wUsed, w.weekStart, lim.weekly, w.weekStart !== null ? w.weekStart + WEEK_MS : null, w.weekStart !== null),
      ...(lim.daily !== null ? [mk("daily", dUsed, utcDay(now), lim.daily, nextUtcDay(now), true)] : [])],
    rate, admin: isAdmin(u), plan: "API", credit: provider ? creditOf(provider) : null,
  };
}

// ---- trần chung mỗi ngày của khóa API ----
// Phần đã tiêu hôm nay của các tài khoản vừa bị xóa: xóa tài khoản dọn sạch usage_events của họ, không giữ lại con số này
// thì xóa rồi đăng ký lại là trần chung về 0.
const GONE_KEY = "usage_day_gone";
function goneSpend(day: number): number {
  try {
    const v = JSON.parse(getSetting(GONE_KEY, "{}")) as { day?: number; usd?: number };
    return v.day === day && typeof v.usd === "number" ? v.usd : 0;
  } catch (e) { console.error("[usage] không đọc được phần đã tiêu của tài khoản đã xóa", e); return 0; }
}
/** Gọi trước khi xóa dữ liệu một tài khoản (purge.ts). Chỉ giữ một con số cho cả ngày, không giữ của ai. */
export function keepDaySpend(uid: string) {
  const u = getUser(uid), day = utcDay(Date.now());
  if (u && isAdmin(u) && !getConfig().admins) return;
  const usd = sumSince(uid, day);
  if (usd > 0) setSetting(GONE_KEY, JSON.stringify({ day, usd: goneSpend(day) + usd }));
}
/** Tiền khóa API chung đã tiêu hôm nay (UTC), không gồm quản trị viên khi hạn mức không áp cho họ. */
function totalSpent(cfg: UsageConfig, now: number): number {
  const day = utcDay(now);
  const rows = init().prepare("SELECT user_id AS id, SUM(cost) AS c FROM usage_events WHERE at >= ? GROUP BY user_id")
    .all(day) as { id: string; c: number }[];
  const free = (id: string) => { const u = cfg.admins ? undefined : getUser(id); return !!u && isAdmin(u); };
  return rows.reduce((sum, r) => (free(r.id) ? sum : sum + r.c), goneSpend(day));
}
export type TotalState = { used: number; limit: number | null; pct: number; resetAt: number };
/** Trần chung hôm nay, cho trang Quản trị. */
export function totalState(): TotalState {
  const cfg = getConfig(), now = Date.now(), used = totalSpent(cfg, now);
  const pct = cfg.total === null ? 0 : cfg.total ? Math.min(100, (used / cfg.total) * 100) : 100;
  return { used: cents(used), limit: cfg.total, pct, resetAt: nextUtcDay(now) };
}

// Thông báo khi đã dùng hết hạn mức, hoặc null nếu còn dùng được: nói hạn mức nào, bao giờ hồi, và cách dùng tiếp (limitmsg.ts, H1.2).
// alt: chỗ người dùng gặp lời báo, để cách thay thế đúng với thứ họ bấm được ở đó (chat chọn tay, Tự động chưa có gói, Code, việc không có bộ chọn model).
export function overLimit(u: UserRow, alt: UsageAlt = "pick"): string | null {
  for (const l of usageState(u).limits) {
    if (l.limit !== null && l.used >= l.limit && l.resetAt) return usageLimitMsg(l.key, l.resetAt, Date.now(), alt);
  }
  // Hạn mức riêng của một người không gỡ được trần chung: trần này giữ hóa đơn của cả máy chủ.
  const cfg = getConfig(), now = Date.now();
  if (cfg.total === null || (isAdmin(u) && !cfg.admins)) return null;
  return totalSpent(cfg, now) >= cfg.total ? usageLimitMsg("total", nextUtcDay(now), now, alt) : null;
}

// ---------------------------------------------------------------- dành cho quản trị viên
export function setOverride(uid: string, ov: Override | null) {
  const clean: Override = {};
  if (ov) for (const k of ["session", "weekly", "daily"] as const) if (k in ov) clean[k] = ov[k] === null ? null : num(ov[k]) ?? undefined;
  // Khóa chung: cho / chặn riêng người này, hạng model cao nhất riêng (auth/sharedkey.ts đọc lại đúng các khóa này).
  if (ov && typeof ov.shared === "boolean") clean.shared = ov.shared;
  if (ov && isTier(ov.top)) clean.top = ov.top;
  init().prepare("INSERT INTO usage_users (user_id, override) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET override = excluded.override")
    .run(uid, ov ? JSON.stringify(Object.fromEntries(Object.entries(clean).filter(([, v]) => v !== undefined))) : null);
}
export function adminUsage(users: UserRow[]) {
  const cfg = getConfig();
  const now = Date.now();
  return users.map((u) => {
    const w = windows(u.id, now);
    const st = usageState(u);
    const tot = init().prepare("SELECT COALESCE(SUM(cost),0) AS c, COALESCE(SUM(input+cache_read+cache_write),0) AS i, COALESCE(SUM(output),0) AS o FROM usage_events WHERE user_id = ? AND at >= ?").get(u.id, now - 30 * 86_400_000) as { c: number; i: number; o: number };
    // shared: quy tắc khóa API chung đang áp cho người này (quản trị viên luôn dùng được mọi model nên null).
    return { id: u.id, email: u.email, name: u.name, admin: adminRole(u), override: w.override, limits: st.limits, month: { cost: tot.c, input: tot.i, output: tot.o }, effective: limitsFor(u, cfg, w.override), shared: adminRole(u) ? null : sharedRule(u.id) };
  });
}
// Bảng giá đang áp dụng cho các model đang bật.
export const priceTable = (models: string[]) => { const cfg = getConfig(); return models.map((m) => ({ model: m, ...priceOf(m, cfg) })); };

// Chi tiết 30 ngày cho trang Cài đặt → Usage: theo model, theo tính năng, theo ngày (múi giờ của người xem do client gửi).
export function usageDetails(uid: string, tzOffsetMin = 0) {
  const d = init();
  const since = Date.now() - 30 * 86_400_000;
  const byModel = d.prepare(`SELECT model, COUNT(*) AS calls, SUM(input) AS input, SUM(output) AS output, SUM(cache_read) AS cacheRead, SUM(cache_write) AS cacheWrite, SUM(cost) AS cost
    FROM usage_events WHERE user_id = ? AND at >= ? GROUP BY model ORDER BY cost DESC`).all(uid, since) as { model: string; calls: number; input: number; output: number; cacheRead: number; cacheWrite: number; cost: number }[];
  const byFeature = d.prepare("SELECT feature, COUNT(*) AS calls, SUM(cost) AS cost FROM usage_events WHERE user_id = ? AND at >= ? GROUP BY feature ORDER BY cost DESC").all(uid, since) as { feature: string; calls: number; cost: number }[];
  const off = Math.max(-840, Math.min(840, Math.round(tzOffsetMin))) * 60_000;
  const rows = d.prepare("SELECT at, model, feature, cost, input + cache_read + cache_write AS i, output AS o FROM usage_events WHERE user_id = ? AND at >= ?").all(uid, since) as { at: number; model: string; feature: string; cost: number; i: number; o: number }[];
  const day = (t: number) => Math.floor((t - off) / 86_400_000);
  const today = day(Date.now());
  // calls: lượt gọi model theo hãng (không tính lời gọi nội bộ như đặt tên đoạn chat, rút bộ nhớ, thử khóa).
  const days = Array.from({ length: 30 }, (_, k) => ({ day: (today - 29 + k) * 86_400_000 + off, cost: 0, input: 0, output: 0, calls: {} as Record<string, number> }));
  for (const r of rows) {
    const k = day(r.at) - (today - 29);
    if (k < 0 || k >= 30) continue;
    days[k].cost += r.cost; days[k].input += r.i; days[k].output += r.o;
    if (r.feature !== "internal" && r.feature !== "test") { const v = vendorOf(r.model); days[k].calls[v] = (days[k].calls[v] ?? 0) + 1; }
  }
  const cfg = getConfig();
  return { byModel: byModel.map((m) => ({ ...m, price: priceOf(m.model, cfg) })), byFeature, days, dayOf: (t: number) => day(t) - (today - 29) };
}
