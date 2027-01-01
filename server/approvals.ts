// Hỏi người dùng trước khi Synchro làm một việc (chế độ quyền của Synchro Code, trang web chưa được phép).
// Lượt đang chạy (agent của Code, hay lượt chat chạy nền) dừng ở đây chờ câu trả lời gửi qua /api/approve; người dùng bấm Dừng thì thôi chờ.
import "server-only";
import crypto from "node:crypto";
import { allowSite, getPrefs, siteHost, siteIn, type PermMode } from "./codestore";
import { cmdKey, readOnlyCmd } from "./readcmd";

// Kiểu dùng chung với phía bên kia: shared/types/agent.ts.
import type { AskKind, Ask, AskA } from "../shared/types/agent";
export type { AskKind, Ask } from "../shared/types/agent";
// chat: "Cho phép trong đoạn chat này" (công cụ connector). input: tham số người dùng đã sửa trên thẻ duyệt (chỉ dùng cho đúng lời gọi đang chờ).
// answers, sid: trả lời câu hỏi chọn phương án (server/agentask.ts) và phiên đang mở thẻ đó.
export type Answer = {
  ok: boolean; always?: boolean; chat?: boolean; note?: string; input?: Record<string, unknown>; answers?: AskA[];
  sid?: string;
};

// check: kiểm tra câu trả lời trước khi nhận (tham số đã sửa sai schema): trả câu lỗi thì câu hỏi vẫn chờ, người dùng sửa lại.
// sid: câu hỏi chọn phương án của phiên đó. Trả lời gửi từ phiên khác không được nhận.
type Wait = { uid: string; done: (a: Answer) => void; check?: (a: Answer) => string | null; sid?: string };
const g = globalThis as unknown as { __synchroAsks?: Map<string, Wait> };
const waits = (g.__synchroAsks ??= new Map());

/** Chờ người dùng trả lời câu hỏi id (hoặc tới khi lượt bị dừng: coi như từ chối). */
export function waitAnswer(uid: string, id: string, signal?: AbortSignal, check?: (a: Answer) => string | null,
  sid?: string): Promise<Answer> {
  return new Promise((ok) => {
    const done = (a: Answer) => { waits.delete(id); signal?.removeEventListener("abort", stop); ok(a); };
    const stop = () => done({ ok: false, note: "Người dùng đã dừng." });
    if (signal?.aborted) return stop();
    signal?.addEventListener("abort", stop);
    waits.set(id, { uid, done, check, sid });
  });
}
// Tham số sửa tay: đối tượng JSON, tối đa 100 KB.
const MAX_INPUT = 100_000;
/** Câu trả lời từ giao diện. false: không có câu hỏi đang chờ (đã trả lời ở thiết bị khác, hay lượt đã dừng).
 *  Chuỗi: câu trả lời không nhận được (tham số đã sửa không hợp lệ), câu hỏi vẫn chờ. */
export function answer(uid: string, id: string, a: Answer): boolean | string {
  const w = waits.get(id);
  if (!w || w.uid !== uid || (w.sid !== undefined && w.sid !== a.sid)) return false;
  if (a.answers !== undefined && w.sid === undefined) return "Câu hỏi này chỉ nhận cho phép hoặc từ chối.";
  let input: Record<string, unknown> | undefined;
  if (a.ok && a.input !== undefined) {
    if (!a.input || typeof a.input !== "object" || Array.isArray(a.input)) return "Tham số phải là một đối tượng JSON ({ … }).";
    if (JSON.stringify(a.input).length > MAX_INPUT) return "Tham số quá dài (tối đa 100 KB).";
    if (!w.check) return "Câu hỏi này không cho sửa tham số.";
    input = a.input;
  }
  const ans: Answer = { ok: !!a.ok, always: !!a.always, chat: !!a.chat, note: String(a.note ?? "").slice(0, 2000), ...(input ? { input } : {}),
    ...(a.ok && a.answers ? { answers: a.answers } : {}) };
  const bad = input || (w.sid !== undefined && a.ok) ? w.check!(ans) : null;
  if (bad) return bad;
  w.done(ans);
  return true;
}

// ------------------------------------------------------------------ chế độ quyền của Synchro Code
export type Perm = { mode: PermMode; allow: string[] };
const LEVEL: Record<PermMode, number> = { ask: 0, edits: 1, auto: 2, full: 3 };
// Quyền của các lượt đang chạy (`uid:sid`): chính đối tượng mà chốt chặn của lượt đọc trước mỗi công cụ.
const gp = globalThis as unknown as { __synchroLivePerms?: Map<string, Perm> };
export const livePerms = (gp.__synchroLivePerms ??= new Map<string, Perm>());
/** Người dùng đổi quyền khi lượt đang chạy: áp ngay phần chặt hơn (chế độ thấp hơn, khóa "luôn cho phép" đã bỏ). Phần
 *  nới ra chờ lượt sau, vì lượt có thể đã tự hạ quyền do đọc chữ từ trang web. false: lượt không ở đây. */
