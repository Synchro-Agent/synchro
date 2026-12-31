// Kho SQLite của RunService: lượt chạy bền (chat, tác vụ nền, lượt Code chạy ở nền của việc tự động). Mỗi câu trả lời của chat là một "run"
// lưu trong SQLite, chạy ở nền, không phụ thuộc kết nối của trình duyệt. Trình duyệt theo dõi tiến độ qua /api/runs/<id> (SSE, nối lại được,
// định dạng ở stream.ts), tải lại trang hay đổi máy vẫn nhận đủ kết quả. Máy chủ khởi động lại giữa chừng thì lượt đó được chạy lại từ đầu,
// trừ khi lượt đã làm việc không đọc được kết quả và không nên làm hai lần (gửi thư, tạo hóa đơn: markEffect).
import "server-only";
import crypto from "node:crypto";
import { db, getSetting, getUser, setSetting, type UserRow } from "../authstore";
import { noteRun, recordOps } from "../ops";
import { addSpan, beginTrace, endTrace, turnTag, withTrace } from "../tracing";
import { acquire, withSlot } from "../turngate";
import { isStopping, markStopping } from "../drain";
import { outputFile, type OutFile } from "../outputs";
import { turnsLimit, turnsTotal, WAIT_NOTE } from "./limits";
import {
  live, liveRunOf, liveStage, liveText, notify, pushLocal, scope, shownOf, stage, stepOverStage, takeAdded, watch,
} from "./live";
import { onRemote, remotePoll } from "./remote";
import type { RunSource, Step } from "./stream";
import { STEER_MAX, type SteerMeta } from "../../shared/steer";
import type { Added, Exec, PublicRun, RunEvent, RunStatus } from "./types";

type Row = { id: string; user_id: string; conv: string | null; kind: string; status: RunStatus; req: string | null; result: string | null; http: number | null; events: string; created_at: number; updated_at: number; attempts: number; effects?: string | null; cancel_req?: number | null; steer_req?: string | null; partial?: string | null };

// Một lượt chạy giữ tối đa 3 lần chạy lại sau sự cố máy chủ; kết quả giữ 7 ngày rồi dọn.
const MAX_ATTEMPTS = 3;
const KEEP_MS = 7 * 24 * 3600_000;
const REQ_MAX = 8 * 1024 * 1024;
// Đủ để trình duyệt nhận nốt kết quả khi mạng chập chờn; sau đó lượt ẩn danh không còn trên máy chủ.
const EPHEMERAL_MS = Number(process.env.SYNCHRO_EPHEMERAL_MS) || 10 * 60_000;

let ready = false;
function init() {
  const d = db();
  if (!ready) {
    // Bảng runs, run_events, trigger runs_drop_events: db/migrations/001_baseline.sql, 002_reconcile.columns.json. Chỉ mục runs_updated, runs_conv: dọn lượt cũ và tìm
    // lượt của một đoạn chat không quét cả bảng. Cột effects: việc đã làm có tác động ra ngoài; ephemeral: lượt của đoạn chat ẩn danh, không
    // giữ yêu cầu, xóa ít phút sau khi xong; cancel_req / steer_req: Dừng / nhắn thêm gửi tới tiến trình không chạy lượt đó (deploy xanh/lam),
    // tiến trình đang chạy lượt đọc mỗi 1,5 giây (applyRemote); partial: chữ đã viết của lượt còn dở khi tiến trình tắt (persistPartials).
    // run_events: mỗi bước một dòng, ghi nối thêm, khóa (run_id, seq). Trigger: lượt bị xóa thì xóa luôn sự kiện của nó, mọi đường xóa đều qua đây.
    // Lượt ẩn danh vừa xong ở tiến trình trước (deploy) hay vừa bị ngắt: trang còn đang nối lại để nhận kết cục, giữ tới
    // hết hạn như mọi lượt ẩn danh. Tiến trình hẹn giờ xóa chúng đã tắt nên hẹn lại ở đây.
    const over = d.prepare("SELECT id, user_id, conv, updated_at FROM runs WHERE ephemeral = 1 AND status != 'running'")
      .all() as Pick<Row, "id" | "user_id" | "conv" | "updated_at">[];
    for (const x of over) expire(x.id, x.user_id, x.conv, x.updated_at + EPHEMERAL_MS - Date.now());
    d.prepare("DELETE FROM runs WHERE updated_at < ?").run(Date.now() - KEEP_MS);
    // Chuyển một lần các sự kiện cũ trong cột runs.events sang bảng run_events. Giữ cột cũ thêm một bản phát hành để quay lui được;
    // getRun đọc cột cũ khi run_events chưa có dòng nào cho lượt đó.
    if (getSetting("run_events_migrated", "") !== "1") { migrateEvents(d); setSetting("run_events_migrated", "1"); }
    ready = true;
  }
  return d;
}
/** Sao các sự kiện còn trong cột runs.events sang bảng run_events. Idempotent: INSERT OR IGNORE theo khóa (run_id, seq) nên chạy lại không nhân đôi. */
export function migrateEvents(d = init()): number {
  const rows = d.prepare("SELECT id, events FROM runs WHERE events IS NOT NULL AND events != '[]'").all() as { id: string; events: string }[];
  const ins = d.prepare("INSERT OR IGNORE INTO run_events (run_id, seq, at, kind, text) VALUES (?, ?, ?, ?, ?)");
  let n = 0;
  d.transaction((list: typeof rows) => {
    for (const r of list) {
      let evs: RunEvent[];
      try { evs = JSON.parse(r.events) as RunEvent[]; } catch { continue; }
      for (const e of evs) if (e && typeof e.seq === "number") n += ins.run(r.id, e.seq, e.at ?? Date.now(), e.kind, e.text ?? "").changes;
    }
  })(rows);
  return n;
}
/** Trang quyền riêng tư hứa tự xóa sau 7 ngày: dọn mỗi ngày, không chờ lần khởi động lại. Lượt đang chạy thì không đụng. */
export const sweepRuns = () => { init().prepare("DELETE FROM runs WHERE updated_at < ? AND status != 'running'").run(Date.now() - KEEP_MS); };

