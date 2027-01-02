// Cửa sổ chính: BaseWindow tràn viền với các WebContentsView: web, khay khung (cục bộ) cùng nội dung từng khung,
// tấm duyệt (cục bộ, nổi trên web) và lớp phủ (ngoại tuyến, màn hình chào). Không có thanh tiêu đề: đèn giao thông
// của macOS nổi trên trang, trang Synchro tự chừa chỗ cho chúng và tự khai vùng kéo cửa sổ. Đóng cửa sổ chỉ ẩn: app
// vẫn chạy nền như chuẩn macOS.
import { BaseWindow, nativeTheme, screen, type WebContentsView } from "electron";
import { LIGHTS } from "../../../shared/desktop/toprow";
import type { PanelId } from "../../../shared/desktop/webapi";
import { pageOf } from "../chatkeys";
import type { Ipc } from "./ipc";
import { computeLayout, type Rect, slotRect } from "./layout";
import type { PanelRegistry } from "./panels";
import type { PrefStore } from "./prefs";
import { makeLocalView, makeWebView } from "./views";

export type Step = "welcome" | "fullaccess" | null;
export type Overlay = "offline" | Exclude<Step, null> | null;
/** Chờ trang Levitate đặt khung chừng này rồi mới mở nó ở cột riêng. */
const SLOT_WAIT_MS = 1500;
const BG = { light: "#FFFFFF", dark: "#121212" };

export class MainWindow {
  win: BaseWindow | null = null;
  web: WebContentsView | null = null;
  private dock: WebContentsView | null = null;
  private approval: WebContentsView | null = null;
  private overlayView: WebContentsView | null = null;
  private overlayKind: Overlay = null;
  // Lớp phủ: ngoại tuyến luôn đè lên bước chào; có mạng lại thì bước chào (nếu còn) hiện lại.
  private offline = false;
  private step: Step = null;
  private panelViews = new Map<PanelId, WebContentsView>();
  // View của nhóm đặt trên trang của khung (trang web đang xem trước), rect tính trong khung.
  private guests = new Map<PanelId, { view: WebContentsView; rect: Rect }>();
  private openPanel: PanelId | null = null;
  // Khung nằm trong trang Levitate, ở chỗ trang chỉ ra (want: điểm ảnh của view web). Trang nhận khung kiểu này thì khung
  // app xin mở cũng đi qua trang (slotPage), không bật cột riêng.
  private slot: { panel: PanelId; want: unknown } | null = null;
  private slotPage = false;
  // Khung đang chiếm cả cửa sổ (xem trang toàn màn hình). Khung bị cất thì thôi.
  private filled: PanelId | null = null;
  private slotArgs = new Map<PanelId, unknown>();
  private approvalOpen = false;
  private approvalH = 300;
  private webLoaded = false;
  private full = false;
  quitting = false;
  private saveT: NodeJS.Timeout | null = null;
  private subs = new Set<() => void>();

  constructor(
    private ipc: Ipc,
    private prefs: PrefStore,
    private panels: PanelRegistry,
    private origin: string,
    private webHooks: { onAway(url: string): void; onLink(url: string): void },
  ) {}

  /** Báo cho shell khi khung mở hay đóng, khi vào hay ra toàn màn hình (khay khung, trang web, menu). */
  onChange(f: () => void): () => void {
    this.subs.add(f);
    return () => this.subs.delete(f);
  }

  private changed(): void {
    for (const f of this.subs) f();
  }

