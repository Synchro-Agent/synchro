// Nơi thẻ duyệt hiện ra. Đoạn chat của lời gọi đang mở trong cửa sổ chính: tấm duyệt nổi trên ô soạn tin. Đoạn chat
// khác hay cửa sổ đang ẩn: thông báo macOS + số trên khay và Dock; bấm thông báo (hay mục khay) mở cửa sổ duyệt nhỏ
// luôn ở trên cùng.
// Cả hai đều là trang app://local/approval do cầu nối vẽ (desktop/ui/approval); trang web không trả lời được thẻ (kiểm
// ở ipc.ts).
import { app, BrowserWindow, Notification, screen } from "electron";
import type { Ipc } from "./ipc";
import type { MainWindow } from "./windows";
import { localPrefs, localUrl } from "./views";
import { t } from "../i18n";

export class ApprovalHost {
  private float: BrowserWindow | null = null;
  private pending = 0;
  private lastNote = 0;

  constructor(
    private ipc: Ipc,
    private main: MainWindow,
    private viewChat: () => string | null,
  ) {}

  /** Gọi từ agent (hooks.showApproval). chat null: lời gọi không gắn đoạn chat nào. */
  show(chat: string | null): void {
    const here = this.main.isShowingChat() && (chat === null || chat === this.viewChat());
    if (here) {
      this.main.showApprovalSheet();
      return;
    }
    this.notify();
  }

  private notify(): void {
    // Nhiều lời gọi song song chỉ cần một thông báo; tấm duyệt gộp chúng thành một thẻ.
    if (Date.now() - this.lastNote < 4000 || !Notification.isSupported()) return;
    this.lastNote = Date.now();
    const n = new Notification({
      title: t("Synchro cần bạn duyệt"),
      body: t("Mở để xem việc Synchro muốn làm trên máy này"),
    });
    n.on("click", () => this.openFloating());
    n.show();
  }

  openFloating(): void {
    if (this.float && !this.float.isDestroyed()) {
      this.float.show();
      this.float.focus();
      return;
    }
    const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const w = new BrowserWindow({
      width: 480,
      height: 440,
      x: d.x + d.width - 500,
      y: d.y + 20,
      show: false,
      title: t("Việc chờ duyệt"),
      alwaysOnTop: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      titleBarStyle: "hiddenInset",
      webPreferences: localPrefs(),
    });
    w.setAlwaysOnTop(true, "floating");
    this.ipc.register(w.webContents, "approval");
    w.webContents.on("will-navigate", (e) => e.preventDefault());
    w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    w.once("ready-to-show", () => w.show());
    w.on("closed", () => {
      this.float = null;
    });
    w.loadURL(localUrl("approval/index.html?float=1"))
      .catch((e: unknown) => console.error("[approval] tải trang lỗi:", e));
    this.float = w;
  }

  /** Số việc chờ duyệt từ agent: cập nhật Dock, đóng tấm duyệt và cửa sổ nổi khi không còn gì. */
  setPending(n: number): void {
    this.pending = n;
    app.dock?.setBadge(n > 0 ? String(n) : "");
    if (n > 0) return;
    this.main.hideApprovalSheet();
    if (this.float && !this.float.isDestroyed()) this.float.close();
  }

  count(): number {
    return this.pending;
  }
}
