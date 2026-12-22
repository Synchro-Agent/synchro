// Nơi một đoạn chat (hay một mã ghép nối) bắt đầu: trang web hay Synchro Desktop. Tiện ích Chrome giữ hai kết nối riêng
// theo hai nơi này. Đây chỉ là nhãn để chọn kết nối trong cùng một tài khoản, không cấp thêm quyền gì.
export type Surface = "web" | "desktop";
/** Làn điều khiển trong tiện ích: đoạn chat ở web, ở desktop, và Autopilot (task) mỗi bên một tab, một nút Dừng. */
export type Lane = Surface | "task";
export const SURFACES: readonly Surface[] = ["web", "desktop"];
export const isSurface = (v: unknown): v is Surface => v === "web" || v === "desktop";
export const isLane = (v: unknown): v is Lane => isSurface(v) || v === "task";
export const otherSurface = (s: Surface): Surface => (s === "web" ? "desktop" : "web");
/** Cột surface trống là web: dòng có từ trước khi có hai kết nối, và dòng do bản cũ ghi lúc deploy xanh/lam. */
export const asSurface = (v: unknown): Surface => (v === "desktop" ? "desktop" : "web");
