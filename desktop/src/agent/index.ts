// Cầu nối của tiến trình chính: nối lõi (core.ts) với Electron. Chỉ tệp này nhập "electron" trong phần agent.
// - Kho bí mật: safeStorage (khóa mã hóa trong Keychain). Khóa máy / ngủ / đổi người dùng: powerMonitor → tạm dừng
//   (R3).
// - Terminal: PtyHost chạy trong utilityProcess riêng. Thùng rác: shell.trashItem. Lệnh sudo: hộp xác nhận gốc (R7).
// - Kênh cho trang web (desk:*) chỉ trả trạng thái, danh sách thư mục, nhật ký hoạt động, công cụ của lượt; không kênh
//   nào đọc tệp, gõ vào terminal, trả lời thẻ duyệt hay bỏ tạm dừng (R8, R9). Thẻ duyệt chỉ gửi tới view cục bộ
//   "approval", kèm vé. Nới quyền từ trang (tắt "Hỏi trước khi thao tác", cho phép từ thiết bị khác) phải qua hộp xác
//   nhận gốc.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { app, dialog, net, powerMonitor, safeStorage, session, shell, utilityProcess } from "electron";
import WebSocket from "ws";
import type { DeskPlugin } from "../../../shared/desktop/protocol";
import type { DeskActivity, DeskGrant, FolderChip } from "../../../shared/desktop/webapi";
import type { AgentHandle, PermSpec, SecretStore, ShellHooks } from "../contracts";
import type { CardView } from "./approvals";
import type { Http, WsLike } from "./channel";
import { Core, deviceName } from "./core";
import { loginEnv } from "./loginenv";
import { screenLockedNow } from "./screenlock";
import { bridgeEn } from "../i18n/bridge";
import { registerCodeChannels } from "../code/channels";
import { registerPreview } from "../preview";
import { makeXcode, registerXcode } from "../xcode";
import { isChatId, isCodeKey, isDraftKey } from "../chatkeys";
import type { Mode } from "./policy";
import type { Transport } from "./shell/ptyclient";
import { openSsh, sshHosts, sshTarget } from "./shell/ssh";

export { localGesture, pickedPath, trustMinters } from "./brands";

const PARTITION = "persist:synchro";
const serverOf = (h: ShellHooks) => h.server().replace(/\/$/, "");

// Tệp tích hợp shell phải nằm ngoài app.asar: zsh/bash là tiến trình riêng, không đọc được bên trong asar.
function installScripts(): string {
  // bundle.mjs chép mọi tệp không phải .ts của src/ sang dist/main giữ nguyên đường dẫn.
  const src = path.join(__dirname, "agent", "shell", "scripts");
  const dst = path.join(app.getPath("userData"), "shell-integration", app.getVersion());
  const copy = (from: string, to: string) => {
    fs.mkdirSync(to, { recursive: true });
    for (const e of fs.readdirSync(from, { withFileTypes: true })) {
      const a = path.join(from, e.name);
      const b = path.join(to, e.name);
      if (e.isDirectory()) copy(a, b);
      else fs.writeFileSync(b, fs.readFileSync(a));
    }
  };
  if (!fs.existsSync(path.join(dst, "zsh", ".zshrc"))) copy(src, dst);
  return dst;
}

async function cookieHeader(server: string) {
  const list = await session.fromPartition(PARTITION).cookies.get({ url: server });
  return list.map((c) => `${c.name}=${c.value}`).join("; ");
}

function makeHttp(server: string): Http {
  return async (p, body, o = {}) => {
    const headers: Record<string, string> = { "content-type": "application/json", ...(o.headers ?? {}) };
    // Cookie của view web chỉ gửi khi cần (ghép nối), và không kèm Origin: máy chủ nhận nhờ X-Synchro-Desktop.
    if (o.cookie) headers.cookie = await cookieHeader(server);
    const r = await net.fetch(server + p, {
      method: "POST",
      headers,
      body: JSON.stringify(body ?? {}),
      credentials: "omit",
    });
    let json: Record<string, unknown> | null = null;
    try {
      json = (await r.json()) as Record<string, unknown>;
    } catch (e) {
      console.error("[agent] trả lời không phải JSON:", p, r.status, (e as Error).message);
    }
    return { status: r.status, json };
  };
}

