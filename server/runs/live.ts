// Lượt chat / tác vụ đang chạy trong tiến trình này (kho SQLite của RunService): chữ model đang viết, bộ hủy, hộp thư nhắn thêm,
// và ngữ cảnh lượt (AsyncLocalStorage) để vòng lặp công cụ gọi progress / delta / runSignal… mà không cần truyền mã lượt đi khắp nơi.
import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { noteFirstToken } from "../tracing";
import { appliedDelta } from "../../shared/turnctx";
import { dropSeen } from "../../shared/patchheal";
import { StoreView } from "./registry";
import type { SteerMeta } from "../../shared/steer";
import { stageText, type Stage } from "../../shared/stage";
import type { Added, Delta, PublicRun, RunEvent } from "./types";

// Người đang theo dõi từng lượt (các kết nối SSE); toàn cục để sống qua lần nạp lại module khi phát triển.
type Msg = { event?: RunEvent; done?: PublicRun; delta?: Delta; moved?: true; stage?: Stage };
export type Live = { store: "sqlite"; at?: number; s: number; text: string; ctl: AbortController; conv: string | null; uid: string; inbox: string[]; onMsg?: Set<() => void>; step?: AbortController;
  // Tin nhắn thêm đã đưa cho model trong lượt (takenInbox).
  taken?: string[];
  // Hộp thư chỉ giữ chữ model đọc. Tin kèm tệp / skill thì chữ đó dài hơn chữ người dùng gõ: tra lại ở đây lúc ghi
  // nhật ký và lúc trả tin chưa đọc về trình duyệt.
  added?: Added[]; onAdded?: (ask: string, text: string) => void;
  // Lượt này mở được skill nào (offerSkills); model đang chạy có đọc được tin giữa lượt không (lateInbox).
  skills?: ReadonlySet<string>; late?: boolean;
  tools?: number; toolsTaken?: number; toolWaiters?: (() => void)[];
  // Giai đoạn chờ (stage): bản mới nhất, từ lúc nào; bản và lúc đã phát; hẹn phát. toolRan: lượt đã dùng công cụ.
  stage?: Stage; stageAt?: number; staged?: Stage; stagedAt?: number; stageT?: ReturnType<typeof setTimeout>;
  toolRan?: boolean;
  // Lần ghi gần nhất của chữ đang viết xuống đĩa (keepPartials).
  kept?: { at: number; s: number; n: number };
  // Phần đã xong của lượt luôn hiện trước chữ của bước đang viết (pinLive); việc chạy khi một artifact đóng thẻ.
  // skip: số chữ đầu của bước đang viết đã nằm trọn trong phần ghim.
  pin?: string; skip?: number; onArt?: (text: string) => void; onArtOpen?: () => void;
  // Đã nhường cho bản mới (handOver): tiến trình này không ghi gì về lượt nữa.
  moved?: boolean;
  // Lọc dòng ghi chú "Đã áp dụng …" kiểu cũ ngay trên luồng trực tiếp của lượt chat: raw = chữ thô model đã viết ở bước này; applied = đã gặp từ khóa
  // ("áp dụng" / "applied") nên bắt đầu lọc; text giữ bản đã lọc (đúng cái liveNow/liveText trả về). kind = loại lượt (chỉ chat mới lọc).
  kind?: string; raw?: string; applied?: boolean };
const g = globalThis as unknown as { __synchroRunSubs?: Map<string, Set<(e: Msg) => void>> };
const subs = (g.__synchroRunSubs ??= new Map());
// Lượt đang chạy trong tiến trình này: chữ đang viết (để người mở lại trang thấy ngay phần đã có) và bộ hủy. Nằm trong bản đồ lượt chung (registry.ts).
export const live = new StoreView<Live>("sqlite");
export const notify = (id: string, m: Msg) => { for (const f of subs.get(id) ?? []) try { f(m); } catch {} };
export function watch(id: string, f: (m: Msg) => void) {
  const s = subs.get(id) ?? subs.set(id, new Set()).get(id)!;
  s.add(f);
  return () => { s.delete(f); if (!s.size) subs.delete(id); };
}

