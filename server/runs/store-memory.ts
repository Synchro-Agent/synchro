// Kho bộ nhớ của RunService: lượt agent của Synchro Code chạy tách khỏi kết nối HTTP, như lượt chat: rời trang, tải lại, mất mạng đều không
// dừng việc đang làm. Chỉ nút Dừng mới dừng. Trình duyệt nối lại bất cứ lúc nào và nhận lại toàn bộ sự kiện của lượt (đánh số s) qua cùng
// định dạng luồng với lượt chat (stream.ts). Máy chủ tự lưu lượt vào phiên (khi bật đồng bộ) nên kết quả vẫn còn khi trình duyệt không quay lại.
import "server-only";
import type { AgentEvent } from "../agentcore";
import { closeFolded, foldAgentEvent } from "../../shared/agentfold";
import { db, getUser } from "../authstore";
import { getPrefs, patchSession, saveTurn, type TurnNode } from "../codestore";
import { registerMemStat } from "../memstat";
import { sameProcess, selfIdent } from "../role";
import { activeCount, StoreView } from "./registry";
import { onRemote, remotePoll } from "./remote";
import { runResponse, type End, type RunSource, type Wire } from "./stream";

type Line = { s: number; e: AgentEvent };
type Listener = { line: (l: Line) => void; end: () => void };
export type AgentRun = { store: "memory"; uid: string; sid: string; node: TurnNode | null; ac: AbortController; lines: Line[]; bytes: number; listeners: Set<Listener>; started: number; ended: number; purged?: boolean; saved?: boolean };

// Lượt Code nằm trong bản đồ lượt chung của tiến trình (registry.ts) với khóa riêng, không trùng mã lượt chat ("run_…").
const runs = new StoreView<AgentRun>("memory");
const keyOf = (uid: string, sid: string) => `agent:${uid}:${sid}`;
// Giữ lượt đã xong một giờ để trình duyệt quay lại còn thấy. Lượt quá dài và lượt chờ duyệt không ai trả lời thì tự dừng, không chiếm máy chủ mãi.
// Lượt đã lưu trọn vào phiên (bật đồng bộ) chỉ giữ thêm SAVED_KEEP_MS cho trình duyệt đang nối lại giữa chừng: sau đó trình duyệt mở phiên thấy máy chủ
// không còn lượt (gone) thì lấy kết quả đã lưu, không cần cả bộ đệm sự kiện (tới 16 MB mỗi lượt) nằm trong bộ nhớ thêm một giờ.
const KEEP_MS = Number(process.env.SYNCHRO_AGENT_KEEP_MS) || 3_600_000, SAVED_KEEP_MS = Number(process.env.SYNCHRO_AGENT_SAVED_KEEP_MS) || 5 * 60_000, MAX_RUN_MS = 2 * 3_600_000, ASK_WAIT_MS = Number(process.env.SYNCHRO_ASK_WAIT_MS) || 30 * 60_000, SAVE_MS = 10_000;
/** Lý do phiên "Cần bạn" ở danh sách phiên. */
const waitReason = (e: Extract<AgentEvent, { t: "ask" | "question" }>) =>
  (e.t === "ask" ? `Chờ bạn duyệt: ${e.title}` : `Hỏi bạn: ${e.qs[0]?.q ?? ""}`).slice(0, 120);
