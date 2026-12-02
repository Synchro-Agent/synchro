// Cài, nâng cấp, gỡ tiện ích .mcpb và dựng lệnh chạy cho mọi máy chủ MCP (thay biến, Node, bí mật từ kho).
import { existsSync, realpathSync, rmSync } from "node:fs";
import path from "node:path";
import type { McpConfigStore, McpServerConfig } from "./config";
import { readManifest, safeExtract, substitute, substituteOne, type McpbManifest, type UserConfigField } from "./mcpb";
import type { SecretBox } from "./vault";

export type InstallInput = {
  file: string;
  extRoot: string;
  store: McpConfigStore;
  vault: SecretBox;
  values: Record<string, unknown>;
  // Đường dẫn do hộp chọn gốc trả về trong phiên này: trường directory / file chỉ nhận những đường dẫn này.
  picked: (p: string) => boolean;
  allChats: boolean;
  // Nơi lấy gói: "file" (hộp chọn tệp) hoặc https://máy chủ (liên kết synchro://mcpb).
  origin: string;
  // Người dùng đã đồng ý ở hộp xác nhận gốc rằng gói này thay tiện ích cùng tên của tác giả hay nguồn khác.
  replace?: boolean;
};

/** Gói mới trùng tên với tiện ích đã cài nhưng khác tác giả hoặc nguồn: cần người dùng xác nhận thay thế. */
export class ReplaceNeeded extends Error {
  constructor(
    readonly old: McpServerConfig,
    readonly manifest: McpbManifest,
  ) {
    super(`Gói ${manifest.name} trùng tên với ${old.name} đã cài nhưng khác tác giả hoặc nguồn.`);
    this.name = "ReplaceNeeded";
  }
}

/** Tiện ích đã cài cùng tên manifest, và có phải cùng chủ (tác giả và nguồn khớp) để nâng cấp tại chỗ không. */
export function existing(
  store: McpConfigStore,
  m: McpbManifest,
  origin: string,
): { old: McpServerConfig; trusted: boolean } | null {
  const pkgOf = (c: McpServerConfig) => c.ext?.pkg ?? path.basename(c.ext?.dir ?? "").replace(/@[^@]*$/, "");
  const old = store.list().find((c) => c.kind === "mcpb" && pkgOf(c) === m.name);
  if (!old?.ext) return null;
  const trusted = old.ext.author === m.author.name && (old.ext.origin ?? "file") === origin;
  return { old, trusted };
}

type Value = string | string[] | number | boolean;

/** Kiểm giá trị người dùng nhập cho user_config theo manifest. Trả về lỗi bằng lời theo từng trường. */
export function checkValues(
  m: McpbManifest,
  values: Record<string, unknown>,
  picked: (p: string) => boolean,
): { ok: Record<string, Value>; errors: string[] } {
  const ok: Record<string, Value> = {};
  const errors: string[] = [];
  for (const [k, f] of Object.entries(m.user_config) as [string, UserConfigField][]) {
    let v = values[k];
    if (v === undefined || v === "" || (Array.isArray(v) && !v.length)) {
      if (f.default !== undefined) {
        const d = f.default;
        v = Array.isArray(d) ? d.map((x) => substituteOne(String(x), { dirname: "", userConfig: {} })) : d;
        if (typeof v === "string") v = substituteOne(v, { dirname: "", userConfig: {} });
        ok[k] = v as Value;
        continue;
      }
      if (f.required) errors.push(`${f.title}: bắt buộc`);
      continue;
    }
    if (f.type === "number") {
      const n = typeof v === "number" ? v : Number(v);
      if (!Number.isFinite(n)) errors.push(`${f.title}: phải là số`);
      else if ((f.min !== undefined && n < f.min) || (f.max !== undefined && n > f.max)) {
        errors.push(`${f.title}: ngoài khoảng cho phép`);
      } else ok[k] = n;
    } else if (f.type === "boolean") {
      ok[k] = v === true || v === "true";
    } else if (f.type === "directory" || f.type === "file") {
      const list = Array.isArray(v) ? v : [v];
      if (list.some((p) => typeof p !== "string" || !picked(p))) {
        errors.push(`${f.title}: hãy chọn bằng nút Chọn… (không gõ tay đường dẫn)`);
      } else ok[k] = f.multiple ? (list as string[]) : (list[0] as string);
    } else {
      if (typeof v !== "string" || v.length > 10_000) errors.push(`${f.title}: phải là chuỗi`);
      else ok[k] = v;
    }
  }
  return { ok, errors };
}