// Tiến độ của lượt đang chạy: toolLoop gọi progress(...) mà không cần truyền id đi khắp nơi.
// Toàn cục: mỗi route của Next được đóng gói riêng; cầu nối MCP (route khác) chạy công cụ trong ngữ cảnh lượt của route chat.
const gsc = globalThis as unknown as { __synchroRunScope?: AsyncLocalStorage<{ id: string }> };
export const scope = (gsc.__synchroRunScope ??= new AsyncLocalStorage<{ id: string }>());
/** Lượt đang chạy ở ngữ cảnh hiện tại (null nếu không có). */
export const currentRun = () => scope.getStore()?.id ?? null;
/** Chạy f trong ngữ cảnh của lượt id (cầu nối MCP nhận lời gọi công cụ ngoài lượt: progress, takeInbox vẫn ghi đúng lượt). */
export const inRun = <T>(id: string | null, f: () => T): T => (id ? scope.run({ id }, f) : f());
/** Lượt hiện tại đã chạy bao lâu kể từ lúc được tạo (null: không ở trong lượt bền, ví dụ việc phụ). */
export const runAge = (): number | null => { const s = scope.getStore(), at = s && live.get(s.id)?.at; return at ? Date.now() - at : null; };
/** Chữ đang viết của lượt (null nếu lượt không chạy trong tiến trình này). */
export const liveText = (id: string) => { const l = live.get(id); return l ? { s: l.s, text: shownOf(l) } : null; };
const lead = (l: Live) => (l.pin ? `${l.pin}\n\n` : "");
/** Chữ người theo dõi thấy: phần đã ghim rồi tới bước đang viết. Bước đang viết còn chứa chính khối vừa ghim (chưa sang
 *  bước mới) thì khối đó chỉ hiện một lần. */
export function shownOf(l: Pick<Live, "pin" | "skip" | "text">): string {
  if (!l.pin) return l.text;
  return `${l.pin}\n\n${dropSeen(blocksOf(l.pin), l.text.slice(l.skip ?? 0))}`;
}
const blocksOf = (t: string) => t.match(/<artifact\b[^>]*>[\s\S]*?<\/artifact>/gi) ?? [];
/**
 * Giữ phần đã làm xong trên màn hình suốt lượt: artifact viết giữa lượt, câu trả lời đang chờ soát. Không có nó thì
 * lời gọi công cụ kế tiếp xóa cả bộ slide vừa viết xong khỏi khung chat cho tới cuối lượt. Mỗi lần gọi thay bản ghim
 * trước; chữ rỗng thì bỏ ghim. Có hiệu lực từ bước mới (deltaStep) và cho người mở lại trang. liveNow không gồm phần
 * ghim: nơi khác đọc nó như chữ của riêng bước đang viết.
 */
export function pinLive(text: string) {
  const s = scope.getStore(), l = s && live.get(s.id);
  if (!l) return;
  l.pin = text.trim() || undefined;
  const now = l.text.trim();
  l.skip = now && l.pin?.includes(now) ? l.text.length : 0;
}
/** Gọi f mỗi khi model viết xong một artifact (thẻ đóng vừa tới), với chữ của bước tới hết thẻ đó. */
export function onArtDone(f: (text: string) => void) {
  const s = scope.getStore(), l = s && live.get(s.id);
  if (l) l.onArt = f;
}
/** Gọi f một lần, khi model bắt đầu viết artifact đầu tiên. */
export function onArtOpen(f: () => void) {
  const s = scope.getStore(), l = s && live.get(s.id);
  if (l) l.onArtOpen = f;
}
const ART_END = "</artifact>", ART_OPEN = "<artifact ";
/** Thẻ mở / đóng artifact nằm trong mẩu chữ vừa thêm (hay vắt qua mép mẩu trước). */
function artTags(l: Live, before: number) {
  if (l.onArtOpen && l.text.indexOf(ART_OPEN, Math.max(0, before - ART_OPEN.length + 1)) >= 0) {
    const f = l.onArtOpen;
    l.onArtOpen = undefined;
    try { f(); } catch (e) { console.warn("[runs] việc chạy khi artifact mở bị lỗi:", (e as Error).message); }
  }
  if (!l.onArt) return;
  for (let i = l.text.indexOf(ART_END, Math.max(0, before - ART_END.length + 1)); i >= 0;
    i = l.text.indexOf(ART_END, i + 1)) {
    try { l.onArt(l.text.slice(0, i + ART_END.length)); }
    catch (e) { console.warn("[runs] việc chạy khi artifact xong bị lỗi:", (e as Error).message); }
  }
}
/** Lượt đang chạy của một đoạn chat (để người xem chung nhận chữ đang viết). */
export const liveRunOf = (uid: string, conv: string) => { for (const [id, l] of live) if (l.uid === uid && l.conv === conv) return id; return null; };
/** Chữ đã viết ở bước hiện tại của lượt đang chạy (dùng khi người dùng bấm Dừng giữa chừng). */
export const liveNow = () => { const s = scope.getStore(); return s ? live.get(s.id)?.text ?? "" : ""; };
/** Tín hiệu hủy của lượt đang chạy: truyền vào mọi lời gọi model, connector, chạy code. */
export const runSignal = (): AbortSignal | undefined => { const s = scope.getStore(); return s ? live.get(s.id)?.ctl.signal : undefined; };
// Lời gọi chạy thẳng ở /api/llm không có lượt bền nào: tín hiệu là của chính kết nối. Không gộp vào runSignal vì nơi khác dùng nó để biết có lượt bền (ghi tiến trình, hiện chữ dần).
const gst = globalThis as unknown as { __synchroSyncStop?: AsyncLocalStorage<AbortSignal> };
const syncStop = (gst.__synchroSyncStop ??= new AsyncLocalStorage<AbortSignal>());
export const withStop = <T>(signal: AbortSignal, f: () => T): T => syncStop.run(signal, f);
/** Tín hiệu dừng lời gọi model: của lượt bền, hoặc của kết nối khi chạy thẳng. */
export const turnSignal = (): AbortSignal | undefined => runSignal() ?? syncStop.getStore();
/** Tín hiệu của một lần gọi model trong lượt: hủy khi lượt bị dừng, hoặc khi người dùng nhắn thêm (model đang viết dở thì dừng bước
 *  đó để đọc tin mới ngay, không phải chờ hết câu trả lời). */