export function tightenPerm(key: string, p: Perm): boolean {
  const cur = livePerms.get(key);
  if (!cur) return false;
  if (LEVEL[p.mode] < LEVEL[cur.mode]) cur.mode = p.mode;
  cur.allow = cur.allow.filter((k) => p.allow.includes(k));
  return true;
}
// Tệp trong .git (và tệp .git của worktree) chỉ định được chương trình cho git chạy: ghi vào đó rồi gọi "git status",
// lệnh không cần hỏi, là chạy được lệnh bất kỳ. Tệp HEAD cũng vậy: có nó thì git coi chính thư mục đó là một kho.
// "HEAD/." và "HEAD/" vẫn là tệp HEAD. Liên kết trỏ vào những chỗ này do workspace/fsop.js từ chối lúc ghi.
const GIT_PATH = /(^|[\\/])\s*(\.git\s*([\\/]|$)|HEAD[\s\\/.]*$)/i;
/** Việc này có cần hỏi ở chế độ hiện tại không (null: làm luôn). */
export function needAsk(perm: Perm, name: string, input: Record<string, unknown>): Omit<Ask, "id"> | null {
  if (perm.mode === "auto" || perm.mode === "full") return null;
  if (name === "write_file" || name === "edit_file") {
    const p = String(input.path ?? ""), git = GIT_PATH.test(p), key = git ? `edit:${p}` : "edit";
    if (perm.allow.includes(key) || (perm.mode === "edits" && !git)) return null;
    return { kind: "edit", tool: name, key, ...(git ? { once: true } : {}),
      title: name === "write_file" ? `Ghi tệp ${p}` : `Sửa tệp ${p}`,
      detail: name === "write_file" ? String(input.content ?? "").slice(0, 4000) : `- ${String(input.old_str ?? "").slice(0, 1800)}\n+ ${String(input.new_str ?? "").slice(0, 1800)}` };
  }
  if (name === "git_push" || name === "create_pull_request") {
    if (perm.allow.includes("push")) return null;
    return { kind: "bash", tool: name, key: "push", title: name === "git_push" ? "Đẩy code lên GitHub" : "Mở pull request trên GitHub",
      detail: name === "git_push" ? "git push -u origin HEAD" : String(input.title ?? "").slice(0, 300) };
  }
  if (name === "bash" || name === "run_skill_script") {
    const cmd = name === "bash" ? String(input.command ?? "") : `${String(input.skill ?? input.name ?? "")} ${String(input.script ?? input.path ?? "")}`.trim();
    if (name === "bash" && readOnlyCmd(cmd)) return null;
    // Mỗi script một khóa: cho phép một script không phải là cho phép mọi script của mọi skill.
    const key = name === "bash" ? cmdKey(cmd) : `script:${cmd}`;
    if (perm.allow.includes(key)) return null;
    const why = typeof input.description === "string" && input.description.trim() ? input.description.trim() : "";
    return { kind: "bash", tool: name, key, title: why || (name === "bash" ? "Chạy lệnh" : "Chạy script của skill"), detail: cmd.slice(0, 4000) };
  }
  return null;
}

// ------------------------------------------------------------------ trang web được phép (công cụ trình duyệt)
const LOCAL = /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\])$/;
/** Trang chạy ngay trong workspace hay trên máy (server dev): không phải nội dung bên ngoài. */
export const localPage = (url: string) => {
  try { const u = new URL(url); return !/^https?:$/.test(u.protocol) || LOCAL.test(u.hostname); } catch { return true; }
};
/** Trang của lời gọi công cụ trình duyệt: url khi mở trang mới, không thì trang đang mở. */
export function siteOf(name: string, input: Record<string, unknown>, current: string | null) {
  const url = name === "browser_navigate" ? String(input.url ?? "")
    : name === "browser_tabs" && typeof input.url === "string" ? input.url
    : name === "browser_batch" && Array.isArray(input.actions) ? String((input.actions as { action?: string; url?: string }[]).find((a) => a?.action === "navigate" && a.url)?.url ?? "")
    : "";
  if (url && !/^(back|forward|reload)$/i.test(url)) {
    try { return siteHost(new URL(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`).hostname); } catch { return siteHost(url); }
  }
  return current;
}
export type SiteGate = { uid: string; current: string | null; once: Set<string> };
/** Trang h dùng được không: "ok" | "blocked" | "ask". */
export function siteRule(uid: string, h: string | null, once: Set<string>): "ok" | "blocked" | "ask" {
  if (!h || LOCAL.test(h) || h.startsWith("data:") || h === "about") return "ok";
  const p = getPrefs(uid);
  if (siteIn(h, p.blocked)) return "blocked";
  if (!p.siteAsk || siteIn(h, p.sites) || once.has(h)) return "ok";
  return "ask";
}
/** Lưu câu trả lời "Luôn cho phép trang này". */
export const rememberSite = allowSite;

export const newAskId = () => crypto.randomUUID();