function ptyTransport(onExit: () => void): Transport {
  const child = utilityProcess.fork(path.join(__dirname, "ptyhost.process.js"), [], {
    serviceName: "Synchro Terminal",
    stdio: "inherit",
  });
  child.on("exit", (code) => {
    console.error("[agent] PtyHost thoát:", code);
    onExit();
  });
  return {
    send: (m) => child.postMessage(m),
    onMessage: (f) => child.on("message", (m) => f(m as never)),
    kill: () => child.kill(),
  };
}

async function findRg(): Promise<string | null> {
  const env = await loginEnv();
  for (const d of (env.PATH ?? "").split(":")) {
    const p = path.join(d, "rg");
    if (d && fs.existsSync(p)) return p;
  }
  return null;
}

export type PolicyView = { ask: boolean; remote: boolean; rules: number; tampered: boolean };
export type PolicyPatch = { ask?: boolean; remote?: boolean; forgetRules?: boolean };

// Ngoài hợp đồng AgentHandle: kho bí mật dùng chung cho mcpcu (giá trị nhạy cảm của tiện ích MCP) và nguồn plugin /
// quyền computer use cho manifest. Shell nối setManifestSource sau initMcpcu. policy / setPolicy: phần quyền của mục
// "Máy Mac này" trong Cài đặt của trang Synchro.
export type AgentExtra = AgentHandle & {
  secrets: SecretStore;
  policy(): PolicyView;
  setPolicy(p: PolicyPatch): Promise<PolicyView>;
  setManifestSource(src: {
    plugins(chat: string): Promise<DeskPlugin[]>;
    cu(): { screen: boolean; ax: boolean };
  }): void;
};