export async function installMcpb(i: InstallInput): Promise<McpServerConfig> {
  const m = await readManifest(i.file);
  const { ok, errors } = checkValues(m, i.values, i.picked);
  if (errors.length) throw new Error(errors.join("; "));
  // Nâng cấp tại chỗ (giữ id, bí mật, công tắc, quy tắc "Luôn") chỉ khi cùng tác giả và cùng nguồn. Khác thì là một
  // tiện ích khác mượn tên: phải được người dùng đồng ý thay, tiện ích đang cài bị gỡ hẳn (cả bí mật) và gói mới nhận
  // id mới.
  const found = existing(i.store, m, i.origin);
  if (found && !found.trusted && !i.replace) throw new ReplaceNeeded(found.old, m);
  if (found && !found.trusted) uninstall(found.old.id, i.store, i.vault, i.extRoot);
  const old = found?.trusted ? found.old : undefined;
  const id = old?.id ?? i.store.newId(m.display_name ?? m.name);
  const dest = path.join(i.extRoot, `${m.name}@${m.version}`);
  await safeExtract(i.file, dest);
  const entry = path.join(dest, m.server.entry_point);
  if (!existsSync(entry) || !realpathSync(entry).startsWith(realpathSync(dest) + path.sep)) {
    rmSync(dest, { recursive: true, force: true });
    throw new Error(`Gói thiếu tệp chạy ${m.server.entry_point}`);
  }
  const sensitive = Object.entries(m.user_config)
    .filter(([, f]) => f.sensitive)
    .map(([k]) => k);
  const plain: Record<string, Value> = {};
  for (const [k, v] of Object.entries(ok)) {
    if (sensitive.includes(k)) i.vault.set(`mcp:${id}:user_config.${k}`, Array.isArray(v) ? v.join(",") : String(v));
    else plain[k] = v;
  }
  const cfg: McpServerConfig = {
    id,
    name: m.display_name ?? m.name,
    kind: "mcpb",
    source: "mcpb",
    command: m.server.mcp_config.command,
    args: m.server.mcp_config.args,
    env: m.server.mcp_config.env,
    secretEnv: [],
    allChats: old?.allChats ?? i.allChats,
    ext: {
      dir: dest,
      version: m.version,
      author: m.author.name,
      description: m.description,
      userConfig: plain,
      sensitive,
      runtime: m.server.type,
      pkg: m.name,
      origin: i.origin,
    },
    added: old?.added ?? Date.now(),
  };
  i.store.upsert(cfg);
  if (old?.ext && old.ext.dir !== dest) {
    rmSync(old.ext.dir, { recursive: true, force: true });
  }
  return cfg;
}

/** Gỡ: xóa thư mục cài (chỉ khi nằm trong thư mục tiện ích), xóa mọi bí mật của máy chủ, xóa cấu hình. */
export function uninstall(id: string, store: McpConfigStore, vault: SecretBox, extRoot: string): void {
  const c = store.get(id);
  if (!c) return;
  if (c.ext && path.resolve(c.ext.dir).startsWith(path.resolve(extRoot) + path.sep)) {
    rmSync(c.ext.dir, { recursive: true, force: true });
  }
  for (const n of vault.names()) if (n.startsWith(`mcp:${id}:`)) vault.remove(n);
  store.remove(id);
}

export type Launch = { command: string; args: string[]; env: Record<string, string>; cwd?: string };

