// Công cụ mới của ElevenLabs, chạy theo mô tả đã lưu (server/speechfollow.ts). Trình duyệt chỉ gửi mã công cụ và giá
// trị các ô; đường dẫn, tên trường, giá trị cố định đều lấy từ mô tả ở máy chủ. Chữ hãng trả về là dữ liệu, tệp hãng
// trả về chỉ được lưu khi nội dung đúng là một trong các kiểu dưới đây.
import "server-only";
import crypto from "node:crypto";
import { db, getUser, isAdmin, type UserRow } from "./authstore";
import { onCut } from "./drain";
import { SpeechErr, addSpend, adjustSpend, el, getItem, plan, saveItem, speechBudget, speechShared, spendDay, spender,
  spentToday, updateItem, usageNow, type Item } from "./speechapi";
import { withQuery } from "./speechcall";
import { LINK_PREFIXES, TooBig, learnCost, moreDesc, readCapped } from "./speechfollow";
import { gateVoices } from "./speechvoices";
import { checkValues, human, isObj, plain, type Desc, type Job, type Json,
  type Obj } from "../shared/speech/follow/form";
import { MAX_FILE_BYTES } from "../shared/fileproc/types";
import { PROJECT_HOLD } from "../shared/speech/data";
import type { MoreFact, MoreTool } from "../shared/types/speechfollow";

const MB = 1048576, MAX_IN = MAX_FILE_BYTES, MAX_OUT = 200 * MB, MAX_JSON = 2 * MB, WAIT = 290_000, DAY = 86400_000;
/** ElevenLabs giữ kết quả 48 giờ; quá chừng này mà chưa xong thì không còn gì để lấy. */
const GIVE_UP = 3 * DAY;
export type MoreResult = { item?: Item; facts?: MoreFact[] };

const input = (msg: string, field = "", status = 400) => {
  const e = new SpeechErr(msg, status, "input");
  if (field) e.field = field;
  return e;
};
const odd = () => new SpeechErr("ElevenLabs trả về thứ khác với mô tả của công cụ này nên Synchro không giữ lại.",
  502, "odd");

// ---- kiểu tệp theo nội dung ----
type Kind = { gives: MoreTool["gives"]; mime: string; ext: string };
/** Nhận theo mấy byte đầu, không theo kiểu hãng ghi: một trang HTML ghi là âm thanh không được lọt vào. */
export function sniff(b: Buffer): Kind | null {
  const at = (i: number, n: number) => b.subarray(i, i + n).toString("latin1"), k = (gives: Kind["gives"], mime: string,
    ext: string): Kind => ({ gives, mime, ext });
  if (at(0, 3) === "ID3" || (b[0] === 0xff && (b[1] & 0xe6) === 0xe2)) return k("audio", "audio/mpeg", "mp3");
  if (at(0, 4) === "RIFF") return at(8, 4) === "WAVE" ? k("audio", "audio/wav", "wav") : at(8, 4) === "WEBP"
    ? k("image", "image/webp", "webp") : null;
  if (at(0, 4) === "OggS") return k("audio", "audio/ogg", "ogg");
  if (at(0, 4) === "fLaC") return k("audio", "audio/flac", "flac");
  if (at(4, 4) === "ftyp") return at(8, 3) === "M4A" ? k("audio", "audio/mp4", "m4a") : k("video", "video/mp4", "mp4");
  if (b.readUInt32BE?.(0) === 0x1a45dfa3) return k("video", "video/webm", "webm");
  if (at(0, 8) === "\x89PNG\r\n\x1a\n") return k("image", "image/png", "png");
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return k("image", "image/jpeg", "jpg");
  return at(0, 4) === "PK\x03\x04" ? k("file", "application/zip", "zip") : null;
}
function fileOf(buf: Buffer, gives: MoreTool["gives"]) {
  const k = buf.length > 12 ? sniff(buf) : null;
  if (!k || k.gives !== gives) throw odd();
  return { buf, mime: k.mime, ext: k.ext };
}

