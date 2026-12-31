// Gói subscription trong Synchro (ADR 0001): model của gói hiện trong bộ chọn model của chính người đã đăng nhập,
// lượt chat chạy qua engine CLI (nối tiếp phiên bằng resume), hạn mức của gói (phiên 5 giờ, tuần) cho vòng tròn mức dùng.
// Khóa model: "sub-claude/sonnet", "sub-codex/gpt-6.1-sol", "sub-agy/gemini-3-pro", "sub-grok/grok-4.7" ("default" = model mặc định của gói).
// Bộ chọn model gộp theo hãng (Claude, ChatGPT, Gemini, Grok; DeepSeek chỉ có khóa API): đã đăng nhập gói thì nhóm hiện model của gói; gói hết hạn mức thì
// Synchro KHÔNG tự chuyển sang khóa API mà hỏi người dùng. Đồng ý thì nhóm đó hiện model của khóa API cho tới khi gói hồi lại.
import "server-only";
import { notConnectLink } from "../composio";
import crypto from "node:crypto";
import path from "node:path";
import { db, type UserRow } from "../authstore";
import { quickLimit, runAge, turnsTotal } from "../runs";
import { acquire, firstWord, holdsSlot, noteRefused, queuedOf, queueLimit, withSlot } from "../turngate";
import {
  ALL, clampEffort, effortsFor, equivalentModel, isEffort, NO_CAP, splitKey, vendorOf, type Effort, type ProviderInfo,
} from "../../shared/catalog";
import { effortLevels, fromVendor } from "../../shared/effortlevels";
import { canModel } from "../authstore";
import { catalog, shownModels } from "../providers";
import { engineFor } from "./selector";
import { classifyTurn, claudeCli, cliBehind, noteCliOutcome } from "./cliupdate";
import { claudeName, type ClaudeIds, type ClaudeLine } from "./climodels";
import { forgetRefused, notePlan, plansReadBy } from "../modelreg";
import {
  clearRelogin, engineEnvReady, ensureScopeDir, everLoggedIn, loginRefused, loginTime, markRelogin, needsRelogin,
  safeScope, scopeDir, status,
} from "./cli_auth";
import { agyUsage } from "./agyusage";
import {
  CLAUDE_PLAN_WINDOW, clearBlocks, forgetLimits, isGeminiId, OTHER_GROUP, readBlock, readLimits, sameLogin, saveBlock,
  saveLimits, wholePlan, type PlanStep as WaitStep,
} from "./planstore";
import { prettyGrok } from "../providers";
import {
  CLIS, type Cli, engineHome, find, listEngineDir, makeDir, removeDir, removeSessionFiles, sessionLeft, spawnCli,
  watchSessionsNow, writeEngineFile,
} from "./cli_runtime";
import type { Attachment, LiveAddr, PlanStep, RateWindow, TurnRequest, WebSource } from "./engine";
import { friendlyError, needsNewerCli, noteOddRefusal, redact, retryAfterMs } from "./errors";
import { agyNativeImages, nativeStamp, removeFile, type ImgFile } from "./imagefiles";
import { stalled as leadIn } from "../stall";
import { stallOf, waitText, watchLimits, type WatchState } from "./watchdog";
import { CONT_JOB, helperVerdict, JOB_VIA, THROTTLED_JOBS } from "./helperquota";
import { codexServerRpc, prestartCodexServer } from "./codex_server";
import { touchTools } from "./cli_pool";
import { dropLiveBridge } from "../mcpbridge";
import { CODE_AGENT, refusedScope } from "../../shared/codemodels";
import { parseId } from "../../shared/modelrules";
import { holdLater, runLater } from "./later";
import type { Stage } from "../../shared/stage";
import { recordPlanTokens } from "../usage";
import { AGY_GROUPS } from "../../shared/usagenext";

export const SUB_PREFIX = "sub-";
export const subCli = (key: unknown): Cli | null => {
  if (typeof key !== "string") return null;
  const p = splitKey(key).provider;
  const c = p.startsWith(SUB_PREFIX) ? p.slice(SUB_PREFIX.length) : "";
  return (CLIS as string[]).includes(c) ? (c as Cli) : null;
};

/** Tên gói, hãng (để hiện logo), và model mặc định khi chưa đọc được danh sách thật. */
export const SUB: Record<Cli, { name: string; vendor: "anthropic" | "openai" | "google" | "xai"; label: string; fallback: { id: string; name: string }[] }> = {
  // Claude Code nhận tên gọi tắt fable / opus / sonnet / haiku và tự dùng bản mới nhất gói được phép (Fable có thể cần usage credits).
  claude: { name: "Claude", vendor: "anthropic", label: "Claude · Your plan", fallback: [{ id: "fable", name: "Claude Fable" }, { id: "opus", name: "Claude Opus" }, { id: "sonnet", name: "Claude Sonnet" }, { id: "haiku", name: "Claude Haiku" }] },
  codex: { name: "ChatGPT", vendor: "openai", label: "ChatGPT · Your plan", fallback: [{ id: "default", name: "ChatGPT (plan default)" }] },
  agy: { name: "Gemini", vendor: "google", label: "Gemini · Your plan", fallback: [{ id: "default", name: "Gemini (plan default)" }] },
  grok: { name: "Grok", vendor: "xai", label: "Grok · Your plan", fallback: [{ id: "default", name: "Grok (plan default)" }] },
};

// ---------------------------------------------------------------- codex app-server (JSON-RPC qua stdio)
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
/** Gọi vài phương thức của `codex app-server` (danh sách model, gói, hạn mức). Có app-server sống lâu của tài khoản (codex_server.ts, G2.3) thì gửi qua đó,
 *  không thì (tắt, hết chỗ, thiếu bộ nhớ) mở một tiến trình riêng rồi tắt như trước. */
export async function codexRpc(scope: string, calls: { method: string; params?: Json }[], timeoutMs = 20_000): Promise<(Json | null)[]> {
  const bin = find("codex");
  const out: (Json | null)[] = calls.map(() => null);
  if (!bin) return out;
  const env = await engineEnvReady("codex", scope);
  // Chưa từng đăng nhập ChatGPT (đang xem trạng thái đăng nhập): chỉ dùng app-server có sẵn, không khởi động một cái giữ 10 phút cho tài khoản chưa dùng tới.
  const shared = await codexServerRpc(env, path.join(engineHome(), "work", safeScope(scope)), calls, timeoutMs, everLoggedIn("codex", scope)).catch(() => null);
  if (shared) return shared;
  const work = path.join(engineHome(), "work");
  await makeDir(work);
  const p = spawnCli(bin, ["app-server"], { env, cwd: work, timeoutMs });
  const send = (o: Json) => p.write(JSON.stringify({ jsonrpc: "2.0", ...o }) + "\n");
  send({ id: 0, method: "initialize", params: { clientInfo: { name: "synchro", version: "1.0" } } });
  send({ method: "initialized" });
  calls.forEach((c, i) => send({ id: i + 1, method: c.method, params: c.params ?? {} }));
  let left = calls.length;
  for await (const l of p.lines) {
    let j: Json;
    try { j = JSON.parse(l); } catch { continue; }
    if (typeof j.id === "number" && j.id > 0 && j.id <= calls.length) {
      out[j.id - 1] = j.result ?? null;
      if (--left === 0) break;
    }
  }
  p.kill();
  await p.done;
  return out;
}

// ---------------------------------------------------------------- danh sách model của gói
/**
 * Model của gói. variants: biến thể theo mức effort mà CLI tách thành model riêng (agy: gemini-3.8-flash-low / -medium / -high);
 * efforts: các mức effort model hỗ trợ (codex: supportedReasoningEfforts); real: model thật mà tên gọi tắt của Claude
 * Code đang chạy ("opus" → "claude-opus-5-5"), không biết chắc thì không có.
 */
type PlanModel = { id: string; name: string; variants?: Record<string, string>; efforts?: string[]; real?: string };
type G = {
  /**
   * src: đầu ra danh sách model của CLI lúc đọc (agy): khác đi là đọc lại ngay, không chờ hết hạn nhớ. raw: đúng danh
   * sách CLI vừa trả. thin: danh sách mất quá nửa một lúc từ lúc nào; v khi đó còn kèm các model vừa vắng.
   */
  models: Map<string, { at: number; v: PlanModel[]; src?: string; raw: PlanModel[]; thin?: number }>;
  /** Lần hỏi hạn mức gần nhất của tiến trình này, kể cả lần không đọc được số. 0: số đang có đã cũ, hỏi lại ngay. */
  asked: Map<string, number>;
  /** Model thật mà tên gọi tắt của Claude Code đang trỏ tới, theo từng tài khoản ("opus" → "claude-opus-5-5"). */
  resolved: Map<string, Record<string, string>>;
  /** Bản Claude Code mà resolved được ghi khi chạy: đổi bản thì tên gọi tắt có thể đã trỏ sang model khác. */
  resolvedVer?: string | null;
  /** Đang đọc hạn mức của agy (mỗi tài khoản một lượt một lúc). */
  agyBusy: Map<string, Promise<void>>;
};
const g: G = ((globalThis as { __synchroSubs?: G }).__synchroSubs ??= {
  models: new Map(), asked: new Map(), resolved: new Map(), agyBusy: new Map(),
});
g.resolved ??= new Map();
g.asked ??= new Map();
g.agyBusy ??= new Map();
const MODELS_TTL = 10 * 60_000;
// Danh sách mất quá nửa một lúc có thể là đọc cụt: giữ các model vừa vắng chừng này (mỗi phút đọc lại một lần) rồi mới
// tin.
const THIN_MS = 30 * 60_000;

const EFFORT_SUFFIX = /-(minimal|extra-low|low|medium|high|xhigh|max)$/;
const pretty = (id: string) => id.split("-").map((w) => (/^gpt$/i.test(w) ? "GPT" : w[0].toUpperCase() + w.slice(1))).join(" ");

/**
 * `agy models` in "mã<TAB>Tên" mỗi dòng (sau dòng "Fetching available models..."). Hiện đủ mọi model gói Google cấp qua Antigravity
 * (như chính agy): model Gemini trước, rồi model Claude / GPT mà Antigravity cung cấp kèm (tên có "(Antigravity)" để phân biệt với
 * model của gói Claude / ChatGPT; hạn mức tính riêng nhóm Claude / GPT của gói Google). Các biến thể theo effort (…-low / -medium /
 * -high) gộp thành một model; effort chọn ở mục Effort riêng và đổi sang đúng biến thể (--model <mã>) khi chạy.
 */
export function agyModels(lines: string[]): PlanModel[] {
  const byBase = new Map<string, PlanModel>();
  for (const raw of lines) {
    const [id, label = ""] = raw.split("\t").map((x) => x.trim());
    if (!/^[a-z][\w.-]*$/i.test(id ?? "") || /^(fetching|error|warning|please)$/i.test(id)) continue;
    const m = EFFORT_SUFFIX.exec(id);
    const base = m ? id.slice(0, m.index) : id;
    const plain = label ? label.replace(/\s*\((minimal|extra low|low|medium|high|xhigh|max|thinking)\)\s*$/i, "") : pretty(base);
    const name = isGeminiId(base) ? plain : `${plain} (Antigravity)`;
    const cur = byBase.get(base) ?? { id: base, name, variants: {} };
    if (m) cur.variants![m[1]] = id; else cur.variants!.default = id;
    byBase.set(base, cur);
  }
  const list = [...byBase.values()];
  return [...list.filter((x) => isGeminiId(x.id)), ...list.filter((x) => !isGeminiId(x.id))];
}
/** Model Gemini của gói Google (khác nhóm Claude / GPT mà Antigravity cung cấp kèm, có hạn mức riêng). */
export { isGeminiId };

async function detectModels(cli: Cli, scope: string, agyLines?: string[]): Promise<PlanModel[]> {
  if (cli === "agy") {
    const list = agyModels(agyLines ?? []);
    return list.length ? list : SUB.agy.fallback;
  }
  if (cli === "grok") {
    // `grok models` (đọc cùng lúc kiểm tra đăng nhập): model mặc định của gói trước.
    const list = (agyLines ?? []).map((id) => ({ id, name: prettyGrok(id) }));
    return list.length ? list : SUB.grok.fallback;
  }
  if (cli === "codex") {
    const [r] = await codexRpc(scope, [{ method: "model/list" }]).catch(() => [null]);
    const list = ((r?.data ?? []) as Json[]).filter((m) => !m.hidden && typeof (m.id ?? m.model) === "string").map((m) => ({
      id: String(m.id ?? m.model), name: String(m.displayName ?? m.id).replace(/^GPT-([\d.]+)-/, "GPT-$1 "),
      efforts: Array.isArray(m.supportedReasoningEfforts) ? (m.supportedReasoningEfforts as Json[]).map((e) => String(e.reasoningEffort ?? e)).filter(Boolean) : undefined,
    }));
    return list.length ? list : SUB.codex.fallback;
  }
  // Claude Code tự đổi tên gọi tắt thành model thật: lấy model đã thấy ở lượt chat trước (chạy bằng đúng bản CLI này),
  // không thì model mới nhất mà bản đang cài biết. Không lấy từ danh sách của khóa API: hãng đã có Opus 5.6 mà CLI cũ
  // vẫn chạy Opus 5.5 thì tên "5.6" là sai. Không biết chắc thì hiện tên chung, không ghi số.
  const { ver, ids } = await claudeInfo();
  if (g.resolvedVer && g.resolvedVer !== ver) g.resolved.clear();
  g.resolvedVer = ver;
  const seen = g.resolved.get(`claude:${scope}`) ?? {};
  return SUB.claude.fallback.map((m) => {
    const real = seen[m.id] ?? ids?.[m.id as ClaudeLine];
    return real ? { id: m.id, name: claudeName(real), real: real.replace(/\[1m\]$/i, "") } : m;
  });
}
const CLAUDE_WAIT_MS = 3000;
/**
 * Bản Claude Code đang cài và các model nó biết. Lần đầu của mỗi bản phải đọc cả tệp chạy: quá CLAUDE_WAIT_MS thì trả
 * lời trước với tên chung, đọc xong thì bỏ danh sách đã nhớ để lần mở bộ chọn sau có tên đúng.
 */
