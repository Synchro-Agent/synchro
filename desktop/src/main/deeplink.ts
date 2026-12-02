// Liên kết sâu synchro://. Khớp bằng danh sách cho phép, tham số có giới hạn độ dài; không liên kết nào tự chạy công cụ
// hay cấp quyền: signin cần mã một lần của máy chủ, mcpb luôn có hộp xác nhận gốc (desktop/src/mcpcu), còn lại chỉ mở
// cửa sổ.
import type { DeepLinks } from "../contracts";

export const LINK_SCHEME = "synchro";
export type LinkRoute = "signin" | "chat" | "new" | "mcpb" | "settings";

const MAX_LINK = 2048;
const ID_RE = /^[\w-]{1,64}$/;
const PAGE_RE = /^[a-z][a-z-]{0,31}$/;
const TOKEN_RE = /^[\w-]{1,256}$/;
const QUERY_OK: Record<LinkRoute, readonly string[]> = {
  signin: ["h", "code"],
  chat: [],
  new: ["text"],
  mcpb: ["url"],
  settings: [],
};

export type ParsedLink = { route: LinkRoute; url: URL; arg: string | null };

/** Kiểm một liên kết synchro://…; sai bất kỳ điều gì thì null (không đoán, không sửa). */
export function parseLink(raw: string): ParsedLink | null {
  if (typeof raw !== "string" || raw.length > MAX_LINK) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== `${LINK_SCHEME}:` || u.username || u.password || u.port) return null;
  // synchro://chat/123: "chat" là host, phần sau là đường dẫn. synchro:chat/123 (không //) cũng gặp từ vài ứng dụng.
  const parts = [u.host, ...u.pathname.split("/")].filter(Boolean);
  const route = parts[0] as LinkRoute;
  if (!(route in QUERY_OK)) return null;
  for (const [k, v] of u.searchParams) {
    if (!QUERY_OK[route].includes(k) || v.length > 1024) return null;
  }
  let arg: string | null = null;
  if (route === "chat") {
    if (parts.length !== 2 || !ID_RE.test(parts[1])) return null;
    arg = parts[1];
  } else if (route === "settings") {
    if (parts.length > 2 || (parts[1] !== undefined && !PAGE_RE.test(parts[1]))) return null;
    arg = parts[1] ?? null;
  } else if (parts.length !== 1) {
    return null;
  }
  const sp = u.searchParams;
  if (route === "signin" && !(TOKEN_RE.test(sp.get("h") ?? "") && TOKEN_RE.test(sp.get("code") ?? ""))) return null;
  if (route === "mcpb") {
    const src = u.searchParams.get("url") ?? "";
    try {
      if (new URL(src).protocol !== "https:") return null;
    } catch {
      return null;
    }
  }
  if (route === "new" && (u.searchParams.get("text") ?? "").length > 500) return null;
  return { route, url: u, arg };
}

/** Tìm liên kết synchro:// trong argv (Windows và lần mở thứ hai: hệ điều hành đưa liên kết vào dòng lệnh). */
export function linkFromArgv(argv: readonly string[]): string | null {
  return argv.find((a) => a.startsWith(`${LINK_SCHEME}:`)) ?? null;
}

export class LinkRouter implements DeepLinks {
  private fns = new Map<LinkRoute, (u: URL) => void | Promise<void>>();
  private queue: string[] = [];
  private ready = false;

  on(route: LinkRoute, fn: (u: URL) => void | Promise<void>): void {
    this.fns.set(route, fn);
  }

  /** Liên kết đến trước khi app sẵn sàng (mở app bằng liên kết) được giữ lại, xử lý khi markReady. */
  markReady(): void {
    this.ready = true;
    const q = this.queue.splice(0);
    for (const raw of q) void this.dispatch(raw);
  }

  async dispatch(raw: string): Promise<boolean> {
    if (!this.ready) {
      if (this.queue.length < 8) this.queue.push(raw);
      return false;
    }
    const p = parseLink(raw);
    if (!p) {
      console.warn("[deeplink] bỏ qua liên kết không hợp lệ");
      return false;
    }
    const fn = this.fns.get(p.route);
    if (!fn) {
      console.warn(`[deeplink] chưa có xử lý cho ${p.route}`);
      return false;
    }
    try {
      await fn(p.url);
      return true;
    } catch (e) {
      console.error(`[deeplink] xử lý ${p.route} lỗi:`, e);
      return false;
    }
  }
}
