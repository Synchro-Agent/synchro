// Autopilot (trước đây là Hộp thư): người dùng giao một việc chạy ngay, một lần vào lúc đã hẹn, mỗi N giờ, mỗi ngày,
// các ngày làm việc, mỗi tuần hoặc theo cron (server/schedule.ts). Đến giờ, bộ hẹn giờ trên máy chủ tạo một lượt chạy
// bền (runs.ts) đi đúng đường của một lượt chat bình thường (chatExec: cùng định tuyến model, cùng hạn mức của chính
// người dùng, skill, connector, web, trình duyệt, chạy code, artifact, ảnh, tệp). Máy người dùng tắt hay đóng tab vẫn
// chạy. Xong thì kết quả thành một đoạn chat thường để hỏi tiếp, có thông báo trong app và email nếu người dùng bật
// (autopilot.ts). Mỗi lần đến hạn chỉ chạy một lần (giành lượt bằng câu lệnh UPDATE có điều kiện).
// - Trình duyệt: "auto" dùng trình duyệt của Synchro trên máy chủ, Chrome của người dùng khi cần tài khoản họ đã đăng nhập và Chrome đang
//   kết nối; "user" chờ Chrome của người dùng kết nối (tối đa CHROME_WAIT_MS) rồi mới chạy; "synchro" chỉ dùng trình duyệt của máy chủ.
// - Nhớ: mỗi lần chạy nhận kết quả các lần trước và các đề xuất đã gửi (so sánh, không lặp lại).
// - Lỗi (model quá tải, mất mạng…): tự chạy lại tối đa MAX_RETRY lần, cách RETRY_MS. Hết hạn mức thì không chạy lại;
//   lần đã gửi thư, ghi connector hay thao tác trên trang thật cũng không: chạy lại là làm việc đó hai lần.
// - Đề xuất chờ duyệt (proposals): việc cần người dùng đồng ý (tạo skill, hành động có tác động, trang web mới, công cụ để "hỏi trước")
//   không tự làm mà vào mục Cần duyệt của Autopilot; người dùng duyệt thì Synchro làm (automate.ts).
import "server-only";
import { parseOrch, type OrchState } from "../shared/orchestra";
import crypto from "node:crypto";
import { can, db, deniedMsg, getSetting, getUser, setSetting } from "./authstore";
import { cancelRun, getRun, runEffects, startRun, type PublicRun } from "./runs";
import { knownModel, movedModel } from "./ai/modelnow";
import { loginTime } from "./ai/cli_auth";
import { CLIS, type Cli } from "./ai/cli_runtime";
import { SUB } from "./ai/subs";
import { extLive } from "./browserext";
import { firstLine } from "../shared/apline";
import { isEffort, type Effort } from "../shared/catalog";
import { usedOf, type Used } from "../shared/taskused";
import { TOO_OLD } from "../shared/taskerr";
import { gapText, parseGap } from "../shared/gap";
import { checkSchedule, cleanSchedule, localTime, nextRun, scheduleDesc, ScheduleError } from "./schedule";
import type { Schedule } from "./schedule";
import { deliverResult, storedOf } from "./autopilot";

export { cleanSchedule, localTime, nextRun, scheduleDesc, type Schedule };
export type BrowserPref = "auto" | "synchro" | "user";
/** chat: lượt chat đủ công cụ (web, trình duyệt, Chrome, connector, skill, chạy code, artifact, ảnh); code: Synchro
 *  Code trong workspace riêng của việc (sửa tệp, lệnh, git, PR). */
export type Engine = "chat" | "code";
/** schedule: JSON của lịch cộng cách báo kết quả (autopilot.ts Stored). */
export type TaskRow = {
  id: string; owner: string; title: string; prompt: string; schedule: string; model: string | null; enabled: number;
  next_run_at: number | null; last_run_at: number | null; created_at: number; browser: BrowserPref; memory: number;
  wait_since: number | null; retries: number; engine: Engine; hold: string | null;
  /** Mức nỗ lực riêng của việc; null là để Synchro chọn theo từng lần. */
  effort: Effort | null;
  /** 1: được tự gửi ra ngoài; 0: phải chờ duyệt từng lần; null: việc có từ trước khi có lựa chọn này (sendRule). */
  send: number | null;
};
/** Hãng từ chối phiên đăng nhập của gói mà việc ghim. login: lần đăng nhập lúc bị từ chối (khác đi là người dùng đã đăng
 *  nhập lại); n: số lần liên tiếp; off: việc đã tự tạm dừng vì thế, đăng nhập lại là tự chạy tiếp. */
type Hold = { cli: Cli; login: number; n: number; off?: boolean };
const holdOf = (r: Pick<TaskRow, "hold">): Hold | null => (r.hold ? JSON.parse(r.hold) as Hold : null);
const scheduleOf = (r: Pick<TaskRow, "schedule">): Schedule => {
  const { notify: _n, lang: _l, ...s } = storedOf(r);
  return s;
};
export type LastRun = { run: string; status: string; at: number; chat?: number } | null;
export type PublicTask = Omit<TaskRow, "schedule" | "enabled" | "owner" | "memory" | "hold" | "send"> & {
  schedule: Schedule; enabled: boolean; memory: boolean; email: boolean; runs: number; last: LastRun; pending: number;
  sid: string | null;
  /** Tên gói phải đăng nhập lại thì việc này mới chạy tiếp (nó đã tự tạm dừng). */
  relogin: string | null;
  send: boolean | null;
  /** Trang người dùng đã cho riêng việc này bấm và gõ (actSites). */
  acts: string[];
};
export const TASK_LIMITS = { perUser: 30, prompt: 8000, title: 120, minHourlyGapMs: 55 * 60_000 };
export const MAX_RETRY = 2;
const RETRY_MS = () => Number(process.env.SYNCHRO_TASK_RETRY_MS) || 10 * 60_000;
// Giá trị "Tự động" của bộ chọn model (router.ts AUTO); không nhập router.ts vào đây vì nó kéo theo cả bộ định tuyến.
const AUTO_MODEL = "auto";
const CHROME_WAIT_MS = () => Number(process.env.SYNCHRO_CHROME_WAIT_MS) || 12 * 3600_000;

export class TaskError extends Error { constructor(m: string, public status = 400) { super(m); } }
const fail = (m: string, status = 400): never => { throw new TaskError(m, status); };

// Bảng tasks, task_runs (kể cả cột thêm sau: trình duyệt, nhớ kết quả cũ, chờ Chrome, số lần thử lại; loại lượt, ghi chú, đã xét thử lại),
// notices, proposals: db/migrations/001_baseline.sql, 002_reconcile.columns.json (bộ chạy migration tạo khi mở cơ sở dữ liệu).
let ready = false;
function init() {
  const d = db();
  if (!ready) {
    // Công cụ gửi đề xuất đổi tên theo Autopilot: hướng dẫn của việc đã tạo từ trước (bộ lên kế hoạch viết tên công cụ
    // vào đó) đổi một lần sang tên mới, nếu không model đọc thấy tên công cụ không còn trong danh sách công cụ của
    // lượt.
    if (getSetting("autopilot_tool_renamed", "") !== "1") {
      d.prepare("UPDATE tasks SET prompt = REPLACE(prompt, 'inbox_propose', 'autopilot_propose') WHERE prompt LIKE ?")
        .run("%inbox_propose%");
      setSetting("autopilot_tool_renamed", "1");
    }
    ready = true;
  }
  return d;
}

export const cleanBrowser = (x: unknown, cur: BrowserPref = "auto"): BrowserPref => (x === "auto" || x === "synchro" || x === "user" ? x : cur);
export const cleanEngine = (x: unknown, cur: Engine = "chat"): Engine => (x === "chat" || x === "code" ? x : cur);
/** Mã phiên workspace (số) riêng cho mỗi việc tự động chạy bằng Synchro Code, cố định giữa các lần chạy (repo, tệp giữ lại). */
export const taskSid = (taskId: string) => "9" + String(parseInt(crypto.createHash("sha1").update(taskId).digest("hex").slice(0, 12), 16) % 1e14).padStart(14, "0");
// Synchro Code cần quyền của quản trị viên.
const NO_CODE = "Quản trị viên chưa cho phép tài khoản của bạn dùng Levitate, "
  + "nên việc này chưa chạy bằng Levitate được.";
const codeOk = (uid: string, engine: Engine) => {
  const u = engine === "code" ? getUser(uid) : null;
  if (engine === "code" && (!u || !can(u, "code"))) fail(u ? deniedMsg(u, ["code"], NO_CODE) : NO_CODE, 403);
};

/** Trạng thái của lượt chạy như Autopilot hiện. Lượt người dùng bấm Dừng kết thúc ở "done" kèm cancelled (runs.ts): ghi
 *  riêng là "stopped", vì nó không phải kết quả của việc. */
const runStatus = (run: Pick<PublicRun, "status" | "result"> | null | undefined): string | undefined =>
  run?.status === "done" && (run.result as { cancelled?: boolean } | null)?.cancelled ? "stopped" : run?.status;

// Lần chạy gần nhất của việc; chat: đoạn chat chứa kết quả (nút "Mở đoạn chat" trên thẻ việc).
function lastOf(d: ReturnType<typeof init>, taskId: string, uid: string): LastRun {
  const sql = "SELECT run_id, at, result FROM task_runs WHERE task_id = ? AND kind = 'run' ORDER BY at DESC LIMIT 1";
  const r = d.prepare(sql).get(taskId) as { run_id: string; at: number; result: string | null } | undefined;
  if (!r) return null;
  const k = r.result ? parseKept(r.result) : null;
  const status = k?.status ?? runStatus(getRun(r.run_id, uid)) ?? "error";
  return { run: r.run_id, at: r.at, status, ...(k?.chat ? { chat: k.chat } : {}) };
}
const pub = (d: ReturnType<typeof init>, r: TaskRow, runs = 0, pending = 0): PublicTask => {
  const { schedule: _s, enabled, owner, memory, hold: _h, send, ...rest } = r, hold = holdOf(r);
  return {
    ...rest, schedule: scheduleOf(r), enabled: !!enabled, memory: !!memory, email: storedOf(r).notify === "email", runs,
    pending,
    last: lastOf(d, r.id, owner), sid: r.engine === "code" ? taskSid(r.id) : null,
    relogin: hold?.off ? SUB[hold.cli].name : null, send: send === null ? null : !!send, acts: actSites(owner, r.id),
  };
};
const one = (d: ReturnType<typeof init>, id: string) => pub(d, d.prepare("SELECT * FROM tasks WHERE id = ?").get(id) as TaskRow);

export function listTasks(uid: string): PublicTask[] {
  const d = init();
  const n = new Map((d.prepare("SELECT task_id, COUNT(*) AS n FROM task_runs WHERE owner = ? AND kind = 'run' GROUP BY task_id").all(uid) as { task_id: string; n: number }[]).map((x) => [x.task_id, x.n]));
  const p = new Map((d.prepare("SELECT task_id, COUNT(*) AS n FROM proposals WHERE owner = ? AND status = 'pending' GROUP BY task_id").all(uid) as { task_id: string; n: number }[]).map((x) => [x.task_id, x.n]));
  return (d.prepare("SELECT * FROM tasks WHERE owner = ? ORDER BY created_at DESC").all(uid) as TaskRow[]).map((r) => pub(d, r, n.get(r.id) ?? 0, p.get(r.id) ?? 0));
}
export const getTask = (uid: string, id: string) => (init().prepare("SELECT * FROM tasks WHERE id = ? AND owner = ?").get(id, uid) as TaskRow | undefined) ?? null;