/** Lần lưu tiếp cách lần trước bao lâu. Mỗi lần lưu đọc và ghi cả phiên, chặn tiến trình duy nhất của mọi người: giữ dưới khoảng 1% thời gian, phiên lớn thì lưu thưa đi (kết quả cuối lượt vẫn luôn được lưu). */
export const saveGap = (costMs: number) => Math.min(300_000, costMs * 100);
// Bộ đệm nhiều tối đa ~16 MB mỗi lượt (đếm đúng số byte đã giữ): quá thì bỏ phần output chi tiết của công cụ, vẫn giữ tóm tắt.
const MAX_BUF = 16_000_000, MAX_LIVE = 5;
const keepOf = (r: AgentRun) => (r.saved ? SAVED_KEEP_MS : KEEP_MS);
// Số thứ tự của lượt: hẹn giờ bỏ lượt chỉ nhớ khóa và số này (không giữ chính lượt), nên lượt đã bị thay hay đã xóa vì xóa tài khoản rời bộ nhớ ngay.
let seqN = 0;
const seqOf = new WeakMap<AgentRun, number>();
/** Hẹn bỏ lượt khỏi bộ nhớ khi hết hạn giữ. Hàm ở cấp ngoài cùng và chỉ nhận số với chuỗi: hẹn giờ không được giữ lượt (bộ đệm tới 16 MB) sống thêm. */
function scheduleDrop(key: string, seq: number, ms: number) {
  setTimeout(() => { const r = runs.get(key); if (r && seqOf.get(r) === seq) runs.delete(key); }, ms).unref?.();
}

function sweep() {
  const now = Date.now();
  for (const [k, r] of runs) if (r.ended && now - r.ended > keepOf(r)) runs.delete(k);
}
/** Số lượt đang giữ trong bộ nhớ và tổng byte bộ đệm (theo dõi bộ nhớ). */
export const runStats = () => { let n = 0, bytes = 0; for (const r of runs.values()) { n++; bytes += r.bytes; } return { runs: n, bytes }; };
registerMemStat("codeRuns", () => { const s = runStats(); return { runs: s.runs, MB: Math.round(s.bytes / 1048576) }; });
export const latestRun = (uid: string, sid: string) => { sweep(); return runs.get(keyOf(uid, sid)) ?? null; };
// Lượt vừa bấm Dừng coi như đã hết dù CLI còn đang thoát: người dùng gửi tiếp ngay được, không phải đợi.
export const activeRun = (uid: string, sid: string) => { const r = runs.get(keyOf(uid, sid)); return r && !r.ended && !r.ac.signal.aborted ? r : null; };
export const liveCount = (uid: string) => { let n = 0; for (const r of runs.values()) if (r.uid === uid && !r.ended && !r.ac.signal.aborted) n++; return n; };
export const MAX_LIVE_RUNS = MAX_LIVE;
/** Lượt Code đang chạy của cả tiến trình (tắt êm khi deploy chờ số này về 0, drain.ts). */
export const activeAgentCount = () => activeCount("memory");
/** Nút Dừng (hoặc xóa phiên). */
export function stopAgentRun(uid: string, sid: string) { const r = activeRun(uid, sid); if (!r) return false; r.ac.abort(); return true; }

/** Xóa tài khoản: dừng mọi lượt và quên ngay nội dung trong bộ nhớ, đừng đợi một giờ. CLI đang chạy thoát sau đó nên phần lưu cuối lượt phải biết là không được ghi (cờ purged). */
export function stopUserAgentRuns(uid: string) {
  for (const [k, r] of runs) if (r.uid === uid) { r.purged = true; r.ac.abort(); runs.delete(k); }
}