async function claudeInfo(): Promise<{ ver: string | null; ids: ClaudeIds | null }> {
  const job = claudeCli();
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((r) => { timer = setTimeout(() => r(null), CLAUDE_WAIT_MS); });
  const hit = await Promise.race([job, late]);
  clearTimeout(timer);
  if (hit) return hit;
  void job.then(() => forgetLists("claude"), (e) => console.warn("[subs] Claude Code:", (e as Error).message));
  return { ver: g.resolvedVer ?? null, ids: null };
}

const VARIANT_ALIAS: Record<string, string> = { "extra-low": "minimal" };
/**
 * Các mức nỗ lực chọn được cho một model của gói. Codex báo mức của từng model; agy tách mỗi mức thành một biến thể (chỉ
 * có một biến thể thì không có gì để chọn), model Gemini không tách thì nhận --effort, model hãng khác của agy thì không;
 * Claude Code và Grok theo bảng của hãng, tính theo model thật mà tên gọi tắt đang trỏ tới.
 */
export function planEfforts(cli: Cli, m: PlanModel): Effort[] {
  const split = Object.keys(m.variants ?? {}).filter((k) => k !== "default");
  if (split.length > 1) return fromVendor(split.map((k) => VARIANT_ALIAS[k] ?? k));
  if (split.length || (cli === "agy" && !isGeminiId(m.id) && m.id !== "default")) return [];
  return effortLevels(SUB[cli].vendor, m.real ?? m.id, m.efforts?.length ? m.efforts : undefined);
}
/** Model CLI thật sự chạy cho một model gói và mức effort: agy đổi sang biến thể đúng mức; không có biến thể thì truyền effort riêng. */
export function resolvePlanModel(cli: Cli, uid: string, id: string, effort?: string): { model?: string; effort?: string } {
  const pm = g.models.get(`${cli}:${uid}`)?.v.find((m) => m.id === id);
  const v = pm?.variants && Object.keys(pm.variants).some((k) => k !== "default") ? pm.variants : null;
  if (!v) {
    // Mức gần nhất trong các mức model này nhận; model không có mức nào thì không gửi (Synchro "extra" = xhigh của hãng,
    // cli_engines.ts đổi tên lúc chạy).
    const ok = pm ? planEfforts(cli, pm) : effortLevels(SUB[cli].vendor, id);
    let e: string | undefined = isEffort(effort) ? (ok.length ? clampEffort(effort, NO_CAP, ok) : undefined) : effort;
    // agy: model Claude / GPT qua Antigravity không nhận --effort (agy 1.4.11 dừng lượt: "--effort is not supported for model").
    if (cli === "agy" && !isGeminiId(id)) e = undefined;
    return { model: pm?.variants?.default ?? (id && id !== "default" ? id : undefined), effort: e };
  }
  // Biến thể gần nhất với mức đã chọn, theo thứ tự ưu tiên.
  const near: Record<string, string[]> = {
    minimal: ["minimal", "extra-low", "low", "medium"], low: ["low", "minimal", "extra-low", "medium"],
    high: ["high", "xhigh", "medium"], extra: ["xhigh", "high", "max"], max: ["max", "xhigh", "high"],
    ultra: ["ultra", "max", "xhigh", "high"],
  };
  const want = near[effort ?? ""] ?? ["medium", "default", "high", "low"];
  const pick = want.map((w) => v[w]).find(Boolean) ?? v.default ?? Object.values(v)[0];
  return { model: pick };
}

const VENDOR_CLI: Record<string, Cli> = { anthropic: "claude", openai: "codex", google: "agy", xai: "grok" };
/** Model khóa API mà người dùng đã đồng ý dùng thay gói của hãng đó (hộp hỏi khi hết hạn mức, còn hiệu lực). */
export const apiAgreed = (uid: string, key: string) => {
  const cli = VENDOR_CLI[key.split("/")[0]];
  return !!cli && !!apiOptIn(uid, cli);
};
/** Thứ tự các hãng trong bộ chọn model. DeepSeek không có gói đăng nhập (chỉ khóa API). */
export const VENDORS = ["anthropic", "openai", "google", "xai", "deepseek"] as const;

/** Model của gói (đã đăng nhập, không cần đăng nhập lại), đọc lại tối đa 10 phút một lần. */
async function planModels(cli: Cli, u: UserRow, note = false, asRead = false) {
  if (!find(cli) || !everLoggedIn(cli, u.id)) return null;
  const s = await status(cli, u.id, { stale: true }).catch(() => null);
  if (!s) return null;
  const list = (ms: PlanModel[]) => ms.map((m) => {
    // Hạn mức riêng của một model (tuần · Opus): chỉ model đó tạm nghỉ, các model khác của gói vẫn dùng được.
    const own = modelBlock(cli, u.id, m.id), plan = planBlock(cli, u.id);
    const efforts = planEfforts(cli, m), same = efforts.join() === effortsFor(SUB[cli].vendor).join();
    return { key: `${SUB_PREFIX}${cli}/${m.id}`, id: m.id, name: m.name, ...(m.real ? { real: m.real } : {}),
      ...(same ? {} : { efforts }),
      ...(own && own !== plan ? { blockedUntil: own } : {}) };
  });
  // Hãng từ chối đăng nhập: nhóm vẫn ở lại bộ chọn model kèm ghi chú đăng nhập lại (từng biến mất hẳn, người dùng không biết chuyện gì xảy ra).
  // Chạy CLI đọc danh sách lúc này cũng vô ích nên dùng danh sách đã biết.
  if (s.relogin) return list(g.models.get(`${cli}:${u.id}`)?.v ?? SUB[cli].fallback);
  if (!s.loggedIn) return null;
  // Đọc lại khi hết hạn nhớ, hoặc khi người dùng vừa đăng nhập lại sau lần đọc trước.
  const k = `${cli}:${u.id}`, hit = g.models.get(k);
  // agy, grok: trạng thái (`… models`, đọc lại mỗi phút) cho biết danh sách hiện tại — hãng đổi danh sách (vd. gói chuyển từ dùng thử
  // sang trả phí) thì cập nhật ngay.
  const src = cli === "agy" || cli === "grok" ? (s.models ?? []).join("\n") : undefined;
  const same = hit && hit.at > loginTime(cli, u.id) && (src === undefined || hit.src === src) ? hit : undefined;
  const fresh = same && Date.now() - same.at < MODELS_TTL;
  // Danh sách của đúng lần đăng nhập này chỉ quá hạn: dùng ngay, đọc lại ở nền. Đọc lại phải hỏi CLI vài giây, từng bắt
  // câu hỏi đầu tiên sau mỗi 10 phút nghỉ phải chờ. Quá một ngày thì đọc rồi mới trả lời.
  if (same && !fresh && !asRead && readable(same.v) && Date.now() - same.at < 24 * 3600_000) {
    runLater(`models:${k}`, () => planModels(cli, u, note, true));
    return list(same.v);
  }
  const read = fresh ? same.v : await detectModels(cli, u.id, s.models);
  // CLI không trả danh sách (treo, lỗi mạng): giữ danh sách đọc được gần nhất của đúng lần đăng nhập này rồi đọc lại
  // sau một phút. Thay nó bằng mục "mặc định" thì lựa chọn tay của người dùng bị chuyển đi vĩnh viễn vì một lần đọc hụt.
  const prev = hit && hit.at > loginTime(cli, u.id) ? hit : undefined, blank = !fresh && !readable(read);
  // Cụt cũng vậy: bộ chọn chuyển lựa chọn tay của người dùng ngay khi model vắng, mà không ai trả lại nó được. Model bị
  // hãng từ chối thật thì danh sách đã nhớ bị quên (modelnow.ts), nên danh sách mới được tin ngay.
  const lost = fresh || blank || !prev ? []
    : prev.v.filter((m) => m.id !== "default" && !read.some((x) => x.id === m.id));
  const since = lost.length && (prev!.thin || lost.length * 2 > prev!.v.length) ? prev!.thin ?? Date.now() : undefined;
  const thin = since !== undefined && Date.now() - since < THIN_MS;
  const models = blank && prev ? prev.v : thin ? [...read, ...lost] : read;
  const soon = Math.max(Date.now() - MODELS_TTL + 60_000, loginTime(cli, u.id) + 1);
  if (!fresh) {
    g.models.set(k, { at: blank || thin ? soon : Date.now(), v: models, src, raw: blank ? models : read,
      ...(thin ? { thin: since } : {}) });
  }
  // Gói của thành viên có thể có model mà gói của quản trị viên không có (GPT-6.3 Astra ở gói cao hơn): ghi vào sổ
  // model từ chính danh sách vừa đọc, không gọi thêm gì. Người mà sổ model tự đọc gói thì lượt dò ghi.
  if (!fresh && !blank && note && !plansReadBy(u.id)) {
    // Hết hạn mức thì hãng có thể bớt model trong danh sách: không kết luận là gói mất chúng.
    try { notePlan(`${SUB_PREFIX}${cli}`, read, u.id, !planBlock(cli, u.id)); } catch (e) {
      console.error(`[models] ghi gói ${cli} của thành viên:`, (e as Error).message);
    }
  }
  return list(asRead ? g.models.get(k)?.raw ?? models : models);
}

/** Danh sách thật của gói, không phải mục "mặc định" dùng khi CLI chưa trả danh sách. */
const readable = (ms: { id: string }[]) => ms.some((m) => m.id !== "default");
/**
 * Danh sách đang nhớ của gói đã đọc được mà không còn model này. Không gọi CLI nào: lượt chat hỏi trước khi chạy. Hết
 * hạn mức thì hãng có thể bớt model, chưa đăng nhập lại thì danh sách là bản cũ: cả hai không nói gì về việc gỡ model.
 */
export function planLacks(uid: string, key: string): boolean {
  const cli = subCli(key), v = cli ? g.models.get(`${cli}:${uid}`)?.v : undefined;
  // "default" là mục dùng khi CLI chưa trả danh sách, không phải một model của hãng.
  const id = splitKey(key).id;
  return !!cli && !!v && id !== "default" && readable(v) && !v.some((m) => m.id === id) && !planBlock(cli, uid)
    && !needsRelogin(cli, uid);
}

/**
 * Model của gói theo đăng nhập của một người (sổ model đọc bằng đăng nhập của quản trị viên để biết gói có model mới):
 * đúng danh sách CLI trả, sổ có luật riêng cho model vắng.
 */
export const planModelsFor = (cli: Cli, u: UserRow) => planModels(cli, u, false, true);

/**
 * Nhóm model theo hãng cho bộ chọn model. api: các nhóm khóa API (đã lọc theo model quản trị viên cho hiện).
 * Nhóm của hãng có gói đã đăng nhập hiện model của gói, trừ khi người dùng đã đồng ý dùng khóa API thay gói (tới khi gói hồi lại).
 */
export async function mergedProviders(u: UserRow, api: ProviderInfo[]): Promise<ProviderInfo[]> {
  const out: ProviderInfo[] = [];
  const used = new Set<string>();
  const clis = VENDORS.map((v) => VENDOR_CLI[v]).filter(Boolean);
  // Hỏi các gói cùng lúc, tối đa hai CLI một lần (máy 2 nhân); thứ tự nhóm vẫn theo VENDORS.
  const plans = new Map<Cli, Awaited<ReturnType<typeof planModels>>>(), left = [...clis];
  const worker = async () => {
    for (let cli = left.shift(); cli; cli = left.shift()) plans.set(cli, await planModels(cli, u, true));
  };
  await Promise.all([worker(), worker()]);
  for (const vendor of VENDORS) {
    const cli = VENDOR_CLI[vendor];
    const ap = api.find((p) => p.id === vendor) ?? api.find((p) => p.kind === vendor && !used.has(p.id));
    if (ap) used.add(ap.id);
    const models = plans.get(cli) ?? null;
    if (!models?.length) { if (ap) out.push({ ...ap, source: "api" }); continue; }
    const plan = {
      cli, models, blockedUntil: planBlock(cli, u.id), usingApiUntil: apiOptIn(u.id, cli),
      relogin: needsRelogin(cli, u.id), hasApi: !!ap?.models.length, refused: loginRefused(cli, u.id),
    };
    const name = ap?.name ?? SUB[cli].name;
    if (plan.usingApiUntil && ap?.models.length) out.push({ ...ap, name, source: "api", plan });
    else out.push({ id: ap?.id ?? vendor, name, kind: SUB[cli].vendor, models, source: "plan", plan });
  }
  for (const p of api) if (!used.has(p.id)) out.push({ ...p, source: "api" });
  return out;
}

// ---------------------------------------------------------------- agent viết code của gói (Synchro Code)
/** Tên gói của tài khoản khi đã biết (Claude: claude auth status; Codex: account/read lúc đọc hạn mức). */
async function planName(cli: Cli, uid: string): Promise<string | null> {
  const s = await status(cli, uid, { stale: true }).catch((e) => {
    console.warn("[subs] trạng thái gói", cli, (e as Error).message);
    return null;
  });
  return s?.plan ?? readLimits(cli, uid)?.plan ?? null;
}
// Lời từ chối được nhớ một ngày: gói vừa nâng mà Synchro chưa thấy tên gói đổi (Codex chỉ biết tên gói khi đọc hạn mức)
// thì hôm sau vẫn tự thử lại agent.
const NO_AGENT_MS = 24 * 3600_000;
/** Một lời từ chối đã ghi, kèm dấu để xét lại: lúc ghi, lần đăng nhập gói, tên gói lúc đó. */
type NoAgent = { at: number; login: number; plan: string | null };
// Lưu trong cơ sở dữ liệu (bảng settings, một dòng mỗi tài khoản mỗi gói; khóa "" là cả agent, khóa khác là mã model)
// để khởi động lại hay deploy không làm mọi tài khoản bị gói từ chối thêm một lượt và thấy lại lời báo đổi model.
const noAgentKey = (cli: Cli, uid: string) => `code_noagent:${cli}:${uid}`;
function readNoAgent(cli: Cli, uid: string): Record<string, NoAgent> {
  const row = db().prepare("SELECT value FROM settings WHERE key = ?").get(noAgentKey(cli, uid)) as
    { value: string } | undefined;
  if (!row) return {};
  try { return JSON.parse(row.value) as Record<string, NoAgent>; } catch (e) {
    console.warn("[subs] bản ghi gói từ chối agent hỏng, bỏ", cli, (e as Error).message);
    return {};
  }
}
function writeNoAgent(cli: Cli, uid: string, v: Record<string, NoAgent>) {
  const d = db(), k = noAgentKey(cli, uid);
  if (!Object.keys(v).length) { d.prepare("DELETE FROM settings WHERE key = ?").run(k); return; }
  d.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(k, JSON.stringify(v));
}
/**
 * Gói của tài khoản không dùng được agent viết code của hãng: "all" cả agent, hoặc mã các model gói hãng đã từ chối
 * riêng. Biết trước không cần gọi hãng: Claude Free không có Claude Code (tên gói ở claude auth status). Còn lại là
 * lời từ chối đã ghi (noteNoAgent), hết hiệu lực khi đăng nhập lại, gói đổi tên hoặc sau một ngày.
 */
