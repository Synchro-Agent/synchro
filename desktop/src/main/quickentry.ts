// Cửa sổ nhập nhanh (⌥Space): không viền, nền mờ của macOS, nổi trên mọi app. Gửi thì đưa cửa sổ chính lên và chuyển
// nội dung cho view web qua desk:onCompose; nội dung không bao giờ đi qua URL.
import { BrowserWindow, screen } from "electron";
import type { ComposeRequest } from "../../../shared/desktop/webapi";
import type { Ipc } from "./ipc";
import { localPrefs, localUrl } from "./views";

export const QUICK_W = 680;
const QUICK_MIN_H = 64;
const QUICK_MAX_H = 420;

export class QuickEntry {
  private win: BrowserWindow | null = null;
  // Đang mở hộp chọn thư mục từ cửa sổ này: mất tiêu điểm lúc đó không phải người dùng bấm ra ngoài.
  picking = false;

  constructor(private ipc: Ipc) {}

  private ensure(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const win = new BrowserWindow({
      width: QUICK_W,
      height: 120,
      show: false,
      frame: false,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      transparent: true,
      hasShadow: true,
      vibrancy: "popover",
      visualEffectState: "active",
      roundedCorners: true,
      webPreferences: localPrefs(),
    });
    win.setAlwaysOnTop(true, "floating");
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    this.ipc.register(win.webContents, "quickentry");
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.on("blur", () => {
      // Bấm ra ngoài là đóng, như Spotlight; đang mở hộp chọn thư mục (cửa sổ con) thì không tính.
      if (!win.webContents.isDevToolsOpened() && !this.picking) win.hide();
    });
    win.loadURL(localUrl("quickentry/index.html")).catch((e: unknown) => console.error("[quick] tải trang lỗi:", e));
    this.win = win;
    return win;
  }

  // Chữ điền sẵn (synchro://new?text=…): trang nhập nhanh có thể chưa tải xong lúc mở, nên trang tự lấy qua
  // shell:quick.open.
  private prefill: string | null = null;

  takePrefill(): string | null {
    const p = this.prefill;
    this.prefill = null;
    return p;
  }

  /** Mở ở màn hình có con trỏ chuột, một phần tư từ trên xuống (chỗ mắt đang nhìn). */
  show(prefill?: string): void {
    if (prefill !== undefined) this.prefill = prefill.slice(0, 500);
    const win = this.ensure();
    const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const [, h] = win.getSize();
    win.setBounds({ x: d.x + Math.round((d.width - QUICK_W) / 2), y: d.y + Math.round(d.height / 4), width: QUICK_W,
      height: h });
    win.show();
    win.focus();
    win.webContents.send("quick:open", null);
  }

  toggle(): void {
    if (this.win?.isVisible()) this.hide();
    else this.show();
  }

  hide(): void {
    this.win?.hide();
  }

  window(): BrowserWindow | null {
    return this.win;
  }

  setHeight(h: number): void {
    const win = this.win;
    if (!win) return;
    const [w] = win.getSize();
    win.setSize(w, Math.max(QUICK_MIN_H, Math.min(QUICK_MAX_H, Math.round(h))));
  }
}

/** Kiểm nội dung gửi từ cửa sổ nhập nhanh trước khi chuyển cho web. */
export function validCompose(c: unknown): c is ComposeRequest {
  if (typeof c !== "object" || c === null) return false;
  const x = c as Record<string, unknown>;
  return typeof x.text === "string" && x.text.length <= 100_000 && Array.isArray(x.files) && x.files.length <= 20
    && typeof x.send === "boolean" && (x.folder === null || typeof x.folder === "object");
}
