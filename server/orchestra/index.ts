// Orchestra trong lượt chat thật: quyết định có chia không (luật rẻ, decide.ts), dựng đội từ các model người dùng đang
// dùng được, chạy nhóm (engine.ts) bằng đúng đường gọi model của Synchro (gói subscription qua CLI chính chủ, khóa API
// qua llmcall), báo sơ đồ tổ chức lên khung chat qua sự kiện "orch" của lượt chạy, và học dần hồ sơ năng lực từ kết quả
// thật. Câu trả lời cuối do trưởng nhóm viết bằng đường chat đầy đủ (chat/routing.ts) nên có đủ công cụ, artifact, tệp,
// chữ hiện dần như mọi lượt khác.
import "server-only";
import type { UserRow } from "../authstore";
import { permsOf } from "../authstore";
import { clampEffort, effortCap, splitKey } from "../../shared/catalog";
import { codeOnly, orchestratorOnly } from "../../shared/modelrules";
import { vendorOf } from "../../shared/vendor";
import { billsCredit, type RouteInput } from "../router";
import { resolveModel } from "../providers";
import { chatOnce } from "../llmcall";
import { aside } from "../tracing";
import { overLimit, priceOf, usageScope } from "../usage";
import { agentBlock, BG_MAX, BUSY, helperRoom, subCli, subTurn } from "../ai/subs";
import { progress, quickLimit, turnSignal, turnsTotal } from "../runs";
import { acquire, runningOf, withSlot } from "../turngate";
import { getSetting, setSetting } from "../db/settings";
import { baseCaps, capsOf, levelOf, noteStat, type Learned, type Skill } from "./profile";
import { pickTeam, type Member } from "./assign";
import { contextOf, estTokens, orchestrate, teamBlock, type Budget, type CallIn, type CallOut } from "./engine";
export { finishState, pauseState, resumeState, stopState, withTeam } from "./engine";
import { leadLevel, shouldSplit, subjectOf } from "./decide";
import { startTeam, TEAM_JOB, type LiveTeam } from "./material";
import { findImages } from "../pictures";
export { orchOk, shouldSplit } from "./decide";
import { lineupFor, type CodeSet } from "./lineup";
import { patchOf, type PatchCheck } from "./patches";
import { codeFallback } from "../codemodels";
import { noteServerFlow, noteServerPart } from "./flows";
import { seesImages } from "../visioncaps";
import { ORCH_PLAN_REFUSED, type OrchState, type OrchSurface } from "../../shared/orchestra";

// Hồ sơ học được: một bảng nhỏ cho cả máy chủ (năng lực của model không đổi theo người dùng), giữ trong settings. Vì
// dùng chung nên chỉ ghi kết quả của chính câu trả lời (bước duyệt, chữ trống), không ghi lỗi của tài khoản hay máy chủ
// (hết hạn mức, đăng nhập, bận, quá giờ): engine.ts chỉ gọi learn với những kết quả đó.
const LEARN_KEY = "orchestra_learned";
const g = globalThis as {
  __synchroOrchLearned?: Learned; __synchroOrchTaskDay?: Map<string, { day: string; n: number }>;
};
function learned(): Learned {
  if (g.__synchroOrchLearned) return g.__synchroOrchLearned;
  try {
    g.__synchroOrchLearned = JSON.parse(getSetting(LEARN_KEY, "{}")) as Learned;
  } catch (e) {
    console.warn("[orchestra] bảng học hỏng, bắt đầu lại:", (e as Error).message);
    g.__synchroOrchLearned = {};
  }
  return g.__synchroOrchLearned;
}
function learn(key: string, needs: Skill[], ok: boolean, ms: number) {
  g.__synchroOrchLearned = noteStat(learned(), key, needs, ok, ms);
  try { setSetting(LEARN_KEY, JSON.stringify(g.__synchroOrchLearned)); }
  catch (e) { console.warn("[orchestra] chưa lưu được bảng học (giữ trong bộ nhớ):", (e as Error).message); }
}