const pub = (r: Row, events: RunEvent[]): PublicRun => ({ id: r.id, status: r.status, conv: r.conv, kind: r.kind, events, result: r.result ? JSON.parse(r.result) : null, http: r.http, createdAt: r.created_at, updatedAt: r.updated_at });
// Các bước của một lượt, theo đúng thứ tự seq tăng dần, tối đa 400 bước gần nhất (như bản cũ cắt list.slice(-400)): lấy 400 seq lớn nhất
// rồi đảo lại. Lượt cũ chưa chuyển sang bảng mới (run_events chưa có dòng) thì đọc cột runs.events như trước để quay lui được.
// after: chỉ các bước sau mốc đó (trang hỏi định kỳ đã có phần trước).
function eventsOf(d: ReturnType<typeof db>, id: string, oldCol: string | null, after = 0): RunEvent[] {
  const rows = d.prepare(`SELECT seq, at, kind, text FROM run_events WHERE run_id = ? AND seq > ?
    ORDER BY seq DESC LIMIT 400`).all(id, after) as RunEvent[];
  if (rows.length) return rows.reverse();
  return oldCol && !after ? (JSON.parse(oldCol) as RunEvent[]) : [];
}
export function getRun(id: string, uid?: string, after = 0): PublicRun | null {
  const d = init();
  const r = d.prepare("SELECT * FROM runs WHERE id = ?").get(id) as Row | undefined;
  return r && (!uid || r.user_id === uid) ? pub(r, eventsOf(d, r.id, r.events, after)) : null;
}
export const listRuns = (uid: string, limit = 50) => { const d = init(); return (d.prepare("SELECT * FROM runs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?").all(uid, limit) as Row[]).map((r) => pub(r, eventsOf(d, r.id, r.events))); };

/** Người dùng bấm Dừng: hủy mọi lời gọi đang chạy của lượt; lượt kết thúc với phần đã viết được.
 *  Lượt không chạy ở tiến trình này (deploy xanh/lam: bản cũ đang chạy nốt) thì ghi cờ vào cơ sở dữ liệu: tiến trình đang chạy lượt dừng nó
 *  trong vòng 1,5 giây, hoặc nếu tiến trình đó đã thoát thì lượt được kết thúc là đã dừng thay vì bị chạy lại (resumeInterrupted). */
