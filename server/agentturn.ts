// Một lượt của agent Synchro Code (lượt người dùng gửi qua /api/agent, hay lượt chạy nền như tự sửa pull request):
// chọn model, dựng lời nhắc hệ thống, chạy vòng lặp công cụ qua chốt chặn (chế độ quyền, trang web được phép), rồi đánh giá phiên.
import "server-only";
import { askedBack, AUTO, autoEffort, routeModel, type RouteInput } from "./router";
import { can, canModel, modelDeniedMsg, permsOf, type UserRow } from "./authstore";
import { agentSystem, agentTools, anthropicAgent, mockAgent, ModelError, openaiAgent, PlanRefused, responsesAgent,
  runAgent, runPlanAgent, type AgentEvent, type ExtraTool, type InboxWake } from "./agentcore";
import { clampEffort, effortCap, EFFORTS, isEffort, legacyModel, splitKey } from "../shared/catalog";
import { catalog, shownModels, pickDefault, resolveModel } from "./providers";
import { agentBlock, apiModelName, planModelName, SUB, subCli } from "./ai/subs";
import { CODE_AGENT } from "../shared/codemodels";
import { codeFallback, codeModels } from "./codemodels";
import { quickCall, usableModels } from "./ai/anymodel";
import { movedModel, MOVES, rereadModels, type Moved } from "./ai/modelnow";
import type { Refused } from "./modelreg";
import { skillSet } from "./chat/skillset";
import { recordUse } from "./skillstore";
import { skillsPrompt, skillTools } from "./skillruntime";
import { exec, sdir } from "./workspace";
import { overLimit } from "./usage";
import { repoOfRemote } from "./github";
import { makeGate } from "./agentgate";
import { turnSnap } from "./codesnap";
import type { ConnLock, SendLock } from "./sendlock";
import type { Ask } from "./approvals";
import { buildContext } from "./fileproc";
import { toAnthropic, toOpenAI, toResponses, withPages } from "./llmcall";
import { placeUploads, type Upload } from "./uploads";
import { releaseBrowser, runBrowserTool, type BrowserCtx } from "./browsertools";
import { getPrefs, patchSession, type PermMode } from "./codestore";
import { topRule } from "./brain";
import { turnPowers, type Picks } from "./agentpowers";
import { withRecall } from "./chat/prompt";
import { gitOp } from "./codegit";
import { cloudReader, codeTeam, missingPatches, readOnlyMode } from "./agentteam";
import { finishState, projectRules, stopState, withTeam } from "./orchestra";
import { followupBlock } from "./chat/clisteer";
import { answer, localPage } from "./approvals";
import { fetchesWeb } from "./readcmd";
import { macSystem, macTools, type MacTarget } from "./desktop/codeturn";
import { machineFor } from "./agentmachine";
import { ORCH_LOG_MAX, type OrchState } from "../shared/orchestra";
import type { Lane, Surface } from "../shared/surface";
export { projectRules };

type Msg = { role: string; content: unknown };
/**
 * Lời nhờ mới nhất (kèm lời nhờ trước để câu nối tiếp như "làm lại", "tiếp đi" giữ loại việc) cho bộ chọn model, mức
 * nỗ lực và luật chia việc của Orchestra.
 */
export function agentAsk(
  messages: Msg[], attachments = 0, media: { images?: number; files?: number } = {},
): RouteInput {
  const asks = messages.filter((m) => m?.role !== "assistant")
    .map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "")).slice(0, 8000));
  const lastAi = [...messages].reverse().find((m) => m?.role === "assistant")?.content;
  return {
    text: asks[asks.length - 1] ?? "", attachments, turns: messages.length, studio: false,
    prevAsk: asks[asks.length - 2], asked: typeof lastAi === "string" && askedBack(lastAi),
    ...(media.images ? { images: media.images } : {}), ...(media.files ? { files: media.files } : {}),
  };
}
// Ảnh gửi kèm (theo đuôi tệp): lượt có ảnh chỉ chia khi trưởng nhóm đọc được ảnh, vì thành viên chỉ nhận chữ.
const IMAGE_FILE = /\.(?:png|jpe?g|gif|webp|bmp|heic|heif|avif)$/i;
/** Số ảnh và số tệp khác người dùng gửi kèm tin nhắn mới nhất (thư mục tính là tệp). */
export const mediaOf = (files: Upload[] = []) => {
  const images = files.filter((f) => !f.folder && IMAGE_FILE.test(f.name)).length;
  return { images, files: files.length - images };
};
/**
 * swapped: gói của tài khoản chưa có agent / model đã chọn nên lượt chạy bằng model thường (sự kiện "swap" báo).
 * auto: Tự động chọn model này, không phải người dùng.
 */
export type Picked = {
  model: string; plan: boolean; target: Awaited<ReturnType<typeof resolveModel>>; effort?: string;
  swapped?: Extract<AgentEvent, { t: "swap" }>; auto?: boolean;
};
type PickErr = { error: string; status: number; usageLimit?: boolean };

/**
 * Model của lượt (chế độ Tự động chọn theo việc đang nhờ) và mức nỗ lực; lỗi trả về để route báo ngay cho người dùng.
 * code: lượt của Synchro Code — Tự động chỉ chọn trong agent / model viết code của hãng (server/codemodels.ts).
 */