export function createAgent(h: ShellHooks): AgentExtra {
  const server = serverOf(h);
  const tr = (s: string) => (h.lang() === "en" ? bridgeEn(s) : s);
  const showCard = (c: CardView) => {
    h.ipc.send("approval", "approval:card", c);
    h.showApproval(c.chat);
    const win = h.mainWindow();
    if (!win || !win.isVisible() || !win.isFocused()) {
      const title = tr("Synchro cần bạn duyệt: {title}").replace("{title}", tr(c.items[0]?.title ?? ""));
      h.notify({ title, body: c.items[0]?.target ?? "", chat: c.chat ?? undefined });
    }
  };
  const confirmElevated = async (spec: PermSpec) => {
    const win = h.mainWindow();
    const o = {
      type: "warning" as const,
      buttons: [tr("Chạy lệnh"), tr("Hủy")],
      defaultId: 1,
      cancelId: 1,
      message: tr("Lệnh này cần quyền quản trị. Bạn sẽ tự nhập mật khẩu trong khung Terminal."),
      detail: spec.detail.slice(0, 2000),
    };
    const r = win ? await dialog.showMessageBox(win, o) : await dialog.showMessageBox(o);
    return r.response === 0;
  };
  // pty() chỉ được gọi khi lần đầu cần Terminal, lúc đó core đã khởi tạo xong.
  const core: Core = new Core({
    dataDir: app.getPath("userData"),
    server,
    cipher: {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: (s) => safeStorage.encryptString(s),
      decrypt: (b) => safeStorage.decryptString(b),
    },
    http: makeHttp(server),
    ws: (url) =>
      new WebSocket(url, {
        headers: { "User-Agent": `SynchroDesktop/${app.getVersion()}` },
        maxPayload: 8 * 1048576,
      }) as unknown as WsLike,
    pty: () => ptyTransport(() => core.ptyDied("Tiến trình Terminal vừa dừng; lệnh sau sẽ mở lại.")),
    scripts: installScripts(),
    trash: (p) => shell.trashItem(p),
    ui: {
      show: showCard,
      hide: (id) => h.ipc.send("approval", "approval:hide", { id }),
      changed: (n) => app.dock?.setBadge(n ? String(n) : ""),
    },
    confirmElevated,
    meta: { name: deviceName(), os: `macOS ${os.release()}`, arch: process.arch, app: app.getVersion() },
    // sudo -K không bao giờ hỏi mật khẩu (-n để chắc không chờ nhập): chỉ xóa dấu đã nhớ của người dùng này.
    sudoReset: () =>
      new Promise<void>((ok, fail) => {
        execFile("/usr/bin/sudo", ["-n", "-K"], { timeout: 5000 }, (e) => (e ? fail(e) : ok()));
      }),
    rg: findRg,
    lang: () => h.lang(),
  });

  // R3: khóa máy, ngủ, đổi người dùng macOS → tạm dừng; mở khóa → tiếp tục (chỉ khi lý do là khóa máy).
  powerMonitor.on("lock-screen", () => core.pause.lock());
  powerMonitor.on("unlock-screen", () => core.pause.unlock());
  powerMonitor.on("suspend", () => core.pause.lock());
  powerMonitor.on("user-did-resign-active", () => core.pause.lock());
  powerMonitor.on("user-did-become-active", () => core.pause.unlock());
  // Máy không đặt khóa màn hình thì thức dậy không có unlock-screen: hỏi macOS màn hình còn khóa không.
  powerMonitor.on("resume", () => {
    if (powerMonitor.getSystemIdleState(1) !== "locked") core.pause.unlock();
  });

  // Tài khoản đang đăng nhập trong view web (R1): đọc lại mỗi khi cookie phiên đổi.
  const refreshWho = async () => {
    try {
      const c = await cookieHeader(server);
      const r = await net.fetch(`${server}/api/auth/me`, { headers: { cookie: c }, credentials: "omit" });
      const j = (await r.json()) as { user?: { id?: string; email?: string } | null };
      core.setWho(j.user?.id ? { id: j.user.id, email: String(j.user.email ?? "") } : null);
    } catch (e) {
      console.error("[agent] đọc tài khoản đang đăng nhập:", (e as Error).message);
    }
  };
  session.fromPartition(PARTITION).cookies.on("changed", (_e, c) => {
    if (c.name === "synchro_session") void refreshWho();
  });
  // App mở khi máy đang khóa không nhận lock-screen: hỏi macOS trước khi nối, mở khóa sau đó vẫn tới qua unlock-screen.
  const lockedAtStart = screenLockedNow().then((locked) => {
    if (locked) core.pause.lock();
  });
  void Promise.all([refreshWho(), lockedAtStart]).then(() => core.start());

  // Liên kết sâu synchro://signin?h=…&code=…: đổi mã lấy phiên cho view web, rồi tải lại view web.
  h.links.on("signin", async (u) => {
    const hh = u.searchParams.get("h") ?? "";
    const code = u.searchParams.get("code") ?? "";
    if (!/^[\w-]{10,64}$/.test(hh) || !/^[\w-]{20,80}$/.test(code)) return;
    try {
      const r = await core.signin.finish(makeHttp(server), hh, code);
      await session.fromPartition(PARTITION).cookies.set({
        url: server,
        name: r.cookie.name,
        value: r.cookie.value,
        httpOnly: true,
        secure: server.startsWith("https:"),
        sameSite: "lax",
        expirationDate: Date.now() / 1000 + r.cookie.maxAge,
      });
      core.setWho(r.user);
      // Người dùng vừa đăng nhập có chủ đích: nối máy này với tài khoản ngay (kể cả máy vừa bị gỡ ở trang web).
      core.autoPair(true);
      h.web()?.reload();
    } catch (e) {
      h.notify({ title: tr("Chưa đăng nhập được"), body: (e as Error).message });
    }
  });

  registerChannels(h, core);
  registerFolderChannels(h, core);
  registerCodeChannels(h, core);
  const xcode = makeXcode(core, app.getPath("userData"), installScripts());
  const viewXcode = registerXcode(h, core, xcode);
  const preview = registerPreview(h, core);
  registerPanels(h);

  const policyView = () => ({
    ask: core.policy.mode !== "auto",
    remote: core.policy.remote,
    rules: core.policy.listRules().length,
    tampered: core.policy.tampered,
  });
  // Trang web chỉ siết quyền ngay; nới quyền cần người dùng bấm trong hộp thoại gốc (trang bị XSS không bấm thay được).
  const confirmLoosen = async (message: string, detail: string, ok: string) => {
    const win = h.mainWindow();
    const o = { type: "warning" as const, buttons: [tr("Hủy"), tr(ok)], defaultId: 0, cancelId: 0,
      message: tr(message), detail: tr(detail) };
    const r = win ? await dialog.showMessageBox(win, o) : await dialog.showMessageBox(o);
    return r.response === 1;
  };
  const setPolicy = async (p: PolicyPatch) => {
    if (p.ask === true && core.policy.mode === "auto") core.setMode("ask");
    if (p.ask === false && core.policy.mode !== "auto") {
      const yes = await confirmLoosen("Tắt Hỏi trước khi thao tác?",
        "Synchro sẽ làm việc trên máy này mà không hỏi lại, trừ ngay sau khi vừa đọc nội dung từ web hay email. Xóa "
          + "tệp vẫn đi vào Thùng rác, xóa vĩnh viễn luôn hỏi trước.", "Tắt");
      if (yes) core.setMode("auto");
    }
    if (p.remote === false) core.setRemote(false);
    if (p.remote === true && !core.policy.remote) {
      const yes = await confirmLoosen("Cho phép dùng máy này từ thiết bị khác?",
        "Đoạn chat mở trên điện thoại hay máy khác của bạn sẽ làm việc trên máy Mac này mà không hỏi lại ở đây. "
          + "Việc nguy hiểm (xóa vĩnh viễn, quyền quản trị, tệp bí mật, gửi thư) vẫn chờ bạn duyệt trên máy Mac này.",
        "Cho phép");
      if (yes) core.setRemote(true);
    }
    if (p.forgetRules) {
      for (const r of core.policy.listRules()) core.policy.removeRule(r.key);
      core.policy.clearSession();
    }
    core.emit();
    return policyView();
  };

  const handle: AgentExtra = {
    policy: policyView,
    setPolicy,
    secrets: {
      get: (n) => core.vault.get(`ext:${n}`),
      set: (n, v) => core.vault.set(`ext:${n}`, v),
      remove: (n) => core.vault.remove(`ext:${n}`),
      names: () =>
        core.vault
          .names()
          .filter((n) => n.startsWith("ext:"))
          .map((n) => n.slice(4)),
    },
    setManifestSource: (src) => {
      core.plugins = (chat) => src.plugins(chat);
      core.cu = () => src.cu();
    },
    snapshot: () => core.snapshot(),
    onState: (cb) => core.onState(cb),
    pause: (by) => core.doPause(by),
    resume: (g) => {
      core.pause.resume(g);
    },
    view: (chat) => {
      core.code.follow(chat);
      viewXcode(chat);
      preview.view(chat);
    },
    tools: core.registry,
    grants: core.grants,
    loginEnv: () => loginEnv(),
    haltSignal: () => core.pause.signal(),
    shutdown: async () => {
      preview.close();
      await xcode.sims.stopAll({ drivers: true });
      await core.shutdown();
    },
  };
  return handle;
}