export function stepSignal(): AbortSignal | undefined {
  const s = scope.getStore(), l = s && live.get(s.id);
  if (!l) return undefined;
  const c = new AbortController();
  if (l.ctl.signal.aborted) c.abort(); else l.ctl.signal.addEventListener("abort", () => c.abort(), { once: true });
  l.step = c;
  return c.signal;
}
/** Bước gọi model vừa bị ngắt vì người dùng nhắn thêm (không phải nút Dừng). */
export function steered(): boolean {
  const s = scope.getStore(), l = s && live.get(s.id);
  return !!l && !l.ctl.signal.aborted && !!l.step?.signal.aborted && l.inbox.length > 0;
}
/** Chữ model vừa viết (không ghi vào cơ sở dữ liệu, chỉ gửi cho người đang theo dõi). */
export function delta(t: string) {
  const s = scope.getStore(), l = s && live.get(s.id);
  if (!l || !t) return;
  noteFirstToken();
  if (l.stage) dropStage(l);
  const before = l.text.length;
  // Lượt chat: dòng "Đã áp dụng hướng dẫn của bạn: “…”" model đôi khi bắt chước (thấy trong lịch sử cũ) từng lộ hướng dẫn cá nhân trên luồng trực tiếp
  // trước khi bản cuối được làm sạch. Lọc ngay ở đây để không ai thấy nó, kể cả trong giây truyền chữ. Các loại lượt khác giữ nguyên (nhanh, không lọc).
  if (l.kind === "chat") {
    l.raw = (l.raw ?? "") + t;
    if (!l.applied && /áp dụng|applied/i.test(l.text.slice(-8) + t)) l.applied = true;
    if (l.applied) {
      const d = appliedDelta(l.text, l.raw);
      l.text = d.text;
      if (d.reset) notify(s!.id, { delta: { s: l.s, t: lead(l) + d.t, reset: true } });
      else if (d.t) notify(s!.id, { delta: { s: l.s, t: d.t } });
      artTags(l, Math.min(before, l.text.length));
      return;
    }
    l.text = l.raw;
    notify(s!.id, { delta: { s: l.s, t } });
    artTags(l, before);
    return;
  }
  l.text += t;
  notify(s!.id, { delta: { s: l.s, t } });
  artTags(l, before);
}
// ---- giai đoạn chờ ----
// Chuẩn bị và khởi động thường xong trong chớp mắt: chỉ nói ra khi chúng kéo dài, để dòng trạng thái không nhấp nháy.
const STAGE_HOLD: Record<Stage["p"], number> = { prep: 600, start: 250, sent: 0, think: 0 };
// Số token suy nghĩ tới dồn dập: phát thưa để không dội khung vào mọi trình duyệt đang xem.
const STAGE_GAP = 500;
/** Lượt đang chờ ở đâu, phát cho người đang xem ngay khi biết. Chỉ khi bước này chưa có chữ nào; không ghi vào nhật ký
 *  lượt và không tính là chữ đầu tiên (noteFirstToken). */
