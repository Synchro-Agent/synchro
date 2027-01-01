// Khóa gửi của Autopilot. Việc chưa được phép tự gửi thì máy chủ chặn mọi lời gọi có thể đưa gì đó ra ngoài TRƯỚC khi
// nó chạy, không trông vào lời dặn model. Lời gọi bị giữ thành một mục trong Cần duyệt với đúng tham số của nó; người
// dùng bấm Gửi thì heldrun.ts chạy đúng lời gọi đó, model không viết lại gì.
// Không rõ đọc hay gửi thì coi là gửi. Quyền đọc lại từ cơ sở dữ liệu ở mỗi lời gọi (sendRule trong tasks.ts).
import "server-only";
import { createHash } from "node:crypto";
import { currentRun } from "./runs";
import {
  actSiteKey, actSites, propose, sendRule, TaskError, taskOfRun, type Proposal, type TaskCtx,
} from "./tasks";
import { needAsk, siteOf, type Perm } from "./approvals";
import { getPrefs } from "./codestore";
import { gitPoint } from "./codegit";
import { isBrowserTool } from "./browsertools";
import { readOnlyCmd } from "./readcmd";
import { sdir } from "./workspace";
import { sendParts, sendTitle, type HeldCall } from "../shared/sendcard";

type R = Record<string, unknown>;
/** Chốt gắn vào makeGate: null là được làm, chuỗi là lời đáp cho model. at: địa chỉ trang đang mở. */
export type SendLock = (name: string, input: R, at: () => Promise<string | undefined>) => Promise<string | null>;
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
/** Việc này có đang bị khóa gửi không. */
export const locked = (uid: string, t: Pick<TaskCtx, "id">) => sendRule(uid, t.id) !== "free";
/** Mọi thao tác bấm, gõ trên trang của việc này đều sẽ bị giữ: chưa có trang nào được cho phép. */
export const noActs = (uid: string, t: Pick<TaskCtx, "id">) => locked(uid, t) && !actSites(uid, t.id).length;
/** Lượt đang chạy là của một việc bị khóa gửi: nơi chạy trang do model viết (rendercache.ts) chặn trang gửi dữ liệu. */
export function lockedRun(): boolean {
  const t = taskOfRun(currentRun());
  return !!t && locked(t.owner, { id: t.task });
}

const DUP = new Map<Proposal["status"], string>([
  ["pending", "đang chờ người dùng bấm Gửi"], ["running", "Synchro đang gửi"],
  ["done", "người dùng đã duyệt và đã làm xong, không làm lại"], ["rejected", "người dùng đã bỏ, không gửi"],
  ["failed", "người dùng đã duyệt nhưng công cụ báo lỗi, họ đang xem lại"],
  ["unsure", "đã duyệt nhưng chưa rõ đã gửi chưa, người dùng đang xem lại"],
]);
const HELD = "Chưa gửi. Synchro đã giữ nguyên lời gọi này và đưa vào mục Cần duyệt của Autopilot; người dùng bấm Gửi "
  + "thì Synchro chạy đúng lời gọi này. Không gọi lại, không tìm cách khác; làm tiếp phần còn lại và ghi rõ trong kết "
  + "quả là đang chờ duyệt.";
/** Đưa một lời gọi vào Cần duyệt; trả lời cho model. */
export function hold(uid: string, t: Pick<TaskCtx, "id">, call: HeldCall): string {
  const input = JSON.stringify(call.input), via = call.via ?? "conn";
  // Đẩy code hai lần ở hai điểm khác nhau là hai việc khác nhau dù tham số giống hệt.
  const key = `tool:${call.tool}:${digest(`${via}:${call.device ?? ""}:${call.head ?? ""}:${input}`)}`;
  try {
    const r = propose(uid, { task: t.id, run: currentRun(), kind: "tool", key, title: sendTitle(sendParts(call)),
      summary: input.length > 1500 ? `${input.slice(0, 1500)}…` : input, payload: { ...call } });
    return r.dup ? `Chưa gửi lần nữa: đúng lời gọi này đã có trong Cần duyệt của Autopilot (${DUP.get(r.dup.status)}).`
      : HELD;
  } catch (e) {
    if (e instanceof TaskError) return `Chưa gửi. ${e.message}`;
    // Không ghi được mục chờ duyệt thì vẫn không được chạy: thà thiếu một thư còn hơn gửi khi chưa ai đồng ý.
    console.error("[sendlock] không ghi được lời gọi bị giữ:", e);
    return "Chưa gửi, và Synchro cũng chưa ghi được vào mục Cần duyệt. Ghi rõ điều này trong kết quả.";
  }
}

