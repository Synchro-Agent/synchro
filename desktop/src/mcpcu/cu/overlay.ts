// Viền mỏng và nhãn "Synchro đang điều khiển máy · ⌃⌘Esc để dừng" trên mọi màn hình trong lúc computer use chạy.
// Cửa sổ xuyên chuột (không chặn thao tác của người dùng hay của Synchro), luôn trên cùng, không lọt vào ảnh chụp
// (content protection). Helper được báo id cửa sổ để bỏ qua khi tìm app dưới một điểm.
import { BrowserWindow, screen } from "electron";
import { LOCAL_PARTITION } from "../../main/localproto";

export class Overlay {
  private wins: BrowserWindow[] = [];

  constructor(
    private readonly url: (lang: "vi" | "en") => string,
    private readonly lang: () => "vi" | "en",
    private readonly log: (m: string) => void,
  ) {}

  show(): void {
    if (this.wins.length) return;
    for (const d of screen.getAllDisplays()) {
      const w = new BrowserWindow({
        x: d.bounds.x,
        y: d.bounds.y,
        width: d.bounds.width,
        height: d.bounds.height,
        frame: false,
        transparent: true,
        hasShadow: false,
        focusable: false,
        resizable: false,
        movable: false,
        skipTaskbar: true,
        show: false,
        enableLargerThanScreen: true,
        // Trang app://local chỉ được phục vụ trong phân vùng cục bộ; viền chỉ để nhìn, không cần preload.
        webPreferences: { partition: LOCAL_PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false },
      });
      w.setIgnoreMouseEvents(true);
      w.setAlwaysOnTop(true, "screen-saver");
      w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      w.setContentProtection(true);
      w.loadURL(this.url(this.lang())).catch((e: Error) => this.log(`viền điều khiển không tải được: ${e.message}`));
      w.once("ready-to-show", () => w.showInactive());
      this.wins.push(w);
    }
  }

  hide(): void {
    for (const w of this.wins) if (!w.isDestroyed()) w.destroy();
    this.wins = [];
  }

  /** Số hiệu cửa sổ của macOS (CGWindowID) của các viền đang hiện. */
  windowIds(): number[] {
    const ids: number[] = [];
    for (const w of this.wins) {
      if (w.isDestroyed()) continue;
      const m = /^window:(\d+):/.exec(w.getMediaSourceId());
      if (m) ids.push(Number(m[1]));
    }
    return ids;
  }
}
