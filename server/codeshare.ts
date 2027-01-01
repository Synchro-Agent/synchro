// "Chia sẻ phiên" của Levitate: dựng bản chụp chỉ để đọc từ phiên đã lưu, lọc mọi bí mật rồi lưu vào kho chia sẻ chung
// (server/sharestore.ts). Bản xem trước trong hộp thoại và bản lưu cùng đi qua một hàm nên người dùng thấy đúng thứ sẽ
// công khai. Không có trong bản chụp: suy nghĩ, đầu ra công cụ, chữ hệ thống, quy tắc, ghi chú Brain, nội dung
// connector, ảnh trình duyệt.
import "server-only";
import crypto from "node:crypto";
import { open } from "node:fs/promises";
import { AuthError, needDisk, VERIFY_FIRST, verifyLocked, type UserRow } from "./authstore";
import { shipConv } from "./appfiles";
import { cloudReader, lookCloud } from "./codeship";
import { turnDiff, turnPatch } from "./codesnap";
import { getSession, SESSION_MAX } from "./codestore";
import { deviceOfConv, listFolders } from "./desktop/folders";
import { macDiff, macMarks, type EnvMarks } from "./codeshipmac";
import { setExpiry, shareOfConv, storeShare, type ShareInfo } from "./sharestore";
import { storedPath } from "./fileproc";
import { sdir, wsConfigured } from "./workspace";
import { WORK } from "../shared/workroot";
import { dropDiffSecrets, dropSecrets, type EnvValue } from "../shared/secretscan";
import { envOf } from "../shared/shipprep";
import type { CallOrigin } from "../shared/desktop/protocol";
import type { OrchState } from "../shared/orchestra";
import type { AskA, AskQ, PlanItem } from "../shared/types/agent";
import type { FileChange, FilePatch } from "../shared/types/code";
import type {
  CodeSeg, ShareAtt, ShareFile, ShareMsg, SharePreview, ShareSeg, ShareSnap, ShareStep,
} from "../shared/types/share";

type Step = { k: string; text?: string; name?: string; input?: Record<string, unknown>; ok?: boolean; done?: boolean;
  diff?: { path: string; add: number; del: number }; qs?: AskQ[]; a?: AskA[]; state?: string };
type Sent = { name: string; folder?: boolean; id?: string };
type Turn = { id: number; parent: number; user?: string; ai?: string; done?: boolean; steps?: Step[]; plan?: PlanItem[];
  orch?: OrchState; atts?: { name: string; text: string }[]; files?: Sent[] };
type Data = { nodes?: Turn[]; sel?: Record<number, number> };

const MAX = { turns: 400, text: 200_000, lines: 400, diff: 1048576, patches: 80, runs: 12, img: 3 * 1048576 };
export const SHARE_DAYS = [1, 7, 30, 0];
const SEEN_MS = 30 * 60_000;
/** Tệp giữ bí mật: có trong danh sách tệp đã đổi, nhưng không bao giờ kèm nội dung. */
const PRIVATE = new RegExp("(?:^|/)(?:\\.env[^/]*|\\.npmrc|\\.netrc|\\.pypirc|id_[a-z0-9]+|credentials[^/]*|"
  + "[^/]+\\.(?:pem|key|p12|pfx|jks|keystore))$", "i");

/** Nhánh đang xem từ câu đầu tới lượt node (0: tới cuối). */
export function branchOf(d: Data, node: number): Turn[] {
  const all = (d.nodes ?? []).filter((t) => t && typeof t === "object"), sel = d.sel ?? {};
  const out: Turn[] = [];
  if (node) {
    const at = (id: number) => all.find((x) => x.id === id);
    for (let n = at(node); n && out.length <= all.length; n = at(n.parent)) out.unshift(n);
    return out;
  }
  for (let p = 0; out.length <= all.length;) {
    const kids = all.filter((n) => n.parent === p);
    if (!kids.length) break;
    const next = kids.find((k) => k.id === sel[p]) ?? kids[kids.length - 1];
    out.push(next);
    p = next.id;
  }
  return out;
}

