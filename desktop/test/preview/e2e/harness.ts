// Tiến trình chính cho kiểm thử khung Xem trước: cửa sổ, kênh IPC, khay khung và khung Xem trước đều là mã thật của
// app; chỉ cầu nối (quyền thư mục, thư mục nháp, ô soạn tin) là bản tối thiểu.
import { app, nativeTheme, session } from "electron";
import path from "node:path";
import type { CallEnvelope } from "../../../../shared/desktop/protocol";
import type { Core } from "../../../src/agent/core";
import type { ComposeRequest } from "../../../../shared/desktop/webapi";
import type { LocalTool, ShellHooks, ToolCtx } from "../../../src/contracts";
import { Backups } from "../../../src/agent/fs/backup";
import { Changes } from "../../../src/code/changes";
import { Git } from "../../../src/code/git";
import { setLang } from "../../../src/i18n";
import { Ipc } from "../../../src/main/ipc";
import { LOCAL_PARTITION, registerLocalScheme, serveLocal } from "../../../src/main/localproto";
import { PanelRegistry, panelHost } from "../../../src/main/panels";
import { PrefStore } from "../../../src/main/prefs";
import { MainWindow } from "../../../src/main/windows";
import { registerPreview } from "../../../src/preview";

const { HARNESS_DATA = "", HARNESS_DIR = "", HARNESS_WEB = "" } = process.env;
registerLocalScheme();
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
app.setPath("userData", HARNESS_DATA);
const CHAT = "code-1";
const LANG = process.env.HARNESS_LANG === "en" ? "en" : "vi";
const tools = new Map<string, LocalTool>();
const sent: ComposeRequest[] = [];

void app.whenReady().then(() => {
  setLang(LANG);
  app.dock?.hide();
  serveLocal(session.fromPartition(LOCAL_PARTITION), path.join(app.getAppPath(), "dist/ui"));
  const ipc = new Ipc(() => HARNESS_WEB);
  const panels = new PanelRegistry();
  const win = new MainWindow(ipc, new PrefStore(HARNESS_DATA), panels, HARNESS_WEB, { onAway() {}, onLink() {} });
  let chat: string | null = CHAT;
  const state = (lang: "vi" | "en", dark: boolean) => ({ lang, dark, phase: "online", server: "", testServer: false,
    panels: panels.list().map((x) => ({ id: x.id, title: x.title, icon: x.icon })), panel: win.panelOpen(),
    hotkeys: { quick: "", pause: "", quickOk: true, pauseOk: true } });
  ipc.handle("panel:view", ["preview"], () => ({ chat }));
  ipc.handle("shell:state", ["dock"], () => state(LANG, false));
  const hooks = { ipc, lang: () => LANG, compose: (c: ComposeRequest) => void sent.push(c),
    panels: panelHost(panels, { open: (id, arg) => void win.showPanel(id, arg), close: (id) => win.hidePanel(id),
      current: () => win.panelOpen(), guest: (id, v, r, gone) => win.guest(id, v, r, gone),
      fill: (id, on) => win.fillPanel(id, on) }),
  } as unknown as ShellHooks;
  const grant = { id: "g", root: HARNESS_DIR, name: "web", mode: "rw", scope: "chat" };
  const changes = new Changes(path.join(HARNESS_DATA, "changes"), new Git(async () => ({ PATH: process.env.PATH ?? "" })),
    async () => {});
  const at = (c: string) => ({ chat: c, root: HARNESS_DIR });
  const preview = registerPreview(hooks, { registry: { register: (t: LocalTool) => void tools.set(t.def.name, t) },
    grants: { list: () => [grant], views: () => [grant] }, draftDir: () => HARNESS_DATA,
    deny: [], backups: new Backups(path.join(HARNESS_DATA, "backups")), code: { point: (c: string, l: string) =>
      changes.mark(at(c), l), points: (c: string) => changes.points(at(c)), at: (c: string, id: string, f: string) =>
      changes.at(at(c), id, f) } } as unknown as Core);
  app.on("before-quit", () => { win.quitting = true; });
  win.create();
  preview.view(CHAT);
  const main = win.win!;
  // Chủ máy có thể đang dùng màn hình: cửa sổ thử trong suốt, không nhận chuột thật, không giành tiêu điểm.
  main.setOpacity(0);
  main.setIgnoreMouseEvents(true);
  main.setContentSize(1280, 820);
  main.showInactive();
  const ctx = (): ToolCtx => ({ env: { conv: CHAT } as CallEnvelope, signal: new AbortController().signal,
    progress() {}, grants: () => [], draftDir: HARNESS_DATA, resolve: async (p) => p });
  Object.assign(globalThis, { __t: {
    sent, win: main, panels: win,
    view(c: string | null) {
      chat = c;
      preview.view(c);
      ipc.send("preview", "panel:view", { chat: c });
    },
    look([dark, width]: [boolean, number]) {
      nativeTheme.themeSource = dark ? "dark" : "light";
      win.resizePanel(width);
      ipc.send("dock", "shell:state", state(LANG, dark));
    },
    mode(m: "ro" | "rw") { grant.mode = m; },
    available: (n: string) => tools.get(n)!.available!(CHAT),
    async tool(n: string, input: Record<string, unknown>) {
      const c = ctx();
      try {
        const perms = await tools.get(n)!.classify(input, c);
        return { perms, ...await tools.get(n)!.run(input, c) };
      } catch (e) {
        return { content: (e as Error).message, isError: true };
      }
    },
  } });
});