// ---- câu trả lời là một bảng thông tin nhỏ ----
/** Mã nội bộ và liên kết của hãng không có ích cho người dùng, và liên kết có thể mang khóa tạm: bỏ. */
export function factsOf(j: unknown): MoreFact[] {
  const out: MoreFact[] = [];
  const add = (o: Obj, deep: boolean) => {
    for (const [k, v] of Object.entries(o)) {
      if (out.length >= 40) return;
      if (/(?:^|_)ids?$/i.test(k)) continue;
      const name = plain(human(k), 60);
      if (!name) continue;
      if (typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) out.push({ name, value: v });
      else if (typeof v === "string") {
        const value = /:\/\//.test(v) ? "" : plain(v, 300);
        if (value) out.push({ name, value });
      } else if (deep && isObj(v)) add(v, false);
    }
  };
  if (isObj(j)) add(j, true);
  return out;
}

// ---- khoản giữ trước ----
/** Trừ trước rồi mới xem còn đủ không: nhiều lần bấm cùng lúc cũng không lần nào lọt qua mức của ngày. */
function hold(u: UserRow, credits: number) {
  addSpend(u.id, credits);
  if (isAdmin(u)) return;
  const b = speechBudget(), mine = u.email_verified ? b.user : b.unverified;
  if (spentToday(u.id) <= mine && spentToday() <= speechShared()) return;
  adjustSpend(u.id, -credits);
  const need = credits.toLocaleString("vi-VN");
  throw new SpeechErr(
    `Lần chạy này cần giữ trước ${need} credit, hơn phần bạn còn hôm nay. Mai thử lại, hoặc nhờ quản trị viên.`,
    429, "limit");
}
const told = (r: Response) => Math.max(0, Math.round(Number(r.headers.get("character-cost")) || 0));

// ---- chạy ----
const RUN_KEEP = 10 * 60_000;
const g = globalThis as unknown as { __speechMore?: { runs: Map<string, { at: number; p: Promise<MoreResult> }>;
  asking: Map<string, Promise<Item>> } };
const G = () => (g.__speechMore ??= { runs: new Map(), asking: new Map() });

/** Một lần bấm là một mã run: gửi lại cùng mã thì nhận lại kết quả đầu, không gọi ElevenLabs lần nữa. */
export function runMore(u: UserRow, form: FormData): Promise<MoreResult> {
  const run = text(form, "run", 60), { runs } = G();
  if (!/^[\w-]{8,60}$/.test(run)) throw input("Lần chạy này không có mã. Tải lại trang rồi thử lại.");
  const key = `${u.id}:${run}`, hit = runs.get(key);
  if (hit) return hit.p;
  for (const [k, x] of runs) if (Date.now() - x.at > RUN_KEEP) runs.delete(k);
  const p = start(u, form, run);
  runs.set(key, { at: Date.now(), p });
  // Lần hỏng không giữ: sửa ô rồi bấm lại phải chạy được.
  p.catch(() => { runs.delete(key); });
  return p;
}
const text = (form: FormData, name: string, max: number) => { const v = form.get(name);
  return typeof v === "string" ? v.slice(0, max) : ""; };
async function start(u: UserRow, form: FormData, run: string): Promise<MoreResult> {
  const found = moreDesc(text(form, "tool", 100), isAdmin(u));
  if (found === "unknown") throw new SpeechErr("Không có công cụ này.", 404, "missing");
  if (found === "off") throw new SpeechErr("Công cụ này đang tắt.", 403, "off");
  const { desc } = found;
  if (text(form, "ver", 60) !== desc.ver) {
    throw new SpeechErr("ElevenLabs vừa đổi công cụ này. Tải lại mẫu nhập rồi chạy lại.", 409, "stale");
  }
  const files = filesOf(desc, form), values = valuesOf(desc, form, Object.keys(files));
  const voices = desc.params.filter((p) => p.kind === "voice").flatMap((p) => (values[p.name] ? [String(values[p.name])]
    : []));
  await gateVoices(u, voices);
  if (!(await plan()).connected) throw new SpeechErr("Chưa kết nối được ElevenLabs.", 503, "net");
  const free = turn(u);
  try { return await pay(u, found, run, values, files); } finally { free(); }
}
/**
 * Giá đo được là giá của những lần trước, không phải của tệp hay bài chữ sắp gửi: một lần nặng gấp trăm chỉ lộ ra khi
 * hãng trả lời. Nên mỗi thành viên chạy từng lần một; lần sau thấy đủ số đã tiêu của lần trước rồi mới được giữ tiền.
 */
