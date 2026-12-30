// Tiến trình chính giả cho kiểm thử Electron: dựng đúng ShellHooks và AgentHandle tối thiểu (registry có đường
// classify → run như cầu nối), gọi initMcpcu thật, phục vụ trang cục bộ qua app://local. Không phải mã của app.
// Kênh desk:* của trang web gọi thẳng qua ipcCall (trang Connectors thật nằm ở web, kiểm ở bài thử của web).
import { app, BrowserWindow, ipcMain, net, protocol } from "electron";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { CallEnvelope } from "../../../../shared/desktop/protocol";
import type { AgentHandle, AgentSnapshot, LocalTool, ShellHooks, ToolCtx } from "../../../src/contracts";
import { VI2EN } from "../../../src/i18n/mcpcu";
import { initMcpcu } from "../../../src/mcpcu/index";

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);
const UI = process.env.HARNESS_UI ?? "";
const LANG = process.env.HARNESS_LANG === "en" ? "en" : "vi";
app.setPath("userData", process.env.HARNESS_DATA ?? "");

const tools = new Map<string, LocalTool>();
const handlers = new Map<string, (p: unknown) => unknown>();
const notes: { title: string; body: string }[] = [];
// Mục Cài đặt của trang Synchro mà mcpcu yêu cầu mở (liên kết synchro://mcpb mở Connectors).
const settings: string[] = [];
const panels: string[] = [];
let state: AgentSnapshot = { phase: "online", device: null, user: null, pending: 0, server: "", mode: "ask" };
const stateCbs = new Set<(s: AgentSnapshot) => void>();
let halt = new AbortController();

function env(o: Partial<CallEnvelope>): CallEnvelope {
  return {
    v: 1,
    id: o.id ?? `c${Math.random()}`,
    uid: "u",
    device: "d",
    conv: o.conv ?? "c1",
    turn: o.turn ?? "t1",
    origin: "desktop",
    tool: o.tool ?? "",
    input: {},
    taint: false,
    iat: Date.now(),
    exp: Date.now() + 60_000,
    mac: "",
  };
}

function ctx(e: CallEnvelope): ToolCtx {
  return {
    env: e,
    signal: halt.signal,
    progress: () => undefined,
    grants: () => [],
    draftDir: app.getPath("temp"),
    resolve: async (p) => p,
  };
}

const agent: AgentHandle = {
  view: () => {},
  snapshot: () => state,
  onState: (cb) => {
    stateCbs.add(cb);
    return () => stateCbs.delete(cb);
  },
  pause: () => {
    state = { ...state, phase: "paused" };
    halt.abort();
    for (const cb of stateCbs) cb(state);
  },
  resume: () => {
    state = { ...state, phase: "online" };
    halt = new AbortController();
    for (const cb of stateCbs) cb(state);
  },
  tools: {
    register: (t) => {
      tools.set(t.def.name, t);
      return () => tools.delete(t.def.name);
    },
    list: () => [...tools.values()].map((t) => t.def),
  },
  grants: {
    add: async () => {
      throw new Error("không dùng trong kiểm thử");
    },
    list: () => [],
    remove: () => undefined,
    rebind: () => undefined,
    onChange: () => () => undefined,
  },
  loginEnv: async () => ({ ...process.env }),
  haltSignal: () => halt.signal,
  shutdown: async () => undefined,
};

// View = thư mục của trang ("settings/extensions", "panels/computer"), khớp như Ipc.viewMatches của shell.
function viewOf(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== "app:" || u.host !== "local") return null;
    return u.pathname.replace(/^\/+/, "").replace(/\/[^/]*$/, "");
  } catch (e) {
    console.error(`harness: URL lạ ${url}: ${(e as Error).message}`);
    return null;
  }
}

function viewMatches(view: string, allowed: readonly string[]): boolean {
  const short = (a: string) => view === `panels/${a}` || view === `settings/${a}`;
  return allowed.some((a) => view === a || view.startsWith(a + "/") || short(a));
}

