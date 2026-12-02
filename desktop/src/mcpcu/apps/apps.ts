// Công cụ `apps`: xem app đang chạy, app đã cài, cửa sổ; mở app (cả chạy nền), mở tệp hay liên kết bằng app; đưa
// lên trước, ẩn, thoát. Mở app là lớp app-launch (hỏi lần đầu mỗi app); đưa lên trước, ẩn, thoát dùng chung quyền
// điều khiển app với computer use. Mở tệp xét theo app thật sự nhận tệp (app chỉ định, không thì app mặc định) và theo
// loại tệp: tệp chạy được (.command, .terminal, .app, .py…) mở ra là chạy lệnh, nên ngang lệnh nguy hiểm.
import type { LocalTool, PermSpec, ToolCtx, ToolResult } from "../../contracts";
import { InputError, NONE, oneOf, perm, str } from "../common";
import { controlSpec } from "../cu/control";
import type { HelperApi } from "../cu/helper";
import { captureFilter, isHidden, refusal, tierOf, type Need } from "../cu/tiers";
import type { TierStore } from "../cu/tierstore";

const ACTIONS = ["running", "installed", "open", "focus", "hide", "quit", "windows"] as const;
type Action = (typeof ACTIONS)[number];
type AppRow = {
  name: string;
  bundleId?: string;
  pid?: number;
  path?: string;
  active?: boolean;
  hidden?: boolean;
  executable?: boolean;
};

const SCHEMA = {
  type: "object",
  properties: {
    action: { type: "string", enum: [...ACTIONS] },
    app: { type: "string", description: "Tên ứng dụng (Numbers, Xcode…) hoặc bundle id" },
    file: { type: "string", description: "open: tệp cần mở (trong thư mục đã được cấp)" },
    url: { type: "string", description: "open: liên kết http, https hoặc mailto" },
    background: { type: "boolean", description: "open: chạy nền, không đưa lên trước" },
    query: { type: "string", description: "installed: lọc theo tên" },
  },
  required: ["action"],
};

// Loại tệp mà mở ra là chạy mã: script, gói ứng dụng, cấu hình hệ thống, liên kết tới tệp khác (.fileloc, .webloc có
// thể trỏ tới một tệp .command), trình cài đặt.
const EXEC_EXT = new Set([
  "app", "command", "tool", "terminal", "sh", "bash", "zsh", "csh", "tcsh", "ksh", "fish", "py", "pyw", "pyc", "rb",
  "pl", "php", "js", "mjs", "cjs", "jxa", "scpt", "scptd", "applescript", "workflow", "wflow", "action", "shortcut",
  "fileloc", "inetloc", "webloc", "url", "pkg", "mpkg", "mobileconfig", "prefpane", "saver", "qlgenerator", "kext",
  "plugin", "bundle", "service", "xpc", "appex", "jar", "osax", "dylib", "so", "dmg", "itermcolors", "terminalprofile",
]);

export function isExecFile(file: string): boolean {
  const base = file.replace(/\/+$/, "").split("/").pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot > 0 && EXEC_EXT.has(base.slice(dot + 1).toLowerCase());
}

export function isBundleId(s: string): boolean {
  return /^[\w-]+(\.[\w-]+)+$/.test(s) && !/\s/.test(s);
}

/** Chỉ mở liên kết web và thư; liên kết lạ (x-apple.systempreferences:, file:, javascript:…) bị từ chối. */
export function checkUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new InputError(`Liên kết không hợp lệ: ${raw}`);
  }
  if (!["http:", "https:", "mailto:"].includes(u.protocol)) {
    throw new InputError("Chỉ mở được liên kết http, https hoặc mailto.");
  }
  return u;
}

export class AppsTool implements LocalTool {
  readonly def = {
    name: "apps",
    family: "apps" as const,
    readOnly: false,
    label: "Ứng dụng: {action} {app}",
    description:
      "Làm việc với ứng dụng trên máy Mac: running (đang chạy), installed (đã cài), windows (cửa sổ đang mở), " +
      "open (mở app, mở tệp bằng app, mở liên kết; background=true để chạy nền), focus (đưa lên trước), hide, quit.",
    input_schema: SCHEMA,
  };

  constructor(
    private readonly helper: HelperApi,
    private readonly tiers: TierStore,
  ) {}

