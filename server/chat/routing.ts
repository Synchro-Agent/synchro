import "server-only";
// Phần định tuyến của bộ xử lý chat (tách từ chatengine.ts, H3 bước 6a): điểm vào chatPost / chatExec, chọn model và đường chạy của lượt
// (gói CLI, khóa API, đường nhanh, đổi model khi lỗi), khởi động sẵn (prewarmChat), chọn skill / studio / thư viện cho lượt (skillSet).
import { enabledSkills, recordUse } from "../skillstore";
import { skillsPrompt, skillTools, type ToolRun } from "../skillruntime";
import { can, canModel, deniedMsg, limit, modelDeniedMsg, permsOf, type UserRow } from "../authstore";
import {
  clampEffort, connPolicy, effortCap, EFFORTS, isEffort, legacyModel, type CapsState,
} from "../../shared/catalog";
import { asSurface } from "../../shared/surface";
import { catalog, shownModels, pickDefault, resolveModel } from "../providers";
import { ConnectorSession, connectedApps, connectorsPrompt } from "../connectors";
import { notConnectLink } from "../composio";
import { browserDefault, capsState, skillsOn } from "../caps";
import { overLimit, usageScope } from "../usage";
import { addSpan, currentTrace, markPrompt, markProviderCall, noteModel, span, spanOn, spanSync } from "../tracing";
import {
  type Exec as RunExec, deltaStep, inboxWaiting, lateInbox, liveNow, offerSkills, onAdded, onArtDone, onArtOpen,
  pinLive, progress, registerExec, stage, takeInbox, takenInbox, toolUseSeen, turnSignal,
} from "../runs";
import { prepareHistory } from "../transpile";
import { expandFileRefs } from "../fileproc";
import { READ_REF_TOOL } from "../refs";
import { validateArgs } from "../../shared/connschema";
import { ARTCHECK_RULES, CHECK_ARTIFACT_TOOL, READ_ARTIFACT_TOOL } from "../artcheck";
import { cleanBase, type ArtState } from "../../shared/vfs";
import { ARTIFACT_RULES, ASK_RULES, VIZ_RULES } from "../../shared/artifacts";
import { AUTO, autoEffort, effortLabel, inputOfChat, needsNoTools, typedText, routeModel, taskLabel, taskOf as routeTask, type RouteInput } from "../router";
import { everywhereSkills, studioOf } from "../plugins";
import { ownSkillFits } from "../skillroute";
import { convUntrusted, deskTainted, markDeskTaint } from "../convtrust";
import { CODE_RULES, runCodeTool, runner } from "../coderun";
import { buildNote, buildRules, buildTools, picturesOn, type BuildTurn } from "./buildtools";
import type { OutFile } from "../outputs";
import { anthropicWebSearch, isFrontier } from "../../shared/modelrules";
import { effortsOf, untested } from "../modelreg";
import { chatOnce, HttpErr, vendorSay, toAnthropic, toOpenAI, toResponses, withPages } from "../llmcall";
import { apiAgreed, prewarmClaude, sessionPlain, SUB, subCli, subTurn } from "../ai/subs";
import { planResetMsg, sharedKeyMsg } from "../limitmsg";
import { PROJECT_DOC_RULES, PROJECT_DOC_TOOL, projectDocsLong, projectIns } from "../projectdocs";
import { REJECTED_RULE, rejectedBlock, stripAppliedNotes, withProjectIns, withRejected } from "../../shared/turnctx";
import { turnPulse } from "../../shared/turnpulse";
import { IMAGE_RULES, imageTool } from "../ai/imagegen";
import { scrubServerPaths } from "../ai/imagefiles";
import { BRIDGE_HOLD, openBridge } from "../mcpbridge";
import { attachedNames, deliveryGap, joinCont } from "./delivery";
import { clearStall, noteStall, stalledModels, usableModels } from "../ai/anymodel";
import { knownGone, MOVED_WHY, movedModel, MOVES, rereadModels, type Moved } from "../ai/modelnow";
import { adoptNow, pendingKeys, regName, type Refused } from "../modelreg";
import { learnFromTurn } from "../memory";
import { saveReplyArts } from "../artsave";
import {
  afterTurn, BRAIN_RULES, BRAIN_TOOLS, brainRecallHybrid, type RecallTrace, topRule, warmRecall,
} from "../brain";
import { agyOwnTool, deniedError, deniedNudge, EMPTY_ERR, EMPTY_NUDGE, MAX_NUDGE, NUDGE, stalled } from "../stall";
import { CONT_JOB } from "../ai/helperquota";
import { onceSaid } from "../../shared/runtext";
import { TASK_TOOL, taskBrowser, taskOf, taskRules } from "../tasktools";
import { locked } from "../sendlock";
import { resolveTool } from "../connproxy";
import { getPrefs as codePrefs } from "../codestore";
import { BROWSER_RULES, BROWSER_TOOLS, chatFiles, releaseBrowser, type BrowserCtx } from "../browsertools";
import { chromeReady, surfacePrefs } from "../browserext";
import { fastNeedsTools, holdNeedTools } from "./needtools";
import { seesImages } from "../visioncaps";
import { codeModels } from "../codemodels";
import { pickable } from "../orchestra/lineup";
import type { LiveTeam } from "../orchestra/material";
import {
  finishState, orchOk, orchestraTurn, pauseState, projectRules, resumeState, shouldSplit, stopState, withTeam,
  type OrchTurn,
} from "../orchestra";
import type { OrchState } from "../../shared/orchestra";
import { addCarry, type Carry, carryOf, handoffBlock, mergeCarry } from "./handoff";
import {
  useProfile, lastUserText, DEFAULT_SYSTEM, FAST_RULES, contextOf, estimate, pinnedBlock, artifactMessages,
  QUALITY_RULES, BRIDGE_CLIS, brainOn, CLI_TOOLS_NOTE, NARRATE_RULES, withRecall, designOf, nowBlock, crisisBlock,
  ARTIFACT_SYSTEM, useMemory, withDesignImages,
} from "./prompt";
import { sweep, pending, unparkApproval, type Decision, needsAsk, applyEdit, NOT_RUN } from "./approvals";
import { notePlan } from "./planmerge";
import { desktopTurn, type DeskTurn } from "../desktop/turn";
import type { CallOrigin } from "../../shared/desktop/protocol";
import { skillSet, STUDIO_RULES, warmSkillSet } from "./skillset";
import { once, others, prepLine, redo } from "./turnprep";
import { cliSteer, followupBlock, followupFor, midTurn } from "./clisteer";
import {
  askedMore, execute, reply, toolLoop, type Exec, PLAN_TOOL, announceOffline, bridgeCall,
  live, keepImages, sayOut, checkAnswer, renderEarly, holdAnswer, settleGate, withTurnArts, usedLibs,
  closeClaim, gapAsk, gapOf, hadBefore,
  mockAdapter, anthropicAdapter, citeOf, responsesAdapter, openaiAdapter, healPatch, isAbort, patchHealAsk,
  assistantTexts, patchHealMerge, priorArts, taintDesk, hasAttachedFiles, designState,
  type Hist,
} from "./tools";
import { CONN_CALL, connProxy, connTools } from "../conntools";
import { GEMINI_WEB_TOOL, WEB_DESC } from "../websearch";

/** Tệp gửi thêm giữa lượt: run_code, browser_upload thấy như tệp có từ đầu; nội dung ngoài nên máy Mac hỏi lại. */
function followFiles(x: Exec) {
  onAdded((ask, typed) => {
    // Chữ người dùng gõ đứng riêng ở đầu: tên tệp ảnh sắp tạo lấy từ đó (requestSlug), không lấy từ nội dung tệp.
    const content = [typed, ask].map((text) => ({ type: "text", text }));
    x.msgs = [...(Array.isArray(x.msgs) ? x.msgs : []), { role: "user", content }];
    if (x.bctx) x.bctx.files = chatFiles(x.msgs, x.uid, () => x.outs);
    if (x.desk) taintDesk(x);
  });
}

type Who = { user: UserRow };
// Bộ não tổng hợp: kéo vài ghi chú liên quan nhất tới câu hỏi vào tầng động (chat lẫn Synchro Code; không trong
// đoạn chat ẩn danh). Bộ nhớ luôn bật: cờ memory cũ của trình duyệt (body.memory) không còn được đọc. Câu chào, cảm
// ơn không có gì để nhớ lại. Đo riêng để biết phần chuẩn bị của lượt nằm ở đâu. Kết hợp từ khóa và nghĩa (embedding
// bằng khóa OpenAI / Gemini sẵn có), có ngân sách thời gian; không có khóa thì như trước, chỉ từ khóa.
// Bước tìm skill từng chạy trước và đã chờ embedding của cùng câu hỏi chừng này; giờ hai bước chạy cùng lúc nên phần
// nhớ lại được cộng thêm đúng chừng đó, để ghi chú nào trước đây kịp tới thì nay vẫn kịp.
const SKILL_EMBED_MS = 120;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const recallOf = async (body: Record<string, any>, u: UserRow, conv: string | undefined, scope: object) => {
  if (!useProfile(body) || body.incognito) return "";
  if (routeTask(routeInput(body, u)) === "chat") return "";
  const t0 = Date.now();
  const trace = (tr: RecallTrace) => {
    if (tr.ms <= 20 && tr.mode !== "hybrid") return;
    const vec = tr.vecMs !== undefined ? ` vec=${tr.vecMs}ms` : "", rank = tr.reranked ? ` rerank=${tr.reranked}` : "";
    console.log(`[timing] chat recall=${tr.ms}ms mode=${tr.mode}${vec}${rank} hits=${tr.ids.length}`);
  };
  const out = await span("brain recall", "retrieval", () => brainRecallHybrid(u, lastUserText(body.messages), conv,
    { overlapMs: SKILL_EMBED_MS, others: () => others(scope, "recall"), trace })).catch(() => "");
  if (Date.now() - t0 > 20) console.log(`[timing] chat recall total=${Date.now() - t0}ms`);
  return out;
};
/** Lượt này đi đường nhanh được không: chat thường, không tệp, không skill tự chọn, không dự án hay hướng dẫn riêng, phiên của CLI chưa từng gọi công cụ, và câu hỏi rõ ràng không cần công cụ. */
async function fastTurn(body: Record<string, any>, user: UserRow, cli: NonNullable<ReturnType<typeof subCli>>, conv?: string): Promise<boolean> { // eslint-disable-line @typescript-eslint/no-explicit-any
  return plainAsk(body, user) && sessionPlain(user.id, conv, cli) && !(await hasOwnSkill(user, body.messages));
}
/** Phần của fastTurn chỉ nhìn câu hỏi: false thì chắc chắn là lượt đầy đủ, chuẩn bị được ngay khi chưa biết model. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function plainAsk(body: Record<string, any>, user: UserRow): boolean {
  if (process.env.SYNCHRO_FAST_CHAT === "0" || body.noFast || !body.skills || body.feature === "code" || body.feature === "artifact" || body.project || body.studio || taskOf(body)) return false;
  // Gửi từ Synchro Desktop: đường nhanh không có công cụ nên model không làm được gì trên máy Mac.
  if (body.desktop) return false;
  if ((body.system && body.system !== DEFAULT_SYSTEM) || (Array.isArray(body.pinned) && body.pinned.length) || (Array.isArray(body.pickedSkills) && body.pickedSkills.length)) return false;
  return needsNoTools(routeInput(body, user)) && !/\bref_[\w-]{6,}/.test(JSON.stringify(body.messages ?? ""));
}
// Đường nhanh không có mục lục skill: người dùng cài skill giọng văn thương hiệu mà "viết email xin nghỉ phép" vẫn đi đường nhanh thì model không biết có skill đó, skill bị bỏ qua đúng ở việc nó được viết ra. Chỉ xét skill người dùng tự bật, không xét kho danh mục dùng chung (kho lớn thì câu nào cũng khớp).
async function hasOwnSkill(user: UserRow, messages: unknown) {
  if (!can(user, "skills") || !skillsOn(user)) return false;
  const text = lastUserText(messages), own = [...await enabledSkills(user.id, null), ...everywhereSkills(user.id)];
  return !!text && ownSkillFits(text, own);
}
// Lựa chọn của người dùng ở bộ chọn: model, nỗ lực, nút Bộ nhớ. Từng chỉ khởi động sẵn theo Tự động và bộ nhớ bật, nên ai chọn tay Sonnet, đổi nỗ lực hay tắt Bộ nhớ thì tiến trình đợi sẵn không bao giờ khớp (khóa của hồ gồm cả model, nỗ lực, hướng dẫn).
export type WarmPick = { model?: unknown; effort?: unknown };
const prewarmed = new Map<string, { at: number; sig: string; pick: WarmPick }>();
// Khởi động thật cách nhau ít nhất chừng này, dù lựa chọn có đổi: không có nó, đổi vòng 4 tổ hợp model, nỗ lực là mỗi lần một CLI mới, tiến trình cũ bị bỏ mà vẫn đang thoát nên không được tính vào mức của máy.
const WARM_GAP_MS = Number(process.env.SYNCHRO_WARM_GAP_MS) || 15_000;
const warmLater = new Set<string>();
const QUICK_ASKS = ["xin chào", "viết email xin nghỉ phép"];
/** Mở trang, quay lại tab, đổi model: khởi động sẵn tiến trình cho câu kế tiếp, đúng model, nỗ lực và hướng dẫn đường nhanh sẽ dùng. Mỗi lựa chọn tối đa một lần mỗi phút; không tốn lượt nào của gói. */
export async function prewarmChat(user: UserRow, o: WarmPick & { force?: boolean } = {}) {
  if (process.env.SYNCHRO_FAST_CHAT === "0") return;
  const now = Date.now(), had = prewarmed.get(user.id);
  // Lời gọi không nói gì (mở bộ chọn model, /api/models): giữ lựa chọn đã biết thay vì quay về Tự động.
  const pick: WarmPick = o.model === undefined && o.effort === undefined
    ? had?.pick ?? {} : { model: o.model, effort: o.effort };
  const sig = JSON.stringify([pick.model, pick.effort]);
  if (!o.force && had?.sig === sig && now - had.at < 60_000) return;
  if (!o.force && had && now - had.at < WARM_GAP_MS) {
    // Vừa khởi động xong: ghi nhớ lựa chọn mới nhất, tới hẹn mới khởi động một lần cho nó, các lựa chọn ở giữa thì bỏ.
    prewarmed.set(user.id, { ...had, pick });
    if (!warmLater.has(user.id)) { warmLater.add(user.id); setTimeout(() => { warmLater.delete(user.id); void prewarmChat(user).catch(() => {}); }, had.at + WARM_GAP_MS - now).unref?.(); }
    return;
  }
  if (prewarmed.size > 2000) prewarmed.clear();
  prewarmed.set(user.id, { at: now, sig, pick });
  try { warmRecall(user.id); } catch {}
  void warmSkillSet(user).catch((e: Error) => { console.warn("[chat] dựng sẵn bộ skill:", e.message); });
  const { usable } = await usableModels(user);
  const body = { skills: true, feature: "chat" };
  const pc = capsState(user).caps;
  if (!pc) return;
  const system = [`${topRule(user.id)}\n\n${DEFAULT_SYSTEM}`, FAST_RULES, contextOf(body, user)].filter(Boolean).join("\n\n");
  const chosen = typeof pick.model === "string" && pick.model !== AUTO ? legacyModel(pick.model) : null;
  // Chọn tay model mà model đó chưa dùng được thì lượt thật cũng không chạy trên đó: không khởi động gì.
  if (chosen && !usable.includes(chosen)) return;
  // Hai kiểu câu mở đầu hay gặp nhất: câu chào, câu hỏi (nỗ lực thấp) và nhờ viết ngắn (nỗ lực vừa). Tiến trình gắn chặt với model và nỗ lực nên mỗi kiểu một tiến trình; cùng model và mức thì chỉ một.
  const seen = new Set<string>();
  for (const text of QUICK_ASKS) {
    const q: RouteInput = { text, attachments: 0, turns: 1, studio: false };
    const r = routeModel(q, usable);
    const model = chosen ?? r?.model;
    // Nỗ lực đúng như lượt thật sẽ tính: chọn tay thì giữ, "Tự động" thì theo câu; Tự động còn chọn cả model thì chưa chọn tay nỗ lực cũng theo câu.
    const effort = isEffort(pick.effort) ? pick.effort : chosen && pick.effort !== "auto" ? undefined : autoEffort(q);
    // Codex: app-server của tài khoản (G2.3) phục vụ mọi model và nỗ lực, một lần là đủ.
    if (!model || (subCli(model) !== "claude" && subCli(model) !== "codex") || seen.has(subCli(model) === "codex" ? "codex" : `${model}|${effort}`)) continue;
    seen.add(subCli(model) === "codex" ? "codex" : `${model}|${effort}`);
    prewarmClaude({ user, model, effort, system });
  }
}
/** Bộ nhớ vừa đổi thì hướng dẫn hệ thống đổi: tiến trình đợi sẵn không còn khớp với lượt sau. Khởi động lại đúng lựa chọn đã biết của người dùng. */
export const rewarmAfterMemory = (user: UserRow) => prewarmChat(user, { force: true });
/** Một lượt gọi model: body là JSON trình duyệt gửi lên /api/llm. scope.feature được đặt lại theo loại lượt (tính mức dùng).
 *  model = "auto": Synchro chọn model theo độ khó của yêu cầu (router.ts) trong các model tài khoản được dùng, rồi chạy như bình thường. */