function registerPanels(h: ShellHooks) {
  const tr = (s: string) => (h.lang() === "en" ? bridgeEn(s) : s);
  h.panels.register({
    id: "terminal",
    title: tr("Terminal"),
    icon: "terminal",
    url: "app://local/panels/terminal/index.html",
    order: 10,
  });
  h.panels.register({
    id: "files",
    title: tr("Tệp"),
    icon: "folder",
    url: "app://local/panels/files/index.html",
    order: 20,
  });
  h.panels.register({
    id: "diff",
    title: tr("Thay đổi"),
    icon: "diff",
    url: "app://local/panels/diff/index.html",
    order: 15,
  });
}

const str = (v: unknown, n = 200) => (typeof v === "string" ? v.slice(0, n) : "");
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/**
 * Thư mục kết nối với đoạn chat (trang web): quét lại trước mỗi lượt, mở trong Finder, cho thấy tệp bí mật. Chỉ trên
 * thư mục đã cấp cho đúng đoạn chat đó; bật tệp bí mật là nới quyền nên phải qua hộp gốc mà trang không bấm thay được.
 */
function registerFolderChannels(h: ShellHooks, core: Core) {
  const tr = (s: string) => (h.lang() === "en" ? bridgeEn(s) : s);
  const chatKey = (p: unknown) => {
    const c = str(obj(p).chat, 80);
    if (!isDraftKey(c) && !isChatId(c) && !isCodeKey(c)) throw new Error("Mã đoạn chat không hợp lệ");
    return c;
  };
  h.ipc.handle("desk:folders.scan", ["web"], (p) => core.scanFolders(chatKey(p)));
  h.ipc.handle("desk:folders.reveal", ["web"], async (p) => {
    const g = core.grants.find(chatKey(p), str(obj(p).id, 40));
    if (!g) return;
    // openPath trên một gói (.app, thư mục macOS coi là tệp) là chạy nó: chỉ mở thẳng thư mục thường, còn lại thì
    // chỉ cho thấy trong Finder.
    const plain = await fs.promises.stat(g.root).then((s) => s.isDirectory(), (e: NodeJS.ErrnoException) => {
      console.warn("[agent] thư mục không còn:", g.root, e.code);
      return false;
    });
    if (!plain || /\.(?:app|bundle|framework|plugin|kext|pkg|mpkg|prefPane|appex|workflow)$/i.test(g.root)) {
      shell.showItemInFolder(g.root);
      return;
    }
    const err = await shell.openPath(g.root);
    if (err) console.warn("[agent] không mở được thư mục trong Finder:", err);
  });
  h.ipc.handle("desk:folders.secrets", ["web"], async (p) => {
    const chat = chatKey(p);
    const id = str(obj(p).id, 40);
    const on = obj(p).on === true;
    const g = core.grants.find(chat, id);
    if (!g) return false;
    if (on && !g.secrets) {
      const win = h.mainWindow();
      const o = {
        type: "warning" as const,
        buttons: [tr("Hủy"), tr("Cho phép")],
        defaultId: 0,
        cancelId: 0,
        message: tr("Cho Synchro thấy tệp bí mật trong {name}?").replace("{name}", g.name),
        detail: tr(
          "Tệp .env, khóa riêng và tín chỉ trong thư mục này sẽ có trong danh sách tệp của đoạn chat. Mỗi lần đọc "
            + "một tệp như vậy, máy vẫn hỏi bạn trước.",
        ),
      };
      const r = win ? await dialog.showMessageBox(win, o) : await dialog.showMessageBox(o);
      if (r.response !== 1) return false;
    }
    return core.grants.setSecrets(chat, id, on);
  });
}

