// Mở cùng máy (Cài đặt → Chung). macOS 13+ bỏ openAsHidden: mở lúc đăng nhập thì app tự chạy nền ở khay, không hiện cửa
// sổ.
import { app } from "electron";

export function setOpenAtLogin(on: boolean): void {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: on });
}

export function openedAtLogin(): boolean {
  try {
    return app.getLoginItemSettings().wasOpenedAtLogin === true;
  } catch (e) {
    console.warn("[autolaunch] không đọc được trạng thái mở cùng máy:", e);
    return false;
  }
}