export async function agentBlock(cli: Cli, uid: string): Promise<"all" | string[]> {
  const plan = await planName(cli, uid);
  if (cli === "claude" && plan && /free/i.test(plan)) return "all";
  const login = loginTime(cli, uid), now = Date.now(), all = readNoAgent(cli, uid), live: Record<string, NoAgent> = {};
  for (const [id, r] of Object.entries(all)) {
    if (now - r.at <= NO_AGENT_MS && r.login === login && r.plan === plan) live[id] = r;
  }
  if (Object.keys(live).length !== Object.keys(all).length) writeNoAgent(cli, uid, live);
  return "" in live ? "all" : Object.keys(live);
}
/** Ghi lời từ chối vì gói không gồm agent (id null) hay không gồm model này: lượt sau đi thẳng tới model thường. */
export async function noteNoAgent(cli: Cli, uid: string, id: string | null) {
  const plan = await planName(cli, uid);
  const rec: NoAgent = { at: Date.now(), login: loginTime(cli, uid), plan };
  writeNoAgent(cli, uid, { ...readNoAgent(cli, uid), [id ?? ""]: rec });
}

/** Model API tương đương để đề nghị khi gói hết hạn mức (model quản trị viên cho hiện và người dùng được dùng). */
export async function apiEquivalent(u: UserRow, key: string): Promise<string | null> {
  const vendor = vendorOf(key), main = shownModels();
  const cands = (await catalog()).filter((p) => p.kind === vendor).flatMap((p) => p.models)
    .filter((m) => (main.includes(ALL) || main.includes(m.key)) && canModel(u, m.key));
  return equivalentModel(key, cands);
}

/** Tên hiển thị của một khóa model API ("anthropic/claude-haiku-5-5" → "Claude Haiku 5.5"). */
export async function apiModelName(key: string | null) {
  if (!key) return null;
  return (await catalog()).flatMap((p) => p.models).find((m) => m.key === key)?.name ?? null;
}

/** Người dùng có được dùng model gói này không (đã đăng nhập CLI đó). */
export async function ownsSub(u: UserRow, key: string) {
  const cli = subCli(key);
  return !!cli && !!find(cli) && !!(await status(cli, u.id, { stale: true }).catch(() => null))?.loggedIn;
}
export const forgetSubModels = (cli: Cli, uid: string) => g.models.delete(`${cli}:${uid}`);
/** CLI vừa đổi bản: danh sách model của gói đọc lại bằng bản mới cho mọi tài khoản. */
export const forgetAllSubModels = (cli: Cli) => {
  forgetLists(cli);
  forgetRefused(`${SUB_PREFIX}${cli}`);
  // Model thật của tên gọi tắt là của bản cũ: bản mới có thể trỏ sang model mới hơn.
  if (cli === "claude") { g.resolved.clear(); g.resolvedVer = null; }
};
function forgetLists(cli: Cli) {
  for (const k of [...g.models.keys()]) if (k.startsWith(`${cli}:`)) g.models.delete(k);
}

// ---------------------------------------------------------------- hạn mức của gói
// Cách các hãng đặt lại hạn mức (theo tài liệu của hãng và dữ liệu chính CLI báo về):
// - Claude (Pro, Max): phiên 5 giờ bắt đầu từ tin nhắn đầu tiên khi phiên trước đã hết; hạn mức tuần đặt lại vào một mốc cố định
//   mỗi tuần riêng cho từng tài khoản (Max có thêm hạn mức tuần riêng theo model). Claude Code báo utilization và resetsAt từng cửa sổ.
// - ChatGPT (Codex): Plus có phiên 5 giờ cuốn chiếu và hạn mức tuần; các gói Pro chỉ có hạn mức tuần; gói khác có thể
//   tính theo tháng. codex app-server báo primary / secondary { usedPercent, windowDurationMins, resetsAt }; model có
//   hạn mức riêng nằm ở rateLimitsByLimitId, cùng dạng, kèm limitName.
// - Gemini (Antigravity): Pro và Ultra hồi quota mỗi 5 giờ cho tới khi chạm hạn mức tuần; gói khác chỉ có hạn mức tuần.
//   Quota tách hai nhóm: model Gemini, và model Claude / GPT; đọc bằng `agy usage` hay bảng /usage (agyusage.ts).
// - Grok (SuperGrok, X Premium+): hạn mức cuốn chiếu nhưng Grok CLI không báo còn bao nhiêu; chỉ biết khi hãng báo đã chạm giới hạn.
// Mốc đặt lại luôn lấy từ hãng. Khi mốc đã qua mà chưa có số mới: phiên 5 giờ về 0% và bắt đầu lại ở tin nhắn sau;
// hạn mức tuần về 0% và mốc kế tiếp là đúng một tuần sau mốc cũ.
export type WindowKind = "session" | "weekly" | "other";
export type PlanWindow = RateWindow & { label: string; kind: WindowKind; group?: string; idle?: boolean };
/**
 * at: lúc hãng trả các số đang hiện. reading: đang đọc số mới ở nền, hỏi lại sau ít giây là có.
 * setup: CLI đang chờ người dùng hoàn tất bước làm quen (agy) nên chưa đọc được hạn mức. step: mọi việc CLI chờ người
 * dùng làm (planstore.ts), gồm cả bước làm quen.
 * ranAt: lần gần nhất gói chạy được một lượt (agy đã chạy được thì "chờ bước làm quen" chỉ còn là chuyện chưa đọc được
 * bảng hạn mức). relogin: hãng từ chối phiên đăng nhập của gói, phải đăng nhập lại mới đọc được.
 */
export type SubUsage = {
  cli: Cli; name: string; plan: string | null; windows: PlanWindow[]; at: number | null;
  setup: boolean; relogin: boolean; ranAt: number | null; step?: WaitStep; reading?: boolean;
};

const WINDOW_NAME: Record<string, string> = {
  five_hour: "Current session", seven_day: "Weekly · all models", seven_day_opus: "Weekly · Opus", seven_day_sonnet: "Weekly · Sonnet",
  seven_day_overage_included: "Weekly · model limit", overage: "Usage credits",
  month: "Monthly",
};
export const kindOf = (window: string): WindowKind => (/five_hour|5h|session/.test(window) ? "session" : /seven_day|weekly|week/.test(window) ? "weekly" : "other");
const WEEK = 7 * 86_400_000;

/** Áp quy tắc đặt lại khi mốc của hãng đã qua (chưa có số mới từ lượt chat sau). */
export function project(w: PlanWindow, now = Date.now()): PlanWindow {
  if (!w.resetsAt || w.resetsAt > now) return w;
  if (w.kind === "session") return { ...w, usedPct: 0, resetsAt: undefined, status: "allowed", idle: true };
  if (w.kind === "weekly") { let t = w.resetsAt; while (t <= now) t += WEEK; return { ...w, usedPct: 0, resetsAt: t, status: "allowed" }; }
  return { ...w, usedPct: 0, resetsAt: undefined, status: "allowed" };
}

const DAY_MINS = 24 * 60;
/**
 * codex: cửa sổ tới 1 ngày là phiên (5 giờ), tới khoảng một tuần là tuần, dài hơn là tháng. Pro không có phiên 5 giờ
 * nên chỉ còn cửa sổ tuần. Model có hạn mức riêng (rateLimitsByLimitId) thành nhóm mang tên hãng đặt.
 */
export function codexWindows(r: Json | null): { windows: (RateWindow & { group?: string })[]; plan?: string } {
  const rl = (r?.rateLimits ?? r ?? {}) as Json;
  const read = (l: Json, id?: string) => [l.primary, l.secondary].flatMap((x: Json | null | undefined) => {
    if (!x || typeof x.usedPercent !== "number") return [];
    const mins = Number(x.windowDurationMins ?? 0), t = Number(x.resetsAt ?? 0);
    const window = !mins ? "seven_day" : mins <= DAY_MINS ? "five_hour" : mins <= 8 * DAY_MINS ? "seven_day" : "month";
    const out = x.usedPercent >= 100 || (typeof l.rateLimitReachedType === "string" && x.usedPercent >= 99);
    return [{
      window: id ? `${id}:${window}` : window, usedPct: Math.min(100, x.usedPercent),
      resetsAt: t ? (t < 1e12 ? t * 1000 : t) : undefined,
      status: out ? "rejected" : x.usedPercent >= 80 ? "allowed_warning" : "allowed",
      ...(id ? { group: String(l.limitName || id) } : {}),
    }];
  });
  const main = rl.limitId ?? "codex";
  const own = Object.entries((r?.rateLimitsByLimitId ?? {}) as Record<string, Json | null>)
    .flatMap(([id, l]) => (l && id !== main ? read(l, id) : []));
  return {
    windows: [...read(rl), ...own],
    plan: typeof rl.planType === "string" && rl.planType !== "unknown" ? rl.planType : undefined,
  };
}

/**
 * Đọc hạn mức gói Google rồi lưu, mỗi tài khoản một lượt một lúc. Đăng xuất hay đăng nhập lại trong lúc đọc thì số vừa
 * đọc là của phiên cũ: bỏ.
 */
function readAgy(uid: string): Promise<void> {
  const busy = g.agyBusy.get(uid);
  if (busy) return busy;
  const login = loginTime("agy", uid), from = Date.now();
  const run = agyUsage(uid).then((r) => {
    saveLimits("agy", uid, r.windows, { step: r.step, full: true, at: r.at, from, login });
  }).catch((e) => console.warn("[agy-usage] lỗi khi đọc hạn mức:", (e as Error).message)).finally(() => {
    // Tài khoản vừa đăng nhập chưa được đọc lần nào: đừng ghi là đã hỏi.
    if (sameLogin("agy", uid, login)) g.asked.set(`agy:${uid}`, Date.now());
    g.agyBusy.delete(uid);
  });
  g.agyBusy.set(uid, run);
  return run;
}

const CLAUDE_MODEL_WINDOW = /^(?:five_hour|seven_day)_(opus|sonnet|haiku|fable)$/;
const exhausted = (w: RateWindow, now: number) => (w.status === "rejected" || (w.usedPct ?? 0) >= 100) && !!w.resetsAt && w.resetsAt > now;
/** Cả gói đang hết hạn mức tới lúc nào (cửa sổ của cả gói bị từ chối hoặc đã dùng 100% mà chưa tới mốc đặt lại), hoặc null. */
export function planBlock(cli: Cli, uid: string): number | null {
  const now = Date.now();
  let until = readBlock(cli, uid);
  for (const w of readLimits(cli, uid)?.windows ?? []) {
    if (wholePlan(cli, w) && exhausted(w, now)) until = Math.max(until, w.resetsAt!);
  }
  return until || null;
}
const bareName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** Một model của gói đang hết hạn mức tới lúc nào: hạn mức của cả gói, cửa sổ riêng của dòng model đó, hoặc lần hãng vừa từ chối riêng model này. */
export function modelBlock(cli: Cli, uid: string, id: string): number | null {
  const now = Date.now();
  let until = Math.max(planBlock(cli, uid) ?? 0, readBlock(cli, uid, id));
  if (cli === "claude" || cli === "agy") for (const w of readLimits(cli, uid)?.windows ?? []) {
    // Gói Google: model có hạn mức riêng là một nhóm mang tên model đó ("Gemini 4 Argon").
    const fam = cli === "agy" ? w.group && bareName(w.group) : CLAUDE_MODEL_WINDOW.exec(w.window)?.[1];
    if (fam && bareName(id).includes(fam) && exhausted(w, now)) until = Math.max(until, w.resetsAt!);
  }
  return until || null;
}
/**
 * Hãng báo hết hạn mức: ghi nhận phạm vi đúng và trả về "plan" (cả gói) hoặc "model" (riêng model này).
 * login: loginTime lúc lượt bắt đầu; đã đăng nhập lại từ đó thì chỉ trả về phạm vi, không ghi gì cho tài khoản mới.
 */
export function noteQuota(cli: Cli, uid: string, id: string, message: string, login?: number): "plan" | "model" {
  const now = Date.now(), ours = sameLogin(cli, uid, login), wins = ours ? readLimits(cli, uid)?.windows ?? [] : [];
  if (ours && planBlock(cli, uid)) return "plan";
  if (ours && modelBlock(cli, uid, id)) return "model";
  // Mốc đặt lại trong câu báo lỗi ("… limit reached|1730000000", "try again in 2 hours"), hoặc tạm 30 phút khi hãng không nói.
  const epoch = /\|(\d{10})\b/.exec(message), wait = retryAfterMs(message);
  const until = epoch ? Number(epoch[1]) * 1000 : wait ? now + wait : now + 30 * 60_000;
  // Chỉ gói Claude có hạn mức riêng theo model; Codex, Grok tính chung cả gói. Câu báo nói rõ phiên / tuần chung thì cũng là cả gói.
  // "weekly limit" trần là hạn tuần chung của gói; "Opus weekly limit" thì chỉ model đó.
  const whole = /session|5[- ]hour|five[ _-]hour/i.test(message)
    || (/week|seven[ _-]day/i.test(message) && !/opus|sonnet|haiku|fable/i.test(message));
  if (cli !== "claude" || whole) { saveBlock(cli, uid, "", until, login); return "plan"; }
  const unnamed = wins.filter((w) => exhausted(w, now) && !CLAUDE_PLAN_WINDOW.test(w.window) && !CLAUDE_MODEL_WINDOW.test(w.window)).map((w) => w.resetsAt!);
  saveBlock(cli, uid, id, unnamed.length ? Math.max(...unnamed) : until, login);
  return "model";
}