// ---------------------------------------------------------------- trình duyệt
// Bấm một nút trên trang có thể là gửi, đăng, mua; nhìn từ ngoài không phân biệt chắc được, nên mọi thao tác bấm, gõ,
// chọn, kéo, tải lên và chạy script đều chờ người dùng cho phép theo từng trang.
const LOOK = new Set([
  "read", "text", "find", "screenshot", "scroll", "hover", "wait", "console", "downloads", "navigate", "tabs", "dialog",
]);
const opens = (url: unknown) => typeof url !== "string" || !url.trim() || !/^\s*[a-z][a-z0-9+.-]*:/i.test(url)
  || /^\s*(https?:|about:blank\s*$)/i.test(url) || /^\s*(localhost|[\w-]+(\.[\w-]+)+):\d+(\/|\s*$)/i.test(url);
const looks = (action: string, a: R) =>
  LOOK.has(action) && opens(a.url) && !(action === "dialog" && a.accept !== false);
const stepsOf = (name: string, input: R): { action: string; a: R }[] => {
  if (name !== "browser_batch") return [{ action: name.slice("browser_".length), a: input }];
  return Array.isArray(input.actions) ? input.actions.map((x) => {
    const a = (x && typeof x === "object" ? x : {}) as R;
    return { action: String(a.action ?? "?"), a };
  }) : [{ action: "?", a: {} }];
};
/** Lời gọi chỉ xem trang (mở trang, đọc, cuộn, chụp). */
export const onlyLooks = (name: string, input: R) => stepsOf(name, input).every((s) => looks(s.action, s.a));
const SPLIT = "Việc này chưa được tự gửi: mỗi lần chỉ bấm hoặc gõ trên trang đang mở. Mở trang bằng một lời gọi riêng, "
  + "rồi gõ các ô và bấm một lần ở lời gọi sau; bấm xong xem trang rồi mới bấm tiếp.";
/** Thao tác không thể đưa trang đi nơi khác: xem, chọn giá trị, gõ chữ mà không gửi. */
const stays = (action: string, a: R) => looks(action, a) || action === "select"
  || (action === "type" && !a.submit && !/[\r\n]/.test(String(a.text ?? "")));
/** Trang của chính Synchro (APP_URL). Không đọc được địa chỉ thì coi như không phải: vẫn phải xin phép theo trang. */
function isOwn(url: string): boolean {
  const at = (u: string) => new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(u) ? u : `https://${u}`).host.replace(/^www\./, "");
  try { return at(url.trim()) === at(process.env.APP_URL || "https://synchro.net.nz"); } catch { return false; }
}
/** null: được làm. Chuỗi: lời đáp cho model. at: địa chỉ trang đang mở, hỏi thẳng trình duyệt vì trang có thể đã tự
 *  chuyển sang nơi khác sau lần bấm trước. */