export async function chatPost(body: Record<string, any>, c: Who, scope: { feature: string }): Promise<Response> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const res = await scrubApplied(await chatPostTurn(body, c, scope));
  await deskSeenAfter(res, scope);
  return res;
}
// Lượt có công cụ máy Mac mang phần đổi của thư mục đã kết nối (<folder_changes>). Mọi lần thử của một lượt (đổi
// model khi lỗi, chạy lại đủ công cụ) dùng chung đối tượng scope; lần thử sau báo lại phần đổi vì chưa lần nào được
// coi là đã thấy.
const deskSeen = new WeakMap<object, () => void>();
/** Lượt trả lời xong (không lỗi, không bị dừng trước chữ đầu): phần đổi đã báo mới tính là model đã thấy. */
async function deskSeenAfter(res: Response, scope: object) {
  const seen = deskSeen.get(scope);
  if (!seen) return;
  deskSeen.delete(scope);
  if (res.status !== 200) return;
  const j = (await res.clone().json().catch((e: unknown) => {
    console.warn("[desktop] đọc kết quả lượt để ghi phần đổi thư mục:", e);
    return null;
  })) as Record<string, unknown> | null;
  if (!j || j.error || (j.cancelled && !j.text)) return;
  seen();
}
/** Lọc đầu ra: model bắt chước dòng "_Đã áp dụng hướng dẫn của bạn: “…”_" kiểu cũ (trích lại hướng dẫn cá nhân) thì bỏ dòng đó khỏi câu trả lời cuối. */
async function scrubApplied(res: Response): Promise<Response> {
  const j = (await res.clone().json().catch(() => null)) as Record<string, unknown> | null;
  if (!j || typeof j.text !== "string") return res;
  const text = stripAppliedNotes(j.text);
  return text === j.text ? res : Response.json({ ...j, text }, { status: res.status });
}
// Các bước chuẩn bị của lượt (turnprep.ts), gọi ở chatPostTurn để chạy sớm và ở chatTurn để lấy kết quả.
type Body = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const convOf = (body: Body) => (typeof body.conv === "string" && body.conv.length <= 64 ? body.conv : undefined);
const lastTyped = (body: Body) => typedText((Array.isArray(body.messages) ? body.messages : [])
  .filter((m: { role?: string } | null) => m?.role === "user").pop());
const studioFor = (body: Body, user: UserRow) => (body.skills && can(user, "skills") ? studioOf(body.studio) : null);
const skillsStep = (body: Body, user: UserRow, scope: object) => {
  const studio = studioFor(body, user);
  const key = [!!body.skills, studio, body.project, lastTyped(body), body.recentSkills, body.pickedSkills];
  return once(scope, "skills", key,
    () => span("skills", "retrieval", () => skillSet(user, body, body.messages, studio)));
};
const recallStep = (body: Body, user: UserRow, scope: object) =>
  once(scope, "recall", [lastUserText(body.messages), convOf(body)], () => recallOf(body, user, convOf(body), scope));
const deskStep = (body: Body, user: UserRow, scope: object) => once(scope, "desk", [body.desktop], () => {
  const st = capsState(user);
  return deskOf(user, body, convOf(body), chromeHere(user.id, body, !!st.caps.browse, st));
});
const designStep = (body: Body, user: UserRow, scope: object, caps: Parameters<typeof designOf>[1],
  ctx: NonNullable<Parameters<typeof designOf>[4]>) => {
  const studio = studioFor(body, user);
  return once(scope, "design", [lastTyped(body), caps, studio, ctx.sees, ctx.agy],
    () => designOf(body, caps, studio, convOf(body), ctx));
};
/** Bắt đầu ngay phần không phụ thuộc model, cùng lúc với việc đọc danh sách model và chọn model. Câu đơn giản sẽ đi
 *  đường nhanh (không dùng bộ skill, không có máy Mac) thì chỉ nhớ lại. */
