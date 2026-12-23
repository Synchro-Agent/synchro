// Preload của view cục bộ (app://local): kênh IPC chung cho khay khung, khung, tấm duyệt, màn hình chào. Tiến trình
// chính kiểm từng kênh theo view (ipc.ts); preload chỉ chặn sớm tên kênh lạ và không lộ gì cho trang không phải
// app://local.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type { SynchroLocal } from "./localapi";

const CHANNEL_RE = /^[a-z][\w.:-]{0,63}$/i;
// Ngôn ngữ lúc mở do tiến trình chính truyền qua đối số (trang vẽ ngay đúng tiếng), sau đó theo sự kiện shell:look. Đối
// số không đổi theo khi trang tải lại vì đổi ngôn ngữ, nên lần tải đó mang ngôn ngữ mới trên địa chỉ (?lang=).
const LANG_ARG = "--synchro-lang=";
const langArg = process.argv.find((a) => a.startsWith(LANG_ARG))?.slice(LANG_ARG.length);
let curLang: "vi" | "en" = (new URLSearchParams(location.search).get("lang") ?? langArg) === "en" ? "en" : "vi";
ipcRenderer.on("shell:look", (_e: IpcRendererEvent, l: unknown) => {
  if (l === "vi" || l === "en") curLang = l;
});
const ok = (c: unknown): c is string => typeof c === "string" && CHANNEL_RE.test(c);

const local: SynchroLocal = {
  invoke(channel: string, payload?: unknown): Promise<unknown> {
    if (!ok(channel)) return Promise.reject(new Error("Kênh không hợp lệ"));
    return ipcRenderer.invoke(channel, payload);
  },
  on(channel: string, cb: (payload: unknown) => void): () => void {
    if (!ok(channel)) return () => {};
    const h = (_e: IpcRendererEvent, payload: unknown) => cb(payload);
    ipcRenderer.on(channel, h);
    return () => {
      ipcRenderer.removeListener(channel, h);
    };
  },
  /**
   * Mở một MessagePort tới tiến trình chính (terminal nối PtyHost…). MessagePort không đi qua contextBridge được, nên
   * đầu bên trang được chuyển bằng window.postMessage kèm mã: trang nghe sự kiện message có data.synchroPort === mã trả
   * về.
   */
  openPort(channel: string, payload?: unknown): string {
    if (!ok(channel)) throw new Error("Kênh không hợp lệ");
    const token = `${channel}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2)}`;
    const { port1, port2 } = new MessageChannel();
    ipcRenderer.postMessage(channel, payload ?? null, [port2]);
    window.postMessage({ synchroPort: token }, location.origin, [port1]);
    return token;
  },
  platform: process.platform,
  lang: () => curLang,
  theme: () => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
};

if (location.protocol === "app:" && location.host === "local") {
  contextBridge.exposeInMainWorld("synchroLocal", local);
}

export type { SynchroLocal };