// ---- Lượt Code đang chạy ở tiến trình khác (deploy xanh/lam) ----
// Lượt Code chỉ nằm trong bộ nhớ của tiến trình chạy nó và không chạy lại được. Ghi ai đang chạy lượt nào vào cơ sở dữ liệu để tiến trình mới
// (sau khi nginx chuyển) trả lời "đang chạy nốt ở bản cũ" thay vì "không còn lượt", và chuyển được lệnh Dừng tới tiến trình cũ.
// Bảng agent_owner: db/migrations/001_baseline.sql, 002_reconcile.columns.json (boot, start, node: danh tính tiến trình, vì pid có thể bị dùng lại, và lượt nào
// của phiên, trình duyệt mở lại phiên cần biết để hiện đang chạy).
function own() {
  return db();
}
/** Lệnh Dừng do tiến trình khác ghi cho lượt Code của tiến trình này. Trả số lượt đã dừng. */
export function applyAgentStops(): number {
  let n = 0;
  const rows = own().prepare("SELECT uid, sid FROM agent_owner WHERE pid = ? AND stop = 1 AND ended = 0").all(process.pid) as { uid: string; sid: string }[];
  for (const r of rows) if (stopAgentRun(r.uid, r.sid)) n++;
  return n;
}
// Vòng hỏi chung của RunService (remote.ts) gọi hàm này mỗi 1,5 giây khi tiến trình có lượt Code đang chạy.
onRemote("agent", "memory", applyAgentStops);
type OwnerRow = { uid: string; sid: string; pid: number; boot: string | null; start: string | null; node: number | null; started: number };
// Lượt tự dừng sau MAX_RUN_MS: dòng ended = 0 cũ hơn thế chắc chắn của tiến trình đã chết, dù pid bây giờ thuộc tiến trình nào (dòng không có danh tính).
const ownerLive = (r: OwnerRow) => Date.now() - r.started < MAX_RUN_MS + 10 * 60_000 && sameProcess(r.pid, r.boot, r.start);
/** Lượt Code của phiên này đang chạy ở một tiến trình khác còn sống, đúng tiến trình đã ghi (bản cũ đang chạy nốt khi deploy): trả lượt nào.
 *  Chủ đã chết (bản cũ thoát giữa lượt, pid bị dùng lại) thì xóa dòng đó và trả null. */
export function agentElsewhere(uid: string, sid: string): { node: number | null } | null {
  try {
    const d = own();
    const r = d.prepare("SELECT uid, sid, pid, boot, start, node, started FROM agent_owner WHERE uid = ? AND sid = ? AND ended = 0").get(uid, sid) as OwnerRow | undefined;
    if (!r || r.pid === process.pid) return null;
    if (ownerLive(r)) return { node: r.node };
    d.prepare("DELETE FROM agent_owner WHERE uid = ? AND sid = ? AND pid = ?").run(uid, sid, r.pid);
    return null;
  } catch { return null; }
}
/** Xóa dòng của các chủ đã chết (bản cũ thoát khi lượt Code còn chạy: dòng ở lại với ended = 0). */
function sweepOwners(d: ReturnType<typeof own>) {
  const rows = d.prepare("SELECT uid, sid, pid, boot, start, node, started FROM agent_owner WHERE ended = 0 AND pid != ?").all(process.pid) as OwnerRow[];
  for (const r of rows) if (!ownerLive(r)) d.prepare("DELETE FROM agent_owner WHERE uid = ? AND sid = ? AND pid = ?").run(r.uid, r.sid, r.pid);
}
/** Nút Dừng cho lượt đang chạy ở tiến trình khác: ghi cờ, tiến trình đó dừng lượt trong vòng 1,5 giây. */
export function stopAgentElsewhere(uid: string, sid: string): boolean {
  if (!agentElsewhere(uid, sid)) return false;
  return own().prepare("UPDATE agent_owner SET stop = 1 WHERE uid = ? AND sid = ? AND ended = 0 AND pid != ?").run(uid, sid, process.pid).changes > 0;
}

