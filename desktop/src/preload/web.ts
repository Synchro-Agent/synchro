// Preload của view web: chỉ lộ window.synchroDesktop (shared/desktop/webapi.ts) cho đúng trang của máy chủ đã cấu hình.
// Không có hàm đọc tệp, gõ vào terminal, trả lời thẻ duyệt hay bỏ tạm dừng: những việc đó chỉ làm được ở view cục bộ.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type { ComposeRequest, DeskActivity, DeskCode, DeskGrant, DeskMachine, DeskMcpApi, DeskMcpImport, DeskMcpOffer,
  DeskMcpServer, DeskPermKind, DeskSettings, DeskStatus, DeskTreeResult, DeskUpdate, FolderChip, FolderScan, PanelId,
  SynchroDesktopWebApi } from "../../../shared/desktop/webapi";

const arg = (k: string): string | undefined => {
  const p = `--${k}=`;
  return process.argv.find((a) => a.startsWith(p))?.slice(p.length);
};
const origin = arg("synchro-origin");
const version = arg("synchro-version") ?? "0.0.0";

function listen<T extends unknown[]>(channel: string, cb: (...a: T) => void): () => void {
  const h = (_e: IpcRendererEvent, ...a: unknown[]) => {
    try {
      cb(...(a as T));
    } catch (err) {
      console.error(`[synchroDesktop] lỗi trong ${channel}:`, err);
    }
  };
  ipcRenderer.on(channel, h);
  return () => {
    ipcRenderer.removeListener(channel, h);
  };
}

const call = <T>(channel: string, payload?: unknown): Promise<T> => ipcRenderer.invoke(channel, payload) as Promise<T>;

// "Trên máy này" trong Connectors: máy chủ MCP cục bộ. Đường dẫn tệp không bao giờ đi từ trang vào: tệp JSON, gói .mcpb
// và thư mục cho user_config đều đến từ hộp chọn gốc ở tiến trình chính.
const mcp: DeskMcpApi = {
  list: () => call<DeskMcpServer[]>("desk:mcp.list"),
  onChange: (cb) => listen<[]>("desk:mcp.changed", cb),
  importConfig: () => call<DeskMcpImport>("desk:mcp.import"),
  pickBundle: () => call<DeskMcpOffer | null>("desk:mcp.pickBundle"),
  takeOffer: () => call<DeskMcpOffer | null>("desk:mcp.takeOffer"),
  pickPath: (token, key) => call<string | null>("desk:mcp.pickPath", { token, key }),
  install: (token, values, allChats) => call<{ id: string } | null>("desk:mcp.install", { token, values, allChats }),
  cancel: (token) => call<void>("desk:mcp.cancel", { token }),
  set: (id, p) => call<boolean>("desk:mcp.set", { id, ...p }),
  remove: (id) => call<boolean>("desk:mcp.remove", { id }),
  restart: (id) => call<void>("desk:mcp.restart", { id }),
  setSecret: (id, name, value) => call<boolean>("desk:mcp.secret", { id, name, value }),
  log: (id) => call<string>("desk:mcp.log", { id }),
};