/** Gói Google: nhóm model Claude / GPT (kể cả GPT-OSS) qua Antigravity hết hạn mức tới lúc nào — tính riêng với nhóm Gemini (planBlock).
 *  Trước đây không ai theo dõi nhóm này: chế độ Tự động cứ chọn GPT-OSS khi nhóm đã hết, lượt chat báo lỗi hoặc treo. */
export function agyOtherBlock(uid: string): number | null {
  const now = Date.now();
  let until = readBlock("agy", uid, OTHER_GROUP);
  for (const w of readLimits("agy", uid)?.windows ?? []) {
    if (w.group === AGY_GROUPS.other && exhausted(w, now)) until = Math.max(until, w.resetsAt!);
  }
  return until || null;
}

/** Người dùng đã đồng ý dùng khóa API thay gói tới lúc nào (tự hết khi gói hồi lại), hoặc null. */
export function apiOptIn(uid: string, cli: Cli): number | null {
  const r = sessDb().prepare("SELECT until FROM engine_api_optin WHERE user_id = ? AND cli = ?").get(uid, cli) as { until: number } | undefined;
  return r && r.until > Date.now() ? r.until : null;
}
/** on: dùng khóa API thay gói tới khi gói hồi lại (không rõ mốc thì 5 giờ); off: quay lại gói ngay. */
export function setApiOptIn(uid: string, cli: Cli, on: boolean) {
  const d = sessDb();
  if (!on) { d.prepare("DELETE FROM engine_api_optin WHERE user_id = ? AND cli = ?").run(uid, cli); return null; }
  const until = planBlock(cli, uid) ?? Date.now() + 5 * 3600_000;
  d.prepare("INSERT INTO engine_api_optin (user_id, cli, until) VALUES (?, ?, ?) ON CONFLICT(user_id, cli) DO UPDATE SET until = excluded.until").run(uid, cli, until);
  return until;
}
/** Đăng xuất gói: quên hạn mức, model và lựa chọn dùng API của gói đó. */
export function forgetPlan(cli: Cli, uid: string) {
  const k = `${cli}:${uid}`;
  g.asked.delete(k); g.models.delete(k);
  forgetLimits(cli, uid);
  forgetRefused(`${SUB_PREFIX}${cli}`, uid);
  sessDb().prepare("DELETE FROM engine_api_optin WHERE user_id = ? AND cli = ?").run(uid, cli);
}

const dayStart = () => { const since = new Date(); since.setHours(0, 0, 0, 0); return since.getTime(); };
// Lượt của chính người dùng, không phải việc phụ (via = "job:<tên>") hay lượt làm ấm phiên ("warm", helperquota.ts).
const USER_TURN = "via <> 'warm' AND via NOT LIKE 'job:%'";
// Ngân sách việc phụ chỉ tính việc tự động (THROTTLED_JOBS) và lượt làm ấm: việc người dùng tự bấm (quét skill, phản biện tay, nén ngữ cảnh,
// đọc to…) và lượt làm tiếp trong cùng một tin nhắn (CONT_JOB) không tiêu ngân sách của việc tự động: một lần
// quét skill nhiều đợt không được làm tên đoạn chat và bộ nhớ dừng cả ngày.
const THROTTLED_VIA = `via = 'warm' OR via IN (${[...THROTTLED_JOBS].map((j) => `'${JOB_VIA}${j}'`).join(", ")})`;
const throttledToday = (uid: string, cli: Cli) =>
  (sessDb().prepare(`SELECT COUNT(*) AS n FROM engine_turns WHERE user_id = ? AND cli = ? AND at >= ? AND (${THROTTLED_VIA})`).get(uid, cli, dayStart()) as { n: number }).n;
/** Lượt của chính người dùng hôm nay trên mọi gói (ngân sách việc phụ tính theo đây). */
const userTurnsAll = (uid: string) =>
  (sessDb().prepare(`SELECT COUNT(*) AS n FROM engine_turns WHERE user_id = ? AND at >= ? AND ${USER_TURN}`).get(uid, dayStart()) as { n: number }).n;
/** Lượt gần nhất chạy xong bằng gói này (mọi loại), hoặc null: Gemini đã chạy được thì không còn là "đang chờ bước làm quen". */
const lastRun = (uid: string, cli: Cli) => (sessDb().prepare("SELECT MAX(at) AS at FROM engine_turns WHERE user_id = ? AND cli = ?").get(uid, cli) as { at: number | null }).at ?? null;

/** Việc phụ tự động (helperquota.ts THROTTLED_JOBS) còn chạy được trên gói này hôm nay không: chưa gần chạm hạn mức, chưa hết ngân sách việc phụ. */
export function helperRoom(uid: string, cli: Cli, now = Date.now()) {
  // Model có hạn mức riêng trong gói ChatGPT không liên quan tới việc phụ: gần hết cũng không dừng việc phụ của cả gói.
  const windows = (readLimits(cli, uid)?.windows ?? [])
    .filter((w) => cli !== "codex" || wholePlan(cli, w))
    .map((w) => project({ ...w, label: "", kind: w.kind ?? kindOf(w.window) }, now));
  return helperVerdict({ helpers: throttledToday(uid, cli), userTurns: userTurnsAll(uid), windows, blockedUntil: planBlock(cli, uid) }, now);
}

const label = (w: RateWindow) => WINDOW_NAME[w.window] ?? w.window.replace(/_/g, " ");
/** Antigravity đang chờ người dùng hoàn tất bước làm quen (đã thấy ở lần đọc hạn mức gần nhất). */
export const agySetupPending = (uid: string) => readLimits("agy", uid)?.step === "first-run";
/** Lần gần nhất gói này chạy xong một lượt (mọi loại), hoặc null (Cài đặt → Providers: Gemini đã chạy được thì nói đúng như vậy). */
export const lastPlanRun = (uid: string, cli: Cli) => lastRun(uid, cli);

/**
 * fresh: hỏi hãng ngay (người dùng bấm làm mới). idle: lượt hỏi định kỳ của giao diện: đã có số thì không mở CLI.
 * waitMs: chờ Antigravity tối đa chừng này rồi trả số đang có kèm reading, việc đọc chạy tiếp ở nền; bỏ trống thì chờ
 * tới khi đọc xong.
 */
export async function subUsage(
  u: UserRow, cli: Cli, o: { fresh?: boolean; idle?: boolean; waitMs?: number } = {},
): Promise<SubUsage> {
  const k = `${cli}:${u.id}`;
  let hit = readLimits(cli, u.id);
  // Claude báo hạn mức trong mỗi lượt chat (rate_limit_event); codex đọc qua app-server (tối đa mỗi phút);
  // agy đọc tối đa 5 phút một lần vì phải mở cả CLI.
  const asked = g.asked.get(k) ?? hit?.at ?? null;
  const age = asked === null ? Infinity : o.idle ? 0 : Date.now() - asked;
  // Người dùng có thể đăng xuất hay đăng nhập tài khoản khác trong lúc chờ hãng trả lời: số về muộn là của phiên cũ.
  const login = loginTime(cli, u.id), from = Date.now();
  if (cli === "codex" && (o.fresh || age > 60_000)) {
    const [acc, rl] = await codexRpc(u.id, [{ method: "account/read" }, { method: "account/rateLimits/read" }]).catch(() => [null, null]);
    const c = codexWindows(rl);
    const planType = typeof acc?.account?.planType === "string" ? acc.account.planType : undefined;
    saveLimits(cli, u.id, c.windows, { plan: planType ?? c.plan, full: true, from, login });
    if (sameLogin(cli, u.id, login)) g.asked.set(k, Date.now());
    hit = readLimits(cli, u.id);
  // Còn màn hình làm quen mà Gemini chưa chạy được lượt nào: đọc lại sau 20 giây (người dùng có thể vừa xong bước đó).
  // Đã chạy được rồi thì bước làm quen không chặn gì: đọc thưa như thường (mỗi lần đọc là mở cả CLI).
  } else if (cli === "agy") {
    const due = o.fresh || age > (hit?.step === "first-run" && !lastRun(u.id, cli) ? 20_000 : 5 * 60_000);
    const run = due ? readAgy(u.id) : null;
    if (run && o.waitMs !== 0) {
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<void>((r) => { if (o.waitMs !== undefined) timer = setTimeout(r, o.waitMs); });
      await Promise.race([run, late]);
      clearTimeout(timer);
      hit = readLimits(cli, u.id);
    }
  } else if (cli === "claude" || cli === "grok") {
    // Tên gói lấy từ CLI mỗi lần (đã nhớ sẵn một phút): số lưu lâu dài không được giữ mãi tên của gói đã đổi.
    const s = await status(cli, u.id, { stale: true }).catch(() => null);
    if (s?.plan && s.plan !== hit?.plan) {
      saveLimits(cli, u.id, [], { plan: s.plan, login });
      hit = readLimits(cli, u.id);
    }
  }
  const now = Date.now();
  const order = (w: PlanWindow) => (w.kind === "session" ? 0 : w.kind === "weekly" ? 1 : 2) + (w.group && !/gemini/i.test(w.group) ? 0.5 : 0);
  const windows = (hit?.windows ?? [])
    .map((w) => project({ ...w, label: w.label ?? label(w), kind: w.kind ?? kindOf(w.window) }, now))
    .sort((a, b) => order(a) - order(b));
  // Hãng đã báo hết hạn mức (lượt chat bị từ chối, planBlock) mà bảng hạn mức không có cửa sổ nào đang chạm (Grok không báo cửa sổ,
  // Codex / Antigravity chưa đọc lại): thêm một dòng "Hạn mức gói" đã chạm kèm giờ hồi, để vòng mức dùng và Cài đặt → Usage nói đúng
  // là gói đang bị chặn tới lúc nào thay vì chỉ ghi chú chung (H1.2).
  const block = planBlock(cli, u.id);
  const shown = windows.some((w) => wholePlan(cli, w) && (w.status === "rejected" || (w.usedPct ?? 0) >= 100));
  if (block && block > now && !shown)
    windows.unshift({ window: "plan_limit", label: "Plan limit", kind: "session", usedPct: 100, resetsAt: block, status: "rejected" });
  const plan = hit?.plan ? hit.plan.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : null;
  return {
    cli, name: SUB[cli].name, plan, windows, at: hit?.at ?? null, setup: hit?.step === "first-run",
    relogin: needsRelogin(cli, u.id), ranAt: lastRun(u.id, cli), ...(hit?.step ? { step: hit.step } : {}),
    ...(cli === "agy" && g.agyBusy.has(u.id) ? { reading: true } : {}),
  };
}

// ---------------------------------------------------------------- phiên CLI theo đoạn chat
let ready = false;
function sessDb() {
  const d = db();
  if (!ready) {
    // Bảng engine_sessions, engine_turns, engine_api_optin, engine_session_log: db/migrations/001_baseline.sql, 002_reconcile.columns.json (engine_turns.model: model của
    // từng lượt; engine_sessions.tooled: phiên đã có lời gọi công cụ, NULL với phiên cũ: chưa biết, coi như có;
    // engine_sessions.sys_parts: dấu của các đoạn hướng dẫn phiên đã nhận, Codex, Antigravity). Lần đầu dùng trong tiến trình thì dọn dòng cũ.
    d.prepare("DELETE FROM engine_sessions WHERE updated_at < ?").run(Date.now() - 90 * 86_400_000);
    d.prepare("DELETE FROM engine_session_log WHERE at < ?").run(Date.now() - 90 * 86_400_000);
    d.prepare("DELETE FROM engine_turns WHERE at < ?").run(Date.now() - 30 * 86_400_000);
    ready = true;
  }
  return d;
}
/** Tên model của gói đã đọc được ("sub-claude/opus" → "Claude Opus 5.5"), hoặc null khi chưa đọc danh sách model. */
export function planModelName(uid: string, key: string): string | null {
  const cli = subCli(key);
  if (!cli) return null;
  const id = splitKey(key).id;
  return g.models.get(`${cli}:${uid}`)?.v.find((m: { id: string; name: string }) => m.id === id)?.name ?? SUB[cli].fallback.find((m) => m.id === id)?.name ?? null;
}
/** Đoạn chat bị xóa: bỏ mọi phiên CLI của nó (engine_session_log nhớ cả phiên cũ đã được thay bằng phiên mới), xóa lịch sử phiên khỏi đĩa. */
export async function removeConvSessions(uid: string, conv: string) {
  const d = sessDb();
  const rows = d.prepare("SELECT cli, session_id FROM engine_sessions WHERE user_id = ? AND conv = ? UNION SELECT cli, session_id FROM engine_session_log WHERE user_id = ? AND conv = ?").all(uid, conv, uid, conv) as { cli: Cli; session_id: string }[];
  d.prepare("DELETE FROM engine_sessions WHERE user_id = ? AND conv = ?").run(uid, conv);
  d.prepare("DELETE FROM engine_session_log WHERE user_id = ? AND conv = ?").run(uid, conv);
  for (const r of rows) {
    // CLI của lượt vừa xong có thể còn đang ghi phiên: xóa trước lúc nó thoát thì tệp hiện lại.
    await sessionLeft(scopeDir(r.cli, uid), r.session_id);
    await removeSessionFiles(scopeDir(r.cli, uid), r.session_id);
  }
  dropLiveBridge(uid, conv);
  await removeConvAttachments(uid, conv);
}
/** Đoạn chat này chưa có phiên của CLI, hoặc phiên chưa từng gọi công cụ: đi đường nhanh được. Lịch sử có khối gọi công cụ mà lượt lại không khai báo công cụ thì API có thể từ chối. */
export function sessionPlain(uid: string, conv: string | undefined, cli: Cli): boolean {
  if (!conv) return true;
  const r = sessDb().prepare("SELECT tooled FROM engine_sessions WHERE user_id = ? AND conv = ? AND cli = ?").get(uid, conv, cli) as { tooled: number | null } | undefined;
  return !r || r.tooled === 0;
}
/** Khởi động sẵn tiến trình Claude Code cho lượt không công cụ kế tiếp của người dùng (mở trang, đổi model). Không tốn lượt nào của gói. */
// Tạo thư mục làm việc không còn chặn (makeDir chạy sudo bất đồng bộ): khởi động sẵn chạy nền, lỗi bỏ qua như mọi lời gọi prewarmChat vẫn làm.
export function prewarmClaude(o: { user: UserRow; model: string; system: string; effort?: string }) {
  // ChatGPT (Codex): khởi động sẵn app-server của tài khoản (G2.3), không gửi tin nào nên không tốn lượt của gói.
  if (subCli(o.model) === "codex" && find("codex") && everLoggedIn("codex", o.user.id)) {
    void engineEnvReady("codex", o.user.id).then((env) => prestartCodexServer({ env }, path.join(engineHome(), "work", safeScope(o.user.id)))).catch(() => {});
    return;
  }
  if (subCli(o.model) !== "claude") return;
  const run = resolvePlanModel("claude", o.user.id, splitKey(o.model).id, o.effort);
  const eng = engineFor("claude") as unknown as { prestart?: (r: Pick<TurnRequest, "system" | "model" | "effort" | "env" | "workdir">) => Promise<void> };
  void engineEnvReady("claude", o.user.id).then(async (env) => {
    await touchTools(env.CLAUDE_CONFIG_DIR ?? "");
    return env;
  }).then((env) => eng.prestart?.({ system: o.system || undefined, model: run.model, effort: run.effort, env, workdir: path.join(engineHome(), "work", safeScope(o.user.id)) })).catch(() => {});
}
// Codex, Antigravity chỉ nhận hướng dẫn hệ thống ở lượt mở phiên. Lượt nối tiếp gửi thêm các đoạn phiên chưa có (đoạn tài liệu dự án mới tìm được, hướng dẫn vừa sửa, danh mục connector mới, lượt có công cụ sau lượt đường nhanh);
// nhớ dấu của từng đoạn để không gửi lại cả hướng dẫn mỗi khi bộ nhớ thêm một dòng.
const RESEND = new Set<Cli>(["codex", "agy"]);
const sysSections = (s: string) => [...new Set(s.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean))];
const sysMark = (s: string) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 10);
// Hướng dẫn hệ thống đổi giữa hai lượt của một đoạn chat thì hãng phải đọc lại từ chỗ đổi, tiến trình đợi sẵn cũng bỏ.
// Ghi vào [timing] số đoạn mới và vị trí đoạn đầu tiên khác lượt trước (KB); chỉ có số, không có nội dung.
const sysSeen: Map<string, string[]> = ((globalThis as { __synchroSysSeen?: Map<string, string[]> })
  .__synchroSysSeen ??= new Map());
