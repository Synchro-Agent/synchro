// Cài đặt → Khả năng của từng tài khoản (chỉ chạy ở máy chủ). Lưu trên máy chủ để máy chủ tự áp dụng khi chat
// (không tin giá trị trình duyệt gửi lên) và để cài đặt đi theo tài khoản trên mọi thiết bị.
import "server-only";
import { can, db, type UserRow } from "./authstore";
import { hasDevice, surfacePrefs, type SurfacePref } from "./browserext";
import { CAP_KEYS, DEFAULT_CAPS, type Caps, type CapsState } from "../shared/catalog";
import type { Surface } from "../shared/surface";
import { runner } from "./coderun";
import { wsConfigured } from "./workspace";

// Bảng user_caps: db/migrations/001_baseline.sql (bộ chạy migration tạo khi mở cơ sở dữ liệu).
function init() {
  return db();
}

// Lựa chọn của người dùng (chưa tính quyền quản trị viên hay máy chủ).
export function userCaps(uid: string): Caps {
  const r = init().prepare("SELECT caps FROM user_caps WHERE user_id = ?").get(uid) as { caps: string } | undefined;
  let raw: Record<string, unknown> = {};
  try { raw = r ? JSON.parse(r.caps) : {}; } catch {}
  return Object.fromEntries(CAP_KEYS.map((k) => [k, typeof raw[k] === "boolean" ? raw[k] : DEFAULT_CAPS[k]])) as Caps;
}

export function setUserCaps(uid: string, patch: Record<string, unknown>): Caps {
  const cur = userCaps(uid);
  for (const k of CAP_KEYS) if (typeof patch[k] === "boolean") cur[k] = patch[k] as boolean;
  init().prepare("INSERT INTO user_caps (user_id, caps, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET caps = excluded.caps, updated_at = excluded.updated_at")
    .run(uid, JSON.stringify(cur), Date.now());
  return cur;
}

export function removeUserCaps(uid: string) {
  init().prepare("DELETE FROM user_caps WHERE user_id = ?").run(uid);
}

// Khả năng thực sự dùng được: chạy code cần quản trị viên cho phép Cloud sandbox và máy chủ có nơi chạy code;
// artifact dùng AI cần bật Artifacts; truy cập mạng cần bật chạy code; trình duyệt của Synchro chạy trong workspace của người dùng
// nên cần máy chủ có dịch vụ workspace và quản trị viên cho phép Synchro Code + Cloud sandbox. Chrome của người dùng (tiện ích Synchro)
// cần quản trị viên cho phép (Quyền truy cập → Your Chrome), dịch vụ workspace (nơi tiện ích nối tới) và đã ghép nối ít nhất một trình duyệt;
// có nó thì điều khiển trình duyệt vẫn dùng được khi trình duyệt của Synchro bị khóa.
// here (giao diện hỏi): mine là lựa chọn đang có hiệu lực ở nơi đó, để nút gạt trong Cài đặt nói đúng điều sẽ xảy ra.
export function capsState(u: UserRow, here?: Surface): CapsState {
  const mine = userCaps(u.id);
  const locks: CapsState["locks"] = {};
  const run = runner();
  if (!can(u, "sandbox")) { locks.code = "admin"; locks.net = "admin"; locks.web = "admin"; }
  else if (!run) { locks.code = "server"; locks.net = "server"; locks.web = "server"; }
  const caps: Caps = { ...mine };
  if (!can(u, "code") || !can(u, "sandbox")) locks.browse = "admin";
  else if (!wsConfigured()) locks.browse = "server";
  if (!can(u, "chrome")) locks.mine = "admin";
  else if (!wsConfigured()) locks.mine = "server";
  const paired = !locks.mine && hasDevice(u.id);
  if (locks.code) { caps.code = false; caps.net = false; caps.web = false; }
  if (here) caps.mine = surfacePrefs(u.id)[here].mine ?? caps.mine;
  if (!paired) caps.mine = false;
  if (locks.browse && !paired) caps.browse = false;
  if (!caps.code) caps.net = false;
  if (!caps.net) caps.web = false;
  if (!caps.art) caps.ai = false;
  return { caps, locks, runner: run, paired };
}

// Skills cần "Chạy code và tạo tệp": người dùng tắt mục này thì model không dùng skill nữa
// (máy chủ chưa có nơi chạy code thì skill vẫn dùng được, chỉ không chạy được script).
export const skillsOn = (u: UserRow) => userCaps(u.id).code;

/**
 * Trình duyệt model dùng khi không nói rõ: Chrome của người dùng nếu họ chọn (hoặc trình duyệt của Synchro bị khóa),
 * không thì của Synchro. pref: lựa chọn riêng của nơi đang chat (web / desktop); đã tắt Chrome ở đó thì luôn là
 * trình duyệt của Synchro.
 */
export function browserDefault(st: CapsState, pref?: SurfacePref): "synchro" | "user" {
  if (pref?.off) return "synchro";
  const mine = st.paired && pref && pref.mine !== null ? pref.mine : st.caps.mine;
  return mine || (st.locks.browse && st.caps.browse) ? "user" : "synchro";
}
