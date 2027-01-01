// Thẻ của đoạn chat do Autopilot tạo, và tên của nó: "Tên việc · [HH:MM ]dd/mm" (server/autopilot.ts chatTitle).
export const AUTOPILOT_TAG = "Autopilot";
/** Tách ngày giờ ở cuối tên để danh sách hiện riêng bên phải: tên dài bị cắt thì vẫn thấy kết quả của ngày nào. */
export function splitResult(title: string): { name: string; at: string } | null {
  const m = /^(.+) · ((?:\d{2}:\d{2} )?\d{2}\/\d{2})$/.exec(title);
  return m && { name: m[1], at: m[2] };
}
