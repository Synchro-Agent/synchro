// Cài đặt của Synchro Desktop nằm trong Cài đặt của chính trang Synchro: mục "This Mac" (chỉ hiện trong app) có trạng
// thái máy, "Hỏi trước khi thao tác", thư mục, hoạt động, cập nhật; máy chủ MCP cục bộ nằm ở Connectors → Nâng cao.
// Không còn cửa sổ cài đặt riêng: menu, khay, liên kết synchro://settings/<trang> đều mở đúng mục trong trang web.
import type { SettingsHost } from "../contracts";

// Tên mục trong Cài đặt của trang (chữ gốc tiếng Anh như các mục khác, trang tự dịch).
export const DESK_TAB = "This Mac";
const TAB_OF: Record<string, string> = { extensions: "Connectors", connectors: "Connectors", mcp: "Connectors",
  extension: "Extension", chrome: "Extension" };

/** Mục Cài đặt của trang cho một tên trang cũ của app (liên kết sâu, menu): MCP sang Connectors, tiện ích Chrome sang
 *  Extension, còn lại "This Mac". */
export const tabFor = (page?: string | null): string => (page && TAB_OF[page]) || DESK_TAB;

/** Địa chỉ #s=<mục> mà trang Synchro đọc để mở Cài đặt (ui/hashnav.ts). */
export const settingsHash = (page?: string | null): string => `#s=${encodeURIComponent(tabFor(page))}`;

export class WebSettings implements SettingsHost {
  constructor(private go: (hash: string) => void) {}

  open(page?: string): void {
    this.go(settingsHash(page));
  }
}
