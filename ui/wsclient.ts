"use client";
// Gọi API workspace / GitHub / agent từ trình duyệt cho Synchro Code.
import { create } from "zustand";
import type { AgentEvent, PlanItem } from "../shared/types/agent";
import { readCodeStream } from "../shared/runstream";
import { postTurn } from "./turnretry";
import { desk, deskAfterTurn, deskSync, deskTurn } from "./desktop/bridge";
import { settleLower } from "./desktop/machine";

export type { AgentEvent, PlanItem };
export type WsStatus = { available: boolean; reason?: string; running?: boolean; idleMin?: number };
export type GitFile = { path: string; status: string; add: number; del: number };
export type GitState = { git: false } | { git: true; branch: string; remote: string; repo: string | null; ahead: number | null; files: GitFile[]; output?: string; pr?: { url: string; number: number; created?: boolean } };
// Pull request của phiên mà Synchro theo dõi (tự sửa CI / góp ý, tự lưu trữ khi xong).
export type PrInfo = { repo: string; number: number; url: string | null; branch: string | null; state: string; fixes: number; note: string | null; busy: boolean };
// missing: quyền OAuth còn thiếu để thấy mọi repo (kết nối từ trước khi Synchro xin read:org)
// -> mời kết nối lại một lần.
export type GhStatus = {
  configured: boolean; allowed: boolean; linked: boolean; login: string | null; repoScope: boolean;
  kind?: "oauth" | "app" | null; missing?: string[]; fixUrl?: string | null;
};
export type GhRepo = {
  full: string; owner?: string; private: boolean; branch: string; desc: string | null; pushed: string; url: string;
  push: boolean;
};
// Nhóm repo theo chủ. block: tổ chức đang chặn Synchro (oauth: chặn OAuth App, sso: SAML SSO, app: chưa cài app),
// fixUrl là trang GitHub để gỡ chặn.
export type GhGroup = {
  owner: string; type: "user" | "org"; count: number; block?: "oauth" | "sso" | "app"; fixUrl?: string;
};
// truncated: danh sách chưa đủ (tài khoản quá nhiều repo, hay GitHub ngắt giữa chừng khi đọc các trang sau).
// kind / fixUrl: loại ứng dụng GitHub và trang cấp quyền cho tổ chức (lối dự phòng cuối danh sách).
export type GhRepoPage = {
  repos: GhRepo[]; groups: GhGroup[]; total: number; page: number; more: boolean; missing?: string[];
  truncated?: boolean; kind?: "oauth" | "app"; fixUrl?: string;
};
// Lỗi kèm cách sửa từ máy chủ: fix = nút mở trang GitHub (cấp quyền tổ chức…), reconnect = kết nối lại GitHub.
export type GhFix = { url: string; org: string; block: "oauth" | "sso" | "app" };

/** Bản đang có trên máy chủ khi lưu một tệp đã đổi từ lúc mở (409). gone: tệp vừa bị xóa. */
export type FileNow = { hash: string; content?: string; binary?: boolean; truncated?: boolean; gone?: boolean };
export type WsExtra = {
  fix?: GhFix; reconnect?: boolean;
  conflict?: FileNow;
  /** Số tệp chưa commit khi tạo pull request. */
  dirty?: number;
  /** Vì sao không có bản chụp của lượt: quá lớn để chụp, hay đã quá cũ. */
  snap?: "big" | "none";
};
export class WsError extends Error {
  constructor(m: string, public status: number, public extra: WsExtra = {}) { super(m); }
}
/** Máy chủ từ chối lượt mới vì phiên đã có lượt đang chạy: nối vào lượt đó, không phải lỗi. */
export const alreadyRunning = (e: unknown) =>
  e instanceof WsError && e.status === 409 && !e.extra.conflict && !e.extra.dirty;