const HID = "<REDACTED_KEY_0>";
/** Che giá trị .env của máy Mac theo dấu của chúng. Khóa luôn đứng đầu một từ: sau dấu bằng, nháy, hai chấm. */
export function dropMarked(text: string, m: EnvMarks, mark: string): string {
  const by = new Map<number, Set<string>>();
  for (const e of m.env) if (e.n > 0) by.set(e.n, (by.get(e.n) ?? new Set()).add(e.h));
  const sizes = [...by.keys()].sort((a, b) => b - a);
  let out = "", from = 0;
  for (const at of text.matchAll(/(?<![A-Za-z0-9])\S/g)) {
    if (at.index < from) continue;
    const n = sizes.find((x) => at.index + x <= text.length && by.get(x)!.has(crypto.createHash("sha256")
      .update(m.salt + text.slice(at.index, at.index + x)).digest("hex")));
    if (!n) continue;
    out += text.slice(from, at.index) + mark;
    from = at.index + n;
  }
  return out + text.slice(from);
}

/** Bộ lọc của một phiên: che khóa, tên người dùng trong đường dẫn, email tài khoản, tên máy. Đếm số khóa đã che. */
export function cleaner(o: { env: EnvValue[]; marks?: EnvMarks | null; roots: string[]; emails: string[];
  hosts: string[]; hidden: string }) {
  const lit = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const roots = o.roots.filter((r) => r.length > 3).sort((a, b) => b.length - a.length)
    .map((r) => new RegExp(`${lit(r.replace(/\/+$/, ""))}(?:/|(?![\\w.-]))`, "g"));
  const names = [...o.emails, ...o.hosts].filter((x) => x.length > 3).map((x) => new RegExp(lit(x), "gi"));
  let count = 0;
  const run = (s: string) => {
    // Mọi khóa cùng thành một dấu, kể cả khóa đã che lúc gửi; dấu đổi thành chữ và được đếm một lần ở cuối.
    let t = o.marks?.env.length ? dropMarked(s, o.marks, HID) : s;
    // Địa chỉ git có tên và token: https://ten:token@host → https://host.
    t = t.replace(/\b(https?|ssh):\/\/[^\s/@:"'`<>]+(?::[^\s/@"'`<>]+)?@(?=[\w.-]+)/gi, (_m, p: string) => {
      count++;
      return `${p}://`;
    });
    t = dropSecrets(t, o.env, HID).text;
    for (const re of roots) t = t.replace(re, (m) => (m.endsWith("/") ? "" : "."));
    t = t.replace(/(?:\/(?:Users|home)\/|\b[A-Za-z]:\\Users\\)[^\s/\\"'`<>:)]+/g, "~");
    for (const re of names) t = t.replace(re, "•••");
    t = t.replace(/<REDACTED_KEY_\d+>/g, () => { count++; return o.hidden; });
    return t.replace(/<!--[\s\S]*?(?:-->|$)/g, "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  };
  return { run, get count() { return count; } };
}

const pathOf = (s: Step) => String(s.diff?.path ?? s.input?.path ?? "");
/** Một nhóm bước liền nhau thành vài dòng; không có đầu ra, tham số hay địa chỉ nào của công cụ. */
export function stepLines(steps: Step[], wash: (s: string) => string): ShareStep[] {
  const out: ShareStep[] = [], edits = new Set<string>();
  let runs = 0;
  const bump = (v: ShareStep["v"], bad: boolean) => {
    const last = out.at(-1);
    if (last?.v === v && !last.bad === !bad && last.n) last.n++;
    else out.push({ v, n: 1, ...(bad ? { bad: true as const } : {}) });
  };
  for (const s of steps) {
    const n = s.name ?? "", bad = s.ok === false;
    const cmd = s.input?.command ?? s.input?.cmd;
    if (n === "update_plan" || n === "ask_user") continue;
    if (s.diff || /^(?:write|edit)_file$/.test(n)) {
      const p = pathOf(s);
      if (edits.has(p)) continue;
      edits.add(p);
      bump("edit", bad);
    } else if (typeof cmd === "string") {
      if (++runs > MAX.runs) bump("more", false);
      else {
        // Che trước khi cắt: cắt trước thì khúc đầu của một khóa không còn khớp mẫu nào và ở lại.
        const line = wash(cmd.trim().split("\n")[0]);
        const t = line.length > 160 ? `${line.slice(0, 160)}…` : line;
        out.push({ v: "run", t, ...(bad ? { bad: true as const } : {}) });
      }
    } else if (/^(?:read_|fs_read|code_read)/.test(n) && !/skill/.test(n)) bump("read", false);
    else if (/^(?:list_|grep|search|glob|fs_(?:list|search)|code_)/.test(n) && !/skill/.test(n)) bump("find", false);
    else if (/^(?:browser_|web_|chrome_)/.test(n)) bump("web", false);
    else bump("tool", bad);
  }
  return out;
}

const teamSeg = (o: OrchState): CodeSeg => ({
  k: "team", members: o.members.map((m) => ({ role: m.role, name: m.name })),
  tasks: o.tasks.map((t) => ({ t: t.title, name: t.name, ok: t.status === "done" && !t.conflict })),
});
/** Tệp đã đổi khi không có bản chụp của lượt: chỉ tên và số dòng ghi trong các bước. */
function filesIn(t: Turn): ShareFile[] {
  const m = new Map<string, ShareFile>();
  for (const s of t.steps ?? []) if (s.k === "tool" && s.diff && s.ok !== false) {
    const f = m.get(s.diff.path) ?? { path: s.diff.path, state: "edit" as const, add: 0, del: 0 };
    m.set(s.diff.path, { ...f, add: f.add + s.diff.add, del: f.del + s.diff.del });
  }
  return [...m.values()];
}
/** Cắt bản vá theo hạn mỗi tệp và hạn chung; phần bỏ đi được đếm để trang xem nói còn bao nhiêu dòng. */
export function cutPatch(p: FilePatch, room: { left: number }): Pick<ShareFile, "hunks" | "left"> {
  let lines = 0, left = 0;
  const hunks: NonNullable<ShareFile["hunks"]> = [];
  for (const h of p.hunks) {
    const take: string[] = [];
    for (const l of h.lines) {
      if (left || lines >= MAX.lines || l.length > room.left) { left++; continue; }
      take.push(l);
      lines++;
      room.left -= l.length + 1;
    }
    if (take.length) hunks.push({ head: h.head, lines: take });
  }
  return { hunks, ...(left ? { left } : {}) };
}
export type PatchSource = {
  files: (node: number) => Promise<FileChange[]>; patch: (node: number, path: string) => Promise<FilePatch>;
};
async function diffOf(
  t: Turn, src: PatchSource | null, room: { left: number; n: number }, env: EnvValue[],
): Promise<ShareFile[]> {
  if (!src || !(t.steps ?? []).some((s) => s.k === "tool")) return filesIn(t);
  let list: FileChange[];
  try { list = await src.files(t.id); } catch (e) {
    // Lượt quá cũ hay thư mục quá lớn nên không có bản chụp: vẫn chia sẻ được, chỉ thiếu nội dung code.
    if (!(e instanceof AuthError) || e.status !== 404) console.error("[codeshare] bản chụp lượt", (e as Error).message);
    return filesIn(t);
  }
  const out: ShareFile[] = list.map((f) => ({ path: f.path, state: f.state, add: f.add, del: f.del,
    ...(PRIVATE.test(f.path) ? { hid: true as const } : {}) }));
  const want = out.filter((f, i) => !f.hid && !list[i].binary).slice(0, Math.max(0, room.n));
  room.n -= want.length;
  const got = new Map<string, FilePatch>();
  let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < want.length) {
      const f = want[next++];
      try { got.set(f.path, await src.patch(t.id, f.path)); } catch (e) {
        console.error("[codeshare] bản vá", (e as Error).message);
      }
    }
  }));
  for (const f of want) {
    const p = got.get(f.path);
    if (!p || p.binary) continue;
    // Khóa riêng nằm trên nhiều dòng: che theo cả khúc, trước khi cắt và trước bộ lọc từng chuỗi.
    const hunks = p.hunks.map((h) => ({ ...h, lines: dropDiffSecrets(h.lines, env, HID) }));
    Object.assign(f, cutPatch({ ...p, hunks }, room));
  }
  return out;
}

