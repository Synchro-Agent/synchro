// Tiện ích .mcpb (định dạng MCPB công khai, trước đây là .dxt): zip có manifest.json ở gốc. Đọc và kiểm manifest,
// giải nén an toàn (chặn "..", đường dẫn tuyệt đối, symlink; tối đa 200 MB và 10 000 tệp, đếm byte thật khi giải
// nén), thay biến ${…} trong lệnh chạy.
import { createWriteStream, mkdirSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import yauzl from "yauzl";

export const LIMITS = { bytes: 200 * 1024 * 1024, files: 10_000, manifest: 1024 * 1024 };

export type UserConfigField = {
  type: "string" | "number" | "boolean" | "directory" | "file";
  title: string;
  description?: string;
  required?: boolean;
  sensitive?: boolean;
  multiple?: boolean;
  default?: string | number | boolean | string[];
  min?: number;
  max?: number;
};

export type McpbManifest = {
  manifest_version: string;
  name: string;
  display_name?: string;
  version: string;
  description: string;
  author: { name: string; email?: string; url?: string };
  server: {
    type: "node" | "python" | "binary" | "uv";
    entry_point: string;
    mcp_config: { command: string; args: string[]; env: Record<string, string> };
  };
  user_config: Record<string, UserConfigField>;
  tools: { name: string; description?: string }[];
  prompts: { name: string; description?: string }[];
  compatibility?: { platforms?: string[]; runtimes?: Record<string, string> };
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/** Đường dẫn tương đối an toàn bên trong gói: không tuyệt đối, không "..", không ký tự điều khiển. */
export function safeRelative(p: string): boolean {
  if (!p || p.includes("\0") || p.includes("\\")) return false;
  if (p.startsWith("/") || /^[a-zA-Z]:/.test(p)) return false;
  return !p.split("/").some((seg) => seg === "..");
}

export function validateManifest(raw: unknown): { ok: true; manifest: McpbManifest } | { ok: false; errors: string[] } {
  const e: string[] = [];
  if (!isObj(raw)) return { ok: false, errors: ["manifest.json không phải một đối tượng JSON"] };
  const version = raw.manifest_version ?? raw.dxt_version;
  if (!isStr(version)) e.push("thiếu manifest_version");
  if (!isStr(raw.name) || !/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(raw.name)) {
    e.push("name phải là chữ, số, . _ - (tối đa 64 ký tự)");
  }
  if (!isStr(raw.version) || !/^\d+\.\d+\.\d+([-+][\w.-]+)?$/.test(raw.version)) e.push("version phải dạng 1.2.3");
  if (!isStr(raw.description)) e.push("thiếu description");
  if (!isObj(raw.author) || !isStr(raw.author.name)) e.push("thiếu author.name");
  const server = raw.server;
  if (!isObj(server)) {
    e.push("thiếu server");
  } else {
    if (!["node", "python", "binary", "uv"].includes(server.type as string)) {
      e.push("server.type phải là node, python, binary hoặc uv");
    }
    if (!isStr(server.entry_point) || !safeRelative(server.entry_point)) {
      e.push("server.entry_point phải là đường dẫn tương đối trong gói");
    }
    const mc = server.mcp_config;
    if (!isObj(mc) || !isStr(mc.command)) e.push("thiếu server.mcp_config.command");
    else {
      if (mc.args !== undefined && (!Array.isArray(mc.args) || mc.args.some((a) => typeof a !== "string"))) {
        e.push("server.mcp_config.args phải là mảng chuỗi");
      }
      if (mc.env !== undefined && (!isObj(mc.env) || Object.values(mc.env).some((v) => typeof v !== "string"))) {
        e.push("server.mcp_config.env phải là bảng chuỗi");
      }
    }
  }
  const uc = raw.user_config ?? {};
  if (!isObj(uc)) e.push("user_config phải là bảng");
  else {
    for (const [k, f] of Object.entries(uc)) {
      if (!/^[A-Za-z_][\w-]{0,63}$/.test(k)) e.push(`user_config.${k}: tên khóa không hợp lệ`);
      if (!isObj(f) || !["string", "number", "boolean", "directory", "file"].includes(f.type as string)) {
        e.push(`user_config.${k}: type không hợp lệ`);
      } else if (!isStr(f.title)) e.push(`user_config.${k}: thiếu title`);
    }
  }
  const compat = raw.compatibility;
  if (isObj(compat) && Array.isArray(compat.platforms) && !compat.platforms.includes("darwin")) {
    e.push("tiện ích này không hỗ trợ macOS (compatibility.platforms)");
  }
  if (e.length) return { ok: false, errors: e };
  const s = server as Record<string, unknown>;
  const mc = s.mcp_config as Record<string, unknown>;
  const list = (v: unknown) =>
    Array.isArray(v)
      ? v.filter(isObj).map((t) => ({ name: String(t.name ?? ""), description: t.description as string | undefined }))
      : [];
  return {
    ok: true,
    manifest: {
      manifest_version: String(version),
      name: raw.name as string,
      display_name: isStr(raw.display_name) ? raw.display_name : undefined,
      version: raw.version as string,
      description: raw.description as string,
      author: raw.author as McpbManifest["author"],
      server: {
        type: s.type as McpbManifest["server"]["type"],
        entry_point: s.entry_point as string,
        mcp_config: {
          command: mc.command as string,
          args: (mc.args as string[] | undefined) ?? [],
          env: (mc.env as Record<string, string> | undefined) ?? {},
        },
      },
      user_config: uc as Record<string, UserConfigField>,
      tools: list(raw.tools),
      prompts: list(raw.prompts),
      compatibility: isObj(compat) ? (compat as McpbManifest["compatibility"]) : undefined,
    },
  };
}

export type SubstVars = {
  dirname: string;
  userConfig: Record<string, string | string[] | number | boolean | undefined>;
  home?: string;
};

/**
 * Thay ${__dirname}, ${user_config.x}, ${HOME}, ${DESKTOP}, ${DOCUMENTS}, ${DOWNLOADS}, ${pathSeparator} (và ${/}).
 * Tham số đúng bằng "${user_config.x}" với giá trị nhiều mục thì nở thành nhiều tham số. Biến lạ là lỗi.
 */
export function substitute(args: string[], v: SubstVars): string[] {
  const out: string[] = [];
  for (const a of args) {
    const whole = /^\$\{user_config\.([\w-]+)\}$/.exec(a);
    if (whole && Array.isArray(v.userConfig[whole[1]])) {
      out.push(...(v.userConfig[whole[1]] as string[]).map(String));
      continue;
    }
    out.push(substituteOne(a, v));
  }
  return out;
}

export function substituteOne(s: string, v: SubstVars): string {
  const home = v.home ?? homedir();
  return s.replace(/\$\{([^}]+)\}/g, (_m, name: string) => {
    if (name === "__dirname") return v.dirname;
    if (name === "HOME") return home;
    if (name === "DESKTOP") return path.join(home, "Desktop");
    if (name === "DOCUMENTS") return path.join(home, "Documents");
    if (name === "DOWNLOADS") return path.join(home, "Downloads");
    if (name === "pathSeparator" || name === "/") return path.sep;
    if (name.startsWith("user_config.")) {
      const val = v.userConfig[name.slice("user_config.".length)];
      if (val === undefined) return "";
      return Array.isArray(val) ? val.join(",") : String(val);
    }
    throw new Error(`Biến lạ trong cấu hình tiện ích: \${${name}}`);
  });
}

function openZip(file: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) =>
    yauzl.open(file, { lazyEntries: true, autoClose: false, strictFileNames: true }, (err, zf) =>
      err || !zf ? reject(err ?? new Error("Không mở được tệp zip")) : resolve(zf),
    ),
  );
}