export function stage(st: Stage) {
  const s = scope.getStore(), l = s && live.get(s.id);
  if (!l || l.moved || l.text) return;
  // Đã dùng công cụ: tên công cụ nói rõ hơn "đang khởi động", "đã nhận yêu cầu"; chỉ lúc model nghĩ tiếp mới đổi dòng.
  if (l.toolRan && st.p !== "think") return;
  const now = Date.now(), was = l.stage;
  if (was?.p !== st.p || was.who !== st.who) l.stageAt = now;
  l.stage = st;
  clearTimeout(l.stageT);
  const say = () => {
    if (live.get(s!.id) !== l || l.moved || !l.stage) return;
    const { p, who, n } = l.stage, o = l.staged;
    if (o && o.p === p && o.who === who && o.n === n) return;
    l.staged = l.stage; l.stagedAt = Date.now();
    notify(s!.id, { stage: l.stage });
  };
  const wait = Math.max(l.stageAt! + STAGE_HOLD[st.p], (l.stagedAt ?? 0) + STAGE_GAP) - now;
  if (wait <= 0) { say(); return; }
  l.stageT = setTimeout(say, wait);
  l.stageT.unref?.();
}
function dropStage(l: Live) { clearTimeout(l.stageT); l.stage = l.staged = undefined; }
/** Bước vừa ghi vào nhật ký (công cụ, ghi chú) mới hơn giai đoạn đang chờ phát: bỏ giai đoạn đó. */
export function stepOverStage(id: string, kind: RunEvent["kind"], text: string) {
  const l = live.get(id);
  if (!l) return;
  if (kind === "tool") l.toolRan = true;
  if (/^(step|tool|note|ask)$/.test(kind) && l.stage && stageText(l.stage) !== text) dropStage(l);
}
/** Giai đoạn đã phát gần nhất, cho người vừa mở (lại) kết nối. */
export const liveStage = (id: string): Stage | undefined => live.get(id)?.staged;
// Claude Code: chữ model viết đi qua luồng đầu ra của CLI, còn lời gọi công cụ đi qua cầu nối MCP (HTTP) — hai đường riêng. Đoạn chữ ngắn
// ngay trước lời gọi (vd. bản sửa mode="patch" rồi check_artifact) có thể chưa đọc xong khi cầu nối nhận lời gọi: công cụ kiểm tra từng
// thấy bản cũ, model phải viết lại cả tệp. Engine báo mỗi khi luồng đầu ra tới khối tool_use (toolUseSeen); cầu nối chờ tới đó rồi mới chạy.
export function toolUseSeen() {
  const s = scope.getStore(), l = s && live.get(s.id);
  if (!l) return;
  l.tools = (l.tools ?? 0) + 1;
  for (const f of l.toolWaiters?.splice(0) ?? []) f();
}
/** Chờ luồng đầu ra của CLI tới lời gọi công cụ đang được cầu nối xử lý (tối đa ms). */
export async function awaitToolUse(ms = 2500) {
  const s = scope.getStore(), l = s && live.get(s.id);
  if (!l) return;
  const want = (l.toolsTaken = (l.toolsTaken ?? 0) + 1);
  if ((l.tools ?? 0) >= want) return;
  await new Promise<void>((ok) => {
    const t = setTimeout(ok, ms);
    const check = () => { if ((l.tools ?? 0) >= want) { clearTimeout(t); ok(); } else (l.toolWaiters ??= []).push(check); };
    (l.toolWaiters ??= []).push(check);
  });
}
/** Bắt đầu bước mới của vòng lặp công cụ: chữ của bước trước (thường là câu dẫn trước khi gọi công cụ) được thay, phần
 *  đã ghim (pinLive) ở lại. */
export function deltaStep() {
  const s = scope.getStore(), l = s && live.get(s.id);
  if (!l) return;
  l.s++; l.text = ""; l.raw = ""; l.applied = false; l.skip = 0;
  notify(s!.id, { delta: { s: l.s, reset: true, ...(l.pin ? { t: lead(l) } : {}) } });
}