function prepareTurn(body: Body, user: UserRow, scope: object) {
  if (!body.skills || body.feature === "artifact" || body.estimate === true) return;
  void recallStep(body, user, scope);
  if (plainAsk(body, user)) return;
  void deskStep(body, user, scope);
  void skillsStep(body, user, scope);
}
async function chatPostTurn(body: Parameters<typeof chatPost>[0], c: Who, scope: { feature: string }): Promise<Response> {
  // Tệp của các lượt trước đi cùng lịch sử: model nào trả lời lượt này (kể cả model vừa đổi) cũng thấy đúng tài liệu đang bàn.
  if (Array.isArray(body.messages)) { const msgs = body.messages; body = { ...body, messages: await span("file refs", "history", () => expandFileRefs(msgs, lastUserText(msgs), c.user.id)) }; }
  // Hướng dẫn của dự án luôn có trong lời nhắc hệ thống, ở mọi đường đi của lượt (turnctx.withProjectIns): trình duyệt chỉ có bản rút gọn của dự án
  // thì lấy bản đã đồng bộ lên máy chủ. Làm trước khi chọn model và đường nhanh / đầy đủ, nên đường nào cũng có.
  if (body.project !== undefined && body.project !== null && useProfile(body) && body.feature !== "code") {
    const sys = withProjectIns(typeof body.system === "string" ? body.system : "", projectIns(c.user.id, body.project), { clientFull: body.pjFull === true, base: DEFAULT_SYSTEM });
    if (sys !== body.system) body = { ...body, system: sys };
  }
  // Tệp đính kèm bị từ chối (thẻ tệp báo lỗi ở khung soạn): khối <attachments_rejected> đứng đầu tin nhắn mới nhất và một dòng trong hướng dẫn hệ thống,
  // để model nói đúng tệp nào không đọc được và vì sao, không trả lời như thể tin nhắn không có tệp. Có khối thì không đi đường nhanh (hướng dẫn khác mặc định).
  const rej = Array.isArray(body.messages) ? rejectedBlock(body.rejected) : "";
  if (rej) body = { ...body, messages: withRejected(body.messages as unknown[], rej), system: `${body.system || DEFAULT_SYSTEM}\n\n${REJECTED_RULE}` };
  if (typeof body.resume === "string") return resumeTurn(body, c, scope);
  const r0 = Date.now(), models = body.model === AUTO ? usableModels(c.user) : null;
  prepareTurn(body, c.user, scope);
  if (!models) return withSwitch(await pickedTurn(body, c, scope), body, c.user, [String(body.model)]);
  // Chọn trong đúng các model bộ chọn model đang hiện: nhóm của hãng đang dùng gói subscription thì chọn model của gói,
  // không tự chuyển sang khóa API (tierOf xếp hạng được cả "sub-claude/opus", "sub-claude/haiku"…). Gói hết hạn mức thì không chọn.
  let all = await models;
  // Hãng vừa thay cả đội hình và model mới còn chờ thử: thử ngay một model thay vì báo là không có model nào.
  if (!all.allowed.length && await adoptNow(pendingKeys().filter((k) => canModel(c.user, k)))) {
    all = await usableModels(c.user);
  }
  const { groups } = all;
  // plansOnly: hết hạn mức chi phí API (usage.ts overLimit) mà đang để Tự động: hạ xuống gói subscription đã kết nối thay vì khóa chat.
  const plansOnly = typeof body.plansOnly === "string" ? body.plansOnly : "";
  const allowed = plansOnly ? all.allowed.filter((k) => !!subCli(k)) : all.allowed, usable = plansOnly ? all.usable.filter((k) => !!subCli(k)) : all.usable;
  if (plansOnly && !usable.length) return Response.json({ error: plansOnly, usageLimit: true }, { status: 429 });
  const blocked = new Set(allowed.filter((k) => !usable.includes(k)));
  // Tên model như ở bộ chọn model ("Claude Sonnet 4.5"), không phải mã thô ("claude-sonnet-4-5-20250929").
  const shown = (k: string) => groups.flatMap((g) => g.models).find((m) => m.key === k)?.name ?? regName(k)
    ?? k.split("/").pop();
  const q = routeInput(body, c.user);
  // avoidModel: người dùng bấm "Chạy lại bằng model khác" dưới câu trả lời của chế độ Tự động: vẫn Tự động, chỉ tránh model vừa trả lời.
  const pool = usable.length ? usable : allowed;
  const skip = typeof body.avoidModel === "string" && pool.includes(body.avoidModel) ? [body.avoidModel] : [];
  // Nhật ký định tuyến (D1.6) chỉ ghi ở đây — lượt chat thật; rerun khi người dùng bấm "Chạy lại bằng model khác".
  const rerun = typeof body.avoidModel === "string" && !!body.avoidModel;
  const avoid = [...skip, ...stalledModels(c.user.id, pool)];
  const route = routeModel(q, pool, { avoid, log: { rerun }, sees: seesImages });
  const routeAttrs = route ? { "synchro.route.model": route.model, "synchro.route.task": route.task } : undefined;
  addSpan("routing", "routing", r0, Date.now(), routeAttrs);
  const noModel = "Tài khoản của bạn chưa được dùng model nào. Hãy liên hệ quản trị viên.";
  if (!route) return Response.json({ error: noModel }, { status: 403 });
  if (plansOnly) progress("note", PLANS_ONLY_NOTE);
  // Orchestra: việc có nhiều nhánh thì cả nhóm model cùng làm, trưởng nhóm viết câu trả lời cuối bằng đúng đường chat
  // dưới đây. Quyết định bằng luật (không gọi model): câu đơn giản đi thẳng như cũ. "Chạy lại bằng model khác" không
  // chia: người dùng xin câu trả lời của một model khác, chạy lại cả nhóm thì tốn lại mọi nhánh cho đúng việc đã làm.
  const team = orchOk(body) && !rerun
    ? await orchestraTurn({
      ...teamOpts(body, c.user), q, messages: body.messages, pool: pool.filter((k) => !avoid.includes(k)),
      // Đội hình code (Code không workspace) không lấy danh sách trên: model đang treo vẫn phải bị loại, và hết hạn
      // mức chi phí API thì nhóm cũng chỉ gồm model của gói (không đổi sang khóa API khi gói từ chối agent).
      keep: (k) => !avoid.includes(k), task: taskOf(body)?.id, name: (k) => shown(k) ?? k, routed: route.model,
      plansOnly: !!plansOnly,
    })
    : null;
  if (team === "cancelled") return Response.json({ model: route.model, text: "", cancelled: true });
  // Cả nhóm vừa làm xong một việc dài: thư mục trên máy Mac và bộ nhớ có thể đã khác lúc lượt bắt đầu. Nhóm chạy song
  // song (live) thì chưa có gì trôi qua: dùng luôn phần đã chuẩn bị.
  if (team && !team.live) redo(scope, "desk", "recall");
  const r = team
    ? { ...route, model: team.boss, alt: [route.model, ...route.alt].filter((k) => k !== team.boss) }
    : route;
  const live = team?.live;
  if (live) onArtOpen(live.stop);
  const turnBody = team ? { ...body, messages: teamAdds(live ? body.messages : withTeam(body.messages, team.block)) }
    : body;
  // Nỗ lực: người dùng để "Tự động" (hoặc chưa chọn) thì theo độ khó của việc; chọn tay thì giữ lựa chọn đó.
  // Trưởng nhóm hợp nhất kết quả của cả nhóm nên không dưới mức "cao".
  const autoE = team && (r.effort === "low" || r.effort === "medium") ? "high" : r.effort;
  // Tự động chọn model không có "ultra" (AUTO_EFFORTS): lựa chọn cũ còn sót lại thì chạy ở mức tối đa.
  const effort = body.effort === "auto" || !isEffort(body.effort) ? autoE
    : clampEffort(body.effort, "max", [...EFFORTS]);
  progress("note", team ? teamNote(team, shown(r.model) ?? r.model)
    : `Tự động chọn ${shown(r.model)} · việc ${taskLabel(r.task)} · nỗ lực ${effortLabel(effort)}`);
  const fromSub = !!subCli(r.model);
  // Còn model của CLI khác để chuyển thì không chờ lâu khi tài khoản đang chạy lượt Antigravity / Grok khác; không còn thì chờ như chọn tay.
  const auto = r.alt.some((k) => !blocked.has(k) && !!subCli(k) && subCli(k) !== subCli(r.model));
  // Thành viên đã tìm web: chữ trang web nằm trong khối kết quả của nhóm, nên lượt này hạ quyền ghi như khi đọc skill
  // chưa kiểm chứng (connector ghi, Chrome của người dùng phải hỏi trước). Chỉ lượt này: khối không lưu vào đoạn chat.
  const untrusted = !!team?.untrusted;
  // Tin nhắn thêm đọc trước lúc này (teamAdds) đã nằm trong turnBody.
  const asked0 = takenInbox().length;
  let res = await orClose(team, chatTurn({ ...turnBody, model: r.model, effort }, c, scope,
    { auto, untrusted, team: live }));
  let used = r.model;
  const tried = [r.model];
  // Model lỗi / quá tải / hết hạn mức / cần đăng nhập lại / treo / từ chối nội dung / trả lời rỗng: thử lần lượt các
  // model dự phòng (ưu tiên hãng khác) mà người dùng không phải làm gì, tối đa năm model, không model nào hai lần.
  // Gói subscription chỉ chuyển sang gói khác; sang khóa API chỉ khi người dùng đã đồng ý dùng khóa của hãng đó.
  // out: gói / hãng hỏng cả (đăng nhập, hết gói, treo) bị bỏ trong lượt này; weak: chỉ model đó hỏng (từ chối, rỗng,
  // hãng trả 400), model khác cùng gói vẫn thử được nhưng sau mọi gói khác.
  const out = new Set<string>(), weak = new Set<string>();
  const home = (k: string) => subCli(k) ?? k.split("/")[0];
  // Lý do đã chuyển model (để báo lại cho người dùng sau khi lượt xong, không chỉ trong dòng tiến trình lúc chạy).
  let switchedWhy = "";
  // Model đầu hết hạn mức gói: hạn mức nào và bao giờ hồi (H1.2), nối sau câu "đã trả lời bằng …".
  let resetNote = "";
  // Model trước đã làm được một phần rồi lỗi: bàn giao cho model sau làm tiếp (handoff.ts), không chạy lại.
  let carry: Carry | null = null;
  // worked: đã có bước có tác dụng (gửi thư, chạy code…) ở bất kỳ model nào của lượt.
  let worked = false;
  while (!turnSignal()?.aborted && tried.length < MAX_MODELS) {
    const j0 = (await res.clone().json().catch(() => ({}))) as FailJson;
    if (!canSwitch(res.status, j0)) break;
    // Treo, lỗi phía hãng: nhớ vài phút. Mỗi tin nhắn tiếp theo từng chọn lại đúng model đang treo, chờ thêm 60-90 giây
    // rồi mới chuyển. Từ chối nội dung hay trả lời rỗng là chuyện của câu hỏi này, không phải gói đang hỏng.
    const own = !!j0.refused || !!j0.empty;
    const sick = (j0.stalled || res.status === 504 || res.status >= 500) && !j0.busy && !own;
    if (sick && subCli(used)) noteStall(c.user.id, subCli(used)!);
    (oneModel(res.status, j0, used) ? weak : out).add(home(used));
    worked ||= !!j0.partialWork;
    const lost = lostModel(j0);
    if (lost) await rereadModels(c.user, used, lost);
    const fresh = new Set((await usableModels(c.user).catch((e: Error) => {
      console.warn("[auto] chưa đọc được danh sách model dự phòng:", e.message);
      return { usable: [] as string[] };
    })).usable);
    const left = r.alt.filter((k) => !tried.includes(k) && fresh.has(k) && !out.has(home(k))
      && (!!subCli(k) || (!plansOnly && (!fromSub || apiAgreed(c.user.id, k)))));
    // Không còn model nào đã biết từ đầu lượt: hãng thay cả đội hình thì model thay nó chưa có trong danh sách đó.
    const heir = !left.length && lost ? (await movedModel(c.user, used, q))?.to : null;
    const next = left.find((k) => !weak.has(home(k))) ?? left[0] ?? (heir && !tried.includes(heir) ? heir : null);
    if (!next) break;
    const why = j0.refused ? "từ chối nội dung này" : j0.empty ? "trả lời rỗng"
      : j0.modelGone ? MOVED_WHY[j0.cliBehind ? "cli" : subCli(used) ? "off" : "gone"]
      : j0.notInPlan ? MOVED_WHY.plan : j0.quota || j0.planLimit ? "đã hết hạn mức"
      : j0.rate ? "đang giới hạn tốc độ" : res.status === 409 ? "cần đăng nhập lại" : j0.busy ? "đang chạy lượt khác"
      : j0.stalled || res.status === 504 ? "không phản hồi" : "đang gặp lỗi";
    // Có phần đã làm: model sau làm tiếp thay vì làm lại từ đầu. Model làm tiếp cũng lỗi thì cộng dồn (addCarry), model
    // kế tiếp thấy mọi bước đã làm; model lỗi mà chưa làm gì thêm thì phần bàn giao cũ giữ nguyên.
    const part = carryOf(j0, shown(used) ?? used, why);
    if (part) carry = addCarry(carry, part);
    // Model trước đã dùng công cụ: đọc lại thư mục và bộ nhớ, những thứ công cụ có thể đã đổi.
    if (part || j0.partialWork) redo(scope, "desk", "recall");
    // Tin nhắn thêm trong lượt nằm ở phiên của model trước: gửi lại cho model sau, cùng tin vừa tới chưa ai đọc.
    for (const t of takeInbox()) progress("steer", t);
    const asked = takenInbox().slice(asked0);
    let msgs = turnBody.messages;
    if (carry) msgs = withTeam(msgs, handoffBlock(carry));
    if (asked.length) msgs = withTeam(msgs, followupBlock(asked));
    progress("note", `${shown(used)} ${why}, ${carry ? "chuyển phần còn lại" : "chuyển"} sang ${shown(next)}`);
    if (!switchedWhy) {
      switchedWhy = `${shown(used)} ${why}`;
      const cli = subCli(used);
      if ((j0.quota || j0.planLimit) && cli && Number(j0.resetsAt) > Date.now()) resetNote = planResetMsg(j0.quota === "model" ? "model" : "plan", j0.quota === "model" ? shown(used) ?? used : SUB[cli].name, Number(j0.resetsAt));
    }
    // Model sau chưa thấy gì nhóm đã giao cho model trước; trên màn hình chỉ giữ phần nó làm tiếp.
    live?.again();
    pinLive(carry?.text ?? "");
    deltaStep();
    used = next; tried.push(next);
    const o = { auto: true, untrusted: untrusted || !!carry, team: live };
    res = await orClose(team, chatTurn({ ...turnBody, messages: msgs, model: next, effort }, c, scope, o));
  }
  if (res.status === 200 && subCli(used)) clearStall(c.user.id, subCli(used)!);
  const j0 = await (await withSwitch(res, body, c.user, tried)).json().catch(() => ({}));
  // Model cuối cũng lỗi: phần các model trước đã làm vẫn trả về cùng lời báo lỗi, người dùng bấm tiếp tục được.
  const j = carry ? { ...mergeCarry(j0, carry), ...(res.status === 200 ? {}
    : { partial: true, ...(worked ? { partialWork: true } : {}) }) } : j0;
  // Hết hạn mức ở mọi gói đã kết nối: nói thẳng là hết cả và lúc sớm nhất có lại (thẻ lỗi hiện giờ theo múi giờ của người dùng), đừng để người dùng tưởng đổi gói khác là được.
  if (res.status === 429 && (j.planLimit || j.quota)) {
    const now = await usableModels(c.user).catch(() => null);
    if (now && !now.usable.length && now.plansOut.count > 1) { j.error = "Các gói đã kết nối đều đã hết hạn mức."; if (now.plansOut.resets) j.resetsAt = now.plansOut.resets; delete j.switchTo; }
  }
  // Tự động đã chuyển model trong lượt này: nói rõ ở câu trả lời (switched) và một lần trên thanh thông báo (notice).
  const switched = res.status === 200 && used !== r.model && switchedWhy ? `${switchedWhy}, nên Synchro đã trả lời bằng ${shown(used)}.${resetNote ? ` ${resetNote}` : ""}` : "";
  // Tự động chọn model chạy bằng khóa API chung trong khi tài khoản đã kết nối gói (kể cả gói đang tạm hết hạn mức): một dòng nói lượt này tính vào hạn mức chi phí API (H1 bổ sung).
  // Orchestra: thành viên chạy bằng khóa API (chỉ khi không gói nào làm được nhánh đó) cũng được báo, không chỉ model
  // viết câu trả lời cuối.
  const keyModels = [...new Set([...(subCli(used) ? [] : [used]), ...(team?.api ?? [])])];
  const keyNote = res.status === 200 && keyModels.length && allowed.some((k) => !!subCli(k))
    ? sharedKeyMsg(keyModels.map((k) => shown(k) ?? k).join(", ")) : "";
  if (team) teamDone(team, res.status, j, { key: used, name: shown(used) ?? used });
  return Response.json({ ...j, model: j.model ?? used, ...(switched ? { switched, ...(j.notice ? {} : { notice: switched }) } : {}), ...(keyNote ? { keyNote, ...(j.notice || switched ? {} : { notice: keyNote }) } : {}), ...(plansOnly && res.status === 200 && !j.notice && !switched ? { notice: PLANS_ONLY_NOTE } : {}), ...(res.status !== 200 && tried.length > 1 ? { tried: tried.map(shown) } : {}), auto: { tier: r.tier, vendor: r.vendor, task: r.task, effort, why: r.why, ...(used !== r.model ? { fallback: used } : {}) } }, { status: res.status });
}
// Tự động: số model tối đa một lượt được thử.
const MAX_MODELS = 5;
type FailJson = {
  usageLimit?: boolean; partialWork?: boolean; quota?: string; planLimit?: string; rate?: boolean; stalled?: boolean;
  busy?: boolean; resetsAt?: number | null; notInPlan?: string; scope?: string; text?: string; files?: unknown[];
  trace?: Carry["trace"]; partial?: boolean; refused?: boolean; empty?: boolean; vendor?: boolean;
  modelGone?: boolean; cliBehind?: boolean;
};
/**
 * Lỗi mà model khác làm được: hãng lỗi, quá tải, hết hạn mức, cần đăng nhập, gói không có model này, và mọi mã lỗi do
 * chính hãng trả qua khóa API (vendor: khóa bị từ chối, hết số dư, 400 vì lịch sử, 404). Lỗi 4xx của Synchro (nội dung
 * không hợp lệ, không có quyền) và hết hạn mức chi phí API của người dùng thì model nào cũng vậy: không chuyển.
 */
const canSwitch = (status: number, j: FailJson) => !j.usageLimit && status >= 400
  && ([409, 429, 500, 502, 503, 504, 529].includes(status) || (status === 403 && !!j.notInPlan) || !!j.vendor
    || !!j.modelGone);
/** Chỉ model này hỏng (hết hạn mức riêng, gói không có nó, từ chối nội dung, trả lời rỗng): model khác cùng gói vẫn
 *  chạy được. Khóa API: chỉ khóa bị từ chối hay hết số dư mới là lỗi của cả hãng. */
const oneModel = (status: number, j: FailJson, key: string) => j.quota === "model" || j.scope === "model"
  || !!j.refused || !!j.empty || (!subCli(key) && ![401, 402, 403].includes(status));
// Số vòng làm tiếp trong một lượt CLI: Synchro tự nhắc / tự kiểm, và đọc tin người dùng nhắn thêm (việc dài có thể
// nhận nhiều tin bổ sung).
const MAX_GATES = 6, MAX_ASKS = 20;
const PLANS_ONLY_NOTE = "Đã hết hạn mức API của bạn trên Synchro, nên Tự động đang dùng gói đã kết nối (Claude, ChatGPT, Gemini, Grok) thay vì khóa chat.";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function teamOpts(body: Record<string, any>, user: UserRow) {
  // Lời nhắc hệ thống riêng của đoạn chat (hướng dẫn dự án đã ghép ở chatPostTurn, vai của cuộc gọi giọng nói): thành
  // viên không thấy đoạn chat nên phải nhận lại phần này, không thì nhánh làm sai luật của dự án. Synchro Code (không
  // workspace) gửi cả cách agent làm việc (chế độ, định dạng, lệnh, tệp ngữ cảnh): thành viên chỉ nhận đoạn luật dự án
  // như lượt Code có workspace, phần còn lại làm hỏng định dạng kế hoạch và bản làm của thành viên.
  const own = typeof body.system === "string" && body.system.trim() && body.system !== DEFAULT_SYSTEM;
  const code = body.feature === "code";
  const rules = !own ? "" : code ? projectRules(String(body.system)) : String(body.system);
  const task = taskOf(body)?.id;
  return {
    // Nhóm chạy song song với trưởng nhóm: chỉ ở đoạn chat có luồng sự kiện để hiện thẻ ngay và đang có người chờ.
    live: !task && !code && typeof body.orchTag !== "string",
    user, rules, studio: !!studioOf(body.studio), lineup: code ? "code" as const : "chat" as const,
    // Tìm web luôn bật như model trả lời (không còn nút tắt ở khung soạn); quản trị viên vẫn chặn bằng quyền web.
    web: can(user, "web"),
    // orchTag: lượt chờ kết quả (cuộc gọi, Code không workspace) đặt mã riêng để hỏi thẻ của nhóm qua /api/orchestra.
    where: task ? `autopilot:${task}` : typeof body.orchTag === "string" && body.orchTag ? body.orchTag.slice(0, 80)
      : typeof body.conv === "string" && body.conv ? body.conv : undefined,
  };
}

/**
 * Bản chụp cuối của nhóm sau khi trưởng nhóm viết xong (hoặc không viết được): báo lên khung chat và để trong câu trả
 * lời (Autopilot hiện lại từ kết quả của lần chạy). Lượt dừng chờ duyệt công cụ thì chưa xong: giữ bản đang viết.
 */
function teamDone(
  open: OrchTurn, status: number, j: Record<string, unknown>, writer: { key: string; name: string },
) {
  // Nhóm còn chạy song song: lượt xong, lỗi hay dừng thì không nhánh nào được ở lại "đang chạy".
  open.live?.end();
  const team = open.live ? { ...open, live: undefined } : open;
  const text = typeof j.text === "string" ? j.text : "";
  const approval = (j.approval as { id?: unknown } | undefined)?.id;
  const s = j.cancelled ? stopState(team.state)
    : typeof approval === "string" ? pauseState(team.state)
      : finishState(team.state, status === 200, text, writer);
  if (typeof approval === "string") holdTeam(approval, { team, writer });
  team.report(s);
  j.orchestra = s;
}

