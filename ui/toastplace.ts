// Chỗ của thông báo (.toast, gắn ở <body>): dưới thanh trên và dưới mọi hàng đầu đang mở ở đó — dải nhắc, đầu bảng
// artifact / tệp, hàng địa chỉ của trình duyệt — để không phủ tên, chữ nhắc và các nút.
const heads = new Set<HTMLElement>();
let ro: ResizeObserver | null = null;
const put = () => {
  // Hàng đang ẩn có mép dưới 0. Hàng nằm ở nửa dưới màn hình thì thông báo ở trên vốn không chạm tới.
  const low = [...heads].map((e) => e.getBoundingClientRect().bottom).filter((y) => y > 0 && y < innerHeight / 2);
  const root = document.documentElement.style;
  if (low.length) root.setProperty("--toast-top", `${Math.round(Math.max(...low)) + 8}px`);
  else root.removeProperty("--toast-top");
};
/** ref của một hàng đầu. Hẹp thì hàng xuống hai, ba dòng nên phải đo, không đặt số sẵn. */
export const toastBelow = (el: HTMLElement | null) => {
  if (!el) return;
  if (!heads.size) addEventListener("resize", put);
  heads.add(el);
  (ro ??= new ResizeObserver(put)).observe(el);
  return () => {
    heads.delete(el);
    ro?.unobserve(el);
    if (!heads.size) removeEventListener("resize", put);
    put();
  };
};