function turn(u: UserRow): () => void {
  if (isAdmin(u)) return () => {};
  const d = db(), id = crypto.createHash("sha256").update(`more-turn:${u.id}`).digest("hex"), now = Date.now();
  // Máy chủ tắt giữa chừng để lại dòng này: quá thời gian chờ dài nhất thì coi như đã xong.
  d.prepare("DELETE FROM speech_holds WHERE id = ? AND at < ?").run(id, now - 2 * WAIT);
  const { changes } = d.prepare(`INSERT OR IGNORE INTO speech_holds (id, user_id, day, credits, per_min, at, done)
    VALUES (?, ?, ?, 0, 0, ?, 1)`).run(id, u.id, spendDay(), now);
  if (!changes) throw new SpeechErr("Bạn đang có một lần chạy khác. Chờ lần đó xong rồi chạy tiếp.", 409, "busy");
  const free = () => { d.prepare("DELETE FROM speech_holds WHERE id = ? AND at = ?").run(id, now); };
  onCut(free);
  return free;
}
async function pay(u: UserRow, { desc, name, cost }: Exclude<ReturnType<typeof moreDesc>, string>, run: string,
  values: Awaited<ReturnType<typeof valuesOf>>, files: Record<string, File>): Promise<MoreResult> {
  const day = spendDay(), kept = cost ? Math.max(1, Math.round(cost.credits)) : PROJECT_HOLD;
  const old = reserve(u, run);
  if (old) return { item: old };
  let paid = 0, held = 0;
  try {
    // Hết phần hôm nay thì mã của lần bấm cũng được trả lại, để mai bấm tiếp không bị báo là đang chạy.
    hold(u, kept); held = kept;
    const before = cost ? null : await usageNow();
    const { path, r } = await send(desc, values, files);
    paid = told(r);
    if (paid) learnCost(`more:${desc.id}`, desc.id, paid, 1);
    const title = titleOf(desc, name, values, files);
    const meta = { tool: desc.id, toolName: name, run, gives: desc.gives, price: cost ? "known" : "unknown" };
    if (desc.job) {
      const j = await json(r), id = isObj(j) ? j[desc.job.id] : undefined;
      if (typeof id !== "string" || !/^[\w-]{1,100}$/.test(id)) throw odd();
      const at = paid || kept;
      const item = saveItem(u, "more", title, { ...meta, status: "converting", cost: at, ...(paid ? { settled: true }
        : {}), job: desc.job, jobPath: `${path}/${id}` });
      adjustSpend(u.id, at - kept, day);
      return { item };
    }
    const made = await take(u, desc, r, title, meta);
    const real = paid || (cost ? kept : await measured(before, kept, desc.gives));
    adjustSpend(u.id, real - kept, day);
    if (made.item) made.item = updateItem(u, made.item.id, { meta: { cost: real } }) ?? made.item;
    return made;
  } catch (e) {
    // Hãng đã báo số credit thì khoản đó mất thật dù kết quả không dùng được; còn lại thì hoàn đủ.
    adjustSpend(u.id, paid - held, day);
    release(u, run);
    throw e;
  }
}
/**
 * Giá của lần chạy mà hãng không báo: độ tăng của gói, không quá khoản đã giữ (người khác dùng chung khóa). Gói không
 * tăng: xem thông tin thì là miễn phí, còn tạo tệp thì gói có thể chưa kịp tăng nên giữ nguyên khoản đã trừ.
 */
