// MCP cục bộ, tiện ích .mcpb, computer use và tự động hóa ứng dụng. Mọi công cụ đăng ký qua agent.tools.register,
// nên đều đi qua ToolRegistry.invoke của cầu nối (gate → classify → decide → duyệt → run → che bí mật → nhật ký):
// mcpcu không có đường tắt nào chạy công cụ ngoài đó.
import { app, clipboard, globalShortcut, safeStorage, shell } from "electron";
import { homedir } from "node:os";
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import type { DeskPlugin } from "../../../shared/desktop/protocol";
import type { PickedFile } from "../../../shared/desktop/webapi";
import type { AgentHandle, McpcuHandle, ShellHooks } from "../contracts";
import { vaultSigner } from "./common";
import { AppsTool } from "./apps/apps";
import { AppUiTool } from "./apps/appui";
import { AppleScriptTool } from "./apps/applescript";
import { captureRegion } from "./apps/capture";
import { ClipboardTool } from "./apps/clipboard";
import { macAppTools } from "./apps/macapps";
import { NotifyTool } from "./apps/notify";
import { ComputerTool, type FeedItem } from "./cu/cutools";
import { Helper } from "./cu/helper";
import { PermGuard } from "./cu/permguard";
import { Overlay } from "./cu/overlay";
import { ControlState } from "./cu/takeover";
import { SELF_BUNDLES } from "./cu/tiers";
import { TierStore } from "./cu/tierstore";
import { registerLocalIpc } from "./ipc";
import { McpConfigStore } from "./mcp/config";
import { launchSpec, viaLauncher } from "./mcp/install";
import { McpManager } from "./mcp/manager";
import { McpToolBridge } from "./mcp/tools";
import { guardXcodeBridge, registerXcodeBridge } from "./mcp/xcodebridge";
import { FileVault, migrateVault, type SecretBox } from "./mcp/vault";

// Tạm dừng lâu hơn 30 phút thì tắt máy chủ MCP cho đỡ tốn tài nguyên; bỏ tạm dừng thì chạy lại.
const MCP_PAUSE_STOP_MS = 30 * 60_000;
const STOP_HOTKEY = "Control+Command+Escape";

export type McpcuExtra = McpcuHandle & {
  rebind(from: string, to: string): void;
  cuState(): { screen: boolean; ax: boolean };
};

function makeLog(file: string): (m: string) => void {
  return (m: string) => {
    const line = `${new Date().toISOString()} ${m}\n`;
    try {
      mkdirSync(path.dirname(file), { recursive: true });
      appendFileSync(file, line);
    } catch (e) {
      // Không ghi được tệp nhật ký thì in ra stderr, không bỏ mất.
      process.stderr.write(`mcpcu: ${line} (nhật ký lỗi: ${(e as Error).message})\n`);
    }
  };
}

/** Helper nằm ở Contents/MacOS/ của gói app; khi chạy từ mã nguồn thì ở native/helper/build/. */
export function helperPath(): string {
  if (app.isPackaged) return path.join(path.dirname(app.getPath("exe")), "synchro-helper");
  return path.join(app.getAppPath(), "native", "helper", "build", "synchro-helper");
}

/** Node đóng kèm gói app (Contents/Resources/node/node), nếu bản đóng gói có. Không có thì dùng Node của máy. */
function bundledNode(): string | null {
  if (!app.isPackaged) return null;
  const p = path.join(process.resourcesPath, "node", "node");
  return existsSync(p) ? p : null;
}