function registerChannels(h: ShellHooks, core: Core) {
  const tr = (s: string) => (h.lang() === "en" ? bridgeEn(s) : s);
  // desk:onStatus do shell gửi (main.ts broadcast, sau mỗi lần đổi trạng thái): bản của shell có thêm phần cửa sổ.
  core.grants.onChange((chat: string, list: FolderChip[]) => h.web()?.send("desk:onFolders", chat, list));

  // Kênh desk:* của trang web (trạng thái, thư mục, đổi khóa nháp, tạm dừng) do shell đăng ký với views ["web"] dựa
  // trên AgentHandle (main.ts registerWebChannels), cùng luật đổi khóa ở chatkeys.ts mà GrantStore kiểm lại. Ở đây
  // chỉ đẩy sự kiện; không kênh web nào đọc tệp, gõ vào terminal, trả lời thẻ duyệt hay bỏ tạm dừng (R8, R9).

  // Thẻ duyệt (view cục bộ approval): đọc thẻ đang chờ (kèm vé) và trả lời bằng vé (R8).
  h.ipc.handle("approval:list", ["approval"], () => core.approvals.pending());
  h.ipc.handle("approval:answer", ["approval"], (p) => {
    const o = obj(p);
    const items = Array.isArray(o.items) ? o.items.map(String) : undefined;
    return core.approvals.answer({
      id: str(o.id, 40),
      ticket: str(o.ticket, 80),
      choice: str(o.choice, 10) as never,
      note: str(o.note, 1000),
      items,
      rev: typeof o.rev === "number" ? o.rev : undefined,
    });
  });

  // Khung Terminal: tab thật trong PtyHost; người dùng gõ trực tiếp (không qua phân loại: đó là chính người dùng).
  const pty = () => core.pty();
  core.ptyEvents.add((e) => {
    if (e.ev === "data") h.ipc.send("terminal", "pty:data", { tab: e.tab, data: e.data });
    else if (e.ev === "tabs") h.ipc.send("terminal", "pty:tabs", e.list);
    else if (e.ev === "exit") h.ipc.send("terminal", "pty:exit", { tab: e.tab });
  });
  h.ipc.handle("terminal:tabs", ["terminal"], () => pty().call({ op: "tabs" }));
  h.ipc.handle("terminal:open", ["terminal"], async (p) => {
    // Tab mới mở ngay trong thư mục của đoạn chat (phiên) đang mở; chưa có thư mục thì thư mục nhà như Terminal.
    const cwd = core.grants.views(str(obj(p).chat, 80))[0]?.root ?? os.homedir();
    return pty().open({ cwd, title: tr("Terminal"), chat: null, env: await core.env(), scripts: installScripts() });
  });
  h.ipc.handle("terminal:hosts", ["terminal"], () => sshHosts());
  h.ipc.handle("terminal:ssh", ["terminal"], async (p) => {
    const t = sshTarget(str(obj(p).target, 200));
    if (!t) throw new Error(tr("Địa chỉ không hợp lệ. Ví dụ: ten@may-chu.com:22"));
    return openSsh(pty(), { cwd: os.homedir(), env: await core.env(), scripts: installScripts() }, t);
  });
  h.ipc.handle("terminal:folder", ["terminal"], (p) => core.grants.views(str(obj(p).chat, 80))[0]?.root ?? null);
  h.ipc.handle("terminal:input", ["terminal"], (p) =>
    pty().call({ op: "input", tab: str(obj(p).tab, 20), data: str(obj(p).data, 100_000) }),
  );
  h.ipc.handle("terminal:resize", ["terminal"], (p) => {
    const o = obj(p);
    return pty().call({ op: "resize", tab: str(o.tab, 20), cols: Number(o.cols) || 80, rows: Number(o.rows) || 24 });
  });
  h.ipc.handle("terminal:scrollback", ["terminal"], (p) => pty().call({ op: "scrollback", tab: str(obj(p).tab, 20) }));
  h.ipc.handle("terminal:close", ["terminal"], (p) => pty().call({ op: "close", tab: str(obj(p).tab, 20) }));

  // Khung Tệp: thư mục đã cấp và thư mục nháp, mở bằng app, hiện trong Finder, hoàn tác từ bản sao, gỡ quyền.
  const allowed = (p: string, chat: string) => {
    const roots = [...core.grants.views(chat).map((g) => g.root), core.draftDir(chat || null)];
    const real = (() => {
      try {
        return fs.realpathSync.native(p);
      } catch (e) {
        console.error("[agent] khung Tệp:", (e as Error).message);
        return "";
      }
    })();
    return !!real && roots.some((r) => real === r || real.startsWith(r + path.sep)) ? real : "";
  };
  h.ipc.handle("files:roots", ["files"], (p) => {
    const chat = str(obj(p).chat, 80);
    return { grants: core.grants.views(chat), draft: core.draftDir(chat || null) };
  });
  h.ipc.handle("files:list", ["files"], async (p) => {
    const o = obj(p);
    const dir = allowed(str(o.path, 4000), str(o.chat, 80));
    if (!dir) return [];
    const ents = await fs.promises.readdir(dir, { withFileTypes: true });
    return ents
      .filter((e) => !e.name.startsWith("."))
      .slice(0, 2000)
      .map((e) => ({ name: e.name, dir: e.isDirectory(), path: path.join(dir, e.name) }));
  });
  h.ipc.handle("files:open", ["files"], (p) => {
    const f = allowed(str(obj(p).path, 4000), str(obj(p).chat, 80));
    return f ? shell.openPath(f) : "";
  });
  h.ipc.handle("files:reveal", ["files"], (p) => {
    const f = allowed(str(obj(p).path, 4000), str(obj(p).chat, 80));
    if (f) shell.showItemInFolder(f);
  });
  h.ipc.handle("files:backups", ["files"], () => core.backups.list(100));
  h.ipc.handle("files:restore", ["files"], (p) => core.backups.restore(str(obj(p).id, 40)));
  h.ipc.handle("files:removeGrant", ["files"], (p) =>
    core.grants.remove(str(obj(p).chat, 80), str(obj(p).id, 40)),
  );

  // Đăng nhập qua trình duyệt của máy: màn hình chào, trang ngoại tuyến, và trang web khi máy chủ đòi đăng nhập lại.
  const signin = async () => {
    await core.signin.start(makeHttp(serverOf(h)), deviceName(), (url) => shell.openExternal(url));
  };
  h.ipc.handle("agent:signin", ["welcome", "offline"], signin);
  h.ipc.handle("desk:signIn", ["web"], signin);

  // Cài đặt → Máy Mac này (trang web trong app): thư mục đã cấp ở mọi đoạn chat, nhật ký hoạt động của máy.
  h.ipc.handle("desk:grants", ["web"], (): DeskGrant[] =>
    core.grants.everything().map((g) => ({ id: g.id, name: g.name, path: g.root, mode: g.mode, scope: g.scope,
      chat: g.chat, at: g.at })),
  );
  h.ipc.handle("desk:activity", ["web"], (p): DeskActivity => {
    const o = obj(p);
    const days = core.audit.days().reverse();
    const want = str(o.day, 10);
    const day = days.includes(want) ? want : (days[0] ?? null);
    if (!day) return { days, day: null, lines: [], broken: null };
    const check = core.audit.verify(day);
    const lines = core.audit
      .read(day, { decision: str(o.decision, 20) || undefined })
      .slice(-500)
      .reverse()
      .map((l) => ({ ts: l.ts, chat: l.chat, tool: l.tool, cls: l.cls, target: l.target.slice(0, 300),
        decision: l.decision, ok: l.ok, summary: l.summary, ...(l.err ? { err: l.err.slice(0, 300) } : {}) }));
    return { days, day, lines, broken: check.ok ? null : check.line };
  });
  h.ipc.handle("desk:activity.csv", ["web"], async (p) => {
    const day = str(obj(p).day, 10);
    if (!core.audit.days().includes(day)) return false;
    const win = h.mainWindow();
    const o = { defaultPath: `synchro-hoat-dong-${day}.csv` };
    const r = win ? await dialog.showSaveDialog(win, o) : await dialog.showSaveDialog(o);
    if (!r.canceled && r.filePath) fs.writeFileSync(r.filePath, core.audit.csv(day));
    return !r.canceled;
  });
}