export async function pickAgentModel(user: UserRow, picked: unknown, messages: Msg[], wanted: unknown, attachments = 0,
  o: { code?: boolean } = {}): Promise<Picked | PickErr> {
  let chosen = typeof picked === "string" && picked ? legacyModel(picked) : null;
  const ask = agentAsk(messages, attachments), auto = chosen === AUTO;
  if (auto) {
    const { allowed, usable } = o.code ? await codeModels(user) : await usableModels(user);
    chosen = routeModel(ask, usable.length ? usable : allowed, { code: o.code })?.model ?? null;
  }
  let swapped: Picked["swapped"];
  // Phiên ghim model mà hãng đã gỡ: chạy bằng model thay nó (ai/modelnow.ts) và báo ở phiên.
  const moved = chosen && !auto ? await movedModel(user, chosen, ask) : null;
  if (moved?.to) {
    swapped = movedSwap(moved, moved.to);
    chosen = moved.to;
  }
  let model = chosen || pickDefault(await catalog(), shownModels());
  if (!model) return { error: "Synchro chưa được kết nối với model nào. Đăng nhập gói ở Cài đặt → Providers, hoặc quản trị viên nhập khóa API.", status: 503 };
  // Gói của tài khoản đã bị hãng từ chối vì chưa gồm agent viết code / model này (hay Claude Free): đi thẳng tới model
  // thường của hãng, không thử lại gói cho tới khi gói đổi, đăng nhập lại hoặc sau một ngày (ai/subs.ts agentBlock).
  const cli = subCli(model);
  if (cli) {
    const b = await agentBlock(cli, user.id), id = splitKey(model).id;
    if (b === "all" || b.includes(id)) {
      const alt = await codeFallback(user, model);
      const missing = b === "all" ? CODE_AGENT[cli] : planModelName(user.id, model) ?? id;
      const error = `Gói ${SUB[cli].name} của bạn chưa có ${missing}. Hãy nâng gói hoặc chọn model khác.`;
      if (!alt) return { error, status: 403 };
      swapped = { t: "swap", model: alt, name: (await apiModelName(alt)) ?? alt, plan: SUB[cli].name, missing };
      model = alt;
    }
  }
  // Nỗ lực "Tự động": theo độ khó của việc (code luôn ít nhất mức vừa).
  const want = wanted === "auto" ? (() => { const e = autoEffort(ask); return e === "low" ? "medium" : e; })()
    : auto && wanted === "ultra" ? "max" : wanted; // Tự động chọn model không có "ultra" (AUTO_EFFORTS)
  const out = await finishPick(user, model, want);
  return "error" in out ? out : { ...out, ...(auto ? { auto } : {}), ...(swapped ? { swapped } : {}) };
}

/** Lời báo lượt chạy bằng model thay cho model đã chọn. */
const movedSwap = (m: Moved, to: string): Extract<AgentEvent, { t: "swap" }> => ({
  t: "swap", model: to, name: m.name, missing: m.was, plan: m.why === "plan" || m.why === "off" ? planNameOf(to) : "",
  ...(m.why === "gone" ? { gone: true } : m.why === "cli" ? { behind: true } : {}),
});
const planNameOf = (key: string) => { const cli = subCli(key); return cli ? SUB[cli].name : ""; };

/** Kiểm tra quyền, khóa API và hạn mức chi phí của model đã chọn rồi dựng Picked. */
async function finishPick(user: UserRow, model: string, want: unknown): Promise<Picked | PickErr> {
  const plan = !!subCli(model);
  if (!plan && !canModel(user, model)) return { error: modelDeniedMsg(user, model), status: 403 };
  const target = plan ? null : await resolveModel(model);
  if (!plan && !target) return { error: "Model này không còn dùng được (khóa API của nhà cung cấp đã bị gỡ). Hãy chọn model khác.", status: 400 };
  // Model của gói: chỉ áp giới hạn quản trị viên ở đây, hạ theo các mức model nhận là việc của ai/subs.ts.
  const effort = isEffort(want)
    ? clampEffort(want, effortCap(permsOf(user).effort, model), target ? target.kind : [...EFFORTS]) : undefined;
  // Hạn mức chi phí chỉ áp cho khóa API (gói tính vào hạn mức của chính gói).
  const over = plan ? null : overLimit(user, "code");
  if (over) return { error: over, status: 429, usageLimit: true };
  return { model, plan, target, effort };
}

/**
 * Lượt Tự động đã chia nhóm: chạy bằng trưởng nhóm của nhóm, không phải model rẻ Tự động chọn cho một câu trả lời.
 * Không mở được model đó (hết hạn mức chi phí, khóa vừa bị gỡ) thì vẫn chạy model cũ: việc của nhóm đã làm xong, không bỏ.
 */
export async function leadPick(user: UserRow, pick: Picked, boss: string): Promise<Picked> {
  if (boss === pick.model) return pick;
  const lead = await finishPick(user, boss, pick.effort);
  if (!("error" in lead)) return { ...lead, auto: pick.auto };
  console.warn(`[orchestra] không chạy được trưởng nhóm ${boss}, giữ ${pick.model}: ${lead.error}`);
  return pick;
}

