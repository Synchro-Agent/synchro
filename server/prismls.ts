// SPDX-License-Identifier: GPL-3.0-only (phần nối của Levitate với Obsidian Prism, xem ui/codespace/README.md)
// Dịch vụ hội thoại mà Obsidian Prism đọc ở cửa sổ chủ nhà (Home Studio, bảng mức dùng, hạn mức), dựng từ bản ghi của
// Synchro. Ở chủ nhà gốc, trang giữ một đối tượng dịch vụ trên cây React (getUserStatus, getAllCascadeTrajectories,
// getCascadeTrajectory, retrieveUserQuotaSummary); renderer-rpc-adapter.mjs của Prism tìm đối tượng đó và gọi, rồi
// telemetry-service.mjs, usage-core.js, home-studio-panel.js của upstream tự tính mọi con số. Levitate đặt đúng đối
// tượng ấy trên cây React (ui/codespace/hoststore.tsx); mỗi phương thức hỏi máy chủ ở /api/code/prism/ls, và tệp này
// trả lời bằng hình dạng của chủ nhà gốc:
// - hội thoại: phiên Levitate (code_sessions) với mã GUID suy ra một-một từ mã phiên (shared/prismid.ts); agent con:
//   từng thành viên Orchestra của phiên (code_usage.sub), là một hội thoại con có cha là phiên;
// - bước và siêu dữ liệu sinh: mỗi lời gọi model đã ghi (code_usage) là một bước của agent kèm số token, model, thời
//   gian của lời gọi (lúc gửi, tới chữ đầu tiên, tới khi xong) và cỡ ngữ cảnh của model mà nhà cung cấp báo;
// - người dùng: tên, email và các model Levitate đang cho chọn;
// - hạn mức: các cửa sổ 5 giờ / tuần của gói đã đăng nhập và hạn mức chi phí API mà Synchro đang theo dõi.
// Không có số nào do tệp này tự tính ra: chỉ chép bản ghi sang hình dạng chủ nhà gốc trả.
import "server-only";
import crypto from "node:crypto";
import { db, type UserRow } from "./authstore";
import { getSession, listSessions } from "./codestore";
import { codeModels } from "./codemodels";
import { apiModelName, mergedProviders, planModelName, SUB, subCli, subUsage, type PlanWindow } from "./ai/subs";
import { modelParams } from "./modelreg";
import { forceGate } from "./quotaforce";
import { usageState } from "./usage";
import { catalog, shownModels } from "./providers";
import { ALL } from "../shared/catalog";
import { cascadeOf, MAX_SUB, sidOfCascade } from "../shared/prismid";
import { WORK } from "../shared/workroot";

type Ts = { seconds: string; nanos: number };
type Row = { id: number; sid: number; sub: string; at: number; model: string; input: number; output: number;
  cache_read: number; cache_write: number; think: number; plan: number; ms: number | null; ttft: number | null };

const tsOf = (ms: number): Ts => ({ seconds: String(Math.floor(ms / 1000)), nanos: (ms % 1000) * 1_000_000 });
// Mã trạng thái lượt của chủ nhà gốc: 2 đang chạy, 1 rảnh (ui-runtime.js, telemetry-scope.mjs so đúng hai số này).
const RUNNING = 2, IDLE = 1;
// Kiểu bước và trạng thái bước "đã xong" của chủ nhà gốc cho một câu trả lời của agent (bước plannerResponse).
const STEP_PLANNER = 15, STEP_DONE = 3;

/**
 * Số model của chủ nhà gốc là một enum; Synchro đặt tên model bằng chuỗi. Prism chỉ dùng số này để nhận ra cùng một
 * model giữa các lần đọc, nên một số ổn định suy ra từ khóa model là đủ (tên hiện ra lấy từ modelDisplayName).
 */
const modelEnum = (key: string) => 1000 + (crypto.createHash("sha1").update(key).digest().readUInt32BE(0) % 1_000_000);

const rowsOf = (uid: string, sid: number) =>
  db().prepare("SELECT * FROM code_usage WHERE user_id = ? AND sid = ? ORDER BY id").all(uid, sid) as Row[];

/** Số bước, mốc đầu và mốc cuối của từng agent trong mọi phiên: danh sách hội thoại chỉ cần chừng đó, không đọc cả
 *  bảng (tài khoản dùng lâu có hàng trăm nghìn dòng). Theo thứ tự xuất hiện đầu tiên như rowsOf. */
