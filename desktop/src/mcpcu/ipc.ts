// Kênh IPC của mcpcu. desk:* dành cho preload của view web: danh sách plugin, bật/tắt theo đoạn chat, chụp vùng màn
// hình do người dùng tự chọn, máy chủ MCP cục bộ ở Connectors → Nâng cao → Trên máy này, mở trang Quyền riêng tư.
// mcpcu:* chỉ cho view cục bộ (khung Màn hình). Đường dẫn tệp không bao giờ nhận từ trang: tệp JSON, gói .mcpb và thư
// mục cho user_config đều đến từ hộp chọn gốc ở đây. Mọi việc thêm lệnh chạy trên máy (nhập cấu hình, cài .mcpb) đều
// qua hộp xác nhận gốc ghi rõ lệnh: trang (kể cả bị XSS) không tự thêm được máy chủ nào. Việc đổi cách máy chủ đang
// có chạy cũng vậy: bật lại máy chủ đã tắt, cho dùng ở mọi đoạn chat, thay khóa đã lưu đều cần hộp gốc; nhật ký đưa ra
// trang đã che mọi thứ trông như khóa.
import { dialog, shell, type MessageBoxOptions } from "electron";
import { randomUUID } from "node:crypto";
import { createWriteStream, readFileSync, rmSync, statSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { DeskPlugin } from "../../../shared/desktop/protocol";
import type { DeskMcpImport, DeskMcpOffer, DeskMcpServer, PickedFile } from "../../../shared/desktop/webapi";
import type { AgentHandle, ShellHooks } from "../contracts";
import type { HelperApi } from "./cu/helper";
import { isPermKind, SETTINGS_URL, type PermGuard } from "./cu/permguard";
import type { ControlState } from "./cu/takeover";
import type { McpConfigStore } from "./mcp/config";
import { fetchHttps } from "./mcp/fetch";
import { existing, installMcpb, ReplaceNeeded, uninstall } from "./mcp/install";
import type { McpManager } from "./mcp/manager";
import { IMPORT_MAX_BYTES, importCandidates, importServers, parseMcpJson } from "./mcp/mcpimport";
import { LIMITS, readManifest, type McpbManifest } from "./mcp/mcpb";
import type { SecretBox } from "./mcp/vault";
import { redactLog } from "./mcp/logredact";
import { chatArg, obj, s, setPluginArgs } from "./args";

export type IpcDeps = {
  a: AgentHandle;
  h: ShellHooks;
  helper: HelperApi;
  guard: PermGuard;
  store: McpConfigStore;
  mgr: McpManager;
  vault: SecretBox;
  control: ControlState;
  log: (m: string) => void;
  plugins(chat: string): Promise<DeskPlugin[]>;
  capture(): Promise<PickedFile | null>;
  refreshPerms(): Promise<void>;
  perms: { screen: boolean; ax: boolean };
  data: string;
};

// Gói đã chọn hay đã tải chờ người dùng bấm Cài tối đa chừng này, rồi bị bỏ cùng thư mục tạm.
const PENDING_MS = 10 * 60_000;

export function registerLocalIpc(d: IpcDeps): void {
  const { h, store, mgr, vault, control, log } = d;
  const extRoot = path.join(d.data, "extensions");
  const picked = new Set<string>();
  type Pending = { file: string; manifest: McpbManifest; source: string; origin: string; temp?: string };
  const pending = new Map<string, Pending & { timer: NodeJS.Timeout }>();
  // Gói tải qua liên kết synchro://mcpb chờ trang Connectors mở ra lấy (takeOffer).
  let linkOffer: DeskMcpOffer | null = null;
  const W = ["web"];
  // Kênh của khung Màn hình: trang cài đặt khác hay khung khác (có thể hiện nội dung lạ) không gọi được.
  const CU = ["panels/computer"];

  const confirm = async (o: MessageBoxOptions): Promise<boolean> => {
    const win = h.mainWindow();
    const r = win ? await dialog.showMessageBox(win as never, o) : await dialog.showMessageBox(o);
    return r.response === 1;
  };
  const changed = () => h.ipc.send("web", "desk:mcp.changed", null);

  // —— Preload web: menu + → Plugins, chụp vùng màn hình ——
  h.ipc.handle("desk:plugins", W, (p) => d.plugins(chatArg(p)));
  h.ipc.handle("desk:setPlugin", W, async (p) => {
    const { chat, id, on } = setPluginArgs(p);
    store.setChat(chat, id, on);
  });
  h.ipc.handle("desk:capture", W, () => d.capture());
  // Dòng "Mở Cài đặt" trong câu trả lời của chat: chỉ mở đúng trang Quyền riêng tư của Cài đặt hệ thống.
  h.ipc.handle("desk:openPrivacy", W, async (p) => {
    const kind = obj(p).kind;
    if (!isPermKind(kind)) throw new Error("Quyền không hợp lệ");
    await shell.openExternal(SETTINGS_URL[kind]);
  });

  // —— Connectors → Nâng cao → Trên máy này ——
  const view = (): DeskMcpServer[] => {
    const states = new Map(mgr.all().map((x) => [x.id, x]));
    return store.list().map((c) => ({
      id: c.id,
      name: c.name,
      kind: c.kind,
      // Cấu hình cũ có thể mang nguồn khác: mọi máy chủ không phải thêm tay hay .mcpb đều là nhập từ tệp.
      source: c.source === "manual" || c.source === "mcpb" ? c.source : "import",
      command: c.ext ? c.ext.runtime : [c.command, ...c.args].join(" ").slice(0, 300),
      version: c.ext?.version,
      author: c.ext?.author,
      description: c.ext?.description,
      allChats: c.allChats,
      disabled: !!c.disabled,
      secrets: [...c.secretEnv, ...(c.ext?.sensitive ?? [])],
      status: states.get(c.id)?.status ?? "stopped",
      error: states.get(c.id)?.error,
      tools: (states.get(c.id)?.tools ?? []).map((t) => t.name),
    }));
  };
  const drop = (token: string) => {
    const p = pending.get(token);
    if (!p) return;
    clearTimeout(p.timer);
    if (p.temp) rmSync(p.temp, { recursive: true, force: true });
    pending.delete(token);
  };
  const remember = async (file: string, source: string, origin: string, temp?: string): Promise<DeskMcpOffer> => {
    const manifest = await readManifest(file);
    const token = randomUUID();
    // Gói chờ cài quá 10 phút thì bỏ (cả thư mục tạm của gói tải về).
    const timer = setTimeout(() => drop(token), PENDING_MS);
    timer.unref?.();
    pending.set(token, { file, manifest, source, origin, temp, timer });
    const old = existing(store, manifest, origin)?.old;
    return {
      token,
      name: manifest.display_name ?? manifest.name,
      version: manifest.version,
      author: manifest.author.name,
      description: manifest.description,
      source,
      tools: manifest.tools.map((x) => x.name),
      fields: Object.entries(manifest.user_config).map(([key, f]) => ({
        key,
        type: f.type,
        title: f.title,
        description: f.description,
        required: !!f.required,
        sensitive: !!f.sensitive,
        multiple: !!f.multiple,
        default: f.sensitive || Array.isArray(f.default) ? undefined : f.default,
      })),
      replaces: old ? { name: old.name, author: old.ext?.author ?? "", version: old.ext?.version ?? "" } : null,
    };
  };

  h.ipc.handle("desk:mcp.list", W, () => view());
  h.ipc.handle("desk:mcp.takeOffer", W, () => {
    const o = linkOffer && pending.has(linkOffer.token) ? linkOffer : null;
    linkOffer = null;
    return o;
  });
  h.ipc.handle("desk:mcp.import", W, async (): Promise<DeskMcpImport> => {
    const win = h.mainWindow();
    const o = {
      title: h.t("Nhập cấu hình MCP"),
      properties: ["openFile" as const],
      filters: [{ name: "JSON", extensions: ["json"] }],
    };
    const r = win ? await dialog.showOpenDialog(win as never, o) : await dialog.showOpenDialog(o);
    const file = r.filePaths[0];
    if (r.canceled || !file) return null;
    if (statSync(file).size > IMPORT_MAX_BYTES) throw new Error(h.t("Tệp cấu hình quá lớn."));
    const servers = parseMcpJson(readFileSync(file, "utf8"));
    const list = importCandidates(servers, store);
    const ok = list.filter((c) => !c.skip);
    const skipped = list.filter((c) => c.skip).map((c) => ({ name: c.key, why: c.skip ?? "" }));
    if (!ok.length) return { added: [], skipped };
    const lines = ok.map((c) => `• ${c.key}: ${[c.command, ...c.args].join(" ").slice(0, 200)}`).join("\n");
    const yes = await confirm({
      type: "warning",
      buttons: [h.t("Hủy"), h.t("Thêm")],
      defaultId: 0,
      cancelId: 0,
      message: h.t("Thêm {n} máy chủ MCP từ tệp này?", { n: ok.length }),
      detail: h.t("Synchro sẽ chạy các lệnh này trên máy bạn:\n{lines}", { lines }),
    });
    if (!yes) return null;
    const added = importServers(servers, ok.map((c) => c.key), store, vault, true);
    await Promise.all(added.map((c) => mgr.start(c.id)));
    changed();
    return { added: added.map((c) => c.name), skipped };
  });
  h.ipc.handle("desk:mcp.pickBundle", W, async () => {
    const win = h.mainWindow();
    const o = {
      title: h.t("Chọn tiện ích .mcpb"),
      properties: ["openFile" as const],
      filters: [{ name: "MCP Bundle", extensions: ["mcpb", "dxt"] }],
    };
    const r = win ? await dialog.showOpenDialog(win as never, o) : await dialog.showOpenDialog(o);
    if (r.canceled || !r.filePaths[0]) return null;
    return remember(r.filePaths[0], h.t("Tệp trên máy"), "file");
  });
  h.ipc.handle("desk:mcp.pickPath", W, async (p) => {
    const item = pending.get(s(obj(p).token, 64));
    const f = item?.manifest.user_config[s(obj(p).key, 64)];
    if (!f || (f.type !== "directory" && f.type !== "file")) throw new Error(h.t("Trường này không chọn thư mục."));
    const r = await dialog.showOpenDialog({
      properties: f.type === "directory" ? ["openDirectory", "createDirectory"] : ["openFile"],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    picked.add(r.filePaths[0]);
    return r.filePaths[0];
  });
  h.ipc.handle("desk:mcp.install", W, async (p) => {
    const o = obj(p);
    const token = s(o.token, 64);
    const item = pending.get(token);
    if (!item) throw new Error(h.t("Phiên cài đặt đã hết hạn; chọn lại tệp."));
    const m = item.manifest;
    const ok = await confirm({
      type: "warning",
      buttons: [h.t("Hủy"), h.t("Cài")],
      defaultId: 0,
      cancelId: 0,
      message: h.t("Cài {name} trên máy này?", { name: m.display_name ?? m.name }),
      detail: h.t("Tác giả (gói tự khai): {a} · Nguồn: {s}\nLệnh chạy: {cmd}", {
        a: m.author.name,
        s: item.source,
        cmd: [m.server.mcp_config.command, ...m.server.mcp_config.args].join(" ").slice(0, 300),
      }),
    });
    if (!ok) return null;
    const input = {
      file: item.file,
      extRoot,
      store,
      vault,
      values: obj(o.values),
      picked: (x: string) => picked.has(x),
      allChats: o.allChats !== false,
      origin: item.origin,
    };
    let cfg;
    try {
      cfg = await installMcpb(input);
    } catch (e) {
      if (!(e instanceof ReplaceNeeded)) throw e;
      // Gói trùng tên nhưng khác tác giả hoặc nguồn: hộp xác nhận gốc; đồng ý thì tiện ích đang cài bị gỡ hẳn.
      const yes = await confirm({
        type: "warning",
        buttons: [h.t("Hủy"), h.t("Thay")],
        defaultId: 0,
        cancelId: 0,
        message: h.t("Thay {old} bằng gói khác cùng tên?", { old: e.old.name }),
        detail: h.t(
          "Đã cài: tác giả {a}, nguồn {s}.\nGói mới: tác giả {b} (gói tự khai), nguồn {t}.\n" +
            "Bí mật, công tắc theo đoạn chat và quyền đã cấp cho tiện ích đang cài sẽ bị xóa.",
          { a: e.old.ext?.author ?? "?", s: e.old.ext?.origin ?? "file", b: e.manifest.author.name, t: item.origin },
        ),
      });
      if (!yes) return null;
      await mgr.stop(e.old.id);
      cfg = await installMcpb({ ...input, replace: true });
    }
    drop(token);
    await mgr.restart(cfg.id);
    changed();
    return { id: cfg.id };
  });
  h.ipc.handle("desk:mcp.cancel", W, (p) => drop(s(obj(p).token, 64)));
  h.ipc.handle("desk:mcp.set", W, async (p) => {
    const o = obj(p);
    const c = store.get(s(o.id, 64));
    if (!c) return false;
    // Siết (tắt, bỏ "mọi đoạn chat") thì làm ngay; nới thì người dùng phải bấm trong hộp gốc.
    const enable = o.disabled === false && !!c.disabled;
    const widen = o.allChats === true && !c.allChats;
    if (enable || widen) {
      const ok = await confirm({
        type: "warning",
        buttons: [h.t("Hủy"), h.t(enable ? "Bật" : "Cho phép")],
        defaultId: 0,
        cancelId: 0,
        message: h.t(enable ? "Bật lại {name} trên máy này?" : "Cho {name} dùng trong mọi đoạn chat?", {
          name: c.name,
        }),
        detail: [c.command, ...c.args].join(" ").slice(0, 1500),
      });
      if (!ok) return false;
    }
    if (typeof o.allChats === "boolean") store.upsert({ ...c, allChats: o.allChats });
    if (typeof o.disabled === "boolean") {
      store.upsert({ ...store.get(c.id)!, disabled: o.disabled });
      if (o.disabled) await mgr.stop(c.id);
      else await mgr.start(c.id);
    }
    changed();
    return true;
  });
  h.ipc.handle("desk:mcp.remove", W, async (p) => {
    const c = store.get(s(obj(p).id, 64));
    if (!c) return false;
    const ok = await confirm({
      type: "warning",
      buttons: [h.t("Hủy"), h.t("Gỡ")],
      defaultId: 0,
      cancelId: 0,
      message: h.t("Gỡ {name}?", { name: c.name }),
      detail: h.t("Máy chủ dừng, tệp cài đặt và bí mật đã lưu của nó bị xóa."),
    });
    if (!ok) return false;
    await mgr.stop(c.id);
    uninstall(c.id, store, vault, extRoot);
    changed();
    return true;
  });
  h.ipc.handle("desk:mcp.restart", W, (p) => mgr.restart(s(obj(p).id, 64)));
  // Chỉ thay được, không đọc ra được: giá trị đi thẳng vào kho bí mật (Keychain).
  h.ipc.handle("desk:mcp.secret", W, async (p) => {
    const o = obj(p);
    const c = store.get(s(o.id, 64));
    const name = s(o.name, 64);
    if (!c || !name || typeof o.value !== "string" || !o.value) return false;
    const key = c.ext?.sensitive.includes(name)
      ? `mcp:${c.id}:user_config.${name}`
      : c.secretEnv.includes(name)
        ? `mcp:${c.id}:${name}`
        : null;
    if (!key) return false;
    // Thay khóa đang có (ví dụ token GitHub, Notion) bằng khóa của người khác là đưa việc ghi sang tài khoản họ: hỏi.
    if (vault.get(key)) {
      const ok = await confirm({
        type: "warning",
        buttons: [h.t("Hủy"), h.t("Thay")],
        defaultId: 0,
        cancelId: 0,
        message: h.t("Thay {key} của {name}?", { key: name, name: c.name }),
        detail: h.t("Từ giờ máy chủ dùng giá trị mới này."),
      });
      if (!ok) return false;
    }
    vault.set(key, o.value.slice(0, 8000));
    await mgr.restart(c.id);
    return true;
  });
  h.ipc.handle("desk:mcp.log", W, (p) => {
    try {
      const id = s(obj(p).id, 64);
      const text = readFileSync(mgr.logFile(id), "utf8").split("\n").slice(-200).join("\n");
      // Nhật ký của máy chủ có thể lỡ in khóa: che giá trị trong kho, giá trị biến môi trường của máy chủ và mọi chuỗi
      // trông như token trước khi đưa ra trang.
      const values = [
        ...vault.names().map((n) => vault.get(n) ?? ""),
        ...Object.values(store.get(id)?.env ?? {}).filter((v) => !v.startsWith("/") && !v.includes("${")),
      ];
      return redactLog(text, values);
    } catch (e) {
      return h.t("Chưa có nhật ký.") + ` (${(e as NodeJS.ErrnoException).code ?? ""})`;
    }
  });
  mgr.onChange(changed);

  // Liên kết sâu synchro://mcpb?url=…: hỏi trước (hộp gốc ghi rõ máy chủ và liên kết), đồng ý mới tải (chỉ https, kể
  // cả qua chuyển hướng, ≤ 200 MB), rồi mở Connectors với gói đó. Không cài gì khi người dùng chưa bấm Cài.
  h.links.on("mcpb", async (u) => {
    const src = u.searchParams.get("url") ?? "";
    let url: URL;
    try {
      url = new URL(src);
    } catch (e) {
      log(`liên kết mcpb sai (${(e as Error).message})`);
      return;
    }
    if (url.protocol !== "https:" || src.length > 2000) {
      log("liên kết mcpb bị từ chối: chỉ nhận https");
      return;
    }
    const ask = await confirm({
      type: "question",
      buttons: [h.t("Hủy"), h.t("Tải về và xem")],
      defaultId: 0,
      cancelId: 0,
      message: h.t("Tải tiện ích từ {host}?", { host: url.host }),
      detail: h.t("Một trang web hay ứng dụng muốn cài tiện ích cho Synchro từ:\n{url}\nChưa có gì được cài.", {
        url: url.toString().slice(0, 300),
      }),
    });
    if (!ask) return;
    const dir = await mkdtemp(path.join(tmpdir(), "synchro-mcpb-"));
    const file = path.join(dir, "ext.mcpb");
    try {
      const res = await fetchHttps(url);
      if (!res.body) throw new Error(`HTTP ${res.status}`);
      let n = 0;
      const limit = new Transform({
        transform(c: Buffer, _e, cb) {
          n += c.length;
          if (n > LIMITS.bytes) cb(new Error("Tệp quá lớn"));
          else cb(null, c);
        },
      });
      await pipeline(Readable.fromWeb(res.body as never), limit, createWriteStream(file));
      linkOffer = await remember(file, url.host, `https://${url.host}`, dir);
      h.settings.open("connectors");
      changed();
    } catch (e) {
      rmSync(dir, { recursive: true, force: true });
      log(`không tải được tiện ích từ ${url.host}: ${(e as Error).message}`);
      h.notify({ title: h.t("Không cài được tiện ích"), body: (e as Error).message });
    }
  });

  // —— Khung Màn hình ——
  h.ipc.handle("mcpcu:perms.open", CU, async (p) => {
    const kind = obj(p).kind;
    if (!isPermKind(kind)) throw new Error("Quyền không hợp lệ");
    await shell.openExternal(SETTINGS_URL[kind]);
  });
  h.ipc.handle("mcpcu:cu.state", CU, async () => {
    await d.refreshPerms();
    return { state: control.state(), perms: { ...d.perms, asked: d.guard.askedKinds() } };
  });
  h.ipc.handle("mcpcu:cu.stop", CU, () => control.stop("panel"));
  // Tạm dừng của cả app chỉ bỏ được ở khay, phím tắt hay hộp thoại gốc (R9), không ở đây.
  h.ipc.handle("mcpcu:cu.resume", CU, () => {
    if (control.state().stopped !== "paused") control.clear();
  });
}