export function cancelRun(id: string, uid: string): boolean {
  const l = live.get(id);
  if (l) {
    if (l.uid !== uid) return false;
    l.ctl.abort();
    return true;
  }
  return init().prepare("UPDATE runs SET cancel_req = 1 WHERE id = ? AND user_id = ? AND status = 'running'").run(id, uid).changes > 0;
}
/** Xóa tài khoản: dừng mọi lượt đang chạy của người này. */
export function cancelUserRuns(uid: string) {
  for (const l of live.values()) if (l.uid === uid) l.ctl.abort();
}
/** Đoạn chat bị xóa: dừng lượt đang chạy và xóa các lượt đã xong của nó (chữ, kết quả, yêu cầu đã lưu). Lượt vừa dừng tự hết hạn cùng các lượt cũ. */
export function deleteConvRuns(uid: string, conv: string) {
  const id = liveRunOf(uid, conv);
  if (id) cancelRun(id, uid);
  return init().prepare("DELETE FROM runs WHERE user_id = ? AND conv = ? AND status != 'running'").run(uid, conv).changes;
}
// Số bước giữ trong cột cũ runs.events (bằng mức cắt của bản trước); bỏ cùng cột cũ ở bản phát hành sau.
const LEGACY_EVENTS = 400;
// Cột cũ chỉ là bản chụp để quay lui được (A4.3, W23-15/R9): ghi lại mỗi LEGACY_EVERY bước, lúc lượt kết thúc (finish) và lúc máy chủ tắt, không ghi lại
// cả mảng 400 bước ở mọi bước (mỗi bước "say" 4000 ký tự thì mỗi lần là ~1,6 MB, đúng thứ run_events ghi nối thêm muốn bỏ).
const LEGACY_EVERY = 20;
/** Chụp 400 bước gần nhất từ run_events vào cột cũ runs.events (đúng hình dạng bản trước đọc: tăng dần theo seq, phần tử cuối cho seq tiếp theo). */
function legacySnapshot(d: ReturnType<typeof init>, id: string) {
  const rows = d.prepare("SELECT seq, at, kind, text FROM run_events WHERE run_id = ? ORDER BY seq DESC LIMIT ?").all(id, LEGACY_EVENTS) as RunEvent[];
  if (rows.length) d.prepare("UPDATE runs SET events = ? WHERE id = ?").run(JSON.stringify(rows.reverse()), id);
}
/** Ghi một bước của lượt đang chạy (lưu để mở lại trang vẫn thấy đủ) và gửi cho người đang theo dõi. Trả về số thứ tự bước. */
export function progress(kind: RunEvent["kind"], text: string): number {
  const s = scope.getStore();
  if (!s || live.get(s.id)?.moved) return 0;
  const d = init();
  // Lượt phải còn tồn tại (giữ đúng hành vi cũ: không ghi cho lượt đã bị xóa).
  if (!d.prepare("SELECT 1 FROM runs WHERE id = ?").get(s.id)) return 0;
  // Tin nhắn thêm ghi đủ từng chữ: trình duyệt bỏ tin khỏi hàng chờ khi thấy đúng chữ đó, và đây là bản duy nhất thiết
  // bị khác nhận được. Từng cắt còn 4.000: tin dài ở lại hàng chờ rồi bị gửi lần nữa thành lượt mới.
  const l = kind === "steer" ? live.get(s.id) : undefined, ask = text, own = l ? takeAdded(l, ask) : null;
  if (own) text = own.text;
  const max = kind === "steer" ? STEER_MAX : kind === "say" ? 4000 : kind === "plan" || kind === "ask" ? 6000
    : kind === "orch" ? 12_000 : kind === "added" ? 20_000 : kind === "res" ? 1000 : 300;
  // Số thứ tự kế tiếp (MAX(seq) theo khóa chính nên nhanh) đọc và ghi trong cùng một giao dịch giữ khóa ghi ngay từ đầu:
  // lúc đổi bản có hai tiến trình cùng mở cơ sở dữ liệu, đọc trước rồi mới ghi thì trùng số và mất bước.
  const ev = d.transaction((): RunEvent => {
    const last = d.prepare("SELECT MAX(seq) AS m FROM run_events WHERE run_id = ?").get(s.id) as { m: number | null };
    const seq = (last.m ?? 0) + 1, ev: RunEvent = { seq, at: Date.now(), kind, text: text.slice(0, max) };
    d.prepare("INSERT INTO run_events (run_id, seq, at, kind, text) VALUES (?, ?, ?, ?, ?)").run(s.id, ev.seq, ev.at, ev.kind, ev.text);
    d.prepare("UPDATE runs SET updated_at = ? WHERE id = ?").run(ev.at, s.id);
    // Bản chụp cho cột cũ runs.events thêm một bản phát hành để quay lui được (bản cũ đọc cột này, lấy seq tiếp theo từ phần tử cuối).
    if (seq % LEGACY_EVERY === 0) legacySnapshot(d, s.id);
    return ev;
  }).immediate();
  const { seq } = ev;
  stepOverStage(s.id, kind, text);
  notify(s.id, { event: ev });
  if (own?.meta) {
    progress("added", JSON.stringify({ ref: seq, ...own.meta }));
    if (own.meta.files?.length) l?.onAdded?.(ask, own.text);
  }
  return seq;
}

/** Lượt vừa bắt đầu một việc có tác động ra ngoài (connector ghi, thao tác trình duyệt): ghi ngay xuống đĩa, máy chủ khởi động lại thì không chạy lại lượt này. */
export function markEffect(text: string) {
  const s = scope.getStore();
  if (!s) return;
  const d = init();
  const r = d.prepare("SELECT effects FROM runs WHERE id = ?").get(s.id) as { effects: string | null } | undefined;
  if (!r) return;
  const list = (r.effects ? JSON.parse(r.effects) : []) as string[];
  if (!list.includes(text) && list.length < 20) d.prepare("UPDATE runs SET effects = ? WHERE id = ?").run(JSON.stringify([...list, text.slice(0, 160)]), s.id);
}

/** Những việc có tác động ra ngoài mà lượt này đã bắt đầu (markEffect). Có ít nhất một thì không nơi nào được tự chạy
 *  lại lượt đó: chạy lại là làm việc đó hai lần. */
