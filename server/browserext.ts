// Tiện ích Synchro cho Chrome / Edge / Brave của người dùng (thư mục extension/): ghép nối thiết bị bằng mã một lần,
// khóa riêng của từng thiết bị (chỉ lưu bản băm), vé WebSocket ngắn hạn, và gửi lệnh browser_* tới tiện ích qua dịch vụ workspace
// (workspace/ext-relay.mjs: tiện ích nối WebSocket /ws-agent/ext, máy chủ này gửi lệnh qua HTTP /ext).
import "server-only";
import crypto from "node:crypto";
import { AuthError, can, db, deniedMsg, getUser, type UserRow } from "./authstore";
import { agent, wsConfigured } from "./workspace";
import { extensionVersion } from "../extension/build.mjs";
import {
  asSurface, isSurface, otherSurface, type Lane, type Surface,
} from "../shared/surface";

// Hai nơi dùng Synchro (web, Synchro Desktop) mỗi nơi có kết nối riêng trong tiện ích: mã ghép nối ghi nơi tạo ra nó,
// trình duyệt ghép bằng mã đó thuộc nơi đó. Nơi chưa có kết nối dùng chung kết nối của nơi kia (dịch vụ workspace
// chọn).
// Bảng: db/migrations 001 (browser_devices, browser_pair_codes), 007 (surface, install), 008 (browser_surface),
// 017 (label).
function init() {
  return db();
}