function sysShift(key: string, system: string): string {
  const parts = system.split(/\n\s*\n/), now = parts.map(sysMark), was = sysSeen.get(key);
  sysSeen.delete(key);
  sysSeen.set(key, now);
  if (sysSeen.size > 200) sysSeen.delete(sysSeen.keys().next().value!);
  if (!was) return "";
  const i = now.findIndex((m, k) => m !== was[k]);
  if (i < 0 && was.length === now.length) return " sysNew=0";
  const had = new Set(was), at = Buffer.byteLength(parts.slice(0, i < 0 ? now.length : i).join("\n\n"));
  return ` sysNew=${now.filter((m) => !had.has(m)).length} sysAt=${Math.round(at / 1024)}`;
}
export function removeUserSubs(uid: string) {
  const d = sessDb();
  d.prepare("DELETE FROM engine_sessions WHERE user_id = ?").run(uid);
  d.prepare("DELETE FROM engine_turns WHERE user_id = ?").run(uid);
  d.prepare("DELETE FROM engine_api_optin WHERE user_id = ?").run(uid);
  const del = d.prepare("DELETE FROM settings WHERE key = ?");
  for (const cli of Object.keys(SUB) as Cli[]) del.run(noAgentKey(cli, uid));
}

type Msg = { role?: string; content?: unknown };
type Blk = { type?: string; text?: string; name?: string; media_type?: string; data?: string; fallbackText?: string; fallbackImages?: string[] };
const IMG_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
/** Gom ảnh / PDF gửi kèm nguyên dạng: atts nhận tệp theo thứ tự, keep lọc khối được gửi (tệp cũ trong lịch sử có giới hạn), nativePdf: CLI đọc thẳng PDF. */
type Collect = { atts: Attachment[]; keep?: (b: Blk) => boolean; nativePdf?: boolean };
/**
 * Chữ của một tin nhắn: khối văn bản, chữ đọc được từ tài liệu; ảnh và PDF được đánh số ("[Ảnh đính kèm 1]") và gửi kèm nguyên dạng
 * cho CLI (xem subTurn). Không gom (lịch sử cho engine khóa API, hoặc tệp cũ vượt giới hạn) thì chỉ còn dòng ghi chú.
 */
function textOf(c: unknown, col?: Collect): string {
  if (typeof c === "string") return c;
  if (!Array.isArray(c)) return "";
  return (c as Blk[]).map((b) => {
    if (b.type === "text") return b.text ?? "";
    const take = !!(col && b.data && (col.keep?.(b) ?? true));
    if (b.type === "image") {
      if (!take) return "[Ảnh đính kèm ở lượt trước]";
      const n = col!.atts.length + 1, mime = b.media_type ?? "image/png";
      col!.atts.push({ n, kind: "image", mime, data: b.data!, name: `anh-${n}.${IMG_EXT[mime] ?? "png"}` });
      return `[Ảnh đính kèm ${n}]`;
    }
    if (b.type === "document") {
      const name = b.name ?? "tệp.pdf", file = `<file name="${name}">\n${b.fallbackText ?? ""}\n</file>`;
      if (!take) return file;
      const n = col!.atts.length + 1;
      col!.atts.push({ n, kind: "pdf", mime: b.media_type ?? "application/pdf", data: b.data!, name: `${n}-${name.replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(-80)}`,
        pages: (b.fallbackImages ?? []).map((d) => ({ mime: "image/jpeg", data: d })) });
      return col!.nativePdf ? `[Tệp PDF đính kèm ${n}: ${name}]` : `[Tệp PDF đính kèm ${n}: ${name}]\n${file}`;
    }
    return "";
  }).filter(Boolean).join("\n\n");
}
/** Ảnh / PDF trong lịch sử gửi lại khi mở phiên mới: tối đa 8 tệp gần nhất (phiên nối tiếp đã có sẵn tệp cũ). */
function recentMedia(msgs: Msg[], max = 8): Set<Blk> {
  const out = new Set<Blk>();
  for (let i = msgs.length - 1; i >= 0 && out.size < max; i--) {
    if (msgs[i].role !== "user" || !Array.isArray(msgs[i].content)) continue;
    const bs = (msgs[i].content as Blk[]).filter((b) => (b.type === "image" || b.type === "document") && b.data);
    for (let j = bs.length - 1; j >= 0 && out.size < max; j--) out.add(bs[j]);
  }
  return out;
}
/**
 * Ghi tệp đính kèm vào thư mục làm việc của engine (att/<ngày>/<lượt>/) cho CLI nhận tệp theo đường dẫn (Codex --image, Antigravity mở bằng
 * công cụ xem tệp); thư mục quá 7 ngày được dọn.
 */
// Tên thư mục mang dấu của đoạn chat để xóa đoạn chat thì xóa được tệp đính kèm của nó; thư mục cũ không có dấu vẫn được dọn theo tuổi như trước.
const attTag = (conv?: string) => (conv ? `${crypto.createHash("sha1").update(conv).digest("hex").slice(0, 12)}-` : "");
async function saveAttachments(work: string, atts: Attachment[], conv?: string) {
  const root = path.join(work, "att"), day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const dir = path.join(root, day, attTag(conv) + crypto.randomBytes(6).toString("hex"));
  const files = atts.flatMap((a) => {
    a.path = path.join(dir, a.name);
    return [{ path: a.path, data: a.data }, ...(a.pages ?? []).map((p, i) => ({
      path: p.path = path.join(dir, `${a.name.replace(/\.pdf$/i, "")}-trang-${i + 1}.jpg`), data: p.data }))];
  });
  // Bốn tệp một lúc: PDF scan nhiều trang từng ghi lần lượt, mỗi trang một lần sudo.
  let k = 0;
  const put = async () => {
    for (let f = files[k++]; f; f = files[k++]) await writeEngineFile(f.path, Buffer.from(f.data, "base64"));
  };
  await Promise.all([put(), put(), put(), put()]);
  void dropOldAttachments(root)
    .catch((e) => console.warn("[subs] dọn tệp đính kèm cũ:", redact((e as Error).message).slice(0, 200)));
  return dir;
}
async function dropOldAttachments(root: string) {
  const old = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10).replace(/-/g, "");
  for (const d of await listEngineDir(root)) if (/^\d{8}$/.test(d) && d < old) await removeDir(path.join(root, d));
}
async function removeConvAttachments(uid: string, conv: string) {
  const root = path.join(engineHome(), "work", safeScope(uid), "att"), tag = attTag(conv);
  for (const d of await listEngineDir(root)) for (const f of await listEngineDir(path.join(root, d))) if (f.startsWith(tag)) { try { await removeDir(path.join(root, d, f)); } catch {} }
}

/** fresh: không nối tiếp phiên của CLI (mở phiên mới kèm toàn bộ lịch sử) — dùng khi thử lại sau lỗi. */
/** total: số tin thật của đoạn chat (trình duyệt chỉ gửi 60 tin gần nhất, nối tiếp phiên phải so với số thật); lockMs: chờ lượt khác của tài khoản tối đa bao lâu;
 *  onStatus: dòng trạng thái (đang chờ, CLI đang thử lại); onSearch, onSources: CLI đang tìm web và nguồn tìm được. */
/** ephemeral (đoạn chat ẩn danh): không nối tiếp phiên, không nhớ phiên, xóa lịch sử CLI ghi trên đĩa ngay khi xong lượt. */
/** onNativeImages: ảnh Antigravity tự tạo trong lượt (image-generator của nó, không qua generate_image): chuyển ra đây để giao thành tệp, người dùng không mở được đường dẫn trên máy chủ. */
export type SubTurn = {
  maxWaitMs?: number; onAttDir?: (dir: string) => void; onNativeImages?: (files: ImgFile[]) => void;
  ephemeral?: boolean; onSession?: (id: string) => void; user: UserRow; model: string; system: string;
  messages: unknown; conv?: string; effort?: string;
  /** Lượt không công cụ (đường nhanh): được dùng tiến trình khởi động sẵn. */
  fast?: boolean;
  /** Tên việc phụ, ghi vào [timing]; không có là lượt của người dùng. */
  job?: string;
  /** Việc không ai đứng chờ: xếp hàng sau các việc khác (BG_MAX). */
  bg?: boolean;
  /** Trích ngắn các tin cũ mà trình duyệt không gửi nguyên văn. */
  older?: string; awaitingUser?: () => boolean; signal?: AbortSignal; onDelta?: (t: string) => void;
  onToolUse?: () => void;
  mcp?: { url: string; alive?: () => number; onPark?: (f: () => void) => void; live?: LiveAddr };
  /** Phải xong trước khi CLI của lượt khởi động (TurnRequest.ready). */
  ready?: Promise<unknown>;
  /** CLI chạy ở mức ưu tiên thấp (TurnRequest.low). */
  low?: boolean;
  web?: boolean; fresh?: boolean; total?: number; lockMs?: number; onStatus?: (t: string) => void;
  onSearch?: (q: { query?: string; url?: string }) => void; onSources?: (s: WebSource[]) => void;
  /** Danh sách việc model cập nhật bằng công cụ dựng sẵn của CLI. */
  onPlan?: (items: PlanStep[]) => void;
  /** Kênh nhắn thêm giữa lượt của CLI (TurnRequest.onInject). */
  onInject?: TurnRequest["onInject"];
  /** Lượt vừa bị dừng là do người dùng nhắn thêm (không phải nút Dừng): phiên vẫn được ghi để lượt làm tiếp nối
   *  tiếp đúng phiên đó. */
  cut?: () => boolean;
  /** "working": CLI đã đọc tin và model đang làm (sự kiện đầu của model), hoặc công cụ dựng sẵn vừa xong; "native":
   *  công cụ dựng sẵn của CLI đang chạy. Bên gọi chỉ cắt lượt vì tin nhắn thêm khi đang "working". */
  onPhase?: (p: "working" | "native") => void;
  /** Tiến độ đã biết của lượt (TurnRequest.pulse). */
  pulse?: () => string;
  /** Lượt đang chờ ở đâu khi chưa có chữ: báo ngay khi biết, không lưu (runs/live.ts stage). */
  onStage?: (s: Stage) => void;
};
export type SubResult = { status: number; json: Json };

// ---------------------------------------------------------------- phiên ấm (Claude Code)
// Đo trên máy chủ thật: câu đầu của đoạn chat mới qua Claude Code chờ ~13 giây tới chữ đầu, câu nối tiếp (nối phiên có sẵn) chỉ ~4 giây —
// phần chờ nằm ở việc CLI khởi tạo một phiên mới, không ở Synchro. Phiên ấm: sau một lượt, Synchro lặng lẽ khởi tạo sẵn ở nền một phiên
// với đúng hướng dẫn hệ thống, model, mức nỗ lực đó; đoạn chat mới tách (--fork-session) từ phiên này thay vì mở phiên mới. Mỗi khóa
// (tài khoản, model, nỗ lực, hướng dẫn) một phiên, dùng trong 50 phút; hướng dẫn đổi (skill, bộ nhớ…) thì khởi tạo lại.
type Warm = { id: string; at: number };
// Mặc định TẮT từ khi connector đi qua danh mục gọn (ec01701): đo lại trên máy chủ thật Haiku cold 3,4 giây, tách phiên ấm 5,5 giây (mỗi loại một lần
// đo). Phiên ấm không có cùng bộ công cụ với lượt thật (cầu nối MCP đã đóng khi khởi tạo) nên không chắc đọc được bộ đệm, mất khi deploy, và mỗi lần
// khởi tạo tốn một lượt thật của gói người dùng. Bật lại bằng SYNCHRO_WARM_SESSIONS=1 để đo: so "text=" ở dòng [timing] giữa resume=0 và resume=fork.
const WARM_ON = process.env.SYNCHRO_WARM_SESSIONS === "1";
const warm: Map<string, Warm> = ((globalThis as { __synchroWarm?: Map<string, Warm> }).__synchroWarm ??= new Map());
const priming = new Set<string>();
const WARM_TTL = 50 * 60_000;
const PRIME = "(Synchro vừa mở phiên làm việc, người dùng chưa gửi gì. Chỉ trả lời đúng một chữ: Sẵn sàng)";
const warmKey = (uid: string, model: string, effort: string | undefined, system: string) =>
  `${uid}|${model}|${effort ?? ""}|${crypto.createHash("sha1").update(system).digest("hex").slice(0, 16)}`;
