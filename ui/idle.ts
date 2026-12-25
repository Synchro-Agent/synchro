// Tải trước lúc trang đã rảnh: phần không nằm trong gói JS tải đầu nhưng nên có sẵn khi người dùng dùng tới.
/** Chạy f khi trình duyệt rảnh, muộn nhất sau late ms. Safari chưa có requestIdleCallback: đợi 1,5 giây. */
export function whenIdle(f: () => unknown, late = 4000) {
  if (typeof requestIdleCallback === "function") requestIdleCallback(() => void f(), { timeout: late });
  else setTimeout(f, 1500);
}