/** Lượt của trưởng nhóm ném lỗi giữa chừng: đóng nhóm đang chạy song song rồi mới để lỗi đi tiếp. */
const orClose = <T>(team: OrchTurn | null, p: Promise<T>): Promise<T> => p.catch((e: unknown) => {
  if (team?.live) {
    team.live.end();
    team.report(finishState(team.live.state, false, ""));
  }
  throw e;
});

/** Dòng ghi chú của lượt có nhóm: ai dẫn, mấy model. */
const teamNote = (team: OrchTurn, lead: string) => (team.live
  ? `Orchestra · ${team.models} model · trưởng nhóm ${lead} thiết kế và viết`
  : `Orchestra · ${team.models} model · trưởng nhóm ${lead} viết câu trả lời`);

/**
 * Tin người dùng nhắn thêm trong lúc nhóm Orchestra làm các nhánh (có khi vài phút): đưa ngay vào tin của trưởng nhóm.
 * Để tới lượt của trưởng nhóm thì CLI phải khởi động rồi bị cắt, còn Grok ở lượt đầu không cắt được nên viết xong cả
 * câu trả lời rồi mới đọc tin và viết lại.
 */
function teamAdds(messages: unknown): unknown {
  const more = takeInbox();
  if (!more.length) return messages;
  for (const t of more) progress("steer", t);
  return withTeam(messages, followupBlock(more));
}

// Nhóm của lượt đang chờ người dùng duyệt công cụ, theo mã lần duyệt: lượt chạy tiếp (body.resume) ghi bản chụp cuối
// cho đúng nhóm đó. Chỉ trong bộ nhớ như chính lần duyệt (approvals.ts): máy chủ khởi động lại thì cả hai cùng mất.
type Held = { team: OrchTurn; writer: { key: string; name: string } };
const hg = globalThis as { __synchroOrchHeld?: Map<string, Held & { at: number }> };
const held = (hg.__synchroOrchHeld ??= new Map());
function holdTeam(id: string, h: Held) {
  held.set(id, { ...h, at: Date.now() });
  // Lần duyệt bị bỏ dở (người dùng không bấm gì): bỏ nhóm cũ nhất, quá một ngày thì bỏ hẳn.
  for (const [k, v] of held) if (held.size > 500 || Date.now() - v.at > 86_400_000) held.delete(k); else break;
}
/**
 * Lượt chạy tiếp sau khi người dùng duyệt công cụ. Lượt đó thuộc nhóm Orchestra thì thẻ về lại "trưởng nhóm đang viết"
 * rồi ghi bản chụp cuối khi xong (hay lại chờ duyệt), không để thẻ đứng mãi ở bước chờ duyệt.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function resumeTurn(body: Record<string, any>, c: Who, scope: { feature: string }): Promise<Response> {
  const h = held.get(String(body.resume));
  if (!h) return chatTurn(body, c, scope);
  held.delete(String(body.resume));
  const state: OrchState = resumeState(h.team.state);
  h.team.report(state);
  const res = await chatTurn(body, c, scope);
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  teamDone({ ...h.team, state }, res.status, j, h.writer);
  return Response.json(j, { status: res.status });
}

/** Hãng không còn cho chạy đúng model này (khác với hãng lỗi, hết hạn mức): model khác cùng nguồn vẫn chạy được. */
const lostModel = (j: FailJson): Refused | null => (j.cliBehind ? "cli" : j.modelGone ? "gone"
  : j.notInPlan && j.scope === "model" ? "plan" : null);
/**
 * Lượt trên model chọn tay. Hãng đã gỡ model đó (sổ biết rồi, hay chính lượt này vừa bị từ chối trước lần dò kế tiếp)
 * thì trả lời bằng model thay nó ở cùng gói / cùng khóa và nói rõ, thay vì để người dùng tự đi đổi model. Bản thay thế
 * cũng bị từ chối (gỡ cùng lúc, cần CLI mới hơn) thì thử bản kế. Model đã làm dở việc gì thì không chạy lại.
 */
async function pinnedTurn(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: Record<string, any>, c: Who, scope: { feature: string }, o: TurnOpts = {},
): Promise<Response> {
  // Không gửi model: model mặc định của quản trị viên, cũng có thể vừa bị gỡ.
  const key = (typeof body.model === "string" && body.model ? legacyModel(body.model) : null)
    || pickDefault(await catalog(), shownModels());
  if (!key || body.estimate === true) return chatTurn(body, c, scope, o);
  const find = () => movedModel(c.user, key, routeInput(body, c.user));
  let m: Moved | null = knownGone(c.user, key) ? await find() : null;
  for (let n = 0; ; n++) {
    const to = m?.to ?? null;
    if (m && to) {
      if (n) deltaStep();
      progress("note", `${m.was} ${MOVED_WHY[m.why]}, chuyển sang ${m.name}`);
    }
    const res = await chatTurn(to ? { ...body, model: to } : body, c, scope, o);
    if (res.status === 200) {
      if (!m || !to) return res;
      const j = (await res.json()) as Record<string, unknown>;
      const switched = `${m.was} ${MOVED_WHY[m.why]}, nên Synchro đã trả lời bằng ${m.name}.`;
      return Response.json({ ...j, model: j.model ?? to, switched, ...(j.notice ? {} : { notice: switched }) });
    }
    const j = (await res.clone().json().catch(() => ({}))) as FailJson, lost = lostModel(j);
    if (!lost || j.text || j.partialWork || turnSignal()?.aborted || n >= MOVES) return res;
    await rereadModels(c.user, to ?? key, lost);
    m = await find();
    if (!m?.to || m.to === to) return res;
  }
}

/**
 * Lượt người dùng chọn tay model: model đó là trưởng nhóm (lock) và viết câu trả lời cuối như khi không chia; nhóm chỉ
 * làm các nhánh phụ bằng các model khác tài khoản dùng được. Nỗ lực giữ đúng lựa chọn của người dùng.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function pickedTurn(body: Record<string, any>, c: Who, scope: { feature: string }): Promise<Response> {
  const q = routeInput(body, c.user), task = taskOf(body)?.id, opts = teamOpts(body, c.user);
  // Luật chia chạy trước (không gọi gì): câu đơn giản đi thẳng như trước, không đọc thêm danh sách model.
  const rule = { pool: 2, autopilot: !!task, material: opts.live && opts.web };
  if (!orchOk(body) || !shouldSplit(q, rule).split) return pinnedTurn(body, c, scope);
  const model = (typeof body.model === "string" && body.model ? legacyModel(body.model) : null)
    || pickDefault(await catalog(), shownModels());
  const all = await usableModels(c.user);
  const pool = all.usable.length ? all.usable : all.allowed;
  // Synchro Code (không workspace): model chọn tay có thể là model chỉ Code có (codex của khóa API), không nằm trong
  // danh sách của chat; hay là model thường bộ chọn của Code vẫn liệt kê (khóa API hãng khác cạnh gói), không nằm
  // trong đội hình code. Nhận model ở một trong hai danh sách; đội hình code (đưa luôn cho nhóm khỏi đọc lại) tự thêm
  // model chọn tay làm trưởng nhóm, như lượt agent của Code.
  const code = body.feature === "code" ? await codeModels(c.user).catch((e: Error) => {
    console.warn("[orchestra] chưa đọc được đội hình code:", e.message);
    return null;
  }) : undefined;
  if (code === null) return pinnedTurn(body, c, scope);
  if (!model || !pickable(model, pool, code) || !canModel(c.user, model)) return pinnedTurn(body, c, scope);
  const names = new Map([...all.groups.flatMap((g) => g.models).map((m) => [m.key, m.name] as const),
    ...(code?.names ?? [])]);
  const shown = (k: string) => names.get(k) ?? k.split("/").pop() ?? k;
  // Người dùng chọn model của gói: lượt này trước đây không bao giờ tốn khóa API chung, nên nhóm cũng chỉ gồm model
  // của gói (không đủ gói thì không chia). Chọn model khóa API thì nhóm lấy như chế độ Tự động.
  const team = await orchestraTurn({
    ...opts, q, messages: body.messages, pool, name: shown, routed: model, lock: true, task,
    plansOnly: !!subCli(model), ...(code ? { code } : {}),
  });
  if (team === "cancelled") return Response.json({ model, text: "", cancelled: true });
  if (!team) return pinnedTurn(body, c, scope);
  progress("note", teamNote(team, shown(model)));
  if (team.live) onArtOpen(team.live.stop);
  else redo(scope, "desk", "recall");
  const messages = teamAdds(team.live ? body.messages : withTeam(body.messages, team.block));
  const res = await orClose(team, pinnedTurn({ ...body, model, messages }, c, scope,
    { untrusted: team.untrusted, team: team.live }));
  const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const wrote = typeof j.model === "string" ? j.model : model;
  teamDone(team, res.status, j, { key: wrote, name: shown(wrote) });
  // Thành viên chạy bằng khóa API trong khi tài khoản có gói: nói rõ lượt này có tính vào hạn mức chi phí API.
  const keyNote = res.status === 200 && team.api.length && all.allowed.some((k) => !!subCli(k))
    ? sharedKeyMsg(team.api.map(shown).join(", ")) : "";
  return Response.json({ ...j, ...(keyNote ? { keyNote, ...(j.notice ? {} : { notice: keyNote }) } : {}) },
    { status: res.status });
}
// Lỗi của gói mà còn model của gói khác dùng được: gợi ý sẵn để người dùng đổi bằng một lần bấm (máy chủ thật không có khóa API để đề nghị thay).
async function withSwitch(res: Response, body: Record<string, any>, user: UserRow, tried: string[]): Promise<Response> { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (res.status === 200 || !body.skills || body.feature === "artifact") return res;
  const j = (await res.clone().json().catch(() => null)) as FailJson | null;
  if (!j || !canSwitch(res.status, j)) return res;
  const { usable, groups } = await usableModels(user).catch(() => ({ usable: [] as string[], groups: [] as { models: { key: string; name: string }[] }[] }));
  const cli = subCli(tried[tried.length - 1]);
  // Gói subscription: chỉ gợi ý gói khác (không tự đưa sang khóa API). Model chạy bằng khóa API mà người dùng chọn tay: gợi ý model của hãng khác
  // đang dùng được, để thẻ lỗi có nút "Dùng model khác" thay vì tự đổi sau lưng người dùng.
  const vendor = (k: string) => k.split("/")[0];
  const last = tried[tried.length - 1], q = routeInput(body, user);
  const left = usable.filter((k) => !tried.includes(k) && !!subCli(k) === !!cli);
  const away = left.filter((k) => (cli ? subCli(k) !== cli : vendor(k) !== vendor(last)));
  const pick = (list: string[]) => routeModel(q, list, { sees: seesImages });
  // Model khác cùng gói / cùng khóa chỉ được gợi ý khi lỗi là của riêng model đó. Từ chối nội dung hay trả lời rỗng thì
  // hãng khác dễ làm được hơn nên xét trước; người chỉ có một gói vẫn có nút đổi thay vì chỉ thử lại model vừa lỗi.
  const own = j.quota === "model" || j.scope === "model";
  const next = own ? pick(left) : pick(away) ?? (oneModel(res.status, j, last) ? pick(left) : null);
  if (!next) return res;
  const name = groups.flatMap((g) => g.models).find((m) => m.key === next.model)?.name ?? next.model.split("/").pop();
  // Đổi lên model mạnh nhất của hãng thì mỗi lượt tốn hơn hẳn: nút đổi phải nói trước.
  const heavy = isFrontier(next.model) && !isFrontier(last);
  return Response.json({ ...j, switchTo: { model: next.model, name, ...(heavy ? { heavy } : {}) } }, { status: res.status });
}
// Thông tin của yêu cầu mới nhất cho bộ định tuyến (router.inputOfChat).
// Ứng dụng người dùng đang nối đi kèm mỗi lượt: nêu tên một ứng dụng đã nối là việc dùng công cụ, kể cả ứng dụng
// không có trong danh mục chung của bộ định tuyến (connector tự thêm, toolkit Composio ít gặp). Một lượt hỏi bộ định
// tuyến nhiều lần (nhớ lại, đường nhanh, chọn model, nỗ lực, đổi model khi lỗi): giữ một RouteInput cho mỗi body để
// chỉ đọc bảng connector một lần và bộ nhớ kết quả phân loại của router (theo đối tượng RouteInput) dùng lại được.
type RouteMemo = { msgs: unknown; prev: unknown; studio: unknown; uid: string; q: RouteInput };
const routeMemo = new WeakMap<object, RouteMemo>();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function routeInput(body: Record<string, any>, user: UserRow): RouteInput {
  const m = routeMemo.get(body);
  const same = m && m.msgs === body.messages && m.prev === body.prevModel && m.studio === body.studio;
  if (same && m.uid === user.id) return m.q;
  const prev = typeof body.prevModel === "string" ? body.prevModel : null;
  const apps = can(user, "connectors") ? connectedApps(user.id, connPolicy(permsOf(user))) : [];
  const q = inputOfChat(body.messages, { studio: !!studioOf(body.studio), prev, apps });
  routeMemo.set(body, { msgs: body.messages, prev: body.prevModel, studio: body.studio, uid: user.id, q });
  return q;
}

// Công cụ trên máy Mac (Synchro Desktop) cho lượt này. Nguồn của lượt do /api/llm ghi theo phiên đăng nhập
// (deskOrigin): phiên tạo qua Synchro Desktop là "desktop", còn lại là "remote"; việc tự động là "task".
// Máy Mac tự kiểm lại mọi thứ.
async function deskOf(
  user: UserRow,
  body: Record<string, any>, // eslint-disable-line @typescript-eslint/no-explicit-any
  conv: string | undefined,
  chrome: () => Promise<boolean>,
): Promise<DeskTurn | null> {
  const origin: CallOrigin = taskOf(body) ? "task" : body.deskOrigin === "desktop" ? "desktop" : "remote";
  try {
    return await desktopTurn(user, body, conv, origin, chrome);
  } catch (e) {
    console.error("[desktop] công cụ của lượt:", e);
    return null;
  }
}
/** Mức nỗ lực cho model của gói: giới hạn quản trị viên đặt cũng áp cho gói; hạ theo model là việc của subs.ts. */
const planEffort = (e: unknown, user: UserRow, model: string) =>
  (isEffort(e) ? clampEffort(e, effortCap(permsOf(user).effort, model), [...EFFORTS]) : undefined);
// Lượt này có nên làm trên Chrome của người dùng qua tiện ích không. Chỉ hỏi khi lượt có công cụ của máy Mac: hỏi phải
// qua dịch vụ workspace, lượt chat thường không cần chờ thêm.
const chromeHere = (uid: string, body: Record<string, unknown>, browse: boolean, st: CapsState | null) => async () =>
  browse && !!st && chromeReady(uid, !!st.paired, taskOf(body) ? "task" : asSurface(body.surface));