/** Bắt đầu lượt. work chạy tới khi xong, không phụ thuộc kết nối nào. */
export function startAgentRun(o: { uid: string; sid: string; node?: TurnNode | null; title?: string }, work: (emit: (e: AgentEvent) => void, signal: AbortSignal) => Promise<void>): AgentRun {
  sweep();
  const run: AgentRun = { store: "memory", uid: o.uid, sid: o.sid, node: o.node ?? null, ac: new AbortController(), lines: [], bytes: 0, listeners: new Set(), started: Date.now(), ended: 0 };
  const seq = ++seqN;
  seqOf.set(run, seq);
  runs.set(keyOf(o.uid, o.sid), run);
  try {
    const d = own();
    const me = selfIdent();
    d.prepare("INSERT OR REPLACE INTO agent_owner (uid, sid, pid, started, ended, stop, boot, start, node) VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?)").run(o.uid, o.sid, process.pid, run.started, me.boot, me.start, o.node?.id ?? null);
    d.prepare("DELETE FROM agent_owner WHERE ended > 0 AND ended < ?").run(run.started - 86_400_000);
    sweepOwners(d);
  } catch (e) { console.warn("[agent] ghi chủ lượt", (e as Error).message); }
  remotePoll();
  const numSid = Number(o.sid);
  // Tài khoản đã xóa: getPrefs trả mặc định (đồng bộ bật) và bảng phiên không có khóa ngoại tới users, nên nếu không chặn thì lượt ghi lại prompt và kết quả sau khi đã xóa.
  const sync = () => !run.purged && Number.isSafeInteger(numSid) && !!getUser(o.uid) && getPrefs(o.uid).sync;
  // Sự kiện nào cũng có thể làm đổi trạng thái lưu, nên chỉ ghi định kỳ; ghi lỗi không được làm hỏng lượt.
  let dirty = false, nextSave = 0;
  const save = (force = false) => {
    if (!dirty || !run.node || !sync()) return;
    const t0 = Date.now();
    if (!force && t0 < nextSave) return;
    dirty = false;
    try { saveTurn(o.uid, numSid, run.node, o.title); if (force && run.ended) run.saved = true; } catch (e) { console.warn("[agent] lưu lượt", (e as Error).message); }
    nextSave = Date.now() + saveGap(Date.now() - t0);
  };
  const saver = setInterval(() => save(), SAVE_MS);
  const hardStop = setTimeout(() => run.ac.abort(), MAX_RUN_MS);
  let askTimer: ReturnType<typeof setTimeout> | null = null;
  // CLI gọi công cụ song song thì có thể có nhiều câu hỏi duyệt cùng lúc: trả lời một câu mà tắt hẹn giờ thì câu còn lại giữ lượt và chỗ chạy tới 2 giờ.
  const openAsks = new Set<string>();
  const clearAsk = () => { if (askTimer) clearTimeout(askTimer); askTimer = null; };
  const armAsk = () => { clearAsk(); askTimer = setTimeout(() => { emit({ t: "error", error: "Không có ai duyệt sau 30 phút nên lượt này đã dừng." }); run.ac.abort(); }, ASK_WAIT_MS); };
  const emit = (e: AgentEvent) => {
    // Quá bộ đệm thì lượt trong bộ nhớ cũng bỏ đầu ra chi tiết, không lớn mãi theo số lần gọi công cụ.
    if (run.node) { const img = e.t === "result" ? { ...e, image: undefined, ...(run.bytes > MAX_BUF ? { output: undefined } : {}) } : e; run.node = foldAgentEvent(run.node, img); dirty = true; }
    // Ảnh chụp màn hình chỉ tới người đang xem, không giữ trong bộ đệm (cũng không lưu ở phiên).
    let kept: AgentEvent = e.t === "result" && e.image ? { ...e, image: undefined } : e;
    let size = JSON.stringify(kept).length;
    if (run.bytes + size > MAX_BUF && kept.t === "result" && kept.output) { kept = { ...kept, output: undefined }; size = JSON.stringify(kept).length; }
    // Bản chụp nhóm Orchestra (tới 12 KB) tới lại mỗi lần một nhánh đổi trạng thái, bản sau chứa đủ bản trước: bộ đệm
    // chỉ giữ bản mới nhất, không thì vài chục bản chụp chiếm hết chỗ của đầu ra công cụ. Số thứ tự lấy trước khi bỏ
    // bản cũ: bản cũ thường là dòng cuối, lấy sau thì bản mới trùng số của nó và luồng đang nghe (chỉ nhận số lớn hơn
    // số đã gửi) bỏ mất mọi bản chụp giữa chừng.
    const s = (run.lines[run.lines.length - 1]?.s ?? 0) + 1;
    if (kept.t === "orch") {
      const i = run.lines.findIndex((l) => l.e.t === "orch");
      if (i >= 0) { run.bytes -= JSON.stringify(run.lines[i].e).length; run.lines.splice(i, 1); }
    }
    run.bytes += size;
    run.lines.push({ s, e: kept });
    for (const l of run.listeners) l.line({ s, e });
    if (e.t === "ask" || e.t === "question") {
      if (sync()) {
        try { patchSession(o.uid, numSid, { state: "blocked", reason: waitReason(e) }); }
        catch (x) { console.warn("[agent] ghi trạng thái chờ", (x as Error).message); }
      }
      openAsks.add(e.id);
      armAsk();
    } else if (e.t === "asked" || e.t === "answered") {
      openAsks.delete(e.id);
      if (openAsks.size) armAsk();
      else {
        clearAsk();
        if (sync()) try { patchSession(o.uid, numSid, { state: null, reason: null }); } catch {}
      }
    }
  };
  if (sync()) { try { patchSession(o.uid, numSid, { running: true, state: null, reason: null }); if (run.node) { dirty = true; save(); } } catch {} }
  void work(emit, run.ac.signal).catch((e) => emit({ t: "error", error: (e as Error).message || "Lỗi máy chủ" })).finally(() => {
    clearInterval(saver); clearTimeout(hardStop); clearAsk();
    run.ended = Date.now();
    try { own().prepare("UPDATE agent_owner SET ended = ? WHERE uid = ? AND sid = ? AND pid = ?").run(run.ended, o.uid, o.sid, process.pid); } catch { /* bỏ qua */ }
    if (run.node) { run.node = closeFolded({ ...run.node, done: true, ...(run.ac.signal.aborted ? { stopped: true } : {}) }); dirty = true; }
    save(true);
    // Bấm Dừng rồi gửi tiếp ngay: lượt mới đã chạy, lượt cũ thoát muộn không được báo phiên đã xong.
    if (sync() && runs.get(keyOf(o.uid, o.sid)) === run) try { patchSession(o.uid, numSid, { running: false }); } catch {}
    for (const l of run.listeners) l.end();
    run.listeners.clear();
    // Không đợi tới lần sweep sau (chỉ chạy khi có lượt mới hay có người hỏi): tự bỏ lượt khỏi bộ nhớ khi hết hạn giữ.
    scheduleDrop(keyOf(o.uid, o.sid), seq, keepOf(run));
  });
  return run;
}