export type ShareAskIn = { node: number; code: boolean; attach: string[]; data?: unknown; hidden: string;
  origin: CallOrigin; signal?: AbortSignal; again?: boolean };
export type ShareBuilt = Omit<SharePreview, "key">;
const TEXTY = /\.(?:txt|md|csv|json|ya?ml|toml|xml|html?|css|[jt]sx?|py|rb|go|rs|java|kt|swift|c|h|cpp|sh|sql)$/i;
const PICTURE = /\.(?:png|jpe?g|webp|gif)$/i;
/** Phần đầu của tệp chữ; tệp gửi kèm có thể tới 100 MB nên không đọc hết. Một chữ dài nhất 4 byte. */
async function headText(file: string): Promise<string> {
  const h = await open(file);
  try {
    const { buffer, bytesRead } = await h.read(Buffer.alloc(MAX.text * 4), 0, MAX.text * 4, 0);
    return new TextDecoder().decode(buffer.subarray(0, bytesRead)).slice(0, MAX.text);
  } finally { await h.close(); }
}
/** Ảnh gửi kèm được thu nhỏ và viết lại, để vị trí chụp và thông tin máy ảnh trong tệp gốc không đi theo. */
async function picture(file: string): Promise<string | null> {
  const sharp = (await import("sharp")).default;
  try {
    const b = await sharp(file).rotate().resize({ width: 1400, height: 1400, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 }).toBuffer();
    return b.length > MAX.img ? null : `data:image/webp;base64,${b.toString("base64")}`;
  } catch (e) { console.error("[codeshare] ảnh gửi kèm", (e as Error).message); return null; }
}
async function attSegs(uid: string, t: Turn, on: Set<string>, list: ShareAtt[]): Promise<ShareSeg[]> {
  const segs: ShareSeg[] = [];
  for (const [i, a] of (t.atts ?? []).entries()) {
    const id = `a:${t.id}:${i}`;
    list.push({ id, name: a.name, img: false, size: a.text.length });
    if (on.has(id)) segs.push({ k: "file", name: a.name, t: a.text.slice(0, MAX.text) });
  }
  for (const [i, f] of (t.files ?? []).entries()) {
    const img = PICTURE.test(f.name), id = `f:${t.id}:${i}`;
    if (f.folder || !f.id || !(img || TEXTY.test(f.name)) || PRIVATE.test(f.name)) continue;
    const s = await storedPath(f.id, uid);
    if (!s) continue;
    list.push({ id, name: f.name, img, size: s.size });
    if (!on.has(id)) continue;
    const src = img ? await picture(s.file) : null;
    if (src) segs.push({ k: "img", name: f.name, src });
    else if (!img) segs.push({ k: "file", name: f.name, t: await headText(s.file) });
  }
  return segs;
}