// Trình duyệt của lượt này: nơi đang chat (web / Synchro Desktop, /api/llm ghi; việc tự động là "task") quyết định dùng
// kết nối nào của tiện ích Chrome, và có làm mặc định trên Chrome không (đã tắt hay chưa thì hỏi lại ở từng thao tác).
function browserCtx(
  uid: string,
  body: Record<string, any>, // eslint-disable-line @typescript-eslint/no-explicit-any
  st: CapsState,
  conv: string | undefined,
  files: BrowserCtx["files"],
): BrowserCtx {
  const task = taskOf(body), here = asSurface(body.surface), prefs = surfacePrefs(uid);
  return {
    def: task ? taskBrowser(task) : browserDefault(st, prefs[here]),
    synchro: !st.locks.browse, user: st.locks.mine !== "admin",
    surface: task ? "task" : here,
    scope: conv ? `chat:${conv}` : undefined, cookies: codePrefs(uid).cookies, files,
  };
}
/**
 * o.auto: chế độ Tự động còn model khác để chuyển: không chờ lâu khi tài khoản đang bận lượt khác. o.untrusted: lượt
 * mang nội dung không đáng tin (kết quả Orchestra có chữ trang web) nên bắt đầu ở trạng thái hạ quyền ghi. o.team:
 * nhóm đang chuẩn bị chất liệu song song với lượt này (orchestra/material.ts).
 */
