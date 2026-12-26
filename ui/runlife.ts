// Vòng đời một lượt trả lời ở trình duyệt, phần không dính React (Home gọi, tests/api/runlife.test.mjs kiểm từng
// hàm): tin nhắn thêm giữa lượt, tin chờ gửi (giữ qua lần tải lại trang), tin dở vì trang đóng trước khi lượt bắt
// đầu, và so với bản của máy chủ khi thiết bị khác đã làm tiếp cùng một lượt.
import type { Chat, Msg } from "./store";
import type { Queued } from "./worklog";
import { scopedFor } from "./userscope";
import { userKeys } from "../shared/chatmerge";
import type { SteerMeta } from "../shared/steer";

/** Tin chờ của đoạn chat, có thể kèm tệp và skill đã chọn. */
export type ChatQueued = Queued & Omit<SteerMeta, "id">;

// ---- Tin nhắn thêm ("steer") ----

/** Lượt mới chỉ nói, chưa dùng công cụ nào: lời đó chính là câu trả lời, không phải nhật ký. Để trong nhật ký thì phần
 * đóng lại chỉ còn dòng "Đã xong" và hàng nút, không có chữ. */
const asAnswer = (m: Msg): Msg => (!m.text.trim() && m.parts?.length && m.parts.every((p) => p.k === "say")
  ? { ...m, text: m.parts.map((p) => (p.k === "say" ? p.text : "")).join("\n\n"), parts: undefined } : m);
/** Mới vài chữ, chưa trọn câu nào. */
const unsaid = (t: string) => t.trim().length < 40 && !/[.!?…:。？！]\s*$/.test(t.trim());

/** Model đã nhận tin nhắn thêm: đóng phần trả lời trước, hiện tin của người dùng, phần tiếp theo của lượt nằm ở câu
 * trả lời mới bên dưới. Lượt nối lại phát lại mọi bước từ đầu: bước cũ hơn seq đã thấy thì bỏ qua. Tin giữ số bước
 * (seq) để hai thiết bị cùng xem một lượt nhận ra đó là một tin, không phải hai (shared/chatmerge.ts userKey). */
export function addSteer(ms: Msg[], ev: { seq: number; text: string }, now = Date.now()): Msg[] {
  const was = ms[ms.length - 1], last = was && asAnswer(was);
  if (!last || last.role !== "ai" || (last.seq ?? 0) >= ev.seq) return ms;
  const said: Msg = { role: "user", text: ev.text, time: now, steer: true, seq: ev.seq };
  // Tin tới trước khi model kịp viết hay làm gì (lượt CLI bị cắt ngay): đóng câu trả lời đó sẽ để lại một tin rỗng
  // chỉ có hàng nút. Chuyển nguyên câu trả lời đang chạy xuống dưới tin nhắn thêm.
  const blank = (last === was ? !last.text.trim() : unsaid(last.text))
    && !last.parts?.length && !last.plan?.length && !last.outs?.length
    && !last.tools?.length && !last.skills?.length && !last.libs?.length;
  if (blank) return [...ms.slice(0, -1), said, { ...was, seq: ev.seq }];
  return [...ms.slice(0, -1),
    { ...last, done: true, prog: undefined, tok: undefined, run: undefined, seq: ev.seq }, said,
    { role: "ai", text: "", time: now, run: last.run, seq: ev.seq }];
}
/** Bước "added", tới ngay sau tin vừa ghép: tệp và skill của tin đó (ref: số bước của tin). null: bước hỏng. */
export function addedOf(ev: { text: string }): (SteerMeta & { ref: number }) | null {
  try { return JSON.parse(ev.text) as SteerMeta & { ref: number }; }
  catch (e) { console.warn("[chat] phần đi kèm của tin nhắn thêm hỏng", e); return null; }
}
/** Gắn tệp và skill vào tin đã ghép: để hiện, và để các lượt sau gửi lại tệp. Thiết bị khác đang xem không có tin trong
 * hàng chờ, chỉ biết tệp qua bước này. */