// ---- nhắn thêm khi lượt đang chạy ----
/** Xếp tin nhắn thêm vào hộp thư của lượt đang chạy ở tiến trình này (pushInbox, applyRemote). */
export function pushLocal(l: Live, msg: string | Added): boolean {
  if (typeof msg === "string") l.inbox.push(msg);
  else { l.inbox.push(msg.ask); (l.added ??= []).push(msg); }
  // Thẻ duyệt đang chờ: người dùng trả lời bằng lời thì thẻ phải thôi chờ, không thì tin nhắn nằm im tới khi có người bấm.
  for (const f of l.onMsg ?? []) f();
  // Model đang viết: dừng bước đó để đọc tin mới ngay (vòng lặp ghép tin rồi gọi lại model); đang chạy công cụ thì ghép sau công cụ.
  l.step?.abort();
  return true;
}
/** Báo khi lượt hiện tại có tin nhắn thêm; trả về hàm hủy. */
export function onInbox(f: () => void): () => void {
  const s = scope.getStore(), l = s && live.get(s.id);
  if (!l) return () => {};
  (l.onMsg ??= new Set()).add(f);
  return () => { l.onMsg?.delete(f); };
}
/** Tin model đọc là ask: chữ người dùng gõ và phần đi kèm. Lấy ra khỏi sổ, vì mỗi tin chỉ được báo một lần. */
export function takeAdded(l: Live | undefined, ask: string): { text: string; meta?: SteerMeta } {
  const k = l?.added?.findIndex((a) => a.ask === ask) ?? -1;
  if (k < 0) return { text: ask };
  const [a] = l!.added!.splice(k, 1);
  return { text: a.text, meta: a.meta };
}
/** Gọi f khi một tin kèm tệp vừa tới model: công cụ của lượt phải thấy tệp đó như tệp có từ đầu. */
export function onAdded(f: (ask: string, text: string) => void) {
  const s = scope.getStore(), l = s && live.get(s.id);
  if (l) l.onAdded = f;
}
/** Skill lượt hiện tại mở được. Chưa gọi (đường nhanh không công cụ): tin kèm skill phải chờ lượt sau. */
export function offerSkills(names: Iterable<string>) {
  const s = scope.getStore(), l = s && live.get(s.id);
  if (l) l.skills = new Set(names);
}
/** Model đang chạy lượt này chỉ đọc tin nhắn thêm khi xong bước (Grok): khung chat nói rõ là tin phải chờ. */
export function lateInbox(on: boolean) {
  const s = scope.getStore(), l = s && live.get(s.id);
  if (l) l.late = on;
}
/** Lượt hiện tại còn tin nhắn thêm chưa đọc. */
export function inboxWaiting(): boolean {
  const s = scope.getStore(), l = s && live.get(s.id);
  return !!l && l.inbox.length > 0;
}
/** Lấy (và xóa) các tin nhắn thêm đang chờ của lượt hiện tại. */
export function takeInbox(): string[] {
  const s = scope.getStore(), l = s && live.get(s.id);
  if (!l || !l.inbox.length) return [];
  const more = l.inbox.splice(0);
  (l.taken ??= []).push(...more);
  return more;
}
/** Mọi tin nhắn thêm đã đưa cho model trong lượt này, theo thứ tự: model làm tiếp khi Tự động đổi model giữa chừng phải
 *  thấy lại các tin đó (chúng nằm trong phiên của model trước, không nằm trong đoạn chat). */
export function takenInbox(): string[] {
  const s = scope.getStore(), l = s && live.get(s.id);
  return [...(l?.taken ?? [])];
}
/** Trả lại tin đã lấy mà chưa tới được model (kênh giữa lượt của CLI từ chối rồi lượt kết thúc): tin quay về đầu hộp
 *  thư, được đọc ở bước sau hoặc trả về trình duyệt để gửi thành lượt mới. */
export function putBackInbox(more: string[]) {
  const s = scope.getStore(), l = s && live.get(s.id);
  if (!l || !more.length) return;
  for (const t of more) { const k = l.taken?.lastIndexOf(t) ?? -1; if (k >= 0) l.taken!.splice(k, 1); }
  l.inbox.unshift(...more);
}
