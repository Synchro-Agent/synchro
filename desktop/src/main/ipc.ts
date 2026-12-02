// Mọi kênh IPC của app đi qua đây. Mỗi lời gọi được kiểm: đến từ webContents app đã đăng ký, từ khung chính (không từ
// iframe), và URL của khung đó đúng vùng: trang web của máy chủ chỉ gọi được kênh "desk:*"; kênh cục bộ chỉ nhận view
// app://local/<view>/ có trong danh sách. Nhờ vậy trang web (kể cả bị XSS) không gõ được vào terminal, không trả lời
// được thẻ duyệt.
import { ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type MessagePortMain, type WebContents } from "electron";
import type { LocalIpc } from "../contracts";
import { LOCAL_HOST, LOCAL_SCHEME } from "./localproto";

export type Zone = { zone: "web" } | { zone: "local"; view: string };

/** Vùng của một URL khung: trang của máy chủ đã cấu hình, hay view cục bộ (đường dẫn thư mục,
  vd. "panels/terminal"). */
export function zoneOf(raw: string, webOrigin: string): Zone | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol === `${LOCAL_SCHEME}:` && u.host === LOCAL_HOST) {
    const parts = u.pathname.split("/").filter(Boolean);
    // Bỏ tên tệp (index.html, general.html…): view là thư mục chứa trang.
    if (parts.length && /\.[a-z0-9]+$/i.test(parts[parts.length - 1])) parts.pop();
    return parts.length ? { zone: "local", view: parts.join("/") } : null;
  }
  if (u.origin === webOrigin) return { zone: "web" };
  return null;
}

/**
 * View có thuộc danh sách cho phép không. Một mục khớp chính view đó và các view con ("panels" khớp
 * "panels/files"); tên ngắn của khung khớp đường dẫn đầy đủ ("terminal" khớp "panels/terminal").
 */
export function viewMatches(view: string, allowed: readonly string[]): boolean {
  return allowed.some((a) => view === a || view.startsWith(a + "/") || view === "panels/" + a);
}

const CHANNEL_RE = /^[a-z][\w.:-]{0,63}$/i;

/** Kênh desk:* nhận vùng web và các view được liệt kê; kênh khác chỉ nhận view được liệt kê. */
export function callAllowed(channel: string, views: readonly string[], z: Zone | null): boolean {
  if (!z || !CHANNEL_RE.test(channel)) return false;
  if (z.zone === "web") return channel.startsWith("desk:") && views.includes("web");
  return viewMatches(z.view, views);
}

export type Sender = { wc: Pick<WebContents, "id">; frameUrl: string; isMain: boolean };

export class Ipc implements LocalIpc {
  // webContents.id → view ("web", "dock", "panels/terminal"…). Lời gọi từ webContents lạ (cửa sổ do trang tự mở…)
  // bị từ chối.
  private views = new Map<number, { wc: WebContents; view: string }>();
  private channels = new Set<string>();

  constructor(private webOrigin: () => string) {}

  /** Gắn tên view cho một webContents app tạo ra; tự gỡ khi webContents bị hủy. */
  register(wc: WebContents, view: string): void {
    const id = wc.id;
    this.views.set(id, { wc, view });
    wc.once("destroyed", () => this.views.delete(id));
  }

  has(channel: string): boolean {
    return this.channels.has(channel);
  }

  /** Lời gọi kênh channel từ khung s có được phép không (mọi handle / onPort đều qua đây). */
  allows(channel: string, views: readonly string[], s: Sender): boolean {
    const reg = this.views.get(s.wc.id)?.view;
    if (!reg || !s.isMain) return false;
    const z = zoneOf(s.frameUrl, this.webOrigin());
    // URL thật của khung phải khớp tên view đã gắn: view cục bộ bị điều hướng sang chỗ khác thì mất quyền của nó.
    if (!z || (z.zone === "web" ? reg !== "web" : !viewMatches(z.view, [reg]))) return false;
    return callAllowed(channel, views, z);
  }

  private sender(e: IpcMainInvokeEvent | IpcMainEvent): Sender | null {
    const f = e.senderFrame;
    if (!f) return null;
    return { wc: e.sender, frameUrl: f.url, isMain: f === e.sender.mainFrame };
  }

  handle(channel: string, views: string[], fn: (payload: unknown) => unknown | Promise<unknown>): void {
    if (this.channels.has(channel)) throw new Error(`Kênh ${channel} đã được đăng ký`);
    this.channels.add(channel);
    ipcMain.handle(channel, async (e, payload: unknown) => {
      const s = this.sender(e);
      if (!s || !this.allows(channel, views, s)) {
        console.warn(`[ipc] từ chối ${channel} từ ${s?.frameUrl ?? "khung đã đóng"}`);
        throw new Error("Không được phép");
      }
      return fn(payload);
    });
  }

  /** Như handle, nhưng bỏ qua nếu nhóm khác đã đăng ký kênh này: shell chỉ có bản mặc định dựa trên AgentHandle. */
  handleDefault(channel: string, views: string[], fn: (payload: unknown) => unknown | Promise<unknown>): void {
    if (!this.channels.has(channel)) this.handle(channel, views, fn);
  }

  /** Nhận MessagePort từ view cục bộ (terminal nối PtyHost…), cùng kiểm tra như handle. */
  onPort(channel: string, views: string[], fn: (port: MessagePortMain, payload: unknown) => void): void {
    if (this.channels.has(channel)) throw new Error(`Kênh ${channel} đã được đăng ký`);
    this.channels.add(channel);
    ipcMain.on(channel, (e, payload: unknown) => {
      const s = this.sender(e);
      const port = e.ports[0];
      if (!port) return;
      if (!s || !this.allows(channel, views, s)) {
        console.warn(`[ipc] từ chối cổng ${channel} từ ${s?.frameUrl ?? "khung đã đóng"}`);
        port.close();
        return;
      }
      fn(port, payload);
    });
  }

  /** Gửi cho mọi view cục bộ (không gửi trang web): ngôn ngữ, những gì mọi trang của app cần biết. */
  sendLocal(channel: string, payload: unknown): void {
    for (const { wc, view } of this.views.values()) {
      if (view !== "web" && !wc.isDestroyed()) wc.send(channel, payload);
    }
  }

  send(view: string, channel: string, payload: unknown): void {
    for (const { wc, view: v } of this.views.values()) {
      if ((v === view || viewMatches(v, [view])) && !wc.isDestroyed()) wc.send(channel, payload);
    }
  }
}