// Đẩy code và mở pull request bằng GitHub người dùng đã kết nối, cùng đường với nút Push / Tạo PR ở khung Changes
// (lệnh git push trong bash không có quyền). Qua chốt chặn như lệnh thường: chế độ Tự động thì làm luôn, không thì hỏi duyệt.
const gitTools = (user: UserRow, d: string, sid: string | number) => [
  { def: { name: "git_push", description: "Đẩy các commit của phiên lên GitHub bằng tài khoản GitHub người dùng đã kết nối (như nút Push). Bật \"Tự tạo pull request\" ở Cài đặt thì đang ở nhánh chính sẽ tự sang nhánh mới rồi mở PR. Commit trước khi push.", input_schema: { type: "object", properties: {}, required: [] } },
    run: async () => {
      const r = await gitOp(user, d, { action: "push", sid }) as { branch?: string; repo?: string | null; output?: string; pr?: { url: string; number: number } };
      return { content: `Đã push nhánh ${r.branch ?? "?"}${r.repo ? ` lên ${r.repo}` : ""}.${r.pr ? ` Pull request #${r.pr.number}: ${r.pr.url}` : ""}\n${(r.output ?? "").slice(-1500)}`.trim(), is_error: false, summary: r.pr ? `${r.branch} · #${r.pr.number}` : r.branch ?? "" };
    } },
  { def: { name: "create_pull_request", description: "Mở pull request cho nhánh hiện tại (đã có PR thì trả về PR đó). Đang ở nhánh chính thì tự tạo nhánh mới theo tiền tố của người dùng và đẩy lên trước. title / body: tiêu đề và mô tả PR (bỏ trống thì lấy từ commit); base: nhánh đích (mặc định nhánh chính của repo).",
    input_schema: { type: "object", properties: { title: { type: "string" }, body: { type: "string" }, base: { type: "string" } }, required: [] } },
    run: async (a: Record<string, unknown>) => {
      const r = await gitOp(user, d, { action: "pr", sid, title: a.title, body: a.body, base: a.base }) as { branch?: string; pr?: { url: string; number: number; created: boolean } };
      return { content: `${r.pr?.created ? "Đã mở" : "Đã có"} pull request #${r.pr?.number}: ${r.pr?.url} (nhánh ${r.branch ?? "?"}).`, is_error: false, summary: `#${r.pr?.number ?? "?"}` };
    } },
];

export async function runAgentTurn(o: {
  user: UserRow; sid: string | number; pick: Picked; system: string; messages: Msg[]; project?: unknown; skills?: boolean;
  emit: (e: AgentEvent) => void; signal: AbortSignal; inbox?: () => string[]; perm: { mode: PermMode; allow: string[] };
  /** Báo khi có tin nhắn thêm: lượt CLI cắt bước đang chạy để đọc ngay (agentcore.ts inboxWake). */
  wake?: InboxWake;
  /** Tệp gửi kèm tin nhắn mới nhất (đã tải lên /api/files?raw=1). */
  files?: Upload[];
  /** Việc tự động chạy nền (taskagent.ts): công cụ thêm (autopilot_propose), số bước tối đa, câu hỏi duyệt không chờ
   *  người dùng (onAsk tự trả lời), không ghi trạng thái vào danh sách phiên Code (quiet). */
  extra?: { def: { name: string; description: string; input_schema: unknown }; run: ExtraTool["run"] }[];
  maxSteps?: number;
  onAsk?: (a: Ask) => void;
  lock?: SendLock;
  quiet?: boolean;
  /**
   * Mã việc chạy nền (Autopilot, tự sửa pull request "pr:<repo>#<số>"): giới hạn số lần chia cho nhóm mỗi ngày của
   * việc đó, thành viên vào hàng việc nền.
   */
  task?: string;
  /** Chế độ làm việc của khung Code (auto / plan / code / debug): plan và debug thì thành viên chỉ phân tích. */
  mode?: string;
  /**
   * Lượt không ai theo dõi và không có ai duyệt (tự sửa pull request): thành viên không tìm web và chỉ là model của
   * gói; câu hỏi duyệt (nếu có) bị từ chối ngay kèm lý do thay vì chờ mãi.
   */
  unattended?: boolean;
  /** Mã lượt trong phiên: có thì chụp tệp trước và sau lượt (codesnap.ts) để xem lượt này đã đổi gì. */
  node?: number;
  /** Người dùng chọn hàng Orchestra ở bộ chọn model của Code: chia việc nhiều bước cho nhóm như việc nền. */
  team?: boolean;
  /** Phiên Code gửi từ web hay Synchro Desktop: chọn kết nối Chrome của đúng nơi đó. Việc nền luôn là làn "task". */
  surface?: Surface;
  /** Người dùng bấm Dừng ngay trên Chrome: dừng cả lượt Code, như nút Dừng của khung Code. */
  onStop?: () => void;
  /**
   * Máy Mac của lượt. Phiên mở một thư mục thật trên máy (root): mọi công cụ chạy ở đó, không đụng workspace đám mây.
   * Không mở thư mục: mã ở workspace, máy góp thêm công cụ của nó.
   */
  mac?: MacTarget | null;
  /** Người dùng chọn sẵn ở ô soạn (connector, kỹ năng, ghi chú Brain) cho tin này. */
  picks?: Picks;
  /** Khóa gửi của Autopilot cho connector, đi cùng `lock`. Thiếu nó thì connector bị `lock` chặn hẳn. */
  lockConn?: ConnLock;
}) {
  const { user } = o;
  let pick = o.pick;
  const d = sdir(o.sid), sidNum = Number(o.sid);
  const prefs = getPrefs(user.id);
  // Trạng thái phiên chỉ lưu ở máy chủ khi bật đồng bộ (tắt đồng bộ thì mọi thứ của phiên ở lại thiết bị).
  const mark = (p: Parameters<typeof patchSession>[2]) => { if (prefs.sync && !o.quiet) patchSession(user.id, sidNum, p); };
  mark({ running: true });
  let teamEnd: ((ok: boolean) => Promise<void>) | null = null, leadOk = false, bctx: BrowserCtx | undefined;
  let powers: ReturnType<typeof turnPowers> | null = null;
  // Tệp trên máy Mac do chính máy đó theo dõi (desktop/src/code/changes.ts).
  const snap = !o.mac?.root && o.node ? turnSnap(user.id, o.sid, o.node) : null;
  try {
    const attended = !o.task && !o.unattended && !o.onAsk;
    const surface: Lane = o.task ? "task" : o.surface ?? "web";
    const machine = machineFor({ user, sid: o.sid, surface, mac: o.mac, perm: o.perm, attended, emit: o.emit,
      signal: o.signal });
    const mac = o.mac?.root ? macTools(user, o.mac, o.emit, o.signal, machine.chrome) : null;
    // Bắt đầu trước mọi bước chuẩn bị khác: nhớ lại từ bộ não chạy song song với việc hỏi workspace và chép tệp.
    powers = turnPowers({ user, sid: o.sid, project: o.project ? String(o.project) : null, messages: o.messages.slice(-30),
      rights: machine, emit: o.emit, signal: o.signal,
      unattended: !attended, personal: attended, learn: prefs.sync, picks: o.picks, lockConn: o.lockConn });
    const pow = powers;
    // Cùng bộ skill với khung chat: skill riêng, skill của dự án, thư viện trong kho, và gợi ý theo câu vừa hỏi.
    const [info, ss] = await Promise.all([
      mac ? { out: "" } : exec(user.id, d, { timeout: 20, cmd: "git rev-parse --abbrev-ref HEAD 2>/dev/null; "
        + "git remote get-url origin 2>/dev/null | sed -E 's#https://[^@/]*@#https://#'" }),
      skillSet(user, { skills: o.skills, project: o.project, pickedSkills: o.picks?.skills }, o.messages, null),
    ]);
    const [branch, remote] = info.out.split("\n");
    const repo = repoOfRemote(remote);
    const list = ss.all, nSkills = ss.visible.length;
    // Script của skill chạy trong hộp cát đám mây, không thấy tệp của máy Mac.
    const scripts = !mac && !!process.env.E2B_API_KEY && can(user, "sandbox");
    const prefix = prefs.branchPrefix ? `\nKhi cần tạo nhánh git mới, đặt tên bắt đầu bằng "${prefs.branchPrefix}/".` : "";
    // Quy tắc hàng đầu (ghim trong bộ não) đứng trước mọi hướng dẫn của agent. Tệp ngữ cảnh nằm trong phần này và trang
    // đã chia theo chỗ thật của model (ctxRoom, tối đa 450.000 chữ): trần ở đây chỉ chặn yêu cầu bất thường.
    const guide = { extra: `${String(o.system).slice(0, 500_000)}${prefix}`,
      skills: nSkills ? skillsPrompt(ss.visible, scripts, ss.ownSuggested) : "" };
    const web = await machine.browser();
    const sys = [topRule(user.id), mac && o.mac ? macSystem(o.mac, guide)
      : agentSystem({ d, repo, branch: repo ? branch || null : null, ...guide }), machine.prompt(), pow.prompt]
      .join("\n\n");
    // Trên máy Mac, git push đi bằng tài khoản git của chính máy (bash), không qua kết nối GitHub của workspace.
    const more = [...(o.extra ?? []), ...(mac ? [] : gitTools(user, d, o.sid))];
    const base = [...(mac ? [...mac.defs, ...(nSkills ? skillTools(nSkills, scripts) : [])]
      : agentTools(nSkills, scripts)), ...machine.defs, ...more.map((x) => x.def)];
    const extra: ExtraTool[] = [...more.map((x) => ({ name: x.def.name, run: x.run })), ...(mac?.extra ?? []),
      ...machine.extra, ...pow.extra];
    // Công cụ theo model thật sự trả lời: Gemini cần bản khai tham số riêng cho connector.
    const toolsFor = (gemini: boolean) => {
      const mine = pow.defs(gemini), taken = new Set(base.map((t) => t.name));
      return [...base, ...mine.filter((t) => !taken.has(t.name))];
    };
    bctx = { ...web, scope: `code:${o.sid}`, cookies: prefs.cookies, surface,
      signal: o.signal, cancel: o.onStop };
    // Đối tượng riêng của lượt này, không phải lựa chọn của phiên: chốt chặn đọc nó trước mỗi công cụ, nên người dùng
    // siết quyền giữa lượt (tightenPerm) hay kết quả nhóm mang chữ trang web (dưới) có hiệu lực ngay.
    const perm = o.perm;
    // Connector tự khóa khi đã biết thao tác thật (agentconnect.ts). Trùng tên công cụ có sẵn thì công cụ có sẵn mới là
    // thứ được chạy, nên vẫn qua chốt chung.
    const builtin = new Set(base.map((t) => t.name));
    const lock: SendLock | undefined = o.lock && ((name, input, at) =>
      (o.lockConn && !builtin.has(name) && pow.isConn(name) ? Promise.resolve(null) : o.lock!(name, input, at)));
    const gate0 = makeGate({
      uid: user.id, perm, signal: o.signal, lock,
      probe: async (browser) => (await runBrowserTool(user.id, "browser_tabs",
        { op: "list", ...(browser ? { browser } : {}) }, bctx)).url,
      ask: (a) => {
        if (o.onAsk) return o.onAsk(a);
        // Không ai duyệt: từ chối ngay, model đọc lý do và làm tiếp phần còn lại thay vì treo giữ chỗ chạy Code.
        if (o.unattended) { answer(user.id, a.id, { ok: false, note: UNATTENDED }); return; }
        mark({ state: "blocked", reason: `Chờ bạn duyệt: ${a.title}`.slice(0, 120) }); o.emit({ t: "ask", ...a });
      },
      asked: (id, a) => o.emit({ t: "asked", id, ok: a.ok, always: a.always }),
      allowed: () => o.emit({ t: "perm", allow: [...o.perm.allow] }),
      outside: () => machine.asks("git"),
      gateExtra: (name, input) => machine.chromeGate(name, input, bctx),
    });
    // Trang web ngoài vừa mở có thể chứa lời dặn nhắm vào model: đánh dấu phiên trước khi model đọc kết quả.
    // Lệnh trong workspace tải nội dung từ mạng cũng vậy: cùng phiên có thể có Chrome và công cụ của máy Mac.
    const gate1: typeof gate0 = {
      check: async (name, input) => {
        const no = await gate0.check(name, input);
        if (!no && name === "bash" && fetchesWeb(String(input.command ?? ""))) pow.taint("lệnh tải nội dung từ mạng");
        return no;
      },
      seen: (url) => { gate0.seen(url); if (url && !localPage(url)) pow.taint(url); },
    };
    const gate = mac ? mac.gate(gate1) : machine.gate(snap ? snap.guard(gate1) : gate1);
    let msgs = o.messages.slice(-30);
    const ask = agentAsk(msgs, (o.files ?? []).length, mediaOf(o.files));
    // Tệp / thư mục / .zip gửi kèm: chép nguyên vào workspace; ảnh, PDF, nội dung tệp chữ gửi thẳng cho model.
    const last = msgs[msgs.length - 1], ups = o.files ?? [];
    if (ups.length && last?.role === "user") {
      const lastText = String(last.content ?? "");
      const placed = mac ? await mac.place(ups) : await placeUploads(user.id, d, ups);
      for (const e of placed.errors) o.emit({ t: "text", text: `⚠️ ${e}` });
      const one = ups.filter((f) => !f.folder);
      const blocks = await buildContext(one.map((f) => f.id), Object.fromEntries(one.map((f) => [f.id, f.name])), lastText, user.id);
      const note = placed.lines.length ? `\n\n<attachments>\nNgười dùng gửi kèm, đã chép nguyên vẹn vào ${mac ? "thư mục nháp trên máy Mac" : "workspace"} (dùng được bằng mọi công cụ: đọc, giải nén, chạy):\n${placed.lines.join("\n")}${blocks.length ? "\nẢnh, PDF và nội dung tệp chữ gửi kèm ngay bên dưới." : ""}\n</attachments>` : "";
      last.content = [{ type: "text", text: lastText + note }, ...blocks];
    }
    // Ghi chú liên quan và phần người dùng chọn đi cạnh tin mới nhất: hướng dẫn hệ thống giữ nguyên giữa các lượt.
    msgs = [await pow.recall, pow.picked, ss.route].reduce<unknown>(withRecall, msgs) as Msg[];
    // Gói chưa có agent / model đã chọn (biết trước lúc chọn model): báo trước khi nhóm chạy, vì trưởng nhóm của nhóm
    // cũng là model thường đó.
    if (pick.swapped) o.emit(pick.swapped);
    // Orchestra: việc có nhiều nhánh độc lập thì các model khác làm từng nhánh (chỉ đọc, nộp bản vá), model của lượt
    // là trưởng nhóm và là người duy nhất sửa workspace. Câu đơn giản không chia, không thêm lời gọi nào.
    // Thành viên tìm web chỉ khi có người theo dõi lượt (không phải việc nền) và phiên không đặt "hỏi trước khi mở
    // trang mới": kết quả mang chữ trang web làm lượt hạ quyền (dưới), việc nền không ai duyệt thì lệnh bị chặn hết.
    // Phiên mở thư mục trên máy Mac: nhóm đọc và thử bản vá ở đó, qua công cụ và quyền của chính máy.
    const reader = mac?.team ?? cloudReader(user.id, d);
    const team = await codeTeam({
      user, read: reader, model: pick.model, q: ask, messages: msgs, rules: projectRules(String(o.system)), task: o.task,
      emit: o.emit, signal: o.signal, mode: o.mode, web: attended && !prefs.siteAsk, plansOnly: !!o.unattended,
      team: o.team,
      // Lượt đã báo đổi sang model thường (swapped) thì giữ đúng model vừa báo.
      sid: o.sid, lock: !pick.auto || !!pick.swapped,
    });
    if (team === "cancelled") return { text: "", skills: [], d, model: pick.model };
    if (team) {
      msgs = team.messages;
      pick = await leadPick(user, pick, team.team.boss);
      // Tin nhắn thêm tới trong lúc các nhánh đang làm (có khi vài phút): đưa ngay vào tin của trưởng nhóm. Để tới lượt
      // của trưởng nhóm thì CLI phải khởi động rồi bị cắt, còn Grok không cắt được nên viết xong cả lượt rồi làm lại.
      const more = o.inbox?.() ?? [];
      if (more.length) {
        for (const t of more) o.emit({ t: "steer", text: t });
        msgs = withTeam(msgs, followupBlock(more)) as Msg[];
      }
      // Thành viên đã tìm web: chữ trang web nằm trong khối kết quả, nên lượt không chạy lệnh mà không hỏi (như
      // chế độ Tự sửa tệp), dù phiên đang để Tự động.
      if (team.team.untrusted) pow.taint("kết quả tìm web của nhóm");
      if (team.team.untrusted && perm.mode === "auto") perm.mode = "edits";
    }
    let out: { text: string; skills: string[] } = { text: "", skills: [] };
    // Model thật sự viết câu trả lời cuối: đổi khi gói từ chối agent giữa lượt (dưới) để thẻ của nhóm ghi đúng người
    // viết thay trưởng nhóm.
    let writer = { key: pick.model, name: "" };
    // Bản chụp cuối của nhóm khi lượt kết thúc (ở finally, cả khi model của lượt lỗi): trưởng nhóm viết xong, lỗi, hay
    // người dùng bấm Dừng (giống khung chat: thẻ ghi "Đã dừng", không ghi lỗi).
    if (team) {
      const t = team.team;
      writer.name = t.state.members.find((m) => m.model === pick.model)?.name ?? splitKey(pick.model).id;
      const check = !readOnlyMode(o.mode) && t.patches.length > 0;
      teamEnd = async (ok) => {
        if (o.signal.aborted) { t.report(stopState(t.state)); return; }
        let s: OrchState = finishState(t.state, ok, out.text, writer);
        // Trưởng nhóm tự áp bản vá bằng công cụ sửa tệp: kiểm lại workspace, bản nào chưa vào thì ghi rõ trên thẻ.
        if (ok && check) s = withMissing(s, await missingPatches(reader, t.patches));
        t.report(s);
      };
    }
    const viaApi = (p: Picked, emit = o.emit) => {
      const t = p.target!;
      const web = pow.web(t), tools = [...toolsFor(t.kind === "google"), ...(web ? [web.def] : [])];
      // Máy chủ chạy chế độ thử nghiệm (LLM_PROVIDER=mock): dùng kịch bản mô phỏng.
      const adapter = t.kind === "mock" ? mockAgent()
        : t.kind === "anthropic" ? anthropicAgent({ provider: t.provider, key: t.key, workspace: t.workspace,
          base: t.base, model: t.model, system: sys, maxTokens: 8000, tools, signal: o.signal,
          effort: p.effort as never })
        : (t.kind === "openai" ? responsesAgent : openaiAgent)({ provider: t.provider, key: t.key, base: t.base,
          model: t.model, system: sys, maxTokens: 8000, tools, signal: o.signal, kind: t.kind,
          effort: p.effort as never });
      // Khối ảnh / PDF theo đúng định dạng của từng hãng (như khung chat).
      const conv = t.kind === "mock" ? msgs
        : t.kind === "anthropic" ? msgs.map((m) => ({ ...m, content: toAnthropic(m.content) }))
        : t.kind === "openai" ? msgs.map((m) => ({ ...m, content: toResponses(m.content) }))
        : msgs.map((m) => ({ ...m, content: toOpenAI(withPages(m.content)) }));
      return runAgent({ adapter, messages: conv, u: user.id, d, skills: list, libs: ss.libs, scripts, emit, signal: o.signal,
        inbox: o.inbox, gate, bctx, extra: web ? [...extra, web.tool] : extra, maxSteps: o.maxSteps, taint: pow.taint });
    };
    // Gói từ chối agent viết code / model của trưởng nhóm: chạy lượt này bằng model thường của hãng, chỉ kèm một dòng
    // báo ngắn. msgs đã gồm khối kết quả của nhóm, nên model thay vẫn dùng việc nhóm đã làm.
    const swapLead = async (whole: boolean, why?: string) => {
      const cli = subCli(pick.model)!;
      const missing = whole ? CODE_AGENT[cli] : planModelName(user.id, pick.model) ?? splitKey(pick.model).id;
      const alt = await codeFallback(user, pick.model);
      const p2 = alt ? await finishPick(user, alt, pick.effort) : null;
      if (!p2 || "error" in p2) {
        const head = why ?? `Gói ${SUB[cli].name} của bạn chưa có ${missing}.`;
        throw new Error(`${head} ${p2 ? p2.error : "Hãy nâng gói hoặc chọn model khác."}`);
      }
      const name = (await apiModelName(p2.model)) ?? p2.model;
      o.emit({ t: "swap", model: p2.model, name, plan: SUB[cli].name, missing });
      writer = { key: p2.model, name };
      return viaApi(p2);
    };
    // Hãng từ chối đúng model này ngay bước đầu vì không còn nó: đọc lại danh sách rồi chạy lượt bằng model thay nó.
    const heir = async (p: Picked, said: Refused): Promise<Picked | null> => {
      await rereadModels(user, p.model, said);
      const m = await movedModel(user, pick.model, ask);
      const p2 = m?.to && m.to !== p.model ? await finishPick(user, m.to, pick.effort) : null;
      if (!m || !p2 || "error" in p2) return null;
      o.emit(movedSwap(m, p2.model));
      writer = { key: p2.model, name: m.name };
      return p2;
    };
    const viaPlan = (p: Picked) => runPlanAgent({ user, model: p.model, effort: p.effort,
      conv: `code-${String(o.sid)}`.slice(0, 64), system: sys, messages: msgs, u: user.id, d, skills: list, libs: ss.libs,
      scripts, tools: toolsFor(subCli(p.model) === "agy"), emit: o.emit, signal: o.signal, inbox: o.inbox, wake: o.wake,
      gate, bctx, extra, route: pow.route, taint: pow.taint,
      // Công cụ web sẵn có của CLI mở trang không qua danh sách trang được phép: có quy tắc trang thì tắt.
      web: attended && can(user, "web") && !prefs.siteAsk && !prefs.blocked.length });
    // Thành viên của nhóm vừa chạy trên cùng gói có thể đã bị từ chối (lời từ chối đã ghi): không mở CLI cho trưởng
    // nhóm chỉ để chờ gói từ chối lần nữa.
    const leadCli = team && pick.plan ? subCli(pick.model) : null;
    const block = leadCli ? await agentBlock(leadCli, user.id) : [];
    if (block === "all" || block.includes(splitKey(pick.model).id)) out = await swapLead(block === "all");
    else {
      // acted: model đã viết hay gọi công cụ trước khi bị từ chối thì không chạy lại, việc đó sẽ làm hai lần.
      let acted = false;
      const watch = (e: AgentEvent) => { acted ||= e.t === "text" || e.t === "tool"; o.emit(e); };
      // Bản thay thế cũng bị từ chối thì thử bản kế, tối đa left lần nữa.
      const run = async (p: Picked, left: number): Promise<Awaited<ReturnType<typeof runPlanAgent>>> => {
        try { return p.plan ? await viaPlan(p) : await viaApi(p, watch); } catch (e) {
          if (o.signal.aborted || acted) throw e;
          // Gói từ chối trước khi làm gì, không tốn hạn mức; lời từ chối đã được ghi nhớ (ai/subs.ts noteNoAgent).
          const refused = e instanceof PlanRefused, one = refused && e.scope === "model";
          const said = one ? e.said : e instanceof ModelError && e.gone ? "gone" as const : null;
          const p2 = said && left ? await heir(p, said) : null;
          if (p2) return run(p2, left - 1);
          if (!refused) throw e;
          return swapLead(!one, e.message);
        }
      };
      out = await run(pick, MOVES);
    }
    leadOk = !o.signal.aborted;
    // Phần đổi của thư mục đã nằm trong lời nhắc của lượt vừa xong: lượt sau không báo lại.
    if (leadOk && o.mac?.root) o.mac.desk.seen();
    if (out.skills.length) recordUse(user.id, out.skills);
    if (leadOk) pow.after({ ...out, model: writer.key });
    // Model thật sự viết câu trả lời: Tự động chia nhóm thì là trưởng nhóm, gói từ chối thì là model thay.
    return { ...out, d, model: writer.key };
  } finally {
    snap?.end();
    await teamEnd?.(leadOk).catch((e: Error) => console.warn("[orchestra] bản chụp cuối của nhóm lỗi:", e.message));
    // Như lượt chat: xong thì trả Chrome lại cho người dùng (gỡ dải điều khiển, thôi giữ tab).
    releaseBrowser(user.id, bctx);
    powers?.close();
    mark({ running: false });
  }
}

const UNATTENDED = "Lượt này chạy nền khi người dùng vắng mặt, không có ai duyệt: việc cần duyệt bị bỏ qua.";
/** Đánh dấu các nhánh có bản vá chưa vào workspace (null: chưa kiểm lại được, giữ nguyên). */
function withMissing(s: OrchState, miss: string[] | null): OrchState {
  if (!miss?.length) return s;
  const note = "Bản vá chưa có trong workspace";
  const tasks = s.tasks.map((t) => (miss.includes(t.id) ? { ...t, unapplied: true, note } : t));
  const log = [...(s.log ?? []), ...miss.map((t) => ({ at: Date.now(), k: "unapplied" as const, t, note }))];
  return { ...s, tasks, log: log.slice(-ORCH_LOG_MAX) };
}

// ------------------------------------------------------------------ đánh giá phiên sau mỗi lượt
const META = `<code_session_meta>
Bạn đánh giá một lượt làm việc của trợ lý lập trình (Levitate) để xếp phiên trong danh sách và gợi ý câu nhắn \
tiếp theo cho người dùng.
Trả về đúng một dòng JSON, không gì khác: {"state":"blocked|review|done","reason":"…","suggest":"…"}
- blocked: trợ lý đang chờ người dùng — hỏi lại, cần người dùng quyết định, cần mật khẩu / quyền / thông tin, gặp lỗi không tự xử lý được, hay bị dừng giữa chừng.
- review: trợ lý đã làm xong và có kết quả người dùng nên xem lại — tệp đã sửa chưa commit / chưa push, pull request chờ duyệt, thay đổi cần kiểm tra.
- done: việc đã xong, không còn gì chờ người dùng.
- reason: tối đa 8 từ, cùng ngôn ngữ người dùng đang dùng, nói cụ thể (vd. "Hỏi chọn thư viện biểu đồ", "Sửa 3 tệp, chưa push").
- suggest: câu người dùng nhiều khả năng sẽ nhắn tiếp, viết như chính người dùng nói với trợ lý, tối đa 15 từ, cùng ngôn ngữ; để trống nếu không có bước tiếp hợp lý.
</code_session_meta>`;
const META_WAIT_MS = 6000;
export type SessionMetaOut = { state: "blocked" | "review" | "done" | null; reason: string | null; suggest: string | null };
export async function sessionMeta(user: UserRow, o: { d?: string; ask: string; reply: string; stopped?: boolean; error?: string; edited?: string[] }): Promise<SessionMetaOut | null> {
  const prefs = getPrefs(user.id);
  if (!prefs.classify && !prefs.suggest) return null;
  let changes = "";
  if (o.d) {
    const g = await exec(user.id, o.d, { cmd: 'if [ -d .git ]; then echo "files:$(git status --porcelain 2>/dev/null | wc -l | tr -d " ")"; echo "ahead:$(git rev-list --count @{u}..HEAD 2>/dev/null || echo -)"; fi', timeout: 15 }).catch(() => null);
    const f = /files:(\d+)/.exec(g?.out ?? "")?.[1], a = /ahead:(\S+)/.exec(g?.out ?? "")?.[1];
    if (f !== undefined) changes = `Git: ${f} tệp thay đổi chưa commit; ${a === "-" ? "nhánh chưa push lên GitHub" : `${a} commit chưa push`}.`;
  }
  const prompt = `Phiên code cần đánh giá:\n\n[Người dùng nhờ]\n${o.ask.slice(0, 2500)}\n\n[Trợ lý trả lời cuối lượt]\n${(o.reply || "(không có)").slice(-3500)}\n\n${o.stopped ? "[Người dùng đã bấm Dừng giữa chừng]\n" : ""}${o.error ? `[Lỗi] ${o.error.slice(0, 300)}\n` : ""}${o.edited?.length ? `Tệp đã sửa trong lượt này: ${o.edited.slice(0, 20).join(", ")}${o.edited.length > 20 ? "…" : ""}\n` : ""}${changes}`;
  let r: SessionMetaOut = { state: null, reason: null, suggest: null };
  try {
    // Lượt chỉ khép lại khi có kết quả này (ô soạn còn ở trạng thái đang chạy), nên không đứng đợi như việc nền khác:
    // quá hạn thì đoán theo dấu hiệu ở dưới.
    const { text } = await quickCall(user, META, prompt,
      { maxTokens: 160, job: "meta", bg: true, maxWaitMs: META_WAIT_MS });
    const j = JSON.parse(/\{[\s\S]*\}/.exec(text)?.[0] ?? "{}") as Record<string, unknown>;
    const st = j.state === "blocked" || j.state === "review" || j.state === "done" ? j.state : null;
    r = { state: st, reason: typeof j.reason === "string" ? j.reason.trim().slice(0, 80) || null : null, suggest: typeof j.suggest === "string" ? j.suggest.trim().replace(/^["“]|["”]$/g, "").slice(0, 160) || null : null };
  } catch {
    // Không gọi được model nhanh: đoán theo dấu hiệu rõ ràng.
    const asked = /[?？]\s*$/.test(o.reply.trim());
    r = { state: o.error || o.stopped || asked ? "blocked" : o.edited?.length || (/[1-9]\d* tệp thay đổi|[1-9]\d* commit chưa push|nhánh chưa push/.test(changes)) ? "review" : "done", reason: o.error ? "Gặp lỗi" : o.stopped ? "Đã dừng giữa chừng" : asked ? "Đang hỏi bạn" : null, suggest: null };
  }
  if (!prefs.classify) { r.state = null; r.reason = null; }
  if (!prefs.suggest) r.suggest = null;
  return r;
}
