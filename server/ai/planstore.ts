// Hạn mức của gói đăng nhập, lưu trong cơ sở dữ liệu theo người dùng và hãng. Claude chỉ báo hạn mức trong lượt chat:
// giữ trong bộ nhớ tiến trình thì mỗi lần đổi bản là trang Mức dùng trống và Synchro lại thử gói đang bị chặn. Đọc
// thẳng từ cơ sở dữ liệu mỗi lần: lúc đổi bản có hai tiến trình chạy song song, cái nào cũng thấy số mới nhất và
// việc đăng xuất của cái kia. Chỉ lưu số đã rút gọn, không lưu token hay nguyên văn hãng trả về.
import "server-only";
import { stmt } from "../db/db";
import { db } from "../authstore";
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

/**
 * Ghi số hãng vừa trả. full: hãng trả cả bảng, cửa sổ không còn trong bảng (đổi gói, model đã gỡ) thì bỏ. Không có cửa
 * sổ nào thì giữ số cũ. at: lúc đọc được; tiến trình kia đã ghi số mới hơn thì số này bỏ. step: null là hết việc chờ.
 */
export function saveLimits(
  cli: Cli, uid: string, windows: StoredWindow[],
  o: { plan?: string; step?: PlanStep | null; full?: boolean; at?: number } = {},
) {
  const d = store(), at = o.at ?? Date.now();
  d.transaction(() => {
    const old = readLimits(cli, uid), late = (old?.at ?? 0) > at, fresh = windows.length > 0 && !late;
    const merged = new Map((o.full && fresh ? [] : old?.windows ?? []).map((w) => [w.window, w]));
    if (fresh) for (const w of windows) merged.set(w.window, slim(w));
    const step = late || o.step === undefined ? old?.step : o.step;
    d.prepare(`INSERT INTO plan_limits (user_id, cli, at, plan, step, windows, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, cli) DO UPDATE SET at = excluded.at, plan = excluded.plan, step = excluded.step,
      windows = excluded.windows, updated_at = excluded.updated_at`)
      .run(uid, cli, fresh ? at : old?.at ?? null, o.plan ?? old?.plan ?? null, step ?? null,
        JSON.stringify([...merged.values()]), Date.now());
  }).immediate();
}

/** Nhóm model Claude / GPT của gói Google: hạn mức riêng với nhóm Gemini. */
export const OTHER_GROUP = "group:other";
/** Hãng đã từ chối phạm vi này tới lúc nào ("" là cả gói), 0 khi không bị chặn. */
export function readBlock(cli: Cli, uid: string, scope = ""): number {
  store();
  const r = stmt(`SELECT until FROM plan_blocks
    WHERE user_id = ? AND cli = ? AND scope = ? AND until > ? AND at >= ?`)
    .get(uid, cli, scope, Date.now(), since(cli, uid)) as { until: number } | undefined;
  return r?.until ?? 0;
}
export function saveBlock(cli: Cli, uid: string, scope: string, until: number) {
  store().prepare(`INSERT INTO plan_blocks (user_id, cli, scope, until, at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, cli, scope) DO UPDATE SET until = excluded.until, at = excluded.at
    WHERE excluded.at >= plan_blocks.at`).run(uid, cli, scope, Math.round(until), Date.now());
}
/** Lượt chạy được: gói và model đó không còn bị chặn. */
export function clearBlocks(cli: Cli, uid: string, id: string) {
  store().prepare("DELETE FROM plan_blocks WHERE user_id = ? AND cli = ? AND scope IN ('', ?)").run(uid, cli, id);
}
/** Đăng xuất gói: quên mọi số của gói đó. */
export function forgetLimits(cli: Cli, uid: string) {
  const d = store();
  d.prepare("DELETE FROM plan_limits WHERE user_id = ? AND cli = ?").run(uid, cli);
  d.prepare("DELETE FROM plan_blocks WHERE user_id = ? AND cli = ?").run(uid, cli);
}
