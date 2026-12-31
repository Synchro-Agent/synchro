// Giọng của tài khoản ElevenLabs dùng chung: danh sách, ai được dùng giọng nào, và giọng thay khi giọng đã chọn không
// còn. Mã giọng là khóa duy nhất; tên, ngôn ngữ chỉ ghi lại để tìm được giọng gần giống khi hãng hay chủ của nó xóa.
import "server-only";
import { db, getSetting, isAdmin, setSetting, type UserRow } from "./authstore";
import { record } from "./speechfollow";
import { SpeechErr, backfillVoiceOwners, defaultVoice, elJson, hasKey, myVoices, plan, voiceGen, voiceHidden, voiceOut,
  type VoiceOut, type VoiceRaw } from "./speechapi";
import type { Swap } from "../shared/types/speechfollow";

const MIN = 60_000, DAY = 86400_000, NEW = 14 * DAY;
/** Danh sách cũ hơn BEHIND thì đọc lại phía sau trang; cũ hơn STALE thì chờ đọc xong. */
const BEHIND = 2 * MIN, STALE = 10 * MIN, ASK_GAP = MIN;
// Trên globalThis: mỗi route có thể có bản mô-đun riêng mà danh sách phải là một.
const g = globalThis as unknown as { __speechVoices?: { at: number; gen: number; list: VoiceOut[];
  busy: Promise<VoiceOut[]> | null;
  missed: number; asked: Map<string, { at: number; v: VoiceOut | null }>; shelf?: Map<string, string> } };
const G = (): NonNullable<typeof g.__speechVoices> =>
  (g.__speechVoices ??= { at: 0, gen: 0, list: [], busy: null, missed: 0, asked: new Map() });

/** Danh sách giọng. fresh: đọc lại ngay; behind: đưa bản đang có, bản mới về sau. */
export async function voices(o: { fresh?: boolean; behind?: boolean } = {}): Promise<VoiceOut[]> {
  const st = G(), age = Date.now() - st.at;
  if (o.fresh || st.gen !== voiceGen() || age > STALE || !st.list.length) return refresh();
  if (o.behind && age > BEHIND) void refresh().catch((e: Error) => console.warn("[speech] đọc lại giọng:", e.message));
  return st.list;
}
export const forgetVoices = () => { G().at = 0; };
function refresh(): Promise<VoiceOut[]> {
  const st = G(), gen = voiceGen();
  st.busy ??= myVoices().then(({ list, whole }) => {
    st.list = note(list, whole); st.at = Date.now(); st.gen = gen;
    try { backfillVoiceOwners(list); } catch (e) { console.error("[speech] gán chủ giọng cũ", e); }
    return st.list;
  }).finally(() => { st.busy = null; });
  return st.busy;
}

// ---- sổ giọng đã thấy ----
/** n tên, l ngôn ngữ, g giới tính, u kiểu dùng; f lần đầu thấy (không có: có từ trước khi bắt đầu ghi); x đã mất. */
type Seen = { n: string; l: string; g: string; u: string; f?: number; x?: number };
const KEY = "speech_follow_voices", MOST = 1000;
function book(): Record<string, Seen> {
  try { return JSON.parse(getSetting(KEY, "{}")) as Record<string, Seen>; } catch (e) {
    console.error("[speech] sổ giọng không đọc được, ghi lại từ đầu:", (e as Error).message);
    return {};
  }
}
/** Ghi giọng mới, tên mới, và báo giọng đang có người dùng mà không còn nữa. */
function note(list: VoiceOut[], whole: boolean): VoiceOut[] {
  const old = book(), first = !Object.keys(old).length, now = Date.now(), next: Record<string, Seen> = {};
  for (const v of list) {
    const was = old[v.id], f = was ? was.f : first ? undefined : now;
    next[v.id] = { n: v.name, l: v.langCode, g: v.gender, u: v.use, ...(f ? { f } : {}) };
  }
  const lost: string[] = [];
  for (const [id, s] of Object.entries(old)) {
    if (next[id]) continue;
    if (whole && !s.x) lost.push(id);
    next[id] = whole ? { ...s, x: s.x ?? now } : s;
  }
  const keep = Object.entries(next).sort((a, b) => (a[1].x ?? Infinity) - (b[1].x ?? Infinity)).slice(-MOST);
  const text = JSON.stringify(Object.fromEntries(keep));
  if (text !== getSetting(KEY, "")) setSetting(KEY, text);
  if (lost.length) void reportLost(lost.map((id) => [id, old[id]] as const));
  return list.map((v) => ({ ...v, ...(next[v.id].f && now - next[v.id].f! < NEW ? { isNew: true } : {}) }));
}
/** Chỉ báo giọng có người từng dùng trong 60 ngày qua, và chỉ khi hỏi thẳng mã đó hãng cũng nói không còn. */
async function reportLost(lost: (readonly [string, Seen])[]) {
  const used = db().prepare("SELECT 1 FROM speech_items WHERE created_at > ? AND meta LIKE ? ESCAPE '\\' LIMIT 1");
  const seen = lost.filter(([id]) => used.get(Date.now() - 60 * DAY, `%"${id.replace(/[\\%_]/g, "\\$&")}"%`)).slice(0,
    10);
  const gone: Seen[] = [];
  for (const [id, s] of seen) {
    try { if (!(await ask(id))) gone.push(s); } catch (e) {
      console.warn(`[speech] chưa hỏi được giọng "${s.n}" còn không:`, (e as Error).message);
    }
  }
  record(gone.map((s) => ({ kind: "voice" as const, what: "gone" as const,
    text: `Giọng không còn: ${s.n}. Ai đang dùng sẽ được đổi sang giọng gần giống.` })));
}
/** Giọng vừa xóa ngay trong Synchro: không phải tin tức, người xóa đã biết. */
export function voiceDeleted(id: string) {
  const b = book();
  if (b[id]) { b[id].x = Date.now(); setSetting(KEY, JSON.stringify(b)); }
  forgetVoices();
}