const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) && n > 0 ? n : d;
};
/**
 * Trần cho mỗi việc: tiền khóa API (mặc định 0,4 USD, gói subscription không tính tiền), số lời gọi model, thời gian.
 * Autopilot không ai ngồi chờ nên được lâu hơn. Số nhánh chạy cùng lúc thấp vì mỗi nhánh trên gói là một CLI riêng trên
 * máy chủ.
 */
export const budgetOf = (autopilot: boolean): Budget => ({
  maxUsd: num(process.env.SYNCHRO_ORCH_MAX_USD, 0.4),
  maxCalls: num(process.env.SYNCHRO_ORCH_MAX_CALLS, 16),
  deadlineMs: num(process.env.SYNCHRO_ORCH_DEADLINE_MS, autopilot ? 15 * 60_000 : 8 * 60_000),
  parallel: num(process.env.SYNCHRO_ORCH_PARALLEL, 3),
});

/** Tiền ước tính mỗi 1.000 token của một model (gói subscription 0; đầu ra thường ngắn hơn đầu vào). */
function usdPer1kOf(key: string): number {
  const price = subCli(key) ? null : priceOf(key);
  return price ? (price.in * 0.6 + price.out * 0.4) / 1000 : 0;
}

/**
 * Một thành viên tiềm năng: hồ sơ năng lực, giá ước tính, gói còn hạn mức không. autopilot: lượt của việc chạy theo
 * lịch.
 */
export function memberOf(user: UserRow, key: string, l: Learned = learned(), autopilot = false): Member {
  const cli = subCli(key);
  // Gói gần chạm giới hạn (từ 70%) hay đang bị chặn: phần còn lại dành cho tin nhắn của chính người dùng. Hết ngân sách
  // việc phụ trong ngày chỉ bỏ qua khi người dùng đang ngồi chờ lượt này; lượt Autopilot không ai chờ nên theo đúng
  // ngân sách đó như mọi việc nền.
  const room = cli ? helperRoom(user.id, cli) : null;
  return {
    key, vendor: vendorOf(key), cli, level: levelOf(key), caps: capsOf(key, l), base: baseCaps(key),
    usdPer1k: usdPer1kOf(key),
    low: !!room && !room.ok && (autopilot || room.why !== "budget"),
    credit: billsCredit(key), codeOnly: codeOnly(key), steady: !/^sub-agy\//.test(key), sees: seesImages(key),
  };
}

// Chờ chỗ chạy CLI tối đa chừng này. Lập kế hoạch chờ ngắn: máy đang đầy thì thôi chia, lượt chạy một model ngay
// (người dùng đang chờ). Thành viên chờ lâu hơn (đã có kế hoạch); Autopilot không ai chờ nên được lâu nhất.
// team: nhóm chạy song song với trưởng nhóm, máy đầy thì bỏ nhánh ngay để trưởng nhóm tự làm phần đó.
const WAIT_MS = { plan: 15_000, work: 60_000, bg: 5 * 60_000, team: 5_000 };

/**
 * Chỗ chạy riêng cho một lời gọi gói của thành viên. Lượt chat bao ngoài đã giữ chỗ của nó (/api/llm, RunService), nên
 * subTurn tưởng lời gọi này là lời gọi lồng của chính lượt đó và không xin chỗ; nhưng mỗi lời gọi ở đây là một CLI
 * riêng trên máy chủ (lập kế hoạch, tới ba nhánh song song, duyệt, làm lại). Không xin thì chúng không tính vào mức
 * của tài khoản lẫn của cả máy, đủ để hết RAM khi nhiều người cùng gửi việc nhiều nhánh. Xin ở làn việc phụ như các
 * việc phụ khác; Autopilot vào hàng việc nền.
 */
export async function slotFor(user: UserRow, signal: AbortSignal, bg: boolean, waitMs: number) {
  const limit = bg ? Math.min(BG_MAX, quickLimit(user)) : quickLimit(user);
  const total = turnsTotal(user);
  const slot = await acquire({ uid: user.id, lane: "quick", bg, limit, total, signal, maxWaitMs: waitMs });
  if (slot === "cancelled") throw new Error("Đã dừng.");
  if (slot === "timeout") throw new Error(BUSY);
  return slot;
}

