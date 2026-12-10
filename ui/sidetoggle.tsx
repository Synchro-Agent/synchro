// Nút mở lại thanh bên ở thanh trên của trang. Tệp riêng (không ở brand.tsx) để trang nhẹ chỉ cần logo không kéo theo
// bộ icon.
import { Mark } from "./brand";
import * as I from "./icons";

/** Nút mở thanh bên đang đóng, ở đầu thanh trên của trang: chính là logo; rê chuột / tiêu điểm thì thành icon thanh bên,
 *  như logo ở đầu tấm. */
export function SideToggle({ onClick }: { onClick: () => void }) {
  return (
    <button className="side-toggle" onClick={onClick} aria-label="Mở thanh bên">
      <span className="sm-logo"><Mark size={18} /></span><span className="sm-panel"><I.Panel size={18} /></span>
    </button>
  );
}