function which(cmd: string, env: NodeJS.ProcessEnv): string | null {
  for (const dir of (env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const p = path.join(dir, cmd);
    if (existsSync(p)) return p;
  }
  return null;
}

const RUNTIME_HINT: Record<string, string> = {
  python: "Tiện ích này cần Python 3. Cài bằng `brew install python` hoặc từ python.org rồi bấm Khởi động lại.",
  python3: "Tiện ích này cần Python 3. Cài bằng `brew install python` hoặc từ python.org rồi bấm Khởi động lại.",
  uv: "Tiện ích này cần uv. Cài bằng `brew install uv` rồi bấm Khởi động lại.",
  uvx: "Tiện ích này cần uv. Cài bằng `brew install uv` rồi bấm Khởi động lại.",
  npx: "Máy chủ này cần Node.js (npx). Cài bằng `brew install node` rồi bấm Khởi động lại.",
  node: "Tiện ích này cần Node.js. Cài bằng `brew install node` hoặc từ nodejs.org rồi bấm Khởi động lại.",
};

/**
 * Lệnh chạy thật của một máy chủ: môi trường đăng nhập của người dùng (PATH đúng như Terminal), biến của cấu hình, bí
 * mật từ kho. Tiện ích type "node" chạy bằng Node đóng kèm app (bundledNode) nếu có, không thì Node của máy. Không bao
 * giờ chạy bằng chính tệp chạy của Synchro (ELECTRON_RUN_AS_NODE): cầu chì RunAsNode phải tắt khi đóng gói, nếu không
 * mọi tiến trình trên máy chạy được JS dưới danh tính và quyền macOS của Synchro.
 */
export function launchSpec(
  c: McpServerConfig,
  vault: SecretBox,
  loginEnv: NodeJS.ProcessEnv,
  bundledNode: string | null,
): Launch {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(loginEnv)) if (typeof v === "string") env[k] = v;
  const userConfig: Record<string, Value | undefined> = { ...(c.ext?.userConfig ?? {}) };
  for (const k of c.ext?.sensitive ?? []) userConfig[k] = vault.get(`mcp:${c.id}:user_config.${k}`) ?? undefined;
  const vars = { dirname: c.ext?.dir ?? "", userConfig };
  for (const [k, v] of Object.entries(c.env)) env[k] = substituteOne(v, vars);
  for (const k of c.secretEnv) {
    const v = vault.get(`mcp:${c.id}:${k}`);
    if (v !== null) env[k] = v;
  }
  let command = substituteOne(c.command, vars);
  const args = substitute(c.args, vars);
  delete env.ELECTRON_RUN_AS_NODE;
  if (c.ext?.runtime === "node" && (command === "node" || command === "nodejs")) {
    const node = bundledNode && existsSync(bundledNode) ? bundledNode : which("node", env);
    if (!node) throw new Error(RUNTIME_HINT.node);
    command = node;
  } else if (c.ext && !path.isAbsolute(command) && command.includes("/")) {
    command = path.join(c.ext.dir, command);
  }
  if (c.ext?.runtime === "binary" && path.isAbsolute(command)) {
    const real = existsSync(command) ? realpathSync(command) : command;
    if (!real.startsWith(realpathSync(c.ext.dir) + path.sep)) {
      throw new Error("Tệp chạy của tiện ích nằm ngoài thư mục cài đặt.");
    }
  }
  if (!path.isAbsolute(command)) {
    // Đường dẫn tuyệt đối ngay ở đây: trình khởi chạy (synchro-helper) không phải đoán PATH.
    const found = which(command, env);
    if (!found) throw new Error(RUNTIME_HINT[command] ?? `Không tìm thấy lệnh "${command}" trong PATH của máy.`);
    command = found;
  }
  return { command, args, env, cwd: c.cwd ?? c.ext?.dir };
}

/**
 * Chạy máy chủ qua `synchro-helper --exec-disclaimed`: helper thay mình bằng lệnh của máy chủ (posix_spawn SETEXEC) và
 * từ bỏ "trách nhiệm" TCC, nên macOS coi máy chủ là chủ của chính nó. Máy chủ bên thứ ba vì thế không thừa hưởng quyền
 * Ghi màn hình, Trợ năng, Tự động hóa đã cấp cho Synchro, và muốn chụp màn hình hay gửi phím thì macOS hỏi riêng.
 */
export function viaLauncher(spec: Launch, launcher: string | null): Launch {
  if (!launcher) return spec;
  return { ...spec, command: launcher, args: ["--exec-disclaimed", "--", spec.command, ...spec.args] };
}