async function measured(before: number | null, kept: number, gives: MoreTool["gives"]): Promise<number> {
  const after = before === null ? null : await usageNow();
  if (after === null) return kept;
  const up = after - before!;
  return up > 0 ? Math.min(up, kept) : gives === "facts" ? 0 : kept;
}
/** Giữ mã run ở cơ sở dữ liệu để tiến trình khác cũng thấy. Trả sản phẩm của lần trước nếu đã có. */
function reserve(u: UserRow, run: string): Item | null {
  const d = db(), id = runKey(u, run);
  // Dòng đã đóng (done = 1, 0 credit): chỉ để giữ mã, không phải một phiên nói để hoàn tiền.
  const { changes } = d.prepare(`INSERT OR IGNORE INTO speech_holds (id, user_id, day, credits, per_min, at, done)
    VALUES (?, ?, ?, 0, 0, ?, 1)`).run(id, u.id, spendDay(), Date.now());
  if (changes) return null;
  const row = d.prepare("SELECT id FROM speech_items WHERE user_id = ? AND kind = 'more' AND meta LIKE ? LIMIT 1")
    .get(u.id, `%"run":"${run}"%`) as { id: string } | undefined;
  const item = row && getItem(u, row.id);
  if (!item) throw new SpeechErr("Lần chạy này đang làm hoặc vừa xong. Chờ một chút rồi xem kết quả.", 409, "busy");
  return item;
}
const runKey = (u: UserRow, run: string) => crypto.createHash("sha256").update(`more:${u.id}:${run}`).digest("hex");
const release = (u: UserRow, run: string) => db().prepare("DELETE FROM speech_holds WHERE id = ?").run(runKey(u, run));

function filesOf(desc: Desc, form: FormData): Record<string, File> {
  const out: Record<string, File> = {};
  for (const [k, f] of form) {
    if (["tool", "ver", "run", "values"].includes(k)) continue;
    const name = k.startsWith("f:") ? k.slice(2) : "", p = desc.params.find((x) => x.name === name);
    if (!name || typeof f === "string" || !p || p.kind !== "file") {
      throw input("Công cụ này không có trường đó.", plain(name || k, 60));
    }
    if (out[name]) throw input("Trường này chỉ nhận một tệp.", name);
    if (!f.size) throw input("Tệp này trống. Chọn tệp khác.", name);
    const max = Math.min(MAX_IN, (p.maxMB ?? 100) * MB);
    if (f.size > max) throw input(`Tệp này lớn hơn ${max / MB} MB.`, name, 413);
    const kinds = (p.accept ?? "").split(",").map((x) => x.trim().split("/")[0]).filter(Boolean);
    if (kinds.length && !kinds.includes(f.type.split("/")[0])) throw input("Trường này không nhận loại tệp đó.", name);
    out[name] = f;
  }
  return out;
}
function valuesOf(desc: Desc, form: FormData, files: string[]) {
  let raw: unknown;
  try { raw = JSON.parse(text(form, "values", MAX_JSON) || "{}"); } catch {
    throw input("Dữ liệu gửi lên không đọc được."); }
  const got = checkValues(desc.params, raw, files);
  if ("why" in got) throw input(got.why, got.field);
  if (desc.some && !files.length && !desc.params.some((p) => (p.kind === "text" || p.kind === "longText")
    && String(got.ok[p.name] ?? "").trim())) throw input("Chọn một tệp hoặc nhập nội dung trước.");
  return got.ok;
}
const titleOf = (desc: Desc, name: string, values: Record<string, unknown>, files: Record<string, File>) => {
  const words = desc.params.find((p) => p.kind === "longText" && values[p.name]);
  return plain(Object.values(files)[0]?.name ?? "", 120) || plain(words ? String(values[words.name]) : "", 80) || name;
};