export function runEffects(id: string): string[] {
  const r = init().prepare("SELECT effects FROM runs WHERE id = ?").get(id) as { effects: string | null } | undefined;
  return r?.effects ? (JSON.parse(r.effects) as string[]) : [];
}

// ---- nhắn thêm khi lượt đang chạy ----
/** Người dùng nhắn thêm trong lúc lượt đang chạy: xếp vào hộp thư của lượt, vòng lặp công cụ ghép vào ở bước kế tiếp.
 *  false: lượt đã xong, hoặc tin dài quá STEER_MAX; trình duyệt gửi cả tin thành lượt mới, không cắt bớt chữ nào. */
export function pushInbox(id: string, uid: string, msg: string | Added): boolean {
  if ((typeof msg === "string" ? msg : msg.ask).length > STEER_MAX) return false;
  const l = live.get(id);
  // Lượt do tiến trình khác chạy: xếp vào hàng chờ trong cơ sở dữ liệu, tiến trình đó lấy ở nhịp kiểm tra kế tiếp
  // (applyRemote).
  if (!l) {
    return init().prepare(`UPDATE runs SET steer_req = json_insert(COALESCE(steer_req, '[]'), '$[#]', json(?))
      WHERE id = ? AND user_id = ? AND status = 'running' AND cancel_req IS NULL`)
      .run(JSON.stringify(msg), id, uid).changes > 0;
  }
  if (l.uid !== uid || l.ctl.signal.aborted) return false;
  return pushLocal(l, msg);
}
/** Hàng chờ steer_req (tin gửi qua tiến trình khác): chữ, hoặc tin kèm tệp / skill. */
function remoteMsgs(raw: string | null | undefined): (string | Added)[] {
  const all = raw ? JSON.parse(raw) as unknown[] : [];
  return all.filter((v): v is string | Added => typeof v === "string"
    || (!!v && typeof (v as Added).ask === "string" && typeof (v as Added).text === "string"));
}

// Toàn cục: mỗi route của Next được đóng gói riêng, bộ chạy đăng ký ở gói này phải thấy được ở gói khác.
const ge = globalThis as unknown as { __synchroExecs?: Map<string, Exec> };
const executors = (ge.__synchroExecs ??= new Map<string, Exec>());
// Mỗi loại lượt (chat, tác vụ nền…) đăng ký hàm chạy của nó; lúc khởi động lại máy chủ dùng để chạy lại lượt dở dang.
export const registerExec = (kind: string, f: Exec) => { executors.set(kind, f); };

// Máy chủ đang tắt (deploy, khởi động lại): lỗi mạng lúc này là do tắt máy, không phải lỗi thật. Giữ lượt ở "đang chạy"
// để lần khởi động sau chạy lại, thay vì ghi một kết quả lỗi.
// Deploy xanh/lam (NEXT_MANUAL_SIG_HANDLE): tiến trình chờ tối đa 25 giây cho lượt đang chạy xong rồi mới thoát (drain.ts); cờ chỉ bật khi hết giờ chờ,
// lỗi 5xx thật trong lúc chờ vẫn được ghi như thường. Không tự lo việc tắt: bật cờ ngay khi nhận tín hiệu và chụp cột cũ (R9) cho mọi lượt đang chạy.
const gs = globalThis as unknown as { __synchroStopHook?: boolean; __synchroLegacyFlush?: () => void };
if (!gs.__synchroStopHook) {
  gs.__synchroStopHook = true;
  if (!process.env.NEXT_MANUAL_SIG_HANDLE) for (const sig of ["SIGTERM", "SIGINT"] as const) process.once(sig, () => { markStopping(); gs.__synchroLegacyFlush?.(); });
}
/** Tắt êm hết giờ chờ (drain.ts): lưu chữ đã viết của các lượt còn dở. Lượt người dùng bấm Dừng mà tiến trình này chưa kịp thấy được đóng
 *  kèm phần chữ này (resumeInterrupted), không hiện trống sau khi tải lại trang. Cũng chụp cột cũ (R9) để bản trước (quay lui) tiếp tục đúng seq. */
export function persistPartials(): number {
  let n = 0;
  gs.__synchroLegacyFlush?.();
  try {
    const st = init().prepare("UPDATE runs SET partial = ? WHERE id = ? AND status = 'running'");
    for (const [id, l] of live) if (l.text || l.pin) n += st.run(shownOf(l).slice(0, 200_000), id).changes;
  } catch (e) { console.error("[runs]", e); }
  return n;
}
/** Tắt êm hết giờ chờ mà tiến trình còn sống để chờ yêu cầu dài: lượt dở thuộc về bản mới (resumeInterrupted). Dừng hẳn
 *  ở đây trước khi bỏ khóa primary, không thì hai tiến trình cùng làm một lượt. */