/** Đọc JSON của API workspace / GitHub; lỗi thành WsError (kèm cách sửa nếu máy chủ gửi). */
export async function json<T>(r: Response): Promise<T> {
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const { error, conflict, ...e } = j as { error?: string; conflict?: true } & FileNow & Omit<WsExtra, "conflict">;
    throw new WsError(error || `Lỗi ${r.status}`, r.status, { fix: e.fix, reconnect: e.reconnect, snap: e.snap,
      dirty: e.dirty,
      ...(conflict ? { conflict: e } : {}) });
  }
  return j as T;
}
/** Phiên làm trên thư mục của máy Mac này (chỉ trong Synchro Desktop): khóa quyền thư mục, hoặc null. */
async function macKey(sid: unknown): Promise<string | null> {
  const chat = `code-${String(sid)}`;
  const list = await desk()?.folders(chat).catch((e: unknown) => {
    console.warn("[desk] thư mục của phiên:", e);
    return [];
  });
  return list?.length ? chat : null;
}
/** sid: phiên trên thư mục của máy thì chạy được cả khi workspace đám mây đang tắt. */
export const wsStatus = async (sid?: number): Promise<WsStatus> =>
  (sid !== undefined && (await macKey(sid)) ? { available: true }
    : json<WsStatus>(await fetch("/api/ws", { cache: "no-store" })));
export const wsOp = <T = Record<string, unknown>>(op: string, sid: number | null, body: Record<string, unknown> = {}) =>
  fetch("/api/ws", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op, sid: sid === null ? undefined : String(sid), ...body }) }).then((r) => json<T>(r));
export const gitOp = (sid: number, action: string, body: Record<string, unknown> = {}) => wsOp<GitState>("git", sid, { action, ...body });
// Dòng của lượt agent: sự kiện (kèm số thứ tự s), mở đầu { t: "run" }, kết thúc { t: "end" }.
// fromStart: dòng này phát lại từ sự kiện đầu tiên. Nối lại sau khi mất mạng thì false: chỉ có sự kiện sau mốc đã nhận.
export type RunHead = { t: "run"; node: Record<string, unknown> | null; running: boolean; count: number; s?: undefined; fromStart?: boolean };
export type AgentLine = (AgentEvent & { s?: number }) | RunHead | { t: "end"; s?: number; stopped?: boolean };
// Luồng của lượt theo định dạng chung của RunService (SSE, server/runs/stream.ts); máy chủ bản trước (quay lui) trả NDJSON thì vẫn đọc được.
const STREAM = { accept: "text/event-stream" };
const readLines = (r: Response, on: (e: AgentLine) => void) => readCodeStream(r, (v) => on(v as AgentLine));
const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((ok) => { const t = setTimeout(ok, ms); signal.addEventListener("abort", () => { clearTimeout(t); ok(); }, { once: true }); });
// Nối lại lượt đang chạy ở máy chủ, tự thử lại khi mất mạng. false: máy chủ không còn lượt này (vừa khởi động lại) hoặc nối không được quá lâu.
async function follow(sid: string, on: (e: AgentLine) => void, signal: AbortSignal, st: { seq: number; ended: boolean }) {
  // 202: lượt đang chạy nốt ở bản cũ trong lúc deploy (thường ~30 giây, tối đa
  // ~5 phút khi bản cũ còn chờ việc Speech dài): chờ rồi hỏi lại, không tính là lỗi.
  let elsewhere = 0;
  for (let fails = 0; fails < 60 && !signal.aborted; ) {
    try {
      const r = await fetch(`/api/agent?sid=${encodeURIComponent(sid)}&after=${st.seq}`, { signal, cache: "no-store", headers: STREAM });
      if (r.status === 202) { if (++elsewhere > 160) return false; await sleep(2000, signal); continue; }
      if (r.status === 204 || r.status === 401) return false;
      if (r.ok && r.body) { fails = 0; await readLines(r, on); if (st.ended) return true; } else fails++;
    } catch { if (signal.aborted) return true; fails++; }
    await sleep(3000, signal);
  }
  return signal.aborted;
}
export const GONE = "Máy chủ vừa khởi động lại hoặc mất kết nối quá lâu nên không theo dõi tiếp được lượt này. Phần đã làm vẫn còn trong workspace.";