  private async info(app: string): Promise<AppRow> {
    try {
      return await this.helper.call<AppRow>("apps.info", isBundleId(app) ? { bundleId: app } : { name: app });
    } catch (e) {
      if ((e as { code?: string }).code === "not_found") {
        throw new InputError(`Không tìm thấy ứng dụng "${app}" trên máy.`);
      }
      // Helper chưa trả lời được (đang khởi động, máy bận): app nhạy cảm theo tên vẫn bị chặn ngay, không thành một
      // lỗi chung để model thử lại. Không có bundle id nên mở khóa của người dùng (theo bundle id) không áp vào đây.
      const t = isBundleId(app) ? null : tierOf({ name: app }).tier;
      if (t === "hard" || t === "blocked") {
        console.warn(`[apps] helper chưa tra được "${app}", chặn theo tên:`, (e as Error).message);
        return { name: app };
      }
      throw e;
    }
  }

  private launchSpec(row: AppRow, title: string, detail: string): PermSpec {
    const info = this.tiers.info(row);
    const id = row.bundleId ?? row.name;
    const target = { kind: "app" as const, id, label: row.name };
    const blocked = refusal(info, "see", row.name) ?? undefined;
    // App chạy được mã: mở được nhưng không có "luôn cho phép".
    const always = !info.unblocked && info.tier !== "code";
    return perm("app-launch", target, `launch:${id}`, title, detail, { always, blocked });
  }

  /** Mở một tệp: app nhận tệp phải được phép nhận tài liệu, tệp chạy được thì hỏi từng lần như lệnh nguy hiểm. */
  private async fileSpecs(file: string, resolved: string, row: AppRow | null, bg: string): Promise<PermSpec[]> {
    const handler = row ?? (await this.handler({ file: resolved }));
    const info = this.tiers.info(handler);
    const target = { kind: "path" as const, id: resolved, label: file };
    const title = `Mở ${file} bằng ${handler.name}${bg}?`;
    const key = `launch:file:${handler.bundleId ?? handler.name}:${resolved}`;
    const deny = (why: string) => [perm("app-launch", target, key, title, file, { blocked: why })];
    const no = refusal(info, "see", handler.name);
    if (no) return deny(no);
    if (info.tier === "terminal" || info.tier === "code") {
      return deny(
        `${handler.name} chạy được lệnh trong tệp nó mở, nên Synchro không mở tệp bằng nó. ` +
          "Chạy lệnh bằng shell_run; xem nội dung tệp bằng công cụ tệp.",
      );
    }
    if (isExecFile(resolved) || handler.executable) {
      const why = `${file} là tệp chạy được (script, ứng dụng, trình cài đặt, liên kết): mở ra là chạy mã trên máy.`;
      return [perm("exec-danger", target, `exec-danger:open:${resolved}`, `Chạy ${file}?`, why, {
        session: false,
        always: false,
      })];
    }
    return [this.launchSpec(handler, title, `${file}\n${handler.path ?? handler.name}`)];
  }

  private async handler(target: { file?: string; url?: string }): Promise<AppRow> {
    try {
      return await this.helper.call<AppRow>("apps.handler", target);
    } catch (e) {
      if ((e as { code?: string }).code === "not_found") throw new InputError("Không có ứng dụng nào mở được tệp này.");
      throw e;
    }
  }

  async classify(input: Record<string, unknown>, ctx: ToolCtx): Promise<PermSpec[]> {
    const action = oneOf(input, "action", ACTIONS);
    if (action === "running" || action === "installed") return [];
    if (action === "windows") {
      const detail = "Tên và vị trí cửa sổ của các app.";
      return [perm("screen", NONE, "screen", "Cho Synchro xem các cửa sổ đang mở?", detail)];
    }
    const appName = str(input, "app", 200);
    if (action === "open") {
      const file = str(input, "file", 4096);
      const url = str(input, "url", 4096);
      if (!appName && !file && !url) throw new InputError("Cần app, file hoặc url để mở.");
      if (file && url) throw new InputError("Mỗi lần chỉ mở một tệp hoặc một liên kết.");
      const bg = input.background === true ? " (chạy nền)" : "";
      const row = appName ? await this.info(appName) : null;
      if (file) return this.fileSpecs(file, await ctx.resolve(file, "ro"), row, bg);
      if (url) {
        const u = checkUrl(url);
        const handler = row ?? (await this.handler({ url: u.toString() }));
        const title = `Mở liên kết ${u.host} bằng ${handler.name}?`;
        const target = { kind: "url" as const, id: u.toString(), label: u.toString() };
        const blocked = refusal(this.tiers.info(handler), "see", handler.name) ?? undefined;
        return [perm("app-launch", target, `launch:url:${u.host}`, title, u.toString(), { blocked })];
      }
      return [this.launchSpec(row!, `Mở ${row!.name}${bg}?`, row!.path ?? row!.name)];
    }
    if (!appName) throw new InputError("Thiếu tên ứng dụng (app).");
    const row = await this.info(appName);
    const need: Need = action === "quit" ? "rich" : "see";
    const verb = action === "focus" ? "Đưa lên trước" : action === "hide" ? "Ẩn" : "Thoát";
    return [controlSpec(row, this.tiers.info(row), need, `${verb} ${row.name}`)];
  }