export async function holdBrowser(uid: string, t: Pick<TaskCtx, "id">, name: string, input: R,
  at: () => Promise<string | undefined>): Promise<string | null> {
  if (!locked(uid, t) || onlyLooks(name, input)) return null;
  const hostOf = (url: unknown) => siteOf("browser_navigate", { url }, null);
  const steps = stepsOf(name, input), first = steps.findIndex((s) => !looks(s.action, s.a));
  // Trang mà lần bấm đầu tiên rơi vào: trang đang mở, hay trang mà loạt thao tác mở ra ngay trước đó.
  const moves = steps.slice(0, first).filter((s) => s.action === "navigate" || s.action === "tabs");
  const url = moves.length ? String(moves.at(-1)!.a.url ?? "") : await at() ?? "";
  const host = url ? hostOf(url) : null;
  if (moves.length && !host) return SPLIT;
  if (!host || host === "about") return "Chưa mở trang nào nên chưa bấm hay gõ được.";
  // Trong chính Synchro thì bấm được nút Gửi của Cần duyệt và công tắc Tự gửi: không ai cho phép thay người dùng được.
  if (isOwn(url)) return "Việc chạy nền không bấm hay gõ được trong Synchro. Chỉ mở và đọc trang.";
  if (actSites(uid, t.id).includes(host)) {
    // Chỉ làm trên đúng trang vừa hỏi: địa chỉ mở ra có thể tự chuyển sang nơi khác, và một lần bấm có thể rời trang,
    // nên sau đó không bấm tiếp trong cùng loạt.
    const acts = steps.flatMap((s, k) => (looks(s.action, s.a) ? [] : [k]));
    const gone = steps.findIndex((s) => s.action === "navigate" || s.action === "tabs" || !stays(s.action, s.a));
    return gone >= 0 && acts.some((k) => k > gone) ? SPLIT : null;
  }
  let was: Proposal | undefined;
  try {
    was = propose(uid, { task: t.id, run: currentRun(), kind: "site", key: actSiteKey(t.id, host), title: host,
      summary: `Bấm và gõ trên ${host}`, payload: { host, url: url || host, act: true } }).dup;
  } catch (e) {
    console.warn("[sendlock] chưa gửi được yêu cầu bấm trên trang:", (e as Error).message);
  }
  if (was?.status === "rejected") {
    return `Người dùng không cho việc này bấm và gõ trên ${host}. Chỉ mở và đọc trang; ghi rõ phần chưa làm được.`;
  }
  return `Chưa làm. Việc này chưa được tự gửi, mà bấm hay gõ trên trang có thể là gửi đi, nên phải chờ người dùng cho `
    + `phép trên ${host} (đã đưa vào mục Cần duyệt của Autopilot, dùng được từ lần chạy sau). Lần này chỉ mở và đọc `
    + "trang, hoặc dùng công cụ connector; ghi rõ phần chưa làm được.";
}

// ---------------------------------------------------------------- máy Mac của người dùng
// Danh sách đóng: chỉ những công cụ có sẵn chắc chắn không gửi gì. Lệnh shell, điều khiển màn hình, AppleScript, máy
// chủ MCP cục bộ và công cụ thêm sau này đều phải chờ duyệt.
const DESK_OK = new Set([
  "fs_list", "fs_read", "fs_search", "fs_write", "fs_edit", "fs_move", "fs_delete", "fs_convert", "shell_read",
  "shell_tabs", "shell_hosts", "shell_kill", "localmcp_find", "mac_spotlight", "mac_photos", "mac_music", "mac_notes",
  "mac_reminders", "clipboard", "notify_user", "sim_devices", "sim_log", "sim_screenshot", "xcode_info",
]);
const DESK_ACT: Record<string, Set<string>> = {
  mac_calendar: new Set(["calendars", "events"]), mac_mail: new Set(["recent", "search", "read", "draft"]),
  mac_browser: new Set(["tabs", "current"]), mac_finder: new Set(["reveal", "tags", "set_tags"]),
};
export const deskSafe = (name: string, input: R) =>
  DESK_OK.has(name) || !!DESK_ACT[name]?.has(String(input.action ?? ""));

// ---------------------------------------------------------------- Levitate chạy nền
// Danh sách đóng như ở máy Mac: công cụ thêm sau này mà chưa ai xét thì không dùng được khi bị khóa.
const CODE_OK = new Set([
  "update_plan", "read_file", "write_file", "edit_file", "list_files", "grep", "open_pane", "load_skill",
  "read_skill_file", "search_skills", "run_skill_script", "autopilot_propose",
  // Hỏi lại: câu hỏi chỉ hiện trong Synchro; việc chạy nền được trả lời ngay là tự chọn.
  "ask_user",
  // Tệp của dự án Synchro: chỉ đọc bản đã lưu ở máy chủ này.
  "read_project_file",
  // Brain: hai công cụ chỉ đọc ghi chú của chính người dùng.
  "brain_search", "brain_read",
  // Tìm web bằng khóa API: câu tìm chỉ tới hãng của model đang trả lời, nơi đã nhận cả lượt này; kết quả chỉ để đọc.
  "web_search",
]);
// Cố ý không có ở trên:
// - brain_write: ghi ra ngoài dự án, vào bộ nhớ dùng chung cho mọi cuộc trò chuyện.
// - công cụ máy Mac: việc chạy nền không có máy Mac; danh sách riêng của nó là DESK_OK.
// - công cụ connector (kể cả tìm và gọi gián tiếp): đi qua holdConn, xét theo thao tác thật bên trong.
// - đưa lên web, chia sẻ phiên, xem cơ sở dữ liệu: không phải công cụ của model, chỉ người dùng bấm được.

