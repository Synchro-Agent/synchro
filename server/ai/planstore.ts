// Hạn mức của gói đăng nhập, lưu trong cơ sở dữ liệu theo người dùng và hãng. Claude chỉ báo hạn mức trong lượt chat:
// giữ trong bộ nhớ tiến trình thì mỗi lần đổi bản là trang Mức dùng trống và Synchro lại thử gói đang bị chặn. Đọc
// thẳng từ cơ sở dữ liệu mỗi lần: lúc đổi bản có hai tiến trình chạy song song, cái nào cũng thấy số mới nhất và
// việc đăng xuất của cái kia. Chỉ lưu số đã rút gọn, không lưu token hay nguyên văn hãng trả về.
import "server-only";
import { stmt } from "../db/db";
import { db } from "../authstore";
import { AGY_GROUPS } from "../../shared/usagenext";
import { loginTime } from "./cli_auth";
import type { Cli } from "./cli_runtime";
import type { RateWindow } from "./engine";

/**
 * Việc CLI đang chờ chính người dùng làm nên chưa đọc được hạn mức: màn hình làm quen, tin thư mục, đăng nhập lại, một
 * câu hỏi khác. none: gói không báo hạn mức.
 */
export type PlanStep = "first-run" | "trust" | "signin" | "question" | "none";
export type StoredWindow = RateWindow & { label?: string; kind?: "session" | "weekly" | "other"; group?: string };
/** at: lúc hãng trả các số này; null khi mới chỉ biết tên gói hay việc đang chờ. */
export type PlanLimits = { at: number | null; plan?: string; step?: PlanStep; windows: StoredWindow[] };

const KEEP_MS = 60 * 86_400_000;
let swept = false;
function store() {
  const d = db();
  if (!swept) {
    swept = true;
    d.prepare("DELETE FROM plan_blocks WHERE until < ?").run(Date.now());
    d.prepare("DELETE FROM plan_limits WHERE updated_at < ?").run(Date.now() - KEEP_MS);
  }
  return d;
}
/** Dòng ghi trước lần đăng nhập gần nhất có thể là của tài khoản khác ở hãng: không dùng. */
const since = (cli: Cli, uid: string) => Math.floor(loginTime(cli, uid));

/** Chỉ các trường giao diện và việc chọn gói cần, chữ của hãng cắt ngắn. */
const slim = (w: StoredWindow): StoredWindow => ({
  window: w.window.slice(0, 80), usedPct: w.usedPct, resetsAt: w.resetsAt, status: w.status, kind: w.kind,
  label: w.label?.slice(0, 80), group: w.group?.slice(0, 80),
});

type Row = { at: number | null; plan: string | null; step: string | null; windows: string };
export function readLimits(cli: Cli, uid: string): PlanLimits | undefined {
  store();
  const r = stmt(`SELECT at, plan, step, windows FROM plan_limits
    WHERE user_id = ? AND cli = ? AND updated_at >= ?`).get(uid, cli, since(cli, uid)) as Row | undefined;
  if (!r) return undefined;
  let windows: StoredWindow[] = [];
  try { windows = JSON.parse(r.windows) as StoredWindow[]; } catch (e) {
    console.warn("[subs] hạn mức đã lưu hỏng, bỏ", cli, (e as Error).message);
  }
  return { at: r.at, plan: r.plan ?? undefined, step: (r.step as PlanStep | null) ?? undefined, windows };
}

/** Nhóm model Claude / GPT của gói Google: hạn mức riêng với nhóm Gemini. */
export const OTHER_GROUP = "group:other";
export const isGeminiId = (id: string) => /^gemini-/i.test(id);
// Claude: chỉ phiên 5 giờ và tuần chung mới là hạn mức của cả gói. seven_day_opus, seven_day_sonnet… là của riêng một
// dòng model: hết tuần của Opus từng làm cả gói biến mất khỏi chế độ Tự động 3 ngày trong khi Sonnet, Haiku vẫn còn.
// Cửa sổ khác (usage credits, "model limit") không nói rõ model nào: không chặn gói, chỉ chặn đúng model vừa bị hãng
// từ chối (noteQuota).
export const CLAUDE_PLAN_WINDOW = /^(five_hour|seven_day)$/;
/** Cửa sổ tính cho cả gói, hết là gói dừng; còn lại là của riêng một nhóm model (agy: nhóm Gemini mới chặn gói). */
export function wholePlan(cli: Cli, w: RateWindow & { group?: string }): boolean {
  if (cli === "claude") return CLAUDE_PLAN_WINDOW.test(w.window);
  return !w.group || (cli === "agy" && w.group === AGY_GROUPS.gemini);
}
const spent = (w: StoredWindow) => w.status === "rejected" || (w.usedPct ?? 0) >= 100;
/** Các phạm vi mà bảng đầy đủ của hãng nói là còn hạn mức. */
function roomIn(cli: Cli, windows: StoredWindow[]): string[] {
  const free = (ws: StoredWindow[]) => ws.length > 0 && !ws.some(spent);
  return [...(free(windows.filter((w) => wholePlan(cli, w))) ? [""] : []),
    ...(cli === "agy" && free(windows.filter((w) => w.group === AGY_GROUPS.other)) ? [OTHER_GROUP] : [])];
}

