// Menu ứng dụng gốc và menu khay, hai ngôn ngữ theo ngôn ngữ của web (setView) hay của hệ thống. Hàm dựng mẫu menu là
// hàm thuần để kiểm được cả hai ngôn ngữ; nút bấm gọi lại qua MenuActions.
import type { MenuItemConstructorOptions } from "electron";
import type { DeskPhase } from "../../../shared/desktop/webapi";
import { t, type Lang } from "../i18n";
import { PHASE } from "../shellstate";

export type MenuActions = {
  about(): void;
  settings(page?: string): void;
  checkUpdates(): void;
  newChat(): void;
  quickEntry(): void;
  addFiles(): void;
  addFolder(): void;
  reload(): void;
  togglePanel(id: "terminal" | "files" | "computer"): void;
  pauseToggle(): void;
  openMain(): void;
  approvals(): void;
  activity(): void;
  quit(): void;
  devtools(): void;
};

export type MenuState = {
  lang: Lang;
  phase: DeskPhase;
  pending: number;
  paused: boolean;
  quickKey: string;
  pauseKey: string;
  devtools: boolean;
  panels: ("terminal" | "files" | "computer")[];
  /** Địa chỉ máy chủ khi app không nối tới máy chủ chính thức (null: bản chính thức). */
  testServer: string | null;
};

const PANEL_LABEL = { terminal: "Terminal", files: "Tệp", computer: "Màn hình" } as const;
const PANEL_KEY = { terminal: "CmdOrCtrl+J", files: "CmdOrCtrl+Shift+E", computer: "CmdOrCtrl+Shift+M" } as const;

/** Dòng trạng thái ở đầu menu khay. */
export function phaseLabel(p: DeskPhase, l: Lang): string {
  return t(PHASE[p].label, undefined, l);
}

export function appMenuTemplate(s: MenuState, a: MenuActions): MenuItemConstructorOptions[] {
  const L = (x: string, v?: Record<string, string | number>) => t(x, v, s.lang);
  return [
    {
      label: "Synchro",
      submenu: [
        { label: L("Giới thiệu Synchro"), click: a.about },
        { label: L("Kiểm tra cập nhật…"), click: a.checkUpdates },
        { type: "separator" },
        { label: L("Cài đặt…"), accelerator: "CmdOrCtrl+,", click: () => a.settings() },
        { type: "separator" },
        { label: L("Dịch vụ"), role: "services" },
        { type: "separator" },
        { label: L("Ẩn Synchro"), role: "hide" },
        { label: L("Ẩn các ứng dụng khác"), role: "hideOthers" },
        { label: L("Hiện tất cả"), role: "unhide" },
        { type: "separator" },
        { label: L("Thoát Synchro"), accelerator: "CmdOrCtrl+Q", click: a.quit },
      ],
    },
    {
      label: L("Tệp"),
      submenu: [
        { label: L("Đoạn chat mới"), accelerator: "CmdOrCtrl+N", click: a.newChat },
        { label: L("Nhập nhanh"), accelerator: s.quickKey, registerAccelerator: false, click: a.quickEntry },
        { type: "separator" },
        { label: L("Thêm tệp hoặc ảnh…"), accelerator: "CmdOrCtrl+U", registerAccelerator: false, click: a.addFiles },
        { label: L("Thêm thư mục…"), click: a.addFolder },
        { type: "separator" },
        { label: L("Đóng cửa sổ"), role: "close" },
      ],
    },
    {
      label: L("Sửa"),
      submenu: [
        { label: L("Hoàn tác"), role: "undo" },
        { label: L("Làm lại"), role: "redo" },
        { type: "separator" },
        { label: L("Cắt"), role: "cut" },
        { label: L("Sao chép"), role: "copy" },
        { label: L("Dán"), role: "paste" },
        { label: L("Chọn tất cả"), role: "selectAll" },
      ],
    },
    {
      label: L("Xem"),
      submenu: [
        ...s.panels.map((id): MenuItemConstructorOptions => ({
          label: L(PANEL_LABEL[id]),
          accelerator: PANEL_KEY[id],
          click: () => a.togglePanel(id),
        })),
        ...(s.panels.length ? [{ type: "separator" as const }] : []),
        { label: L("Tải lại"), accelerator: "CmdOrCtrl+R", click: a.reload },
        { label: L("Cỡ thật"), role: "resetZoom" },
        { label: L("Phóng to"), role: "zoomIn" },
        { label: L("Thu nhỏ chữ"), role: "zoomOut" },
        { type: "separator" },
        { label: L("Toàn màn hình"), role: "togglefullscreen" },
        ...(s.devtools ? [{ label: L("Công cụ nhà phát triển"), accelerator: "Alt+CmdOrCtrl+I",
          click: a.devtools }] : []),
      ],
    },
    {
      label: L("Cửa sổ"),
      submenu: [
        { label: L("Thu nhỏ"), role: "minimize" },
        { label: L("Phóng to cửa sổ"), role: "zoom" },
        { type: "separator" },
        { label: "Synchro", click: a.openMain },
        { label: L("Đưa tất cả lên trước"), role: "front" },
      ],
    },
    {
      label: L("Trợ giúp"),
      role: "help",
      submenu: [{ label: L("Hoạt động trên máy này"), click: a.activity }],
    },
  ];
}

/**
 * Chữ cạnh biểu tượng khay: dấu tạm dừng / máy khóa / mất kết nối và số việc chờ duyệt. Cửa sổ không còn thanh tiêu đề
 * nào của app, nên đây là chỗ duy nhất luôn nhìn thấy trạng thái thật mà trang web không vẽ thay được. Đang chạy bình
 * thường thì không có dấu nào (biểu tượng sạch như bản chính thức).
 */
export function trayTitle(s: Pick<MenuState, "phase" | "pending">): string {
  const mark = s.phase === "paused" || s.phase === "locked" ? "\u23F8\uFE0E"
    : s.phase === "offline" || s.phase === "unpaired" ? "!" : "";
  const n = s.pending > 0 ? String(s.pending) : "";
  return [mark, n].filter(Boolean).join(" ");
}

export function trayTemplate(s: MenuState, a: MenuActions): MenuItemConstructorOptions[] {
  const L = (x: string, v?: Record<string, string | number>) => t(x, v, s.lang);
  const dot = s.phase === "online" ? "●" : s.phase === "paused" || s.phase === "locked" ? "◐" : "○";
  return [
    { label: `${dot} ${phaseLabel(s.phase, s.lang)}`, enabled: false },
    ...(s.testServer ? [{ label: L("Máy chủ thử nghiệm: {s}", { s: s.testServer }), enabled: false }] : []),
    { type: "separator" },
    { label: L("Mở Synchro"), click: a.openMain },
    { label: L("Đoạn chat mới"), accelerator: s.quickKey, registerAccelerator: false, click: a.quickEntry },
    { type: "separator" },
    s.paused
      ? { label: L("Tiếp tục Synchro trên máy này"), accelerator: s.pauseKey, registerAccelerator: false,
        click: a.pauseToggle }
      : { label: L("Tạm dừng Synchro trên máy này"), accelerator: s.pauseKey, registerAccelerator: false,
        click: a.pauseToggle },
    { label: L("Việc chờ duyệt ({n})", { n: s.pending }), enabled: s.pending > 0, click: a.approvals },
    { label: L("Hoạt động"), click: a.activity },
    { type: "separator" },
    { label: L("Cài đặt…"), click: () => a.settings() },
    { label: L("Kiểm tra cập nhật…"), click: a.checkUpdates },
    { type: "separator" },
    { label: L("Thoát Synchro"), click: a.quit },
  ];
}