type Tally = { sid: number; sub: string; steps: number; first: number; last: number };
const talliesOf = (uid: string) => db().prepare(`SELECT sid, sub, COUNT(*) AS steps, MIN(at) AS first, MAX(at) AS last
  FROM code_usage WHERE user_id = ? GROUP BY sid, sub ORDER BY MIN(id)`).all(uid) as Tally[];

/** Số agent con (1…) của từng khóa sub trong một phiên, theo thứ tự xuất hiện đầu tiên; quá MAX_SUB thì bỏ. */
function subIndex(rows: { sub: string }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of rows) if (r.sub && !out.has(r.sub) && out.size < MAX_SUB) out.set(r.sub, out.size + 1);
  return out;
}

/** Tên hiện của một khóa model đã ghi ("anthropic/claude-…", "sub-claude/opus"); không biết thì giữ phần sau "/". */
async function namer(user: UserRow) {
  const names = await codeModels(user).then((m) => m.names, (e: Error) => {
    console.warn(`[prism-ls] không đọc được danh sách model của Levitate: ${e.message}`);
    return new Map<string, string>();
  });
  const cache = new Map<string, string>();
  return async (key: string) => {
    let n = cache.get(key);
    if (n) return n;
    n = names.get(key) ?? (subCli(key) ? planModelName(user.id, key) : await apiModelName(key).catch(() => null))
      ?? key.slice(key.indexOf("/") + 1);
    cache.set(key, n);
    return n;
  };
}

/** Khoảng thời gian theo dạng JSON của protobuf Duration ("1.234s"), như chủ nhà gốc trả. */
const dur = (ms: number) => `${(ms / 1000).toFixed(3)}s`;

/**
 * Thời gian sinh của một lời gọi theo các trường chủ nhà gốc báo: timeToFirstToken (tới chữ đầu tiên) và
 * streamingDuration (từ chữ đầu tiên tới khi xong). Lời gọi trả một lần (không chạy dạng luồng) không có mốc chữ đầu
 * tiên: cả câu trả lời về cùng lúc, nên thời gian sinh là cả lời gọi và không có timeToFirstToken. Bản ghi không đo
 * thời gian (cũ hơn bảng thời gian, hay gói đăng nhập: CLI không báo thời gian từng lời gọi) thì không có trường nào.
 */
function timing(r: Row): Record<string, string> {
  if (r.ms === null || r.ms < 0) return {};
  if (r.ttft === null || r.ttft > r.ms) return { streamingDuration: dur(r.ms) };
  return { timeToFirstToken: dur(r.ttft), streamingDuration: dur(r.ms - r.ttft) };
}

/** Cỡ cửa sổ ngữ cảnh mà nhà cung cấp báo cho model (sổ model của Synchro); không biết thì không báo. */
function maxContext(key: string): number | null {
  const i = key.indexOf("/");
  if (i <= 0 || subCli(key)) return null;
  try {
    const ctx = modelParams(key.slice(0, i), key.slice(i + 1))?.ctx;
    return typeof ctx === "number" && ctx > 0 ? ctx : null;
  } catch (e) {
    console.warn(`[prism-ls] không đọc được sổ model cho ${key}: ${(e as Error).message}`);
    return null;
  }
}

/**
 * Thư mục làm việc của từng phiên theo cách chủ nhà gốc báo: URI thư mục, tên thư mục là tên dự án mà Home Studio hiện
 * ở ô lọc. Thư mục thật của phiên tên là "s<số>", người dùng không nhận ra, nên URI kết thúc bằng tên phiên. Hai phiên
 * trùng tên thì thêm số thứ tự như trình quản lý tệp, để Prism không gộp mức dùng của chúng.
 */
const NAME_MAX = 44;
function folderNames(list: { id: number; title: string }[]): Map<number, string> {
  const seen = new Map<string, number>(), out = new Map<number, string>();
  for (const s of [...list].sort((a, b) => a.id - b.id)) {
    const flat = s.title.replace(/[\\/]+/g, " ").replace(/\s+/g, " ").trim() || `s${s.id}`;
    const name = flat.length > NAME_MAX ? flat.slice(0, NAME_MAX - 1).trimEnd() + "\u2026" : flat;
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    out.set(s.id, n > 1 ? `${name} (${n})` : name);
  }
  return out;
}
const workspaceOf = (sid: number, name: string) =>
  [{ workspaceFolderAbsoluteUri: `file://${WORK}/s${sid}/${encodeURIComponent(name)}` }];