/**
 * Gói của tài khoản không gồm agent viết code / model của thành viên (ai/subs.ts trả notInPlan): hãng từ chối trước khi
 * chạy, không tốn hạn mức, và lời từ chối đã được ghi nhớ cho tài khoản (noteNoAgent).
 */
export class NotInPlan extends Error {}

/**
 * Thành viên của nhóm ở Synchro Code đi qua đúng luật đổi model của trưởng nhóm (agentturn.ts): gói từ chối agent /
 * model thì chạy lại ngay việc đó bằng model thường cùng hãng của khóa API (server/codemodels.ts codeFallback), và
 * via ghi model đã thật sự chạy để thẻ của nhóm nói rõ. Lần sau đội hình code đã bỏ model đó (lineup.ts). Lượt chỉ
 * dùng gói (plansOnly) thì không đổi sang khóa API: nhánh thử model dự phòng của nó như mọi lỗi khác.
 */
export async function withCodeFallback(
  user: UserRow, c: CallIn, call: (c: CallIn) => Promise<CallOut>, plansOnly = false,
): Promise<CallOut> {
  // Lời từ chối đã ghi (lần trước, hay lời gọi khác của chính lượt này): không mở CLI trên gói chỉ để chờ nó từ chối
  // lần nữa (mỗi lần vài giây), đi thẳng tới model thay như trưởng nhóm (agentturn.ts pickAgentModel).
  const cli = subCli(c.model), block = cli ? await agentBlock(cli, user.id) : [];
  const known = block === "all" || block.includes(splitKey(c.model).id);
  try {
    if (known) throw new NotInPlan(ORCH_PLAN_REFUSED);
    return await call(c);
  } catch (e) {
    if (!(e instanceof NotInPlan) || plansOnly) throw e;
    const alt = await codeFallback(user, c.model);
    if (!alt) throw e;
    // Phần đã giữ trong ngân sách theo giá của model được giao (gói: 0): giữ thêm theo giá của model khóa API trước khi
    // gọi, không đủ thì nhánh thử model dự phòng như mọi lỗi khác thay vì vượt trần chi phí của nhóm.
    if (c.reserve && !c.reserve(usdPer1kOf(alt) * (estTokens(c.prompt) + c.maxTokens) / 1000)) {
      console.log(`[orchestra] gói từ chối ${c.model}, ${alt} vượt trần chi phí của nhóm, không chạy lại`);
      throw e;
    }
    console.log(`[orchestra] gói từ chối ${c.model}, thành viên chạy lại bằng ${alt}`);
    return { ...(await call({ ...c, model: alt })), via: alt };
  }
}

/**
 * Một lời gọi của thành viên: gói qua CLI (một lượt riêng, có tìm web khi cần, giữ chỗ riêng ở cổng lượt), khóa API
 * qua llmcall (tính vào hạn mức chi phí).
 */
