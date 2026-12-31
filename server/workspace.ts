// Cầu nối máy chủ Next -> dịch vụ workspace (workspace/agent.mjs trên VPS).
// Mỗi người dùng một container; mỗi phiên Synchro Code một thư mục /home/user/work/s<id>.
import "server-only";
import crypto from "node:crypto";
import http from "node:http";
import https from "node:https";
import { open } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { appUrl, AuthError, can, deniedMsg, type UserRow } from "./authstore";
import { WORK } from "../shared/workroot";
import type { Surface } from "../shared/surface";

const AGENT = (process.env.WS_AGENT_URL ?? "").replace(/\/$/, "");
const SECRET = process.env.WS_AGENT_SECRET ?? "";
export { WORK };

export const wsConfigured = () => !!AGENT && SECRET.length >= 32;
/** Dịch vụ workspace còn trả lời không (cho /api/health). */
export const agentAlive = () => fetch(`${AGENT}/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);
export const wsAllowed = (u: UserRow) => wsConfigured() && can(u, "code") && can(u, "sandbox");
export const wsDenied = (u: UserRow) => deniedMsg(u, ["code", "sandbox"],
  "Quản trị viên chưa cho phép tài khoản của bạn dùng workspace (Cloud sandbox).");
export function requireWs(u: UserRow) {
  if (!wsConfigured()) throw new AuthError("Máy chủ chưa bật workspace.", 501);
  if (!can(u, "code") || !can(u, "sandbox")) throw new AuthError(wsDenied(u), 403);
}

// Id phiên code (Date.now() ở trình duyệt) -> tên thư mục.
export function sdir(sid: unknown) {
  const s = String(sid ?? "");
  if (!/^\d{1,16}$/.test(s)) throw new AuthError("Phiên không hợp lệ.", 400);
  return "s" + s;
}

// Dùng node:http, không dùng fetch: fetch của Node (undici) tự cắt sau đúng 5 phút nếu chưa có header trả lời, mà /run và /exec chỉ trả lời khi
// lệnh xong (dựng video 300–600 giây luôn lỗi, container vẫn chạy, kết quả mất). Hạn chờ duy nhất là timeoutMs. Mỗi yêu cầu một kết nối riêng:
// signal ngắt kết nối thì dịch vụ workspace biết để dừng container (nút Dừng).
// Trả lời dạng NDJSON (/run với progress: true khi phải xếp hàng, W23-4): mỗi dòng {"t":"queue",…} gọi onEvent ngay khi tới; dòng cuối {"t":"result","r":…}
// là kết quả (200), {"t":"error","status","error"} là lỗi với mã trong dòng (mã HTTP đã gửi là 200).
type Posted = { status: number; text: string; json?: unknown };
/** Thân ghi dần dần (tệp lớn đọc từ đĩa): biết trước độ dài vì dịch vụ kiểm Content-Length. */
export type StreamBody = { length: number; chunks: AsyncIterable<string> };
function post(path: string, data: string | StreamBody, sig: AbortSignal,
  onEvent?: (e: Record<string, unknown>) => void) {
  const u = new URL(AGENT + path);
  return new Promise<Posted>((ok, no) => {
    const req = (u.protocol === "https:" ? https : http).request(u, { method: "POST", agent: false, signal: sig, headers: { Authorization: `Bearer ${SECRET}`, "Content-Type": "application/json", "Content-Length": typeof data === "string" ? Buffer.byteLength(data) : data.length } }, (res) => {
      const ch: Buffer[] = [];
      const nd = /application\/x-ndjson/i.test(String(res.headers["content-type"] ?? ""));
      let part: Buffer[] = [], last: Posted | null = null;
      const line = (b: Buffer) => {
        if (!b.length) return;
        let o: Record<string, unknown>;
        try { o = JSON.parse(b.toString("utf8")) as Record<string, unknown>; } catch { return; }
        if (o.t === "result") last = { status: 200, text: "", json: o.r };
        else if (o.t === "error") last = { status: Number(o.status) || 500, text: "", json: { error: typeof o.error === "string" ? o.error : "" } };
        else { try { onEvent?.(o); } catch { /* bỏ */ } }
      };
      res.on("data", (c: Buffer) => {
        if (!nd) { ch.push(c); return; }
        for (let i = c.indexOf(10); i >= 0; i = c.indexOf(10)) { part.push(c.subarray(0, i)); line(Buffer.concat(part)); part = []; c = c.subarray(i + 1); }
        if (c.length) part.push(c);
      });
      res.on("end", () => {
        if (!nd) return ok({ status: res.statusCode ?? 502, text: Buffer.concat(ch).toString("utf8") });
        if (part.length) line(Buffer.concat(part));
        // Luồng đứt trước dòng kết quả (dịch vụ workspace chết giữa chừng): như mất kết nối.
        ok(last ?? { status: 502, text: "", json: { error: "Workspace ngắt kết nối giữa chừng." } });
      });
      res.on("error", no);
    });
    req.on("error", no);
    if (typeof data === "string") req.end(data);
    // Lỗi đường truyền đã báo ở req "error"; ở đây còn lại lỗi đọc tệp trên đĩa.
    else pipeline(Readable.from(data.chunks), req).catch((e) => { req.destroy(e as Error); no(e); });
  });
}

const isStream = (b: Record<string, unknown> | StreamBody): b is StreamBody => "chunks" in b;
export async function agent<T = Record<string, unknown>>(path: string, body: Record<string, unknown> | StreamBody, timeoutMs = 180_000, signal?: AbortSignal, onEvent?: (e: Record<string, unknown>) => void): Promise<T> {
  const limit = AbortSignal.timeout(timeoutMs);
  let r: Posted;
  try {
    r = await post(path, isStream(body) ? body : JSON.stringify(body),
      signal ? AbortSignal.any([limit, signal]) : limit, onEvent);
  } catch (e) {
    if (signal?.aborted) throw new DOMException("Đã dừng", "AbortError");
    throw new AuthError(limit.aborted ? "Workspace phản hồi quá lâu." : "Không kết nối được workspace.", 502);
  }
  let j: unknown = r.json ?? {};
  if (r.json === undefined) { try { j = JSON.parse(r.text); } catch { /* lỗi không phải JSON: báo theo mã trạng thái */ } }
  if (r.status < 200 || r.status >= 300) throw new AuthError((j as { error?: string }).error || `Workspace lỗi ${r.status}`, r.status === 401 ? 502 : r.status);
  return j as T;
}

export type ExecResult = { code: number; out: string; err: string; truncated?: boolean };
export const exec = (u: string, d: string, o: { cmd?: string; argv?: string[]; timeout?: number; stdin?: string; env?: Record<string, string> }) =>
  agent<ExecResult>("/exec", { u, d, ...o }, ((o.timeout ?? 120) + 30) * 1000);

// Thao tác file qua /opt/synchro/fsop.js trong container (đường dẫn tương đối với thư mục phiên).
export async function fsop<T = Record<string, unknown>>(u: string, d: string, op: string, path = ".", arg?: string, stdin?: string): Promise<T> {
  const r = await exec(u, d, { argv: ["node", "/opt/synchro/fsop.js", op, cleanPath(path), ...(arg !== undefined ? [arg] : [])], stdin, timeout: 60 });
  let j: { error?: string } & Record<string, unknown>;
  try { j = JSON.parse(r.out); } catch { throw new AuthError((r.err || r.out || "Lỗi thao tác file").trim().slice(0, 300), 500); }
  if (j.error) throw new AuthError(String(j.error), 400);
  return j as T;
}

// Ghi tệp nhị phân vào thư mục phiên: từng khúc 12 MB (base64 qua stdin), dưới giới hạn 30 MB mỗi yêu cầu của dịch vụ workspace.
const PUT_JS = 'const fs=require("fs"),p=require("path");const[f,m]=process.argv.slice(1);let b="";process.stdin.setEncoding("utf8");process.stdin.on("data",c=>b+=c).on("end",()=>{fs.mkdirSync(p.dirname(f),{recursive:true});(m==="a"?fs.appendFileSync:fs.writeFileSync)(f,Buffer.from(b,"base64"))})';
/** file: đường dẫn tệp trên đĩa, mỗi lần chỉ đọc một khúc. */
export async function putFile(u: string, d: string, rel: string, file: string) {
  const p = cleanPath(rel), CH = 12 * 1048576, fh = await open(file, "r");
  try {
    const { size } = await fh.stat(), part = Buffer.alloc(Math.min(CH, size));
    for (let i = 0; i === 0 || i < size; i += CH) {
      const { bytesRead } = await fh.read(part, 0, part.length, i);
      const stdin = part.subarray(0, bytesRead).toString("base64");
      const r = await exec(u, d, { argv: ["node", "-e", PUT_JS, p, i ? "a" : "w"], stdin, timeout: 120 });
      if (r.code) {
        throw new AuthError(`Không chép được ${p} vào workspace: ${(r.err || r.out).trim().slice(0, 200)}`, 500);
      }
    }
  } finally { await fh.close(); }
}

// Đường dẫn tương đối, không thoát ra ngoài thư mục phiên. Chấp nhận cả đường dẫn tuyệt đối trong thư mục phiên.
export function cleanPath(p: unknown, d?: string) {
  let s = String(p ?? ".").trim().replace(/\\/g, "/");
  if (d && s.startsWith(`${WORK}/${d}`)) s = s.slice(`${WORK}/${d}`.length);
  s = s.replace(/^\/+/, "");
  const parts: string[] = [];
  for (const seg of s.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") throw new AuthError("Đường dẫn không được ra ngoài thư mục làm việc.", 400);
    parts.push(seg);
  }
  return parts.join("/") || ".";
}

// Vé WebSocket ngắn hạn cho trình duyệt (terminal / màn hình trình duyệt / tiện ích Synchro trong Chrome của người dùng: d là id thiết bị),
// ký bằng khóa chung với dịch vụ workspace.
// k = "desk": Synchro Desktop (d là id máy Mac), nối WebSocket /ws-agent/desk của dịch vụ chuyển tiếp desktop.
// extra.s: tiện ích Chrome nối cho web hay desktop. Nằm trong phần được ký nên tiện ích không tự khai được.
export function ticket(
  req: Request, u: string, d: string, k: "term" | "log" | "screen" | "ext" | "desk", extra: { s?: Surface } = {},
) {
  const body = Buffer.from(JSON.stringify({ u, d, k, exp: Date.now() + 60_000, ...extra })).toString("base64url");
  const sig = crypto.createHmac("sha256", SECRET).update(body).digest("base64url");
  const base = (process.env.WS_PUBLIC_URL ?? appUrl(req).replace(/^http/, "ws") + "/ws-agent").replace(/\/$/, "");
  return `${base}/${k === "screen" || k === "ext" || k === "desk" ? k : "term"}?t=${body}.${sig}`;
}

export const shq = (x: string) => `'${x.replace(/'/g, "'\\''")}'`;

// Xóa tài khoản: xóa luôn container và file workspace (không chặn nếu workspace đang tắt).
export async function destroyWorkspace(u: string) {
  if (!wsConfigured()) return;
  await agent("/destroy", { u }, 60_000).catch((e) => console.error("[workspace] destroy", e));
}
