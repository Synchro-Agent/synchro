// Tiến trình chính của Synchro Desktop: dựng cửa sổ, khay, phím tắt, liên kết sâu, rồi giao cho agent (cầu nối, quyền,
// tệp, shell của máy) và mcpcu (MCP cục bộ, computer use) qua ShellHooks. Shell không tự chạy công cụ nào trên máy.
import { app, BrowserWindow, dialog, Menu, nativeTheme, Notification, safeStorage, session } from "electron";
import { join } from "node:path";
import type { ShellHooks } from "../contracts";
import type { ComposeRequest, DeskPalette, DeskSettings, DeskStatus, DeskUpdate, FolderChip,
} from "../../../shared/desktop/webapi";
import { createAgent, trustMinters, type AgentExtra } from "../agent";
import { keepOnly, rebindRefusal } from "../chatkeys";
import { initMcpcu, type McpcuExtra } from "../mcpcu";
import { lang, onLang, pickLang, setLang, t } from "../i18n";
import type { ShellState } from "../shellstate";
import { ApprovalHost } from "./approvalhost";
import { openedAtLogin, setOpenAtLogin } from "./autolaunch";
import { LINK_SCHEME, LinkRouter, linkFromArgv } from "./deeplink";
import { FullAccess } from "./fullaccess";
import { isGesture, mintGesture } from "./gesture";
import { Hotkeys, type HotkeyResult } from "./hotkeys";
import { Ipc } from "./ipc";
import { LOCAL_PARTITION, registerLocalScheme, serveLocal } from "./localproto";
import { appMenuTemplate, type MenuActions, type MenuState } from "./menu";
import { cleanPalette } from "./layout";
import { isPanelId, PanelRegistry, panelHost } from "./panels";
import { isPicked, pickFiles, pickFolder } from "./pickers";
import { PrefStore, validHotkey, type Prefs, type Theme } from "./prefs";
import { QuickEntry, validCompose } from "./quickentry";
import { cmdlineRefusal } from "./cmdguard";
import { chooseServer, sealMatches, type ServerChoice } from "./server";
import { TrayIcon } from "./tray";
import { APPROVALS_GAP_MS, ResumeAsk, Throttle, WebPanels, slotAsk } from "./webasks";
import { offerMove } from "./moveapp";
import { Updater } from "./updater";
import { distDir, WEB_PARTITION } from "./views";
import { guardSession } from "./webguard";
import { WebSettings } from "./websettings";
import { MainWindow } from "./windows";

registerLocalScheme();
app.setName("Synchro");