async function primeWarm(key: string, base: TurnRequest, uid: string) {
  if (priming.has(key)) return;
  // Gói sắp chạm giới hạn: không tiêu thêm lượt để làm ấm.
  if ((readLimits("claude", uid)?.windows ?? []).some((w) => (w.usedPct ?? 0) >= 80)) return;
  // Lượt làm ấm cũng là một lượt của gói (ghi "warm"): chung ngân sách việc phụ của hôm nay (helperquota.ts).
  if (!helperRoom(uid, "claude").ok) return;
  priming.add(key);
  try {
    let id: string | null = null, ok = false;
    const req: TurnRequest = { ...base, prompt: PRIME, sessionId: undefined, fork: undefined, attachments: undefined, mcp: undefined, signal: AbortSignal.timeout(120_000) };
    for await (const e of engineFor("claude").runTurn(req)) {
      if (e.kind === "session") id = e.id;
      else if (e.kind === "final") ok = true;
      else if (e.kind === "error") { ok = false; break; }
    }
    // Lượt làm ấm là lượt thật của gói: ghi vào số lượt (Cài đặt → Usage) để người dùng thấy đúng.
    sessDb().prepare("INSERT INTO engine_turns (user_id, cli, at, via, model) VALUES (?, 'claude', ?, 'warm', ?)").run(uid, Date.now(), `sub-claude/${base.model ?? "default"}`);
    if (id && ok) { warm.set(key, { id, at: Date.now() }); if (warm.size > 200) warm.delete(warm.keys().next().value!); }
  } catch { /* không có phiên ấm thì lượt sau mở phiên mới như thường */ }
  finally { priming.delete(key); }
}

/** Link trong câu trả lời (markdown hoặc trần), bỏ phần trong artifact và Connect Link của Composio. */
export function linksIn(text: string): WebSource[] {
  const out = new Map<string, WebSource>();
  const s = text.replace(/<artifact\b[\s\S]*?(?:<\/artifact>|$)/gi, " ").replace(/```[\s\S]*?(?:```|$)/g, " ");
  for (const m of s.matchAll(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s)>\]"']+)/g)) {
    const url = (m[2] ?? m[3]).replace(/[.,;:]+$/, "");
    // Connect Link của Composio (nút "Kết nối <Ứng dụng>") không phải nguồn trích dẫn.
    if (!out.has(url) && out.size < 12 && notConnectLink(url)) out.set(url, { title: m[1] ?? "", url });
  }
  return [...out.values()];
}

// Việc phụ chờ chỗ tối đa chừng này (bằng lời gọi chạy thẳng ở /api/llm): hơn nữa thì báo máy chủ bận, không giữ yêu cầu mãi.
const SIDE_WAIT_MS = 120_000;
const STREAMS = new Set<Cli>(["claude", "grok"]), WAIT_TELL_MS = 8000;
// Việc nền của một tài khoản chạy tối đa chừng này cùng lúc: sau một câu trả lời có artifact từng là rút bộ nhớ, chưng cất, đặt tên và hai phản biện cùng lúc, tức 5 CLI ăn vào mức chung của tài khoản (6),
// tin nhắn kế tiếp có thể phải xếp hàng sau chính những việc đó. Chúng không ai đứng chờ nên được chờ lâu hơn việc phụ thường.
export const BG_MAX = 2;
const BG_WAIT_MS = 5 * 60_000;
export const BUSY = "Máy chủ đang bận. Hãy thử lại sau ít phút.";
/** Một lượt chat bằng gói subscription của chính người dùng. */
export async function subTurn(o: SubTurn): Promise<SubResult> {
  // Mỗi lượt là một CLI. Lượt chat, lượt Code đã giữ chỗ từ trước. Việc phụ (phản biện, quét skill, đặt tên, chưng cất) gọi thẳng tới đây từng không qua cổng nào:
  // 40 yêu cầu phản biện cùng lúc là tới 80 CLI, không tính vào mức của tài khoản hay của cả máy, đủ để hết RAM và sập trang của mọi người.
  if (holdsSlot()) return subTurnWatched(o);
  const uid = o.user.id;
  // Việc nền đếm riêng: một câu trả lời có 10 artifact là 8 phản biện đang chờ, từng làm đầy hàng chung nên đặt tên, nén ngữ cảnh ngay sau đó bị báo máy chủ bận. Hàng việc nền đầy thì bỏ việc đó, người có mặt không phải trả giá.
  if (o.bg ? queuedOf(uid, "quick", true) >= Math.ceil(queueLimit() / 2) : queuedOf(uid, "quick", false) >= queueLimit()) { if (!o.bg) noteRefused(); return { status: 503, json: { error: BUSY } }; }
  const slot = await acquire({ uid, lane: "quick", bg: o.bg, limit: o.bg ? Math.min(BG_MAX, quickLimit(o.user)) : quickLimit(o.user), total: turnsTotal(o.user), signal: o.signal, maxWaitMs: o.bg ? o.maxWaitMs ?? BG_WAIT_MS : SIDE_WAIT_MS });
  if (slot === "cancelled") return { status: 200, json: { model: o.model, text: "", cancelled: true } };
  if (slot === "timeout") return { status: 503, json: { error: BUSY } };
  return withSlot(slot, () => subTurnWatched(o.bg ? { ...o, low: true } : o));
}
async function subTurnWatched(o: SubTurn): Promise<SubResult> {
  // Antigravity, Grok chỉ báo mã phiên khi xong lượt: bấm Dừng, quá giờ hay CLI chết thì câu lệnh nằm lại trong thư mục đăng nhập mà xóa đoạn chat cũng không tìm thấy.
  // Mã mới xuất hiện mà không lượt nào báo về thì không ai nối tiếp được: dọn ở nền sau lượt. Lượt xong bình thường đã báo mã (sessionSeen) nên được giữ.
  const c0 = subCli(o.model);
  const r = await (async () => {
    if (c0 !== "agy" && c0 !== "grok") return subTurnInner(o);
    // Chụp danh sách phiên chạy cùng lúc với phần chuẩn bị của lượt; CLI đợi nó xong mới khởi động (ready).
    const watch = watchSessionsNow(await ensureScopeDir(c0, o.user.id));
    try { return await subTurnInner({ ...o, ready: watch.ready }); } finally { void watch.sweep(); }
  })();
  // Vừa đổi sang bản CLI mới (cập nhật hằng tuần): các lượt thật đầu tiên lỗi thì tự trả về bản trước (server/ai/cliupdate.ts).
  if (c0) {
    const ok = classifyTurn(r, { tooled: !!o.mcp });
    const denied = Array.isArray(r.json.denied) ? `chặn công cụ ${r.json.denied.join(", ")}` : "";
    const why = ok ? "" : String(r.json.detail ?? r.json.error ?? denied);
    if (ok !== null) noteCliOutcome(c0, ok, why, { uid: o.user.id, auth: r.status === 409 });
  }
  return r;
}
/** Lời nhắc làm tiếp sau khi CLI im lặng quá lâu giữa chừng (phiên đã được lưu ở điểm đó). */
export const STALL_CONTINUE = `<synchro_continue>
Lượt vừa rồi bị ngắt vì CLI không có tiến triển quá lâu. Làm tiếp từ chỗ đang dở trong cùng phiên này: không làm lại \
bước đã xong (tệp đã tạo vẫn còn trong outputs/), chia việc lớn thành nhiều bước nhỏ, mỗi bước một lần gọi công cụ.
</synchro_continue>`;
/** Lời nhắc làm tiếp sau khi CLI mất kết nối tới hãng giữa chừng. */
const DROP_CONTINUE = `<synchro_continue>
Lượt vừa rồi bị ngắt vì mất kết nối tới hãng. Làm tiếp từ chỗ đang dở trong cùng phiên này, không làm lại bước đã xong \
(tệp đã tạo vẫn còn trong outputs/), không viết lại phần đã viết.
</synchro_continue>`;
// CLI tự thử lại vài lần rồi mới báo lỗi mạng; phiên đã giữ mọi bước nên một lần nối tiếp thường chạy được.
const CLI_DROP = new RegExp("ECONNRESET|ETIMEDOUT|EPIPE|ENOTFOUND|EAI_AGAIN|socket hang up|fetch failed|network error"
  + "|connection (?:error|reset|refused|closed)|stream (?:disconnected|closed)", "i");
const DROP_REST_MS = 2000;
/**
 * Lượt chat / Code có công cụ mà CLI treo giữa chừng (đã làm được một phần): tự nhắc làm tiếp một lần trong đúng phiên
 * đó trước khi báo lỗi hay để Tự động chuyển model. CLI mất kết nối tới hãng giữa chừng (dropped) cũng vậy. Phần chữ
 * của hai lần được ghép; lần nhắc tính là lượt làm tiếp (job cont), không phải tin nhắn mới.
 */
