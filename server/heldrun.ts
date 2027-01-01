// Chạy một lời gọi mà khóa gửi của Autopilot đã giữ (sendlock.ts), sau khi người dùng bấm Gửi. Không có model nào ở
// đây: tham số lấy từ mục đã duyệt (hay bản người dùng vừa sửa), gọi đúng một lần, không tự gọi lại.
import "server-only";
import { AuthError, permsOf, type UserRow } from "./authstore";
import { capsState } from "./caps";
import { connPolicy } from "../shared/catalog";
import { coerceArgs, validateArgs } from "../shared/connschema";
import { sendParts, sendTitle, type HeldCall } from "../shared/sendcard";
import { runWorkspaceTool } from "./agentcore";
import { runApprovedCode } from "./chat/tools";
import { gitOp, gitPoint } from "./codegit";
import { ConnectorSession } from "./connectors";
import { desktopTurn, runDesktopTool } from "./desktop/turn";
import { TaskError } from "./tasks";
import { sdir } from "./workspace";

type R = Record<string, unknown>;
/** done: đã làm. failed: chắc chắn chưa làm. unsure: không rõ, hay làm dở. pending: nội dung vừa đổi, phải xem lại. */
export type HeldResult = { status: "done" | "failed" | "unsure" | "pending"; text: string; call?: HeldCall };

const isObj = (x: unknown): x is R => !!x && typeof x === "object" && !Array.isArray(x);
const kind = (v: unknown) => (Array.isArray(v) ? "array" : v === null ? "null" : typeof v);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const MAX_INPUT = 100_000;
const AS_IS =
  "Chỉ sửa được nội dung gửi, không đổi được công cụ hay tài khoản. Muốn khác thì bấm Bỏ rồi giao lại việc.";

/** Tham số người dùng vừa sửa. Sửa nội dung thì được, đổi sang thao tác hay ứng dụng khác thì không: thứ được duyệt là
 *  thao tác đang hiện trên màn hình. */
function edited(call: HeldCall, x: unknown): R {
  if (!isObj(x)) throw new TaskError("Nội dung đã sửa không đọc được. Tải lại trang rồi sửa lại.");
  if (JSON.stringify(x).length > MAX_INPUT) throw new TaskError("Nội dung quá dài (tối đa 100.000 ký tự).");
  if (call.via) {
    // Lệnh, code, công cụ máy Mac: chỉ sửa giá trị của những ô đang có.
    for (const k of Object.keys(x)) {
      if (!(k in call.input) || kind(x[k]) !== kind(call.input[k])) throw new TaskError(AS_IS);
    }
    return { ...call.input, ...x };
  }
  const was = call.input.tools, now = x.tools;
  if (Array.isArray(was)) {
    const fixed = (t: unknown) => (isObj(t) ? Object.entries(t).filter(([k]) => k !== "arguments").sort() : t);
    if (!Array.isArray(now) || now.length !== was.length || was.some((t, i) => !same(fixed(t), fixed(now[i])))) {
      throw new TaskError(AS_IS);
    }
  }
  for (const k of ["app", "action"]) if (k in call.input && !same(call.input[k], x[k])) throw new TaskError(AS_IS);
  return x;
}

/** Kiểm mọi thứ kiểm được trước khi giành mục này: lỗi ở đây thì mục vẫn nguyên, chưa có gì chạy. */
export function prepareHeld(user: UserRow, call: HeldCall, edit: unknown): HeldCall {
  const input = edit === undefined ? call.input : edited(call, edit);
  if (!call.via) {
    const sess = new ConnectorSession(user.id, { pol: connPolicy(permsOf(user)) });
    try {
      const ct = sess.get(call.tool);
      if (!ct) throw new TaskError("Công cụ này không còn (connector đã gỡ hoặc tắt).", 410);
      if (sess.perm(call.tool, input) === "block") {
        throw new TaskError("Bạn đã chặn công cụ này trong Connectors.", 403);
      }
      const schema = ct.tool.inputSchema ?? {};
      const bad = edit === undefined ? [] : validateArgs(schema, coerceArgs(schema, input));
      if (bad.length) throw new TaskError(`Chưa gửi được: ${bad.slice(0, 5).join("; ")}`);
    } finally { void sess.close(); }
  }
  return edit === undefined || same(input, call.input) ? call : { ...call, input, edited: true };
}