const CHAT_KEY = /^[\w:-]{1,64}$/;
// Khung theo đoạn chat đang mở (sự kiện và kênh panel:view).
// View của shell nhận trạng thái chung (ngôn ngữ, sáng tối, máy đang nối hay không).
const SHELL_VIEWS = ["dock", "welcome", "offline", "quickentry", "approval", "fullaccess"];
const PANEL_VIEWS = ["terminal", "files", "diff", "simulator", "preview", "data"];
// Đầu khay và mọi khung giữ chữ, icon của Levitate khi nằm cạnh nó (ui/kit/space.ts).
const SPACE_VIEWS = [...PANEL_VIEWS, "computer", "dock"];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const chatOf = (p: unknown): string => {
  const c = isObj(p) ? p.chat : undefined;
  if (typeof c !== "string" || !CHAT_KEY.test(c)) throw new Error("Mã đoạn chat không hợp lệ");
  return c;
};
const draftKey = () => `new:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** Dấu xác nhận máy chủ (xem Prefs.serverSeal): origin mã hóa bằng khóa Keychain của app; null khi máy không cho. */
async function sealOf(origin: string): Promise<string | null> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return null;
  return (await safeStorage.encryptStringAsync(origin)).toString("base64");
}

const openSeal = async (b64: string): Promise<string> =>
  (await safeStorage.decryptStringAsync(Buffer.from(b64, "base64"))).result;

/**
 * Máy chủ của lần chạy này. Bản đóng gói chỉ nhận máy chủ tự chọn khi người dùng đã xác nhận trong app (dấu khớp);
 * thiếu dấu (prefs.json bị sửa từ ngoài) thì hỏi bằng hộp thoại gốc trước khi tải bất cứ gì, mặc định là máy chủ chính
 * thức.
 */
async function resolveServer(prefs: PrefStore): Promise<ServerChoice> {
  const p = prefs.get();
  const c = chooseServer(process.env.SYNCHRO_URL, p.server, app.isPackaged);
  if (!app.isPackaged || c.source !== "prefs" || c.isDefault) return c;
  if (await sealMatches(c.origin, p.serverSeal, openSeal)) return c;
  console.warn(`[main] máy chủ tự chọn ${c.origin} chưa được xác nhận trong app: hỏi người dùng trước khi tải`);
  setLang(p.lang ?? pickLang(app.getPreferredSystemLanguages()));
  const { response } = await dialog.showMessageBox({
    type: "warning",
    message: t("Mở Synchro với máy chủ thử nghiệm?"),
    detail: t("Synchro sẽ nối tới {s} thay cho máy chủ chính thức. Chỉ đồng ý nếu chính bạn vừa đặt địa chỉ này.",
      { s: c.origin }),
    buttons: [t("Dùng máy chủ chính thức"), t("Mở máy chủ thử nghiệm")],
    defaultId: 0,
    cancelId: 0,
  });
  if (response === 1) {
    prefs.set({ serverSeal: await sealOf(c.origin) });
    return c;
  }
  prefs.set({ server: null, serverSeal: null });
  return chooseServer(undefined, null, true);
}

class Shell {
  readonly prefs: PrefStore;
  readonly server: ServerChoice;
  readonly ipc = new Ipc(() => this.server.origin);
  readonly links = new LinkRouter();
  readonly panels = new PanelRegistry();
  readonly settings = new WebSettings((hash) => this.main.openSettings(hash));
  readonly quick = new QuickEntry(this.ipc);
  readonly tray = new TrayIcon();
  readonly keys = new Hotkeys();
  readonly main: MainWindow;
  readonly approvals: ApprovalHost;
  readonly updater: Updater;
  agent!: AgentExtra;
  mcpcu!: McpcuExtra;
  private view: { chat: string | null } = { chat: null };
  private fullCard: FullAccess | null = null;
  private space: "chat" | "levitate" = "chat";
  private palette: DeskPalette | null = null;
  // Phiên Levitate mà trang được đặt khung của app vào (null: trang không phải Levitate, hay chưa mở phiên nào).
  private slotChat: string | null = null;
  private composeQueue: ComposeRequest[] = [];
  private hk: HotkeyResult = { quick: true, pause: true };
  // Giao diện trang web báo qua setView; chỉ dùng khi Cài đặt → Chung để "Theo trang Synchro".
  private webTheme: Theme = "system";
  private webPanels = new WebPanels();

  constructor(prefs: PrefStore, server: ServerChoice) {
    this.prefs = prefs;
    this.server = server;
    this.main = new MainWindow(this.ipc, this.prefs, this.panels, this.server.origin, {
      onAway: () => this.onAuthAway(),
      onLink: (url) => void this.links.dispatch(url),
    });
    this.approvals = new ApprovalHost(this.ipc, this.main, () => this.view.chat);
    this.updater = new Updater(this.server.origin, () => this.prefs.get().channel, (v) => this.askRestart(v));
  }

  hooks(): ShellHooks {
    return {
      panels: panelHost(this.panels, {
        open: (id, arg) => void this.main.showPanel(id, arg),
        close: (id) => this.main.hidePanel(id),
        current: () => this.main.panelShown(),
        guest: (id, v, r, gone) => this.main.guest(id, v, r, gone),
        fill: (id, on) => this.main.fillPanel(id, on),
      }),
      settings: this.settings,
      ipc: this.ipc,
      links: this.links,
      mainWindow: () => this.main.win,
      web: () => this.main.web?.webContents ?? null,
      showApproval: (chat) => this.approvals.show(chat),
      notify: (o) => this.notify(o),
      compose: (c) => this.composeToWeb(c),
      t: (s, vars) => t(s, vars),
      lang: () => lang(),
      server: () => this.server.origin,
    };
  }

  notify(o: { title: string; body: string; chat?: string }): void {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title: o.title, body: o.body });
    n.on("click", () => (o.chat && CHAT_KEY.test(o.chat) ? this.main.openChat(o.chat) : this.main.show()));
    n.show();
  }

  /**
   * Trạng thái cho trang web: kết nối của máy (cầu nối) cộng phần của cửa sổ (khung nào có, khung nào đang mở, toàn
   * màn hình, máy chủ thử nghiệm). Cửa sổ không có thanh tiêu đề riêng: trang tự vẽ thanh công cụ khung và mục trạng
   * thái trong Cài đặt → Máy Mac này từ đây.
   */
  status(): DeskStatus {
    const { mode: _mode, ...s } = this.agent.snapshot();
    return {
      ...s,
      server: s.server || this.server.origin,
      shell: {
        panels: this.panels.list(this.main.panelOpen()).map((x) => x.id),
        panel: this.main.panelOpen(),
        fullscreen: this.main.fullscreen(),
        testServer: !this.server.isDefault,
        slot: true,
      },
    };
  }

  state(): ShellState {
    const s = this.agent.snapshot();
    const p = this.prefs.get();
    return {
      lang: lang(),
      dark: nativeTheme.shouldUseDarkColors,
      phase: s.phase,
      server: this.server.origin,
      testServer: !this.server.isDefault,
      panels: this.panels.list(this.main.panelOpen()).map((x) => ({ id: x.id, title: t(x.title), icon: x.icon })),
      panel: this.main.panelOpen(),
      hotkeys: { quick: p.hotkeys.quick, pause: p.hotkeys.pause, quickOk: this.hk.quick, pauseOk: this.hk.pause },
    };
  }

  /** Báo trạng thái mới cho mọi view của shell, menu, khay và trang web. */
  broadcast(): void {
    const st = this.state();
    for (const v of SHELL_VIEWS) this.ipc.send(v, "shell:state", st);
    this.ipc.send("web", "desk:onStatus", this.status());
    this.ipc.sendLocal("shell:look", lang());
    this.refreshMenus();
  }

  private menuState(): MenuState {
    const s = this.agent.snapshot();
    const p = this.prefs.get();
    const known = new Set(this.panels.list().map((x) => x.id));
    return {
      lang: lang(),
      phase: s.phase,
      pending: s.pending,
      paused: s.phase === "paused",
      quickKey: p.hotkeys.quick,
      pauseKey: p.hotkeys.pause,
      devtools: !app.isPackaged,
      panels: (["terminal", "files", "computer"] as const).filter((id) => known.has(id)),
      testServer: this.server.isDefault ? null : this.server.origin,
    };
  }

  private actions(): MenuActions {
    return {
      about: () => app.showAboutPanel(),
      settings: (page) => this.settings.open(page),
      checkUpdates: () => {
        this.settings.open("updates");
        void this.updater.check();
      },
      newChat: () => {
        this.main.show();
        this.main.web?.webContents.loadURL(this.server.origin + "/")
          .catch((e: unknown) => console.warn("[shell] mở chat mới:", e));
      },
      quickEntry: () => this.quick.show(),
      addFiles: () => void this.menuAddFiles(),
      addFolder: () => void this.menuAddFolder(),
      reload: () => this.main.reloadWeb(),
      togglePanel: (id) => (this.main.panelOpen() === id ? this.main.hidePanel() : this.main.showPanel(id)),
      pauseToggle: () => this.pauseToggle("tray"),
      openMain: () => this.main.show(),
      approvals: () => this.approvals.openFloating(),
      activity: () => this.settings.open("activity"),
      quit: () => app.quit(),
      devtools: () => {
        const w = BrowserWindow.getFocusedWindow();
        if (w) w.webContents.openDevTools({ mode: "detach" });
        else this.main.web?.webContents.openDevTools({ mode: "detach" });
      },
    };
  }

  refreshMenus(): void {
    const s = this.menuState();
    const a = this.actions();
    Menu.setApplicationMenu(Menu.buildFromTemplate(appMenuTemplate(s, a)));
    this.tray.update(s, a);
  }

  pauseToggle(from: "tray" | "hotkey"): void {
    this.resumeAsk.reset();
    if (this.agent.snapshot().phase === "paused") this.agent.resume(mintGesture(from));
    else this.agent.pause(from);
  }

  /** View web bị chuyển ra trình duyệt để đăng nhập (Google chặn OAuth trong webview): mở màn hình chào. */
  private onAuthAway(): void {
    if (this.agent?.snapshot().phase === "signed-out") this.main.setStep("welcome");
  }

  private askRestart(version: string): void {
    this.notify({ title: t("Có bản Synchro mới"), body: t("Bản {v} đã tải xong. Khởi động lại để cập nhật.",
      { v: version }) });
    this.broadcast();
  }

  /** Đường dẫn trang Synchro đang mở: /code là Levitate. */
  private webPath(): string {
    return new URL(this.main.web?.webContents.getURL() || "about:blank").pathname;
  }

  private composeToWeb(c: ComposeRequest): void {
    this.main.show();
    const wc = this.main.web?.webContents;
    // Nhập nhanh mở đoạn chat mới, việc mà trang Levitate không làm được: về trang chính, trang tự lấy tin đang giữ.
    if (wc && c.send && c.chat !== this.view.chat && this.webPath().startsWith("/code")) {
      this.composeQueue.push(c);
      wc.loadURL(this.server.origin + "/").catch((e: unknown) => console.warn("[shell] về trang chính:", e));
      return;
    }
    // Trang chưa tải xong thì giữ lại; preload hỏi lại (desk:composePull) khi trang bắt đầu nghe.
    if (wc && this.main.loaded()) wc.send("desk:onCompose", c);
    else this.composeQueue.push(c);
  }

  private async menuAddFiles(): Promise<void> {
    const files = await pickFiles(this.main.win);
    if (files.length) this.composeToWeb({ text: "", files, folder: null, send: false });
  }

  private async grantFolder(chat: string, defaultPath?: string): Promise<FolderChip | null> {
    const picked = await pickFolder(this.main.win, defaultPath);
    if (!picked) return null;
    const chip = await this.agent.grants.add(picked, chat, "rw", "chat");
    const recent = [picked.path, ...this.prefs.get().recentFolders.filter((p) => p !== picked.path)];
    this.prefs.set({ recentFolders: recent });
    return chip;
  }

  private async menuAddFolder(): Promise<void> {
    const chat = this.view.chat ?? draftKey();
    const chip = await this.grantFolder(chat);
    if (chip) this.composeToWeb({ text: "", files: [], folder: chip, send: false, chat });
  }

  applyPrefs(p: Prefs, prev?: Prefs): void {
    if (!prev || p.theme !== prev.theme) nativeTheme.themeSource = p.theme === "system" ? this.webTheme : p.theme;
    if (p.lang && (!prev || p.lang !== prev.lang)) setLang(p.lang);
    // Chỉ khi người dùng đổi: gọi lúc mở app với bản chưa ký làm macOS báo lỗi quyền vô ích.
    if (prev && p.openAtLogin !== prev.openAtLogin) setOpenAtLogin(p.openAtLogin);
    if (!prev || p.hideDock !== prev.hideDock) {
      if (p.hideDock) app.dock?.hide();
      else void app.dock?.show();
    }
    if (!prev || p.hotkeys.quick !== prev.hotkeys.quick || p.hotkeys.pause !== prev.hotkeys.pause) {
      this.hk = this.keys.apply(p.hotkeys, { quick: () => this.quick.toggle(),
        pause: () => this.pauseToggle("hotkey") });
      if (!this.hk.quick || !this.hk.pause) {
        const which = !this.hk.quick ? p.hotkeys.quick : p.hotkeys.pause;
        this.notify({ title: t("Không đặt được phím tắt"),
          body: t("{k} đang được ứng dụng khác dùng. Đổi ở Cài đặt → Máy Mac này.", { k: which }) });
      }
    }
  }

  /** Mục "Máy Mac này" trong Cài đặt của trang: phần quyền (cầu nối) và phần của app (mở cùng máy, Dock, phím tắt). */
  deskSettings(): DeskSettings {
    const p = this.prefs.get();
    return {
      ...this.agent.policy(),
      openAtLogin: p.openAtLogin,
      hideDock: p.hideDock,
      hotkeys: { quick: p.hotkeys.quick, pause: p.hotkeys.pause, quickOk: this.hk.quick, pauseOk: this.hk.pause },
    };
  }

  async setDesk(raw: unknown): Promise<DeskSettings> {
    if (!isObj(raw)) throw new Error("Dữ liệu không hợp lệ");
    const cur = this.prefs.get();
    const patch: Partial<Prefs> = {};
    if (typeof raw.openAtLogin === "boolean") patch.openAtLogin = raw.openAtLogin;
    if (typeof raw.hideDock === "boolean") patch.hideDock = raw.hideDock;
    if (raw.quick !== undefined || raw.pause !== undefined) {
      const quick = raw.quick ?? cur.hotkeys.quick;
      const pause = raw.pause ?? cur.hotkeys.pause;
      if (!validHotkey(quick) || !validHotkey(pause) || quick === pause) throw new Error(t("Phím tắt không hợp lệ"));
      patch.hotkeys = { quick, pause };
    }
    if (Object.keys(patch).length) this.prefs.set(patch);
    await this.agent.setPolicy({
      ...(typeof raw.ask === "boolean" ? { ask: raw.ask } : {}),
      ...(typeof raw.remote === "boolean" ? { remote: raw.remote } : {}),
      ...(raw.forgetRules === true ? { forgetRules: true } : {}),
    });
    return this.deskSettings();
  }

  deskUpdate(): DeskUpdate {
    return { ...this.updater.state(), current: app.getVersion(), channel: this.prefs.get().channel };
  }

  registerChannels(): void {
    const ipc = this.ipc;
    ipc.handle("shell:state", SHELL_VIEWS, () => this.state());
    ipc.handle("shell:panel", ["dock"], (p) => {
      const id = isObj(p) ? p.id : null;
      if (id === null || id === undefined) this.main.hidePanel();
      else if (isPanelId(id)) this.main.showPanel(id);
    });
    ipc.handle("shell:dock.width", ["dock"], (p) => {
      const w = isObj(p) && typeof p.width === "number" ? p.width : NaN;
      if (Number.isFinite(w)) this.main.resizePanel(w);
      return this.main.panelWidth();
    });
    ipc.handle("shell:settings", SHELL_VIEWS, (p) => this.settings.open(isObj(p)
      && typeof p.page === "string" ? p.page : undefined));
    ipc.handle("shell:retry", ["offline"], () => this.main.reloadWeb());
    // Trang dự phòng khi không tải được trang Synchro: thoát app ngay tại đó.
    ipc.handle("shell:quit", ["offline"], () => app.quit());
    ipc.handle("shell:welcome", ["welcome"], (p) => {
      if (isObj(p) && p.step === "done") {
        this.prefs.set({ welcomeDone: true });
        this.main.setStep(null);
      }
    });
    ipc.handle("shell:approval.size", ["approval"], (p) => {
      if (isObj(p) && typeof p.height === "number") this.main.setApprovalHeight(p.height);
    });
    ipc.handle("shell:quick.size", ["quickentry"], (p) => {
      if (isObj(p) && typeof p.height === "number") this.quick.setHeight(p.height);
    });
    ipc.handle("shell:quick.close", ["quickentry"], () => this.quick.hide());
    ipc.handle("shell:quick.capture", ["quickentry"], async () => {
      this.quick.hide();
      try {
        return await this.mcpcu.capture();
      } finally {
        this.quick.show();
      }
    });
    ipc.handle("shell:quick.folder", ["quickentry"], async (p) => {
      const chat = chatOf(p);
      const want = isObj(p) && typeof p.path === "string" ? p.path : "";
      const dp = this.prefs.get().recentFolders.includes(want) ? want : undefined;
      this.quick.picking = true;
      try {
        return await this.grantFolder(chat, dp);
      } finally {
        this.quick.picking = false;
        this.quick.show();
      }
    });
    // × trên chip thư mục của nhập nhanh: gỡ hẳn quyền dưới khóa nháp, không chỉ ẩn chip; nếu không, lần gửi sau đổi
    // khóa nháp sang đoạn chat mới thì thư mục người dùng đã bỏ cũng đi theo.
    ipc.handle("shell:quick.unfolder", ["quickentry"], (p) => {
      const id = isObj(p) && typeof p.id === "string" ? p.id : "";
      this.agent.grants.remove(chatOf(p), id);
    });
    ipc.handle("shell:quick.open", ["quickentry"], () => ({
      recent: this.prefs.get().recentFolders.slice(0, 5),
      prefill: this.quick.takePrefill(),
    }));
    ipc.handle("shell:quick.send", ["quickentry"], (p) => {
      if (!validCompose(p)) throw new Error("Nội dung không hợp lệ");
      // Khóa nháp chỉ còn đúng thư mục đang hiện trên chip (hoặc không gì): quyền thừa dưới khóa nháp (chip bị gỡ mà
      // lời gọi gỡ lỗi) không được theo sang đoạn chat mới.
      const keep = p.folder && typeof p.folder.id === "string" ? p.folder.id : null;
      if (typeof p.chat === "string" && CHAT_KEY.test(p.chat)) {
        const n = keepOnly(this.agent.grants, p.chat, keep);
        if (n) console.warn(`[shell] nhập nhanh: gỡ ${n} quyền thư mục không còn trên chip`);
      }
      this.quick.hide();
      // Nhập nhanh luôn mở đoạn chat mới: trang web tạo đoạn chat rồi gửi.
      this.composeToWeb({ ...p, send: true });
    });
    this.registerWebChannels();
  }

  /**
   * Tiếp tục sau khi tạm dừng, xin từ Cài đặt của trang: chỉ hộp thoại gốc của macOS (trang không bấm thay được) mới
   * tạo được dấu thao tác của người dùng. Trang bị chiếm quyền cũng chỉ hiện được hộp hỏi, không tự bỏ tạm dừng; luật
   * hỏi (một hộp một lúc, chỉ khi cửa sổ đang hiện, nghỉ sau mỗi lần Hủy) ở webasks.ts.
   */
  private resumeAsk = new ResumeAsk();
  private async askResume(): Promise<boolean> {
    const why = this.resumeAsk.refusal(this.agent.snapshot().phase, this.main.isShowingChat());
    if (why) {
      if (why !== "not-paused") console.warn(`[shell] trang xin tiếp tục, không hỏi: ${why}`);
      return false;
    }
    this.resumeAsk.begin();
    let ok = false;
    try {
      ok = await this.askResumeOnce();
      return ok;
    } finally {
      this.resumeAsk.end(ok);
    }
  }

  private async askResumeOnce(): Promise<boolean> {
    const win = this.main.win;
    const detail = t("Synchro sẽ lại làm việc trên tệp, Terminal và ứng dụng của máy này theo quyền bạn đã đặt.");
    const o = {
      type: "question" as const,
      buttons: [t("Hủy"), t("Tiếp tục")],
      // Nút mặc định là Hủy: hộp do trang mở, có thể bật lên lúc người dùng đang gõ, Return không được tự tiếp tục.
      defaultId: 0,
      cancelId: 0,
      message: t("Tiếp tục Synchro trên máy này?"),
      // Máy chủ thử nghiệm: hộp gốc nói rõ máy chủ nào đang xin (trang của máy chủ đó không giấu được dòng này).
      detail: this.server.isDefault
        ? detail
        : `${detail}\n\n${t("Máy chủ thử nghiệm: {s}", { s: this.server.origin })}`,
    };
    const r = win && !win.isDestroyed() ? await dialog.showMessageBox(win, o) : await dialog.showMessageBox(o);
    if (r.response !== 1) return false;
    this.agent.resume(mintGesture("dialog"));
    return true;
  }

  /**
   * Trang xin hiện việc chờ duyệt (nút trên thanh công cụ khung): chỉ tấm duyệt trong cửa sổ đang hiện, không bao giờ
   * mở, hiện hay đưa lên trước cửa sổ duyệt nổi (cửa sổ đó nhận tiêu điểm; trang bị chiếm quyền sẽ canh lúc người dùng
   * gõ ở app khác để Return thành một lần cho phép). Cửa sổ ẩn thì đã có thông báo và mục trong khay.
   */
  private approvalsAsk = new Throttle(APPROVALS_GAP_MS);
  private webShowApprovals(): void {
    if (!this.approvalsAsk.take() || this.approvals.count() === 0) return;
    if (this.main.isShowingChat()) this.main.showApprovalSheet();
  }

  /**
   * Kênh desk:* của preload web. Nhóm bridge và mcpcu đăng ký bản thật của kênh thuộc phần mình trong createAgent /
   * initMcpcu;
   * ở đây chỉ là bản mặc định dựng trên AgentHandle / McpcuHandle cho kênh chưa ai đăng ký.
   */
  private registerWebChannels(): void {
    const ipc = this.ipc;
    const W = ["web"];
    ipc.handleDefault("desk:status", W, () => this.status());
    ipc.handleDefault("desk:setView", W, (p) => {
      if (!isObj(p)) return;
      const chat = typeof p.chat === "string" && CHAT_KEY.test(p.chat) ? p.chat : null;
      if (chat !== this.view.chat && this.main.approvalVisible()) this.main.hideApprovalSheet();
      if (chat !== this.view.chat) {
        this.view = { chat };
        // Khung Terminal, Tệp, Thay đổi đi theo đoạn chat (phiên) đang mở ở trang.
        for (const v of PANEL_VIEWS) ipc.send(v, "panel:view", { chat });
        this.agent.view(chat);
      }
      const space = this.webPath().startsWith("/code") ? "levitate" : "chat";
      if (space !== this.space) {
        this.space = space;
        for (const v of SPACE_VIEWS) ipc.send(v, "panel:space", space);
      }
      // Trang Levitate gửi kèm bảng màu là trang biết đặt khung của app vào trong nó; trang bản cũ vẫn dùng cột riêng.
      const palette = space === "levitate" ? cleanPalette(p.palette) : null;
      if (JSON.stringify(palette) !== JSON.stringify(this.palette)) {
        this.palette = palette;
        for (const v of SPACE_VIEWS) ipc.send(v, "panel:palette", palette);
      }
      const inPage = !!palette, slotChat = inPage && chat?.startsWith("code-") ? chat : null;
      if (slotChat !== this.slotChat) this.main.setSlot(null);
      this.slotChat = slotChat;
      this.main.setSlotPage(inPage);
      // Khung trang chat đã mở ở cột riêng: sang Levitate thì nằm luôn trong trang. Khung người dùng tự mở thì để yên.
      const docked = this.main.panelOpen();
      if (inPage && docked && this.webPanels.decide(docked, true, docked) === "hide") {
        this.main.hidePanel(docked);
        this.main.showPanel(docked);
      }
      this.fullCard?.sync();
      if ((p.lang === "vi" || p.lang === "en") && !this.prefs.get().lang) setLang(p.lang);
      // Giao diện có một chủ: Cài đặt → Chung khi người dùng chọn Sáng / Tối ở đó, còn lại theo trang web.
      if (p.theme === "light" || p.theme === "dark" || p.theme === "system") {
        this.webTheme = p.theme;
        if (this.prefs.get().theme === "system") nativeTheme.themeSource = p.theme;
      }
    });
    // Khung vừa mở lần đầu chưa nghe được sự kiện ở trên: tự hỏi đang ở đoạn chat nào.
    ipc.handle("panel:view", PANEL_VIEWS, () => this.view);
    ipc.handle("panel:space", SPACE_VIEWS, () => this.space);
    ipc.handle("panel:palette", SPACE_VIEWS, () => this.palette);
    // Trang Levitate chỉ ra chỗ đặt một khung của app. Chỉ khi phiên Levitate đang mở, chỉ khung app đang báo là có.
    ipc.handle("desk:slot", W, (p) => {
      if (p === null || p === undefined) return this.main.setSlot(null);
      const s = slotAsk(p, { chat: this.slotChat, path: this.webPath(),
        panels: this.panels.list(this.main.panelShown()).map((x) => x.id) });
      if (!s) console.warn("[shell] từ chối đặt khung vào trang");
      this.main.setSlot(s);
    });
    ipc.handleDefault("desk:pickFiles", W, (p) => pickFiles(this.main.win, { images: isObj(p) && p.images === true }));
    ipc.handleDefault("desk:addFolder", W, (p) => this.grantFolder(chatOf(p)));
    ipc.handleDefault("desk:folders", W, (p) => this.agent.grants.list(chatOf(p)));
    ipc.handleDefault("desk:removeFolder", W, (p) => {
      const id = isObj(p) && typeof p.id === "string" ? p.id : "";
      this.agent.grants.remove(chatOf(p), id);
    });
    // Chỉ khung soạn nháp sang đoạn chat vừa tạo (luật ở chatkeys.ts): trang web không chuyển được thư mục của đoạn
    // chat này sang đoạn chat khác.
    ipc.handleDefault("desk:rebindChat", W, (p) => {
      const from = isObj(p) ? p.from : null;
      const to = isObj(p) ? p.to : null;
      // Kho quyền tự kiểm lại "đoạn chat đích chưa có thư mục riêng" (nó biết quyền nào chỉ của đoạn chat đó).
      const why = rebindRefusal(from, to, false);
      if (why) {
        console.warn(`[shell] từ chối đổi khóa đoạn chat ${String(from)} → ${String(to)}: ${why}`);
        throw new Error(why);
      }
      try {
        this.agent.grants.rebind(from as string, to as string);
      } catch (e) {
        console.warn(`[shell] kho quyền từ chối đổi khóa ${String(from)} → ${String(to)}:`, e);
        throw e;
      }
      // Công tắc Plugins của khung soạn nháp theo sang đoạn chat thật.
      this.mcpcu.rebind(from as string, to as string);
    });
    ipc.handleDefault("desk:plugins", W, (p) => this.mcpcu.plugins(chatOf(p)));
    ipc.handleDefault("desk:setPlugin", W, (p) => {
      if (!isObj(p) || typeof p.id !== "string" || typeof p.on !== "boolean") throw new Error("Dữ liệu không hợp lệ");
      return this.mcpcu.setPlugin(chatOf(p), p.id, p.on);
    });
    ipc.handleDefault("desk:capture", W, () => this.mcpcu.capture());
    // Thanh công cụ khung của trang chỉ xin mở / đóng khung app đang báo là có (status); id lạ hay khung đang ẩn vì
    // không hợp đoạn chat (Xcode khi thư mục không có dự án) thì bỏ qua.
    // Đóng chỉ khung chính trang đã mở (webasks.ts): trang không giấu được khung người dùng tự mở để theo dõi.
    ipc.handleDefault("desk:openPanel", W, (p) => {
      const id = isObj(p) ? p.id : null;
      if (!isPanelId(id) || !this.panels.list(this.main.panelOpen()).some((x) => x.id === id)) return;
      const act = this.webPanels.decide(id, isObj(p) && p.toggle === true, this.main.panelOpen());
      if (act === "hide") this.main.hidePanel(id);
      else if (act === "show" && this.main.showPanel(id, this.view)) this.webPanels.openedByWeb(id);
    });
    ipc.handleDefault("desk:showApprovals", W, () => this.webShowApprovals());
    // Trang web tạm dừng được ngay; tiếp tục phải qua hộp thoại gốc (askResume).
    ipc.handleDefault("desk:pause", W, () => this.agent.pause("web"));
    ipc.handle("desk:askResume", W, () => this.askResume());
    ipc.handleDefault("desk:turn", W, (p) => {
      chatOf(p);
      const s = this.agent.snapshot();
      return s.phase === "online" && s.device ? { device: s.device.id } : null;
    });
    ipc.handle("desk:composePull", W, () => this.composeQueue.splice(0));
    // Cài đặt → Máy Mac này trong trang web.
    ipc.handle("desk:settings", W, () => this.deskSettings());
    ipc.handle("desk:setSettings", W, (p) => this.setDesk(p));
    ipc.handle("desk:update", W, () => this.deskUpdate());
    ipc.handle("desk:update.check", W, async () => {
      await this.updater.check();
      return this.deskUpdate();
    });
    ipc.handle("desk:update.install", W, () => this.updater.install());
  }

  start(): void {
    const p = this.prefs.get();
    setLang(p.lang ?? pickLang(app.getPreferredSystemLanguages()));
    this.applyPrefs(p);
    this.prefs.onChange((n, prev) => {
      this.applyPrefs(n, prev);
      this.broadcast();
    });
    serveLocal(session.fromPartition(LOCAL_PARTITION), join(distDir(), "ui"));
    guardSession(session.fromPartition(WEB_PARTITION), this.server.origin, app.getVersion());
    const hooks = this.hooks();
    // Thư mục chỉ được cấp từ hộp chọn của shell, bỏ tạm dừng chỉ từ thao tác của shell: cầu nối kiểm đúng dấu của
    // chúng. Đăng ký trước createAgent, vì chỉ lần đăng ký đầu có hiệu lực.
    trustMinters({ picked: isPicked, gesture: isGesture });
    const agent = createAgent(hooks);
    const mcpcu = initMcpcu(agent, hooks);
    // Manifest của mỗi lượt cần danh sách plugin bật cho đoạn chat và quyền computer use của macOS, do mcpcu giữ.
    agent.setManifestSource({ plugins: (c) => mcpcu.plugins(c), cu: () => mcpcu.cuState() });
    this.agent = agent;
    this.mcpcu = mcpcu;
    this.registerChannels();
    this.agent.onState((s) => {
      this.approvals.setPending(s.pending);
      this.broadcast();
    });
    this.fullCard = new FullAccess({
      ipc: this.ipc,
      policy: agent.full,
      path: () => this.webPath(),
      phase: () => agent.snapshot().phase,
      visible: () => this.main.isShowingChat(),
      front: () => !!this.main.win?.isFocused(),
      showing: () => this.main.currentStep() === "fullaccess",
      overlay: (on) => {
        if (on && this.main.currentStep()) return false;
        this.main.setStep(on ? "fullaccess" : null);
        return true;
      },
    });
    agent.full.asking(() => !!this.fullCard?.asking());
    this.agent.onState(() => this.fullCard?.sync());
    this.panels.onChange(() => this.broadcast());
    this.main.onChange(() => {
      this.webPanels.changed(this.main.panelOpen());
      this.broadcast();
    });
    onLang(() => this.broadcast());
    nativeTheme.on("updated", () => this.broadcast());
    this.tray.create();
    this.main.create();
    // Lần đầu mở app khi chưa đăng nhập: màn hình chào chỉ có bước đăng nhập. Đăng nhập xong là máy tự nối với tài
    // khoản, không còn bước ghép nối hay cấp quyền nào.
    if (!p.welcomeDone && this.agent.snapshot().phase === "signed-out") this.main.setStep("welcome");
    if (!openedAtLogin()) this.main.show();
    this.refreshMenus();
    this.updater.onChange(() => this.ipc.send("web", "desk:onUpdate", this.deskUpdate()));
    void this.updater.start();
    this.links.on("chat", (u) => this.main.openChat(u.pathname.split("/").filter(Boolean)[0] ?? u.host));
    this.links.on("new", (u) => this.quick.show(u.searchParams.get("text") ?? undefined));
    this.links.on("settings", (u) => this.settings.open(u.pathname.split("/").filter(Boolean)[0]));
    // Vừa đăng nhập xong (màn hình chào đang mở): gỡ màn hình chào để thấy trang Synchro.
    this.agent.onState((s) => {
      if (s.phase !== "signed-out" && this.main.overlay() === "welcome") {
        this.prefs.set({ welcomeDone: true });
        this.main.setStep(null);
      }
    });
    this.links.markReady();
  }

  async shutdown(): Promise<void> {
    this.main.quitting = true;
    this.keys.clear();
    this.updater.stop();
    const all = Promise.allSettled([this.agent?.shutdown(), this.mcpcu?.shutdown()]);
    // Chờ agent và mcpcu dọn dẹp (đóng PTY, máy chủ MCP) tối đa 5 giây rồi thoát hẳn.
    await Promise.race([all, new Promise((r) => setTimeout(r, 5000))]);
    this.tray.destroy();
  }
}

let shell: Shell | null = null;

const refused = app.isPackaged ? cmdlineRefusal(process.argv) : null;

if (refused) {
  // Cờ gỡ lỗi / đổi mạng của Chromium (--remote-debugging-port, --host-resolver-rules…) không bị fuse chặn: tiến trình
  // khác trên máy dùng chúng để điều khiển hay đánh tráo trang trong app. Bản đóng gói thoát ngay, chưa tạo cửa sổ nào.
  console.error(`[main] từ chối chạy với cờ ${refused}`);
  app.exit(1);
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Chỉ bản đóng gói nhận synchro://. Chạy từ mã nguồn (dev, bài thử) mà đăng ký thì LaunchServices trỏ synchro:// về
  // Electron trần trong node_modules cho tới khi bản đóng gói đăng ký lại.
  if (app.isPackaged && !app.isDefaultProtocolClient(LINK_SCHEME)) app.setAsDefaultProtocolClient(LINK_SCHEME);
  // DevTools của bản đóng gói gọi được mọi kênh cục bộ (cả trả lời thẻ duyệt) từ console: đóng ngay khi bị mở.
  if (app.isPackaged) {
    app.on("web-contents-created", (_e, wc) => {
      wc.on("devtools-opened", () => {
        console.warn("[main] đóng DevTools trong bản đóng gói");
        wc.closeDevTools();
      });
    });
  }
  // Model xem và thử trang của dự án trong lúc người dùng làm việc ở cửa sổ khác: cửa sổ bị che vẫn phải vẽ, nếu không
  // macOS cho Chromium ngừng vẽ và ảnh chụp trang thành trống.
  app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
  const pendingLinks: string[] = [];
  app.on("open-url", (e, url) => {
    e.preventDefault();
    if (shell) void shell.links.dispatch(url);
    else pendingLinks.push(url);
  });
  app.on("second-instance", (_e, argv) => {
    const link = linkFromArgv(argv);
    if (link) void shell?.links.dispatch(link);
    else shell?.main.show();
  });
  app.on("activate", () => shell?.main.show());
  // Đóng hết cửa sổ: app vẫn chạy ở khay (chuẩn macOS); Windows sau này cũng giữ chạy nền vì có khay.
  app.on("window-all-closed", () => {});
  let quitting = false;
  app.on("before-quit", (e) => {
    if (quitting || !shell) return;
    e.preventDefault();
    quitting = true;
    void shell.shutdown().finally(() => app.quit());
  });
  app.whenReady().then(async () => {
    const prefs = new PrefStore(app.getPath("userData"));
    setLang(prefs.get().lang ?? pickLang(app.getPreferredSystemLanguages()));
    if (await offerMove()) return;
    shell = new Shell(prefs, await resolveServer(prefs));
    shell.start();
    for (const l of pendingLinks.splice(0)) void shell.links.dispatch(l);
    const argLink = linkFromArgv(process.argv);
    if (argLink) void shell.links.dispatch(argLink);
  }).catch((e: unknown) => {
    console.error("[main] không khởi động được:", e);
    app.exit(1);
  });
}