/** Lượt nhìn từ luồng (stream.ts): sự kiện đã giữ (đánh số s từ 1), sự kiện mới, kết thúc. Người đang xem nhận cả ảnh chụp màn hình
 *  (không giữ trong bộ đệm), người nối lại sau thì không. */
export function codeSource(run: AgentRun): RunSource {
  // Số thứ tự cuối, không phải số dòng: bộ đệm bỏ các bản chụp Orchestra cũ nên số dòng nhỏ hơn số thứ tự đã phát.
  const last = () => run.lines[run.lines.length - 1]?.s ?? 0;
  const end = (): End => ({ status: "done", stopped: run.ac.signal.aborted, s: last() });
  return {
    subscribe: (k) => {
      const me: Listener = { line: ({ s, e }) => k.step({ seq: s, data: e }), end: () => k.done(end()) };
      run.listeners.add(me);
      return () => { run.listeners.delete(me); };
    },
    head: () => ({
      id: run.sid, kind: "code", status: run.ended ? "done" : "running", running: !run.ended, count: last(),
      node: run.node ? { ...run.node, steps: undefined, ai: "" } : null,
    }),
    replay: () => run.lines.map((l) => ({ seq: l.s, data: l.e })),
    ended: () => (run.ended ? end() : null),
  };
}

/** Luồng của một lượt từ sau sự kiện after. SSE (stream.ts) khi trình duyệt xin; mặc định NDJSON kiểu cũ: dòng đầu { t: "run" }, sau đó
 *  các sự kiện (kèm s), cuối cùng { t: "end" } khi lượt xong. Đóng kết nối chỉ thôi nghe, lượt vẫn chạy. */
export const runStream = (run: AgentRun, after: number, signal: AbortSignal, wire: Wire = "ndjson"): Response => runResponse(codeSource(run), { after, signal, wire });
