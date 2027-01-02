// Bố cục cửa sổ chính, tràn viền: không có thanh tiêu đề, view web bên trái và khay khung bên phải (đổi cỡ được) đều
// bắt đầu từ mép trên (đèn giao thông của macOS nổi trên trang web, trang tự chừa chỗ), tấm duyệt nổi phía trên ô soạn
// tin, lớp phủ (ngoại tuyến, màn hình chào) đè lên vùng web. Hàm thuần, để kiểm thử mọi cỡ cửa sổ mà không cần
// Electron.
import type { DeskPalette } from "../../../shared/desktop/webapi";
import { TOP_ROW } from "../../../shared/desktop/toprow";
import { PANEL_MAX, PANEL_MIN } from "./prefs";

export type Rect = { x: number; y: number; width: number; height: number };
export type LayoutIn = {
  width: number;
  height: number;
  panel: { open: boolean; width: number };
  approval: { open: boolean; height: number };
  /** Trang đang mở là Levitate. */
  levitate?: boolean;
  /** Khung đang nằm trong trang Levitate (đã qua slotRect). */
  slot?: Rect | null;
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
// Ô soạn của Levitate cao hơn: có hàng nơi làm việc và việc chờ duyệt ở dưới.
export const LEVITATE_GAP = 166;

const ZERO: Rect = { x: 0, y: 0, width: 0, height: 0 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Bề rộng khay khung thật sự dùng: trong 320–900 px và luôn chừa cho web ít nhất WEB_MIN. */
export function fitPanel(want: number, winWidth: number): number {
  const room = winWidth - WEB_MIN;
  return Math.round(clamp(Math.min(want, room), Math.min(PANEL_MIN, Math.max(0, room)), PANEL_MAX));
}

/** Khung nhỏ hơn cỡ này thì không dùng được: cất đi. */
export const SLOT_MIN = { width: 280, height: 160 };

/** Chỗ trang xin đặt khung (điểm ảnh của view web) thành chỗ thật trong cửa sổ: làm tròn, cắt cho nằm gọn trong view
 *  web. null khi số hỏng hay chỗ còn lại quá nhỏ. */
export function slotRect(want: unknown, web: Rect): Rect | null {
  const w = want as Partial<Rect> | null;
  const n = [w?.x, w?.y, w?.width, w?.height];
  if (!n.every((v): v is number => typeof v === "number" && Number.isFinite(v))) return null;
  const left = clamp(Math.round(n[0]), 0, web.width);
  const top = clamp(Math.round(n[1]), 0, web.height);
  const right = clamp(Math.round(n[0] + n[2]), 0, web.width);
  const bottom = clamp(Math.round(n[1] + n[3]), 0, web.height);
  if (right - left < SLOT_MIN.width || bottom - top < SLOT_MIN.height) return null;
  return { x: web.x + left, y: web.y + top, width: right - left, height: bottom - top };
}

/** Bảng màu trang Levitate gửi cho khung: đủ năm màu, đúng dạng #rrggbb, không thì bỏ cả bảng. */
export function cleanPalette(v: unknown): DeskPalette | null {
  const p = v as Record<string, unknown> | null;
  const get = (k: string) => (typeof p?.[k] === "string" && /^#[0-9a-f]{6}$/i.test(p[k]) ? p[k] : null);
  const [bg, card, text, border, accent] = ["bg", "card", "text", "border", "accent"].map(get);
  return bg && card && text && border && accent ? { bg, card, text, border, accent } : null;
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
    // Khung nằm trong trang: tấm duyệt đứng giữa phần bên trái nó, nơi có hội thoại và ô soạn.
    const room = i.slot && i.slot.x - web.x >= WEB_MIN ? i.slot.x - web.x : web.width;
    const aw = Math.min(APPROVAL_MAX_W, Math.max(0, room - 32));
    const gap = i.levitate ? LEVITATE_GAP : COMPOSER_GAP;
    const ah = clamp(Math.round(i.approval.height), 0, Math.max(0, web.height - gap - 16));
    approval = {
      x: web.x + Math.round((room - aw) / 2),
      y: Math.max(web.y + 8, web.y + web.height - gap - ah),
      width: aw,
      height: ah,
    };
  }
  return { web, dock, panel, approval, overlay: web, panelWidth: pw };
}

export const EMPTY_RECT = ZERO;
