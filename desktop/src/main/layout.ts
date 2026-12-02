// Bố cục cửa sổ chính, tràn viền: không có thanh tiêu đề, view web bên trái và khay khung bên phải (đổi cỡ được) đều
// bắt đầu từ mép trên (đèn giao thông của macOS nổi trên trang web, trang tự chừa chỗ), tấm duyệt nổi phía trên ô soạn
// tin, lớp phủ (ngoại tuyến, màn hình chào) đè lên vùng web. Hàm thuần, để kiểm thử mọi cỡ cửa sổ mà không cần
// Electron.
import { TOP_ROW } from "../../../shared/desktop/toprow";
import { PANEL_MAX, PANEL_MIN } from "./prefs";

export type Rect = { x: number; y: number; width: number; height: number };
export type LayoutIn = {
  width: number;
  height: number;
  panel: { open: boolean; width: number };
  approval: { open: boolean; height: number };
};
export type LayoutOut = {
  web: Rect;
  dock: Rect | null;
  panel: Rect | null;
  approval: Rect | null;
  overlay: Rect;
  panelWidth: number;
};

// Đầu khay khung là phần của hàng trên cùng (cùng cao, cùng đường tâm với thanh trên của trang).
export const DOCK_HEAD = TOP_ROW;
export const DOCK_GRIP = 6;
export const WEB_MIN = 420;
export const APPROVAL_MAX_W = 720;
// Khoảng chừa cho ô soạn tin của web ở đáy: tấm duyệt nằm ngay trên ô soạn, không che chữ đang gõ.
export const COMPOSER_GAP = 116;

const ZERO: Rect = { x: 0, y: 0, width: 0, height: 0 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Bề rộng khay khung thật sự dùng: trong 320–900 px và luôn chừa cho web ít nhất WEB_MIN. */
export function fitPanel(want: number, winWidth: number): number {
  const room = winWidth - WEB_MIN;
  return Math.round(clamp(Math.min(want, room), Math.min(PANEL_MIN, Math.max(0, room)), PANEL_MAX));
}

export function computeLayout(i: LayoutIn): LayoutOut {
  const w = Math.max(0, Math.round(i.width));
  const h = Math.max(0, Math.round(i.height));
  const pw = i.panel.open ? fitPanel(i.panel.width, w) : 0;
  const web: Rect = { x: 0, y: 0, width: w - pw, height: h };
  const dock = pw > 0 ? { x: w - pw, y: 0, width: pw, height: h } : null;
  const panel = dock
    ? {
      x: dock.x + DOCK_GRIP,
      y: dock.y + DOCK_HEAD,
      width: Math.max(0, dock.width - DOCK_GRIP),
      height: Math.max(0, dock.height - DOCK_HEAD),
    }
    : null;
  let approval: Rect | null = null;
  if (i.approval.open && web.width > 0) {
    const aw = Math.min(APPROVAL_MAX_W, Math.max(0, web.width - 32));
    const ah = clamp(Math.round(i.approval.height), 0, Math.max(0, web.height - COMPOSER_GAP - 16));
    approval = {
      x: web.x + Math.round((web.width - aw) / 2),
      y: Math.max(web.y + 8, web.y + web.height - COMPOSER_GAP - ah),
      width: aw,
      height: ah,
    };
  }
  return { web, dock, panel, approval, overlay: web, panelWidth: pw };
}

export const EMPTY_RECT = ZERO;