// ---- hỏi một mã giọng ----
/** null: hãng nói không có. Mất mạng hay lỗi khác thì ném, vì không biết không phải là không có. */
async function ask(id: string): Promise<VoiceOut | null> {
  const st = G(), hit = st.asked.get(id);
  if (hit && Date.now() - hit.at < ASK_GAP) return hit.v;
  let v: VoiceOut | null = null;
  try { v = voiceOut(await elJson<VoiceRaw>(`/v1/voices/${encodeURIComponent(id)}`, { timeout: 15_000 })); } catch (e) {
    if (!(e instanceof SpeechErr) || !(e.code === "missing" || /voice_(?:not_found|does_not_exist)/.test(e.code
      ?? ""))) throw e;
  }
  if (st.asked.size > 500) st.asked.clear();
  st.asked.set(id, { at: Date.now(), v });
  return v;
}
const MISSING = "Không tìm thấy giọng này. Kiểm tra lại mã, hoặc nhờ người giữ giọng chia sẻ nó.";
/**
 * Tìm một giọng theo mã dán vào. Giọng riêng của người khác trả đúng câu của "không tìm thấy", để không lộ là nó có.
 */
export async function findVoice(u: UserRow, id: string): Promise<VoiceOut> {
  const p = await plan();
  if (!/^[\w-]{3,60}$/.test(id)) throw new SpeechErr(MISSING, 404, "missing");
  const v = (await voices().catch((): VoiceOut[] => [])).find((x) => x.id === id) ?? await ask(id);
  if (!v || (!isAdmin(u) && voiceHidden(v, u.id))) throw new SpeechErr(MISSING, 404, "missing");
  if (v.lib && !p.library) {
    throw new SpeechErr(`Giọng "${v.name}" lấy từ Thư viện, cần gói ElevenLabs Starter trở lên.`, 403, "plan");
  }
  return v;
}

/** Giọng thư viện vừa đưa ra trang: chỉ những giọng này (và giọng của tài khoản) có bản nghe thử qua máy chủ. */
export function noteLibrary(list: VoiceOut[]) {
  const m = (G().shelf ??= new Map());
  for (const v of list) if (v.preview) { m.delete(v.id); m.set(v.id, v.preview); }
  for (const k of m.keys()) { if (m.size <= MOST) break; m.delete(k); }
}
export async function previewUrl(u: UserRow, id: string): Promise<string | null> {
  const v = (await voices()).find((x) => x.id === id);
  if (v) return !isAdmin(u) && voiceHidden(v, u.id) ? null : v.preview;
  return G().shelf?.get(id) ?? null;
}

// ---- quyền ----
/**
 * Giọng riêng đã có chủ chỉ chủ của nó và quản trị viên dùng được, dù biết mã giọng. Câu báo không khẳng định giọng của
 * ai: chủ suy từ lịch sử có thể sai, người tạo thật cần biết nhờ quản trị viên gán lại. Mã "voice": đọc to bỏ giọng đã
 * lưu, đọc bằng giọng mặc định.
 */