/** Chốt connector của lượt Levitate chạy nền. agentconnect.ts gọi ngay trước khi chạy, khi đã tra ra công cụ thật và
 *  loại của nó (outKind). outside: việc ghi trong phiên đã đọc nội dung bên ngoài. null: được chạy. */
export type ConnLock = (call: HeldCall, w: { perm: string; kind: "read" | "draft" | "send"; outside: boolean }) =>
  string | null;
// Gửi thì giữ cả khi công cụ đặt "Luôn cho phép", và cả ở việc có từ trước: Levitate chạy nền trước đây không có
// connector nên không có lựa chọn cũ nào phải giữ.
export const holdConn = (uid: string, t: Pick<TaskCtx, "id">): ConnLock => (call, w) =>
  (w.outside || (w.perm === "ask" && w.kind !== "draft") || (w.kind === "send" && locked(uid, t))
    ? hold(uid, t, call) : null);
/** Lệnh, đẩy code, mở pull request của việc chạy bằng Levitate. null: được làm. Lệnh trong workspace có mạng và chạy
 *  được chương trình bất kỳ, nên chỉ lệnh chắc chắn chỉ đọc được chạy ngay. Việc không bị khóa vẫn dừng ở đây khi chế
 *  độ quyền của Levitate bảo phải hỏi, như từ trước tới nay. */
async function holdCode(uid: string, t: Pick<TaskCtx, "id">, sid: string, perm: Perm, name: string, input: R):
Promise<string | null> {
  const git = name === "git_push" || name === "create_pull_request", lock = sendRule(uid, t.id) === "lock";
  if (!git && name !== "bash") {
    // Chế độ quyền chốt từ đầu lượt, còn quyền gửi có thể vừa bị tắt giữa chừng: khóa thì xét như khi không có Auto.
    const asks = needAsk({ ...perm, mode: "edits" }, name, input);
    return !lock || (CODE_OK.has(name) && (!asks || !!needAsk(perm, name, input))) ? null
      : `Chưa làm. Việc này chưa được tự gửi nên không dùng được ${name} ở đây. Làm phần còn lại và ghi rõ phần thiếu.`;
  }
  if (!lock && !needAsk(perm, name, input)) return null;
  if (name === "bash") {
    const command = String(input.command ?? "");
    if (!command.trim() || readOnlyCmd(command)) return null;
    // Tên mục lấy từ chính lệnh, không lấy lời mô tả của model: lời đó có thể nói khác việc lệnh làm.
    return hold(uid, t, { via: "bash", tool: "bash", connector: "Levitate", act: "Chạy lệnh", sid,
      input: { command, ...(typeof input.timeout === "number" ? { timeout: input.timeout } : {}) } });
  }
  const p = await gitPoint(uid, sdir(sid));
  if (!p) return "Workspace của việc này chưa có commit nào để đẩy.";
  const s = (k: string) => (typeof input[k] === "string" && input[k] ? { [k]: input[k] } : {});
  const opens = name === "create_pull_request" || getPrefs(uid).autoPr;
  return hold(uid, t, { via: "git", tool: name, connector: "GitHub", sid, ...p,
    act: opens ? "Đẩy code và mở pull request" : "Đẩy code",
    input: name === "git_push" ? {} : { ...s("title"), ...s("body"), ...s("base") } });
}
/** Chốt của mọi công cụ trong một lượt Levitate chạy nền. */
export const holdAgent = (uid: string, t: Pick<TaskCtx, "id">, sid: string, perm: Perm): SendLock =>
  (name, input, at) => (isBrowserTool(name) ? holdBrowser(uid, t, name, input, at)
    : holdCode(uid, t, sid, perm, name, input));