/** Không theo chuyển hướng: khóa nằm trong header, chỉ được đi tới đúng máy chủ API đã cấu hình. */
async function send(desc: Desc, values: Record<string, string | number | boolean>, files: Record<string, File>) {
  const all = { ...desc.fixed, ...values }, query: typeof all = {}, body: typeof all = {};
  for (const [k, v] of Object.entries(all)) {
    if (k === "voice_id" && desc.path.includes("{voice_id}")) continue;
    (desc.query.includes(k) ? query : body)[k] = v;
  }
  const path = desc.path.replace("{voice_id}", encodeURIComponent(String(all.voice_id ?? "")));
  const init: RequestInit = { method: "POST", redirect: "error" };
  if (desc.form) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(body)) fd.set(k, String(v));
    for (const [k, f] of Object.entries(files)) fd.set(k, f, plain(f.name, 120).replace(/["\\/]/g, "_") || "file");
    init.body = fd;
  } else { init.body = JSON.stringify(body); init.headers = { "content-type": "application/json" }; }
  return { path, r: await el(withQuery(path, query), { ...init, timeout: WAIT }) };
}
const json = async (r: Response): Promise<Json> => {
  try { return JSON.parse((await capped(r, MAX_JSON)).toString("utf8")) as Json; } catch (e) {
    if (e instanceof SpeechErr) throw e;
    console.warn("[speech-more] câu trả lời không phải JSON:", (e as Error).message);
    throw odd();
  }
};
const capped = (r: Response, max: number) => readCapped(r, max).catch((e: Error) => {
  console.warn("[speech-more] không đọc hết câu trả lời:", e.message);
  // Mạng đứt hay hết giờ giữa chừng thì lần sau vẫn tải được; chỉ tệp quá cỡ mới là câu trả lời lạ.
  throw e instanceof TooBig ? odd() : new SpeechErr("Đường truyền đứt giữa chừng. Thử lại sau.", 502, "net");
});
async function take(u: UserRow, desc: Desc, r: Response, title: string, meta: Record<string, unknown>)
  : Promise<MoreResult> {
  if (desc.gives === "facts") {
    const facts = factsOf(await json(r));
    if (!facts.length) throw odd();
    return { facts };
  }
  if (desc.gives === "text") {
    if (!/^text\/plain\b/i.test(r.headers.get("content-type") ?? "")) throw odd();
    const buf = await capped(r, MAX_JSON), words = buf.toString("utf8");
    return { item: saveItem(u, "more", title, { ...meta, status: "done", text: words.slice(0, 20_000) },
      { buf, mime: "text/plain; charset=utf-8", ext: "txt" }) };
  }
  return { item: saveItem(u, "more", title, { ...meta, status: "done" },
    fileOf(await capped(r, MAX_OUT), desc.gives)) };
}

// ---- việc lâu ----
type JobMeta = { status: string; job: Job; jobPath: string; gives: MoreTool["gives"]; cost: number; settled?: boolean;
  toolName: string };
/** Hỏi một việc đang chạy. Chỉ chủ của sản phẩm; xong thì tải kết quả về ngay. */
export async function moreJob(u: UserRow, id: string): Promise<Item> {
  const it = getItem(u, id);
  if (it?.kind !== "more") throw new SpeechErr("Không tìm thấy việc này.", 404, "missing");
  if (it.meta.status !== "converting") return it;
  const { asking } = G();
  let p = asking.get(id);
  if (!p) {
    p = ask(u, it).finally(() => { asking.delete(id); });
    asking.set(id, p);
  }
  return p;
}
function end(u: UserRow, it: Item, error: string): Item {
  const m = it.meta as unknown as JobMeta;
  // Đọc lại: tiến trình khác có thể vừa kết thúc chính việc này.
  if (getItem(u, it.id)?.meta.status === "converting") {
    adjustSpend(u.id, -(m.settled ? 0 : m.cost), spendDay(it.createdAt));
  }
  return updateItem(u, it.id, { meta: { status: "failed", error, ...(m.settled ? {} : { cost: 0, settled: true }) } })
    ?? it;
}
async function ask(u: UserRow, it: Item): Promise<Item> {
  const m = it.meta as unknown as JobMeta;
  let j: Json;
  try { j = await json(await el(m.jobPath, { redirect: "error", timeout: 60_000 })); } catch (e) {
    if (e instanceof SpeechErr && e.status === 404) return end(u, it, "ElevenLabs không còn giữ việc này.");
    if (Date.now() - it.createdAt > GIVE_UP) return end(u, it, "Quá lâu mà ElevenLabs chưa trả kết quả.");
    throw e;
  }
  const o = isObj(j) ? j : {}, status = typeof o.status === "string" ? o.status : "";
  if (m.job.bad.includes(status)) return end(u, it,
    "ElevenLabs không làm được việc này. Thử tệp khác hoặc đổi cài đặt.");
  if (!m.job.done.includes(status)) {
    if (Date.now() - it.createdAt > GIVE_UP) return end(u, it, "Quá lâu mà ElevenLabs chưa trả kết quả.");
    const n = typeof o.progress === "number" ? o.progress : null, part = n === null ? null : n > 1 ? n / 100 : n;
    return part === null || part < 0 || part > 1 ? it : updateItem(u, it.id, { meta: { part } }) ?? it;
  }
  const link = m.job.fetch ? "" : linkIn(o);
  if (!m.job.fetch && !link) return end(u, it, "Kết quả nằm ở nơi Synchro không được phép tải.");
  const later = (e: unknown): Item => {
    if (Date.now() - it.createdAt > GIVE_UP) return end(u, it, "Quá lâu mà Synchro chưa tải được kết quả.");
    throw e;
  };
  let r: Response | null;
  try {
    r = m.job.fetch ? await el(`${m.jobPath}/${m.job.fetch}`, { redirect: "error", timeout: WAIT })
      : await download(link);
  } catch (e) { return later(e); }
  if (!r) return end(u, it, "Kết quả nằm ở nơi Synchro không được phép tải.");
  let file: ReturnType<typeof fileOf>;
  try { file = fileOf(await capped(r, MAX_OUT), m.gives); } catch (e) {
    if (e instanceof SpeechErr && e.code === "net") return later(e);
    return end(u, it, (e as Error).message);
  }
  return updateItem(u, it.id, { meta: { status: "done", part: 1, settled: true }, file }) ?? it;
}
/** Liên kết kết quả đầu tiên nằm đúng ở nơi được phép. Không gửi khóa theo. */
export function linkIn(o: unknown, allow = LINK_PREFIXES): string {
  const todo: unknown[] = [o];
  for (let n = 0; todo.length && n < 300; n++) {
    const x = todo.shift();
    if (typeof x === "string") {
      if (!allow.some((p) => x.startsWith(p)) || x.length > 4000) continue;
      const url = URL.canParse(x) ? new URL(x) : null;
      if (url?.protocol === "https:" && !url.username && !url.password
        && allow.some((p) => url.href.startsWith(p))) return x;
    } else if (x && typeof x === "object") todo.push(...Object.values(x).slice(0, 60));
  }
  return "";
}
/** Tải kết quả bằng GET trơn, không khóa. null: nơi đó chuyển hướng đi chỗ khác, không theo. */
async function download(url: string): Promise<Response | null> {
  const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(WAIT) }).catch((e: Error) => {
    throw new SpeechErr(`Chưa tải được kết quả: ${e.name}`, 502, "net");
  });
  if (r.status >= 300 && r.status < 400) {
    await r.body?.cancel().catch(() => { /* bỏ thân, không có gì để làm thêm */ });
    return null;
  }
  if (!r.ok) throw new SpeechErr(`Chưa tải được kết quả (${r.status}).`, 502, "net");
  return r;
}

