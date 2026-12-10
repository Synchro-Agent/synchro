"use client";
// SPDX-License-Identifier: GPL-3.0-only (phần nối của không gian Runo với Obsidian Prism, xem ui/codespace/README.md)
// Tên và biểu tượng của không gian lập trình (Runo): một khóa dịch và một thành phần. Đổi tên hay logo chỉ cần sửa
// CODE_SPACE_NAME (ui/codespace/brand.ts) / hai hình dưới đây, cùng public/code-space/mark.svg (biểu tượng thẻ trình
// duyệt của trang /code).
import { trc } from "../i18n";
import { CODE_SPACE_NAME } from "./brand";
import "./mark.css";

/** Tên hiện của không gian lập trình (tên riêng: giống nhau ở mọi ngôn ngữ, khóa dịch giữ một chỗ để đổi). */
export const codeSpaceName = () => trc(CODE_SPACE_NAME, "codeSpace.name");

// Hai khối phẳng: nửa đĩa trung tính (màu chữ của nơi đặt) và tam giác chạy màu chanh (đậm hơn trên nền sáng để đủ
// tương phản). Dưới 20 px dùng bản vẽ theo lưới 16 px cho nét rõ.
const BIG = { box: "-382 -525 864 1050", n: "M-32 -525A350 350 0 0 0 -32 175Z", a: "M32 -175V525L482 175Z" };
const SMALL = { box: "0 0 16 16", n: "M6 0A5 5 0 0 0 6 10Z", a: "M8 5V15L15 10Z" };

export function CodeMark({ size = 20 }: { size?: number }) {
  const g = size < 20 ? SMALL : BIG;
  const w = g === BIG ? Math.round((size * 864) / 1050) : size;
  return (
    <svg className="runo-mark" viewBox={g.box} width={w} height={size} aria-hidden focusable="false">
      <path className="runo-n" d={g.n} /><path className="runo-a" d={g.a} />
    </svg>
  );
}
