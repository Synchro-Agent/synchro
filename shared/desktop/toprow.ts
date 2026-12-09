// Hình học hàng trên cùng của cửa sổ Synchro Desktop (cửa sổ tràn viền, không có thanh tiêu đề). Một nguồn cho tiến
// trình chính (vị trí đèn giao thông, đầu khay khung) và bài kiểm căn hàng; CSS của trang (ui/styles/desktop.css,
// --top-row, --nav-x) và của khay khung (desktop/ui/dock/style.css) dùng đúng các số này.

/** Chiều cao hàng trên cùng: đèn giao thông, Lùi / Tới, thanh trên của trang, thanh công cụ khung cùng đường tâm. */
export const TOP_ROW = 52;

/**
 * Nút đèn giao thông của macOS đo trên máy thật (khung NSButton): 14 × 14px, ba nút cách nhau 23px (cả nhóm rộng 60px).
 * trafficLightPosition đặt góc trái trên của nút đầu tiên.
 */
export const LIGHT_SIZE = 14;
export const LIGHT_PITCH = 23;
export const LIGHTS_W = LIGHT_SIZE + 2 * LIGHT_PITCH;

/** Lề trái của đèn = lề phải của nút cuối hàng (thanh trên của trang có đệm 16px). */
export const ROW_INSET = 16;

/** Tâm đèn trùng tâm hàng (y = 26). */
export const LIGHTS = { x: ROW_INSET, y: TOP_ROW / 2 - LIGHT_SIZE / 2 };

/** Lùi / Tới bắt đầu sau nhóm đèn, cách mép phải nhóm đúng lề trái của đèn (76 + 16 = 92). */
export const NAV_X = LIGHTS.x + LIGHTS_W + ROW_INSET;

/** Ô chữ nhật của cả nhóm đèn (để kiểm không gì của trang nằm dưới chúng). */
export function lightsRect(): { x: number; y: number; width: number; height: number } {
  return { x: LIGHTS.x, y: LIGHTS.y, width: LIGHTS_W, height: LIGHT_SIZE };
}