type TurnOpts = { auto?: boolean; untrusted?: boolean; team?: LiveTeam };
// Tài khoản đang bận lượt khác mà Tự động còn model sẵn sàng: chờ chừng này rồi mới chuyển. Rút ngắn thì nhanh hơn vài
// giây nhưng câu trả lời đến từ model xếp sau, nên giữ nguyên.
const AUTO_LOCK_MS = 10_000;
// Đường nhanh chạy chừng này mới dựng sẵn phần của lượt đầy đủ: lúc đầu máy đang bận khởi động CLI.
const SPARE_MS = 700;
async function chatTurn(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: Record<string, any>, c: Who, scope: { feature: string }, o: TurnOpts = {},
): Promise<Response> {
  // feature: "chat" | "code"; picked: khóa model đang chọn ("openai/gpt-5.1"); project: id dự án (để bật skill theo dự án)
  // Tiếp tục lượt chat đang chờ duyệt công cụ: { resume, decisions: { id lượt gọi: "allow" | "always" | "deny" } }.
  if (typeof body.resume === "string") {
    sweep();
    const p = pending.get(body.resume);
    if (!p || p.uid !== c.user.id) return Response.json({ error: "Yêu cầu chờ duyệt đã hết hạn. Hãy gửi lại tin nhắn." }, { status: 410 });
    unparkApproval(body.resume);
    const raw = (body.decisions && typeof body.decisions === "object" ? body.decisions : {}) as Record<string, unknown>;
    // inputs: tham số người dùng sửa trên thẻ duyệt, theo id lời gọi; kiểm tra lại theo schema, sai thì lời gọi đó không chạy.
    const edits = (body.inputs && typeof body.inputs === "object" && !Array.isArray(body.inputs) ? body.inputs : {}) as Record<string, unknown>;
    const d: Record<string, Decision> = {};
    for (const call of p.calls) if (needsAsk(p.x, call)) {
      const v = raw[call.id];
      d[call.id] = v === "allow" || v === "chat" || v === "always" ? v : "deny";
      const e = edits[call.id];
      if (d[call.id] !== "deny" && e !== undefined) {
        const ct = p.x.sess!.get(call.name)!;
        const bad = !e || typeof e !== "object" || Array.isArray(e) || JSON.stringify(e).length > 100_000 ? ["Tham số phải là một đối tượng JSON."] : validateArgs(ct.tool.inputSchema ?? {}, e);
        if (bad.length) { d[call.id] = "deny"; (p.x.denied ??= new Map()).set(call.id, { why: `Tham số người dùng sửa không hợp lệ nên công cụ chưa chạy (${bad.slice(0, 3).join("; ")}). Báo người dùng.`, sum: NOT_RUN }); continue; }
        applyEdit(p.x, call, e as Record<string, unknown>);
      }
      if (v === "always") p.x.sess!.allowAlways(call.name, call.input);
      if (v === "chat") p.x.sess!.allowChat(call.name, call.input);
    }
    try {
      await execute(p.ad, p.m, p.x, p.calls, p.used, d);
      return reply(c, p.model, await toolLoop(p.ad, p.m, p.x, p.used, c.user.id, p.model, p.step + 1), p.x);
    } catch (e) {
      p.x.sess?.close();
      return failedTurn(e, p.x, p.used);
    }
  }
  const { messages, max_tokens = 1500, skills, model: picked, feature, project, effort: wanted, conv } = body;
  // Quy tắc hàng đầu (ghim trong bộ não) mở đầu lời nhắc hệ thống của mọi lượt người dùng trò chuyện: chat, Synchro Code, việc tự động,
  // giọng nói nối tiếp; gói subscription lẫn khóa API. Lời gọi nội bộ (đặt tên, rút bộ nhớ…) và artifact không kèm.
  const system: string = useProfile(body) ? `${topRule(c.user.id)}\n\n${body.system || DEFAULT_SYSTEM}` : body.system;
  scope.feature = feature === "artifact" ? "artifact" : feature === "code" ? "code" : skills ? "chat" : "internal";
  if (feature === "code" && !can(c.user, "code")) {
    const error = deniedMsg(c.user, ["code"], "Quản trị viên chưa cho phép tài khoản của bạn dùng Levitate.");
    return Response.json({ error }, { status: 403 });
  }
  const model = (typeof picked === "string" && picked ? legacyModel(picked) : null)
    || pickDefault(await catalog(), shownModels());
  if (model && skills) noteModel(model);
  // Model của gói subscription (Cài đặt → Providers): chạy CLI chính chủ bằng gói của chính người dùng, không qua khóa API.
  if (model && subCli(model)) {
    if (feature === "artifact" && !capsState(c.user).caps.ai) return Response.json({ error: "Artifact dùng AI đang tắt. Bật trong Cài đặt → Khả năng." }, { status: 403 });
    if (body.estimate === true) return estimate([system], [], [contextOf(body, c.user), pinnedBlock(body.pinned)].filter(Boolean).join("\n\n"), prepareHistory(messages, [], {}));
    const am = feature === "artifact" ? artifactMessages(body.prompt) : null;
    if (feature === "artifact" && !am) return Response.json({ error: "Nội dung gửi tới model không hợp lệ." }, { status: 400 });
    // Hướng dẫn thuần văn bản theo Cài đặt → Khả năng (hỏi lại, artifact, hình minh họa trong chat).
    const pc = skills ? capsState(c.user).caps : null;
    const fast = !!pc && !am && await fastTurn(body, c.user, subCli(model)!, typeof conv === "string" && conv.length <= 64 ? conv : undefined);
    const planSys = fast ? FAST_RULES : pc ? [QUALITY_RULES, ASK_RULES, pc.art ? ARTIFACT_RULES(pc.ai) : "", pc.inl ? VIZ_RULES : ""].filter(Boolean).join("\n\n") : "";
    // Công cụ của Synchro cho gói (Claude Code, Codex, Antigravity): skill, thư viện plugin, connector, chạy code, dữ liệu đã lưu, danh sách việc —
    // CLI gọi qua cầu nối MCP nội bộ, mở riêng cho lượt này và đóng khi xong.
    const cli = subCli(model)!;
    const convId = typeof conv === "string" && conv.length <= 64 ? conv : undefined;
    let bridge: { url: string; close: () => void; alive: () => number; busy: () => boolean; park: () => void;
      onPark: (f: () => void) => void; pendingJobs: () => { id: string; name: string }[]; live?: { url: string;
      key: string } } | null = null, x: Exec | null = null, sess: ConnectorSession | null = null, toolSys = "",
      route = "";
    const usedAll: ToolRun["used"][] = [];
    let bridged = 0, steer: ReturnType<typeof cliSteer> | null = null;
    const webs = new Map<string, { title: string; url: string }>();
    // Ảnh Antigravity tự tạo ở lượt đường nhanh (chưa có Exec).
    const natOuts: OutFile[] = [];
    // Trình duyệt chỉ gửi 60 tin gần nhất: số tin đã cắt bớt, để so nối tiếp phiên CLI với số tin thật.
    const cut = typeof body.histTotal === "number" && Array.isArray(messages) && body.histTotal > messages.length ? body.histTotal - messages.length : 0;
    const full = !!pc && !am && !fast;
    const build: BuildTurn | null = full && BRIDGE_CLIS.has(cli)
      ? { web: can(c.user, "web"), art: !!pc!.art, code: pc!.code, feature, team: o.team } : null;
    // Thiết kế: khối quy tắc và mẫu tham chiếu đi cạnh tin nhắn mới nhất; ảnh mẫu chỉ nối vào bản gửi của lượt này.
    const dcaps = pc ? {
      art: !!pc.art, code: !!pc.code, image: BRIDGE_CLIS.has(cli) && feature !== "code", find: picturesOn(build),
    } : null;
    const dctx = { uid: c.user.id, sees: seesImages(model), agy: cli === "agy", signal: turnSignal() };
    // Mọi bước dưới đây không cần nhau: chạy cùng lúc, mỗi bước đợi ở chỗ dùng nên lời nhắc vẫn ghép theo thứ tự cũ.
    const design = full ? designStep(body, c.user, scope, dcaps, dctx) : null;
    const recall = recallStep(body, c.user, scope);
    if (full && BRIDGE_CLIS.has(cli)) { void deskStep(body, c.user, scope); void skillsStep(body, c.user, scope); }
    // Đường nhanh có thể phải chạy lại đủ công cụ: CLI đã khởi động thì dựng sẵn bộ skill, lượt chạy lại khỏi chờ.
    const spare = fast ? setTimeout(() => {
      warmSkillSet(c.user).catch((e: Error) => { console.warn("[chat] dựng sẵn bộ skill:", e.message); });
    }, SPARE_MS) : undefined;
    try {
      if (full && build) {
        const studio = studioFor(body, c.user);
        const ss = await skillsStep(body, c.user, scope);
        route = ss.route;
        markPrompt();
        if (can(c.user, "connectors")) { sess = new ConnectorSession(c.user.id, { conv: convId, project: !!project, pol: connPolicy(permsOf(c.user)) }); if (!sess.tools.length && !sess.offline.length) sess = null; }
        const code = pc.code;
        const refs = !!sess || code || /\bref_[\w-]{6,}/.test(JSON.stringify(messages));
        // Công cụ và hướng dẫn trình duyệt luôn có khi tính năng bật (phần đầu prompt ổn định, đọc lại từ bộ đệm).
        const browse = !!pc.browse && feature !== "artifact";
        const bst = capsState(c.user);
        const task = taskOf(body);
        // Việc Autopilot chưa được tự gửi: code chạy không có mạng (sendlock.ts), nên hướng dẫn cũng phải nói vậy.
        const open = !task || !locked(c.user.id, task);
        // Đọc lại / tự kiểm tra artifact (Artifacts bật): kiểm tra hiển thị cần Chromium của workspace.
        const arts = !!pc.art, check = arts && runner() === "workspace";
        // Tạo ảnh: lượt chat thường của mọi model, gói nào đăng nhập thì công cụ tự chọn (Synchro Code có cách làm việc riêng).
        const image = feature !== "code";
        const pdocs = feature !== "code" && !!project && projectDocsLong(c.user.id, project);
        const desk = await deskStep(body, c.user, scope);
        if (desk) deskSeen.set(scope, desk.seen);
        const tools = [...(pdocs ? [PROJECT_DOC_TOOL] : []), ...(task ? [TASK_TOOL] : []), ...(code ? [runCodeTool(pc.net && open, !!pc.web && open, !!pc.web && !open)] : []), ...(arts ? [READ_ARTIFACT_TOOL] : []), ...(check ? [CHECK_ARTIFACT_TOOL] : []), ...(ss.visible.length ? skillTools(ss.visible.length, code) : []), ...(sess ? connTools(sess, cli === "agy") : []), ...(refs ? [READ_REF_TOOL] : []), ...(brainOn(body, c.user) ? BRAIN_TOOLS : []), ...(browse ? BROWSER_TOOLS : []), ...(image ? [imageTool()] : []), PLAN_TOOL];
        const xx: Exec = { project: pdocs ? project : undefined, image, msgs: messages, toolSync: subCli(model) === "claude", list: ss.all, scripts: code, sess, uid: c.user.id, code, net: pc.net, web: !!pc.web, art: arts ? { messages, base: body.artBase } : undefined, outs: [], libs: ss.libs, studio: studio ? ss.libs[`studio-${studio}`][0] : undefined, prefer: ss.prefer, trace: [], conv: convId, untrusted: !!o.untrusted || convUntrusted(c.user.id, convId), browse, task, bctx: browse ? browserCtx(c.user.id, body, bst, convId, chatFiles(messages, c.user.id, () => xx.outs)) : undefined };
        tools.push(...buildTools(build));
        xx.build = build;
        if (desk) {
          tools.unshift(...desk.tools);
          xx.desk = desk;
          // Đoạn chat đã đọc nội dung bên ngoài ở lượt trước: nội dung đó còn trong lịch sử. Tệp đính kèm cũng vậy.
          xx.deskTaint = deskTainted(c.user.id, convId);
          if (hasAttachedFiles(messages)) taintDesk(xx);
        }
        x = xx;
        onArtDone((text) => renderEarly(xx, text));
        followFiles(xx);
        offerSkills(ss.known);
        announceOffline(xx, messages);
        const trc = currentTrace();
        // conv: địa chỉ sống theo cuộc trò chuyện (G2.2) cho tiến trình dựng sẵn / thread đã nạp; đoạn chat ẩn danh không giữ gì qua lượt.
        bridge = openBridge({ uid: c.user.id, conv: body.incognito === true ? undefined : convId, tools: tools as { name: string; description: string; input_schema: unknown }[], ...(cli === "agy" ? { hold: BRIDGE_HOLD.agy } : {}), call: (name, input, cancel) => { bridged++; return spanOn(trc, `tool ${name}`, "tool", () => bridgeCall(xx, name, input, usedAll, cancel), { "tool.name": name }); }, route: sess && connProxy(sess) ? (name, input) => { const ct = resolveTool(sess!.tools, name); return ct ? { name: CONN_CALL, input: { tool: ct.fq, input } } : null; } : undefined });
        xx.park = bridge.park;
        // Tìm web luôn bật như đường API (không còn nút tắt ở khung soạn); quản trị viên vẫn chặn được bằng quyền web.
        toolSys = [
          studio ? STUDIO_RULES(studio, ss.st!.plugins, ss.st!.skills.length) : "",
          code ? CODE_RULES(pc.net && open, !!pc.web && open, picturesOn(build)) : "",
          image ? IMAGE_RULES : "", pdocs ? PROJECT_DOC_RULES : "", arts ? ARTCHECK_RULES(check) : "",
          skillsPrompt(ss.visible, code, ss.ownSuggested), sess ? connectorsPrompt(sess, connProxy(sess)) : "",
          buildRules(build), CLI_TOOLS_NOTE(cli, can(c.user, "web"), image, picturesOn(build)), NARRATE_RULES, brainOn(body, c.user) ? BRAIN_RULES : "",
          browse ? BROWSER_RULES : "", task ? taskRules(task, browse, open) : "",
        ].filter(Boolean).join("\n\n");
        if (desk) toolSys = `${desk.rules}\n\n${toolSys}`;
      }
      // Gợi ý định tuyến skill đổi theo từng tin nhắn: đặt cạnh tin nhắn mới nhất, không trong hướng dẫn hệ thống. Hướng dẫn hệ thống giữ
      // nguyên từng chữ giữa các lượt và các đoạn chat thì model đọc lại từ bộ nhớ đệm (~15.000 token): câu đầu của đoạn chat mới từng
      // chờ hơn 10 giây chỉ để đọc lại phần này.
      markPrompt();
      const say0 = am ? undefined : fast ? holdNeedTools(live()) : live();
      // Antigravity trả cả câu trả lời một lần nên làm sạch được ngay; CLI khác làm sạch ở câu trả lời cuối (đường dẫn có thể bị cắt giữa hai đoạn chữ).
      const say = say0 && cli === "agy" ? (t: string) => say0(scrubServerPaths(t)) : say0;
      const dz = await design;
      if (x && dz?.gate) x.design = designState(c.user, model, dz, convId);
      const dyn = [route, buildNote(x?.build), dz?.text ?? "", nowBlock(body), crisisBlock(body)]
        .filter(Boolean).join("\n\n");
      const recalled = withRecall(withRecall(messages, await recall), dyn);
      const line = prepLine(scope);
      if (line) console.log(`${line} path=${fast ? "fast" : "full"} cli=${cli}`);
      const turnMsgs = am ?? withDesignImages(recalled, dz?.images ?? []);
      // cont: lượt làm tiếp trong cùng tin nhắn (nhắc làm tiếp, chờ kết quả công cụ): ghi "job:cont", không đếm thành tin nhắn mới (helperquota.ts CONT_JOB).
      let cont = false;
      // Tin nhắn thêm khi CLI đang làm: tới model ở bước kế tiếp (clisteer.ts), không đợi CLI xong cả lượt.
      steer = am ? null : cliSteer(cli, () => !!bridge?.busy(), (t) => sayOut(x, t));
      lateInbox(!midTurn(cli));
      const turn = (msgs: unknown, fresh = false) => subTurn({
        job: cont ? CONT_JOB : undefined,
        user: c.user, model, system: am ? ARTIFACT_SYSTEM : [system || (planSys || toolSys ? "Bạn là một trợ lý AI hữu ích." : ""), planSys, toolSys, contextOf(body, c.user), pinnedBlock(body.pinned)].filter(Boolean).join("\n\n"),
        ephemeral: body.incognito === true, messages: msgs, conv: am ? undefined : convId,
        effort: planEffort(wanted === "auto" ? autoEffort(routeInput(body, c.user)) : wanted, c.user, model),
        signal: steer ? steer.arm() : turnSignal(), onInject: steer?.onInject, cut: steer?.cut, onPhase: steer?.onPhase,
        onSession: steer?.onSession,
        onDelta: say, onToolUse: am ? undefined : toolUseSeen,
        older: typeof body.olderDigest === "string" ? body.olderDigest.slice(0, 8000) : undefined, fast,
        awaitingUser: () => !!x?.awaiting,
        mcp: bridge ? { url: bridge.url, alive: bridge.alive, onPark: bridge.onPark, live: bridge.live } : undefined,
        // Đường nhanh không có công cụ nào (kể cả tìm web) để dùng tiến trình khởi động sẵn.
        web: !fast && can(c.user, "web"), fresh,
        total: Array.isArray(msgs) ? msgs.length + cut : undefined, lockMs: o.auto ? AUTO_LOCK_MS : undefined,
        onStatus: am ? undefined : (t) => { progress("step", t); }, onStage: am ? undefined : stage,
        onNativeImages: am ? undefined : (files) => { keepImages(c.user.id, files, x?.outs ?? natOuts); },
        // Tìm web bằng công cụ dựng sẵn của CLI: hiện trong nhật ký làm việc như công cụ khác, nguồn gửi kèm kết quả.
        // Trang web CLI vừa đọc là nội dung bên ngoài: máy Mac hỏi lại việc đã cho phép trong phiên (taint).
        onSearch: am ? undefined : (q) => {
          if (x) taintDesk(x);
          else markDeskTaint(c.user.id, convId);
          const seq = progress("tool", q.url ? `Đang đọc trang ${q.url.slice(0, 120)}`
            : q.query ? `Đang tìm trên web: ${q.query.slice(0, 120)}` : "Đang tìm trên web");
          if (seq) progress("res", JSON.stringify({ ref: seq, ok: true }));
        },
        // Connect Link của Composio không phải nguồn: không vào hàng chip "Nguồn" dù CLI báo nó là link trong câu trả lời.
        onSources: am ? undefined : (items) => { for (const s of items) if (webs.size < 12 && !webs.has(s.url) && notConnectLink(s.url)) webs.set(s.url, s); },
        // Codex có update_plan dựng sẵn bên cạnh update_plan của Synchro: model dùng cái nào thì danh sách việc trong khung chat cũng cập nhật (lỗi 8 của ma trận H1:
        // "Tasks 0/3" đứng yên tới cuối lượt dù model đã xong bước 1). Một danh sách mỗi lượt: notePlan (tools.ts) ưu tiên danh sách của Synchro.
        onPlan: am ? undefined : (items) => { const shown = notePlan(x, "native", items); if (shown) progress("plan", JSON.stringify(shown)); },
        // Antigravity không gửi chữ dần: dòng "vẫn đang viết" kèm bước đang làm và artifact đã nhận (bản đang giữ chờ
        // sửa).
        pulse: am ? undefined : () => turnPulse(x?.plan?.items, [...(x?.turnArts ?? []), x?.held?.text ?? ""]),
      });
      // Bấm Dừng: CLI trả về mọi chữ đã viết trong lượt, kể cả các câu dẫn đã nằm trong nhật ký làm việc (ghép lại thành một đoạn dài
      // không dấu cách, trông như câu trả lời cụt rồi dừng). Câu trả lời chỉ giữ phần của bước đang viết dở, như lượt chạy bằng khóa API.
      // Lượt bị cắt vì tin nhắn thêm (không phải Dừng): một bước xong bình thường với phần đã viết; vòng lặp bên dưới
      // làm tiếp với tin mới.
      const once = async (msgs: unknown, fresh = false) => {
        markProviderCall();
        const r = await turn(msgs, fresh).finally(() => steer?.idle());
        if (r.status !== 200 || !(r.json as { cancelled?: boolean }).cancelled) return r;
        const cutNow = steer?.cut() ? { cancelled: undefined } : {};
        return { ...r, json: { ...(r.json as Record<string, unknown>), text: liveNow(), ...cutNow } };
      };
      // Lỗi tạm thời của CLI (không phải đăng nhập, hạn mức, quá giờ hay người dùng bấm Dừng) khi chưa kịp dùng công cụ nào: thử lại một
      // lần ở phiên mới kèm toàn bộ lịch sử (nối tiếp phiên ngay sau lượt trước có lúc hỏng) — tin nhắn nào cũng phải chạy được.
      const pause = (ms: number) => new Promise<void>((ok) => { const sig = turnSignal(), t = setTimeout(ok, ms); sig?.addEventListener("abort", () => { clearTimeout(t); ok(); }, { once: true }); });
      const tryOnce = async (msgs: unknown) => {
        const before = bridged;
        let res = await once(msgs);
        if (bridged !== before || turnSignal()?.aborted) return res;
        const j = res.json as { rate?: boolean; retryAfterMs?: number | null; noRetry?: boolean };
        // Tin nhắn thêm mà lần chạy hỏng đã nhận (kênh giữa lượt của Codex) nằm ở phiên cũ: gửi kèm khi chạy lại.
        const given = steer?.given() ?? [];
        const again = (ms: unknown) => (given.length ? withTeam(ms, followupBlock(given)) : ms);
        // Giới hạn tốc độ: chờ đúng thời gian hãng bảo rồi thử lại một lần. Chờ lâu quá (hoặc Tự động còn model khác) thì trả về luôn.
        if (j.rate) {
          const wait = j.retryAfterMs ?? 5000;
          if (wait > (o.auto ? 8000 : 30_000)) return res;
          progress("step", `Đang chờ ${Math.ceil(wait / 1000)} giây rồi thử lại`);
          await pause(wait);
          if (turnSignal()?.aborted) return res;
          deltaStep();
          return once(again(msgs));
        }
        // Lượt treo, hoặc đang bận lượt khác: thử lại chỉ khiến người dùng chờ thêm chừng ấy.
        if (res.status >= 500 && res.status !== 504 && !j.noRetry) {
          // Đường nhanh lỗi: lượt đầy đủ bên dưới tự thử lại, không thử thêm ở đây.
          if (fast) return res;
          await pause(1500);
          if (turnSignal()?.aborted) return res;
          // Chữ của lần thử trước (nếu có) không nối vào chữ của lần này.
          deltaStep();
          res = await once(again(msgs), true);
        }
        return res;
      };
      type J = { text?: unknown; denied?: string[]; error?: unknown; cancelled?: boolean; cut?: boolean };
      let hist = turnMsgs as unknown[];
      let r = await tryOnce(hist);
      // Đường nhanh không đủ: model báo cần công cụ (dấu NEED_TOOLS hay lời "không có công cụ"), hoặc CLI lỗi (kể cả
      // phiên cũ không nhận lượt không công cụ). Chữ đã hiện trước đó (lời từ chối, câu đứng trước dấu) được
      // deltaStep() xóa trước khi chạy lượt đầy đủ; bản thân dấu thì holdNeedTools không cho hiện.
      // Không chữ, không tệp: lượt "xong" mà người dùng không nhận được gì.
      const blank = (v: typeof r) => v.status === 200 && !(v.json as J).cancelled
        && !String((v.json as J).text ?? "").trim() && !natOuts.length
        && !x?.outs.length && !x?.turnArts?.length && !x?.held && x?.claim === undefined;
      // Đường nhanh không có công cụ: nói đã tạo tệp thì chắc chắn là không có, chạy lại ở lượt đầy đủ.
      const looseGap = (v: typeof r) => deliveryGap(String((v.json as J).text ?? ""), {
        outs: natOuts, attached: attachedNames(messages), had: hadBefore(c.user.id, messages),
      });
      const needFull = () => fast && !turnSignal()?.aborted
        && ((r.status === 200 && (fastNeedsTools(String((r.json as J).text ?? "")) || blank(r)))
          || (r.status >= 500 && r.status !== 504 && !(r.json as { noRetry?: boolean }).noRetry));
      if (needFull()) {
        console.log(`[timing] chat escalate=${r.status !== 200 ? "error" : blank(r) ? "blank" : "tools"} cli=${cli}`);
        deltaStep();
        return chatTurn({ ...body, noFast: true }, c, scope, o);
      }
      if (fast && r.status === 200 && !turnSignal()?.aborted && looseGap(r)?.files) {
        console.log(`[timing] chat escalate=files cli=${cli}`);
        deltaStep();
        const full = await chatTurn({ ...body, noFast: true }, c, scope, o);
        const j = full.status === 200 ? (await full.clone().json()) as J : null;
        // Lượt đầy đủ hỏng hay bị Dừng: câu trả lời đường nhanh đã viết xong vẫn tới người dùng, kèm lời báo thiếu tệp.
        if (j && !j.cancelled) return full;
        return Response.json({ ...(r.json as Record<string, unknown>), gap: looseGap(r) });
      }
      // good: câu trả lời tốt gần nhất — lượt nhắc / tin nhắn thêm sau đó có lỗi thì vẫn giữ phần đã trả lời.
      let good: typeof r | null = null;
      // Lượt của CLI xong mà còn tin nhắn thêm chưa đọc: làm tiếp ngay trong cùng phiên của CLI (không chờ lượt sau). Gói mới báo
      // "Mình sẽ…" mà chưa gọi công cụ nào của Synchro: nhắc làm tiếp (stall.ts). agy tự chặn công cụ: nhắc dùng công cụ được phép.
      let gate: string | null = null, fix: Awaited<ReturnType<typeof checkAnswer>> = null;
      // Bản sửa artifact còn khối không khớp khi CLI định trả lời xong: nhắc gửi lại đúng các khối đó (một lần), rồi
      // ghép vào câu trả lời. healing: câu trả lời đang chờ ghép; câu đó vẫn là câu người dùng nhận.
      let priorSt: ArtState | undefined;
      const art = x?.art, prior = art ? () => (priorSt ??= priorArts(art.messages, cleanBase(art.base))) : null;
      let healing: string | null = null, healAsked = false;
      // joining: câu trả lời có artifact viết dở, chữ của lần nhắc sau nối thẳng vào nó.
      let joining: string | null = null, miss: ReturnType<typeof gapAsk> = null;
      // Hai giới hạn riêng: vòng Synchro tự nhắc / tự kiểm (gates) và vòng đọc tin người dùng nhắn thêm (asks). Trước đây
      // chung một trần 6 vòng nên vài lời nhắc là hết chỗ cho tin nhắn thêm của việc dài.
      let emptied = false;
      for (let gates = 0, asks = 0, nudged = 0, nd = 0; gates < MAX_GATES && asks < MAX_ASKS && !am && r.status === 200;) {
        good = r;
        const j = r.json as J;
        // Người dùng đã dừng: không nhắc làm tiếp, không ghép tin nhắn thêm (tin đó được gửi thành lượt mới).
        if (j.cancelled) break;
        const said = String(j.text ?? "");
        await steer?.settle();
        const more = steer ? steer.take() : takeInbox();
        let next: string | unknown[], dn: string | null = null;
        if (more.length) {
          // Phần đã viết vào nhật ký trước, rồi mới tới tin của người dùng: khung chat hiện đúng thứ tự.
          if (healing === null && x?.held?.text !== said) sayOut(x, closeClaim(x, said));
          for (const t of more) progress("steer", t);
          next = followupFor(more, hist, !!steer?.replay());
        }
        else if (nd < MAX_NUDGE && (dn = deniedNudge(j.denied))) { nd++; next = dn; }
        else if (bridge?.pendingJobs().length) next = `Còn công cụ chưa lấy kết quả (${bridge.pendingJobs().map((p) => `${p.name}: job_id ${p.id}`).join("; ")}). Gọi wait_for_result với từng job_id tới khi có kết quả thật rồi mới trả lời tiếp; đừng báo thất bại khi chưa có kết quả.`;
        // Cầu nối của Synchro bị chính CLI chặn: nhắc "dùng công cụ" là vô ích, mỗi vòng nhắc lại tốn vài phút.
        else if (bridge && !bridged && nudged < MAX_NUDGE && stalled(said) && !j.denied?.some(agyOwnTool)) {
          nudged++;
          next = NUDGE;
        }
        else if (!emptied && blank(r)) { emptied = true; next = EMPTY_NUDGE; }
        else if (x && !x.held && (miss = gapAsk(x, said))) {
          if (miss.open) joining = said;
          next = miss.note;
        }
        else if (x && prior && !x.held && !healAsked && (gate = patchHealAsk(prior, x, said))) {
          healAsked = true;
          healing = said;
          next = gate;
        }
        // Câu trả lời đã xong và đã hiện: tự kiểm bộ slide, so với mẫu tham chiếu (checkAnswer), có lỗi thì CLI sửa.
        // Câu đầu được giữ cho người dùng (không đưa vào nhật ký), cuối lượt gộp phần sửa vào đó (settleGate); lần sửa
        // sau, đã có câu giữ, đi qua sayOut bên dưới nên artifact của nó vào turnArts.
        else if (x && (fix = await checkAnswer(x, said))) {
          if (!x.held) holdAnswer(x, said);
          next = fix.blocks ?? fix.text;
        }
        // Người dùng nhắn thêm trong lúc soát: vòng sau đưa câu trả lời vào khung chat rồi đọc tin.
        else if (x && inboxWaiting()) { gates++; continue; }
        else break;
        if (more.length) asks++; else gates++;
        if (!more.length && healing === null && joining === null && x?.claim?.text !== said && x?.held?.text !== said) {
          sayOut(x, said);
        }
        hist = [...hist, { role: "assistant", content: said }, { role: "user", content: next }];
        // Tin người dùng nhắn thêm là lượt của họ; nhắc làm tiếp / chờ kết quả công cụ thì không.
        cont = !more.length;
        // Phần trả lời sau tin nhắn thêm là một đoạn mới (chữ của bước trước đã nằm trong nhật ký).
        if (more.length) deltaStep();
        // Bước ẩn (bản sửa artifact, sửa bộ slide, so với mẫu thiết kế): kết quả của nó được ghép vào câu trả lời, nên
        // không được cắt giữa chừng vì tin nhắn thêm (ghép nửa bản sửa làm hỏng artifact). Tin chờ bước đó xong rồi
        // được đọc ở vòng sau.
        const hidden = !more.length && (healing !== null || joining !== null || !!x?.held);
        steer?.hold(hidden);
        if (x) x.steerHold = hidden;
        r = await tryOnce(hist).finally(() => { steer?.hold(false); if (x) x.steerHold = false; });
        if (joining !== null) {
          const more2 = String((r.json as J).text ?? ""), wrote = r.status === 200;
          // Lần viết tiếp hỏng (hết hạn mức, CLI lỗi): giao phần đã có, lời báo dưới câu trả lời nói rõ là chưa xong.
          // Bị Dừng giữa chừng: chữ trả về là cả phần đang hiện, đã gồm phần viết trước.
          const both = more2.startsWith(joining) ? more2 : joinCont(joining, more2);
          const now = { ...((wrote ? r.json : good.json) as J), text: wrote ? both : joining };
          r = { status: 200, json: now };
          joining = null;
          if (!wrote) break;
        }
        if (healing !== null && prior) {
          // Bị cắt (không xảy ra khi đang hold, phòng hờ): nửa bản sửa không được ghép, giao câu trả lời gốc; tin nhắn
          // thêm còn trong hộp thư, trả về trình duyệt gửi thành lượt mới.
          const j = r.json as J, healed = r.status === 200 && !j.cancelled && !steer?.cut();
          if (!healed && x) x.patchHeal = "fail";
          // Lần gửi lại là bước ẩn: lỗi (hết hạn mức, CLI hỏng…) hay bị Dừng thì giao đúng câu trả lời gốc, không kèm
          // ghi chú lỗi của bước người dùng không thấy; trình duyệt hiện bản sửa hỏng kèm nút viết lại toàn bộ.
          const text = healed ? patchHealMerge(prior, x, healing, String(j.text ?? "")) : healing;
          const back = { ...(good.json as Record<string, unknown>), ...(j.cancelled ? { cancelled: true } : {}), text };
          r = healed ? { ...r, json: { ...(r.json as Record<string, unknown>), text } } : { status: 200, json: back };
          healing = null;
          if (!healed) break;
        }
        // Tin nhắn thêm trong lúc đi đường nhanh mà cần công cụ: chạy lượt đầy đủ với cả tin nhắn đó.
        if (needFull()) { deltaStep(); return chatTurn({ ...body, messages: hist, noFast: true }, c, scope, o); }
      }
      // Lời nhắc ẩn (thiếu tệp, tự kiểm bộ slide) hỏng vì hết hạn mức hay CLI lỗi: câu trả lời đã viết xong trước đó là
      // câu người dùng nhận. Trả lỗi thì Tự động đổi model rồi trả lời lại từ đầu một câu đã xong.
      const whole = x?.held && String((good?.json as J | undefined)?.text ?? "").trim() === x.held.text.trim();
      if (r.status !== 200 && r.status !== 499 && good && x && (x.claim !== undefined || whole)) {
        console.warn(`[delivery] lời nhắc ẩn hỏng (${r.status}), giao câu trả lời đã có`);
        r = { status: 200, json: { ...(good.json as Record<string, unknown>), text: settleGate(x, "", true) } };
      }
      if (r.status !== 200 && good && r.status !== 499) {
        const g = good.json as J, gt = String(g.text ?? "").trim();
        // Lượt làm tiếp hỏng (treo, hết hạn mức…) giữa việc dài: trả lỗi thật kèm phần đã làm (partial), không đóng gói
        // thành "xong" có ghi chú lỗi. Tự động nhờ vậy chuyển model / ghi nhận model treo; chọn tay thì người dùng thấy rõ
        // việc chưa xong và nhắn "tiếp tục" được.
        const failed = r.json as J & Record<string, unknown>;
        r = { status: r.status, json: { ...failed, text: String(failed.text ?? "").trim() || gt, partial: true } };
      }
      // Nhắc hết lượt mà agy vẫn tự chặn công cụ và chưa làm được gì: báo rõ (không trả mỗi câu dẫn rồi im lặng).
      // Cầu nối của Synchro bị chặn và chưa công cụ nào chạy được: lượt hỏng dù model có viết lời xin lỗi.
      const left = (r.json as J).denied, idle = blank(r) || stalled(String((r.json as J).text ?? ""));
      if (r.status === 200 && left?.length && (idle || (!bridged && left.some(agyOwnTool))))
        r = { status: 502, json: { error: deniedError(left) } };
      else if (!am && blank(r)) r = { status: 502, json: { error: EMPTY_ERR, empty: true } };
      else if (r.status === 200 && left) r = { ...r, json: { ...(r.json as Record<string, unknown>), denied: undefined } };
      const sources = webs.size ? { webSources: [...webs.values()] } : {};
      if (!am && typeof (r.json as J).text === "string") r = { ...r, json: { ...(r.json as Record<string, unknown>), text: scrubServerPaths(String((r.json as J).text)) } };
      if (!x && r.status === 200) {
        const j = r.json as J, short = j.cut ? { cut: true } : null;
        const gap = am || !skills || j.cancelled ? null : looseGap(r) ?? short;
        return Response.json({
          ...(r.json as Record<string, unknown>), ...sources, ...(natOuts.length ? { files: natOuts } : {}),
          ...(gap ? { gap } : {}),
        });
      }
      // Như lượt khóa API: skill / thư viện đã dùng, tệp đã tạo, dấu vết công cụ (lượt sau model nào cũng biết đã làm gì).
      const names = usedAll.filter((u) => u.kind === "skill").map((u) => u.name);
      if (x && r.status === 200) recordUse(c.user.id, names);
      // Lỗi giữa chừng (hết hạn mức, treo…): phần đã viết, tệp đã tạo, dấu vết công cụ không bị bỏ; partialWork: đã làm việc không chạy lại được.
      if (r.status !== 200) {
        const partial = am ? "" : onceSaid(scrubServerPaths(x?.held || x?.claim !== undefined ? settleGate(x, "", true) : liveNow() || String((r.json as J).text ?? "")));
        return Response.json({ ...(r.json as Record<string, unknown>), ...sources, ...(partial.trim() ? { text: withTurnArts(x, partial) } : { text: undefined }), ...(x?.outs.length || natOuts.length ? { files: x?.outs ?? natOuts } : {}), ...(x?.trace.length ? { trace: x.trace } : {}), ...(usedAll.length ? { skills: usedAll, libs: usedLibs(x!, names) } : {}), ...(x?.effects?.length ? { partialWork: true } : {}) }, { status: r.status });
      }
      const cancelled = !!(r.json as J).cancelled;
      x!.short = !!(r.json as J).cut;
      const final = withTurnArts(x, scrubServerPaths(settleGate(x, String((r.json as J).text ?? ""), cancelled)));
      const gap = gapOf(x!, final, cancelled);
      return Response.json({ ...(r.json as Record<string, unknown>), ...sources, text: final, ...gap, skills: usedAll, files: x!.outs, libs: usedLibs(x!, names), ...(x!.trace.length ? { trace: x!.trace } : {}) });
    } finally {
      clearTimeout(spare);
      steer?.close(); bridge?.close(); sess?.close(); if (x) releaseBrowser(c.user.id, x.bctx);
    }
  }
  if (!model) return Response.json({ error: "Synchro chưa được kết nối với model nào. Quản trị viên cần nhập khóa API ở Cài đặt → Providers." }, { status: 503 });
  if (!canModel(c.user, model)) return Response.json({ error: modelDeniedMsg(c.user, model) }, { status: 403 });
  if (untested(model)) return Response.json({ error: "Model này mới ra và Synchro chưa thử xong nên chưa dùng được. Hãy chọn model khác." }, { status: 400 });
  const t = await resolveModel(model);
  if (!t) return Response.json({ error: "Model này không còn dùng được (khóa API của nhà cung cấp đã bị gỡ). Hãy chọn model khác." }, { status: 400 });
  // Mức nỗ lực người dùng chọn, hạ xuống giới hạn quản trị viên đặt cho model này (quản trị viên không bị giới hạn).
  // "auto": mức nỗ lực theo độ khó của yêu cầu (việc dễ trả lời nhanh, việc khó suy nghĩ kỹ).
  const want = wanted === "auto" ? autoEffort(routeInput(body, c.user)) : wanted;
  const effort = isEffort(want) ? clampEffort(want, effortCap(permsOf(c.user).effort, model),
    effortsOf(t.kind, t.provider, t.model)) : undefined;
  if (feature === "artifact") {
    if (!capsState(c.user).caps.ai) return Response.json({ error: "Artifact dùng AI đang tắt. Bật trong Cài đặt → Khả năng." }, { status: 403 });
    limit("artai:" + c.user.id, 120, 10 * 60_000);
    const am = artifactMessages(body.prompt);
    if (!am) return Response.json({ error: "Nội dung gửi tới model không hợp lệ." }, { status: 400 });
    try {
      if (t.kind === "mock") return Response.json({ model, text: `[mock] ${am[am.length - 1].content.slice(0, 200)}` });
      return Response.json({ model, text: await chatOnce(t, ARTIFACT_SYSTEM, am, Math.min(Number(max_tokens) || 2000, 4000), undefined, effort) });
    } catch (e) {
      if (e instanceof HttpErr)
        return Response.json({ error: vendorSay(e), ...(e.info.kind === "modelGone" ? { modelGone: true } : {}) },
          { status: e.status >= 500 ? 502 : e.status });
      return Response.json({ error: String((e as Error).message ?? e) }, { status: 502 });
    }
  }
  // Lượt chat chính (skills = true) áp dụng Cài đặt → Khả năng: Artifacts, hình minh họa trong chat, chạy code.
  const cs = skills ? capsState(c.user) : null;
  // Nút Thiết kế / Trình bày / Tài liệu (studio): nạp thư viện skill của plugin gắn với studio đó.
  const studio = studioFor(body, c.user);
  const image = !!skills && t.kind !== "mock" && feature !== "code";
  const pdocs = !!skills && t.kind !== "mock" && feature !== "code" && !!project && projectDocsLong(c.user.id, project);
  const build: BuildTurn | null = cs && t.kind !== "mock"
    ? { web: can(c.user, "web"), art: cs.caps.art, code: cs.caps.code, feature, team: o.team } : null;
  // Bàn trộn ngữ cảnh (trình duyệt gửi): tắt khối tầng động, chỉ gửi N tin gần nhất, tóm tắt các lượt cũ đã nén.
  const mixer = (body.mixer && typeof body.mixer === "object" ? body.mixer : {}) as { artifacts?: unknown; tools?: unknown; recent?: unknown };
  const base = cleanBase(body.artBase);
  const mix = { artifacts: mixer.artifacts !== false, tools: mixer.tools !== false, recent: typeof mixer.recent === "number" ? mixer.recent : undefined, summary: typeof body.summary === "string" ? body.summary : undefined, base };
  // Tài liệu ghim và bộ nhớ của người dùng: tầng tĩnh, ngay sau hướng dẫn hệ thống và danh mục skill (ít đổi nên đọc từ bộ đệm prompt).
  const pinned = [contextOf(body, c.user), pinnedBlock(body.pinned)].filter(Boolean).join("\n\n");
  const convId = typeof conv === "string" && conv.length <= 64 ? conv : undefined;
  let sess: ConnectorSession | null = null, xe: Exec | null = null;
  const usedRuns: ToolRun["used"][] = [];
  const dctx = { uid: c.user.id, sees: seesImages(model ?? ""), agy: false, signal: turnSignal() };
  const dcaps = cs ? { art: !!cs.caps.art, code: !!cs.caps.code, image, find: picturesOn(build) } : null;
  const design = dcaps ? designStep(body, c.user, scope, dcaps, dctx) : null;
  const recall = recallStep(body, c.user, scope);
  if (skills && t.kind !== "mock") void deskStep(body, c.user, scope);
  try {
    const ss = await skillsStep(body, c.user, scope);
    const { list, visible, libs, all, known, prefer, route, ownSuggested } = ss;
    const task = skills && t.kind !== "mock" ? taskOf(body) : null;
    const open = !task || !locked(c.user.id, task);
    const capSys = cs ? [QUALITY_RULES, ASK_RULES, cs.caps.art ? ARTIFACT_RULES(cs.caps.ai) : "", cs.caps.inl ? VIZ_RULES : "", cs.caps.code ? CODE_RULES(cs.caps.net && open, cs.caps.web && open, picturesOn(build)) : "", image ? IMAGE_RULES : "", pdocs ? PROJECT_DOC_RULES : "", studio ? STUDIO_RULES(studio, ss.st!.plugins, ss.st!.skills.length) : ""].filter(Boolean).join("\n\n") : "";
    // Lịch sử theo chuẩn Synchro → tin nhắn sẵn sàng cho mọi hãng. Gợi ý skill theo câu hỏi mới nhất đổi mỗi lượt nên ở tầng động
    // (cuối prompt), không ở phần đầu: phần đầu (hướng dẫn, danh mục skill, tài liệu ghim) giữ nguyên để đọc từ bộ đệm.
    const dz = await design;
    const dyn = [route, buildNote(build), dz?.text ?? "", await recall, nowBlock(body), crisisBlock(body)];
    const prep = spanSync("history", "history", () => prepareHistory(messages, dyn, mix));
    // Ảnh mẫu tham chiếu: nối sau khi dựng lịch sử, vào đúng tin nhắn mới nhất của bản gửi (lịch sử đã lưu không có).
    if (dz?.images.length) prep.messages = withDesignImages(prep.messages, dz.images) as typeof prep.messages;
    markPrompt();
    // Connector chỉ dùng trong lượt chat chính (skills = true), không dùng cho các lệnh nội bộ như tóm tắt bộ nhớ.
    if (skills && t.kind !== "mock" && can(c.user, "connectors")) { sess = new ConnectorSession(c.user.id, { conv: convId, project: !!project, pol: connPolicy(permsOf(c.user)) }); if (!sess.tools.length && !sess.offline.length) sess = null; }
    const code = !!cs?.caps.code && t.kind !== "mock";
    // read_ref: đọc dữ liệu lớn đã lưu theo tham chiếu (ở lượt này hoặc các lượt trước, kể cả khi đổi model).
    const refs = !!skills && t.kind !== "mock" && (!!sess || code || /\bref_[\w-]{6,}/.test(JSON.stringify(prep.messages)));
    // Tìm kiếm trên web luôn bật (không còn nút tắt ở khung soạn; quản trị viên vẫn chặn được bằng quyền web): công
    // cụ tìm web phía máy chủ của Anthropic / OpenAI; Gemini dùng web_search của Synchro (Google Search qua API gốc
    // của Gemini). Grok / DeepSeek dùng web_search của Synchro (API Responses của chính hãng có công cụ tìm web).
    const synWeb = t.kind === "google" || t.kind === "xai" || t.kind === "deepseek";
    const web = !!skills && can(c.user, "web") && (t.kind === "anthropic" || t.kind === "openai" || synWeb);
    const brain = t.kind !== "mock" && brainOn(body, c.user);
    // Trình duyệt của Synchro (Cài đặt → Khả năng → Điều khiển trình duyệt): model nào cũng thao tác được trên web khi người dùng nhờ.
    // Luôn kèm khi bật, không đoán theo từng câu hỏi: công cụ nằm ở phần đầu prompt, đổi qua lại sẽ làm hỏng bộ đệm prompt.
    const browse = !!skills && t.kind !== "mock" && !!cs?.caps.browse;
    // Đọc lại / tự kiểm tra artifact (Artifacts bật): kiểm tra hiển thị cần Chromium của workspace.
    const arts = !!skills && t.kind !== "mock" && !!cs?.caps.art, check = arts && runner() === "workspace";
    const desk = skills && t.kind !== "mock" ? await deskStep(body, c.user, scope) : null;
    if (desk) deskSeen.set(scope, desk.seen);
    const line = prepLine(scope);
    if (line) console.log(`${line} path=api`);
    if (visible.length || sess || code || refs || web || brain || browse || task || arts || image || desk) {
      // Chạy script của skill chỉ khi máy chủ có nơi chạy code và người dùng bật "Chạy code và tạo tệp".
      const scripts = code;
      const sk = [
        capSys, desk ? desk.rules : "", arts ? ARTCHECK_RULES(check) : "", skillsPrompt(visible, scripts, ownSuggested),
        sess ? connectorsPrompt(sess, connProxy(sess)) : "", skills ? NARRATE_RULES : "", brain ? BRAIN_RULES : "",
        browse ? BROWSER_RULES : "", task ? taskRules(task, browse, open) : "", build ? buildRules(build) : "", pinned,
      ].filter(Boolean).join("\n\n");
      const tools = [...(pdocs ? [PROJECT_DOC_TOOL] : []), ...(code ? [runCodeTool(!!cs?.caps.net && open, !!cs?.caps.web && open, !!cs?.caps.web && !open)] : []), ...(arts ? [READ_ARTIFACT_TOOL] : []), ...(check ? [CHECK_ARTIFACT_TOOL] : []), ...(visible.length ? skillTools(visible.length, scripts) : []), ...(sess ? connTools(sess, t.kind === "google") : []), ...(refs ? [READ_REF_TOOL] : []), ...(brain ? BRAIN_TOOLS : []), ...(browse ? BROWSER_TOOLS : []), ...(task ? [TASK_TOOL] : []), ...(image ? [imageTool()] : []), ...(skills ? [PLAN_TOOL] : []), ...(web && synWeb ? [{ ...GEMINI_WEB_TOOL, description: t.kind === "google" ? GEMINI_WEB_TOOL.description : WEB_DESC }] : [])];
      if (build) tools.push(...buildTools(build));
      if (desk) tools.unshift(...desk.tools);
      // Phiên bản công cụ tìm web theo model (bản có lọc động cho dòng mới; model cũ dùng bản cơ bản).
      const webTool = { type: anthropicWebSearch(t.model), name: "web_search", max_uses: 5 };
      if (body.estimate === true) { sess?.close(); return estimate([system, capSys], [skillsPrompt(visible, scripts, ownSuggested), sess ? connectorsPrompt(sess, connProxy(sess)) : "", JSON.stringify(tools)], pinned, prep); }
      const x: Exec = { project: pdocs ? project : undefined, image, msgs: messages, list: all, scripts, sess, uid: c.user.id, code, net: !!cs?.caps.net, web: !!cs?.caps.web, art: arts ? { messages, base: body.artBase } : undefined, outs: [], libs, studio: studio ? libs[`studio-${studio}`][0] : undefined, prefer, trace: [], conv: convId, untrusted: !!o.untrusted || convUntrusted(c.user.id, convId), heal: scripts ? t : undefined, search: web && synWeb ? t : undefined, browse, task, bctx: browse && cs ? browserCtx(c.user.id, body, cs, convId, chatFiles(messages, c.user.id, () => x.outs)) : undefined };
      if (desk) {
        x.desk = desk;
        x.deskTaint = deskTainted(c.user.id, convId);
        if (hasAttachedFiles(messages)) taintDesk(x);
      }
      if (build) x.build = build;
      followFiles(x);
      lateInbox(false);
      if (visible.length) offerSkills(known);
      if (sess) announceOffline(x, messages);
      if (dz?.gate && model) x.design = designState(c.user, model, dz, convId);
      xe = x;
      const msgs = prep.messages;
      const ad = t.kind === "mock" ? mockAdapter(list)
        : t.kind === "anthropic"
          ? anthropicAdapter(t, system, sk, max_tokens, web ? [...tools, webTool] : tools, effort, prep.historyEnd,
            web ? citeOf(x) : undefined, { browse })
        : t.kind === "openai" ? responsesAdapter(t, `${system}\n\n${sk}`, max_tokens, tools, effort, web, web ? citeOf(x) : undefined)
        : openaiAdapter(t, `${system}\n\n${sk}`, max_tokens, tools, effort);
      const m0: unknown[] = t.kind === "mock" ? [...msgs] : t.kind === "anthropic" ? msgs.map((m) => ({ ...m, content: toAnthropic(m.content) }))
        : t.kind === "openai" ? msgs.map((m) => ({ ...m, content: toResponses(m.content) })) : msgs.map((m) => ({ ...m, content: toOpenAI(withPages(m.content)) }));
      // Kiểm tra bản sửa trên lịch sử gốc (bản đã rút gọn không còn nội dung artifact cũ).
      const raw = (Array.isArray(messages) ? messages : []) as { role: string; content: unknown }[];
      const go = async (start: number) =>
        healPatch(ad, m0, x, raw, await toolLoop(ad, m0, x, usedRuns, c.user.id, model, start), base);
      let out = await go(0);
      for (let n = 0; n < MAX_ASKS && await askedMore(x, m0, out); n++) out = await go(1);
      return reply(c, model, out, x);
    }
    if (body.estimate === true) return estimate([system, capSys], [], pinned, prep);
    if (t.kind === "mock") return Response.json({ model, text: "[mock] Không có skill nào đang bật." });
    let text: string, cancelled = false;
    const sys0 = [capSys ? `${system || "Bạn là một trợ lý AI hữu ích."}\n\n${capSys}` : system, pinned].filter(Boolean).join("\n\n");
    try { text = await chatOnce(t, sys0, prep.messages, max_tokens, turnSignal(), effort, live()); }
    catch (e) {
      if (!isAbort(e)) throw e;
      text = liveNow();
      cancelled = true;
    }
    if (skills && !text.trim() && !cancelled) throw new HttpErr(502, EMPTY_ERR, { kind: "empty" });
    const gap = skills && !cancelled ? deliveryGap(text, {
      outs: [], attached: attachedNames(messages), had: hadBefore(c.user.id, messages),
    }) : null;
    return Response.json({ model, text, effort, ...(cancelled ? { cancelled: true } : {}), ...(gap ? { gap } : {}) });
  } catch (e) {
    sess?.close();
    return failedTurn(e, xe, usedRuns);
  }
}

