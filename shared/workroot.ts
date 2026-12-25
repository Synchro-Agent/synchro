// Thư mục làm việc của phiên Synchro Code trong máy của người dùng (container workspace): /home/user/work/s<id>.
// Máy chủ dùng để chạy lệnh trong thư mục phiên; trang dùng để ghi đường dẫn tuyệt đối của tệp agent đã sửa, như chủ
// nhà gốc ghi đường dẫn tệp trên máy người dùng (Prism đọc đường dẫn đó để xem diff ngay trong lượt).
export const WORK = "/home/user/work";

/** URI file:/// của một tệp (đường dẫn tương đối với thư mục phiên) trong máy của người dùng. */
export function workFileUri(sid: number, rel: string): string {
  const parts = rel.replace(/\\/g, "/").split("/").filter((p) => p && p !== ".");
  return "file://" + [WORK, `s${sid}`, ...parts].map((p, i) => (i === 0 ? p : encodeURIComponent(p))).join("/");
}