export async function gateVoices(u: UserRow, ids: string[]) {
  if (isAdmin(u) || !ids.length) return;
  const list = await voices().catch((): VoiceOut[] => []);
  for (const id of ids) {
    const v = list.find((x) => x.id === id);
    if (v && voiceHidden(v, u.id)) throw notYours();
  }
}
const notYours = () => new SpeechErr(
  "Giọng này chưa được gán cho tài khoản của bạn. Hãy chọn giọng khác, hoặc nhờ quản trị viên gán lại nếu đây là giọng bạn đã tạo.",
  403, "voice");
/** Giọng người này chọn được với gói hiện tại. */
async function open(u: UserRow): Promise<VoiceOut[]> {
  const [p, list] = await Promise.all([plan(), voices().catch((): VoiceOut[] => [])]);
  // Giọng riêng của người khác không bao giờ được tự chọn, kể cả cho quản trị viên.
  return list.filter((v) => (p.library || !v.lib) && !voiceHidden(v, u.id));
}

// ---- giọng của một lời gọi ----
export type Hint = { lang?: string; name?: string; text?: string };
/** Giọng gần giống nhất: cùng ngôn ngữ, rồi giới tính, rồi kiểu dùng; không có cùng ngôn ngữ thì giọng mặc định. */
async function stand(u: UserRow, id: string, hint: Hint): Promise<{ id: string; name: string; was: string }> {
  const list = (await open(u)).filter((v) => v.id !== id), s = book()[id];
  const lang = (s?.l || hint.lang || "").toLowerCase().slice(0, 2);
  const same = lang ? list.filter((v) => v.langCode.toLowerCase().startsWith(lang)) : [];
  const score = (v: VoiceOut) => (s && v.gender === s.g ? 2 : 0) + (s && v.use === s.u ? 1 : 0);
  const best = [...same].sort((a, b) => score(b) - score(a))[0];
  const to = best?.id ?? defaultVoice(list, hint.text ?? "", u.id);
  return { id: to, name: list.find((v) => v.id === to)?.name ?? "Giọng mặc định",
    was: s?.n || hint.name || "Giọng đã chọn" };
}
/**
 * Giọng thật sự dùng cho một lời gọi. Trống: giọng mặc định. swap: giọng đã chọn không còn hay gói không cho, đã đổi.
 * Không hỏi được hãng thì dùng nguyên mã đã chọn: mất mạng không phải là mất giọng.
 */
export async function voiceFor(u: UserRow, want: string, hint: Hint = {}): Promise<{ id: string; swap?: Swap }> {
  if (!want) return { id: defaultVoice(await open(u), hint.text ?? "", u.id) };
  await gateVoices(u, [want]);
  const p = await plan(), st = G();
  let list: VoiceOut[];
  try {
    list = await voices();
    if (!list.some((v) => v.id === want) && Date.now() - st.missed > ASK_GAP) { st.missed = Date.now();
      list = await voices({ fresh: true }); }
  } catch (e) { console.warn("[speech] dùng nguyên giọng đã chọn, chưa đọc được danh sách:", (e as Error).message);
    return { id: want }; }
  let v = list.find((x) => x.id === want) ?? null;
  if (!v) {
    try { v = await ask(want); } catch (e) {
      console.warn("[speech] dùng nguyên giọng đã chọn, chưa hỏi được:", (e as Error).message);
      return { id: want };
    }
    if (v && !isAdmin(u) && voiceHidden(v, u.id)) throw notYours();
  }
  if (v && (p.library || !v.lib)) return { id: want };
  return replaceVoice(u, want, { ...hint, name: v?.name ?? hint.name }, v ? "plan" : "gone");
}
/** Hãng vừa trả "không có giọng này" giữa một lời gọi, hay gói không cho: chọn giọng thay. */
export async function replaceVoice(u: UserRow, id: string, hint: Hint, why: Swap["why"] = "gone"): Promise<{ id: string;
  swap: Swap }> {
  const to = await stand(u, id, hint);
  return { id: to.id, swap: { kind: "voice", from: to.was, to: to.name, toId: to.id, why } };
}

/** Theo lịch, cùng lượt đọc model: gói và giọng có thể đổi khi không ai mở trang. */
export async function accountTick() {
  if (!hasKey()) return;
  await plan({ fresh: true });
  await refresh();
}
