// Chuyển động trang trí của khung app, tải lười lúc rảnh (ui/homehooks.ts), không vào gói JS tải đầu: vệt chọn trượt
// (glide.ts) và ánh sáng theo con trỏ trên viền ô soạn tin. Thiếu tệp này app vẫn chạy đủ, chỉ bớt hiệu ứng.
import { installGlide } from "./glide";

// Ô soạn tin ở trang chủ và ở đoạn chat; ánh sáng vẽ ở .sy-rim::after của ô (synchro-ds.css).
const BOX = ".hero .composer,.dock .composer";

// Ánh sáng theo con trỏ: một đốm sáng chỉ vẽ trong viền 1px của ô soạn tin, đi theo chuột. Là một phần của trạng thái
// "ô đang được chọn", không phải hiệu ứng rê chuột: ô không được chọn thì không ghi gì. Chỉ với chuột / bút (màn cảm
// ứng không có con trỏ để theo). Ghi toạ độ lên chính .sy-rim, mỗi khung hình nhiều nhất một lần, nên chỉ phần tử nhỏ
// đó tính lại kiểu chứ không phải cả ô soạn tin.
function installPointerLight(): () => void {
  if (!matchMedia("(hover: hover) and (pointer: fine)").matches) return () => {};
  let rim: HTMLElement | null = null, raf = 0, x = 0, y = 0;
  const off = () => { rim?.style.setProperty("--pl", "0"); rim = null; };
  const paint = () => {
    raf = 0;
    if (!rim) return;
    const r = rim.getBoundingClientRect();
    rim.style.setProperty("--mx", `${Math.round(x - r.left)}px`);
    rim.style.setProperty("--my", `${Math.round(y - r.top)}px`);
    rim.style.setProperty("--pl", "1");
  };
  const move = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    const t = e.target as Element | null;
    // Menu mở ra từ trong ô (chọn model, +) đè lên ô: con trỏ ở trong menu không phải ở trên ô.
    const box = t?.closest?.(".menu") ? null : t?.closest?.(BOX);
    const next = box?.matches(":focus-within") ? box.querySelector<HTMLElement>(":scope>.sy-rim") : null;
    if (next !== rim) off();
    if (!next) return;
    rim = next; x = e.clientX; y = e.clientY;
    if (!raf) raf = requestAnimationFrame(paint);
  };
  const root = document.documentElement;
  document.addEventListener("pointermove", move, { passive: true });
  root.addEventListener("pointerleave", off);
  return () => {
    cancelAnimationFrame(raf);
    off();
    document.removeEventListener("pointermove", move);
    root.removeEventListener("pointerleave", off);
  };
}

/** Bắt đầu mọi hiệu ứng; trả về hàm dừng. */
export function installMotion(): () => void {
  const stops = [installGlide(), installPointerLight()];
  return () => stops.forEach((s) => s());
}
