// Tạo view: view web (trang của máy chủ, preload hẹp) và view cục bộ (app://local, preload cục bộ). Hai loại khác phân
// vùng, khác preload, nên trang web không có đường nào tới kênh hay trang của view cục bộ.
import { app, session, shell, WebContentsView, type WebContents, type WebPreferences } from "electron";
import { lang } from "../i18n";
import { join } from "node:path";
import type { Ipc } from "./ipc";
import { LOCAL_ORIGIN, LOCAL_PARTITION } from "./localproto";
import { guardWebContents } from "./webguard";

export const WEB_PARTITION = "persist:synchro";

export const distDir = (): string => join(app.getAppPath(), "dist");
export const preloadPath = (name: "web" | "local"): string => join(distDir(), "preload", `${name}.js`);
export const localUrl = (path: string): string => `${LOCAL_ORIGIN}/${path.replace(/^\/+/, "")}`;

/**
 * webPreferences của mọi trang cục bộ (view, cửa sổ duyệt nổi, nhập nhanh): phân vùng và preload cục bộ, hộp cát.
 * Ngôn ngữ hiện tại đi kèm làm đối số để trang vẽ ngay đúng tiếng; đổi về sau thì preload nhận shell:look.
 */
export function localPrefs(): WebPreferences {
  return {
    partition: LOCAL_PARTITION,
    preload: preloadPath("local"),
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    webSecurity: true,
    spellcheck: false,
    additionalArguments: [`--synchro-lang=${lang()}`],
  };
}

/** View cục bộ chỉ đi lại trong app://local; liên kết https bấm trong đó mở bằng trình duyệt hệ thống. */
function guardLocal(wc: WebContents): void {
  const away = (url: string): boolean => {
    if (url.startsWith(LOCAL_ORIGIN + "/")) return false;
    if (/^https:\/\//i.test(url)) {
      shell.openExternal(url).catch((e: unknown) => console.warn("[views] không mở được liên kết:", e));
    }
    return true;
  };
  wc.on("will-navigate", (e) => {
    if (away(e.url)) e.preventDefault();
  });
  wc.on("will-redirect", (e) => {
    if (away(e.url)) e.preventDefault();
  });
  wc.setWindowOpenHandler(({ url }) => {
    away(url);
    return { action: "deny" };
  });
  wc.on("will-attach-webview", (e) => e.preventDefault());
}

export function makeLocalView(ipc: Ipc, view: string, page: string, transparent = false): WebContentsView {
  const v = new WebContentsView({
    webPreferences: localPrefs(),
  });
  if (transparent) v.setBackgroundColor("#00000000");
  ipc.register(v.webContents, view);
  guardLocal(v.webContents);
  v.webContents.loadURL(localUrl(page)).catch((e: unknown) => console.error(`[views] không tải được ${page}:`, e));
  return v;
}

export function makeWebView(ipc: Ipc, origin: string,
  hooks: { onAway(url: string): void; onLink(url: string): void }): WebContentsView {
  const v = new WebContentsView({
    webPreferences: {
      partition: WEB_PARTITION,
      preload: preloadPath("web"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      // Preload chỉ lộ API khi location.origin đúng nguồn này (trang bị điều hướng đi nơi khác thì không có API).
      additionalArguments: [`--synchro-origin=${origin}`, `--synchro-version=${app.getVersion()}`],
    },
  });
  ipc.register(v.webContents, "web");
  guardWebContents(v.webContents, origin, hooks);
  return v;
}

export function localSession(): Electron.Session {
  return session.fromPartition(LOCAL_PARTITION);
}