export async function handOver(waitMs = 2000) {
  persistPartials();
  for (const [id, l] of live) { l.moved = true; l.ctl.abort(); notify(id, { moved: true }); }
  const end = Date.now() + waitMs;
  while (live.size && Date.now() < end) await new Promise((ok) => { setTimeout(ok, 25); });
}
const PARTIAL_MS = Number(process.env.SYNCHRO_PARTIAL_MS) || 15_000;
/** Máy chủ chết đột ngột (hết RAM, mất điện) thì persistPartials không kịp chạy: ghi chữ đang viết xuống đĩa đều đặn.
 *  Đoạn chat ẩn danh thì không, chữ của nó chỉ chạm đĩa khi tắt máy chủ buộc phải giữ. */
function keepPartials(d: ReturnType<typeof init>) {
  const now = Date.now();
  for (const [id, l] of live) {
    // Gồm cả phần đã ghim (bộ slide viết xong giữa lượt), không thì khởi động lại là mất đúng phần quý nhất.
    const k = l.kept, size = l.text.length + (l.pin?.length ?? 0);
    if (l.moved || !size || (k && (now - k.at < PARTIAL_MS || (k.s === l.s && k.n === size)))) continue;
    l.kept = { at: now, s: l.s, n: size };
    d.prepare("UPDATE runs SET partial = ? WHERE id = ? AND status = 'running' AND ephemeral IS NULL")
      .run(shownOf(l).slice(0, 200_000), id);
  }
}
/** Số lượt đang chạy trong tiến trình này (tắt êm chờ số này về 0). */
export const liveRunCount = () => live.size;

/** Áp lệnh Dừng / tin nhắn thêm đang chờ cho các lượt tiến trình này đang chạy. Trả số lượt đã xử lý. */
export function applyRemote(): number {
  const d = init();
  let n = 0;
  keepPartials(d);
  const rows = d.prepare("SELECT id, cancel_req, steer_req FROM runs WHERE status = 'running' AND (cancel_req = 1 OR steer_req IS NOT NULL)").all() as Pick<Row, "id" | "cancel_req" | "steer_req">[];
  for (const r of rows) {
    const l = live.get(r.id);
    if (!l || l.moved) continue;
    n++;
    if (r.cancel_req) { l.ctl.abort(); continue; }
    const taken = d.transaction(() => {
      const cur = (d.prepare("SELECT steer_req FROM runs WHERE id = ?").get(r.id) as { steer_req: string | null } | undefined)?.steer_req ?? null;
      d.prepare("UPDATE runs SET steer_req = NULL WHERE id = ?").run(r.id);
      return cur;
    }).immediate();
    for (const t of remoteMsgs(taken)) pushLocal(l, t);
  }
  return n;
}
onRemote("chat", "sqlite", applyRemote);
// Máy chủ tắt (deploy, quay lui): chụp cột cũ cho mọi lượt đang chạy, để bản trước tiếp tục đúng seq.
gs.__synchroLegacyFlush = () => { for (const id of live.keys()) { try { legacySnapshot(init(), id); } catch { /* bỏ */ } } };

function finish(id: string, http: number, json: unknown) {
  if (live.get(id)?.moved) { live.delete(id); return; }
  // Bản chụp cuối cho cột cũ (R9), kể cả khi đang tắt (lượt giữ "đang chạy" để chạy lại).
  try { legacySnapshot(init(), id); } catch { /* dự phòng quay lui */ }
  if (isStopping() && http >= 500) return;
  // Tin nhắn thêm tới khi model đã ở bước trả lời cuối (kể cả tin gửi qua tiến trình khác chưa kịp lấy): trả về để trình duyệt gửi ngay thành lượt tiếp theo.
  // Đọc hàng chờ nhắn thêm và đóng lượt trong cùng một giao dịch IMMEDIATE: tiến trình khác không chen tin vào giữa (tin đó sẽ mất),
  // vì pushInbox chỉ ghi khi lượt còn "running".
  const d = init(), l = live.get(id), inbox = l?.inbox ?? [];
  live.delete(id);
  const status: RunStatus = http >= 200 && http < 300 ? "done" : "error";
  d.transaction(() => {
    const remote = (d.prepare("SELECT steer_req FROM runs WHERE id = ?").get(id) as { steer_req: string | null } | undefined)?.steer_req;
    const left: { text: string; meta?: SteerMeta }[] = [
      ...inbox.map((t) => takeAdded(l, t)), ...remoteMsgs(remote).map((t) => (typeof t === "string" ? { text: t } : t)),
    ];
    if (left.length && json && typeof json === "object" && !Array.isArray(json)) {
      // steerMeta: cùng thứ tự với steer, chỉ có khi ít nhất một tin kèm tệp hay skill.
      const meta = left.some((x) => x.meta) ? { steerMeta: left.map((x) => x.meta ?? null) } : {};
      json = { ...(json as Record<string, unknown>), steer: left.map((x) => x.text), ...meta };
    }
    // Lượt xong thì bỏ nội dung yêu cầu (có thể chứa ảnh, tệp) cho nhẹ cơ sở dữ liệu.
    d.prepare("UPDATE runs SET status = ?, http = ?, result = ?, req = NULL, steer_req = NULL, partial = NULL, updated_at = ? WHERE id = ?").run(status, http, JSON.stringify(json), Date.now(), id);
  }).immediate();
  const r = getRun(id);
  if (r) notify(id, { done: r });
  const raw = init().prepare("SELECT user_id, conv, ephemeral FROM runs WHERE id = ?").get(id) as { user_id: string; conv: string | null; ephemeral: number | null } | undefined;
  if (raw?.ephemeral) expire(id, raw.user_id, raw.conv, EPHEMERAL_MS);
}
/**
 * Một nơi xin gửi thay một tin nhắn thêm model chưa đọc của lượt đã xong (nơi nhắn tin đó đã đóng, còn nhiều thẻ, thiết
 * bị khác đang xem). Lấy tin ra khỏi kết quả lượt trong một giao dịch IMMEDIATE, kể cả khi hai tiến trình cùng chạy:
 * chỉ nơi đầu tiên được true, nơi sau (và trang mở lượt này sau đó) không còn thấy tin để gửi lần nữa.
 */