/** Tiến trình chính hỏi các việc đang chạy: người dùng đóng trang thì kết quả vẫn được giữ trước khi hãng xóa. */
export async function pollMore() {
  const rows = db().prepare(`SELECT id, user_id FROM speech_items WHERE kind = 'more' AND created_at > ?
    AND meta LIKE '%"status":"converting"%' ORDER BY created_at LIMIT 50`).all(Date.now() - GIVE_UP - DAY) as
    { id: string; user_id: string }[];
  for (const { id, user_id } of rows) {
    const u = getUser(user_id);
    if (!u) continue;
    try {
      const it = await spender.run(u.id, () => moreJob(u, id));
      if (it.meta.status === "converting") continue;
      const { addNotice } = await import("./tasks"), name = String(it.meta.toolName ?? "");
      addNotice(u.id, it.meta.status === "done" ? `${name}: xong` : `${name}: không xong`,
        it.meta.status === "done" ? `"${it.title}" đã lưu trong Speech.` : String(it.meta.error ?? ""));
    } catch (e) { console.warn(`[speech-more] chưa hỏi được việc ${id}:`, (e as Error).message); }
  }
}
const EVERY = 5 * 60_000;
export function scheduleMore(onTick: (name: string, f: (now: number) => void) => void) {
  let at = 0;
  onTick("speech-more", (now) => {
    if (now - at < EVERY) return;
    at = now;
    void pollMore().catch((e: Error) => console.error("[speech-more]", e.message));
  });
}