async function runResumable(o: SubTurn): Promise<SubResult> {
  const r0 = await runTurn(o);
  const { tail, ...j } = r0.json as { resumable?: boolean; dropped?: boolean; text?: string; tail?: string };
  const r = { status: r0.status, json: j };
  if (r.status === 200 || !j.resumable || !o.mcp || o.signal?.aborted) return r;
  const cli = subCli(o.model)!, msgs = (Array.isArray(o.messages) ? o.messages : []) as Msg[];
  if (j.dropped) {
    o.onStatus?.(`Mất kết nối tới ${SUB[cli].name} giữa chừng, Synchro đang nối lại để làm tiếp`);
    await new Promise((ok) => setTimeout(ok, DROP_REST_MS));
    if (o.signal?.aborted) return r;
  } else o.onStatus?.(`${SUB[cli].name} im lặng quá lâu giữa chừng, Synchro nhắc làm tiếp trong cùng phiên`);
  const total = (o.total && o.total >= msgs.length ? o.total : msgs.length) + 2;
  const said = String(j.text ?? "").trim() || "(đang làm dở)";
  const next = [...msgs, { role: "assistant", content: said },
    { role: "user", content: j.dropped ? DROP_CONTINUE : STALL_CONTINUE }];
  const r2 = await runTurn({ ...o, messages: next, total, job: CONT_JOB });
  // Lần nhắc ghi phiên với hai tin ẩn (phần đã viết, lời nhắc) mà bên gọi không biết: bên gọi coi lượt này là một câu
  // trả lời, lượt sau của nó có lịch sử dài total - 2 + 2 tin. Ghi lại số tin theo cách đếm của bên gọi để lượt sau
  // (tin nhắn thêm, câu hỏi tiếp) vẫn nối tiếp phiên đã giữ các bước công cụ, không mở phiên mới chỉ với chữ.
  retagSession(o, cli, total + 1, total - 1);
  // Lời dẫn trước mỗi công cụ đã nằm trong nhật ký làm việc: chỉ ghép đoạn đang viết dở, như lượt chạy một mạch chỉ
  // giao câu trả lời cuối. Không thì mọi câu "Mình sẽ…" của việc dài dồn lên đầu câu trả lời.
  // Lần nối tiếp cũng hỏng thì giữ mọi chữ: chưa có câu trả lời cuối nào thay được chúng.
  const before = r2.status !== 200 ? String(j.text ?? "").trim() : leadIn(tail) ? "" : String(tail ?? "").trim();
  const text = [before, String((r2.json as { text?: string }).text ?? "").trim()].filter(Boolean).join("\n\n");
  // Lần nhắc cũng treo: không nhắc nữa (trả lỗi thật, giữ phần đã viết); bên gọi quyết định chuyển model hay báo lỗi.
  const json: Record<string, unknown> = { ...r2.json, ...(text ? { text } : {}), resumed: true };
  delete json.tail;
  if (r2.status !== 200) delete json.resumable;
  return { status: r2.status, json };
}
async function subTurnInner(o: SubTurn): Promise<SubResult> {
  // Lượt không thuộc đoạn chat nào (đặt tên, chưng cất…) cũng không có gì nối tiếp: để lại lịch sử phiên thì không có đường nào xóa được khi người dùng xóa đoạn chat.
  if (o.conv && !o.ephemeral) return runResumable(o);
  const cli = subCli(o.model), seen = new Set<string>(), dirs: string[] = [];
  try { return await runTurn({ ...o, conv: undefined, onSession: (id) => seen.add(id), onAttDir: (d) => dirs.push(d) }); }
  finally {
    if (cli) for (const id of seen) void removeSessionFiles(scopeDir(cli, o.user.id), id);
    // Tệp đính kèm của đoạn chat ẩn danh không được nằm lại máy chủ chờ dọn theo tuổi (7 ngày).
    for (const d of dirs) { try { await removeDir(d); } catch {} }
  }
}
/** Đổi số tin của phiên đã ghi (from → to); phiên đã bị lượt khác ghi đè thì để nguyên. */
function retagSession(o: SubTurn, cli: Cli, from: number, to: number) {
  const conv = o.conv && o.conv.length <= 64 ? o.conv : null;
  if (!conv) return;
  sessDb().prepare("UPDATE engine_sessions SET turns = ? WHERE user_id = ? AND conv = ? AND cli = ? AND turns = ?")
    .run(to, o.user.id, conv, cli, from);
}
/** Ghi phiên CLI của đoạn chat: lượt sau có lịch sử dài đúng `turns` - 1 tin thì nối tiếp phiên này. */
function saveSession(d: ReturnType<typeof sessDb>, uid: string, conv: string, cli: Cli, session: string, turns: number,
  tooled: boolean, sys: string[]) {
  const parts = RESEND.has(cli) ? JSON.stringify([...new Set(sys)].slice(-800)) : null;
  d.prepare(`INSERT INTO engine_sessions (user_id, conv, cli, session_id, turns, updated_at, tooled, sys_parts)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, conv, cli) DO UPDATE SET session_id = excluded.session_id, turns = excluded.turns,
      updated_at = excluded.updated_at, tooled = excluded.tooled, sys_parts = excluded.sys_parts`)
    .run(uid, conv, cli, session, turns, Date.now(), tooled ? 1 : 0, parts);
}
async function runTurn(o: SubTurn): Promise<SubResult> {
  // Việc nền cần CLI nhường tới khi lượt này có chữ đầu tiên, hoặc kết thúc vì bất cứ lý do gì.
  const free = holdLater();
  try { return await runTurnOnce({ ...o, onDelta: (t) => { free(); o.onDelta?.(t); } }); } finally { free(); }
}
async function runTurnOnce(o: SubTurn): Promise<SubResult> {
  const cli = subCli(o.model)!;
  // Đo thời gian từng chặng của lượt (ghi vào nhật ký máy chủ, không ghi nội dung): kiểm tra đăng nhập → khởi động CLI → sự kiện đầu → chữ đầu → xong.
  // wait: từ lúc lượt được tạo tới đây (xếp hàng, chọn model, skill, gọi lại bộ não, cả lần thử đường nhanh trước đó): cộng với text là thời gian người dùng thật sự chờ phía máy chủ.
  const T0 = Date.now(), tm: Record<string, number> = {}, wait = runAge();
  // Lượt dài có thể xong sau khi người dùng đã đăng nhập tài khoản khác: hạn mức của lượt không thuộc tài khoản đó.
  const login = loginTime(cli, o.user.id);
  const cliVer = g.resolvedVer;
  let chunks = 0;
  // Trạng thái đăng nhập đã biết dùng ngay, kiểm tra lại ở nền (stale): trước đây quá 60 giây là lượt chat phải chờ chạy CLI kiểm tra
  // đăng nhập (vài giây đến hơn chục giây) trước khi gọi model. Phiên đăng nhập thật sự hết hạn thì lượt vẫn báo đăng nhập lại (lỗi auth).
  const s = await status(cli, o.user.id, { stale: true });
  tm.status = Date.now() - T0;
  if (!s.installed) return { status: 503, json: { error: `${SUB[cli].name} CLI chưa được cài trên máy chủ. Quản trị viên cài ở Cài đặt → Providers.` } };
  if (!s.loggedIn) return { status: 409, json: { error: `Bạn chưa đăng nhập gói ${SUB[cli].name}. Đăng nhập ở Cài đặt → Providers.`, relogin: cli } };
  const msgs = (Array.isArray(o.messages) ? o.messages : []) as Msg[];
  const last = msgs[msgs.length - 1];
  if (!last || last.role !== "user") return { status: 400, json: { error: "Thiếu tin nhắn của người dùng." } };
  const d = sessDb();
  const conv = o.conv && o.conv.length <= 64 ? o.conv : null;
  const prev = conv ? (d.prepare("SELECT session_id, turns, tooled, sys_parts FROM engine_sessions WHERE user_id = ? AND conv = ? AND cli = ?").get(o.user.id, conv, cli) as { session_id: string; turns: number; tooled: number | null; sys_parts: string | null } | undefined) : undefined;
  // Nối tiếp phiên của CLI khi lịch sử khớp đúng lượt trước (không sửa, không tạo lại câu trả lời); ngược lại mở phiên mới kèm lịch sử.
  // Trình duyệt chỉ gửi 60 tin gần nhất: so với số tin thật, không thì từ khoảng lượt 31 mỗi câu đều mở phiên mới kèm toàn bộ lịch sử.
  const total = o.total && o.total >= msgs.length ? o.total : msgs.length;
  const resume = prev && !o.fresh && prev.turns === total - 1 ? prev.session_id : undefined;
  // Ảnh, PDF gửi kèm nguyên dạng như khi dùng ứng dụng của hãng (không đổi thành chữ): Claude Code nhận khối ảnh / PDF qua stream-json,
  // Codex nhận ảnh bằng --image, Antigravity mở tệp trong thư mục làm việc bằng công cụ xem tệp của nó.
  const col: Collect = { atts: [], nativePdf: cli === "claude" };
  const old = resume ? null : recentMedia(msgs.slice(0, -1));
  const history = resume ? "" : msgs.slice(0, -1).map((m) => `[${m.role === "assistant" ? "assistant" : "user"}]\n${textOf(m.content, m.role === "user" ? { ...col, keep: (b) => old!.has(b) } : undefined)}`).filter((x) => x.trim()).join("\n\n");
  // Mở phiên mới cho đoạn chat dài (đổi model, sửa tin cũ): trình duyệt chỉ gửi các tin gần nhất. Model phải biết còn phần trước đó để không khẳng định "chưa nói gì",
  // người dùng cũng phải biết để nhắc lại điều quan trọng.
  const older = !resume ? total - msgs.length : 0;
  const oldNote = older <= 0 ? "" : o.older ? `[Đoạn chat này còn ${older} tin cũ hơn. Dưới đây chỉ là phần đầu của các tin đó, không đầy đủ: đừng khẳng định chi tiết; cần thì hỏi lại người dùng.]\n${o.older}\n[Hết phần trích. Từ đây là nguyên văn.]\n\n` : `[Đoạn chat này còn ${older} tin cũ hơn không có ở đây. Đừng khẳng định về chúng; cần thì hỏi lại người dùng.]\n\n`;
  const prompt = (history ? `<conversation_history>\n${oldNote}${history}\n</conversation_history>\n\n` : "") + textOf(last.content, col);
  if (older > 0) o.onStatus?.(`Đoạn chat dài: ${SUB[cli].name} đọc nguyên văn ${msgs.length} tin gần nhất, ${older} tin cũ hơn chỉ có phần trích ngắn hoặc không có. Điều quan trọng ở đó nên nhắc lại`);
  const run = resolvePlanModel(cli, o.user.id, splitKey(o.model).id, o.effort);
  const work = path.join(engineHome(), "work", safeScope(o.user.id));
  const [env] = await Promise.all([engineEnvReady(cli, o.user.id), makeDir(work)]);
  if (col.atts.length && cli !== "claude") {
    try { const dir = await saveAttachments(work, col.atts, o.conv); o.onAttDir?.(dir); }
    catch (e) { return { status: 500, json: { error: `Không chuyển được tệp đính kèm cho ${SUB[cli].name}: ${redact((e as Error).message).slice(0, 200)}` } }; }
  }
  // Bộ canh lượt treo (watchdog.ts): model không có hoạt động thật quá lâu (treo mạng, phiên kẹt) thì dừng và báo 503 để chế độ Tự động chuyển
  // sang model khác, không để người dùng nhìn vòng xoay mãi. Đang chờ lượt khác của tài khoản, công cụ đang chạy, CLI đang thử lại: không tính.
  const wd = new AbortController();
  const lim = watchLimits(cli, run.effort ?? o.effort);
  // Lịch sử rất dài, nhiều tệp: model đọc lâu hơn hẳn mới bắt đầu trả lời.
  // Tính cả ảnh, PDF gửi nguyên dạng: bản scan lớn tới sự kiện đầu rất chậm, từng bị coi là treo và chuyển sang CLI không đọc được PDF gốc.
  if (Buffer.byteLength(prompt) + Buffer.byteLength(o.system ?? "") + col.atts.reduce((n, a) => n + a.data.length, 0) > 400_000) lim.first *= 3;
  const ws: WatchState = { start: T0, last: 0, alive: 0, waiting: false };
  let stalled: "first" | "idle" | null = null, slowTold = false, waitTold = "";
  const watch = setInterval(() => {
    const a = o.mcp?.alive?.() ?? 0;
    if (a > T0) ws.alive = a;
    // CLI hiện chữ dần mà sau 30 giây chưa có gì: nói cho người dùng biết đang xảy ra chuyện gì, đừng để họ nhìn vòng xoay tới lúc tự chuyển model.
    // Claude, Grok hiện chữ dần nên phần lớn lượt có chữ trong vài giây. Quá 8 giây mà chưa có chữ: nói đúng đang tắc ở đâu, thay vì "Đang suy nghĩ…" cho cả lúc CLI còn đang khởi động. Codex, Antigravity đã có dòng riêng lúc bắt đầu.
    if (STREAMS.has(cli) && !tm.text && !a && !ws.waiting && Date.now() - ws.start > WAIT_TELL_MS) {
      const stage = !tm.event ? `Đang khởi động ${SUB[cli].name}` : ws.last ? `${SUB[cli].name} đang suy nghĩ, chưa viết chữ nào` : `${SUB[cli].name} đã nhận yêu cầu, đang chờ model phản hồi`;
      if (stage !== waitTold) { waitTold = stage; o.onStatus?.(stage); }
    }
    if (!slowTold && lim.first <= 120_000 && lim.first > 30_000 && !ws.waiting && !ws.last && !ws.alive && Date.now() - ws.start > 30_000) { slowTold = true; o.onStatus?.(`${SUB[cli].name} phản hồi chậm hơn bình thường, Synchro vẫn đang chờ`); }
    stalled = stallOf(ws, lim);
    if (stalled) { clearInterval(watch); wd.abort(); }
  }, 2000);
  // Đoạn chat mới qua Claude Code: tách từ phiên ấm nếu có (xem primeWarm).
  const wk = WARM_ON && cli === "claude" && conv ? warmKey(o.user.id, run.model ?? "", run.effort, o.system ?? "") : null;
  const w = wk ? warm.get(wk) : undefined;
  const fork = !resume && w && Date.now() - w.at < WARM_TTL ? w.id : undefined;
  const sysNow = RESEND.has(cli) ? sysSections(o.system ?? "") : [];
  let sysHad = new Set<string>();
  if (resume) { try { sysHad = new Set(JSON.parse(prev?.sys_parts ?? "[]") as string[]); } catch {} }
  const sysNew = resume ? sysNow.filter((x) => !sysHad.has(sysMark(x))) : [];
  const req: TurnRequest = {
    // Lượt có công cụ cũng dùng tiến trình dựng sẵn khi cầu nối có địa chỉ sống theo cuộc trò chuyện (G2.2).
    pool: cli === "claude" && (!!o.fast || !!o.mcp?.live),
    sysUpdate: sysNew.length ? `<system_update>\nHướng dẫn của Synchro có phần mới cho lượt này. Áp dụng cùng với hướng dẫn đã nhận:\n\n${sysNew.join("\n\n")}\n</system_update>` : undefined,
    prompt, attachments: col.atts.length ? col.atts : undefined, system: o.system || undefined, model: run.model, effort: run.effort, sessionId: resume ?? fork, fork: !!fork, workdir: work, env, signal: o.signal ? AbortSignal.any([o.signal, wd.signal]) : wd.signal, mcp: o.mcp && { url: o.mcp.url, onPark: o.mcp.onPark, live: o.mcp.live }, alive: o.mcp?.alive, web: o.web, lockMs: o.lockMs, awaitingUser: o.awaitingUser,
    history: msgs.slice(0, -1).map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: textOf(m.content) })),
    pulse: o.pulse, onInject: o.onInject, early: !!conv, once: !conv, low: o.low,
  };
  const stamp = cli === "agy" && o.onNativeImages ? nativeStamp(work) : null;
  if (stamp || o.ready) {
    const ready = req.ready = Promise.all([stamp, o.ready]).then(() => { tm.scan = Date.now() - T0; });
    // Lỗi được báo ở chỗ đợi (cli_engines.start); lượt kết thúc trước chỗ đó thì không ai cần kết quả này nữa.
    ready.catch(() => {});
  }
  // Không tự chuyển sang khóa API khi gói hết hạn mức: trả về để trình duyệt hỏi người dùng (xem planLimit bên dưới).
  const eng = engineFor(cli);
  let text = "", final: string | null = null, via: string | null = null, session: string | null = null, err: { message: string; code?: string } | null = null, denied: string[] = [];
  tm.prep = Date.now() - T0;
  let searched = false, rejected = false, short = false, poolState = "";
  // tail: chữ viết sau công cụ gần nhất (Claude báo tooluse; CLI khác thì theo lần gần nhất cầu nối chạy công cụ).
  let tail = "", tailAt = 0, lockAt = 0;
  const tok = { in: 0, read: 0, write: 0 };
  const toolSince = () => tailAt > 0 && (o.mcp?.alive?.() ?? 0) > tailAt;
  const seenSrc = new Set<string>();
  const addSources = (items: WebSource[]) => { const fresh = items.filter((x) => !seenSrc.has(x.url)); for (const x of fresh) seenSrc.add(x.url); if (fresh.length) o.onSources?.(fresh); };
  try {
  // Antigravity tự nói ngay lúc bắt đầu là chữ hiện một lần khi xong.
  if (cli !== "agy") o.onStage?.({ p: "start", who: SUB[cli].name });
  for await (const e of eng.runTurn(req)) {
    // event: dòng đầu CLI thật sự in ra. Dấu hiệu của chính Synchro (pool, status) không tính: lượt trong hồ từng ghi event=1 dù CLI còn đang khởi động.
    if (e.kind !== "pool" && e.kind !== "status") tm.event ??= Date.now() - T0;
    // Sự kiện đầu tiên của model: CLI đã đọc (và ghi vào phiên) tin của lượt này.
    if ((e.kind === "text" || e.kind === "activity") && tm.active === undefined && tm.text === undefined) {
      o.onPhase?.("working");
    }
    if (e.kind === "text" || e.kind === "tooluse" || e.kind === "search") firstWord();
    if (e.kind === "text") {
      tm.text ??= Date.now() - T0; chunks++; text += e.text;
      if (toolSince()) tail = "";
      ws.last = tailAt = Date.now(); tail += e.text;
      o.onDelta?.(e.text);
    }
    else if (e.kind === "activity") { tm.active ??= Date.now() - T0; ws.last = Date.now(); }
    else if (e.kind === "stage") o.onStage?.({ p: e.p, who: SUB[cli].name, n: e.n });
    else if (e.kind === "native") { ws.last = Date.now(); o.onPhase?.(e.busy ? "native" : "working"); }
    else if (e.kind === "status") {
      if (e.wait) lockAt ||= Date.now();
      else if (e.wait === false && lockAt) { tm.lock = (tm.lock ?? 0) + Date.now() - lockAt; lockAt = 0; }
      if (e.wait !== undefined) ws.waiting = e.wait;
      // Hết chờ lượt khác, hoặc CLI báo đang thử lại: tính lại từ lúc này.
      if (!e.wait && !e.tick) ws.start = Date.now();
      if (e.text) o.onStatus?.(e.text);
    }
    else if (e.kind === "pool") poolState = e.state;
    else if (e.kind === "search") { searched = true; ws.last = Date.now(); o.onSearch?.({ query: e.query, url: e.url }); }
    else if (e.kind === "sources") addSources(e.items);
    else if (e.kind === "plan") { ws.last = Date.now(); o.onPlan?.(e.items); }
    else if (e.kind === "tooluse") { ws.last = Date.now(); tail = ""; o.onToolUse?.(); }
    else if (e.kind === "session") {
      session = e.id;
      o.onSession?.(e.id);
      // Ghi ngay khi biết mã phiên: lượt bị dừng giữa chừng vẫn để lại lịch sử trên đĩa, xóa đoạn chat phải tìm được.
      if (conv) d.prepare("INSERT OR IGNORE INTO engine_session_log (user_id, conv, cli, session_id, at) VALUES (?, ?, ?, ?, ?)").run(o.user.id, conv, cli, e.id, Date.now());
      // Ghi nhớ model thật của tên gọi tắt Claude (để bộ chọn model hiện "Claude Opus 5.5" thay vì "Claude Opus").
      // Lượt bắt đầu bằng bản CLI cũ thì không ghi: tên đó không còn đúng với bản vừa đổi sang.
      if (cli === "claude" && e.model && run.model && g.resolvedVer === cliVer) {
        const k = `claude:${o.user.id}`, cur = g.resolved.get(k) ?? {};
        if (cur[run.model] !== e.model) { g.resolved.set(k, { ...cur, [run.model]: e.model }); g.models.delete(k); }
      }
    }
    else if (e.kind === "final") { final = e.text; via = e.via ?? cli; denied = e.denied ?? []; short = !!e.cut; }
    else if (e.kind === "usage") {
      // Token của lượt ghi theo phiên Levitate khi lượt thuộc một phiên (server/usage.ts); hạn mức của gói như trước.
      recordPlanTokens(o.model, e.usage);
      tok.in += e.usage.input; tok.read += e.usage.cacheRead ?? 0; tok.write += e.usage.cacheWrite ?? 0;
      if (e.usage.limits?.length) {
        saveLimits(cli, o.user.id, e.usage.limits, { login });
        if (e.usage.limits.some((w) => w.status === "rejected")) rejected = true;
      }
    }
    else if (e.kind === "error") err = { message: e.message, code: e.code };
  }
  } finally { clearInterval(watch); }
  tm.end = Date.now() - T0;
  const natStamp = await stamp;
  if (toolSince()) tail = "";
  // Đọc trước khi trả về: đoạn chat ẩn danh xóa tệp phiên (cả thư mục hội thoại của agy) ngay sau lượt.
  if (natStamp) {
    const env = req.env ?? {};
    const imgs = session && !o.signal?.aborted ? await agyNativeImages({ env, workdir: work, session, stamp: natStamp }).catch(() => [] as ImgFile[]) : [];
    await removeFile(natStamp, { env, cwd: work }).catch(() => {});
    if (imgs.length) o.onNativeImages!(imgs);
  }
  // Hãng vừa báo cửa sổ hạn mức bị từ chối mà lượt lỗi: là hết hạn mức dù câu báo lỗi viết kiểu gì.
  if (err && rejected && (err.code === "other" || err.code === "rate" || !err.code)) err.code = "quota";
  // Phần đã viết trước khi lỗi không bị bỏ: bên gọi giữ lại cùng lời báo lỗi.
  const partial = text ? { text } : {};
  const checkpoint = () => {
    const worked = tm.active !== undefined || tm.text !== undefined || ws.alive > T0;
    if (!conv || !session || !worked) return false;
    const tooled = searched || ws.alive > T0 || (resume ? prev?.tooled !== 0 : false);
    saveSession(d, o.user.id, conv, cli, session, total + 1, tooled, [...sysHad, ...sysNow.map(sysMark)]);
    return true;
  };
  if (stalled && !o.signal?.aborted) {
    console.log(`[timing] ${cli} ${run.model ?? "?"} ${run.effort ?? "-"} không có ${stalled === "first" ? "hoạt động đầu tiên" : "tiến triển"}: dừng lượt ${Object.entries(tm).map(([k, v]) => `${k}=${v}`).join(" ")}`);
    // Điểm lưu: CLI đã làm việc trong phiên này (chữ, công cụ) rồi mới im lặng. Ghi phiên như lượt xong để lần làm tiếp
    // (subTurnInner: tự nhắc một lần, hoặc người dùng nhắn "tiếp tục") nối tiếp đúng phiên, không mất phần đã làm.
    const resumable = checkpoint();
    // noRetry: thử lại nguyên lượt này chỉ khiến người dùng chờ thêm chừng ấy; chế độ Tự động chuyển model ngay.
    const error = stalled === "first"
      ? `${SUB[cli].name} không phản hồi sau ${waitText(lim.first)}. Hãy thử lại hoặc chọn model khác.`
      : `${SUB[cli].name} không có tiến triển trong ${waitText(lim.idle)}. Hãy nhắn "tiếp tục" hoặc chọn model khác.`;
    const back = resumable ? { resumable: true, tail } : {};
    return { status: 503, json: { error, stalled: true, noRetry: true, ...back, ...partial } };
  }
  const extra = ` tokIn=${tok.in} tokRead=${tok.read} tokWrite=${tok.write}`
    + (conv ? sysShift(`${o.user.id}|${conv}`, o.system ?? "") : "");
  console.log(`[timing] ${cli} ${run.model ?? "?"} ${run.effort ?? "-"} resume=${resume ? 1 : fork ? "fork" : 0}${o.fast ? " fast=1" : ""}${poolState ? ` pool=${poolState}` : ""}${o.job ? ` job=${o.job}` : ""}${wait === null ? "" : ` wait=${wait}`} chunks=${chunks} sysKB=${Math.round(Buffer.byteLength(o.system ?? "") / 1024)} promptKB=${Math.round(Buffer.byteLength(prompt) / 1024)} ${Object.entries(tm).map(([k, v]) => `${k}=${v}`).join(" ")}${extra}`);
  // Phiên ấm hỏng (bị xóa, hết hạn phía CLI): bỏ đi rồi chạy lại một lần bằng phiên mới.
  if (fork && wk && err && final === null && !text && err.code !== "aborted" && !o.signal?.aborted) { warm.delete(wk); return runTurn(o); }
  if (err && final === null) {
    if (err.code === "aborted") {
      // Cắt lượt vì tin nhắn thêm: CLI đã ghi tin của người dùng (và các bước đã xong) vào phiên. Ghi phiên như
      // lượt xong để lượt làm tiếp (lịch sử dài thêm đúng 2 tin: câu đã viết + tin nhắn thêm) nối tiếp phiên này thay
      // vì mở phiên mới kèm cả lịch sử. Chỉ khi model đã có sự kiện đầu: biết mã phiên (init) chưa có nghĩa là CLI đã
      // ghi tin vào phiên; ghi sớm thì lượt sau chỉ gửi tin nhắn thêm, model không thấy yêu cầu gốc.
      const read = tm.active !== undefined || tm.text !== undefined;
      if (o.cut?.() && conv && session && read) {
        const tooled = searched || (o.mcp?.alive?.() ?? 0) > T0 || (resume ? prev?.tooled !== 0 : false);
        saveSession(d, o.user.id, conv, cli, session, total + 1, tooled, [...sysHad, ...sysNow.map(sysMark)]);
      }
      return { status: 200, json: { model: o.model, text, cancelled: true } };
    }
    const apiModel = await apiEquivalent(o.user, o.model), apiName = await apiModelName(apiModel);
    const id = splitKey(o.model).id;
    // Gói không gồm agent / model này: hãng từ chối trước khi chạy nên không tốn hạn mức. Ghi nhớ để lượt sau không
    // thử lại; Synchro Code chạy lại ngay lượt này bằng model thường (agentturn.ts).
    if (err.code === "plan") {
      const scope = refusedScope(err.message, parseId(id).family.split("-"));
      await noteNoAgent(cli, o.user.id, scope === "model" ? id : null);
      const shown = scope === "model" ? planModelName(o.user.id, o.model) ?? id : CODE_AGENT[cli];
      const error = `Gói ${SUB[cli].name} của bạn chưa có ${shown}.`;
      const detail = redact(err.message).slice(0, 300);
      return { status: 403, json: { error, notInPlan: cli, scope, noRetry: true, detail, ...partial } };
    }
    // Hãng không còn model này, hay bản CLI quá cũ so với nó: gói và các model khác vẫn tốt, chạy lại cũng vậy.
    if (err.code === "model") {
      const detail = redact(err.message).slice(0, 500), behind = needsNewerCli(err.message);
      if (behind) cliBehind(cli);
      const error = friendlyError(detail, SUB[cli].name)
        ?? `Gói ${SUB[cli].name} hiện không có model này. Hãy chọn model khác.`;
      const why = { modelGone: true, scope: "model", noRetry: true, ...(behind ? { cliBehind: true } : {}) };
      return { status: 404, json: { error, ...why, detail, ...partial } };
    }
    if (err.code === "other") noteOddRefusal(err.message, run.model);
    // Hãng từ chối nội dung của yêu cầu này: đăng nhập và gói vẫn tốt, chỉ model này không làm. Chạy lại cũng vậy.
    if (err.code === "refusal") {
      const detail = redact(err.message).slice(0, 500);
      const error = friendlyError(detail, SUB[cli].name) ?? detail;
      return { status: 502, json: { error, refused: true, noRetry: true, detail, ...partial } };
    }
    if (err.code === "auth") {
      markRelogin(cli, o.user.id, T0);
      return { status: 409, json: { error: `Phiên đăng nhập gói ${SUB[cli].name} không còn hợp lệ. Đăng nhập lại ở Cài đặt → Providers.`, relogin: cli, apiModel, apiModelName: apiName, detail: redact(err.message).slice(0, 300), ...partial } };
    }
    // Giới hạn tốc độ, quá tải ngắn hạn: không phải hết gói, không khóa gói; bên gọi chờ rồi thử lại một lần hoặc chuyển model.
    if (err.code === "rate") {
      const after = retryAfterMs(err.message);
      return { status: 429, json: { error: `${SUB[cli].name} đang giới hạn tốc độ hoặc quá tải. Hãy thử lại sau ${after ? waitText(after) : "ít phút"} hoặc chọn model khác.`, rate: true, retryAfterMs: after, detail: redact(err.message).slice(0, 200), ...partial } };
    }
    if (err.code === "busy") return { status: 503, json: { error: err.message, busy: true, noRetry: true, ...partial } };
    if (err.code === "quota") {
      // Gói Google: model Claude / GPT qua Antigravity có hạn mức riêng; hết nhóm đó thì model Gemini của gói vẫn dùng được.
      if (cli === "agy" && !isGeminiId(id) && !agyOtherBlock(o.user.id)) {
        saveBlock("agy", o.user.id, OTHER_GROUP, Date.now() + 30 * 60_000, login);
      }
      if (cli === "agy" && !isGeminiId(id)) return { status: 429, json: { error: "Hạn mức model Claude / GPT trong gói Google (Antigravity) đã hết. Model Gemini của gói vẫn dùng được.", quota: "model", resetsAt: agyOtherBlock(o.user.id), detail: redact(err.message).slice(0, 200), ...partial } };
      const scope = noteQuota(cli, o.user.id, id, err.message, login);
      if (cli === "codex") g.asked.set(`${cli}:${o.user.id}`, 0);
      const shown = g.models.get(`${cli}:${o.user.id}`)?.v.find((m) => m.id === id)?.name ?? SUB[cli].fallback.find((m) => m.id === id)?.name ?? id;
      return { status: 429, json: { error: scope === "plan" ? `Gói ${SUB[cli].name} của bạn đã hết hạn mức.` : `${shown} đã hết hạn mức. Các model khác của gói ${SUB[cli].name} vẫn dùng được.`, planLimit: cli, quota: scope, resetsAt: modelBlock(cli, o.user.id, id), apiModel, apiModelName: apiName, detail: redact(err.message).slice(0, 200), ...partial } };
    }
    if (err.code === "timeout") return { status: 504, json: { error: err.message, ...partial } };
    const raw = redact(err.message);
    const error = friendlyError(raw, SUB[cli].name) ?? (raw.slice(0, 500) || "Gói subscription báo lỗi.");
    const back = CLI_DROP.test(raw) && checkpoint() ? { resumable: true, dropped: true, tail } : {};
    return { status: 502, json: { error, detail: raw.slice(0, 500), ...back, ...partial } };
  }
  // Lượt chạy được: hạn mức tạm ghi nhận không còn đúng; hãng đã nhận đăng nhập nên báo động "cần đăng nhập lại" (nếu có) cũng không còn đúng.
  clearBlocks(cli, o.user.id, splitKey(o.model).id, login);
  clearRelogin(cli, o.user.id);
  // Câu trả lời ghi link mà CLI không báo nguồn có cấu trúc (Antigravity, Codex): lấy nguồn từ chính câu trả lời.
  if (o.web && (searched || cli === "agy") && !seenSrc.size) addSources(linksIn(final ?? text));
  // Việc phụ ghi "job:<tên>" để "tin nhắn hôm nay" chỉ đếm lượt của người dùng và ngân sách việc phụ đếm đúng (helperquota.ts).
  d.prepare("INSERT INTO engine_turns (user_id, cli, at, via, model) VALUES (?, ?, ?, ?, ?)").run(o.user.id, cli, Date.now(), o.job ? `${JOB_VIA}${o.job}` : via ?? cli, o.model);
  if (conv && session) {
    // Phiên nối tiếp giữ dấu "đã gọi công cụ" (phiên cũ chưa có dấu: coi như có); phiên mới tính từ lượt này.
    const tooled = searched || (o.mcp?.alive?.() ?? 0) > T0 || (resume ? prev?.tooled !== 0 : false);
    saveSession(d, o.user.id, conv, cli, session, total + 1, tooled, [...sysHad, ...sysNow.map(sysMark)]);
  }
  // Khởi tạo sẵn (hoặc làm mới) phiên ấm cho đoạn chat mới sau, ở nền, sau khi lượt này đã xong.
  if (wk && (!w || Date.now() - w.at > WARM_TTL * 0.8)) void primeWarm(wk, req, o.user.id);
  const more = { ...(denied.length ? { denied } : {}), ...(short ? { cut: true } : {}) };
  return { status: 200, json: { model: o.model, text: final ?? text, via, ...more } };
}