function open(url: string): void {
  const w = new BrowserWindow({
    width: 900,
    height: 760,
    // Cửa sổ thử không hiện lên màn hình của người đang dùng máy; Playwright vẫn chụp được trang.
    show: false,
    webPreferences: { preload: path.join(__dirname, "preload.js"), sandbox: true, contextIsolation: true },
  });
  void w.loadURL(url);
}

const hooks: ShellHooks = {
  compose: () => {},
  panels: {
    register: (p) => void panels.push(`${p.id}:${p.url}`),
    open: () => undefined,
    close: () => undefined,
    current: () => null,
    fill: () => undefined,
    guest: () => undefined,
  },
  settings: { open: (page) => void settings.push(page ?? "") },
  ipc: {
    handle: (channel, views, fn) => {
      handlers.set(channel, fn);
      ipcMain.handle(channel, (e, payload) => {
        const v = viewOf(e.senderFrame?.url ?? "");
        if (!v || !viewMatches(v, views)) throw new Error(`kênh ${channel} không mở cho ${v}`);
        return fn(payload);
      });
    },
    onPort: () => undefined,
    send: (view, channel, payload) => {
      for (const w of BrowserWindow.getAllWindows()) {
        const v = viewOf(w.webContents.getURL());
        if (v && viewMatches(v, [view])) w.webContents.send(channel, payload);
      }
    },
  },
  links: { on: () => undefined },
  mainWindow: () => BrowserWindow.getAllWindows()[0] ?? null,
  web: () => null,
  showApproval: () => undefined,
  notify: (o) => void notes.push(o),
  t: (s, vars) => {
    let out = LANG === "en" ? (VI2EN[s] ?? s) : s;
    for (const [k, v] of Object.entries(vars ?? {})) out = out.split(`{${k}}`).join(String(v));
    return out;
  },
  lang: () => LANG,
  server: () => "http://127.0.0.1:1",
};

async function invoke(name: string, input: Record<string, unknown>, o: Partial<CallEnvelope> = {}) {
  const t = tools.get(name);
  if (!t) throw new Error(`không có công cụ ${name}`);
  const e = env({ ...o, tool: name });
  let specs;
  try {
    specs = await t.classify(input, ctx(e));
  } catch (err) {
    return { error: (err as Error).message };
  }
  const blocked = specs.find((s) => s.blocked);
  if (blocked) return { blocked: blocked.blocked, specs };
  try {
    return { specs, result: await t.run(input, ctx(e)) };
  } catch (err) {
    return { specs, error: (err as Error).message };
  }
}

// Gọi thẳng run (bỏ qua classify) để kiểm lớp chặn bên trong công cụ, độc lập với app đang ở trước trên máy kiểm.
async function runOnly(name: string, input: Record<string, unknown>, o: Partial<CallEnvelope> = {}) {
  const t = tools.get(name);
  if (!t) throw new Error(`không có công cụ ${name}`);
  try {
    return { result: await t.run(input, ctx(env({ ...o, tool: name }))) };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

Object.assign(globalThis, {
  __h: {
    runOnly,
    names: () => [...tools.keys()],
    available: (name: string, conv: string) =>
      (tools.get(name) as (LocalTool & { available?: (c: string) => boolean }) | undefined)?.available?.(conv),
    invoke,
    ipcCall: (channel: string, payload: unknown) => handlers.get(channel)?.(payload),
    notes: () => notes,
    panels: () => panels,
    settings: () => [...settings],
    open,
    pause: () => agent.pause("tray"),
    // Cầu nối phát trạng thái khi chỉ số thẻ duyệt đổi (không đổi pha): mcpcu không được coi đó là bỏ tạm dừng.
    bump: () => {
      state = { ...state, pending: state.pending + 1 };
      for (const cb of stateCbs) cb(state);
    },
    resume: () => agent.resume({ brand: "gesture", at: Date.now() }),
  },
});

app.whenReady().then(() => {
  protocol.handle("app", (req) => {
    const u = new URL(req.url);
    const file = path.join(UI, decodeURIComponent(u.pathname));
    if (u.host !== "local" || !file.startsWith(UI + path.sep)) return new Response("", { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  initMcpcu(agent, hooks);
  open(`app://local/panels/computer/index.html?lang=${LANG}`);
});
app.on("window-all-closed", () => undefined);