export function withAdded(ms: Msg[], a: SteerMeta & { ref: number }): Msg[] {
  const k = ms.map((m) => (m.steer ? m.seq : 0)).lastIndexOf(a.ref);
  return k < 0 ? ms : ms.map((m, i) => (i === k ? { ...m, files: a.files, fids: a.fids, pick: a.pick } : m));
}
const isSteer = (q: Queued, chat: number) => q.chat === chat && q.mode === "steer";
/** Bỏ khỏi hàng chờ đúng một tin vừa được ghép (hai tin giống chữ nhau là hai tin). Tin có tệp hay skill thì nhận theo
 * mã (withAdded): nhiều tin chỉ có tệp mang cùng một câu mặc định, và tệp tải xong trước thì tin đó tới model trước. */
export function steered<Q extends ChatQueued>(q: Q[], chat: number, text: string): Q[] {
  const k = q.findIndex((x) => isSteer(x, chat) && x.text === text && !x.files?.length && !x.pick?.length);
  return k < 0 ? q : q.filter((_, i) => i !== k);
}
/** Lượt đã xong mà tin chưa kịp ghép: gửi thành lượt tiếp theo. */
export const steersLater = <Q extends Queued>(q: Q[], chat: number): Q[] =>
  (q.some((x) => isSteer(x, chat)) ? q.map((x) => (isSteer(x, chat) ? { ...x, mode: "later" as const } : x)) : q);
/** Người dùng bấm Dừng: tin họ muốn ghép vào việc đang làm mà phải chờ thành lượt riêng cũng thôi gửi, về ô soạn cùng
 * các tin đang chờ ghép. Tin họ tự chọn gửi sau khi xong thì giữ nguyên. */
export const holdLater = <Q extends Queued>(q: Q[], chat: number): Q[] =>
  q.map((x) => (x.chat === chat && x.mode === "later" && !x.meant ? { ...x, mode: "steer" as const } : x));
/** Tin nhắn thêm model chưa kịp đọc mà máy chủ trả kèm kết quả của lượt, kể cả lượt lỗi (server/runs/store-sqlite.ts
 * finish ghi steer vào kết quả lỗi y như kết quả thường). */
export const unreadSteers = (data: Record<string, unknown> | undefined): string[] =>
  (Array.isArray(data?.steer) ? data.steer.filter((t): t is string => typeof t === "string") : []);
/** Tệp và skill của các tin đó, cùng thứ tự. */
export const unreadMeta = (data: Record<string, unknown> | undefined): (SteerMeta | null)[] =>
  (Array.isArray(data?.steerMeta) ? data.steerMeta as (SteerMeta | null)[] : []);
/** Tin máy chủ trả lại chưa dùng (left) mà trang này không có trong hàng chờ: do thẻ khác, thiết bị khác hay chính
 * thẻ này trước khi bị đóng gửi vào lượt. */
export function strayTexts(q: Queued[], chat: number, left: string[]): string[] {
  const own = q.filter((x) => x.chat === chat).map((x) => x.text);
  return left.filter((t) => { const k = own.indexOf(t); if (k >= 0) own.splice(k, 1); return k < 0 && !!t.trim(); });
}