/** getUserStatus: tên, email và các model Levitate đang cho chọn (nhãn như bảng chọn model). */
export async function userStatus(user: UserRow) {
  const m = await codeModels(user).catch((e: Error) => {
    console.warn(`[prism-ls] không đọc được danh sách model của Levitate: ${e.message}`);
    return null;
  });
  const clientModelConfigs = (m?.usable ?? []).map((key) => ({
    label: m?.names.get(key) ?? key, modelId: key, modelOrAlias: { model: modelEnum(key) },
  }));
  return { userStatus: { email: user.email, name: user.name ?? "", cascadeModelConfigData: { clientModelConfigs } } };
}

/**
 * getAllCascadeTrajectories: các phiên Levitate có bước (lời gọi model đã ghi) hoặc đang chạy, kèm các agent con đã
 * có bản ghi. Như máy chủ ngôn ngữ của chủ nhà gốc chỉ biết hội thoại đã có bước: phiên tạo trước khi Synchro ghi
 * token theo phiên không có quỹ đạo nào để đọc.
 */
export function allTrajectories(user: UserRow, o: { excludeSubtrajectories?: boolean } = {}) {
  const bySid = new Map<number, Tally[]>();
  for (const r of talliesOf(user.id)) (bySid.get(r.sid) ?? bySid.set(r.sid, []).get(r.sid)!).push(r);
  const out: Record<string, unknown> = {};
  const sessions = listSessions(user.id).filter((s) => !s.deleted && Number.isSafeInteger(s.id) && s.id >= 0);
  const folders = folderNames(sessions);
  for (const s of sessions) {
    const workspaces = workspaceOf(s.id, folders.get(s.id) ?? `s${s.id}`);
    const own = bySid.get(s.id) ?? [];
    if (!own.length && !s.running) continue;
    const id = cascadeOf(s.id);
    const last = Math.max(s.updated, s.touched, ...own.map((r) => r.last));
    out[id] = {
      summary: s.title || undefined, stepCount: own.find((r) => !r.sub)?.steps ?? 0, createdTime: tsOf(s.id),
      lastModifiedTime: tsOf(last), status: s.running ? RUNNING : IDLE, workspaces,
    };
    if (o.excludeSubtrajectories) continue;
    for (const [sub, n] of subIndex(own)) {
      const mine = own.find((r) => r.sub === sub)!;
      out[cascadeOf(s.id, n)] = {
        summary: undefined, stepCount: mine.steps, createdTime: tsOf(mine.first),
        lastModifiedTime: tsOf(mine.last), status: IDLE, workspaces,
        parentConversationId: id,
        trajectoryMetadata: { parentConversationId: id, rootConversationId: id, nestingDepth: 1, isSubagent: true },
      };
    }
  }
  return { trajectorySummaries: out };
}

/** getCascadeTrajectory: các lời gọi model của phiên (hay của một agent con) là các bước kèm siêu dữ liệu sinh. */
export async function trajectory(user: UserRow, cascadeId: string) {
  const ref = sidOfCascade(cascadeId);
  const s = ref ? getSession(user.id, ref.sid) : null;
  if (!ref || !s || s.deleted) return { status: IDLE, numTotalSteps: 0, numTotalGeneratorMetadata: 0,
    trajectory: { cascadeId, steps: [], generatorMetadata: [] } };
  const all = rowsOf(user.id, ref.sid);
  const subKey = ref.sub ? [...subIndex(all)].find(([, n]) => n === ref.sub)?.[0] : "";
  const rows = subKey === undefined ? [] : all.filter((r) => r.sub === subKey);
  const name = await namer(user);
  const steps = [], generatorMetadata = [];
  const caps = new Map<string, number | null>();
  for (const [i, r] of rows.entries()) {
    // Lời gọi bắt đầu lúc gửi yêu cầu (at là lúc có đủ câu trả lời); không đo được thì chỉ có mốc at.
    const done = tsOf(r.at), start = r.ms !== null && r.ms >= 0 ? tsOf(r.at - r.ms) : done;
    const num = modelEnum(r.model), label = await name(r.model);
    if (!caps.has(r.model)) caps.set(r.model, maxContext(r.model));
    const max = caps.get(r.model);
    steps.push({ type: STEP_PLANNER, status: STEP_DONE, step: { case: "plannerResponse", value: { response: "" } },
      metadata: { createdAt: start, startedAt: start, completedAt: done } });
    generatorMetadata.push({ stepIndices: [i], chatModel: {
      model: num, modelDisplayName: label, ...timing(r),
      chatStartMetadata: { createdAt: start, ...(max ? { contextWindowMetadata: { maxContextTokens: max } } : {}) },
      usage: { model: num, inputTokens: String(r.input), outputTokens: String(r.output),
        thinkingOutputTokens: String(r.think), responseOutputTokens: String(Math.max(0, r.output - r.think)),
        cacheReadTokens: String(r.cache_read), cacheWriteTokens: String(r.cache_write),
        apiProvider: r.plan ? "plan" : r.model.split("/")[0] },
    } });
  }
  const parent = ref.sub ? cascadeOf(ref.sid) : "";
  return {
    status: !ref.sub && s.running ? RUNNING : IDLE, numTotalSteps: steps.length,
    numTotalGeneratorMetadata: generatorMetadata.length,
    trajectory: { cascadeId: cascadeId.toLowerCase(), steps, generatorMetadata,
      ...(parent ? { metadata: { parentConversationId: parent, rootConversationId: parent, nestingDepth: 1 } } : {}) },
  };
}

