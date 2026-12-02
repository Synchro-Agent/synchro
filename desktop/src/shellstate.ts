// Trạng thái mà tiến trình chính gửi cho các view cục bộ của shell (khay khung, màn hình chào, trang ngoại tuyến,
// nhập nhanh). Không nhập electron: bundle giao diện cũng dùng kiểu này.
import type { DeskPhase, PanelId } from "../../shared/desktop/webapi";
import type { Lang } from "./i18n";

export type ShellPanel = { id: PanelId; title: string; icon: string };
export type ShellState = {
  lang: Lang;
  dark: boolean;
  phase: DeskPhase;
  server: string;
  // App nối tới máy chủ khác máy chủ chính thức: màn hình chào, tấm duyệt và khay tự vẽ dấu này (trang web của chính
  // máy chủ đó không giấu được).
  testServer: boolean;
  panels: ShellPanel[];
  panel: PanelId | null;
  hotkeys: { quick: string; pause: string; quickOk: boolean; pauseOk: boolean };
};

/** Nhãn trạng thái kết nối (tiếng Việt, dịch bằng t()) ở dòng đầu menu khay. */
export const PHASE: Record<DeskPhase, { label: string }> = {
  "signed-out": { label: "Chưa đăng nhập" },
  // Đã đăng nhập mà máy chưa tự nối được với tài khoản (máy chủ đòi đăng nhập lại, máy vừa bị gỡ).
  unpaired: { label: "Cần đăng nhập lại" },
  connecting: { label: "Đang kết nối…" },
  online: { label: "Đã kết nối" },
  offline: { label: "Mất kết nối" },
  paused: { label: "Đang tạm dừng" },
  locked: { label: "Máy đang khóa" },
};