async function callModel(user: UserRow, c: CallIn, bg: boolean, signal?: AbortSignal): Promise<CallOut> {
  const ctl = new AbortController(), turn = signal ?? turnSignal();
  const stop = () => ctl.abort();
  turn?.addEventListener("abort", stop, { once: true });
  let late = false;
  const timer = setTimeout(() => { late = true; ctl.abort(); }, c.timeoutMs);
  // Nhóm chạy trong một phiên Levitate: mỗi thành viên (mỗi lần nhóm chạy, mỗi việc, mỗi model) là một agent con của
  // phiên trong bản ghi token theo phiên (server/usage.ts), như agent con của chủ nhà gốc là một hội thoại riêng.
  const outer = usageScope.getStore();
  const link = outer?.sid ? { sid: outer.sid, turn: outer.turn, sub: `${outer.turn ?? 0}:${c.job}:${c.model}` } : {};
  try {
    if (subCli(c.model)) {
      const wait = bg ? WAIT_MS.bg : c.job === "orchestra-plan" ? WAIT_MS.plan
        : c.job === TEAM_JOB ? WAIT_MS.team : WAIT_MS.work;
      const slot = await slotFor(user, ctl.signal, bg, Math.min(wait, c.timeoutMs));
      const turnIn = () => subTurn({
        user, model: c.model, system: c.system, messages: [{ role: "user", content: c.prompt }], effort: c.effort,
        signal: ctl.signal, job: c.job, web: c.web, ephemeral: true, bg,
      });
      const r = await withSlot(slot, () => (outer ? usageScope.run({ ...outer, ...link }, turnIn) : turnIn()));
      const j = r.json as { text?: unknown; error?: unknown; cancelled?: boolean; notInPlan?: unknown };
      if (late) throw new Error(`Quá ${Math.round(c.timeoutMs / 1000)} giây chưa xong.`);
      if (r.status !== 200 && j.notInPlan) throw new NotInPlan(String(j.error ?? `Gói trả lỗi ${r.status}.`));
      if (r.status !== 200 || typeof j.text !== "string" || j.cancelled) {
        throw new Error(String(j.error ?? `Gói trả lỗi ${r.status}.`));
      }
      return { text: j.text, tokens: estTokens(c.system + c.prompt) + estTokens(j.text), usd: 0 };
    }
    const over = overLimit(user, "task");
    if (over) throw new Error(over);
    const t = await resolveModel(c.model);
    if (!t) throw new Error("Model này không còn dùng được.");
    const effort = clampEffort(c.effort, effortCap(permsOf(user).effort, c.model), t.kind);
    let tok = 0, usd = 0;
    const tap = (n: number, cost: number) => { tok += n; usd += cost; };
    const ask = [{ role: "user" as const, content: c.prompt }];
    const text = await aside(() => usageScope.run({ uid: user.id, feature: "chat", tap, ...link },
      () => chatOnce(t, c.system, ask, c.maxTokens, ctl.signal, effort)));
    return { text, tokens: tok || estTokens(c.system + c.prompt) + estTokens(text), usd };
  } catch (e) {
    if (late) throw new Error(`Quá ${Math.round(c.timeoutMs / 1000)} giây chưa xong.`);
    throw e;
  } finally {
    clearTimeout(timer);
    turn?.removeEventListener("abort", stop);
  }
}

/**
 * api: model khóa API đã được gọi trong lượt (để báo người dùng lượt này tính vào hạn mức chi phí API); untrusted: có
 * nhánh mang chữ từ trang web vào câu trả lời cuối (lượt hạ quyền ghi như khi đọc skill chưa kiểm chứng). patches:
 * Synchro Code, bản vá đã qua bước kiểm (theo thứ tự kế hoạch) để kiểm lại sau khi trưởng nhóm áp. report: gửi một bản
 * chụp sau khi nhóm xong việc (trưởng nhóm viết xong, chờ duyệt, dừng) tới đúng nơi lượt này báo sơ đồ.
 */
/**
 * Phần luật của dự án trong lời nhắc hệ thống của Synchro Code (đoạn "Luật dự án: …" khung Code gửi kèm) cho thành
 * viên của nhóm. Phần còn lại là cách agent làm việc (chế độ, định dạng trả lời, công cụ, lệnh gạch chéo, tệp ngữ
 * cảnh): thành viên không có công cụ và phải trả kế hoạch / bản vá đúng định dạng của nhóm, làm theo phần đó thì kế
 * hoạch hỏng và nhóm không chia.
 */
export const projectRules = (system: string) =>
  system.split(/\n{2,}/).filter((p) => p.startsWith("Luật dự án:")).join("\n\n").slice(0, 4000);

export type OrchTurn = {
  boss: string; block: string; state: OrchState; models: number; api: string[]; untrusted: boolean;
  patches: { id: string; diff: string }[]; report: (s: OrchState) => void;
  /** Nhóm còn đang chuẩn bị chất liệu song song với trưởng nhóm (material.ts); state và api của nó còn đổi. */
  live?: LiveTeam;
};

