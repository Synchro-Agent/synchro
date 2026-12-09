"use client";
// Tên và biểu tượng của không gian Code: một khóa dịch và một thành phần, đổi tên / logo chỉ cần sửa hai chỗ này (cùng
// public/code-space/mark.svg, biểu tượng thẻ trình duyệt của trang /code).
import { Mark } from "../brand";
import { trc } from "../i18n";

/** Tên hiện của không gian Code (tạm là "Synchro Code"). */
export const codeSpaceName = () => trc("Synchro Code", "codeSpace.name");

export function CodeMark({ size = 20 }: { size?: number }) {
  return <Mark size={size} className="cs-mark" />;
}
