// SPDX-License-Identifier: GPL-3.0-only
// Bộ cài upstream tắt linh vật, quầng sáng và gợn sóng trang chủ ở bản cài mới, nên người mở Levitate lần đầu chỉ thấy
// một trang trống. Levitate mở sẵn các hiệu ứng đó; mọi khóa đều có công tắc trong Dock và Cài đặt của Prism. Hai mục
// còn ẩn trong Dock (ảnh nền, AI) giữ như bản cài mới: chúng cần người dùng chọn ảnh hoặc nhập khóa.
export const START_LOOK = {
  homeGlow: true, homeRipple: true, mascot: "quad-minis", cornerStyle: "soft", darkAura: "balanced",
  hiddenDockTabs: "wallpaper,ai", features: { mascot: true },
};