export function initMcpcu(a: AgentHandle, h: ShellHooks): McpcuExtra {
  const data = app.getPath("userData");
  const log = makeLog(path.join(data, "logs", "mcpcu.log"));
  // Kho bí mật chung của cầu nối nếu có (chuyển một lần những gì kho riêng đã lưu); chưa có thì kho riêng cùng cơ chế
  // (safeStorage + Keychain).
  const ownFile = path.join(data, "mcp", "vault.bin");
  const own = new FileVault(ownFile, safeStorage, log);
  const vault: SecretBox = a.secrets ?? own;
  if (a.secrets) migrateVault(own, a.secrets, ownFile, log);
  const signer = vaultSigner(vault);
  const store = new McpConfigStore(path.join(data, "mcp", "servers.json"), log, signer);
  const tiers = new TierStore(path.join(data, "mcpcu", "apps.json"), log, signer);
  for (const [bad, what] of [
    [store.tampered, h.t("danh sách máy chủ MCP")],
    [tiers.tampered, h.t("danh sách ứng dụng mở khóa")],
  ] as const) {
    if (!bad) continue;
    h.notify({
      title: h.t("Synchro bỏ qua tệp cài đặt bị sửa"),
      body: h.t("Tệp {what} bị sửa ngoài Synchro hoặc chưa kiểm được chữ ký (Keychain khóa), nên chưa được dùng.", {
        what,
      }),
    });
  }
  // Mọi công cụ gọi helper qua PermGuard: thiếu quyền macOS thì chính macOS hỏi lần đầu; đã bị từ chối thì kết quả mang
  // dòng "Mở Cài đặt" cho câu trả lời trong chat. Không có thẻ hay trang cấp quyền nào trong app.
  const raw = new Helper({ bin: helperPath(), selfPid: process.pid, selfBundles: SELF_BUNDLES, log });
  const helper = PermGuard.at(raw, data, log);
  const overlay = new Overlay((lang) => `app://local/overlay/index.html?lang=${lang}`, () => h.lang(), log);
  const perms = { screen: false, ax: false };

  const feedItems: FeedItem[] = [];
  let lastShot: { url: string; width: number; height: number; chat: string | null; at: number } | null = null;
  // Ảnh chụp toàn màn hình chỉ tới đúng khung Màn hình, không tới các khung khác (terminal, tệp…).
  const pushCu = () =>
    h.ipc.send("panels/computer", "mcpcu:cu.feed", {
      items: feedItems.slice(-60),
      shot: lastShot,
      state: control.state(),
    });
  const feed = {
    shot: (s: { data: string; mime: string; width: number; height: number; chat: string | null }) => {
      const url = `data:${s.mime};base64,${s.data}`;
      lastShot = { url, width: s.width, height: s.height, chat: s.chat, at: Date.now() };
      pushCu();
    },
    action: (i: FeedItem) => {
      feedItems.push(i);
      if (feedItems.length > 200) feedItems.splice(0, feedItems.length - 200);
      pushCu();
    },
  };

  const control = new ControlState({
    onStart: () => {
      overlay.show();
      if (!globalShortcut.register(STOP_HOTKEY, () => control.stop("hotkey"))) {
        log("không đăng ký được ⌃⌘Esc (ứng dụng khác đang giữ)");
      }
      helper.call("watch", { on: true }).catch((e: Error) => log(`không bật được theo dõi người dùng: ${e.message}`));
      pushCu();
    },
    onEnd: () => {
      overlay.hide();
      globalShortcut.unregister(STOP_HOTKEY);
      helper.call("watch", { on: false }).catch((e: Error) => log(`không tắt được theo dõi người dùng: ${e.message}`));
      pushCu();
    },
    onStop: (reason) => {
      // Dừng cả việc helper đang làm dở (gõ, kéo), không chỉ thao tác kế tiếp.
      helper.cancel();
      log(`computer use dừng: ${reason}`);
      feed.action({ at: Date.now(), action: "stop", text: reason, ok: false });
      if (reason === "user_input" || reason === "hotkey") {
        h.notify({ title: h.t("Synchro đã dừng điều khiển máy"), body: h.t("Bạn vừa giành lại chuột hoặc bàn phím.") });
      }
    },
  });
  helper.onEvent((e) => {
    if (e.event === "user_input") control.stop("user_input");
  });

  const offs: (() => void)[] = [];
  if (process.platform === "darwin") {
    const cu = new ComputerTool({ helper, tiers, control, feed, skipWindows: () => overlay.windowIds() });
    const apps = new AppsTool(helper, tiers);
    // Ghi chú, Lịch, Lời nhắc, Mail, Ảnh, Nhạc, trình duyệt, Finder, Spotlight: có sẵn, bật sẵn, không cần cài gì.
    const mac = macAppTools({
      helper,
      denyRead: [data],
      finder: { reveal: (p) => shell.showItemInFolder(p), open: apps },
      deny: [data, path.join(homedir(), "Library")],
    });
    for (const t of [
      cu,
      apps,
      new AppUiTool(helper, tiers),
      new AppleScriptTool(helper, tiers, [data]),
      new ClipboardTool(clipboard),
      new NotifyTool(h.notify),
      ...mac,
    ]) {
      offs.push(a.tools.register(t));
    }
  }

  const mgr = new McpManager({
    store,
    log,
    version: app.getVersion(),
    logDir: path.join(data, "mcp", "logs"),
    // Mọi máy chủ chạy qua synchro-helper --exec-disclaimed để không thừa hưởng quyền macOS của Synchro.
    launch: async (c) => {
      await guardXcodeBridge(c);
      const spec = launchSpec(c, vault, await a.loginEnv(), bundledNode());
      const launcher = process.platform === "darwin" && helper.available() ? helperPath() : null;
      if (!launcher) log(`chạy ${c.id} không qua trình khởi chạy (thiếu synchro-helper)`);
      return viaLauncher(spec, launcher);
    },
  });
  const bridge = new McpToolBridge(a.tools, mgr, store);

  const plugins = async (chat: string): Promise<DeskPlugin[]> =>
    store.list().map((c) => {
      const st = mgr.state(c.id);
      const on = store.isOn(c.id, chat);
      const p: DeskPlugin = { id: c.id, name: c.name, kind: c.kind, on, tools: st.tools.length };
      if (st.status === "error" && st.error) p.error = st.error;
      else if (c.disabled) p.error = h.t("Đã tắt");
      return p;
    });
  offs.push(mgr.onChange(() => bridge.sync()));
  offs.push(store.onChange(() => bridge.sync()));
  if (process.platform === "darwin") {
    const env = async () => (await a.loginEnv()) as Record<string, string>;
    offs.push(registerXcodeBridge({ ipc: h.ipc, store, mgr, env }));
  }
  void mgr.startAll();

  // Tạm dừng hoặc khóa máy: dừng computer use ngay (cả việc helper đang làm); máy chủ MCP sống thêm 30 phút rồi tắt.
  // Cầu nối phát trạng thái mỗi khi số thẻ duyệt, mạng hay chế độ đổi, nên chỉ phản ứng khi chuyển qua lại giữa tạm
  // dừng và chạy: một thẻ duyệt mới không được gỡ lần dừng do người dùng bấm ⌃⌘Esc.
  let pauseTimer: NodeJS.Timeout | null = null;
  let stoppedByPause = false;
  const isHalted = (phase: string) => phase === "paused" || phase === "locked";
  let wasHalted = isHalted(a.snapshot().phase);
  if (wasHalted) {
    helper.pause(true);
    control.stop("paused");
  }
  offs.push(
    a.onState((s) => {
      const halted = isHalted(s.phase);
      const changed = halted !== wasHalted;
      wasHalted = halted;
      if (!changed) return;
      if (halted) {
        helper.pause(true);
        control.stop("paused");
        if (!pauseTimer && !stoppedByPause) {
          pauseTimer = setTimeout(() => {
            pauseTimer = null;
            stoppedByPause = true;
            void mgr.stopAll();
          }, MCP_PAUSE_STOP_MS);
        }
        return;
      }
      helper.pause(false);
      control.clearPause();
      if (pauseTimer) clearTimeout(pauseTimer);
      pauseTimer = null;
      if (stoppedByPause) {
        stoppedByPause = false;
        void mgr.startAll();
      }
    }),
  );

  const refreshPerms = async () => {
    if (!helper.available()) return;
    try {
      Object.assign(perms, await helper.call<{ screen: boolean; ax: boolean }>("perms", {}, { timeoutMs: 5000 }));
    } catch (e) {
      log(`không đọc được quyền macOS: ${(e as Error).message}`);
    }
  };
  void refreshPerms();

  const capture = async (): Promise<PickedFile | null> => captureRegion(log);

  registerLocalIpc({
    a,
    h,
    helper,
    guard: helper,
    store,
    mgr,
    vault,
    control,
    log,
    plugins,
    capture,
    refreshPerms,
    perms,
    data,
  });
  h.panels.register({
    id: "computer",
    title: h.t("Màn hình"),
    icon: "Monitor",
    url: "app://local/panels/computer/index.html",
    order: 30,
  });
  const handle: McpcuExtra = {
    plugins,
    setPlugin: async (chat, id, on) => store.setChat(chat, id, on),
    capture,
    rebind: (from, to) => store.rebind(from, to),
    cuState: () => ({ ...perms }),
    shutdown: async () => {
      control.end();
      overlay.hide();
      for (const off of offs) off();
      bridge.unregisterAll();
      if (pauseTimer) clearTimeout(pauseTimer);
      await mgr.stopAll();
      helper.stop();
    },
  };
  return handle;
}
