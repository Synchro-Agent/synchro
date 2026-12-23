// Nối phần Xcode với app: công cụ cho model, khung Xcode (app://local/panels/simulator/) và nút "Sửa lỗi này". Khung
// chỉ hiện nút trên thanh công cụ khi thư mục của đoạn chat (phiên) có dự án Xcode, để người không lập trình không
// thấy nó.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { shell } from "electron";
import type { Core } from "../agent/core";
import { isChatId, isCodeKey, isDraftKey } from "../chatkeys";
import type { ShellHooks } from "../contracts";
import { bridgeEn } from "../i18n/bridge";
import { xcodeApp, type XcodeEnv } from "./env";
import { run } from "./run";
import { type Action, type Ask, Xcode } from "./service";
import { fixText } from "./text";
import { xcodeTools } from "./tools";

const STORE = "macappstore://apps.apple.com/app/xcode/id497799835";
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const text = (v: unknown, n = 1000) => (typeof v === "string" && v && v.length <= n ? v : undefined);
// Thư mục đổi liên tục khi model ghi tệp: tìm dự án mới tối đa vài giây một lần.
const LOOK_MS = 5000;

/** Xcode của máy, nối với Terminal và quyền thư mục của cầu nối. */
export function makeXcode(core: Core, dataDir: string, scripts: string): Xcode {
  return new Xcode({
    run,
    env: () => core.env(),
    pty: () => core.pty(),
    events: core.ptyEvents,
    scripts,
    roots: (chat) => core.grants.views(chat).map((g) => ({ root: g.root, mode: g.mode })),
    deny: core.deny,
    memo: path.join(dataDir, "xcode.json"),
    cache: path.join(os.homedir(), "Library/Caches/nz.net.synchro.desktop/xcode"),
    halt: () => core.pause.signal(),
    showSim: openViewer,
  });
}
// Xcode 27 thay Simulator.app bằng Device Hub; bản cũ hơn vẫn có Simulator.app.
async function openViewer(env: XcodeEnv, udid: string) {
  const app = xcodeApp(env);
  const sim = path.join(app, "Contents/Developer/Applications/Simulator.app");
  const args = fs.existsSync(sim) ? [sim, "--args", "-CurrentDeviceUDID", udid]
    : [path.join(app, "Contents/Applications/DeviceHub.app")];
  const r = await run("/usr/bin/open", ["-a", ...args], { timeout: 20_000 });
  if (r.code !== 0) throw new Error(r.err.trim());
}

/** Đăng ký công cụ, khung và kênh. Trả hàm báo đoạn chat trang vừa mở. */
export function registerXcode(h: ShellHooks, core: Core, x: Xcode): (chat: string | null) => void {
  for (const t of xcodeTools(x, (chat) => core.grants.list(chat).length > 0)) core.registry.register(t);

  let viewed: string | null = null;
  h.panels.register({ id: "simulator", title: h.lang() === "en" ? bridgeEn("Xcode") : "Xcode", icon: "cube",
    url: "app://local/panels/simulator/index.html", order: 17, when: () => x.has(viewed) });

  // Đoạn chat đang mở: có dự án hay không quyết định nút của khung. core.emit() báo trạng thái mới cho trang.
  let looked = 0;
  const look = (chat: string) => {
    looked = Date.now();
    x.projects(chat).catch((e: Error) => console.warn("[xcode] tìm dự án:", e.message));
  };
  const view = (chat: string | null) => {
    if (chat === viewed) return;
    viewed = chat;
    if (chat) look(chat);
  };
  x.onProjects((chat) => { if (chat === viewed) core.emit(); });
  core.grants.onChange((chat) => {
    if (chat === viewed) look(chat);
    else x.forget(chat);
    h.ipc.send("simulator", "xcode:changed", { chat });
  });
  core.code.onChange((chat) => {
    if (chat === viewed && !x.has(chat) && Date.now() - looked > LOOK_MS) look(chat);
  });
  x.onChange((project) => h.ipc.send("simulator", "xcode:job", { project }));
  x.onLog((project, s) => h.ipc.send("simulator", "xcode:log", { project, text: s }));

  // Kênh của khung Xcode. Khung là trang cục bộ của app; trang web không gọi được kênh nào ở đây.
  const V = ["simulator"];
  const key = (p: unknown) => {
    const c = obj(p).chat;
    if (!isCodeKey(c) && !isChatId(c) && !isDraftKey(c)) throw new Error("Đoạn chat không hợp lệ");
    return c as string;
  };
  const ask = (p: unknown): Ask => {
    const o = obj(p);
    return { project: text(o.project, 4096), scheme: text(o.scheme), config: text(o.config), dest: text(o.dest) };
  };
  const mine = async (p: unknown) => {
    const chat = key(p);
    const project = text(obj(p).project, 4096) ?? "";
    if (!(await x.projects(chat)).some((q) => q.path === project)) throw new Error("Dự án không còn trong thư mục.");
    return project;
  };
  h.ipc.handle("xcode:view", V, (p) => x.view(key(p), obj(p).fresh === true));
  h.ipc.handle("xcode:set", V, (p) => x.set(key(p), ask(p)));
  h.ipc.handle("xcode:job", V, async (p) => x.job(await mine(p)));
  h.ipc.handle("xcode:log", V, async (p) => x.log(await mine(p)));
  h.ipc.handle("xcode:start", V, async (p) => {
    const a = obj(p).action;
    if (a !== "build" && a !== "run" && a !== "test") throw new Error("Việc không hợp lệ");
    return (await x.start(key(p), a as Action, ask(p), "user")).job;
  });
  h.ipc.handle("xcode:stop", V, async (p) => x.stop(await mine(p)));
  h.ipc.handle("xcode:code", V, (p) => x.excerpt(key(p), text(obj(p).file, 4096) ?? "", Number(obj(p).line) || 1));
  h.ipc.handle("xcode:open", V, (p) => {
    const file = text(obj(p).file, 4096);
    return file ? x.openAt(key(p), file, Number(obj(p).line) || undefined) : x.openProject(key(p));
  });
  h.ipc.handle("xcode:store", V, () => shell.openExternal(STORE));
  h.ipc.handle("xcode:runtime", V, async (p) => h.panels.open("terminal", { tab: await x.runtime(key(p)) }));
  h.ipc.handle("xcode:terminal", V, async (p) => {
    const tab = x.job(await mine(p))?.tab;
    h.panels.open("terminal", tab ? { tab } : undefined);
  });
  // "Sửa lỗi này": thành tin của người dùng trong đúng đoạn chat đang mở. Chữ dựng từ kết quả thật của lần dựng.
  h.ipc.handle("xcode:fix", V, async (p) => {
    const chat = key(p);
    const j = x.job(await mine(p));
    // Vừa dựng lại xong ngay trước lúc bấm: số thứ tự của lỗi cũ không còn đúng.
    if (!j || j.id !== obj(p).id) throw new Error("Kết quả vừa đổi. Xem lại rồi thử lần nữa.");
    const bad = j.problems.filter((q) => q.kind !== "warning");
    const n = obj(p).n;
    const list = typeof n === "number" ? j.problems.slice(n, n + 1) : bad;
    const root = core.grants.views(chat).map((g) => g.root).find((r) => j.project.startsWith(r + path.sep)) ?? "";
    h.compose({ text: fixText(j, list, root, h.lang()), files: [], folder: null, send: true, chat });
  });
  void x.env().then(() => x.prune()).catch((e: Error) => console.warn("[xcode] khởi động:", e.message));
  return view;
}
