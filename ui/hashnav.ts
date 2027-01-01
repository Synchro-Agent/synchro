// Địa chỉ #s=<mục> của Cài đặt (U6, R5/R6/LIVE-8): đọc an toàn và quyết định cách ghi lịch sử. Thuần, không phụ thuộc React, để kiểm thử được.

/** Tên mục trong #s=… — chuỗi mã hóa hỏng (#s=%, #s=%E0) thì về General thay vì ném URIError làm sập cả trang. */
export function decodeSettingsTab(raw: string): string {
  try { return settingsTab(decodeURIComponent(raw)); } catch { return "General"; }
}

// Tên khác người dùng hay gõ, hoặc liên kết cũ ghi, cho mục của tiện ích Chrome.
const EXTENSION = /^(extensions?|chrome|browser|your browser|trình duyệt( của bạn)?|tiện ích)$/i;
/** Tên mục trong địa chỉ → tên mục thật của Cài đặt. */
export function settingsTab(name: string): string {
  const t = name.trim();
  return EXTENSION.test(t) ? "Extension" : t || "General";
}

/** Kho kỹ năng và Connectors là trang riêng, không còn là mục Cài đặt. Liên kết cũ, lúc quay về sau khi đăng nhập
 *  connector và bản app máy Mac đã cài vẫn gửi tên mục cũ: cho biết trang cần mở, null khi là mục Cài đặt thật. */
export function settingsPage(tab: string): "hub" | "connectors" | null {
  if (/^connectors?$/i.test(tab)) return "connectors";
  return /^(skill hub|skills|plugins)$/i.test(tab) ? "hub" : null;
}

/** Mục Cài đặt "Synchro Code" của trang chat đã chuyển sang Cài đặt của không gian Code: địa chỉ cũ (dấu trang, liên
 *  kết trong tài liệu) mở trang đó thay vì rơi về General. */
export function settingsRedirect(raw: string): string | null {
  return decodeSettingsTab(raw) === "Synchro Code" ? "/code#settings" : null;
}

/** #v=<mục>, kèm &p=<mã> khi đang mở một dự án: tải lại trang hay gửi liên kết cho mình vẫn vào đúng dự án đó. */
export const viewHash = (view: string, project?: number | null): string =>
  `#v=${view}${project ? `&p=${project}` : ""}`;
/** Đọc lại địa chỉ đó; null khi không phải địa chỉ của một mục. */
export function readViewHash(h: string): { view: string; project: number | null } | null {
  const m = /^#v=([a-z]+)(?:&p=(\d{1,16}))?$/.exec(h);
  return m && { view: m[1], project: m[2] ? Number(m[2]) : null };
}

/** #s=<mục> đã mã hóa ("Synchro Code" → Synchro%20Code) để so được với location.hash. */
export const settingsHash = (tab: string): string => `#s=${encodeURIComponent(tab)}`;

/**
 * Cách đưa địa chỉ hiện tại (cur) về địa chỉ trạng thái muốn có (want).
 * - Mở Cài đặt từ một trang khác: push — Back đóng Cài đặt và về đúng trang trước (LIVE-8).
 * - Đổi mục bên trong Cài đặt: replace — không chèn mục lịch sử cho từng mục.
 * - Đóng Cài đặt về đúng trang đã mở nó (from) và chính mình đã push: back — bỏ mục #s= khỏi lịch sử thay vì để lại mục thừa.
 *   Đóng để sang trang khác (from khác want) hoặc Cài đặt mở từ liên kết: replace.
 * - Lần ghi đầu sau khi mở app (first): replace, để địa chỉ lạ / không được phép (#v=… bị tắt) không còn trong lịch sử Back.
 * - Còn lại (đổi mục, mở đoạn chat): push.
 */
export function hashStep(cur: string, want: string, from: string | null, first: boolean): "push" | "replace" | "back" | "none" {
  if (cur === want) return "none";
  const curS = cur.startsWith("#s="), wantS = want.startsWith("#s=");
  if (wantS) return curS || first ? "replace" : "push";
  if (curS) return from !== null && from === want ? "back" : "replace";
  return first ? "replace" : "push";
}