function entryStream(zf: yauzl.ZipFile, e: yauzl.Entry): Promise<NodeJS.ReadableStream> {
  return new Promise((resolve, reject) =>
    zf.openReadStream(e, (err, s) => {
      if (err || !s) reject(err ?? new Error("Không đọc được mục trong zip"));
      else resolve(s);
    }),
  );
}

const isSymlink = (e: yauzl.Entry) => ((e.externalFileAttributes >>> 16) & 0o170000) === 0o120000;
const isExec = (e: yauzl.Entry) => ((e.externalFileAttributes >>> 16) & 0o111) !== 0;

/** Đọc manifest.json ở gốc gói mà không giải nén cả gói. */
export async function readManifest(file: string): Promise<McpbManifest> {
  const zf = await openZip(file);
  try {
    const found = await new Promise<yauzl.Entry | null>((resolve, reject) => {
      zf.on("entry", (e: yauzl.Entry) => (e.fileName === "manifest.json" ? resolve(e) : zf.readEntry()));
      zf.on("end", () => resolve(null));
      zf.on("error", reject);
      zf.readEntry();
    });
    if (!found) throw new Error("Gói .mcpb không có manifest.json ở gốc");
    if (found.uncompressedSize > LIMITS.manifest) throw new Error("manifest.json quá lớn");
    const chunks: Buffer[] = [];
    for await (const c of await entryStream(zf, found)) chunks.push(c as Buffer);
    let json: unknown;
    try {
      json = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch (e) {
      throw new Error(`manifest.json không phải JSON hợp lệ: ${(e as Error).message}`);
    }
    const r = validateManifest(json);
    if (!r.ok) throw new Error(`manifest.json chưa đúng: ${r.errors.join("; ")}`);
    return r.manifest;
  } finally {
    zf.close();
  }
}

/**
 * Giải nén vào dest qua thư mục tạm cạnh đó rồi đổi tên một lần. Lỗi ở bất kỳ mục nào thì bỏ cả gói.
 * Không tin kích thước khai trong zip: đếm byte thật khi ghi.
 */
export async function safeExtract(
  file: string,
  dest: string,
  limits = LIMITS,
): Promise<{ files: number; bytes: number }> {
  const tmp = `${dest}.partial-${process.pid}-${Date.now()}`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  const zf = await openZip(file);
  let files = 0;
  let bytes = 0;
  try {
    await new Promise<void>((resolve, reject) => {
      zf.on("error", reject);
      zf.on("end", () => resolve());
      zf.on("entry", (e: yauzl.Entry) => {
        (async () => {
          const name = e.fileName;
          if (!safeRelative(name)) throw new Error(`Gói có đường dẫn không an toàn: ${name}`);
          if (isSymlink(e)) throw new Error(`Gói có liên kết tượng trưng (symlink), không cài: ${name}`);
          const out = path.join(tmp, name);
          if (!out.startsWith(tmp + path.sep)) throw new Error(`Gói có đường dẫn ra ngoài thư mục cài: ${name}`);
          if (name.endsWith("/")) {
            mkdirSync(out, { recursive: true });
            return;
          }
          if (++files > limits.files) throw new Error(`Gói có hơn ${limits.files} tệp`);
          mkdirSync(path.dirname(out), { recursive: true });
          const counter = new Transform({
            transform(chunk: Buffer, _enc, cb) {
              bytes += chunk.length;
              const mb = Math.round(limits.bytes / 1048576);
              if (bytes > limits.bytes) cb(new Error(`Gói lớn hơn ${mb} MB khi giải nén`));
              else cb(null, chunk);
            },
          });
          const mode = isExec(e) ? 0o755 : 0o644;
          await pipeline(await entryStream(zf, e), counter, createWriteStream(out, { mode, flags: "wx" }));
        })().then(
          () => zf.readEntry(),
          (err: Error) => reject(err),
        );
      });
      zf.readEntry();
    });
    rmSync(dest, { recursive: true, force: true });
    mkdirSync(path.dirname(dest), { recursive: true });
    renameSync(tmp, dest);
    return { files, bytes };
  } catch (e) {
    rmSync(tmp, { recursive: true, force: true });
    throw e;
  } finally {
    zf.close();
  }
}