type TaskIn = {
  title?: unknown; prompt?: unknown; schedule?: unknown; model?: unknown; browser?: unknown; memory?: unknown;
  enabled?: unknown; engine?: unknown; email?: unknown; lang?: unknown; effort?: unknown; send?: unknown;
  acts?: unknown;
};
const cleanEffort = (x: unknown): Effort | null => (isEffort(x) ? x : null);
const cleanModel = (x: unknown) => (typeof x === "string" && x && x.length <= 120 ? x : null);
const cleanLang = (x: unknown, cur?: "vi" | "en") => (x === "vi" || x === "en" ? x : cur);
const stored = (s: Schedule, email: boolean, lang?: "vi" | "en"): string =>
  JSON.stringify({ ...s, ...(email ? { notify: "email" } : {}), ...(lang ? { lang } : {}) });
/** Lỗi của lịch (cron sai, giờ hẹn đã qua) thành lời báo 400 của việc. */
function checkUser(s: Schedule) {
  try { checkSchedule(s); } catch (e) { if (e instanceof ScheduleError) fail(e.message); throw e; }
}
/** Tên và yêu cầu người dùng gửi lên. */
const sentTitle = (x: unknown): string => (typeof x === "string" && x.trim()
  ? x.trim().slice(0, TASK_LIMITS.title) : fail("Việc tự động cần có tên."));
const sentPrompt = (x: unknown): string => (typeof x === "string" && x.trim() && x.length <= TASK_LIMITS.prompt
  ? x.trim() : fail("Yêu cầu của việc tự động trống hoặc quá dài (tối đa 8.000 ký tự)."));
/** Model gửi lên có thật không (cần hỏi danh sách model nên các route gọi trước khi tạo / sửa việc). Lựa chọn đang lưu
 *  được gửi lại thì không xét: hãng gỡ model đó rồi thì modelNow tìm bản thay, người dùng vẫn sửa được việc. */
export async function checkModel(uid: string, model: unknown, id?: string) {
  const user = getUser(uid), cur = id ? getTask(uid, id)?.model : undefined;
  if (model === undefined || model === null || model === "" || model === AUTO_MODEL || model === cur || !user) return;
  if (typeof model !== "string" || !await knownModel(user, model)) {
    fail("Synchro không có model này. Hãy chọn lại model cho việc.");
  }
}
/** Bật email mà tài khoản chưa xác minh email: thư sẽ không bao giờ được gửi, nên nói ngay lúc bật. */
function checkEmail(uid: string, email: unknown, was = false) {
  if (email === true && !was && !getUser(uid)?.email_verified) {
    fail("Hãy xác minh email của tài khoản trước, rồi mới bật được gửi email khi xong.");
  }
}
/** Lịch người dùng gửi lên, đã chuẩn hóa. Loại lịch hay múi giờ không có thật thì báo lỗi: cleanSchedule đổi chúng thành
 *  "chạy ngay" và giờ Việt Nam, việc chạy lúc người dùng không hề đặt. Có gửi giờ hẹn mà giờ đó không đọc được (ô ngày bỏ trống) thì báo lỗi: "một
 *  lần" không có giờ hẹn nghĩa là chạy ngay, nên bỏ qua giờ hỏng là làm ngay một việc người dùng muốn làm sau. */