/** Các phần của một câu trả lời, theo đúng thứ tự agent làm. */
export function answerSegs(t: Turn, wash: (s: string) => string): ShareSeg[] {
  const segs: ShareSeg[] = [];
  let group: Step[] = [];
  const flush = () => {
    const items = stepLines(group, wash);
    if (items.length) segs.push({ k: "steps", items });
    group = [];
  };
  const text = (s: string) => { if (s.trim()) segs.push({ k: "text", t: s.trim().slice(0, MAX.text) }); };
  for (const s of t.steps ?? []) {
    if (s.k === "tool") { group.push(s); continue; }
    if (s.k !== "text" && s.k !== "steer" && s.k !== "question") continue;
    flush();
    if (s.k === "text") text(s.text ?? "");
    else if (s.k === "steer") segs.push({ k: "steer", t: (s.text ?? "").slice(0, MAX.text) });
    else for (const [i, q] of (s.qs ?? []).entries()) {
      const a = s.a?.[i];
      segs.push({ k: "ask", q: q.q, a: a ? [...a.pick, ...(a.other ? [a.other] : [])] : [] });
    }
  }
  flush();
  if (!(t.steps ?? []).some((s) => s.k === "text")) text(t.ai ?? "");
  if (t.plan?.length) {
    segs.push({ k: "plan", items: t.plan.map((p) => ({ t: p.content, done: p.status === "completed" })) });
  }
  if (t.orch?.tasks.length && !t.orch.off) segs.push(teamSeg(t.orch));
  return segs;
}
/** Lọc mọi chữ trong một cấu trúc; khóa của đối tượng và địa chỉ ảnh do chính mình dựng thì giữ nguyên. */
function deep<T>(v: T, run: (s: string) => string): T {
  if (typeof v === "string") return run(v) as T;
  if (Array.isArray(v)) return v.map((x) => deep(x, run)) as T;
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) =>
      [k, k === "k" || k === "v" || k === "src" || k === "state" || k === "role" ? x : deep(x, run)])) as T;
  }
  return v;
}