  async run(input: Record<string, unknown>, ctx: ToolCtx): Promise<ToolResult> {
    const action: Action = oneOf(input, "action", ACTIONS);
    const call = <T>(m: string, p: Record<string, unknown> = {}) =>
      this.helper.call<T>(m, p, { signal: ctx.signal, timeoutMs: 40_000 });
    if (action === "running") {
      const rows = await call<AppRow[]>("apps.running");
      const id = (r: AppRow) => (r.bundleId ? ` (${r.bundleId})` : "");
      const lines = rows.map((r) => `${r.name}${id(r)}${r.active ? " · đang ở trước" : ""}`);
      return { content: `${rows.length} ứng dụng đang chạy:\n${lines.join("\n")}` };
    }
    if (action === "installed") {
      const q = (str(input, "query", 200) ?? "").toLowerCase();
      const rows = (await call<AppRow[]>("apps.installed")).filter((r) => !q || r.name.toLowerCase().includes(q));
      rows.sort((a, b) => a.name.localeCompare(b.name));
      const lines = rows.slice(0, 400).map((r) => `${r.name}${r.bundleId ? ` (${r.bundleId})` : ""}`);
      const more = rows.length > 400 ? `\n… còn ${rows.length - 400} app; lọc bằng query.` : "";
      return { content: `${rows.length} ứng dụng${q ? ` khớp "${q}"` : ""}:\n${lines.join("\n")}${more}` };
    }
    if (action === "windows") {
      // Helper đã bỏ cửa sổ của app bị chặn (theo cùng luật với ảnh chụp); lọc lại ở đây theo mức đầy đủ.
      const o = this.tiers.get();
      const all = await call<(AppRow & { title?: string; frame?: number[] })[]>("windows", captureFilter(o));
      const rows = all.filter((w) => !isHidden(w, o));
      const line = (w: AppRow & { title?: string; frame?: number[] }) =>
        `${w.name}: ${w.title ?? "(không có tiêu đề)"} [${w.frame?.join(", ")}]`;
      const lines = rows.slice(0, 200).map(line);
      return { content: lines.length ? lines.join("\n") : "Không có cửa sổ nào đang hiện." };
    }
    const appName = str(input, "app", 200);
    if (action === "open") {
      const params: Record<string, unknown> = { background: input.background === true };
      if (appName) Object.assign(params, isBundleId(appName) ? { bundleId: appName } : { name: appName });
      const file = str(input, "file", 4096);
      if (file) params.file = await ctx.resolve(file, "ro");
      const url = str(input, "url", 4096);
      if (url) params.url = checkUrl(url).toString();
      const r = await call<AppRow>("apps.open", params);
      const where = input.background === true ? " (chạy nền)" : "";
      return { content: `Đã mở ${r.name ?? appName ?? url ?? file}${where}.` };
    }
    const row = await this.info(appName ?? "");
    const target = row.bundleId ? { bundleId: row.bundleId } : { name: row.name };
    const r = await call<AppRow & { ok: boolean }>(`apps.${action}`, target);
    const verb = action === "focus" ? "đưa lên trước" : action === "hide" ? "ẩn" : "thoát";
    if (!r.ok) return { content: `Chưa ${verb} được ${row.name}.`, isError: true };
    return { content: `Đã ${verb} ${row.name}.` };
  }
}