function sentSchedule(x: unknown): Schedule {
  const s = cleanSchedule(x), raw = (x ?? {}) as { kind?: unknown; tz?: unknown };
  if (raw.kind !== s.kind) fail("Lịch chạy không hợp lệ. Hãy chọn lại lịch.");
  if ((raw.tz ?? s.tz) !== s.tz) fail("Múi giờ không hợp lệ. Hãy chọn lại múi giờ.");
  if (s.kind === "once" && !s.at && typeof (x as Partial<Schedule> | null)?.at === "string") {
    fail("Hãy chọn ngày và giờ chạy.");
  }
  return s;
}
/** Lịch người dùng vừa đặt, đã kiểm tra. */
function userSchedule(x: unknown): Schedule {
  const s = sentSchedule(x);
  checkUser(s);
  return s;
}
// So hai lịch đã chuẩn hóa, không phụ thuộc thứ tự khóa của JSON đã lưu.
const schedKey = (s: Schedule) => JSON.stringify(Object.entries(s).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

export function createTask(uid: string, x: TaskIn) {
  const title = sentTitle(x.title), prompt = sentPrompt(x.prompt);
  const d = init();
  if ((d.prepare("SELECT COUNT(*) AS n FROM tasks WHERE owner = ?").get(uid) as { n: number }).n >= TASK_LIMITS.perUser) fail(`Mỗi tài khoản có tối đa ${TASK_LIMITS.perUser} việc tự động.`);
  const s = userSchedule(x.schedule);
  const engine = cleanEngine(x.engine);
  codeOk(uid, engine);
  checkEmail(uid, x.email);
  const now = Date.now();
  const id = "task_" + crypto.randomBytes(8).toString("base64url");
  d.prepare("INSERT INTO tasks (id, owner, title, prompt, schedule, model, enabled, next_run_at, created_at, browser, memory, engine, effort, send) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, uid, title, prompt, stored(s, x.email === true, cleanLang(x.lang)), cleanModel(x.model), nextRun(s, now),
      now, cleanBrowser(x.browser), x.memory === false ? 0 : 1, engine, cleanEffort(x.effort), x.send === true ? 1 : 0);
  return one(d, id);
}

export function updateTask(uid: string, id: string, x: TaskIn) {
  const d = init();
  const r = getTask(uid, id);
  if (!r) return fail("Không tìm thấy việc tự động.", 404);
  const title = x.title === undefined ? r.title : sentTitle(x.title);
  const prompt = x.prompt === undefined ? r.prompt : sentPrompt(x.prompt);
  const cur = scheduleOf(r);
  const s = x.schedule !== undefined ? sentSchedule(x.schedule) : cur;
  // Form sửa việc luôn gửi lại lịch, kể cả khi người dùng chỉ đổi tên hay tắt email: chỉ kiểm tra lịch và tính lại lần
  // chạy khi lịch thật sự đổi. Nếu không, việc một lần đã chạy xong (giờ hẹn đã qua) không sửa được gì nữa, còn việc
  // mỗi vài giờ bị lùi lần chạy kế tiếp mỗi lần sửa tên.
  const moved = schedKey(s) !== schedKey(cur);
  if (moved) checkUser(s);
  // Việc một lần đã được giành (đến hạn) nhưng lượt chưa bao giờ bắt đầu: nó đang chờ Chrome thì bị tạm dừng (lần
  // chờ đã bỏ). Bật lại phải chạy / chờ tiếp như trước khi dừng, không thì bật mà không bao giờ chạy, thẻ vẫn ghi bật.
  const resumes = x.enabled === true && !r.enabled && !r.wait_since && !moved && s.kind === "once" && !!r.last_run_at
    && !d.prepare("SELECT 1 FROM task_runs WHERE task_id = ? AND at >= ? LIMIT 1").get(id, r.last_run_at);
  const ran = !!r.last_run_at && !resumes;
  // Việc một lần đã đến hạn (bộ hẹn giờ đã tắt nó) mà người dùng chọn giờ hay lịch mới: hẹn lại theo lịch mới.
  const rearm = moved && (s.kind === "once" || cur.kind === "once") && ran && !r.enabled && x.enabled === undefined;
  // Việc một lần đã đến hạn và đang chờ Chrome thì không còn lần hẹn nào khác: bật lại (nút trên thẻ, chọn hàng loạt)
  // phải giữ lần chờ đó, nếu không việc mất mà không ai biết.
  const due = !!r.wait_since && !r.enabled && !moved && s.kind === "once";
  const was = storedOf(r), hold = holdOf(r);
  const model = x.model !== undefined ? cleanModel(x.model) ?? r.model : r.model;
  // Việc tự tạm dừng vì gói phải đăng nhập lại, người dùng chọn model khác: hết lý do dừng, chạy tiếp theo lịch.
  const freed = !!hold && model !== r.model;
  const enabled = due && x.enabled === true ? false : typeof x.enabled === "boolean" ? x.enabled
    : rearm || !!r.enabled || (freed && !!hold.off);
  // Tạm dừng, bật lại hay hẹn lại thì thôi chờ Chrome (không thì chạy hai lần); sửa gì khác thì lần đó vẫn chờ tiếp.
  const wait = (x.enabled === false || rearm || (enabled && !r.enabled)) ? null : r.wait_since;
  // Bật lại việc một lần đã hẹn giờ mà chưa chạy, giờ hẹn đã qua trong lúc tạm dừng: báo giờ đã qua để người dùng chọn
  // lại, không chạy ngay một việc có thể có tác dụng phụ mà người dùng tưởng đã hết hạn.
  if (enabled && !r.enabled && !moved && !ran && !resumes && s.kind === "once" && s.at) checkUser(s);
  // Đổi lịch hoặc bật lại thì tính lại lần chạy kế tiếp từ bây giờ.
  const next = !enabled ? r.next_run_at
    : moved || !r.enabled ? nextRun(s, Date.now(), s.kind === "once" && ran && !moved) : r.next_run_at;
  const engine = cleanEngine(x.engine, r.engine);
  if (engine !== r.engine) codeOk(uid, engine);
  checkEmail(uid, x.email, was.notify === "email");
  const plan = stored(s, typeof x.email === "boolean" ? x.email : was.notify === "email", cleanLang(x.lang, was.lang));
  d.prepare("UPDATE tasks SET title = ?, prompt = ?, schedule = ?, enabled = ?, model = ?, next_run_at = ?,"
    + " browser = ?, memory = ?, wait_since = ?, engine = ?, hold = ?, effort = ?, send = ? WHERE id = ?")
    .run(title, prompt, plan, enabled ? 1 : 0, model, next, cleanBrowser(x.browser, r.browser),
      typeof x.memory === "boolean" ? (x.memory ? 1 : 0) : r.memory, wait, engine,
      freed || typeof x.enabled === "boolean" ? null : r.hold,
      x.effort === undefined ? r.effort : cleanEffort(x.effort),
      typeof x.send === "boolean" ? (x.send ? 1 : 0) : r.send, id);
  if (Array.isArray(x.acts)) keepActSites(uid, id, x.acts);
  return one(d, id);
}

/** Xóa việc: dừng luôn các lượt đang chạy của nó, nếu không lượt đó vẫn tốn hạn mức và vẫn gửi tin, đăng bài mà không
 *  còn dòng nào trong Autopilot. Lượt đã xong thì cancelRun không làm gì. */
export function deleteTask(uid: string, id: string) {
  const d = init();
  const runs = d.prepare("SELECT run_id FROM task_runs WHERE task_id = ? AND owner = ?").all(id, uid);
  for (const x of runs as { run_id: string }[]) cancelRun(x.run_id, uid);
  const ok = d.prepare("DELETE FROM tasks WHERE id = ? AND owner = ?").run(id, uid).changes > 0;
  if (ok) { d.prepare("DELETE FROM task_runs WHERE task_id = ?").run(id); d.prepare("DELETE FROM proposals WHERE task_id = ? AND status = 'pending'").run(id); }
  return ok;
}
export function removeUserTasks(uid: string) {
  const d = init();
  for (const t of ["tasks", "task_runs", "notices", "proposals"]) d.prepare(`DELETE FROM ${t} WHERE owner = ?`).run(uid);
}

// ---------------------------------------------------------------- chạy
const SYSTEM = `Bạn là Synchro đang tự chạy một việc người dùng đã giao cho Autopilot. Việc chạy trên máy chủ của \
Synchro (theo lịch, hoặc vì người dùng bấm Chạy ngay); người dùng không ngồi xem và không trả lời câu hỏi giữa chừng \
(có thể họ đang ngủ, đã đóng tab hay gập máy). Kết quả của bạn thành một đoạn chat thường để họ đọc và hỏi tiếp sau.
- Bạn có đủ mọi khả năng như trong chat thường: tìm trên web, trình duyệt, connector, skill, chạy code, artifact \
(trang web, ứng dụng, tài liệu, bản trình bày, biểu đồ), tạo ảnh, tạo tệp. Dùng đúng thứ việc cần, như khi người dùng \
nhắn trực tiếp.
- Tự làm trọn vẹn tới khi có kết quả dùng được: một nguồn lỗi hay bị chặn thì tự thử nguồn / cách khác. Không hỏi lại \
người dùng.
- Số liệu phải có nguồn và thời điểm (giá lúc mấy giờ, ở trang nào). Không bịa; thiếu dữ liệu thì nói rõ thiếu gì và vì sao.
- Có <previous_runs>: so sánh với các lần trước (thay đổi, xu hướng), không lặp lại mục đã báo hay đã đề xuất trước đó trừ khi có điều mới.
- Tạo skill, mua bán, đặt lệnh, xóa dữ liệu của người dùng: không tự làm; gọi autopilot_propose để gửi đề xuất vào \
mục Cần duyệt của Autopilot, người dùng duyệt thì Synchro làm.
- Phân tích, nhận định hay gợi ý (đầu tư, giao dịch, sức khỏe, pháp lý…): đưa thẳng gợi ý cụ thể người dùng cần (ví dụ mua / bán / giữ, vùng giá, mức cắt lỗ), kèm dữ liệu và lập luận làm căn cứ, mức độ chắc chắn và rủi ro chính trong một hai câu.
- Kết quả cuối viết bằng ngôn ngữ người dùng dùng trong yêu cầu, Markdown: dòng đầu là một câu kết luận ngắn nói \
điều người dùng cần biết nhất (danh sách kết quả hiện đúng câu này), viết liền, không phải tiêu đề, không lời chào, \
không in đậm; rồi chi tiết (tiêu đề, gạch đầu dòng, bảng), cuối cùng là mục "Nguồn". Sản phẩm người dùng yêu cầu (trang web, tài liệu, \
bản trình bày, ảnh, tệp) thì làm thành artifact, ảnh hay tệp như trong chat thường.`;
// Gửi ra ngoài: máy chủ tự giữ lời gọi (sendlock.ts), lời dặn chỉ để model đưa đúng nội dung cuối cùng.
const SENDING = {
  free: `- Gửi ra ngoài (email, tin nhắn, bình luận, đăng bài, lịch mời, webhook): người dùng đã cho việc này tự gửi. \
Chỉ gửi đúng thứ yêu cầu nêu, đúng người nhận; thứ không có trong yêu cầu thì gọi autopilot_propose.`,
  lock: `- Gửi ra ngoài (email, tin nhắn, bình luận, đăng bài, lịch mời, webhook, sửa dữ liệu ở ứng dụng khác): việc \
này chưa được tự gửi. Cứ gọi đúng công cụ gửi với người nhận và nội dung cuối cùng: Synchro giữ lời gọi đó lại, đưa nguyên \
văn vào mục Cần duyệt, người dùng bấm Gửi thì Synchro gửi đúng như vậy. Mỗi thứ gọi một lần, không tìm đường khác, \
không dùng autopilot_propose cho việc gửi. Kết quả ghi là đang chờ duyệt, không nói là đã gửi. Đọc, tìm và soạn thư \
nháp thì làm luôn.`,
};
const STATUS: Record<string, string> = { pending: "chờ duyệt", done: "đã duyệt", approved: "đã duyệt", failed: "đã duyệt nhưng lỗi", unsure: "đã duyệt, chưa rõ đã gửi chưa", rejected: "người dùng bỏ qua" };

/** Kết quả các lần chạy trước và đề xuất đã gửi của việc này (để so sánh, không lặp lại). */
function previous(r: TaskRow) {
  const d = init();
  const tz = scheduleOf(r).tz;
  // Lượt chạy bị dọn sau 7 ngày, việc hằng tuần hay hằng tháng thì lần trước luôn cũ hơn thế: đọc bản đã chép trong
  // dòng kết quả trước, lượt vừa xong chưa kịp chép thì đọc thẳng từ lượt.
  const sql = "SELECT run_id, at, result FROM task_runs WHERE task_id = ? AND kind = 'run' ORDER BY at DESC LIMIT 6";
  const runs = (d.prepare(sql).all(r.id) as { run_id: string; at: number; result: string | null }[])
    .map((x) => {
      const kept = x.result ? parseKept(x.result) : null, run = kept ? null : getRun(x.run_id, r.owner);
      const text = kept ? kept.text : (run?.result as { text?: string } | null)?.text;
      return { at: x.at, status: kept?.status ?? runStatus(run), text: String(text ?? "") };
    }).filter((x) => x.status === "done").slice(0, 3)
    .map((x) => `[Lần chạy lúc ${localTime(tz, x.at)}]\n`
      + x.text.replace(/<artifact[\s\S]*?<\/artifact>/g, "(artifact)").slice(0, 2500));
  const props = (d.prepare("SELECT kind, title, status FROM proposals WHERE task_id = ? ORDER BY at DESC LIMIT 40").all(r.id) as { kind: string; title: string; status: string }[])
    .map((p) => `- [${STATUS[p.status] ?? p.status}] ${p.kind === "skill" ? "Skill: " : ""}${p.title}`);
  if (!runs.length && !props.length) return "";
  return `<previous_runs>\n${runs.join("\n\n")}${props.length ? `\n\nĐề xuất đã gửi trước đây:\n${props.join("\n")}` : ""}\n</previous_runs>\n\n`;
}

export type TaskCtx = { id: string; browser: BrowserPref; chrome: boolean };
/** Nội dung gửi bộ chạy chat cho một lần chạy của việc (lần theo lịch, chạy ngay, thử lại) hay việc người dùng đã duyệt (action). */
function taskBody(r: TaskRow, o: { chrome: boolean; note?: string; action?: { title: string; instructions: string }; allow?: string[] }) {
  const s = scheduleOf(r);
  const now = Date.now();
  const n = (init().prepare("SELECT COUNT(*) AS n FROM task_runs WHERE task_id = ? AND kind = 'run'").get(r.id) as { n: number }).n;
  const ctx = `<automation>\nViệc: ${r.title}\nLịch: ${scheduleDesc(s)}\nBây giờ: ${localTime(s.tz, now)} (${s.tz})${o.action ? "" : `\nLần chạy thứ ${n + 1}`}${o.note ? `\nGhi chú: ${o.note}` : ""}${r.engine === "code" ? "\nNơi làm: workspace riêng của việc này trong Levitate, giữ nguyên giữa các lần chạy (repo đã clone, tệp đã tạo lần trước vẫn còn). Làm việc với repo GitHub của người dùng bằng git / gh như trong Levitate; thay đổi lớn thì làm trên nhánh mới và mở pull request để người dùng duyệt." : ""}\n</automation>`;
  const content = o.action
    ? `Người dùng đã duyệt đề xuất "${o.action.title}" của việc tự động này. Hãy làm đúng việc đã được duyệt dưới đây, rồi báo lại ngắn gọn đã làm gì và kết quả ra sao.\n\n${o.action.instructions}`
    : `${r.memory ? previous(r) : ""}${r.prompt}`;
  return {
    // tz: dòng "bây giờ" của lời nhắc theo múi giờ của việc, như chat thường theo múi giờ của trình duyệt.
    system: `${SYSTEM}\n${SENDING[sendRule(r.owner, r.id) === "free" ? "free" : "lock"]}\n\n${ctx}`, messages: [{ role: "user", content }], skills: true, max_tokens: 8000, web: true,
    tz: s.tz,
    // Chưa chọn model thì Tự động, đúng như chat thường (cùng bộ chọn model, cùng cách hạ xuống gói subscription khi
    // hết hạn mức API), nên được định tuyến theo việc và việc nhiều nhánh được chia cho nhóm Orchestra như ở khung
    // chat.
    model: r.model ?? AUTO_MODEL, effort: r.effort ?? "auto", feature: "chat", conv: `task-${r.id}`,
    task: { id: r.id, browser: r.browser, chrome: o.chrome } satisfies TaskCtx,
    ...(r.engine === "code" ? { sid: taskSid(r.id), allow: o.allow ?? [] } : {}),
  };
}
/** Tên dòng kết quả của một việc đã duyệt. */
const actionTitle = (t: string) => `Đã duyệt: ${t}`.slice(0, 200);
/** Lượt chưa kịp bắt đầu (cơ sở dữ liệu đang bận…): hẹn chạy lại được mà không sợ làm hai lần. */
class NotStarted extends Error {}
type LaunchOpts = {
  chrome: boolean; note?: string; action?: { title: string; instructions: string }; allow?: string[];
};
/**
 * Việc ghim một model mà hãng đã gỡ: gửi nguyên tên cũ thì lần nào cũng lỗi tới khi người dùng vào sửa. Chạy bằng bản
 * thay thế (ai/modelnow.ts), và ghi rõ ở kết quả (không đổi lựa chọn đã lưu).
 */
async function modelNow(r: TaskRow): Promise<{ r: TaskRow; note?: string }> {
  const user = getUser(r.owner);
  if (!r.model || r.model === AUTO_MODEL || !user) return { r };
  try {
    const m = await movedModel(user, r.model);
    if (!m) return { r };
    const gone = m.why === "gone";
    if (!m.to) {
      return { r: { ...r, model: AUTO_MODEL }, note: gone ? `Hãng đã gỡ ${m.was}, lần này Tự động chọn model.`
        : `Gói của bạn chưa chạy được ${m.was}, lần này Tự động chọn model.` };
    }
    return { r: { ...r, model: m.to }, note: gone ? `Hãng đã gỡ ${m.was}, lần này chạy bằng ${m.name}.`
      : `Gói của bạn chưa chạy được ${m.was}, lần này chạy bằng ${m.name}.` };
  } catch (e) {
    console.warn("[tasks] chưa kiểm tra được model của việc, chạy như đã đặt:", (e as Error).message);
    return { r };
  }
}
/** go: bộ hẹn giờ hỏi lại việc còn được chạy không sau bước chờ modelNow (đọc sổ model, hỏi CLI có khi mất vài giây):
 *  người dùng xóa hay tạm dừng việc trong lúc đó thì deleteTask chưa thấy lượt nào để dừng, lượt vẫn gửi thư. */
async function launch(r0: TaskRow, o0: LaunchOpts, go?: () => boolean) {
  const begin = async () => {
    const { r, note } = await modelNow(r0);
    if (go && !go()) return null;
    return launchWith(r, { ...o0, note: [note, o0.note].filter(Boolean).join("\n") || undefined });
  };
  if (o0.action) return begin();
  // Hai lần bấm Chạy ngay, hay bấm đúng lúc lịch tới giờ: lần sau nhận chính lượt đang bắt đầu, không mở lượt thứ hai.
  const had = starting.get(r0.id);
  if (had) return had;
  const p = begin().finally(() => { starting.delete(r0.id); });
  starting.set(r0.id, p);
  return p;
}
// Lượt đang được chuẩn bị của mỗi việc. Toàn cục vì route Chạy ngay và bộ hẹn giờ được đóng gói riêng.
const starting: Map<string, Promise<string | null>> =
  ((globalThis as { __synchroStarting?: Map<string, Promise<string | null>> }).__synchroStarting ??= new Map());
/** Lượt đang chạy của việc (không tính hành động người dùng đã duyệt). */
const runningNow = (id: string) => (init().prepare(`SELECT t.run_id FROM task_runs t JOIN runs r ON r.id = t.run_id
  WHERE t.task_id = ? AND t.kind = 'run' AND r.status = 'running' ORDER BY t.at DESC LIMIT 1`).get(id) as
  { run_id: string } | undefined)?.run_id;
/** Lượt đang chuẩn bị hay đang chạy của việc. Không có thì trả lời ngay, không nhường nhịp cho lời gọi khác chen vào. */
const current = (id: string) => starting.get(id) ?? runningNow(id);
function launchWith(r: TaskRow, o: LaunchOpts): string | null {
  const user = getUser(r.owner);
  if (!user || user.status !== "active") return null;
  let runId: string;
  try {
    runId = startRun(user, r.engine === "code" ? "agent" : "chat", taskBody(r, o), `task-${r.id}`);
  } catch (e) { throw new NotStarted((e as Error).message); }
  init().prepare("INSERT INTO task_runs (run_id, task_id, owner, title, at, kind, note) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(runId, r.id, r.owner, o.action ? actionTitle(o.action.title) : r.title, Date.now(),
      o.action ? "action" : "run", o.note ?? null);
  return runId;
}
// Quản trị viên tắt "Your Chrome" cho tài khoản: không chờ Chrome, việc đặt dùng Chrome chạy bằng trình duyệt của Synchro.
const chromeLocked = (uid: string) => { const u = getUser(uid); return !!u && !can(u, "chrome"); };
const LOCKED_NOTE = "Tài khoản này chưa dùng được Chrome của người dùng: làm bằng trình duyệt của Synchro.";
const NO_WAIT_NOTE = "Người dùng chọn chạy luôn, không chờ Chrome của họ: làm bằng trình duyệt của Synchro, phần cần tài "
  + "khoản của người dùng thì ghi rõ chưa làm được.";
const NO_CHROME = "Quản trị viên chưa cho phép tài khoản của bạn dùng Chrome của bạn với Synchro. "
  + "Đổi trình duyệt của việc này sang Tự chọn hoặc Trình duyệt của Synchro.";
const chromeOn = async (uid: string) => !chromeLocked(uid) && (await extLive(uid).catch(() => ({ connected: false }))).connected;

/** Người dùng đã tự chạy lại (nút "Chạy lại" / "Chạy ngay"): các lần lỗi trước của việc này không được bộ hẹn giờ tự chạy lại nữa,
 *  nếu không việc có tác dụng phụ (gửi tin, đăng bài) sẽ chạy hai lần. retried = 2: đã xử lý, không thử lại. */
export function supersede(taskId: string, newRun: string) {
  return init().prepare("UPDATE task_runs SET retried = 2 WHERE task_id = ? AND kind = 'run' AND retried = 0 AND run_id != ?").run(taskId, newRun).changes;
}
/** Chạy ngay (nút "Chạy ngay"), không đổi lịch. Việc đặt dùng Chrome của người dùng thì Chrome phải đang kết nối. Đang
 *  có lượt chạy (bấm đúp, bấm ở hai thiết bị) thì trả về chính lượt đó (already): chạy lần hai là gửi thư, đăng bài hai
 *  lần. */
export async function runNow(uid: string, id: string): Promise<{ run: string; already?: true }> {
  const r = getTask(uid, id);
  if (!r) return fail("Không tìm thấy việc tự động.", 404);
  getRun("", uid); // tạo bảng runs nếu máy chủ vừa khởi động
  const same = async () => { const run = await current(id); return run ? { run, already: true as const } : null; };
  const going = current(id) && await same();
  if (going) return going;
  const chrome = await chromeOn(uid);
  if (r.browser === "user" && !chrome && chromeLocked(uid)) fail(deniedMsg(getUser(uid)!, ["chrome"], NO_CHROME), 403);
  if (r.browser === "user" && !chrome) fail("Việc này đặt chạy bằng Chrome của bạn nhưng Chrome chưa kết nối với Synchro. Mở Chrome có cài tiện ích Synchro rồi thử lại, hoặc đổi trình duyệt của việc thành Tự chọn.", 409);
  // Hỏi lại sau bước chờ hỏi Chrome: lần bấm kia có thể đã bắt đầu lượt trong lúc đó.
  const late = current(id) && await same();
  if (late) return late;
  // Việc "một lần, chạy ngay" vừa tạo mà nhịp hẹn giờ chưa kịp chạy: lần này chính là lần đó, không để nó chạy thêm.
  const s = scheduleOf(r), first = r.enabled && s.kind === "once" && !s.at && r.next_run_at !== null;
  const took = first && init().prepare(`UPDATE tasks SET enabled = 0, next_run_at = NULL WHERE id = ?
    AND next_run_at = ?`).run(id, r.next_run_at).changes === 1;
  const run = await launch(r, { chrome }).catch((e) => {
    if (took) {
      init().prepare("UPDATE tasks SET enabled = 1, next_run_at = ? WHERE id = ?").run(r.next_run_at, id);
    }
    throw e;
  });
  if (!run) return fail("Tài khoản không còn hoạt động.", 403);
  init().prepare("UPDATE tasks SET last_run_at = ?, wait_since = NULL WHERE id = ?").run(Date.now(), id);
  supersede(r.id, run);
  return { run };
}
/** Người dùng quyết thay vì chờ Chrome: "run" chạy luôn bằng trình duyệt của Synchro, "skip" bỏ lần này. Giành lần chờ
 *  trước khi làm: bộ hẹn giờ cũng có thể vừa thấy Chrome kết nối lại đúng lúc đó, và bấm đúp không được chạy hai lần. */
export async function endWait(uid: string, id: string, how: "run" | "skip"): Promise<{ run?: string }> {
  const r = getTask(uid, id);
  if (!r) return fail("Không tìm thấy việc tự động.", 404);
  const d = init(), took = d.prepare("UPDATE tasks SET wait_since = NULL WHERE id = ? AND wait_since = ?")
    .run(id, r.wait_since).changes === 1;
  if (!took) return fail("Việc này không còn chờ Chrome của bạn nữa.", 409);
  if (how === "skip") return {};
  try {
    const run = await launch(r, { chrome: false, note: NO_WAIT_NOTE });
    return run ? { run } : fail("Tài khoản không còn hoạt động.", 403);
  } catch (e) {
    d.prepare("UPDATE tasks SET wait_since = ? WHERE id = ? AND wait_since IS NULL").run(r.wait_since, id);
    throw e;
  }
}
/** Chạy việc người dùng vừa duyệt (đề xuất kind "action"): một lượt riêng của việc, kết quả vào Autopilot. */
export async function runApproved(uid: string, taskId: string | null, title: string, instructions: string, allow: string[] = []) {
  const r = taskId ? getTask(uid, taskId) : null;
  const base: TaskRow = r ?? { id: taskId ?? "manual", owner: uid, title, prompt: instructions, schedule: JSON.stringify(cleanSchedule({})), model: null, enabled: 0, next_run_at: null, last_run_at: null, created_at: Date.now(), browser: "auto", memory: 0, wait_since: null, retries: 0, engine: "chat", hold: null, effort: null, send: null };
  const run = await launch(base, { chrome: await chromeOn(uid), action: { title, instructions }, allow });
  if (!run) return fail("Tài khoản không còn hoạt động.", 403);
  return run;
}

/** Việc còn được chạy không, đọc lại sau mỗi bước chờ (hỏi Chrome mất vài giây): người dùng có thể vừa xóa hay tạm dừng
 *  việc. off: việc đã tắt sẵn lúc giành lượt (việc một lần) thì "tắt" không có nghĩa là người dùng tạm dừng. */
const still = (r: TaskRow, off: boolean) => {
  const cur = getTask(r.owner, r.id);
  return !!cur && (off || !!cur.enabled);
};
/** Việc đến hạn: giành lượt, hẹn lần kế tiếp rồi chạy. */
async function runDue(d: ReturnType<typeof init>, r: TaskRow, now: number) {
  const s = scheduleOf(r);
  // Máy chủ tắt lâu bỏ lỡ nhiều lần: chỉ chạy một lần rồi hẹn lần kế tiếp tính từ bây giờ.
  const next = nextRun(s, Math.max(now, r.next_run_at ?? now), true);
  const claimed = d.prepare(`UPDATE tasks SET next_run_at = ?, last_run_at = ?, enabled = ?, retries = 0
    WHERE id = ? AND next_run_at = ?`).run(next, now, next === null ? 0 : 1, r.id, r.next_run_at).changes === 1;
  if (!claimed) return false;
  const chrome = r.browser === "synchro" ? false : await chromeOn(r.owner);
  if (!still(r, next === null)) return false;
  // Việc cần Chrome của người dùng mà Chrome đang tắt (máy ngủ): chờ tới khi Chrome kết nối lại.
  if (r.browser === "user" && !chrome && !chromeLocked(r.owner)) {
    d.prepare("UPDATE tasks SET wait_since = ? WHERE id = ?").run(now, r.id);
    return false;
  }
  const note = r.browser === "user" && !chrome ? LOCKED_NOTE : undefined;
  return !!await launch(r, { chrome, note }, () => still(r, next === null));
}
/** Việc đang chờ Chrome của người dùng: chạy khi Chrome đã kết nối hoặc đã chờ quá lâu. */
async function runWaiting(d: ReturnType<typeof init>, r: TaskRow, now: number) {
  // Việc đã được đổi sang trình duyệt khác trong lúc chờ thì không còn gì phải chờ.
  const mine = r.browser === "user";
  const since = r.wait_since ?? now, locked = chromeLocked(r.owner);
  const chrome = r.browser === "synchro" ? false : await chromeOn(r.owner);
  if (mine && !chrome && !locked && now - since < CHROME_WAIT_MS()) return false;
  const got = d.prepare("UPDATE tasks SET wait_since = NULL WHERE id = ? AND wait_since = ?").run(r.id, r.wait_since);
  if (got.changes !== 1) return false;
  const waited = Math.round((now - since) / 60_000);
  const span = waited >= 90 ? `${Math.round(waited / 60)} giờ` : `${Math.max(waited, 1)} phút`;
  const on = waited >= 2 ? `Đã chờ Chrome của người dùng kết nối lại ${span} rồi mới chạy.` : undefined;
  const off = locked ? LOCKED_NOTE : `Chrome của người dùng không kết nối suốt ${span}: làm bằng trình duyệt của `
    + "Synchro, phần cần tài khoản của người dùng thì ghi rõ chưa làm được.";
  // Việc một lần đã tắt sẵn lúc giành lượt; việc lặp lại bị tạm dừng giữa chừng thì enabled = 0.
  return !!await launch(r, { chrome, note: !mine ? undefined : chrome ? on : off }, () => still(r, !r.enabled));
}
/**
 * Lần lỗi được tự chạy lại (tick và retryAhead cùng dùng, để Autopilot không báo "sẽ thử lại" cho lần sẽ không thử):
 * không phải hết hạn mức hay hãng từ chối đăng nhập (gọi lại bao nhiêu lần cũng hỏng), còn lượt thử, người dùng chưa tạm dừng việc (việc một lần thì bộ hẹn giờ tự tắt sau khi chạy,
 * không tính), và chưa làm gì có tác động ra ngoài.
 */
type RunErr = { error?: string; usageLimit?: boolean; relogin?: unknown };
const canRetry = (r: TaskRow, runId: string, err: RunErr | null) => {
  const paused = !r.enabled && scheduleOf(r).kind !== "once";
  return !!err && !err.usageLimit && !err.relogin && r.retries < MAX_RETRY && !paused && !runEffects(runId).length;
};
// Cả câu cho từng gói: thông báo lưu sẵn chỉ dịch được khi đúng là một khóa từ điển.
const RELOGIN_TITLE: Record<Cli, string> = {
  claude: "Autopilot cần bạn đăng nhập lại gói Claude", codex: "Autopilot cần bạn đăng nhập lại gói ChatGPT",
  agy: "Autopilot cần bạn đăng nhập lại gói Gemini", grok: "Autopilot cần bạn đăng nhập lại gói Grok",
};
const RELOGIN_TEXT = "Hãng đã từ chối phiên đăng nhập của gói này hai lần liền, nên các việc tự động dùng gói tạm dừng. "
  + "Đăng nhập lại là chúng tự chạy tiếp theo lịch. Hoặc sửa việc và chọn model Tự động để Synchro dùng gói khác.";
/**
 * Lượt của việc vừa xong: hãng từ chối đăng nhập gói thì đếm, hai lần liền thì tạm dừng việc và báo một lần cho cả gói
 * (việc khác dùng chung gói cũng dừng nhưng không báo thêm). Chạy được một lượt thì hết đếm.
 */
function noteLogin(d: ReturnType<typeof init>, t: TaskRow, at: number, ok: boolean, cli: unknown) {
  if (ok) {
    if (t.hold) d.prepare("UPDATE tasks SET hold = NULL WHERE id = ?").run(t.id);
    return;
  }
  const c = CLIS.find((x) => x === cli), old = holdOf(t);
  if (!c || old?.off) return;
  const login = loginTime(c, t.owner);
  // Đăng nhập lại trong lúc lượt đang chạy: lần từ chối là của phiên cũ.
  if (login > at) return;
  const n = old?.cli === c && old.login === login ? old.n + 1 : 1;
  const off = n > 1 && !!t.enabled && scheduleOf(t).kind !== "once";
  const others = off ? d.prepare("SELECT hold FROM tasks WHERE owner = ? AND id != ? AND hold IS NOT NULL")
    .all(t.owner, t.id) as { hold: string }[] : [];
  const told = others.map(holdOf).some((h) => h?.off && h.cli === c && h.login === login);
  d.prepare("UPDATE tasks SET hold = ?, enabled = ? WHERE id = ?")
    .run(JSON.stringify({ cli: c, login, n, ...(off ? { off } : {}) } satisfies Hold), off ? 0 : t.enabled, t.id);
  if (off && !told) addNotice(t.owner, RELOGIN_TITLE[c], RELOGIN_TEXT, "settings:Providers");
}
/** Việc đã tạm dừng vì gói phải đăng nhập lại: người dùng đăng nhập xong thì bật lại, hẹn lần kế tiếp theo lịch. */
function resumeSignedIn(d: ReturnType<typeof init>, now: number) {
  for (const r of d.prepare("SELECT * FROM tasks WHERE hold IS NOT NULL").all() as TaskRow[]) {
    const h = holdOf(r);
    if (!h?.off || loginTime(h.cli, r.owner) <= h.login) continue;
    d.prepare("UPDATE tasks SET enabled = 1, next_run_at = ?, hold = NULL WHERE id = ? AND hold = ?")
      .run(nextRun(scheduleOf(r), now), r.id, r.hold);
  }
}
/** Một nhịp của bộ hẹn giờ: chạy các việc đến hạn, việc đang chờ Chrome, và chạy lại lần lỗi. Mỗi việc được "giành" trước khi chạy để không bao giờ chạy hai lần. */
export async function tick(now = Date.now()) {
  const d = init();
  let n = 0;
  recoverProposals(now);
  resumeSignedIn(d, now);
  // Một việc hỏng không được chặn các việc sau nó. Việc đã giành mà lượt chưa bắt đầu được thì hẹn lại sau RETRY_MS:
  // việc chạy một lần đã bị tắt lúc giành, không hẹn lại là mất hẳn.
  const failed = (r: TaskRow, e: unknown) => {
    console.error(`[tasks] việc ${r.id} chưa chạy được`, e);
    if (!(e instanceof NotStarted)) return;
    const at = now + RETRY_MS();
    d.prepare("UPDATE tasks SET next_run_at = MIN(COALESCE(next_run_at, ?), ?), enabled = 1 WHERE id = ?")
      .run(at, at, r.id);
  };
  const dueSql = `SELECT * FROM tasks WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ?
    ORDER BY next_run_at LIMIT 20`;
  for (const r of d.prepare(dueSql).all(now) as TaskRow[]) {
    try { if (await runDue(d, r, now)) n++; } catch (e) { failed(r, e); }
  }
  // Việc đang chờ Chrome: Chrome kết nối thì chạy; chờ quá lâu thì chạy bằng trình duyệt của Synchro (ghi rõ trong kết quả).
  for (const r of d.prepare("SELECT * FROM tasks WHERE wait_since IS NOT NULL").all() as TaskRow[]) {
    try { if (await runWaiting(d, r, now)) n++; } catch (e) { failed(r, e); }
  }
  // Lần chạy lỗi (model quá tải, mất mạng…): chạy lại sau RETRY_MS, tối đa MAX_RETRY lần cho mỗi lần đến hạn.
  // Đã có lần chạy mới hơn của cùng việc (người dùng bấm Chạy lại, lịch đã chạy tiếp): lần lỗi cũ không chạy lại nữa.
  const newer = d.prepare("SELECT 1 FROM task_runs WHERE task_id = ? AND kind = 'run' AND at > ? AND run_id != ? LIMIT 1");
  for (const x of d.prepare("SELECT run_id, task_id, owner, at FROM task_runs WHERE kind = 'run' AND retried = 0 AND at > ?").all(now - 24 * 3600_000) as { run_id: string; task_id: string; owner: string; at: number }[]) {
    if (newer.get(x.task_id, x.at, x.run_id)) { d.prepare("UPDATE task_runs SET retried = 2 WHERE run_id = ?").run(x.run_id); continue; }
    const run = getRun(x.run_id, x.owner);
    if (run?.status === "running") continue;
    const r = getTask(x.owner, x.task_id);
    const err = run?.status === "error" ? (run.result as RunErr | null) : null;
    if (!run || !r || run.status === "done" || !canRetry(r, x.run_id, err)) {
      d.prepare("UPDATE task_runs SET retried = 2 WHERE run_id = ?").run(x.run_id);
      continue;
    }
    if (now - run.updatedAt < RETRY_MS()) continue;
    if (d.prepare("UPDATE task_runs SET retried = 1 WHERE run_id = ? AND retried = 0").run(x.run_id).changes !== 1) continue;
    d.prepare("UPDATE tasks SET retries = retries + 1 WHERE id = ?").run(r.id);
    const chrome = r.browser === "synchro" ? false : await chromeOn(r.owner);
    if (!still(r, !r.enabled)) continue;
    const why = String(err?.error ?? "").replace(/\s+/g, " ").slice(0, 200);
    const note = `Thử lại lần ${r.retries + 1}/${MAX_RETRY} vì lần trước lỗi: ${why}`;
    try { if (await launch(r, { chrome, note }, () => still(r, !r.enabled))) n++; } catch (e) {
      console.error(`[tasks] chưa chạy lại được việc ${r.id}`, e);
      if (!(e instanceof NotStarted)) continue;
      // Lần thử lại chưa bắt đầu: trả lại lượt để nhịp sau làm.
      d.prepare("UPDATE task_runs SET retried = 0 WHERE run_id = ?").run(x.run_id);
      d.prepare("UPDATE tasks SET retries = retries - 1 WHERE id = ?").run(r.id);
    }
  }
  return n;
}

// Thông báo vào Autopilot không cần chạy model (ví dụ có người @nhắc tên bạn trong bình luận của ứng dụng).
export function addNotice(owner: string, title: string, text: string, link?: string) {
  const id = "ntc_" + crypto.randomBytes(8).toString("base64url");
  init().prepare("INSERT INTO notices (id, owner, title, text, link, at) VALUES (?, ?, ?, ?, ?, ?)").run(id, owner, title.slice(0, 200), text.slice(0, 4000), link ?? null, Date.now());
  return id;
}
// Việc khác chạy theo nhịp của bộ hẹn giờ, đăng ký từ mô-đun của chúng.
const gh = globalThis as unknown as { __synchroTickHooks?: Map<string, (now: number) => void> };
const hooks = (gh.__synchroTickHooks ??= new Map());
export const onTick = (name: string, f: (now: number) => void) => { hooks.set(name, f); };

const g = globalThis as unknown as { __synchroTasks?: ReturnType<typeof setInterval>; __synchroTicking?: boolean };
/** Bật bộ hẹn giờ (gọi một lần lúc máy chủ khởi động). */
export function startScheduler(everyMs = 30_000) {
  if (g.__synchroTasks) return;
  g.__synchroTasks = setInterval(() => {
    // Nhịp trước chưa xong (đang hỏi trạng thái Chrome…) thì bỏ qua nhịp này.
    if (!g.__synchroTicking) {
      g.__synchroTicking = true;
      tick().then((n) => { if (n) console.log(`[tasks] chạy ${n} việc tự động`); }, (e) => console.error("[tasks]", e)).finally(() => { g.__synchroTicking = false; });
    }
    for (const [name, f] of hooks) try { f(Date.now()); } catch (e) { console.error(`[${name}]`, e); }
  }, everyMs);
  g.__synchroTasks.unref?.();
}
/** Tắt êm khi deploy (drain.ts): không bắt đầu việc tự động nào nữa; tiến trình primary mới chạy bộ hẹn giờ của nó. */
export function stopScheduler() {
  if (g.__synchroTasks) clearInterval(g.__synchroTasks);
  g.__synchroTasks = undefined;
}

// ---------------------------------------------------------------- quyền tự gửi của một việc
/** free: người dùng cho việc này tự gửi; lock: mọi thứ gửi ra ngoài phải chờ duyệt; old: việc có từ trước khi có lựa
 *  chọn này, như lock nhưng giữ những gì người dùng đã tự tay cho phép ("Luôn cho phép" ở công cụ, chế độ Tự động của
 *  Levitate). Đọc lại ở mỗi lời gọi: tắt quyền giữa lúc việc đang chạy là chặn ngay. Việc đã xóa thì khóa. */
export type SendRule = "free" | "lock" | "old";
export function sendRule(uid: string, taskId: string): SendRule {
  const r = getTask(uid, taskId);
  return !r ? "lock" : r.send === null ? "old" : r.send ? "free" : "lock";
}
/** Việc của lượt đang chạy (kể cả lượt làm việc đã duyệt); null khi lượt không phải của Autopilot. */
export function taskOfRun(runId: string | null): { owner: string; task: string } | null {
  return runId ? (init().prepare("SELECT owner, task_id AS task FROM task_runs WHERE run_id = ?").get(runId) as
    { owner: string; task: string } | undefined) ?? null : null;
}
/** Khóa của đề xuất "cho việc này bấm và gõ trên trang host". */
export const actSiteKey = (taskId: string, host: string) => `act:${taskId}:${host}`;
/** Trang người dùng đã cho riêng việc này bấm và gõ. Quyền là chính đề xuất đã duyệt, không lưu thêm ở đâu khác. */
export function actSites(uid: string, taskId: string): string[] {
  const at = actSiteKey(taskId, "");
  return (init().prepare(`SELECT key FROM proposals WHERE owner = ? AND task_id = ? AND kind = 'site'
    AND status = 'done' AND substr(key, 1, ?) = ? ORDER BY decided_at`).all(uid, taskId, at.length, at) as
    { key: string }[]).map((x) => x.key.slice(at.length));
}
/** Bỏ quyền bấm của các trang không còn trong danh sách gửi lên (tờ việc chỉ bỏ được, không thêm được). */
function keepActSites(uid: string, taskId: string, keep: unknown[]) {
  for (const h of actSites(uid, taskId)) {
    if (!keep.includes(h)) {
      init().prepare("DELETE FROM proposals WHERE owner = ? AND kind = 'site' AND key = ?")
        .run(uid, actSiteKey(taskId, h));
    }
  }
}

// ---------------------------------------------------------------- đề xuất chờ duyệt
export type ProposalKind = "skill" | "action" | "site" | "tool";
/** failed: đã cho phép, công cụ báo lỗi rõ ràng. unsure: đã bắt đầu gửi mà không biết xong chưa (mất kết nối, máy chủ
 *  tắt giữa chừng): không bao giờ tự về "chờ duyệt", người dùng xem lại nơi nhận rồi tự quyết. */
export type ProposalStatus = "pending" | "running" | "done" | "failed" | "unsure" | "rejected";
export type Proposal = { id: string; task: string | null; taskTitle: string | null; run: string | null; kind: ProposalKind; title: string; summary: string; payload: Record<string, unknown>; status: ProposalStatus; result: string | null; at: number; decidedAt: number | null };
type PRow = { id: string; owner: string; task_id: string | null; run_id: string | null; kind: ProposalKind; key: string; title: string; summary: string; payload: string; status: ProposalStatus; result: string | null; at: number; decided_at: number | null; task_title?: string | null };
// perRunTool: thứ bị giữ lại là lời gọi thật của việc (gửi 20 thư trong một lần chạy là thường), không phải gợi ý.
export const PROPOSAL_LIMITS = { perRun: 10, perRunTool: 40, pending: 200 };
const ppub = (r: PRow): Proposal => ({ id: r.id, task: r.task_id, taskTitle: r.task_title ?? null, run: r.run_id, kind: r.kind, title: r.title, summary: r.summary, payload: JSON.parse(r.payload), status: r.status, result: r.result, at: r.at, decidedAt: r.decided_at });
const PSEL = "SELECT p.*, t.title AS task_title FROM proposals p LEFT JOIN tasks t ON t.id = p.task_id";

/** Ghi một đề xuất. key: định danh để không đề xuất trùng (tên skill, trang web, công cụ + tham số, tên việc).
 *  Trùng: đề xuất đang chờ; đề xuất người dùng đã bỏ qua; đề xuất đã duyệt (skill: khi skill vẫn còn — doneGone = người dùng đã xóa skill đó).
 *  Hành động và công cụ lặp lại theo lịch (gửi bản tin mỗi ngày…) chỉ tính trùng trong 20 giờ. Đã duyệt mà lỗi hay
 *  chưa rõ đã gửi chưa thì cũng là trùng: gửi thêm một đề xuất nữa là mở đường gửi hai lần. */
export function propose(owner: string, o: { task: string | null; run: string | null; kind: ProposalKind; key: string; title: string; summary: string; payload: Record<string, unknown>; doneGone?: boolean }): { id: string; dup?: Proposal } {
  const d = init();
  const after = o.kind === "action" || o.kind === "tool" ? Date.now() - 20 * 3600_000 : 0;
  const dup = d.prepare(`${PSEL} WHERE p.owner = ? AND p.kind = ? AND p.key = ? AND (p.status IN ('pending', 'running')
    OR (p.status IN ('failed', 'unsure') AND p.kind = 'tool' AND COALESCE(p.decided_at, p.at) > ?)
    OR (p.status = 'rejected' AND COALESCE(p.decided_at, p.at) > ?)
    OR (p.status = 'done' AND ? = 0 AND COALESCE(p.decided_at, p.at) > ?)) ORDER BY p.at DESC LIMIT 1`)
    .get(owner, o.kind, o.key.slice(0, 300), Date.now() - FAILED_KEEP_MS, after, o.doneGone ? 1 : 0, after) as
    PRow | undefined;
  if (dup) return { id: dup.id, dup: ppub(dup) };
  const tool = o.kind === "tool", max = tool ? PROPOSAL_LIMITS.perRunTool : PROPOSAL_LIMITS.perRun;
  const had = d.prepare(`SELECT COUNT(*) AS n FROM proposals WHERE run_id = ? AND (kind = 'tool') = ?`);
  if (o.run && (had.get(o.run, tool ? 1 : 0) as { n: number }).n >= max) {
    fail(`Mỗi lần chạy gửi tối đa ${max} đề xuất.`, 429);
  }
  const pend = d.prepare("SELECT COUNT(*) AS n FROM proposals WHERE owner = ? AND status = 'pending'");
  if ((pend.get(owner) as { n: number }).n >= PROPOSAL_LIMITS.pending) {
    fail("Autopilot đã có quá nhiều đề xuất chờ duyệt.", 429);
  }
  const id = "prp_" + crypto.randomBytes(8).toString("base64url");
  d.prepare("INSERT INTO proposals (id, owner, task_id, run_id, kind, key, title, summary, payload, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, owner, o.task, o.run, o.kind, o.key.slice(0, 300), o.title.slice(0, 200), o.summary.slice(0, 4000), JSON.stringify(o.payload), Date.now());
  return { id };
}
export function listProposals(uid: string, o: { all?: boolean; run?: string; limit?: number } = {}): Proposal[] {
  const d = init();
  if (o.run) return (d.prepare(`${PSEL} WHERE p.owner = ? AND p.run_id = ? ORDER BY p.at`).all(uid, o.run) as PRow[]).map(ppub);
  return (d.prepare(`${PSEL} WHERE p.owner = ? ${o.all ? "" : "AND p.status = 'pending'"} ORDER BY p.status = 'pending' DESC, COALESCE(p.decided_at, p.at) DESC LIMIT ?`).all(uid, o.limit ?? PROPOSAL_LIMITS.pending + (o.all ? 100 : 0)) as PRow[]).map(ppub);
}
export const getProposal = (uid: string, id: string) => { const r = init().prepare(`${PSEL} WHERE p.id = ? AND p.owner = ?`).get(id, uid) as PRow | undefined; return r ? ppub(r) : null; };
/** Chốt đề xuất: chỉ đổi được khi còn "pending", hay đã duyệt mà lỗi / chưa rõ (người dùng thử lại hoặc bỏ qua). Hai
 *  thiết bị cùng bấm duyệt thì chỉ một lần có hiệu lực. seen: lúc quyết gần nhất mà màn hình của người bấm đang hiện;
 *  khác đi là họ bấm trên bản cũ (tab kia vừa duyệt và lỗi xong), nhận là làm lần hai mà họ không biết. */
export function claimProposal(uid: string, id: string, to: "running" | "rejected", seen?: number | null) {
  // Mốc luôn tăng: hai lần quyết trong cùng một phần nghìn giây vẫn là hai mốc khác nhau.
  return init().prepare(`UPDATE proposals SET status = ?, decided_at = MAX(?, COALESCE(decided_at, 0) + 1)
    WHERE id = ? AND owner = ? AND status IN ('pending', 'failed', 'unsure')
    ${seen === undefined ? "" : "AND COALESCE(decided_at, 0) = ?"}`)
    .run(to, Date.now(), id, uid, ...(seen === undefined ? [] : [seen ?? 0])).changes === 1;
}
// Duyệt một đề xuất chỉ mất vài giây (công cụ connector: vài phút). Quá mốc này mà vẫn "running" là tiến trình đang làm
// đã tắt giữa chừng (deploy, sập). Không trả lại thì đề xuất kẹt mãi: không duyệt lại được mà việc tự động cũng không
// gửi lại được đề xuất trùng. Chờ đủ mốc thay vì trả ngay lúc khởi động: deploy xanh/lam thì tiến trình cũ có thể còn
// đang làm.
const PROPOSAL_STUCK_MS = 15 * 60_000;
export const ACTION_SENT = "Synchro đang làm việc đã duyệt, kết quả vào Autopilot.";
export const PROPOSAL_CUT =
  "Lỗi: Lần duyệt trước bị ngắt giữa chừng nên có thể chưa làm xong. Hãy kiểm tra rồi duyệt lại.";
export const SEND_CUT = "Lần gửi bị ngắt giữa chừng.";
/** Trả các đề xuất bị ngắt giữa lúc làm về "chờ duyệt" (mỗi nhịp hẹn giờ, kể cả nhịp đầu sau khi khởi động). Lời gọi
 *  công cụ thì không: nó có thể đã tới nơi nhận, trả về chờ duyệt là mời gửi lần hai. */
export function recoverProposals(now = Date.now()) {
  const d = init();
  const rows = d.prepare("SELECT * FROM proposals WHERE status = 'running' AND COALESCE(decided_at, at) < ?")
    .all(now - PROPOSAL_STUCK_MS) as PRow[];
  // Việc đã duyệt có thể đã chạy rồi mới bị ngắt trước khi kịp ghi: có lượt chạy thì chốt là đã làm.
  const ran = d.prepare(`SELECT run_id FROM task_runs WHERE owner = ? AND kind = 'action' AND title = ? AND at >= ?
    LIMIT 1`);
  for (const r of rows) {
    const run = r.kind === "action"
      ? ran.get(r.owner, actionTitle(r.title), r.decided_at ?? r.at) as { run_id: string } | undefined : undefined;
    const to = run ? "done" : r.kind === "tool" ? "unsure" : "pending";
    const why = run ? ACTION_SENT : r.kind === "tool" ? SEND_CUT : PROPOSAL_CUT;
    d.prepare("UPDATE proposals SET status = ?, result = ?, decided_at = ? WHERE id = ? AND status = 'running'")
      .run(to, why, to === "pending" ? null : now, r.id);
    console.warn(`[tasks] đề xuất ${r.id} bị ngắt giữa lúc làm, chuyển sang ${to}`);
  }
  return rows.length;
}
/** Ghi kết quả. claim: mốc của lần bấm đã giành mục này; mục đã được bấm lần nữa (lần đầu quá lâu nên bị coi là ngắt)
 *  thì kết quả muộn không được đè lên lần sau. Trả về có ghi được không. */
export function settleProposal(uid: string, id: string, status: ProposalStatus, result: string | null,
  payload?: Record<string, unknown>, claim?: number | null): boolean {
  return init().prepare(`UPDATE proposals SET status = ?, result = ?,
    decided_at = MAX(?, COALESCE(decided_at, 0) + 1)${payload ? ", payload = ?" : ""} WHERE id = ? AND owner = ?
    ${claim === undefined ? ""
    : "AND ((status = 'running' AND decided_at = ?) OR (status = 'unsure' AND result = ?))"}`)
    .run(...[status, result?.slice(0, 8000) ?? null, Date.now(), ...(payload ? [JSON.stringify(payload)] : []), id, uid,
      ...(claim === undefined ? [] : [claim, SEND_CUT])]).changes === 1;
}

/** Nội dung của mục đã đổi (người dùng sửa, code có commit mới) thì tên trong danh sách đổi theo. */
export const renameProposal = (uid: string, id: string, title: string) =>
  init().prepare("UPDATE proposals SET title = ? WHERE id = ? AND owner = ?").run(title.slice(0, 200), id, uid);

// ---------------------------------------------------------------- kết quả (danh sách Kết quả của Autopilot)
/** chat: mã đoạn chat chứa kết quả (đã tạo ở máy chủ, đồng bộ về mọi thiết bị) để mở và hỏi tiếp. */
export type InboxItem = {
  run: string; task: string; title: string; at: number; read: boolean; status: string; text: string; error?: string;
  kind?: "task" | "notice" | "action"; link?: string; note?: string; model?: string; proposals?: number;
  /** Trong số đó còn chừng này đề xuất chờ người dùng duyệt. */
  waiting?: number; chat?: number; orch?: OrchState;
  /** Lỗi vì hãng từ chối đăng nhập gói: cần đăng nhập lại, chạy lại không giúp gì. */
  relogin?: boolean;
  /** line: câu đầu của kết quả; end: lúc chạy xong (kết quả cũ không có); did: việc đã làm ra bên ngoài. */
  line?: string; end?: number; did?: string[];
  /** Đã dùng những gì (shared/taskused.ts), lưu cùng kết quả vì nhật ký của lượt chỉ giữ 7 ngày. */
  used?: Used[];
};
type RunRow = {
  run_id: string; task_id: string; title: string; at: number; read: number; kind: string; note: string | null;
  result: string | null; retried: number;
};
// orch: sơ đồ tổ chức lúc xong khi lần chạy chia việc cho nhiều model (Orchestra), để Autopilot hiện lại nhật ký
// làm việc của nhóm.
type Kept = {
  status: string; text?: string; error?: string; note?: string; model?: string; chat?: number; orch?: OrchState;
  relogin?: boolean; end?: number; did?: string[]; used?: Used[];
};
const parseKept = (s: string): Kept | null => {
  try { return JSON.parse(s) as Kept; } catch (e) { console.error("[autopilot] dòng kết quả hỏng", e); return null; }
};
export const INBOX_KEEP = 1000;
// Quá cũ: không còn biết lần đó xong hay lỗi, nên ghi "expired" chứ không phải "error" (không hiện như lần chạy lỗi,
// không nút Chạy lại).
const EXPIRED = JSON.stringify({ status: "expired", error: TOO_OLD });
/** Lần chạy lỗi mà bộ hẹn giờ sẽ tự chạy lại (cùng điều kiện với tick): chưa phải kết quả cuối của lần đến hạn đó. */
function retryAhead(d: ReturnType<typeof init>, uid: string, row: RunRow, run: { status: string; result: unknown }) {
  if (row.kind !== "run" || run.status !== "error" || row.retried !== 0) return false;
  const t = getTask(uid, row.task_id);
  if (!t || !canRetry(t, row.run_id, run.result as RunErr | null)) return false;
  const newer = "SELECT 1 FROM task_runs WHERE task_id = ? AND kind = 'run' AND at > ? AND run_id != ? LIMIT 1";
  return !d.prepare(newer).get(row.task_id, row.at, row.run_id);
}
// Lượt chạy chỉ được giữ 7 ngày (runs.ts) nên kết quả cuối được chép sang dòng kết quả ngay khi xong: báo cáo tuần
// trước vẫn đọc được. Mỗi người giữ tối đa INBOX_KEEP kết quả đầy đủ; cũ hơn thì còn dòng và thời gian, không còn nội
// dung.
// Lần chép đầu tiên cũng là lúc gửi kết quả cho người dùng (đoạn chat để hỏi tiếp, email nếu bật): câu UPDATE chỉ ăn
// khi result còn NULL, nên nhịp hẹn giờ và trang Autopilot cùng gọi tới cũng chỉ gửi một lần.
// Lần lỗi còn được tự chạy lại thì chưa báo gì (không email, không thông báo trong app, dòng kết quả coi như đã đọc):
// một lần đến hạn chỉ báo một lần, ở lần thử cuối, thay vì ba email lỗi rồi một email thành công.
function keepResult(uid: string, r: Pick<RunRow, "run_id">): Kept | null {
  const run = getRun(r.run_id, uid);
  if (run?.status === "running") return null;
  const res = (run?.result ?? {}) as RunErr & { text?: string; model?: string; orchestra?: unknown };
  const orch = res.orchestra ? parseOrch(JSON.stringify(res.orchestra)) : null;
  const d = init();
  const row = d.prepare("SELECT * FROM task_runs WHERE run_id = ?").get(r.run_id) as RunRow | undefined;
  // Lần lỗi đã làm việc có tác động ra ngoài (gửi thư, bấm trên trang thật): nói rõ đã làm gì và vì sao không tự chạy
  // lại. Cả lượt người dùng vừa duyệt (kind "action"): không có câu này họ tưởng thư chưa đi rồi duyệt hay gửi lại tay.
  // Hết hạn mức thì lý do là hạn mức; máy chủ khởi động lại giữa lượt thì lỗi đã nói đúng ý này (runs.ts
  // resumeInterrupted): không nói hai lần.
  const limited = !!(res as { usageLimit?: boolean }).usageLimit;
  const out = run ? runEffects(r.run_id).slice(0, 8) : [], used = run ? usedOf(run.events) : [];
  const did = run?.status === "error" && !limited && !/không tự chạy lại/.test(res.error ?? "")
    ? out.slice(0, 3).join("; ") : "";
  // Lần chạy "xong" mà thiếu tệp hay artifact dở: Autopilot nói ra, người dùng không ngồi xem lượt chạy.
  const gap = run?.status === "done" ? parseGap((res as { gap?: unknown }).gap) : undefined;
  let k: Kept = run
    ? {
      ...(gap ? { note: gapText(gap) } : {}),
      status: runStatus(run)!, text: String(res.text ?? "").slice(0, 60_000),
      ...(res.error ? { error: String(res.error) } : {}), ...(res.relogin ? { relogin: true } : {}),
      ...(did ? { note: `Lần này đã bắt đầu: ${did}. Synchro không tự chạy lại để tránh làm hai lần.` } : {}),
      ...(typeof res.model === "string" ? { model: res.model } : {}), ...(orch ? { orch } : {}),
      end: run.updatedAt, ...(out.length ? { did: out } : {}), ...(used.length ? { used } : {}),
    }
    : { status: "expired", error: TOO_OLD };
  const first = d.prepare("UPDATE task_runs SET result = ? WHERE run_id = ? AND owner = ? AND result IS NULL")
    .run(JSON.stringify(k), r.run_id, uid).changes === 1;
  if (!first) {
    const cur = d.prepare("SELECT result FROM task_runs WHERE run_id = ? AND owner = ?")
      .get(r.run_id, uid) as { result: string | null } | undefined;
    return cur?.result ? parseKept(cur.result) : k;
  }
  const task = row?.kind === "run" ? getTask(uid, row.task_id) : null;
  if (task && run) noteLogin(d, task, row!.at, k.status === "done", res.relogin);
  const held = !!run && !!row && retryAhead(d, uid, row, run);
  // Lượt người dùng vừa tự dừng cũng không báo gì: họ đã biết.
  if (held || k.status === "stopped") d.prepare("UPDATE task_runs SET read = 1 WHERE run_id = ?").run(r.run_id);
  else if (run && row) {
    const chat = deliverResult({
      uid, run: r.run_id, title: row.title, at: row.at, kind: row.kind, task: getTask(uid, row.task_id),
      status: run.status, result: run.result, doneAt: run.updatedAt,
      // Email nói "không tự chạy lại" chỉ cho lượt của việc: lượt đã duyệt vốn không bao giờ tự chạy lại.
      didWork: !!did && row.kind === "run",
    });
    if (chat) {
      k = { ...k, chat };
      d.prepare("UPDATE task_runs SET result = ? WHERE run_id = ?").run(JSON.stringify(k), r.run_id);
    }
  }
  d.prepare("UPDATE task_runs SET result = ? WHERE owner = ? AND run_id IN (SELECT run_id FROM task_runs"
    + " WHERE owner = ? AND result IS NOT NULL ORDER BY at DESC LIMIT -1 OFFSET ?)").run(EXPIRED, uid, uid, INBOX_KEEP);
  return k;
}
/** Chữ kết quả đã chép của một lượt Autopilot, dùng khi chính lượt đã bị dọn sau 7 ngày (tải lại bản trình bày). */
export function keptText(uid: string, run: string): string | null {
  const r = init().prepare("SELECT result FROM task_runs WHERE owner = ? AND run_id = ?").get(uid, run) as
    { result: string | null } | undefined;
  return (r?.result ? parseKept(r.result)?.text : null) ?? null;
}
/** Chép ngay các lượt vừa xong của một người trước khi đếm hay liệt kê, không chờ nhịp hẹn giờ: nếu không, lần lỗi còn
 *  được tự chạy lại bị báo là lỗi, lượt người dùng vừa dừng bị báo là đã xong. */
function keepFinished(uid: string) {
  const rows = init().prepare("SELECT run_id FROM task_runs WHERE owner = ? AND result IS NULL").all(uid);
  for (const r of rows as { run_id: string }[]) keepResult(uid, r);
}
/** Nhịp đều của máy chủ: chép kết quả của các lượt vừa xong và gửi cho người dùng, kể cả khi không ai mở Autopilot
 *  (tab đã đóng). */
export function archiveInbox(max = 50) {
  const rows = init().prepare("SELECT run_id, owner FROM task_runs WHERE result IS NULL ORDER BY at LIMIT ?").all(max) as { run_id: string; owner: string }[];
  for (const r of rows) keepResult(r.owner, r);
}
onTick("inbox-archive", () => archiveInbox());

const UNREAD_RUNS = "owner = ? AND read = 0 AND NOT (result IS NULL AND run_id IN (SELECT id FROM runs WHERE status = 'running'))";
const unreadCount = (uid: string) => {
  const d = init();
  getRun("", uid); // tạo bảng runs nếu máy chủ vừa khởi động
  return (d.prepare(`SELECT COUNT(*) AS n FROM task_runs WHERE ${UNREAD_RUNS}`).get(uid) as { n: number }).n + (d.prepare("SELECT COUNT(*) AS n FROM notices WHERE owner = ? AND read = 0").get(uid) as { n: number }).n;
};
const pendingCount = (uid: string) => (init().prepare("SELECT COUNT(*) AS n FROM proposals WHERE owner = ? AND status = 'pending'").get(uid) as { n: number }).n;

/** Mục mới để báo (thông báo trong app, thông báo của trình duyệt): loại, trạng thái và đoạn chat kết quả để báo đúng
 *  lời (xong, lỗi, thông báo) và mở thẳng đoạn chat. */
export type Fresh = {
  run: string; title: string; proposals: number; kind: "task" | "action" | "notice"; status: string; chat?: number;
};
/** Lần chạy chưa xong mà người dùng nên xem: lần mới nhất của một việc còn đó, chưa đọc, không còn lượt tự thử lại (lần
 *  sẽ được thử lại đã ghi là đã đọc). Việc đang tạm dừng vì gói phải đăng nhập lại thì đã có mục đăng nhập. */
const stuckRuns = (d: ReturnType<typeof init>, uid: string) => (d.prepare(`SELECT r.*, t.hold AS hold FROM task_runs r
  JOIN tasks t ON t.id = r.task_id WHERE r.owner = ? AND r.kind = 'run' AND r.read = 0
  AND json_extract(r.result, '$.status') = 'error' AND NOT EXISTS (SELECT 1 FROM task_runs n WHERE n.task_id = r.task_id
  AND n.kind = 'run' AND n.at > r.at) ORDER BY r.at DESC`).all(uid) as (RunRow & Pick<TaskRow, "hold">)[])
  .filter((r) => !holdOf(r)?.off);
/** Đề xuất đã cho phép mà công cụ báo lỗi vẫn là việc cần người dùng, trong chừng này. */
export const FAILED_KEEP_MS = 3 * 86_400_000;
/** Số việc cần người dùng: đề xuất chờ duyệt (hay đã duyệt mà lỗi), việc chờ Chrome, mỗi gói phải đăng nhập lại một mục,
 *  và lần chạy chưa xong ở stuckRuns. Cùng quy tắc với nhóm "Cần bạn" của giao diện (ui/autopilot/needs.tsx). */
function needsCount(d: ReturnType<typeof init>, uid: string) {
  const n = (sql: string, ...a: unknown[]) => (d.prepare(sql).get(uid, ...a) as { n: number }).n;
  const props = n(`SELECT COUNT(*) AS n FROM proposals WHERE owner = ? AND (status = 'pending'
    OR (status IN ('failed', 'unsure') AND COALESCE(decided_at, at) > ?))`, Date.now() - FAILED_KEEP_MS);
  const waits = n("SELECT COUNT(*) AS n FROM tasks WHERE owner = ? AND wait_since IS NOT NULL");
  const holds = d.prepare("SELECT hold FROM tasks WHERE owner = ? AND hold IS NOT NULL").all(uid) as { hold: string }[];
  const plans = new Set(holds.map(holdOf).filter((h) => h?.off).map((h) => h!.cli)).size;
  return props + waits + plans + stuckRuns(d, uid).length;
}
/** Số trên thanh bên: chỉ đếm và vài dòng mới nhất để báo thông báo, không gửi nội dung kết quả. */
export function inboxCount(uid: string): {
  unread: number; pending: number; needs: number; notes: number; fresh: Fresh[];
} {
  keepFinished(uid);
  const d = init(), unread = unreadCount(uid);
  const sql = `SELECT run_id, title, at, kind, result FROM task_runs WHERE ${UNREAD_RUNS} UNION ALL`
    + " SELECT id AS run_id, title, at, 'notice' AS kind, NULL AS result FROM notices WHERE owner = ? AND read = 0"
    + " ORDER BY at DESC LIMIT 20";
  type Row = { run_id: string; title: string; at: number; kind: string; result: string | null };
  const rows = unread ? d.prepare(sql).all(uid, uid) as Row[] : [];
  const n = d.prepare("SELECT COUNT(*) AS n FROM proposals WHERE owner = ? AND run_id = ?");
  const fresh = rows.map((r): Fresh => {
    const k = r.result ? parseKept(r.result) : null;
    const kind = r.kind === "notice" ? "notice" : r.kind === "action" ? "action" : "task";
    const status = kind === "notice" ? "done" : k?.status ?? "done";
    return {
      run: r.run_id, title: r.title, proposals: (n.get(uid, r.run_id) as { n: number }).n, kind, status,
      ...(k?.chat ? { chat: k.chat } : {}),
    };
  });
  const notes = (d.prepare("SELECT COUNT(*) AS n FROM notices WHERE owner = ? AND read = 0").get(uid) as { n: number }).n;
  return { unread, pending: pendingCount(uid), needs: needsCount(d, uid), notes, fresh };
}

type NoticeRow = { id: string; title: string; text: string; link: string | null; at: number; read: number };
const noticeItem = (n: NoticeRow): InboxItem => ({
  run: n.id, task: "", title: n.title, at: n.at, read: !!n.read, status: "done", text: n.text, kind: "notice",
  ...(n.link ? { link: n.link } : {}),
});
/** Thông báo của Synchro, mới nhất trước: nút chuông ở thanh bên đọc riêng, không lẫn với việc hay kết quả. */
export function notices(uid: string, max = 50): InboxItem[] {
  const rows = init().prepare("SELECT * FROM notices WHERE owner = ? ORDER BY at DESC LIMIT ?").all(uid, max);
  return (rows as NoticeRow[]).map(noticeItem);
}

type Page = {
  items: InboxItem[]; unread: number; pending: number; more: boolean; needs: number;
  /** Các lần chưa xong cần xem, kể cả lần đã nằm ngoài trang này. Chỉ có ở trang đầu. */
  stuck?: InboxItem[];
};
/** Một trang Autopilot, mới nhất trước. before: mốc thời gian của dòng cuối trang trước. */
export function inbox(uid: string, o: { limit?: number; before?: number } = {}): Page {
  const d = init(), limit = Math.min(Math.max(o.limit ?? 50, 1), 100), before = o.before && o.before > 0 ? o.before : Number.MAX_SAFE_INTEGER;
  keepFinished(uid);
  // Trang sau hỏi "trước lúc at của dòng cuối", nên trang này lấy trọn các dòng cùng mili giây với dòng cuối: cắt giữa
  // chừng thì phần còn lại không bao giờ hiện.
  const ats = `SELECT at FROM (SELECT at FROM task_runs WHERE owner = @uid UNION ALL SELECT at FROM notices WHERE owner = @uid)
    WHERE at < @before ORDER BY at DESC LIMIT 1`;
  const cut = (d.prepare(`${ats} OFFSET @skip`).get({ uid, before, skip: limit - 1 }) as { at: number } | undefined)?.at ?? 0;
  const more = !!d.prepare(ats).get({ uid, before: cut });
  const rows = d.prepare("SELECT * FROM task_runs WHERE owner = ? AND at < ? AND at >= ?")
    .all(uid, before, cut) as RunRow[];
  const sums = d.prepare(`SELECT run_id, COUNT(*) AS n, SUM(status = 'pending') AS waiting FROM proposals
    WHERE owner = ? AND run_id IS NOT NULL GROUP BY run_id`).all(uid);
  const props = new Map((sums as { run_id: string; n: number; waiting: number }[]).map((x) => [x.run_id, x]));
  const itemOf = (r: RunRow): InboxItem => {
    const k = (r.result ? parseKept(r.result) : null) ?? keepResult(uid, r);
    return {
      run: r.run_id, task: r.task_id, title: r.title, at: r.at, read: !!r.read, status: k?.error === TOO_OLD ? "expired" : k?.status ?? "running", text: k?.text ?? "", kind: r.kind === "action" ? "action" : "task",
      // Ghi chú lúc chạy (thử lại, model thay thế…) rồi tới ghi chú về kết quả, mỗi ý một dòng (giao diện dịch từng
      // dòng): ghi chú kết quả không được che mất lý do của lần chạy.
      ...(k?.note || r.note ? { note: [r.note, k?.note].filter(Boolean).join("\n") } : {}),
      ...(k?.model ? { model: k.model } : {}),
      ...(props.get(r.run_id) ? { proposals: props.get(r.run_id)!.n, waiting: props.get(r.run_id)!.waiting } : {}),
      ...(k?.relogin ? { relogin: true } : {}), ...(k?.error ? { error: k.error } : {}),
      ...(k?.chat ? { chat: k.chat } : {}), ...(k?.orch ? { orch: k.orch } : {}),
      ...(k?.text ? { line: firstLine(k.text) } : {}), ...(k?.end ? { end: k.end } : {}),
      ...(k?.did?.length ? { did: k.did } : {}), ...(k?.used?.length ? { used: k.used } : {}),
    };
  };
  const items = rows.map(itemOf);
  const notes = (d.prepare("SELECT * FROM notices WHERE owner = ? AND at < ? AND at >= ?")
    .all(uid, before, cut) as NoticeRow[]).map(noticeItem);
  // Việc đang chờ Chrome của người dùng kết nối lại: hiện như một dòng "đang chờ" ở đầu Autopilot (chỉ ở trang đầu).
  const waits = o.before ? [] : (d.prepare("SELECT id, title, wait_since FROM tasks WHERE owner = ? AND wait_since IS NOT NULL").all(uid) as { id: string; title: string; wait_since: number }[])
    .map((t): InboxItem => ({ run: `wait_${t.id}`, task: t.id, title: t.title, at: t.wait_since, read: true, status: "waiting", text: "", kind: "task" }));
  const all = [...waits, ...items, ...notes].sort((a, b) => b.at - a.at);
  return {
    items: all, unread: unreadCount(uid), pending: pendingCount(uid), more, needs: needsCount(d, uid),
    ...(o.before ? {} : { stuck: stuckRuns(d, uid).map(itemOf) }),
  };
}
export type TaskRun = {
  run: string; at: number; end?: number; status: string; line?: string; error?: string; read: boolean;
  /** Đoạn chat giữ kết quả của lần này. */
  chat?: number;
};
/** Các lần chạy gần đây của một việc, mới nhất trước: không gửi cả chữ kết quả. */
export function taskRuns(uid: string, id: string, limit = 30): TaskRun[] {
  if (!getTask(uid, id)) fail("Không tìm thấy việc tự động.", 404);
  const rows = init().prepare(`SELECT * FROM task_runs WHERE task_id = ? AND owner = ? AND kind = 'run'
    ORDER BY at DESC, rowid DESC LIMIT ?`).all(id, uid, Math.min(Math.max(limit, 1), 100)) as RunRow[];
  return rows.map((r) => {
    const k = (r.result ? parseKept(r.result) : null) ?? keepResult(uid, r);
    const line = k?.text ? firstLine(k.text) : "";
    return {
      run: r.run_id, at: r.at, read: !!r.read, status: k?.error === TOO_OLD ? "expired" : k?.status ?? "running",
      ...(line ? { line } : {}), ...(k?.end ? { end: k.end } : {}), ...(k?.chat ? { chat: k.chat } : {}),
      ...(k?.error && k.error !== TOO_OLD ? { error: k.error.slice(0, 400) } : {}),
    };
  });
}
export function markRead(uid: string, runs: string[] | "all") {
  const d = init();
  if (runs === "all") { d.prepare("UPDATE task_runs SET read = 1 WHERE owner = ?").run(uid); d.prepare("UPDATE notices SET read = 1 WHERE owner = ?").run(uid); }
  else for (const r of runs.slice(0, 200)) { d.prepare("UPDATE task_runs SET read = 1 WHERE owner = ? AND run_id = ?").run(uid, r); d.prepare("UPDATE notices SET read = 1 WHERE owner = ? AND id = ?").run(uid, r); }
}
/** Chọn hàng loạt trong Autopilot: đánh dấu chưa đọc. */
export function markUnread(uid: string, runs: string[]) {
  const d = init();
  for (const r of runs.slice(0, 200)) { d.prepare("UPDATE task_runs SET read = 0 WHERE owner = ? AND run_id = ?").run(uid, r); d.prepare("UPDATE notices SET read = 0 WHERE owner = ? AND id = ?").run(uid, r); }
}
/** Gỡ mục khỏi danh sách Kết quả (chỉ dòng của chủ; việc tự động và lịch chạy giữ nguyên). Giao diện không cho gỡ
 *  mục đang chạy. */
export function removeItems(uid: string, runs: string[]) {
  const d = init();
  let n = 0;
  for (const r of runs.slice(0, 200)) {
    n += d.prepare("DELETE FROM task_runs WHERE owner = ? AND run_id = ?").run(uid, r).changes;
    n += d.prepare("DELETE FROM notices WHERE owner = ? AND id = ?").run(uid, r).changes;
  }
  return n;
}