export function claimSteer(id: string, uid: string, text: string): boolean {
  const d = init();
  return d.transaction(() => {
    const r = d.prepare("SELECT result FROM runs WHERE id = ? AND user_id = ? AND status != 'running'").get(id, uid) as
      { result: string | null } | undefined;
    let res: Record<string, unknown> | null = null;
    try { res = r?.result ? JSON.parse(r.result) as Record<string, unknown> : null; } catch (e) {
      console.warn("[runs] kết quả lượt hỏng, không nhận gửi thay tin nhắn thêm", e);
    }
    const left = Array.isArray(res?.steer) ? [...res.steer] : [], k = left.indexOf(text);
    if (!res || k < 0) return false;
    left.splice(k, 1);
    const meta = Array.isArray(res.steerMeta) ? { steerMeta: res.steerMeta.filter((_, i) => i !== k) } : {};
    d.prepare("UPDATE runs SET result = ? WHERE id = ?").run(JSON.stringify({ ...res, steer: left, ...meta }), id);
    return true;
  }).immediate();
}
const expire = (id: string, uid: string, conv: string | null, ms: number) => {
  setTimeout(() => dropEphemeral(id, uid, conv), Math.max(0, ms)).unref();
};
/** Xóa lượt ẩn danh đã xong và kết quả công cụ lớn lưu kèm nó. */
function dropEphemeral(id: string, uid: string, conv: string | null) {
  const d = init();
  d.prepare("DELETE FROM runs WHERE id = ? AND status != 'running'").run(id);
  if (conv) try { d.prepare("DELETE FROM tool_refs WHERE user_id = ? AND conv = ?").run(uid, conv); } catch { /* chưa có bảng */ }
}

// Chờ quá lâu nghĩa là các lượt trước đang kẹt: báo để người dùng quyết, không treo mãi.
const QUEUE_WAIT_MS = 30 * 60_000;