// Chạy agent: đọc luồng của lượt từ /api/agent. Lượt chạy ở máy chủ độc lập với kết nối: signal chỉ ngừng nghe, muốn dừng lượt thì gọi stopAgent.
const MAC_AWAY = "Synchro Desktop chưa nối được với máy chủ. Đợi vài giây rồi gửi lại.";
export async function streamAgent(body: Record<string, unknown>, on: (e: AgentLine) => void, signal: AbortSignal) {
  const st = { seq: 0, ended: false, started: false };
  const seen = (e: AgentLine) => { if (e.s) st.seq = e.s; if (e.t === "run") st.started = true; if (e.t === "end") st.ended = true; on(e); };
  // Phiên trên thư mục của máy: quét lại thư mục rồi gửi kèm máy nào, để máy chủ chạy lượt ở đúng máy đó.
  if (desk()) await settleLower(`code-${String(body.sid)}`);
  const mac = await macKey(body.sid);
  if (!mac && desk()) {
    // Chưa mở thư mục: mã nằm ở workspace đám mây, nhưng ứng dụng và màn hình của máy này vẫn dùng được nếu máy đang nối.
    const here = await deskTurn(`code-${String(body.sid)}`);
    if (here) body = { ...body, desktop: { ...here, free: true } };
  }
  if (mac) {
    await deskSync(mac);
    const desktop = await deskTurn(mac);
    if (!desktop) throw new WsError(MAC_AWAY, 503);
    body = { ...body, desktop };
  }
  try {
    const r = await postTurn("/api/agent", { method: "POST", headers: { "content-type": "application/json", ...STREAM }, body: JSON.stringify(body), signal });
    if (!r.ok || !r.body) { const j = await r.json().catch(() => ({})); throw new WsError((j as { error?: string }).error || `Lỗi ${r.status}`, r.status); }
    await readLines(r, seen);
  } catch (e) {
    if (signal.aborted || e instanceof WsError || !st.started) throw e;
  }
  if (!st.ended && !signal.aborted && !(await follow(String(body.sid), seen, signal, st))) on({ t: "error", error: GONE });
  if (mac) deskAfterTurn(mac);
}
/** Mở lại phiên: lượt của phiên còn ở máy chủ không. gone: máy chủ trả lời chắc chắn là không có lượt nào; null: chưa biết (mất mạng, hết phiên đăng nhập). */
// 202: lượt đang chạy nốt ở bản cũ trong lúc deploy: coi là đang chạy (hiện bận, nút Dừng), nối vào thì follow() chờ tới khi xong.
export async function agentRunInfo(sid: number | string): Promise<{ running: boolean; node: number | null; gone?: boolean; elsewhere?: boolean } | null> {
  try {
    const r = await fetch(`/api/agent?sid=${sid}&json=1`, { cache: "no-store" });
    if (r.status === 204) return { running: false, node: null, gone: true };
    if (r.status === 202) { const j = (await r.json().catch(() => ({}))) as { node?: number | null }; return { running: true, node: j.node ?? null, elsewhere: true }; }
    return r.status === 200 ? await r.json() : null;
  } catch { return null; }
}
/** Nối vào lượt đang có của phiên từ đầu: nhận lại mọi sự kiện rồi theo dõi tiếp. */
export async function attachAgent(sid: number | string, on: (e: AgentLine) => void, signal: AbortSignal) {
  const st = { seq: 0, ended: false };
  const seen = (e: AgentLine) => { if (e.s) st.seq = e.s; if (e.t === "end") st.ended = true; on(e.t === "run" ? { ...e, fromStart: st.seq === 0 } : e); };
  if (!(await follow(String(sid), seen, signal, st))) on({ t: "error", error: GONE });
}
/** Nút Dừng. */
export const stopAgent = (sid: number | string) => fetch(`/api/agent?sid=${sid}`, { method: "DELETE" }).catch(() => {});
/** Rời phiên khi lượt còn chạy: báo khi lượt xong để danh sách phiên thôi hiện đang chạy (cả khi tắt đồng bộ). */
export function watchAgentEnd(sid: number | string, done: () => void) {
  const t = setInterval(() => { void agentRunInfo(sid).then((j) => { if (!j?.running) { clearInterval(t); done(); } }); }, 5000);
}

