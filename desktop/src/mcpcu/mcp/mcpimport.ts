// "Nhập cấu hình MCP": đọc tệp JSON người dùng tự chọn bằng hộp chọn gốc, theo định dạng chuẩn
// { "mcpServers": { "<tên>": { "command", "args", "env" } } }. Không tự đọc thư mục cấu hình của ứng dụng nào.
// Biến môi trường có dáng bí mật (khóa API, token) được chuyển vào kho bí mật, không nằm rõ trong servers.json.
import type { McpConfigStore, McpServerConfig } from "./config";
import { looksSecret, type SecretBox } from "./vault";

export type ImportCandidate = {
  key: string;
  command: string;
  args: string[];
  envNames: string[];
  secretNames: string[];
  exists: boolean;
  // Máy chủ từ xa (url) hay thiếu lệnh: không nhập được, nói rõ lý do.
  skip?: string;
};

type Raw = { command?: unknown; args?: unknown; env?: unknown; url?: unknown; type?: unknown };

// Tệp cấu hình MCP lớn nhất chấp nhận: đủ cho hàng trăm máy chủ, chặn tệp lạ quá cỡ.
export const IMPORT_MAX_BYTES = 1024 * 1024;
const MAX_SERVERS = 100;

/** Đọc chữ JSON; lỗi bằng lời. Nhận cả tệp chỉ có bảng máy chủ (không bọc trong mcpServers). */
export function parseMcpJson(text: string): Record<string, Raw> {
  if (text.length > IMPORT_MAX_BYTES) throw new Error("Tệp cấu hình quá lớn.");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Error(`Tệp không phải JSON hợp lệ: ${(e as Error).message}`);
  }
  if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error("Tệp cấu hình phải là một bảng JSON.");
  const o = json as Record<string, unknown>;
  const servers = "mcpServers" in o ? o.mcpServers : o;
  if (!servers || typeof servers !== "object" || Array.isArray(servers)) {
    throw new Error('Không thấy bảng "mcpServers" trong tệp.');
  }
  const entries = Object.entries(servers as Record<string, unknown>).filter(
    (e): e is [string, Raw] => !!e[1] && typeof e[1] === "object" && !Array.isArray(e[1]),
  );
  if (!entries.length) throw new Error('Bảng "mcpServers" chưa có máy chủ nào.');
  if (entries.length > MAX_SERVERS) throw new Error(`Tệp có quá ${MAX_SERVERS} máy chủ.`);
  return Object.fromEntries(entries);
}

/** Máy chủ trong tệp, chỉ tên biến (không giá trị), để hộp xác nhận gốc liệt kê đúng lệnh sẽ chạy. */
export function importCandidates(servers: Record<string, Raw>, store: McpConfigStore): ImportCandidate[] {
  const have = new Set(store.list().map((c) => `${c.command} ${c.args.join(" ")}`));
  return Object.entries(servers).map(([key, r]) => {
    const env = r.env && typeof r.env === "object" ? Object.keys(r.env as object) : [];
    const args = Array.isArray(r.args) ? r.args.filter((a): a is string => typeof a === "string") : [];
    const command = typeof r.command === "string" ? r.command : "";
    const c: ImportCandidate = {
      key: key.slice(0, 80),
      command,
      args,
      envNames: env,
      secretNames: env.filter(looksSecret),
      exists: have.has(`${command} ${args.join(" ")}`),
    };
    if (!command) c.skip = r.url ? "máy chủ từ xa (url): thêm ở Connector của Synchro" : "thiếu lệnh chạy";
    else if (c.exists) c.skip = "đã có";
    return c;
  });
}

/** Thêm những máy chủ nhập được. Trả về cấu hình đã thêm. */
export function importServers(
  servers: Record<string, Raw>,
  keys: string[],
  store: McpConfigStore,
  vault: SecretBox,
  allChats: boolean,
): McpServerConfig[] {
  const added: McpServerConfig[] = [];
  for (const key of keys) {
    const r = servers[key];
    if (!r || typeof r.command !== "string" || !r.command) continue;
    const id = store.newId(key);
    const env: Record<string, string> = {};
    const secretEnv: string[] = [];
    for (const [k, v] of Object.entries((r.env as Record<string, unknown>) ?? {})) {
      if (typeof v !== "string" || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(k)) continue;
      if (looksSecret(k)) {
        vault.set(`mcp:${id}:${k}`, v);
        secretEnv.push(k);
      } else env[k] = v;
    }
    const cfg: McpServerConfig = {
      id,
      name: key.slice(0, 80),
      kind: "mcp",
      source: "import",
      command: r.command,
      args: Array.isArray(r.args) ? r.args.filter((a): a is string => typeof a === "string").slice(0, 100) : [],
      env,
      secretEnv,
      allChats,
      added: Date.now(),
    };
    store.upsert(cfg);
    added.push(cfg);
  }
  return added;
}