  private initialBounds(): Electron.Rectangle {
    const saved = this.prefs.get().window;
    const area = screen.getPrimaryDisplay().workArea;
    const width = Math.min(saved?.width ?? 1280, area.width);
    const height = Math.min(saved?.height ?? 820, area.height);
    const onScreen = saved?.x !== undefined && saved.y !== undefined
      && screen.getAllDisplays().some((d) => {
        const b = d.workArea;
        const x = saved.x!;
        const y = saved.y!;
        return x >= b.x - 40 && y >= b.y - 10 && x < b.x + b.width - 80 && y < b.y + b.height - 60;
      });
    return onScreen
      ? { x: saved!.x!, y: saved!.y!, width, height }
      : { x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2), width,
        height };
  }

  create(): BaseWindow {
    if (this.win && !this.win.isDestroyed()) return this.win;
    const win = new BaseWindow({
      ...this.initialBounds(),
      minWidth: 760,
      minHeight: 520,
      show: false,
      title: "Synchro",
      titleBarStyle: "hidden",
      // Đèn giao thông nằm giữa hàng trên cùng của trang (shared/desktop/toprow.ts), thẳng trên cột thanh điều hướng.
      trafficLightPosition: LIGHTS,
      backgroundColor: nativeTheme.shouldUseDarkColors ? BG.dark : BG.light,
    });
    this.win = win;
    this.web = makeWebView(this.ipc, this.origin, this.webHooks);
    this.dock = makeLocalView(this.ipc, "dock", "dock/index.html");
    win.contentView.addChildView(this.web);
    win.contentView.addChildView(this.dock);
    this.dock.setVisible(false);
    this.wireWeb(this.web);
    win.on("resize", () => {
      this.relayout();
      this.saveBounds();
    });
    win.on("move", () => this.saveBounds());
    // Toàn màn hình: macOS ẩn đèn giao thông, trang bỏ khoảng chừa cho chúng.
    const fs = (on: boolean) => () => {
      this.full = on;
      this.changed();
    };
    win.on("enter-full-screen", fs(true));
    win.on("leave-full-screen", fs(false));
    win.on("close", (e) => {
      // Đóng cửa sổ chỉ ẩn (app chạy nền ở khay); thoát thật bằng ⌘Q hay mục Thoát.
      if (!this.quitting) {
        e.preventDefault();
        win.hide();
      }
    });
    win.on("closed", () => {
      this.win = null;
      this.web = this.dock = this.approval = this.overlayView = null;
      this.full = false;
      this.panelViews.clear();
      this.guests.clear();
      this.slot = null;
      this.slotPage = false;
    });
    nativeTheme.on("updated", () => {
      if (!win.isDestroyed()) win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? BG.dark : BG.light);
    });
    this.relayout();
    this.web.webContents.loadURL(this.origin + "/").catch((e: unknown) => console.warn("[window] tải trang web lỗi:",
      e));
    return win;
  }

  private wireWeb(v: WebContentsView): void {
    const wc = v.webContents;
    // Lần tải hỏng gần nhất của khung chính. Trang lỗi của Chromium cũng phát did-finish-load (và getURL() vẫn là địa
    // chỉ gốc), nên chỉ coi là có mạng lại khi một lần tải mới bắt đầu và xong mà không hỏng.
    let failed = false;
    wc.on("did-start-navigation", (d) => {
      if (d.isMainFrame && !d.isSameDocument && !d.url.startsWith("chrome-error:")) failed = false;
      // Trang khác, hay tải lại: chỗ đặt khung của trang cũ không còn.
      if (d.isMainFrame && !d.isSameDocument) this.setSlotPage(false);
    });
    wc.on("did-fail-load", (_e, code, desc, url, isMain) => {
      // -3 (ABORTED): điều hướng bị chính app hủy (liên kết ngoài, chuyển trang), không phải mất mạng.
      if (!isMain || code === -3) return;
      console.warn(`[window] không tải được ${url}: ${code} ${desc}`);
      failed = true;
      this.webLoaded = false;
      this.setOffline(true);
    });
    wc.on("did-finish-load", () => {
      if (failed) return;
      this.webLoaded = true;
      this.setOffline(false);
    });
    wc.on("render-process-gone", (_e, d) => {
      console.error("[window] trang web dừng:", d.reason);
      this.setSlotPage(false);
      if (d.reason !== "clean-exit") this.setOffline(true);
    });
  }

  show(): void {
    const win = this.create();
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }

  isShowingChat(): boolean {
    return !!this.win && !this.win.isDestroyed() && this.win.isVisible() && !this.win.isMinimized();
  }

  reloadWeb(): void {
    if (!this.web) return;
    this.web.webContents.loadURL(this.origin + "/").catch((e: unknown) => console.warn("[window] tải lại lỗi:", e));
  }

  /** Mở một đoạn chat hay phiên Levitate trong view web (liên kết sâu, thông báo). id đã được kiểm ở nơi gọi. */
  openChat(id: string): void {
    this.show();
    const url = this.origin + pageOf(id);
    this.web?.webContents.loadURL(url).catch((e: unknown) => console.warn("[window] mở đoạn chat lỗi:", e));
  }

  /**
   * Mở Cài đặt của trang Synchro ở mục cần (hash #s=…). Cùng trang thì chỉ đổi phần sau dấu #, không tải lại trang;
   * lớp phủ chào mừng (nếu có) được gỡ để thấy trang.
   */
  openSettings(hash: string): void {
    this.show();
    if (this.step === "welcome") this.setStep(null);
    const wc = this.web?.webContents;
    if (!wc) return;
    let base = `${this.origin}/`;
    try {
      const cur = new URL(wc.getURL());
      if (cur.origin === this.origin) base = cur.origin + cur.pathname + cur.search;
    } catch (e) {
      console.warn("[window] địa chỉ view web chưa đọc được, mở trang chủ:", (e as Error).message);
    }
    wc.loadURL(base + hash).catch((e: unknown) => console.warn("[window] mở Cài đặt lỗi:", e));
  }

  setOffline(on: boolean): void {
    this.offline = on;
    this.syncOverlay();
  }

  setStep(step: Step): void {
    this.step = step;
    this.syncOverlay();
  }

  private syncOverlay(): void {
    const kind: Overlay = this.offline ? "offline" : this.step;
    if (kind === this.overlayKind) return;
    const win = this.win;
    if (this.overlayView) {
      win?.contentView.removeChildView(this.overlayView);
      this.overlayView.webContents.close();
      this.overlayView = null;
    }
    this.overlayKind = kind;
    if (kind && win) {
      // Thẻ Toàn quyền nổi trên trang đang mở; hai lớp kia phủ kín.
      const card = kind === "fullaccess";
      this.overlayView = makeLocalView(this.ipc, kind, `${kind}/index.html`, card);
      win.contentView.addChildView(this.overlayView);
      if (card) this.overlayView.webContents.focus();
      // Tấm duyệt luôn ở trên lớp phủ (việc chờ duyệt vẫn trả lời được khi mất mạng).
      this.raiseFloating();
    }
    this.relayout();
    this.changed();
  }

  currentStep(): Step {
    return this.step;
  }

  overlay(): Overlay {
    return this.overlayKind;
  }

  loaded(): boolean {
    return this.webLoaded;
  }

  panelOpen(): PanelId | null {
    return this.openPanel;
  }

  /** Khung người dùng đang thấy: ở cột riêng, hay nằm trong trang Levitate. */
  panelShown(): PanelId | null {
    return this.openPanel ?? this.slot?.panel ?? null;
  }

  /** Cửa sổ đang toàn màn hình (không có đèn giao thông): trang không cần chừa chỗ ở góc trái trên. */
  fullscreen(): boolean {
    return this.full;
  }

  /** View của một khung, tạo ở lần mở đầu; nội dung khung sống suốt phiên (terminal, phiên đang chạy không mất khi đóng
   *  khung). arg: việc giao cho khung, gửi khi trang của nó đã nghe được. */
  private panelView(id: PanelId, arg?: unknown): WebContentsView | null {
    const spec = this.panels.get(id);
    const win = this.create();
    if (!spec) return null;
    let v = this.panelViews.get(id);
    const fresh = !v;
    if (!v) {
      const page = spec.url.replace(/^app:\/\/local\//, "");
      v = makeLocalView(this.ipc, page.replace(/\/[^/]*\.html$/, "").replace(/\/$/, ""), page);
      this.panelViews.set(id, v);
      v.setVisible(false);
      win.contentView.addChildView(v);
    }
    if (arg !== undefined) {
      const wc = v.webContents;
      if (fresh) wc.once("did-finish-load", () => wc.send("panel:arg", arg));
      else wc.send("panel:arg", arg);
    }
    return v;
  }

  /** Mở một khung ở cột riêng. Đang ở Levitate thì nhờ trang mở nó trong khung bên phải của trang; trang không làm trong
   *  giây lát (bị treo) thì vẫn mở ở cột riêng, người dùng không bấm vào khoảng không. */
  showPanel(id: PanelId, arg?: unknown): boolean {
    if (!this.panels.get(id)) return false;
    if (this.slotPage && this.openPanel !== id) {
      this.create();
      if (this.slot?.panel === id) {
        this.panelView(id, arg);
        return true;
      }
      this.slotArgs.set(id, arg);
      this.ipc.send("web", "desk:onSlotOpen", id);
      setTimeout(() => {
        if (this.slotPage && this.slot?.panel !== id && this.slotArgs.delete(id)) this.dockPanel(id, arg);
      }, SLOT_WAIT_MS);
      return true;
    }
    return this.dockPanel(id, arg);
  }

  private dockPanel(id: PanelId, arg?: unknown): boolean {
    if (!this.panelView(id, arg)) return false;
    this.openPanel = id;
    this.dock?.setVisible(true);
    this.raiseFloating();
    this.relayout();
    this.changed();
    return true;
  }

  /** Trang Levitate đang mở nhận được khung nằm trong nó hay không. Thôi nhận thì khung trong trang cất đi. */
  setSlotPage(on: boolean): void {
    if (on === this.slotPage) return;
    this.slotPage = on;
    this.slotArgs.clear();
    if (!on) this.setSlot(null);
  }

  /** Đặt khung của app vào chỗ trang chỉ ra; null thì cất. Trang chỉ đưa hình chữ nhật, không nhận lại gì. */
  setSlot(s: { panel: PanelId; want: unknown } | null): void {
    if (!s) {
      if (!this.slot) return;
      this.slot = null;
      this.relayout();
      this.changed();
      return;
    }
    if (!this.slotPage) return;
    const same = this.slot?.panel === s.panel;
    if (!same && !this.panelView(s.panel, this.slotArgs.get(s.panel))) return;
    this.slotArgs.delete(s.panel);
    this.slot = s;
    if (!same) this.raiseFloating();
    this.relayout();
    if (!same) this.changed();
  }

  hidePanel(id?: PanelId): void {
    if (id && this.openPanel !== id) return;
    this.openPanel = null;
    this.dock?.setVisible(false);
    this.relayout();
    this.changed();
  }

  guest(id: PanelId, view: WebContentsView | null, rect: Rect | null, gone = false): void {
    const win = this.create();
    const old = this.guests.get(id);
    if (gone && view) {
      if (old?.view === view) this.guests.delete(id);
      win.contentView.removeChildView(view);
      return;
    }
    if (view && !win.contentView.children.includes(view)) {
      win.contentView.addChildView(view);
      view.setVisible(false);
    }
    // Chỉ gắn vào cửa sổ, chưa hiện: trang phải nằm trong một cửa sổ mới được vẽ.
    if (view && !rect) return;
    if (old && old.view !== view) old.view.setVisible(false);
    if (!view || !rect) {
      this.guests.delete(id);
      return;
    }
    this.guests.set(id, { view, rect });
    if (old?.view !== view) this.raiseFloating();
    this.relayout();
  }

  fillPanel(id: PanelId, on: boolean): void {
    this.filled = on ? id : null;
    const v = this.panelViews.get(id);
    if (on && v) {
      this.create().contentView.addChildView(v);
      this.raiseFloating();
    }
    this.relayout();
  }

  resizePanel(width: number): void {
    const id = this.openPanel;
    if (id && this.panels.get(id)?.width)
      this.prefs.set({ panelWidths: { ...this.prefs.get().panelWidths, [id]: width } });
    else this.prefs.set({ panelWidth: width });
    this.relayout();
  }

  panelWidth(): number {
    const { panelWidth, panelWidths } = this.prefs.get();
    const own = this.openPanel && this.panels.get(this.openPanel)?.width;
    return own ? panelWidths[this.openPanel!] ?? Math.max(own, panelWidth) : panelWidth;
  }

  /** Tấm duyệt trong cửa sổ chính; trang của cầu nối (desktop/ui/approval), nền trong suốt để thẻ nổi trên web. */
  showApprovalSheet(): void {
    const win = this.create();
    if (!this.approval) {
      this.approval = makeLocalView(this.ipc, "approval", "approval/index.html", true);
      win.contentView.addChildView(this.approval);
    }
    this.approvalOpen = true;
    this.approval.setVisible(true);
    this.raiseFloating();
    this.relayout();
  }

  hideApprovalSheet(): void {
    this.approvalOpen = false;
    this.approval?.setVisible(false);
    this.relayout();
  }

  setApprovalHeight(h: number): void {
    this.approvalH = Math.max(80, Math.min(640, Math.round(h)));
    this.relayout();
  }

  approvalVisible(): boolean {
    return this.approvalOpen;
  }

  /** Thứ tự chồng: trang web đang xem nằm trên khung của nó, tấm duyệt luôn trên cùng. */
  private raiseFloating(): void {
    const win = this.win;
    if (!win) return;
    // Khung trong trang nằm trên trang; lớp phủ (ngoại tuyến, chào mừng, thẻ Toàn quyền) nằm trên cả hai.
    const inPage = this.slot && this.panelViews.get(this.slot.panel);
    if (inPage) win.contentView.addChildView(inPage);
    for (const id of [this.slot?.panel, this.openPanel]) {
      const g = id && this.guests.get(id);
      if (g) win.contentView.addChildView(g.view);
    }
    if (this.overlayView) win.contentView.addChildView(this.overlayView);
    if (this.approval && this.approvalOpen) win.contentView.addChildView(this.approval);
  }

  relayout(): void {
    const win = this.win;
    if (!win || win.isDestroyed()) return;
    const [width, height] = win.getContentSize();
    const size = { width, height, panel: { open: !!this.openPanel, width: this.panelWidth() },
      approval: { open: this.approvalOpen, height: this.approvalH } };
    // Khung đang ở cột riêng thì không đồng thời nằm trong trang.
    const own = this.slot && this.slot.panel !== this.openPanel ? this.slot : null;
    const slot = own && slotRect(own.want, computeLayout(size).web);
    const L = computeLayout({ ...size, slot, levitate: this.slotPage });
    const put = (v: WebContentsView | null, r: Rect | null) => {
      if (v && r) v.setBounds(r);
    };
    put(this.web, L.web);
    put(this.overlayView, L.overlay);
    put(this.dock, L.dock);
    const placed = (id: PanelId) => (id === this.openPanel ? L.panel : id === own?.panel ? slot : null);
    const rectOf = (id: PanelId) => (id === this.filled && placed(id) ? { x: 0, y: 0, width, height } : placed(id));
    for (const [id, v] of this.panelViews) {
      const r = rectOf(id);
      if (r) v.setBounds(r);
      v.setVisible(!!r);
    }
    for (const [id, g] of this.guests) {
      const r = rectOf(id);
      if (r) g.view.setBounds({ ...g.rect, x: r.x + g.rect.x, y: r.y + g.rect.y });
      g.view.setVisible(!!r);
    }
    put(this.approval, L.approval);
  }

  private saveBounds(): void {
    if (this.saveT) clearTimeout(this.saveT);
    this.saveT = setTimeout(() => {
      const win = this.win;
      if (!win || win.isDestroyed() || win.isFullScreen() || win.isMinimized()) return;
      const b = win.getNormalBounds();
      this.prefs.set({ window: { width: b.width, height: b.height, x: b.x, y: b.y } });
    }, 600);
  }
}
