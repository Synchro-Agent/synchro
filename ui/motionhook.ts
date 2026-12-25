// Cầu nối nhỏ giữa Home (gói JS tải đầu) và ui/motion.ts (tải lười lúc rảnh): Home đổi không gian / giao diện qua
// đây. Khi motion.ts chưa nạp (vài giây đầu, hay trình duyệt không có View Transitions) thì hàm không có và Home đổi
// ngay như trước.
export type MotionSwap = (kind: "space" | "theme", update: () => void) => void;
export const motionHook: {
  /** Chuyển cảnh: chụp trang cũ, chạy update, rồi chuyển sang trang mới. */
  swap?: MotionSwap;
  /** Home báo trang mới đã vẽ xong (layout effect khi view đổi). */
  ready?: () => void;
} = {};