const api: SynchroDesktopWebApi = {
  api: 1,
  version,
  platform: process.platform === "win32" ? "win32" : "darwin",
  status: () => call<DeskStatus>("desk:status"),
  onStatus: (cb) => listen<[DeskStatus]>("desk:onStatus", cb),
  setView: (v) => {
    call("desk:setView", v).catch((e: unknown) => console.warn("[synchroDesktop] setView:", e));
  },
  slot: {
    set: (s) => {
      call("desk:slot", s).catch((e: unknown) => console.warn("[synchroDesktop] slot:", e));
    },
    onOpen: (cb) => listen<[PanelId]>("desk:onSlotOpen", cb),
  },
  pickFiles: (o) => call("desk:pickFiles", o ?? {}),
  addFolder: (chat) => call<FolderChip | null>("desk:addFolder", { chat }),
  folders: (chat) => call<FolderChip[]>("desk:folders", { chat }),
  removeFolder: (chat, id) => call<void>("desk:removeFolder", { chat, id }),
  rebindChat: (from, to) => call<void>("desk:rebindChat", { from, to }),
  onFolders: (cb) => listen<[string, FolderChip[]]>("desk:onFolders", cb),
  scanFolders: (chat) => call<FolderScan[]>("desk:folders.scan", { chat }),
  revealFolder: (chat, id) => call<void>("desk:folders.reveal", { chat, id }),
  setFolderSecrets: (chat, id, on) => call<boolean>("desk:folders.secrets", { chat, id, on }),
  code: {
    status: (chat) => call<DeskCode>("desk:code.status", { chat }),
    onChange: (cb) => listen<[string, DeskCode]>("desk:onCode", cb),
    tree: (chat, op) => call<DeskTreeResult>("desk:code.tree", { chat, op }),
  },
  plugins: (chat) => call("desk:plugins", { chat }),
  setPlugin: (chat, id, on) => call<void>("desk:setPlugin", { chat, id, on }),
  capture: () => call("desk:capture"),
  openPanel: (id: PanelId) => {
    call("desk:openPanel", { id }).catch((e: unknown) => console.warn("[synchroDesktop] openPanel:", e));
  },
  togglePanel: (id: PanelId) => {
    call("desk:openPanel", { id, toggle: true })
      .catch((e: unknown) => console.warn("[synchroDesktop] togglePanel:", e));
  },
  showApprovals: () => {
    call("desk:showApprovals").catch((e: unknown) => console.warn("[synchroDesktop] showApprovals:", e));
  },
  pause: () => call<void>("desk:pause"),
  askResume: () => call<boolean>("desk:askResume"),
  onCompose: (cb) => {
    const off = listen<[ComposeRequest]>("desk:onCompose", cb);
    // Nội dung gửi từ nhập nhanh trước khi trang kịp nghe (vừa mở app, vừa tải lại) được giữ ở tiến trình chính.
    call<ComposeRequest[]>("desk:composePull")
      .then((list) => list.forEach((c) => cb(c)))
      .catch((e: unknown) => console.warn("[synchroDesktop] composePull:", e));
    return off;
  },
  turn: (chat) => call<{ device: string } | null>("desk:turn", { chat }),
  signIn: () => call<void>("desk:signIn"),
  openPrivacy: (kind: DeskPermKind) => {
    call("desk:openPrivacy", { kind }).catch((e: unknown) => console.warn("[synchroDesktop] openPrivacy:", e));
  },
  settings: () => call<DeskSettings>("desk:settings"),
  setSettings: (p) => call<DeskSettings>("desk:setSettings", p),
  grants: () => call<DeskGrant[]>("desk:grants"),
  activity: (q) => call<DeskActivity>("desk:activity", q ?? {}),
  exportActivity: (day) => call<boolean>("desk:activity.csv", { day }),
  update: () => call<DeskUpdate>("desk:update"),
  checkUpdate: () => call<DeskUpdate>("desk:update.check"),
  installUpdate: () => call<void>("desk:update.install"),
  onUpdate: (cb) => listen<[DeskUpdate]>("desk:onUpdate", cb),
  mcp,
  machine: {
    state: (chat) => call<DeskMachine>("desk:machine.state", { chat }),
    onChange: (cb) => listen<[]>("desk:onMachine", cb),
    lower: (chat) => call<DeskMachine>("desk:machine.lower", { chat }),
    askFull: (chat) => call<boolean>("desk:machine.ask", { chat }),
    turnOff: () => call<DeskMachine>("desk:machine.off"),
  },
};

if (origin && location.origin === origin) {
  contextBridge.exposeInMainWorld("synchroDesktop", api);
  // CSS của web dùng html[data-desktop] để chừa chỗ cho đèn giao thông, khai vùng kéo cửa sổ, ẩn lời mời tải app;
  // html[data-fullscreen] khi cửa sổ toàn màn hình (không có đèn giao thông, bỏ khoảng chừa).
  let full = false;
  const mark = () => {
    const el = document.documentElement;
    if (!el) return;
    el.setAttribute("data-desktop", "1");
    el.toggleAttribute("data-fullscreen", full);
  };
  const look = (s: DeskStatus) => {
    full = !!s.shell?.fullscreen;
    mark();
  };
  mark();
  document.addEventListener("DOMContentLoaded", mark, { once: true });
  ipcRenderer.on("desk:onStatus", (_e: IpcRendererEvent, s: DeskStatus) => look(s));
  call<DeskStatus>("desk:status").then(look, (e: unknown) => console.warn("[synchroDesktop] trạng thái cửa sổ:", e));
}
