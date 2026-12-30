// "Đưa lên web" và "Chia sẻ phiên" khi thư mục của phiên nằm trên máy Mac: hỏi app bằng công cụ chỉ dành cho người dùng
// (desktop/src/ship, không có trong danh sách của model). App đọc trong thư mục đã cấp, quét khóa trước, hỏi người
// dùng trên máy, rồi gửi gói thẳng về /api/codeship/upload bằng chữ ký của máy. Mỗi lời gọi có một vé dùng một lần:
// gói không có vé, sai máy hay sai tài khoản thì không nhận.
import "server-only";
import crypto from "node:crypto";
import { shipConv, siteOf } from "./appfiles";
import { AuthError, type UserRow } from "./authstore";
import { AppError } from "./appstore";
import { draftFrom, sha, type Source } from "./codeship";
import type { PatchSource } from "./codeshare";
import { signedDevice } from "./desktop/devices";
import { deviceOfConv } from "./desktop/folders";
import { macTarget } from "./desktop/codeturn";
import { runDesktopTool } from "./desktop/turn";
import type { CallOrigin } from "../shared/desktop/protocol";
import { shipMessage } from "../shared/desktop/canon";
import type { Collected } from "../shared/shipcollect";
import type { Hit } from "../shared/shipprep";
import { buildSteps, planShip, SHIP_LIMITS, type ShipPlan } from "../shared/shippack";
import type { ShipLook } from "../shared/shipwalk.cjs";
import type { FileChange, FilePatch } from "../shared/types/code";
import type { ShipBuildState, ShipCheck } from "../shared/types/ship";

export const isMac = (user: UserRow, sid: number) => !!deviceOfConv(user.id, shipConv(sid));

// ------------------------------------------------------------------ vé nhận gói
type Ticket = { uid: string; device: string; end: number; max: number; parts: Buffer[]; size: number;
  ok: (b: Buffer) => void };
const tickets = new Map<string, Ticket>();
// base64 của 8 MB tệp, cộng danh sách và lời nhắc.
const PACK_MAX = Math.ceil(SHIP_LIMITS.bytes * 1.4) + 2 * 1048576;

/** App gửi từng khúc của gói. Chữ ký phủ vé và mã băm của khúc, nên không ai khác gửi thay hay sửa giữa đường. */
export function takePack(b: Record<string, unknown>): { ok: true } {
  const id = String(b.ticket ?? ""), data = String(b.data ?? "");
  const { id: device, user } = signedDevice(b, (d, ts, nonce) => shipMessage(d, ts, nonce, id, sha(data)));
  const t = tickets.get(id);
  if (!t || Date.now() > t.end || t.uid !== user.id || t.device !== device) {
    throw new AuthError("Lần gửi này đã hết hạn. Hãy làm lại từ Levitate.", 410);
  }
  if (Number(b.part) !== t.parts.length) throw new AuthError("Gói gửi lên không đúng thứ tự.", 409);
  const buf = Buffer.from(data, "base64");
  t.size += buf.length;
  if (t.size > t.max) { tickets.delete(id); throw new AuthError("Gói gửi lên quá lớn.", 413); }
  t.parts.push(buf);
  if (b.last === true) { tickets.delete(id); t.ok(Buffer.concat(t.parts)); }
  return { ok: true };
}

/** Gọi một công cụ của app và chờ gói nó gửi về. Người dùng từ chối, app tạm dừng hay vắng mặt: ném lời của app. */
async function fromMac<T>(user: UserRow, sid: number, origin: CallOrigin, tool: string, input: Record<string, unknown>,
  signal?: AbortSignal): Promise<T> {
  const m = await macTarget(user, String(sid), null, origin);
  if (!m || "error" in m) throw new AuthError(m?.error ?? "Máy Mac của phiên này đang không kết nối.", 409);
  if (!m.root) throw new AuthError("Phiên này không còn thư mục nào trên máy Mac.", 409);
  const ticket = crypto.randomBytes(24).toString("base64url");
  const pack = new Promise<Buffer>((ok) => tickets.set(ticket, { uid: user.id, device: m.desk.device,
    end: Date.now() + 15 * 60_000, max: PACK_MAX, parts: [], size: 0, ok }));
  try {
    const r = await runDesktopTool(m.desk, m.conv, tool, { ...input, root: m.root, ticket }, { taint: false, signal });
    if (r.is_error) throw new AuthError(r.content.replace(/^\[\w+\] /, "").slice(0, 400), 409);
    // App chỉ báo xong sau khi máy chủ nhận khúc cuối; vé còn đây nghĩa là gói chưa tới.
    if (tickets.has(ticket)) throw new AuthError("Máy Mac chưa gửi được tệp. Thử lại sau ít giây.", 502);
    return JSON.parse((await pack).toString("utf8")) as T;
  } finally { tickets.delete(ticket); }
}

// ------------------------------------------------------------------ đưa lên web
const lookMac = (u: UserRow, sid: number, o: CallOrigin) => fromMac<ShipLook>(u, sid, o, "ship_look", { op: "look" });
export const planMac = async (user: UserRow, sid: number, prefer: string, o: CallOrigin): Promise<ShipPlan> =>
  planShip(await lookMac(user, sid, o), prefer);
export const hashMac = async (user: UserRow, sid: number, choice: string, o: CallOrigin): Promise<string> =>
  (await fromMac<{ hash: string }>(user, sid, o, "ship_look", { op: "hash", choice })).hash;