// Composio gộp nhiều thao tác vào một lời gọi và báo từng cái: cái được cái không thì gửi lại cả gói là gửi hai lần.
const FLAG = /\\?"success(?:ful)?\\?"\s*:\s*(true|false)/g;
function multi(text: string): "done" | "failed" | "unsure" {
  const flags = [...text.matchAll(FLAG)].map((m) => m[1]);
  return !flags.includes("false") ? "done" : flags.includes("true") ? "unsure" : "failed";
}
// Ngắn hơn mốc coi là bị ngắt của recoverProposals: quá mốc đó mục hiện nút gửi lại, không được để lời gọi cũ còn chạy.
const CONN_MS = 10 * 60_000;
async function runConn(user: UserRow, call: HeldCall): Promise<HeldResult> {
  const sess = new ConnectorSession(user.id, { pol: connPolicy(permsOf(user)) });
  try {
    const r = await sess.call(call.tool, call.input, undefined, CONN_MS, true);
    const status = r.unsure ? "unsure" : r.is_error ? "failed"
      : sess.get(call.tool)?.composio ? multi(r.content) : "done";
    return { status, text: r.content };
  } finally { await sess.close(); }
}

const POINT = "Code đã thay đổi từ lúc bạn xem. Dưới đây là bản mới nhất, xem lại rồi bấm Đẩy code.";
async function runGit(user: UserRow, call: HeldCall): Promise<HeldResult> {
  const sid = call.sid ?? "", d = sdir(sid), at = await gitPoint(user.id, d);
  if (!at) return { status: "failed", text: "Workspace của việc này không còn commit nào để đẩy." };
  if (at.head !== call.head || at.branch !== call.branch || at.repo !== call.repo) {
    return { status: "pending", text: POINT, call: { ...call, ...at } };
  }
  try {
    const push = call.tool === "git_push";
    const r = await gitOp(user, d, { ...call.input, action: push ? "push" : "pr", sid }) as
      { branch?: string; repo?: string | null; pr?: { url: string; number: number } };
    return { status: "done", text: [push && `Đã đẩy nhánh ${r.branch ?? at.branch}${r.repo ? ` lên ${r.repo}` : ""}.`,
      r.pr && `Pull request #${r.pr.number}: ${r.pr.url}`].filter(Boolean).join("\n") };
  } catch (e) {
    // Đẩy lại đúng commit đó hay mở lại đúng pull request đó không tạo ra bản thứ hai, nên lỗi ở đây thử lại được.
    if (e instanceof AuthError) return { status: "failed", text: e.message };
    throw e;
  }
}

// Máy Mac trả lời là không làm. Mã khác (hết giờ, mất liên lạc) thì có thể lệnh đã tới máy.
const DESK_NO = /^\[(paused|locked|denied|blocked|bad_input|not_found|too_large|wrong_account|bad_mac|expired|busy)\]/;
async function runDesk(user: UserRow, call: HeldCall): Promise<HeldResult> {
  // Người dùng bấm Gửi từ web hay điện thoại: máy Mac xử lý như lượt từ thiết bị khác, việc nguy hiểm vẫn hỏi trên máy.
  const d = await desktopTurn(user, { desktop: { device: call.device } }, call.conv, "remote");
  if (!d || !d.names.has(call.tool)) {
    return { status: "failed", text: "Máy Mac chưa kết nối với Synchro. Mở Synchro Desktop trên máy đó rồi gửi lại." };
  }
  const r = await runDesktopTool(d, call.conv ?? null, call.tool, call.input, { taint: true, budgetMs: 10 * 60_000 });
  return { status: !r.is_error ? "done" : DESK_NO.test(r.content) ? "failed" : "unsure", text: r.content };
}

const HALF = "Đã chạy nhưng báo lỗi, một phần có thể đã được gửi. Xem kết quả dưới đây trước khi gửi lại.";
async function runScript(user: UserRow, call: HeldCall): Promise<HeldResult> {
  const caps = capsState(user).caps;
  const r = call.via === "code" ? await runApprovedCode(user.id, call.input, caps)
    : await runWorkspaceTool(user.id, sdir(call.sid), "bash", call.input);
  return { status: r.is_error ? "unsure" : "done", text: r.is_error ? `${HALF}\n\n${r.content}` : r.content };
}

export async function runHeld(user: UserRow, call: HeldCall): Promise<HeldResult> {
  return call.via === "git" ? runGit(user, call) : call.via === "desk" ? runDesk(user, call)
    : call.via ? runScript(user, call) : runConn(user, call);
}
export const heldTitle = (call: HeldCall) => sendTitle(sendParts(call));
