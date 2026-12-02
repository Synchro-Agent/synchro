// Preload của trang cục bộ trong kiểm thử: cùng hình dạng window.synchroLocal mà trang mcpcu dùng.
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("synchroLocal", {
  invoke: (channel: string, payload?: unknown) => ipcRenderer.invoke(channel, payload),
  on: (channel: string, cb: (p: unknown) => void) => {
    const f = (_e: unknown, p: unknown) => cb(p);
    ipcRenderer.on(channel, f);
    return () => ipcRenderer.removeListener(channel, f);
  },
});