// Số lần một việc chạy nền (Autopilot, tự sửa pull request) được chia cho nhóm mỗi ngày: việc chạy mỗi giờ mà lần nào
// cũng chia thì tốn lượt gói và khóa chung gấp mấy lần cả ngày. Hết lượt thì chạy một model như trước. Đếm trong bộ
// nhớ: khởi động lại máy chủ thì đếm lại, cùng lắm thêm vài lần chia trong ngày đó.
const TASK_DAY = () => num(process.env.SYNCHRO_ORCH_TASK_DAY, 2);
const taskDay = (g.__synchroOrchTaskDay ??= new Map());
export function taskRoom(uid: string, task: string, now = new Date()): boolean {
  const day = now.toISOString().slice(0, 10), k = `${uid}:${task}`, c = taskDay.get(k);
  if (c && c.day === day && c.n >= TASK_DAY()) return false;
  taskDay.set(k, { day, n: c && c.day === day ? c.n + 1 : 1 });
  if (taskDay.size > 5000) taskDay.delete(taskDay.keys().next().value!);
  return true;
}

/**
 * Trần riêng khi trưởng nhóm chạy bằng khóa API (thường là khóa chung của máy chủ, tài khoản chưa nối gói nào): cả
 * nhóm khi đó đều tính tiền khóa API, nên ít lời gọi và ít tiền hơn hẳn lượt có gói. Vẫn trong hạn mức chi phí của
 * người dùng (callModel kiểm overLimit trước mỗi lời gọi). Trần tiền này cũng áp cho lời gọi của nhóm có trưởng nhóm
 * là gói mà gói từ chối agent giữa lượt (chạy lại bằng khóa API, Budget.fallbackUsd); trần số lời gọi thì không, vì
 * lời gọi chạy lại không thêm lượt vào trần.
 */
const API_LEAD = { maxUsd: 0.15, maxCalls: 8 };

/**
 * Chạy nhóm cho một lượt. null: lượt này không chia (câu đơn giản, ít model, trưởng nhóm thấy không có nhánh, hay cả
 * nhóm không làm xong): lượt chạy một model như trước. "cancelled": người dùng bấm Dừng giữa chừng (bản chụp cuối đã
 * ghi "Đã dừng").
 */