function launch(id: string, kind: string, body: Record<string, unknown>, user: UserRow, conv: string | null,
  seed?: { at: number; authMs: number }, before?: Promise<void>) {
  const ctl = new AbortController();
  live.set(id, { store: "sqlite", at: Date.now(), s: 0, text: "", ctl, conv, uid: user.id, inbox: [], kind });
  remotePoll();
  // Lượt chat: đo từng chặng (tracing.ts). Lượt chạy lại sau khi máy chủ khởi động không có seed (không đo được phần kiểm tra phiên).
  const tr = kind === "chat" ? beginTrace("chat", seed) : null;
  if (tr) tr.attrs["synchro.turn"] = turnTag(id);
  const go = (f: () => void) => (tr ? withTrace(tr, f) : f());
  const halted = () => ({ http: 200, json: { text: liveText(id)?.text ?? "", cancelled: true } });
  scope.run({ id }, () => go(() => {
    (async () => {
      const q0 = Date.now();
      // Dừng trong lúc còn chờ: acquire bên dưới thấy tín hiệu và kết thúc lượt là đã dừng.
      if (before) await Promise.race([before, aborted(ctl.signal)]);
      const slot = await acquire({ uid: user.id, lane: "run", limit: turnsLimit(user), total: turnsTotal(user), signal: ctl.signal, maxWaitMs: QUEUE_WAIT_MS, onWait: (w) => progress("note", WAIT_NOTE[w]) });
      addSpan("queue", "queue", q0);
      if (slot === "cancelled") return { http: 200, json: { text: "", cancelled: true } };
      if (slot === "timeout") return { http: 503, json: { error: "Lượt này đã xếp hàng quá lâu nên Synchro dừng lại. Hãy dừng bớt lượt đang chạy rồi gửi lại." } };
      if (kind === "chat") stage({ p: "prep" });
      return await withSlot(slot, async () => {
      // Lượt chat: luôn dùng chatengine của chính gói này (import có bộ nhớ đệm; gói chưa nạp như route "Chạy ngay" của tác vụ nền thì nạp lúc này),
      // không dùng hàm ghi sau cùng vào bảng toàn cục. Bản dev (turbopack) biên dịch route mới là dựng thêm một bộ mô-đun riêng; hàm chat của bộ đó
      // từng hỏng phần phụ thuộc ("expandFileRefs is not a function") mà vẫn đè lên bảng chung, khiến mọi lượt chat sau đó lỗi 502 tới khi khởi động lại.
      // Gói nào có kho này cũng nạp được chatengine (import động ngay đây), nên production chạy như trước. Không nạp được (bộ kiểm thử dịch
      // riêng từng tệp, không có đường import động) thì dùng bộ chạy đã đăng ký như cũ.
      // Việc tự động chạy bằng Synchro Code (tasks.ts): bộ chạy nằm ở taskagent.ts.
      if (!executors.has(kind) && kind === "agent") await import("../taskagent");
      const own = kind === "chat" ? await import("../chatengine").then((m) => m.chatExec, (e) => { console.error("[runs] không nạp được chatengine, dùng bộ chạy đã đăng ký", e); return undefined; }) : undefined;
      const f = own ?? executors.get(kind);
      if (!f) return { http: 500, json: { error: `Không có bộ chạy cho loại "${kind}".` } };
      return await f(body, user);
      });
    })().then((r) => {
      // Người dùng đã bấm Dừng: lỗi sau đó (lời gọi bị hủy giữa chừng) là do dừng, không phải lượt lỗi. Ghi là lỗi thì
      // bộ hẹn giờ của Autopilot tự chạy lại đúng việc người dùng vừa dừng.
      return ctl.signal.aborted && r.http >= 300 ? halted() : r;
    }, (e) => {
      if (ctl.signal.aborted) return halted();
      throw e;
    }).then((r) => {
      if (tr) endTrace(tr, r.http);
      noteRun(kind, body.model, r.http, r.json);
      finish(id, r.http, r.json);
    }, (e) => {
      const why = String((e as Error)?.message ?? e);
      if (tr) endTrace(tr, 502);
      recordOps("server", `run ${kind}: ${why}`);
      finish(id, 502, { error: why });
    });
  }));
}

const aborted = (s: AbortSignal) => new Promise<void>((ok) => {
  if (s.aborted) ok(); else s.addEventListener("abort", () => ok(), { once: true });
});
/** Tạo lượt mới và chạy ngay ở nền; trả về id để trình duyệt theo dõi. */
/** seed: lúc yêu cầu tới và thời gian kiểm tra phiên (route /api/llm), để đo độ trễ từ đầu; id: mã lượt tính sẵn từ mã
 *  lần gửi của trình duyệt. */
export function startRun(user: UserRow, kind: string, body: Record<string, unknown>, conv?: string | null,
  seed?: { at: number; authMs: number; id?: string }): string {
  const id = seed?.id ?? "run_" + crypto.randomBytes(12).toString("base64url");
  const raw = JSON.stringify(body);
  const now = Date.now();
  const eph = body.incognito === true;
  init().prepare("INSERT INTO runs (id, user_id, conv, kind, status, req, events, created_at, updated_at, ephemeral) VALUES (?, ?, ?, ?, 'running', ?, '[]', ?, ?, ?)")
    .run(id, user.id, conv ?? null, kind, !eph && raw.length <= REQ_MAX ? raw : null, now, now, eph ? 1 : null);
  launch(id, kind, body, user, conv ?? null, seed);
  return id;
}

/** Việc một lượt bị ngắt đã làm, đọc từ các bước đã ghi: chữ đang viết, tệp đã giao, dấu vết công cụ (để model làm tiếp
 *  mà không làm lại). */
function workDone(d: ReturnType<typeof init>, r: Row) {
  const files: OutFile[] = [], tools = new Map<number, { name: string; label: string; ok: boolean; sum: string }>();
  for (const e of eventsOf(d, r.id, r.events)) {
    if (e.kind === "tool") {
      const sum = "Máy chủ khởi động lại khi công cụ đang chạy; chưa có kết quả.";
      tools.set(e.seq, { name: "tool", label: e.text, ok: false, sum });
    }
    if (e.kind !== "res") continue;
    let j: { ref?: number; ok?: boolean; name?: string; sum?: string; outs?: unknown };
    try { j = JSON.parse(e.text) as typeof j; } catch (x) {
      console.warn(`[runs] bước ${e.seq} của ${r.id} không đọc được:`, (x as Error).message);
      continue;
    }
    const t = tools.get(Number(j.ref));
    if (t) tools.set(Number(j.ref), { name: j.name ?? t.name, label: t.label, ok: !!j.ok, sum: j.sum ?? "" });
    for (const id of Array.isArray(j.outs) ? j.outs : []) {
      // Bản mới của cùng tệp thay bản cũ: bản cũ đã bị xóa nên không tìm thấy, bỏ qua.
      const f = typeof id === "string" ? outputFile(r.user_id, id) : null;
      if (f) files.push({ id: f.id, name: f.name, mime: f.mime, size: f.size });
    }
  }
  const trace = [...tools].map(([seq, t]) => ({
    id: `ev_${seq}`, name: t.name, label: t.label, input: "", status: t.ok ? "ok" : "error", summary: t.sum,
  }));
  return {
    ...(r.partial?.trim() ? { text: r.partial } : {}), ...(files.length ? { files } : {}),
    ...(trace.length ? { trace } : {}),
  };
}