export type Device = {
  id: string; name: string; browser: string | null; createdAt: number; lastSeen: number | null; surface: Surface;
};
type Row = {
  id: string; user_id: string; token_hash: string; name: string; browser: string | null; created_at: number;
  last_seen: number | null; surface: string | null; install: string | null; label: string | null;
};
const pub = (r: Row): Device => ({
  id: r.id, name: r.label || r.name, browser: r.browser, createdAt: r.created_at, lastSeen: r.last_seen,
  surface: asSurface(r.surface),
});
const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
// Mã ghép nối dễ đọc, dễ gõ: 8 ký tự không lẫn (bỏ 0/O, 1/I/L), hiện dạng ABCD-EFGH.
const ALPHA = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const normCode = (c: unknown) => String(c ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const CODE_TTL = 10 * 60_000;
/** Mỗi tài khoản ghép nối tối đa chừng này trình duyệt (tính cả hai nơi). */
export const MAX_DEVICES = 20;
export const TOO_MANY_DEVICES =
  "Tài khoản đã ghép nối 20 trình duyệt. Gỡ bớt trong Cài đặt → Extension.";
// Mã của bản tiện ích đang cài (tiện ích tự tạo một lần): ghép lại cùng một trình duyệt thì thay dòng cũ, không để lại
// một trình duyệt "Ngoại tuyến" không còn ai dùng. Giá trị lạ thì coi như không có.
const installOf = (v: unknown) => (typeof v === "string" && /^[\w-]{8,64}$/.test(v) ? v : null);

export const extAllowed = () => wsConfigured();
/** Quản trị viên tắt "Your Chrome" (Quyền truy cập) cho tài khoản này: không ghép nối, không kết nối, model không điều khiển Chrome của họ. */
export const chromeDenied = (u: UserRow) =>
  deniedMsg(u, ["chrome"], "Quản trị viên chưa cho phép tài khoản của bạn dùng Chrome của bạn với Synchro.");
export const devicesOf = (uid: string) => (init().prepare("SELECT * FROM browser_devices WHERE user_id = ? ORDER BY created_at").all(uid) as Row[]).map(pub);
export const hasDevice = (uid: string) => !!init().prepare("SELECT 1 FROM browser_devices WHERE user_id = ? LIMIT 1").get(uid);

// ---------------------------------------------------------------- lựa chọn theo từng nơi (web / desktop)
export type SurfacePref = { off: boolean; mine: boolean | null };
export type SurfacePrefs = Record<Surface, SurfacePref>;
export function surfacePrefs(uid: string): SurfacePrefs {
  const out: SurfacePrefs = { web: { off: false, mine: null }, desktop: { off: false, mine: null } };
  const rows = init().prepare("SELECT surface, off, mine FROM browser_surface WHERE user_id = ?").all(uid) as
    { surface: string; off: number; mine: number | null }[];
  for (const r of rows) {
    if (r.surface === "web" || r.surface === "desktop") {
      out[r.surface] = { off: !!r.off, mine: r.mine === null ? null : !!r.mine };
    }
  }
  return out;
}
export function setSurface(uid: string, surface: Surface, patch: { off?: boolean; mine?: boolean | null }) {
  const cur = { ...surfacePrefs(uid)[surface], ...patch };
  init().prepare(`INSERT INTO browser_surface (user_id, surface, off, mine, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, surface) DO UPDATE SET off = excluded.off, mine = excluded.mine,
      updated_at = excluded.updated_at`)
    .run(uid, surface, cur.off ? 1 : 0, cur.mine === null ? null : cur.mine ? 1 : 0, Date.now());
}
/**
 * Đoạn chat ở nơi này đang bị tắt Chrome. Chỉ tính cho đoạn chat ở đúng nơi đó: nơi kia vẫn mượn được kết nối của nó,
 * và Autopilot (không thuộc nơi nào) không bao giờ bị tắt ở đây.
 */
export const chromeOffAt = (uid: string, lane: Lane | undefined): lane is Surface =>
  isSurface(lane) && surfacePrefs(uid)[lane].off;

/** Mã ghép nối mới (thay mã cũ chưa dùng của người này ở cùng nơi), dùng một lần trong 10 phút. */
export function newPairCode(uid: string, surface: Surface = "web") {
  const d = init();
  let code = "";
  for (const b of crypto.randomBytes(8)) code += ALPHA[b % ALPHA.length];
  const exp = Date.now() + CODE_TTL;
  // Chỉ thay mã của cùng nơi: lấy mã ở Desktop không được làm hỏng mã đang hiện ở web.
  d.prepare("DELETE FROM browser_pair_codes WHERE (user_id = ? AND COALESCE(surface, 'web') = ?) OR expires_at < ?")
    .run(uid, surface, Date.now());
  d.prepare("INSERT INTO browser_pair_codes (code_hash, user_id, expires_at, surface) VALUES (?, ?, ?, ?)")
    .run(sha(code), uid, exp, surface);
  return { code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt: exp, surface };
}

/**
 * Tiện ích đổi mã ghép nối lấy khóa riêng của thiết bị (trả về một lần, máy chủ chỉ giữ bản băm). Nơi (web / desktop)
 * đọc từ dòng của mã, không theo lời tiện ích. replaced: các dòng cũ của đúng bản tiện ích này ở cùng nơi, đã bị thay.
 */
export function redeemPairCode(code: unknown, meta: { name?: unknown; browser?: unknown; install?: unknown }) {
  const d = init();
  const c = normCode(code);
  if (c.length !== 8) throw new AuthError("Mã ghép nối gồm 8 ký tự, ví dụ ABCD-EFGH.", 400);
  const id = crypto.randomBytes(12).toString("base64url");
  const token = "sxt_" + crypto.randomBytes(32).toString("base64url");
  const name = String(meta.name ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || "Chrome";
  const browser = String(meta.browser ?? "").trim().slice(0, 40) || null;
  const install = installOf(meta.install);
  // Một giao dịch: lỗi ở giữa (hết chỗ) thì mã còn nguyên và trình duyệt cũ chưa bị gỡ, người dùng dọn chỗ rồi nhập
  // lại.
  return d.transaction(() => {
    const row = d.prepare("SELECT * FROM browser_pair_codes WHERE code_hash = ?").get(sha(c)) as
      { user_id: string; expires_at: number; surface: string | null } | undefined;
    if (!row || row.expires_at < Date.now()) {
      // Một chuỗi liền: bảng dịch tra đúng cả câu này.
      throw new AuthError(
        "Mã ghép nối không đúng hoặc đã hết hạn. Lấy mã mới trong Synchro: Cài đặt → Extension.",
        400,
      );
    }
    const user = getUser(row.user_id);
    if (!user || user.status !== "active") throw new AuthError("Tài khoản không còn dùng được.", 403);
    if (!can(user, "chrome")) throw new AuthError(chromeDenied(user), 403);
    const surface = asSurface(row.surface);
    d.prepare("DELETE FROM browser_pair_codes WHERE code_hash = ?").run(sha(c));
    const before = devicesOf(user.id);
    const replaced = install
      ? (d.prepare(`SELECT id FROM browser_devices
          WHERE user_id = ? AND install = ? AND COALESCE(surface, 'web') = ?`)
        .all(user.id, install, surface) as { id: string }[]).map((x) => x.id)
      : [];
    if (before.length - replaced.length >= MAX_DEVICES) throw new AuthError(TOO_MANY_DEVICES, 400);
    for (const old of replaced) d.prepare("DELETE FROM browser_devices WHERE id = ?").run(old);
    d.prepare(`INSERT INTO browser_devices
      (id, user_id, token_hash, name, browser, created_at, last_seen, surface, install)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, user.id, sha(token), name, browser, Date.now(), Date.now(), surface, install);
    // Trình duyệt đầu tiên của nơi này: từ giờ Synchro làm mặc định trên Chrome của họ. Vừa ghép nối từ nơi này thì nơi
    // này cũng hết "Đang tắt", nếu không người dùng ghép xong mà vẫn không dùng được.
    const fresh = !before.some((x) => x.surface === surface);
    setSurface(user.id, surface, { off: false, ...(fresh ? { mine: true } : {}) });
    return { token, device: { id, name }, user, first: !before.length, surface, replaced };
  })();
}
/** Đóng kết nối của các thiết bị vừa bị thay (sau khi giao dịch đã xong). */
export async function kickDevices(uid: string, ids: string[]) {
  if (!wsConfigured()) return;
  for (const id of ids) {
    // Dịch vụ workspace không trả lời: khóa cũ đã bị xóa nên kết nối đó hết hạn là không nối lại được nữa.
    await agent("/ext", { u: uid, op: "kick", d: id }, 10_000)
      .catch((e) => console.error("[browserext] đóng kết nối cũ:", (e as Error).message));
  }
}

/** Thiết bị theo khóa riêng (tiện ích gửi kèm Authorization: Bearer …). */
/** Ảnh đại diện gửi cho tiện ích: ảnh tự tải lên (data URL) hoặc ảnh từ Google / GitHub (https); khác thì không gửi (vẽ chữ cái đầu). */
export const avatarOf = (a: string | null | undefined) => (a && (/^https:\/\//.test(a) || /^data:image\/(png|jpeg|webp);base64,/.test(a)) ? a : null);

export function deviceOf(req: Request) {
  const h = req.headers.get("authorization") ?? "";
  const token = /^Bearer (sxt_[\w-]{20,})$/.exec(h)?.[1];
  if (!token) throw new AuthError("Thiếu khóa của tiện ích.", 401);
  const row = init().prepare("SELECT * FROM browser_devices WHERE token_hash = ?").get(sha(token)) as Row | undefined;
  if (!row) throw new AuthError("Trình duyệt này đã bị gỡ khỏi Synchro. Ghép nối lại bằng mã mới.", 401);
  const user = getUser(row.user_id);
  if (!user || user.status !== "active") throw new AuthError("Tài khoản không còn dùng được.", 401);
  return { row, user };
}
export function touchDevice(id: string, meta: { name?: unknown; browser?: unknown; install?: unknown } = {}) {
  const name = String(meta.name ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  const browser = String(meta.browser ?? "").trim().slice(0, 40);
  // install chỉ điền khi còn trống (trình duyệt ghép nối từ bản tiện ích cũ): không ai đổi được mã của dòng đã có.
  init().prepare(`UPDATE browser_devices SET last_seen = ?, name = COALESCE(NULLIF(?, ''), name),
    browser = COALESCE(NULLIF(?, ''), browser), install = COALESCE(install, ?) WHERE id = ?`)
    .run(Date.now(), name, browser, installOf(meta.install), id);
}

/** Đặt tên dễ nhớ cho một trình duyệt; để trống thì trở lại tên tiện ích tự báo (cập nhật mỗi lần nối). */
export function renameDevice(uid: string, id: string, name: string) {
  const label = name.replace(/\s+/g, " ").trim().slice(0, 60) || null;
  return init().prepare("UPDATE browser_devices SET label = ? WHERE user_id = ? AND id = ?")
    .run(label, uid, id).changes > 0;
}

/** Gỡ một thiết bị (đóng luôn kết nối đang mở của nó). */
export async function removeDevice(uid: string, id: string) {
  const r = init().prepare("DELETE FROM browser_devices WHERE user_id = ? AND id = ?").run(uid, id);
  await kickDevices(uid, [id]);
  return r.changes > 0;
}
/**
 * Xóa tài khoản, đổi mật khẩu: gỡ mọi thiết bị đã ghép nối ở cả hai nơi. Lựa chọn của từng nơi (browser_surface) giữ
 * nguyên: người đã tắt Chrome ở web rồi đổi mật khẩu thì vẫn là đang tắt. Xóa tài khoản thì các dòng đó tự mất theo
 * (ON DELETE CASCADE).
 */
export async function removeUserDevices(uid: string) {
  const ids = devicesOf(uid).map((x) => x.id);
  init().prepare("DELETE FROM browser_devices WHERE user_id = ?").run(uid);
  init().prepare("DELETE FROM browser_pair_codes WHERE user_id = ?").run(uid);
  await kickDevices(uid, ids);
}

type Last = { kind: string; label: string; at: number } | null;
type Tab = { title: string; url: string } | null;
export type LaneLive = { status: { tab?: Tab; acting?: boolean; paused?: boolean; far?: boolean }; last: Last };
export type ExtLive = {
  id: string; name?: string; browser?: string; version?: string; ext?: string; scope?: "all" | "group"; tab?: Tab;
  tabs?: number; acting?: boolean; paused?: boolean; since: number; seen: number; last?: Last; active: boolean;
  surface?: Surface; lane?: Partial<Record<Lane, LaneLive>>;
  /** Bản tiện ích này nhận lệnh Tạm dừng từ Synchro. */
  holds?: boolean;
};
// recent: có kết nối vừa rớt trong vài phút qua, thường tự nối lại ngay (dịch vụ workspace bản trước không gửi).
// log: vài thao tác gần nhất, mới nhất đứng đầu; chỉ nằm trong bộ nhớ của dịch vụ workspace (bản trước không gửi).
type Done = { s: Lane; d: string; kind: string; label: string; at: number };
type Live = { connected: boolean; device: string | null; devices: ExtLive[]; recent?: boolean; log?: Done[] };
/** Thiết bị đang kết nối (theo dịch vụ workspace). */
export async function extLive(uid: string): Promise<Live> {
  const none: Live = { connected: false, device: null, devices: [] };
  if (!wsConfigured()) return none;
  // Dịch vụ workspace không trả lời: coi như chưa kết nối, giao diện hiện "Ngoại tuyến" và hỏi lại sau vài giây.
  return agent<Live>("/ext", { u: uid, op: "status" }, 8_000).catch(() => none);
}

/**
 * Lượt ở làn này có nên làm việc trong Chrome qua tiện ích không: đã ghép nối, nơi đó không tắt, và tiện ích đang nối
 * (hay vừa rớt). Không đủ thì Synchro Desktop dùng thẳng công cụ của máy Mac: bảo model gọi browser_* lúc này chỉ nhận
 * về "chưa kết nối" rồi đi nhắc người dùng cài tiện ích.
 */
export async function chromeReady(uid: string, paired: boolean, lane: Lane): Promise<boolean> {
  if (!paired || chromeOffAt(uid, lane)) return false;
  const live = await extLive(uid);
  return live.connected || !!live.recent;
}

export type SurfaceView = {
  paired: boolean; connected: boolean; via: Surface | null; off: boolean; mine: boolean; acting: boolean;
  /** far: tạm dừng bằng nút ở Synchro nên tiếp tục được từ đây; không thì chỉ tiếp tục được trên Chrome. */
  paused: boolean; far: boolean; holds: boolean; tab: Tab; last: Last;
};
/**
 * Hai kết nối nhìn từ giao diện. via: kết nối mà đoạn chat ở nơi đó dùng lúc này (của chính nó, hoặc mượn của nơi kia);
 * null: chưa có kết nối nào, hoặc nơi đó đang tắt. Dịch vụ workspace cũ chưa tách làn thì việc đang làm tính cho nơi
 * có kết nối đang nhận lệnh.
 */
export function surfaceViews(
  devices: Device[], live: ExtLive[], prefs: SurfacePrefs, mine: boolean,
): Record<Surface, SurfaceView> {
  const own = (s: Surface) => live.filter((l) => devices.find((d) => d.id === l.id)?.surface === s);
  const view = (s: Surface): SurfaceView => {
    const alt = otherSurface(s), connected = own(s).length > 0;
    const via = prefs[s].off ? null : connected ? s : own(alt).length ? alt : null;
    const old = (l: ExtLive) => l.active && devices.find((d) => d.id === l.id)?.surface === s;
    const lanes = live.map((l) => (l.lane ? l.lane[s] : old(l) ? { status: l, last: l.last ?? null } : undefined))
      .filter((x): x is LaneLive => !!x);
    const now = lanes.find((l) => l.status.acting)
      ?? [...lanes].sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0))[0];
    return {
      paired: devices.some((d) => d.surface === s), connected, via, off: prefs[s].off,
      mine: devices.length > 0 && (prefs[s].mine ?? mine),
      acting: !!now?.status.acting, paused: !!now?.status.paused,
      far: !!now?.status.far, holds: live.some((l) => l.holds), tab: now?.status.tab ?? null,
      last: now?.last ?? null,
    };
  };
  return { web: view("web"), desktop: view("desktop") };
}
let latest: string | null | undefined;
function latestVersion() {
  if (latest === undefined) {
    // Không đọc được tệp của tiện ích (bản dựng thiếu thư mục extension/): không nhắc cập nhật, mọi thứ khác vẫn chạy.
    try { latest = extensionVersion(process.cwd()); } catch (e) {
      console.error("[browserext] không đọc được số bản tiện ích:", (e as Error).message);
      latest = null;
    }
  }
  return latest;
}
/** Danh sách thiết bị kèm trạng thái kết nối, cho Cài đặt và khung trình duyệt. */
export async function extOverview(uid: string, mine = false) {
  const live = await extLive(uid);
  const rows = devicesOf(uid);
  const devices = rows.map((d) => {
    const l = live.devices.find((x) => x.id === d.id);
    return { ...d, connected: !!l, active: !!l?.active, scope: l?.scope ?? null, tab: l?.tab ?? null,
      acting: !!l?.acting, paused: !!l?.paused, last: l?.last ?? null, version: l?.ext ?? null };
  });
  const u = getUser(uid);
  const locked = !!u && !can(u, "chrome");
  // Đang tạm dừng cũng tính: thao tác cuối xong rồi thì làn chỉ còn paused, mà người dùng vẫn cần thấy để dừng hẳn.
  const tasks = live.devices.map((l) => l.lane?.task);
  const task = tasks.find((l) => l?.status.acting) ?? tasks.find((l) => l?.status.paused);
  return {
    latest: latestVersion(), log: locked ? [] : (live.log ?? []).filter((x) => rows.some((d) => d.id === x.d)),
    allowed: extAllowed() && !locked, locked, connected: live.connected && !locked, devices,
    surfaces: surfaceViews(rows, locked ? [] : live.devices, surfacePrefs(uid), mine),
    // Autopilot làm trên làn riêng, không thuộc nơi nào: có nó thì giao diện hiện một dòng riêng kèm nút Dừng.
    task: task ? { acting: !!task.status.acting, paused: !!task.status.paused, tab: task.status.tab ?? null } : null,
  };
}
/** Báo tiện ích dừng / thôi điều khiển. s: chỉ làn đó; không có s: mọi làn. */
export const extNotify = (uid: string, op: "stop" | "release", s?: Lane) => (wsConfigured()
  ? agent("/ext", { u: uid, op, ...(s ? { s } : {}) }, 8_000).then(() => true, () => false)
  : Promise.resolve(false));
/** Nút Tạm dừng / Tiếp tục ở Synchro cho việc đang làm trên Chrome của người dùng. false: tiện ích chưa nhận được. */
export async function extPause(uid: string, s: Lane, on: boolean): Promise<boolean> {
  if (!wsConfigured()) return false;
  try {
    const r = await agent("/ext", { u: uid, op: on ? "pause" : "resume", s }, 8_000) as { ok?: boolean };
    return r.ok === true;
  } catch (e) {
    console.warn("[browserext] tạm dừng trên Chrome:", (e as Error).message);
    return false;
  }
}