// ---- Tin chờ gửi qua lần tải lại trang ---- sessionStorage: theo từng thẻ, nên hai thẻ của một trình duyệt không
// cùng gửi một tin.
const QKEY = "queued";
/** Ghi hàng chờ của thẻ này. Đoạn chat ẩn danh không bao giờ được ghi xuống. */
export function keepQueue(uid: string, q: ChatQueued[], chats: Chat[]) {
  const inc = new Set(chats.filter((c) => c.inc).map((c) => c.id)), keep = q.filter((x) => !inc.has(x.chat));
  try {
    if (keep.length) sessionStorage.setItem(scopedFor(uid, QKEY), JSON.stringify(keep));
    else sessionStorage.removeItem(scopedFor(uid, QKEY));
  } catch (e) { console.warn("[queue] không giữ được tin chờ gửi qua lần tải lại trang", e); }
}
/** Hàng chờ của lần mở trước. Đoạn chat không còn thì bỏ tin chờ của nó. */
export function readQueue(uid: string, chats: Chat[]): ChatQueued[] {
  let list: unknown;
  try { list = JSON.parse(sessionStorage.getItem(scopedFor(uid, QKEY)) ?? "[]"); } catch { return []; } // bản ghi hỏng
  const has = new Set(chats.map((c) => c.id));
  const good = (x: ChatQueued) => !!x && typeof x.text === "string" && has.has(x.chat)
    && (x.mode === "steer" || x.mode === "later");
  return Array.isArray(list) ? list.filter(good) : [];
}
/** Tin chờ gửi được ngay: đoạn chat đã đọc xong, không có lượt đang chạy hay sắp nối lại (attach). */
export function nextQueued(q: ChatQueued[], chats: Chat[], running: ReadonlySet<number>, known: ReadonlySet<string>) {
  return q.find((x) => {
    if (x.mode !== "later" || running.has(x.chat)) return false;
    const c = chats.find((y) => y.id === x.chat);
    return !c || (!c.stub && !runToJoin(c, known));
  });
}

// ---- Nối vào lượt đang chạy ----

/** Mã lượt cần nối vào: câu trả lời cuối còn mã lượt (mọi đường hoàn tất đều xóa mã này) mà trang này chưa từng theo
 * dõi lượt đó. known: mọi lượt trang này đã theo dõi, kể cả đã xong hay đã dừng, để không nối lại lần hai. */
export function runToJoin(c: Chat, known: ReadonlySet<string>): string | null {
  const last = c.stub ? undefined : c.msgs[c.msgs.length - 1];
  return last?.role === "ai" && last.run && !known.has(last.run) ? last.run : null;
}

/** Thiết bị khác đã trả lời thẻ duyệt và lượt đi tiếp ở đó: bản máy chủ có đủ tin của người dùng ở đây, và câu trả
 * lời cuối đã xong hoặc mang mã lượt mà trang này chưa từng thấy. Trả tin nhắn của bản đó, null: chưa có gì mới. */
export function movedOn(mine: Msg[], theirs: Msg[] | undefined, known: ReadonlySet<string>): Msg[] | null {
  const last = theirs?.[theirs.length - 1];
  if (!theirs || !last || last.role !== "ai") return null;
  // "Thử lại" giữ nguyên tin của người dùng: câu trả lời cũ còn ở máy chủ (bản mới chưa kịp đẩy) không phải là tin
  // mới.
  if (last.time < (mine[mine.length - 1]?.time ?? 0)) return null;
  const have = new Set(userKeys(theirs));
  if (!userKeys(mine).every((k) => have.has(k))) return null;
  return (last.run ? !known.has(last.run) : last.dur !== undefined || !!last.failed || !!last.stopped) ? theirs : null;
}

// ---- Tin dở vì trang đóng trước khi lượt bắt đầu ----

/** Không lần tải lên hay đọc tệp nào lâu hơn chừng này (ui/filestate.ts AV_TIMEOUT_MS): quá mốc là tin dở, ở máy nào
 * cũng vậy. */
const WAIT_MAX = 20 * 60_000;
export const PAGE_CLOSED_FILES =
  "Tin này chưa được gửi vì trang đóng khi tệp còn đang tải lên. Hãy đính kèm lại tệp rồi gửi.";
export const PAGE_CLOSED = "Trang đóng trước khi câu trả lời kịp bắt đầu. Bấm Thử lại để gửi lại.";
const bare = (m: Msg) => m.role === "ai" && !m.text.trim() && !m.run && !m.parts?.length && !m.plan?.length
  && !m.outs?.length && !m.trace?.length && !m.orch && !m.failed && !m.stopped && m.dur === undefined;