function loadSession(uid: string, sid: number, sent: unknown): { title: string; data: Data } {
  const s = getSession(uid, sid);
  if (s?.deleted) throw new AuthError("Phiên này đã bị xóa.", 410);
  if (s?.data) return { title: s.title, data: s.data as Data };
  // Tắt đồng bộ: phiên chỉ có ở trình duyệt. Người dùng đã đồng ý trong hộp thoại thì gửi lên một lần để dựng bản
  // này, máy chủ không lưu phiên.
  if (!sent || typeof sent !== "object") {
    throw new AuthError("Phiên này chưa lưu trên máy chủ.", 409, { unsynced: true });
  }
  if (JSON.stringify(sent).length > SESSION_MAX) throw new AuthError("Phiên quá lớn để chia sẻ.", 413);
  const d = sent as Data & { title?: unknown };
  return { title: typeof d.title === "string" ? d.title.slice(0, 120) : "Phiên code",
    data: { nodes: Array.isArray(d.nodes) ? d.nodes : [], sel: d.sel && typeof d.sel === "object" ? d.sel : {} } };
}
async function cloudEnv(user: UserRow, sid: number): Promise<EnvValue[]> {
  if (!wsConfigured()) return [];
  try {
    const look = await lookCloud(user.id, sid);
    return look.env.length ? await envOf(cloudReader(user.id, sid), look) : [];
  } catch (e) {
    // Không đọc được .env thì không biết giá trị nào là khóa: dừng, đừng chia sẻ bản lọc thiếu.
    console.error("[codeshare] đọc .env", (e as Error).message);
    throw new AuthError("Chưa đọc được dự án để lọc khóa trước khi chia sẻ. Thử lại sau ít giây.", 502);
  }
}

/** Máy Mac hỏi người dùng mỗi lần đưa code ra khỏi máy. Đổi lựa chọn trong hộp thoại (chọn ảnh, bỏ một tệp) dùng lại
 * phần họ vừa đồng ý; mở hộp thoại lần khác (again trống) thì hỏi lại. */
const macSeen = new Map<string, { p: Awaited<ReturnType<typeof macDiff>>; last?: number; end: number }>();
async function macSource(user: UserRow, sid: number, ids: number[], x: ShareAskIn): Promise<PatchSource> {
  const at = `${user.id}:${sid}`, now = Date.now(), have = macSeen.get(at);
  for (const [k, v] of macSeen) if (now > v.end) macSeen.delete(k);
  if (x.again && have && now < have.end && have.last === ids.at(-1)) return have.p;
  const p = await macDiff(user, sid, ids, x.origin, x.signal);
  macSeen.set(at, { p, last: ids.at(-1), end: now + SEEN_MS });
  return p;
}

