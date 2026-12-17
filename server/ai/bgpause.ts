// Việc nền (bộ não, rút bộ nhớ, đánh giá phiên…) tạm nghỉ với một gói khi hãng từ chối phiên đăng nhập gói đó. Phiên bị
// thu hồi thì gọi lại bao nhiêu lần cũng hỏng: từng có tài khoản bị gọi lại mỗi 30 phút suốt ba tuần, hàng nghìn lần
// chạy CLI vô ích, bộ não ngừng học mà người dùng không biết vì sao. Tạm nghỉ theo từng người + từng gói, hết ngay khi:
// người dùng đăng nhập lại (hoặc đăng xuất) gói đó; một lượt chạy được bằng gói đó; hết giờ nghỉ thì thử lại đúng một
// lần (một lần từ chối có thể chỉ là trục trặc phía hãng), vẫn hỏng thì nghỉ lâu hơn.
// Lưu ở bảng settings để khởi động lại hay deploy không quên.
import "server-only";
import { db, getSetting, setSetting } from "../authstore";
import { loginTime } from "./cli_auth";
import { CLIS, type Cli } from "./cli_runtime";

const PRE = "bg_pause:";
const HOUR = 3600_000;
const WAIT = [HOUR / 2, 2 * HOUR, 6 * HOUR, 24 * HOUR];
/** login: lần đăng nhập gói lúc bị từ chối (khác đi là người dùng đã đăng nhập lại); n: số lần bị từ chối liên tiếp. */
type Pause = { at: number; login: number; until: number; n: number; seen?: boolean; told?: boolean };
/** halt: lúc việc nền không còn gói nào dùng được. */
type Rec = { clis: Partial<Record<Cli, Pause>>; halt?: number };

const parseRec = (raw: string): Rec => {
  try {
    const r = JSON.parse(raw) as Rec;
    return r && typeof r.clis === "object" && r.clis ? r : { clis: {} };
  } catch (e) {
    console.warn("[bg-pause] dòng hỏng, coi như không tạm nghỉ gói nào:", (e as Error).message);
    return { clis: {} };
  }
};
const entries = (r: Rec) => Object.entries(r.clis) as [Cli, Pause][];
/** Bỏ các gói đã đăng nhập lại (hay đã đăng xuất) từ lúc bị từ chối. */
function live(uid: string, r: Rec): Rec {
  const clis = Object.fromEntries(entries(r).filter(([c, p]) => p.login === loginTime(c, uid))) as Rec["clis"];
  return { ...r, clis };
}
const read = (uid: string) => live(uid, parseRec(getSetting(PRE + uid, '{"clis":{}}')));
function write(uid: string, r: Rec) {
  if (entries(r).length) setSetting(PRE + uid, JSON.stringify(r));
  else db().prepare("DELETE FROM settings WHERE key = ?").run(PRE + uid);
}

/** Các gói việc nền phải bỏ qua lúc này. */
export const pausedPlans = (uid: string, now = Date.now()): Cli[] =>
  entries(read(uid)).filter(([, p]) => p.until > now).map(([c]) => c);
/** Gói này đang trong một đợt tạm nghỉ (kể cả khi đã hết giờ nghỉ và đang chờ lần thử lại). */
export const hasPause = (uid: string, cli: Cli) => !!read(uid).clis[cli];

/** Hãng vừa từ chối đăng nhập trong lượt bắt đầu lúc t0. Người dùng đăng nhập lại giữa lượt thì lần từ chối là của
 *  phiên cũ. */
export function pausePlan(uid: string, cli: Cli, t0: number) {
  const login = loginTime(cli, uid);
  if (login > t0) return;
  const r = read(uid), old = r.clis[cli], now = Date.now(), n = (old?.n ?? 0) + 1;
  r.clis[cli] = { ...old, at: now, login, n, until: now + WAIT[Math.min(n, WAIT.length) - 1] };
  write(uid, r);
  console.warn(`[bg-pause] ${cli}: bị từ chối đăng nhập lần ${n}, việc nền của ${uid.slice(0, 6)} tạm nghỉ gói này`);
}
/** Gói vừa chạy được một lượt: phiên đăng nhập còn tốt. */
export function clearPause(uid: string, cli: Cli) {
  const r = parseRec(getSetting(PRE + uid, '{"clis":{}}'));
  if (!r.clis[cli]) return;
  delete r.clis[cli];
  write(uid, { clis: r.clis });
}
/** Không còn gói nào cho việc nền: bên gọi thôi hỏi tới khi có thay đổi (bgHalted). */
export function haltBg(uid: string) { write(uid, { ...read(uid), halt: Date.now() }); }
const halted = (uid: string, r: Rec, now: number) =>
  // Vừa đăng nhập một gói khác, hoặc một gói đã tới lượt thử lại: việc nền lại có chỗ chạy.
  !!r.halt && entries(r).length > 0 && entries(r).every(([, p]) => p.until > now)
  && !CLIS.some((c) => loginTime(c, uid) > r.halt!);
export const bgHalted = (uid: string, now = Date.now()) => halted(uid, read(uid), now);

/** Mọi tài khoản đang có gói tạm nghỉ (bộ lập lịch của bộ não đọc mỗi nhịp). */
export function pausedUsers(now = Date.now()) {
  const rows = db().prepare("SELECT key, value FROM settings WHERE key GLOB ?").all(`${PRE}*`) as
    { key: string; value: string }[];
  return rows.map(({ key, value }) => {
    const uid = key.slice(PRE.length), r = live(uid, parseRec(value));
    return { uid, halted: halted(uid, r, now), plans: entries(r).map(([cli, p]) => ({ cli, ...p })) };
  });
}
/** Gói cần báo người dùng đăng nhập lại: đang tạm nghỉ, hoặc đã bị từ chối từ hai lần và chưa chạy lại được. */
export const pauseInfo = (uid: string, now = Date.now()) => {
  const r = read(uid);
  return { plans: entries(r).filter(([, p]) => p.until > now || p.n > 1).map(([c]) => c), halted: halted(uid, r, now) };
};
/** Đánh dấu đã xử lý một lần cho đợt tạm nghỉ này (seen: đã cho đoạn chat học lỗi vào lại hàng chờ; told: đã báo). */
export function markPause(uid: string, cli: Cli, k: "seen" | "told") {
  const r = read(uid), p = r.clis[cli];
  if (!p) return;
  p[k] = true;
  write(uid, r);
}
