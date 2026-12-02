// Biểu tượng trên thanh menu: trạng thái kết nối, tạm dừng / tiếp tục, việc chờ duyệt, máy chủ thử nghiệm. App chạy
// nền ở đây khi cửa sổ đóng.
import { Menu, nativeImage, Tray } from "electron";
import { join } from "node:path";
import { trayTemplate, trayTitle, type MenuActions, type MenuState } from "./menu";
import { distDir } from "./views";

export class TrayIcon {
  private tray: Tray | null = null;

  create(): void {
    if (this.tray) return;
    const img = nativeImage.createFromPath(join(distDir(), "assets", "trayTemplate.png"));
    // Ảnh template: macOS tự đổi màu theo thanh menu sáng / tối.
    img.setTemplateImage(true);
    this.tray = new Tray(img);
    this.tray.setToolTip("Synchro");
  }

  update(s: MenuState, a: MenuActions): void {
    if (!this.tray) return;
    this.tray.setContextMenu(Menu.buildFromTemplate(trayTemplate(s, a)));
    // Dấu trạng thái và số việc chờ duyệt cạnh biểu tượng: thấy ngay cả khi cửa sổ đang ẩn.
    this.tray.setTitle(trayTitle(s));
    this.tray.setToolTip(s.testServer ? `Synchro · ${s.testServer}` : "Synchro");
  }

  destroy(): void {
    this.tray?.destroy();
    this.tray = null;
  }
}