/** Câu trả lời trống của một tin chưa từng thành lượt: null nếu không phải, còn không thì tin nhắn đã ghi rõ lý do.
 * dead: lượt của chính trình duyệt này mà trang gửi nó không còn mở (deadWaits). Không thì có thể một thẻ hay thiết
 * bị khác vẫn đang tải tệp lên, chỉ báo khi đã quá lâu. */
export function failBare(c: Chat, dead: ReadonlySet<string>, now = Date.now()): Msg[] | null {
  const last = c.stub || c.inc ? undefined : c.msgs[c.msgs.length - 1], u = c.msgs[c.msgs.length - 2];
  if (!last || u?.role !== "user" || !bare(last)) return null;
  if (!dead.has(waitKey(c.id, last.time)) && now - last.time < WAIT_MAX) return null;
  const err = u.files?.some((f) => !u.fids?.[f]) ? PAGE_CLOSED_FILES : PAGE_CLOSED;
  return [...c.msgs.slice(0, -1), { ...last, done: true, failed: true, err }];
}

// Dấu "đang chuẩn bị gửi" nằm ở localStorage (mọi thẻ cùng thấy) kèm một khóa Web Locks giữ tới khi lượt bắt đầu:
// trang đóng thì trình duyệt tự nhả khóa, nên còn dấu mà không còn khóa nghĩa là không còn ai gửi tin đó nữa.
const WKEY = "sendWait", LOCK = "synchro-send:";
const waitKey = (chat: number, time: number) => `${chat}:${time}`;
const readWaits = (uid: string): string[] => {
  try { const v = JSON.parse(localStorage.getItem(scopedFor(uid, WKEY)) ?? "[]"); return Array.isArray(v) ? v : []; }
  catch { return []; } // bản ghi hỏng: coi như không có, tin dở vẫn được báo khi quá WAIT_MAX
};
const saveWaits = (uid: string, l: string[]) => {
  try {
    if (l.length) localStorage.setItem(scopedFor(uid, WKEY), JSON.stringify(l.slice(-50)));
    else localStorage.removeItem(scopedFor(uid, WKEY));
  } catch (e) { console.warn("[send] không ghi được dấu đang gửi", e); }
};
const locks = () => (typeof navigator === "undefined" ? undefined : navigator.locks);
/** Bắt đầu chuẩn bị gửi (tải tệp lên, đọc tệp, gọi máy chủ). Trả hàm gọi khi lượt đã bắt đầu, lỗi hay bị dừng. */
export function holdWait(uid: string, chat: number, time: number): () => void {
  const key = waitKey(chat, time);
  saveWaits(uid, [...readWaits(uid).filter((k) => k !== key), key]);
  let free = () => {};
  const held = new Promise<void>((y) => { free = y; });
  locks()?.request(LOCK + key, () => held).catch((e: unknown) => console.warn("[send] không giữ được khóa", e));
  return () => { free(); saveWaits(uid, readWaits(uid).filter((k) => k !== key)); };
}
/** Các tin của trình duyệt này đang chuẩn bị gửi dở mà trang gửi chúng đã đóng. */
export async function deadWaits(uid: string): Promise<Set<string>> {
  const all = readWaits(uid);
  if (!all.length) return new Set();
  let held = new Set<string | undefined>();
  try { held = new Set((await locks()?.query())?.held?.map((l) => l.name)); }
  catch (e) { console.warn("[send] không hỏi được khóa", e); }
  return new Set(all.filter((k) => !held.has(LOCK + k)));
}
/** Bỏ dấu của các đoạn chat đã xét (đọc xong thân) hay không còn; đoạn chưa đọc tới thì giữ dấu cho lần sau. */
export function dropWaits(uid: string, dead: ReadonlySet<string>, chats: Chat[]) {
  if (!dead.size) return;
  const stub = new Set(chats.filter((c) => c.stub).map((c) => String(c.id)));
  saveWaits(uid, readWaits(uid).filter((k) => !dead.has(k) || stub.has(k.split(":")[0])));
}