/**
 * Lượt khóa API lỗi giữa chừng: lý do đọc được kèm phần đã làm (chữ đang viết, tệp, dấu vết công cụ), như lượt của gói.
 * Trước đây chỉ trả mỗi câu lỗi: Tự động chạy lại từ đầu (gọi lại cả công cụ đã chạy), người dùng mất phần đã thấy.
 */
function failedTurn(e: unknown, x: Exec | null, used: ToolRun["used"][]): Response {
  const h = e instanceof HttpErr ? e : null, info = h?.info ?? {};
  if (!h) console.error("[chat] lượt lỗi:", e);
  const status = !h || h.status >= 500 ? 502 : h.status;
  const kept = x?.held || x?.claim !== undefined;
  const text = scrubServerPaths(kept ? settleGate(x, "", true) : liveNow());
  const shown = text.trim() ? withTurnArts(x, text) : "";
  const names = used.filter((u) => u.kind === "skill").map((u) => u.name);
  return Response.json({
    error: h ? vendorSay(h) : String((e as Error)?.message ?? e), ...(info.detail ? { detail: info.detail } : {}),
    ...(info.kind && info.kind !== "net" ? { [info.kind]: true } : {}),
    ...(shown ? { text: shown } : {}), ...(x?.outs.length ? { files: x.outs } : {}),
    ...(x?.trace.length ? { trace: x.trace } : {}),
    ...(x && used.length ? { skills: used, libs: usedLibs(x, names) } : {}),
    ...(x?.webs?.size ? { webSources: [...x.webs.values()] } : {}),
    ...(x?.effects?.length ? { partialWork: true } : {}),
  }, { status });
}