// Trạng thái dùng chung giữa khung chat, các pane và session rail.
export type PaneKind = "terminal" | "browser" | "files" | "block";
type CodeUi = {
  status: WsStatus | null;
  setStatus: (s: WsStatus | null) => void;
  git: Record<number, GitState | undefined>;
  // Số lần git của phiên đã được ghi: lần đọc trạng thái (readGit) bắt đầu trước một lần ghi thì kết quả của nó đã cũ.
  gitRev: Record<number, number>;
  setGit: (sid: number, g: GitState | undefined) => void;
  openFile: { path: string; diff?: boolean; n: number } | null;
  showFile: (path: string, diff?: boolean) => void;
  /** Đưa một tệp / thư mục ra trước trong cây thư mục (không mở nội dung). */
  treeAt: { sid: number; path: string; n: number } | null;
  showInTree: (sid: number, path: string) => void;
  termTab: { tab: "log" | "term"; n: number } | null;
  showTerm: (tab: "log" | "term") => void;
};
export const useCodeUi = create<CodeUi>((set) => ({
  status: null,
  setStatus: (status) => set({ status }),
  git: {},
  gitRev: {},
  setGit: (sid, g) => set((s) => ({
    git: { ...s.git, [sid]: g }, gitRev: { ...s.gitRev, [sid]: (s.gitRev[sid] ?? 0) + 1 },
  })),
  openFile: null,
  treeAt: null,
  showInTree: (sid, path) => set((s) => ({ treeAt: { sid, path, n: (s.treeAt?.n ?? 0) + 1 } })),
  showFile: (path, diff) => set((s) => ({ openFile: { path, diff, n: (s.openFile?.n ?? 0) + 1 } })),
  termTab: null,
  showTerm: (tab) => set((s) => ({ termTab: { tab, n: (s.termTab?.n ?? 0) + 1 } })),
}));

/**
 * Một lần đọc trạng thái git của phiên vào kho chung. Trong lúc chờ mà thao tác khác đã ghi kết quả mới hơn (clone vừa
 * xong trong khi lần đọc chạy trên máy lúc thư mục còn trống) thì bỏ kết quả cũ, không đè lên.
 */
async function gitOnce(sid: number): Promise<void> {
  const rev = useCodeUi.getState().gitRev[sid] ?? 0;
  const g = await gitOp(sid, "status");
  const s = useCodeUi.getState();
  if ((s.gitRev[sid] ?? 0) === rev) s.setGit(sid, g);
}
/**
 * Đọc lại git của phiên. Mỗi phiên có nhiều nhất một lần đang chạy và một lần đang đợi: lượt xong, lệnh terminal xong
 * và bảng vừa mở tới gần như cùng lúc chỉ tốn một yêu cầu. Đang đọc mà có người gọi thì đọc thêm một lần sau đó, vì lần
 * đang chạy có thể đã đi qua tệp vừa đổi. Số đang hiện giữ nguyên tới khi có số mới, đọc lỗi cũng không mất.
 */
const gitLast = new Map<number, Promise<void>>(), gitWaiting = new Map<number, Promise<void>>();
export function readGit(sid: number): Promise<void> {
  const waiting = gitWaiting.get(sid);
  if (waiting) return waiting;
  const p = (gitLast.get(sid) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    await new Promise((r) => setTimeout(r, 60));
    gitWaiting.delete(sid);
    await gitOnce(sid);
  });
  gitWaiting.set(sid, p);
  gitLast.set(sid, p);
  return p;
}

export const isLocalUrl = (u: string) => /^(https?:\/\/)?(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(u) || /^(about|chrome-error):/i.test(u);
export const planDone = (p?: PlanItem[]) => !!p?.length && p.every((x) => x.status === "completed");