/**
 * Bảng của hãng cập nhật chậm hơn lần từ chối: ngay sau đó bảng vẫn có thể còn chỗ, tin ngay thì Synchro lại thử đúng
 * gói vừa hết. Chỉ bảng hỏi sau lần từ chối ít nhất chừng này mới gỡ chặn.
 */
const TABLE_LAG_MS = 5 * 60_000;

/** login: loginTime lúc bắt đầu lượt hay lần đọc. Đã đăng xuất hay đăng nhập lại từ đó thì số là của phiên cũ. */
export const sameLogin = (cli: Cli, uid: string, login?: number) =>
  login === undefined || loginTime(cli, uid) === login;

/**
 * Ghi số hãng vừa trả. full: hãng trả cả bảng, cửa sổ không còn trong bảng (đổi gói, model đã gỡ) thì bỏ. Không có cửa
 * sổ nào thì giữ số cũ, trừ khi hãng trả lời rằng gói không báo hạn mức (full, step "none"): số cũ không còn đúng.
 * at: lúc đọc được; tiến trình kia đã ghi số mới hơn thì số này bỏ. step: null là hết việc chờ.
 * from: lúc bắt đầu hỏi hãng (bỏ trống: at). Bảng hỏi sau lần bị từ chối (TABLE_LAG_MS) mà còn hạn mức thì gỡ chặn:
 * người dùng nâng gói hay được đặt lại sớm không phải chờ tới mốc cũ. login: xem sameLogin.
 */
export function saveLimits(
  cli: Cli, uid: string, windows: StoredWindow[],
  o: { plan?: string; step?: PlanStep | null; full?: boolean; at?: number; from?: number; login?: number } = {},
) {
  const d = store(), now = Date.now(), at = o.at ?? now;
  d.transaction(() => {
    if (!sameLogin(cli, uid, o.login)) return;
    const old = readLimits(cli, uid), late = (old?.at ?? 0) > at;
    const fresh = !late && (windows.length > 0 || (!!o.full && o.step === "none"));
    const merged = new Map((o.full && fresh ? [] : old?.windows ?? []).map((w) => [w.window, w]));
    if (fresh) for (const w of windows) merged.set(w.window, slim(w));
    const step = late || o.step === undefined ? old?.step : o.step;
    d.prepare(`INSERT INTO plan_limits (user_id, cli, at, plan, step, windows, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, cli) DO UPDATE SET at = excluded.at, plan = excluded.plan, step = excluded.step,
      windows = excluded.windows, updated_at = excluded.updated_at`)
      .run(uid, cli, fresh ? at : old?.at ?? null, o.plan ?? old?.plan ?? null, step ?? null,
        JSON.stringify([...merged.values()]), now);
    if (o.full && fresh) for (const scope of roomIn(cli, windows)) {
      d.prepare("DELETE FROM plan_blocks WHERE user_id = ? AND cli = ? AND scope = ? AND at <= ?")
        .run(uid, cli, scope, (o.from ?? at) - TABLE_LAG_MS);
    }
  }).immediate();
}

/** Hãng đã từ chối phạm vi này tới lúc nào ("" là cả gói), 0 khi không bị chặn. */
export function readBlock(cli: Cli, uid: string, scope = ""): number {
  store();
  const r = stmt(`SELECT until FROM plan_blocks
    WHERE user_id = ? AND cli = ? AND scope = ? AND until > ? AND at >= ?`)
    .get(uid, cli, scope, Date.now(), since(cli, uid)) as { until: number } | undefined;
  return r?.until ?? 0;
}
export function saveBlock(cli: Cli, uid: string, scope: string, until: number, login?: number) {
  const d = store(), now = Date.now();
  if (!sameLogin(cli, uid, login)) return;
  d.prepare(`INSERT INTO plan_blocks (user_id, cli, scope, until, at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, cli, scope) DO UPDATE SET until = excluded.until, at = excluded.at
    WHERE excluded.at >= plan_blocks.at`).run(uid, cli, scope, Math.round(until), now);
}
/** Lượt chạy được: gói, model đó và nhóm của nó (gói Google) không còn bị chặn. */
export function clearBlocks(cli: Cli, uid: string, id: string, login?: number) {
  const d = store();
  if (!sameLogin(cli, uid, login)) return;
  const group = cli === "agy" && !isGeminiId(id) ? OTHER_GROUP : "";
  d.prepare("DELETE FROM plan_blocks WHERE user_id = ? AND cli = ? AND scope IN ('', ?, ?)").run(uid, cli, id, group);
}
/** Đăng xuất gói: quên mọi số của gói đó. */
export function forgetLimits(cli: Cli, uid: string) {
  const d = store();
  d.prepare("DELETE FROM plan_limits WHERE user_id = ? AND cli = ?").run(uid, cli);
  d.prepare("DELETE FROM plan_blocks WHERE user_id = ? AND cli = ?").run(uid, cli);
}