type Pack = { c: Collected; found: Hit[]; bodies: Record<string, string> | null; env: Source["env"] };
/** Gói của app thành bản xem trước. App tìm thấy khóa thì không gửi tệp nào, chỉ gửi danh sách và chỗ có khóa. */
export async function checkMac(user: UserRow, sid: number, choice: string, o: CallOrigin, signal?: AbortSignal)
: Promise<ShipCheck> {
  const p = await fromMac<Pack>(user, sid, o, "ship_pack", { choice }, signal);
  if (!Array.isArray(p?.c?.items) || typeof p.c.entry !== "string" || !Array.isArray(p.found)) {
    throw new AuthError("Gói từ máy Mac không đọc được. Cập nhật Synchro Desktop rồi thử lại.", 422);
  }
  const bytes = p.c.items.reduce((n, f) => n + (Number(f.s) || 0), 0);
  if (p.c.items.length > SHIP_LIMITS.files || bytes > SHIP_LIMITS.bytes) {
    throw new AppError("Trang vượt quá giới hạn số tệp hoặc dung lượng.", 413);
  }
  if (!p.bodies) {
    return { hash: "", id: siteOf(user.id, sid)?.id ?? "", choice, title: "", pages: 0, files: p.c.items.length, bytes,
      hits: p.found, outside: [], left: p.c.left.slice(0, 50), list: p.c.items.map((f) => f.src).slice(0, 300),
      preview: "" };
  }
  const bodies = new Map(Object.entries(p.bodies).map(([k, v]) => [k, new Uint8Array(Buffer.from(v, "base64"))]));
  return draftFrom(user, sid, { c: p.c, choice, env: [], found: p.found, bodies });
}

// Dựng trang trên máy: lệnh chạy trong một tab Terminal mà người dùng thấy, qua đúng công cụ và thẻ duyệt lệnh có sẵn.
type Build = Omit<ShipBuildState, "ms"> & { at: number; done?: number; stop: AbortController };
const builds = new Map<string, Build>();
const viewOf = (b: Build): ShipBuildState =>
  ({ state: b.state, log: b.log, step: b.step, ms: (b.done ?? Date.now()) - b.at });
export async function buildMac(user: UserRow, sid: number, o: CallOrigin): Promise<ShipBuildState> {
  const key = `${user.id}:${sid}`, cur = builds.get(key);
  if (cur?.state === "run") return viewOf(cur);
  const { build } = planShip(await lookMac(user, sid, o), "");
  if (!build) throw new AppError("Dự án không có gì cần dựng.");
  const m = await macTarget(user, String(sid), null, o);
  if (!m || "error" in m || !m.root) throw new AuthError("Máy Mac của phiên này đang không kết nối.", 409);
  const cmd = buildSteps(build).map((s) => s.join(" ")).join(" && ");
  const b: Build = { state: "run", log: `$ ${cmd}\n`, step: cmd, at: Date.now(), stop: new AbortController() };
  for (const [k, x] of builds) if (Date.now() - x.at > 3600_000) builds.delete(k);
  builds.set(key, b);
  const cwd = build.dir === "." ? m.root : `${m.root}/${build.dir}`;
  void runDesktopTool(m.desk, m.conv, "shell_run", { command: cmd, cwd, why: "Dựng trang để đưa lên web",
    wait_ms: 600_000 }, { taint: false, signal: b.stop.signal }).then((r) => {
    // is_error: lệnh ra mã khác 0, hay người dùng từ chối trên máy.
    b.state = b.stop.signal.aborted ? "stop" : r.is_error ? "fail" : /\[vẫn đang chạy/.test(r.content) ? "slow" : "ok";
    b.log = `${b.log}${r.content.replace(/^\[\w+\] /, "")}`.slice(-20_000);
    b.done = Date.now();
  }).catch((e: unknown) => {
    console.error("[codeship] dựng trên máy Mac:", e);
    b.state = "fail";
    b.log += (e as Error).message;
    b.done = Date.now();
  });
  return viewOf(b);
}
export function buildStateMac(user: UserRow, sid: number, stop: boolean): ShipBuildState {
  const b = builds.get(`${user.id}:${sid}`);
  if (!b) throw new AppError("Chưa có lần dựng nào.", 404);
  if (stop && b.state === "run") b.stop.abort();
  return viewOf(b);
}

// ------------------------------------------------------------------ code đã đổi, cho bản chia sẻ
/** Dấu của giá trị .env trên máy: đủ để tìm và che chúng trong câu chữ, không đủ để biết chúng. */
export type EnvMarks = { salt: string; env: { n: number; h: string }[] };
export async function macMarks(user: UserRow, sid: number, o: CallOrigin, signal?: AbortSignal): Promise<EnvMarks> {
  const m = await fromMac<EnvMarks>(user, sid, o, "ship_look", { op: "env" }, signal);
  if (typeof m?.salt !== "string" || !Array.isArray(m.env)) {
    throw new AuthError("Chưa lọc được khóa của dự án trên máy Mac. Cập nhật Synchro Desktop rồi thử lại.", 422);
  }
  return m;
}
/** App giữ thay đổi của cả phiên, không theo từng lượt: phần code nằm ở câu trả lời cuối, các lượt trước chỉ có tên tệp
 *  và số dòng. */
export async function macDiff(user: UserRow, sid: number, ids: number[], o: CallOrigin, signal?: AbortSignal)
: Promise<PatchSource> {
  const r = await fromMac<{ files: FileChange[]; patches: FilePatch[] }>(user, sid, o, "ship_diff", {}, signal);
  const last = ids.at(-1), by = new Map(r.patches.map((p) => [p.path, p]));
  return {
    files: async (n) => {
      if (n !== last) throw new AuthError("Không có bản chụp của lượt này.", 404);
      return r.files;
    },
    patch: async (_n, p) => by.get(p) ?? { path: p, binary: false, hunks: [] },
  };
}
