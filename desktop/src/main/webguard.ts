// Gia cố view web (vùng ít tin cậy): trang tải từ máy chủ, nên coi như có thể bị XSS hay máy chủ bị chiếm. Ở đây chỉ
// cho điều hướng trong nguồn của máy chủ, liên kết ngoài mở bằng trình duyệt mặc định, quyền của trình duyệt chỉ những
// gì chat cần.
import { shell, type Session, type WebContents } from "electron";

export type NavDecision = "allow" | "external" | "link" | "deny";

/** Điều hướng khung chính của view web: cùng nguồn thì cho; https/mailto mở bằng trình duyệt hệ thống; còn lại chặn. */
export function navDecision(raw: string, origin: string): NavDecision {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "deny";
  }
  if (u.origin === origin) return "allow";
  // synchro://: liên kết của chính app (mở trang Cài đặt, đoạn chat). Shell chỉ nhận vài đường an toàn (LINK_FROM_WEB).
  if (u.protocol === "synchro:") return "link";
  if (u.protocol === "https:" || u.protocol === "mailto:") return "external";
  return "deny";
}

export type PermQuery = { permission: string; requestingOrigin: string; mediaTypes?: string[] };

/**
 * Quyền trình duyệt của view web. Chỉ nguồn Synchro, chỉ: thông báo, micro (chế độ giọng nói), ghi bộ nhớ tạm (nút Sao
 * chép).
 * Camera, vị trí, đọc bộ nhớ tạm, MIDI, HID… đều từ chối: việc trên máy đi qua công cụ có duyệt, không qua quyền trình
 * duyệt.
 */
export function permDecision(q: PermQuery, origin: string): boolean {
  if (q.requestingOrigin !== origin) return false;
  if (q.permission === "notifications" || q.permission === "clipboard-sanitized-write") return true;
  if (q.permission === "media") {
    const types = q.mediaTypes ?? [];
    return types.length > 0 && types.every((t) => t === "audio");
  }
  return false;
}

const originOf = (raw: string): string => {
  try {
    return new URL(raw).origin;
  } catch {
    return "";
  }
};

function openOutside(url: string): void {
  shell.openExternal(url).catch((e: unknown) => console.warn("[webguard] không mở được liên kết ngoài:", e));
}

/** Đường synchro:// mà trang web được mở: chỉ mở cửa sổ, không đăng nhập, không cài tiện ích. */
export const LINK_FROM_WEB = ["settings", "chat", "new"] as const;

export function webLinkAllowed(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "synchro:" && (LINK_FROM_WEB as readonly string[]).includes(u.host);
  } catch {
    return false;
  }
}

type Hooks = { onAway?: (url: string) => void; onLink?: (url: string) => void };

/** Bộ lọc điều hướng của view web. onAway: chuyển hướng của máy chủ bị đưa ra trình duyệt (đăng nhập Google). */
export function guardWebContents(wc: WebContents, origin: string, hk: Hooks = {}): void {
  const steer = (e: { preventDefault(): void }, url: string, redirect = false) => {
    const d = navDecision(url, origin);
    if (d === "allow") return;
    e.preventDefault();
    if (d === "external") {
      openOutside(url);
      // Chỉ chuyển hướng của máy chủ (bắt đầu đăng nhập OAuth) mới tính là "rời app để đăng nhập", bấm liên kết ngoài
      // thì không.
      if (redirect) hk.onAway?.(url);
    }
    if (d === "link" && webLinkAllowed(url)) hk.onLink?.(url);
  };
  wc.on("will-navigate", (e) => steer(e, e.url));
  // Chuyển hướng từ máy chủ (OAuth đi qua /api/auth/... rồi sang nhà cung cấp) cũng phải lọc, will-navigate không bắt
  // được.
  wc.on("will-redirect", (e) => {
    if (e.isMainFrame) steer(e, e.url, true);
  });
  wc.setWindowOpenHandler(({ url }) => {
    const d = navDecision(url, origin);
    // Cửa sổ mới cùng nguồn (artifact mở tab mới…) cũng mở ở trình duyệt: view web chỉ có một trang, không sinh cửa sổ
    // con.
    if (d === "allow" || d === "external") openOutside(url);
    if (d === "link" && webLinkAllowed(url)) hk.onLink?.(url);
    return { action: "deny" };
  });
  wc.on("will-attach-webview", (e) => e.preventDefault());
}

export function guardSession(ses: Session, origin: string, version: string): void {
  ses.setPermissionRequestHandler((wc, permission, cb, details) => {
    const media = (details as { mediaTypes?: string[] }).mediaTypes;
    const reqOrigin = originOf(details.requestingUrl || wc.getURL());
    cb(permDecision({ permission, requestingOrigin: reqOrigin, mediaTypes: media }, origin));
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) =>
    permDecision({ permission, requestingOrigin: originOf(requestingOrigin), mediaTypes: ["audio"] }, origin),
  );
  // Chụp màn hình từ web đi qua capture() của app (hộp chọn vùng của macOS), không qua getDisplayMedia.
  ses.setDisplayMediaRequestHandler((_req, cb) => cb({}));
  ses.setUserAgent(`${ses.getUserAgent()} SynchroDesktop/${version}`);
}