export type TurnIn = {
  user: UserRow; q: RouteInput; messages: unknown; name: (k: string) => string;
  /**
   * Model tài khoản dùng được mà nơi gọi đã đọc (khung chat); đội hình của nơi chạy lấy từ lineupFor. keep: nơi gọi
   * loại bớt (model vừa trả lời khi "chạy lại bằng model khác", chỉ gói khi hết hạn mức API...).
   */
  pool?: string[]; keep?: (k: string) => boolean;
  /** Đội hình code nơi gọi đã đọc (server/codemodels.ts codeModels): không dựng lại lần nữa trong lượt. */
  code?: CodeSet;
  /** Người dùng tự chọn Orchestra cho lượt này: việc có từ một bước nối trở lên là chia, như việc nền. */
  eager?: boolean;
  /** Mã việc chạy nền (Autopilot, tự sửa pull request): trần số lần chia mỗi ngày, thành viên vào hàng việc nền. */
  task?: string;
  /** Model của lượt: bộ định tuyến chọn (thắng khi ngang hạng, assign.ts pickTeam), hay người dùng chọn tay (lock). */
  routed?: string;
  /** Người dùng chọn tay model: model đó luôn là trưởng nhóm. */
  lock?: boolean;
  /** Nơi chạy (mặc định khung chat); Synchro Code (có workspace) nhận bản vá từ thành viên. */
  surface?: OrchSurface;
  /** Đội hình lấy thành viên (mặc định theo surface): Synchro Code không có workspace vẫn dùng đội hình code. */
  lineup?: OrchSurface;
  /** Hướng dẫn của dự án / phong cách cho thành viên (họ không thấy lời nhắc hệ thống của đoạn chat). */
  rules?: string;
  /** Lượt studio: thành viên chỉ chuẩn bị chất liệu. */
  studio?: boolean;
  /**
   * Synchro Code: mã nguồn liên quan (chỉ đọc) cho thành viên. Dạng hàm để chỉ đọc workspace khi nhóm thật sự chạy
   * (đã có đội, còn lượt chia trong ngày), không tốn thời gian ở lượt không chia.
   */
  src?: string | (() => Promise<string>);
  /** Synchro Code: kiểm bản vá trên workspace (không ghi); đọc các tệp kế hoạch ghi cho từng nhánh (chỉ đọc). */
  checkPatches?: (items: { id: string; diff: string }[]) => Promise<PatchCheck[]>;
  readFiles?: (paths: string[]) => Promise<{ path: string; text: string }[]>;
  /** Synchro Code: false ở chế độ chỉ phân tích (Architect/Plan, Debug), thành viên không viết bản vá. */
  patches?: boolean;
  /** Thành viên được tìm web (người dùng bật tìm web; phiên Code cho mở trang mới; có người theo dõi lượt). */
  web?: boolean;
  /** Thành viên chỉ là model của gói subscription: không gọi khóa API chung cho việc người dùng không nhờ trực tiếp. */
  plansOnly?: boolean;
  /** Nơi gọi đưa được nhóm đang chạy cho trưởng nhóm (khung chat, có người theo dõi): cho phép nhóm chất liệu. */
  live?: boolean;
  /** Nơi nhóm chạy cho danh sách việc trên mọi thiết bị ("<mã đoạn chat>", "code:<phiên>", "autopilot:<việc>"). */
  where?: string;
  /**
   * Nơi báo sơ đồ, dòng trạng thái và tín hiệu Dừng. Mặc định là lượt chạy bền của khung chat (sự kiện "orch");
   * Synchro Code truyền vào sự kiện agent của nó.
   */
  emit?: (s: OrchState) => void;
  status?: (text: string) => void;
  signal?: AbortSignal;
};
export async function orchestraTurn(o: TurnIn): Promise<OrchTurn | "cancelled" | null> {
  const autopilot = !!o.task;
  const surface = o.surface ?? "chat";
  const images = o.q.images ?? 0;
  // Luật chia chạy trước khi đọc gì thêm: câu đơn giản không chờ đọc đội hình.
  const material = !!o.live && surface === "chat" && o.web !== false;
  const eager = autopilot || !!o.eager;
  if (!shouldSplit(o.q, { pool: 2, autopilot: eager, material }).split) return null;
  const lineupOf = o.lineup ?? surface;
  const picked = o.lock ? o.routed : undefined;
  const lineup = await lineupFor(o.user, lineupOf, o.pool, picked, o.code);
  const pool = lineup.filter((k) => (!o.keep || o.keep(k)) && (!o.plansOnly || !!subCli(k) || k === o.routed)
    && (!orchestratorOnly(k) || k === picked));
  // Chọn tay model (hay model của lượt Code): model đó phải ở trong đội hình, không thì lượt chạy đúng nó như trước.
  if (o.lock && o.routed && !pool.includes(o.routed)) return null;
  const dec = shouldSplit(o.q, { pool: pool.length, autopilot: eager, material });
  if (!dec.split) return null;
  const l = learned();
  const members = pool.map((k) => memberOf(o.user, k, l, autopilot));
  const level = leadLevel(o.q, autopilot);
  const team = pickTeam(members, o.routed, o.lock, { surface, images: images > 0, level });
  if (!team) return null;
  if (o.task && !taskRoom(o.user.id, o.task)) return null;
  const why = {
    branches: dec.branches, level, routed: o.routed, boss: team.boss, manager: team.manager, pool: pool.length,
    surface, images,
  };
  console.log(`[orchestra] ${JSON.stringify(why)}`);
  // Số nhánh chạy cùng lúc không quá số chỗ việc phụ tài khoản còn trống (cổng lượt vẫn giữ mức thật, đây chỉ để
  // không xếp hàng chờ chỗ vô ích).
  const b = budgetOf(autopilot);
  const room = (autopilot ? Math.min(BG_MAX, quickLimit(o.user)) : quickLimit(o.user)) - runningOf(o.user.id, "quick");
  const apiLead = !subCli(team.boss);
  const budget = {
    ...b, parallel: Math.max(1, Math.min(b.parallel, room)), fallbackUsd: Math.min(b.maxUsd, API_LEAD.maxUsd),
    ...(apiLead
      ? { maxUsd: Math.min(b.maxUsd, API_LEAD.maxUsd), maxCalls: Math.min(b.maxCalls, API_LEAD.maxCalls) } : {}),
  };
  const api = new Set<string>();
  const where = o.where ?? (o.task ? `autopilot:${o.task}` : "chat");
  const send = o.emit ?? ((s: OrchState) => { progress("orch", JSON.stringify(s)); });
  // Mọi bản chụp (cả bản cuối nơi gọi gửi qua report) cũng ghi vào danh sách việc của tài khoản ở máy chủ.
  const report = (s: OrchState) => {
    noteServerFlow(o.user.id, where, s);
    send(s);
  };
  if (dec.material) {
    const live = startTeam({ ask: o.q.text, subject: subjectOf(o.q), pool: members, team, budget, rules: o.rules }, {
      call: (c, signal) => {
        if (!subCli(c.model)) api.add(c.model);
        return callModel(o.user, c, false, signal);
      },
      find: (input, signal) => findImages(input, { uid: o.user.id, signal }),
      emit: report, name: o.name, learn, signal: o.signal ?? turnSignal(),
    });
    if (!live) return null;
    return {
      boss: team.boss, block: "", live, get state() { return live.state; }, get api() { return [...api]; },
      models: new Set(live.state.members.map((m) => m.model)).size, untrusted: true, patches: [], report,
    };
  }
  const src = typeof o.src === "function"
    ? await o.src().catch((e: Error) => {
      console.warn("[orchestra] chưa đọc được mã nguồn cho thành viên:", e.message);
      return "";
    })
    : o.src;
  const patches = surface === "code" && o.patches !== false;
  const job = {
    ask: o.q.text, context: contextOf(o.messages), pool: members, team, budget, surface, rules: o.rules,
    studio: o.studio, src, web: o.web !== false, images, patches,
  };
  const signal = () => o.signal ?? turnSignal();
  const out = await orchestrate(job, {
    call: async (c) => {
      const one = (x: CallIn) => callModel(o.user, x, autopilot, o.signal);
      const r = lineupOf === "code" ? await withCodeFallback(o.user, c, one, o.plansOnly) : await one(c);
      const ran = r.via ?? c.model;
      if (!subCli(ran)) api.add(ran);
      return r;
    },
    emit: report,
    status: o.status ?? ((t) => { progress("step", t); }),
    name: o.name, learn, aborted: () => !!signal()?.aborted, checkPatches: o.checkPatches, readFiles: o.readFiles,
    part: (run, id, text) => noteServerPart(o.user.id, run, id, text),
  });
  // Luật đã chia mà nhóm không chạy (trưởng nhóm thấy một nhánh, hết trần, lỗi): lượt chạy một model, ghi lý do để
  // theo dõi luật chia có hay đoán sai không.
  if (!out.ok) {
    console.log(`[orchestra] không chia: ${out.why}`);
    return out.why === "aborted" ? "cancelled" : null;
  }
  const models = new Set([out.boss, ...out.state.tasks.map((t) => t.model)]).size;
  const passed = patches
    ? out.results.filter((r) => !r.conflict && !r.unchecked).map((r) => ({ id: r.id, diff: patchOf(r.text) }))
      .filter((x) => x.diff)
    : [];
  return {
    boss: out.boss, block: teamBlock(out.plan, out.results, patches), state: out.state, models,
    api: [...api], untrusted: out.web, patches: passed, report,
  };
}