// Hãng có gói đăng nhập (CLI) mà hạn mức hiện thành một nhóm, cùng thứ tự với Cài đặt → Usage.
const PLAN_VENDORS = [["anthropic", "claude"], ["openai", "codex"], ["google", "agy"], ["xai", "grok"]] as const;
const iso = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString() : undefined);
const frac = (pct: number | null | undefined) => Math.max(0, Math.min(1, 1 - (pct ?? 0) / 100));

// Một cổng cho cả tiến trình (giữ qua lần nạp lại mô-đun khi phát triển), xem server/quotaforce.ts.
const shared = globalThis as { __synPrismQuotaGate?: ReturnType<typeof forceGate> };
const takeForceRefresh = (shared.__synPrismQuotaGate ??= forceGate());

/**
 * retrieveUserQuotaSummary: mỗi gói đã đăng nhập là một nhóm (như chủ nhà gốc tách nhóm theo hãng báo), cửa sổ
 * phiên 5 giờ và cửa sổ tuần là hai bucket; hạn mức chi phí API của Synchro (khi quản trị viên đặt) là thêm một nhóm.
 * Phần còn lại = 1 − phần trăm đã dùng mà hãng / Synchro báo; giờ đặt lại lấy nguyên.
 */
export async function quotaSummary(user: UserRow, o: { forceRefresh?: boolean } = {}) {
  const fresh = takeForceRefresh(user.id, o.forceRefresh === true);
  const groups: { displayName: string; description: string; buckets: unknown[] }[] = [];
  const main = shownModels();
  const api = (await catalog()).map((x) => ({ ...x, models: main.includes(ALL) ? x.models
    : x.models.filter((m) => main.includes(m.key)) })).filter((x) => x.models.length);
  const merged = await mergedProviders(user, api).catch((e: Error) => {
    console.warn(`[prism-ls] không đọc được nguồn model của tài khoản: ${e.message}`);
    return api;
  });
  for (const [vendor, cli] of PLAN_VENDORS) {
    const plan = merged.some((x) => x.kind === vendor && (x.source === "plan" || x.plan?.cli === cli));
    if (!plan) continue;
    const sub = await subUsage(user, cli, fresh ? { fresh: true } : { idle: true }).catch((e: Error) => {
      console.warn(`[prism-ls] không đọc được hạn mức gói ${cli}: ${e.message}`);
      return null;
    });
    const byGroup = new Map<string, PlanWindow[]>();
    for (const w of sub?.windows ?? []) {
      if (w.kind === "other") continue;
      const g = w.group ?? "";
      (byGroup.get(g) ?? byGroup.set(g, []).get(g)!).push(w);
    }
    for (const [g, ws] of byGroup) {
      const id = `${cli}${g ? "-" + g.toLowerCase().replace(/[^a-z0-9]+/g, "-") : ""}`;
      groups.push({ displayName: g ? `${SUB[cli].name} · ${g}` : SUB[cli].name, description: sub?.plan ?? "",
        buckets: ws.map((w) => ({ bucketId: `${id}-${w.kind === "session" ? "5h" : "weekly"}`, displayName: w.label,
          window: w.kind === "session" ? "5h" : "weekly", disabled: false,
          remaining: { case: "remainingFraction", value: frac(w.usedPct) }, resetTime: iso(w.resetsAt) })) });
    }
  }
  const lim = usageState(user).limits.filter((l) => l.limit !== null && (l.key === "session" || l.key === "weekly"));
  if (lim.length) groups.push({ displayName: "Synchro API", description: "USD", buckets: lim.map((l) => ({
    bucketId: `synchro-api-${l.key === "session" ? "5h" : "weekly"}`, displayName: l.key,
    window: l.key === "session" ? "5h" : "weekly", disabled: false,
    remaining: { case: "remainingFraction", value: frac(l.pct) }, resetTime: iso(l.resetAt) })) });
  return { response: { groups } };
}
