"use client";

import { initials, useApp } from "./store";

// `src` truyền vào khi hiển thị người khác (vd. danh sách quản trị). Không truyền thì là ảnh của chính mình, luôn lấy
// từ tài khoản: bản sao riêng trong trình duyệt từng làm máy đã tải ảnh lên giữ mãi ảnh cũ dù ảnh đã đổi ở máy khác.
// Chữ cái đầu cỡ 12px (U14: không chữ nào dưới 12px); hai chữ "TN" vẫn gọn trong vòng 24px.
export function Avatar({ name, size = 24, font = 12, src }: { name: string; size?: number; font?: number; src?: string | null }) {
  const me = useApp().me;
  const img = src !== undefined ? src : me?.avatar || "";
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: font }}>
      {img ? <img src={img} alt="" draggable={false} /> : initials(name)}
    </span>
  );
}
