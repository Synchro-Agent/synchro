// SPDX-License-Identifier: GPL-3.0-only
// Bước chặn trang theo tên máy của Obsidian Prism, và phép thay duy nhất Levitate làm trên đầu ra builder upstream.
//
// Biểu thức Prism tự từ chối mọi trang http(s) không phải 127.0.0.1 / localhost / [::1]: Ch1 ở hàm h() của vỏ tiêm
// (src/compiler/ch1-templates.cjs:457-458), các kênh ở CHANNEL_MAIN_FRAME_HOST_GUARD và CHANNEL_OMNI_SIDEBAR_HOST_GUARD
// (src/channels/host-guard.cjs; builder nhúng chúng nguyên dạng hoặc đã rút gọn, biểu thức chính quy giữ nguyên).
// Trên PC, chủ nhà là trang loopback hoặc app://, nên qua. Levitate trên web chạy ở tên miền của Synchro: nhóm loopback
// của đúng biểu thức chính quy bước chặn được nối thêm tên máy Synchro (đã thoát). Không đổi gì khác: các phép thử khác
// của bước chặn (đường dẫn /api, /viewer…, dấu DOM của chủ nhà, khung con) giữ nguyên.
// Trên Synchro giả lập (localhost) và Synchro Desktop (app://) bước chặn vốn đã cho qua: không thay gì.
// tests/api/code-prism-build.test.mjs đếm số chỗ thay bằng cách cho host-guard.cjs một dấu riêng rồi đếm trong đầu ra.
import "server-only";
import { allowedOriginHosts } from "./auth/request";

const LOOPBACK = "127\\.0\\.0\\.1|localhost|\\[::1\\]";
// Biểu thức chính quy của bước chặn, đúng như trong đầu ra builder (nhóm 2 là tên máy).
const HEAD = "/^(https?):\\/\\/(";
const TAIL = ")(?::\\d+)?(\\/[^?#]*)?(?:[?#]|$)/";
export const GUARD_PATTERN = `${HEAD}${LOOPBACK}${TAIL}`;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const HOSTNAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** Nối hostname vào nhóm loopback ở mọi chỗ bước chặn trong expr. sites = số chỗ đã thay. */
export function applyHostGuard(expr: string, hostname: string): { expr: string; sites: number } {
  const h = hostname.toLowerCase();
  if (!HOSTNAME.test(h)) throw new Error(`prismguard: tên máy không hợp lệ ${JSON.stringify(hostname).slice(0, 80)}`);
  const parts = expr.split(GUARD_PATTERN);
  return { expr: parts.join(`${HEAD}${LOOPBACK}|${h.replace(/\./g, "\\.")}${TAIL}`), sites: parts.length - 1 };
}

/**
 * Tên máy cần nối cho trang /code đang mở ở pageHost (Host của yêu cầu, có thể kèm cổng), hoặc null khi không thay:
 * trang loopback (Synchro giả lập; Prism vốn cho qua), hay tên máy không phải của Synchro (APP_URL và
 * SYNCHRO_ALLOWED_ORIGINS: Host giả mạo không làm Prism nhận một tên lạ). Synchro Desktop nạp trang qua app://, không
 * đi qua đây.
 */
export function guardHostname(pageHost: string): string | null {
  const host = pageHost.trim().toLowerCase();
  const name = host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.replace(/:\d+$/, "");
  if (LOOPBACK_HOSTS.has(name)) return null;
  const allow = allowedOriginHosts();
  return (allow.has(host) || allow.has(name)) && HOSTNAME.test(name) ? name : null;
}

/** Đầu ra builder sẵn sàng giao cho trang ở pageHost: nguyên văn, hoặc đã nối tên máy Synchro vào bước chặn. */
export function guardForPage(expr: string, pageHost: string): string {
  const name = guardHostname(pageHost);
  return name ? applyHostGuard(expr, name).expr : expr;
}