/** Gọi một lần lúc máy chủ khởi động: lượt đang chạy dở khi máy chủ tắt được chạy lại (tối đa MAX_ATTEMPTS lần). */
// Deploy xanh/lam: tiến trình này phục vụ yêu cầu (là secondary) từ trước khi nhận vai primary, nên lượt nó đang chạy không phải lượt dở dang.
// ready: máy chủ đã nóng (bootready.ts). Các lượt chạy lại bắt đầu từng cặp cách nhau gapMs: cả loạt cùng lúc thì mỗi
// lượt một CLI, tranh nhau hai nhân với chính lượt mới của người dùng.
export function resumeInterrupted(ready: Promise<void> = Promise.resolve(), gapMs = 2500) {
  const d = init();
  let n = 0;
  const rows = (d.prepare("SELECT * FROM runs WHERE status = 'running'").all() as Row[]).filter((r) => !live.has(r.id));
  for (const r of rows) {
    // Người dùng đã bấm Dừng trong lúc tiến trình cũ chạy nốt lượt này: kết thúc là đã dừng, không chạy lại.
    if (r.cancel_req) { finish(r.id, 200, { text: "", ...workDone(d, r), cancelled: true }); continue; }
    const user = getUser(r.user_id);
    // Không chạy lại được thì phần đã làm vẫn tới người dùng, "Thử lại" làm tiếp từ đó.
    const kept = workDone(d, r);
    if (!r.req || !user || r.attempts >= MAX_ATTEMPTS) {
      const error = "Lượt trả lời bị gián đoạn khi máy chủ khởi động lại. Hãy gửi lại tin nhắn.";
      finish(r.id, 503, { error, ...kept });
      continue;
    }
    // Chạy lại từ đầu có thể gửi thư, tạo hóa đơn lần hai: dừng ở đây, nói rõ đã làm gì để người dùng kiểm tra.
    const done = r.effects ? (JSON.parse(r.effects) as string[]) : [];
    if (done.length) { finish(r.id, 503, { error: `Máy chủ khởi động lại khi lượt này đang chạy. Lượt đã bắt đầu: ${done.slice(0, 3).join("; ")}. Synchro không tự chạy lại để tránh làm hai lần. Hãy kiểm tra kết quả rồi nhắn tiếp nếu cần.`, partialWork: true, ...kept }); continue; }
    d.prepare("UPDATE runs SET attempts = attempts + 1, updated_at = ? WHERE id = ?").run(Date.now(), r.id);
    scope.run({ id: r.id }, () => progress("note", "Máy chủ vừa khởi động lại, Synchro đang chạy lại lượt này"));
    const wait = Math.floor(n++ / 2) * gapMs;
    launch(r.id, r.kind, JSON.parse(r.req), user, r.conv, undefined,
      ready.then(() => (wait ? new Promise<void>((ok) => { setTimeout(ok, wait); }) : undefined)));
  }
  return rows.length;
}

/** Lượt nhìn từ luồng SSE (stream.ts, /api/runs/<id>): bước đã lưu, chữ đang viết, kết quả cuối; lượt ở tiến trình khác thì đọc lại cơ sở dữ liệu. */
export function chatSource(id: string): RunSource {
  let now: PublicRun | null = null;
  const read = () => (now ??= getRun(id));
  const steps = (r: PublicRun): Step[] => r.events.map((e) => ({ seq: e.seq, data: e }));
  const fin = (r: PublicRun) => ({ status: r.status, http: r.http, result: r.result });
  const end = (r: PublicRun) => (r.status !== "running" ? fin(r) : null);
  return {
    subscribe: (k) => watch(id, (m) => {
      if (m.event) k.step({ seq: m.event.seq, data: m.event });
      if (m.delta) k.delta(m.delta);
      if (m.stage) k.stage?.(m.stage);
      if (m.done) k.done(fin(m.done));
      if (m.moved) k.close();
    }),
    head: () => { const r = read(); return { id, kind: r?.kind ?? "chat", status: r?.status ?? "error", running: r?.status === "running", count: r?.events.at(-1)?.seq ?? 0 }; },
    replay: () => (read() ? steps(read()!) : []),
    snapshot: () => liveText(id),
    stage: () => liveStage(id),
    ended: () => { const r = read(); return r ? end(r) : { status: "error", http: 404, result: null }; },
    poll: () => { const r = getRun(id); return r ? { steps: steps(r), ended: end(r) } : null; },
  };
}