// Lượt không gắn với đoạn chat nào (Chat ẩn danh, AI trong artifact, phiên code) không có gì cho trang Artifacts.
function keepArts(body: Parameters<RunExec>[0], user: UserRow, text: string) {
  if (body.incognito === true || (body.feature && body.feature !== "chat")) return;
  if (typeof body.conv !== "string" || !/^[\w-]{1,64}$/.test(body.conv)) return;
  const before = Array.isArray(body.messages) ? assistantTexts(body.messages as Hist) : [];
  saveReplyArts(user, body.conv, text, before, body.artBase);
}

/** Yêu cầu gốc của lượt đang chạy tiếp sau thẻ duyệt. Lựa chọn lúc hỏi (ẩn danh, đoạn chat) đứng trên những gì yêu cầu
 *  chạy tiếp gửi lại. */
function askedTurn(body: Parameters<RunExec>[0], user: UserRow): Parameters<RunExec>[0] {
  const p = typeof body.resume === "string" ? pending.get(body.resume) : undefined;
  return p?.asked && p.uid === user.id ? { ...body, ...p.asked } : body;
}

/** Chạy chat ở nền (lượt chạy bền): kiểm tra hạn mức như /api/llm rồi dùng chung chatPost. runs.ts lấy thẳng hàm này từ bản mô-đun
 *  của chính gói đang chạy lượt (chatExec); đăng ký vào bảng toàn cục chỉ còn cho gói không nạp được chatengine. */
export const chatExec: RunExec = async (body, user) => {
  // Gói subscription của chính người dùng không tính vào hạn mức chi phí API của Synchro.
  const over = subCli(body.model) ? null : overLimit(user);
  if (over && body.model === AUTO) body = { ...body, plansOnly: overLimit(user, "plans") ?? over };
  else if (over) return { http: 429, json: { error: over, usageLimit: true } };
  const scope = { uid: user.id, feature: "chat" }, turn = askedTurn(body, user);
  const res = await usageScope.run(scope, () => chatPost(body, { user }, scope));
  const json = await res.json();
  const wait = pending.get(String(json?.approval?.id));
  if (wait) wait.asked = turn;
  // Việc tự động chạy theo lịch không phải đoạn chat: không rút bộ nhớ hay chưng cất vào bộ não (kết quả các lần trước đã đi cùng lần chạy sau).
  if (taskOf(turn)) return { http: res.status, json };
  if (res.status === 200 && typeof json?.text === "string") try { keepArts(turn, user, json.text); } catch (e) {
    console.error("[artifact] không lưu được artifact của câu trả lời", e);
  }
  // Rút bộ nhớ từ lượt vừa xong ở nền (không làm chậm câu trả lời).
  if (res.status === 200 && useMemory(turn, user) && typeof json?.text === "string") void learnFromTurn(user, lastUserText(turn.messages), json.text).then((n) => (n ? rewarmAfterMemory(user) : undefined)).catch(() => {});
  // Bộ não tổng hợp: ghi nhận đoạn chat để chưng cất thành một nhánh (chạy nền, không làm chậm câu trả lời).
  if (res.status === 200 && json && typeof json === "object") try { afterTurn(user, turn, json); } catch (e) { console.error("[brain]", e); }
  return { http: res.status, json };
};
registerExec("chat", chatExec);