export async function buildShare(user: UserRow, sid: number, x: ShareAskIn): Promise<ShareBuilt> {
  const { title, data } = loadSession(user.id, sid, x.data);
  const turns = branchOf(data, x.node).filter((t) => typeof t.id === "number" && t.done !== false)
    .slice(-MAX.turns);
  if (!turns.length) throw new AuthError("Phiên chưa có câu trả lời nào để chia sẻ.", 400);
  const conv = shipConv(sid), mac = deviceOfConv(user.id, conv);
  const env = mac ? [] : await cloudEnv(user, sid);
  // Không biết giá trị nào là khóa thì không chia sẻ: máy vắng mặt là dừng ở đây, kể cả khi không kèm code.
  const marks = mac ? await macMarks(user, sid, x.origin, x.signal) : null;
  const wash = cleaner({ env, marks, hidden: x.hidden, emails: [user.email], hosts: mac ? [mac.name] : [],
    roots: [`${WORK}/${sdir(sid)}`, ...listFolders(user.id, conv).map((f) => f.path)] });
  const cloud: PatchSource = { files: (n) => turnDiff(user.id, sid, n),
    patch: (n, p) => turnPatch(user.id, sid, n, p) };
  const src = !x.code ? null : mac ? await macSource(user, sid, turns.map((t) => t.id), x) : cloud;
  const room = { left: MAX.diff, n: MAX.patches }, on = new Set(x.attach), atts: ShareAtt[] = [];
  const msgs: ShareMsg[] = [];
  let files = 0;
  for (const t of turns) {
    const extra = await attSegs(user.id, t, on, atts);
    const ask: ShareSeg[] = t.user?.trim() ? [{ k: "text", t: t.user.trim().slice(0, MAX.text) }] : [];
    const more = (t.atts?.length ?? 0) + (t.files?.length ?? 0) - extra.length;
    if (ask.length || extra.length) {
      msgs.push({ r: "u", segs: [...ask, ...extra], ...(more > 0 ? { files: more } : {}) });
    }
    const segs = answerSegs(t, wash.run);
    const changed = x.code ? await diffOf(t, src, room, env) : [];
    files += changed.length;
    if (changed.length) segs.push({ k: "diff", files: changed });
    if (segs.length) msgs.push({ r: "a", segs });
  }
  const snap: ShareSnap = { kind: "code", title: wash.run(title), msgs: deep(msgs, wash.run) };
  return { snap, hidden: wash.count, atts: atts.map((a) => ({ ...a, name: wash.run(a.name) })), files,
    turns: turns.length };
}

const until = (days: number) => {
  if (!SHARE_DAYS.includes(days)) throw new AuthError("Thời hạn không hợp lệ.", 400);
  return days ? Date.now() + days * 86_400_000 : null;
};
/** Bản vừa xem trước của mỗi phiên, giữ nửa giờ: bấm chia sẻ là công khai đúng bản đó, không dựng lại (phiên có thể vừa
 *  có câu trả lời mới mà người dùng chưa thấy trong bản xem trước). */
const seen = new Map<string, { key: string; snap: ShareSnap; end: number }>();
export async function previewShare(user: UserRow, sid: number, x: ShareAskIn): Promise<SharePreview> {
  const b = await buildShare(user, sid, x), now = Date.now(), key = crypto.randomBytes(18).toString("base64url");
  for (const [k, v] of seen) if (now > v.end) seen.delete(k);
  seen.set(`${user.id}:${sid}`, { key, snap: b.snap, end: now + SEEN_MS });
  return { ...b, key };
}
export function publishShare(user: UserRow, sid: number, key: string, days: number): ShareInfo {
  // Trang công khai nằm dưới tên miền của Synchro: tài khoản chưa xác minh không được tạo.
  if (verifyLocked(user)) throw new AuthError(VERIFY_FIRST, 403);
  needDisk();
  const end = until(days), at = `${user.id}:${sid}`, b = seen.get(at);
  if (!b || b.key !== key || Date.now() > b.end) {
    throw new AuthError("Bản xem trước đã hết hạn. Hãy xem lại rồi chia sẻ.", 409);
  }
  if (getSession(user.id, sid)?.deleted) throw new AuthError("Phiên này đã bị xóa.", 410);
  const s = storeShare(user.id, shipConv(sid), b.snap, end);
  seen.delete(at);
  return s;
}
export function changeExpiry(user: UserRow, sid: number, days: number): ShareInfo | null {
  setExpiry(user.id, shipConv(sid), until(days));
  return shareOfConv(user.id, shipConv(sid));
}
