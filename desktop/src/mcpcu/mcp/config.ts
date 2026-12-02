// Cấu hình máy chủ MCP cục bộ (thêm tay, nhập từ tệp cấu hình JSON, cài từ .mcpb) và công tắc theo đoạn chat.
// Lưu ở <userData>/mcp/servers.json, có chữ ký HMAC: máy chủ trong tệp được tự chạy mỗi lần mở app, dưới danh tính
// của Synchro, nên một tiến trình khác không được tự thêm máy chủ vào đây. Tệp sai chữ ký thì không chạy máy chủ nào.
// Giá trị bí mật không nằm ở đây: chỉ có tên biến, giá trị ở kho bí mật.
import { readSigned, writeSigned, type Signer } from "../common";

export type McpServerConfig = {
  id: string;
  name: string;
  kind: "mcp" | "mcpb";
  source: "manual" | "import" | "mcpb";
  command: string;
  args: string[];
  // Biến môi trường thường. Có thể chứa ${user_config.x}, ${HOME}… (thay lúc chạy).
  env: Record<string, string>;
  // Tên biến môi trường lấy giá trị từ kho bí mật (khóa mcp:<id>:<tên>).
  secretEnv: string[];
  cwd?: string;
  // Bật mặc định cho mọi đoạn chat (người dùng đánh dấu "mọi đoạn chat").
  allChats: boolean;
  disabled?: boolean;
  ext?: {
    dir: string;
    version: string;
    author: string;
    description: string;
    // Giá trị user_config không bí mật; khóa bí mật nằm trong kho (mcp:<id>:user_config.<khóa>).
    userConfig: Record<string, string | string[] | number | boolean>;
    sensitive: string[];
    runtime: "node" | "python" | "binary" | "uv";
    // Tên trong manifest và nơi tải gói ("file" hoặc https://máy chủ): nâng cấp tại chỗ chỉ khi cả tên, tác giả và
    // nguồn đều khớp.
    pkg?: string;
    origin?: string;
  };
  added: number;
};

// retired: id đã từng dùng. Không cấp lại, để quy tắc "Luôn cho phép" của cầu nối (khóa mcp:<id>/<công cụ>) và
// công tắc theo đoạn chat của máy chủ cũ không bao giờ rơi vào một máy chủ khác trùng tên.
type Stored = {
  servers: McpServerConfig[];
  chats: Record<string, Record<string, boolean>>;
  chatOrder: string[];
  retired: string[];
};
const MAX_CHATS = 500;
const MAX_RETIRED = 2000;

export function slug(s: string): string {
  const out = s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return out.slice(0, 40) || "server";
}

function clean(raw: unknown): Stored {
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<Stored>;
  const servers = Array.isArray(o.servers)
    ? o.servers.filter(
        (s): s is McpServerConfig =>
          !!s && typeof s.id === "string" && typeof s.command === "string" && Array.isArray(s.args),
      )
    : [];
  for (const s of servers) {
    s.env = s.env && typeof s.env === "object" ? s.env : {};
    s.secretEnv = Array.isArray(s.secretEnv) ? s.secretEnv : [];
    s.allChats = s.allChats !== false;
  }
  const chats = o.chats && typeof o.chats === "object" ? o.chats : {};
  const chatOrder = Array.isArray(o.chatOrder) ? o.chatOrder.filter((c) => typeof c === "string" && chats[c]) : [];
  const retired = Array.isArray(o.retired) ? o.retired.filter((c) => typeof c === "string") : [];
  return { servers, chats, chatOrder, retired };
}

export class McpConfigStore {
  private s: Stored;
  private listeners = new Set<() => void>();
  readonly tampered: boolean;

  constructor(
    private readonly file: string,
    private readonly log: (m: string) => void,
    private readonly signer: Signer,
  ) {
    const r = readSigned<unknown>(file, {}, signer, log);
    this.tampered = r.tampered;
    this.s = clean(r.value);
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private save(): void {
    writeSigned(this.file, this.s, this.signer);
    for (const cb of this.listeners) cb();
  }

  list(): McpServerConfig[] {
    return this.s.servers.map((x) => ({ ...x, args: [...x.args], env: { ...x.env }, secretEnv: [...x.secretEnv] }));
  }

  get(id: string): McpServerConfig | undefined {
    return this.list().find((x) => x.id === id);
  }

  /** Id ngắn, ổn định, không trùng: dùng trong tên công cụ localmcp_<id>__<công cụ>. */
  newId(name: string): string {
    const base = slug(name).slice(0, 24);
    const taken = new Set([...this.s.servers.map((x) => x.id), ...this.s.retired]);
    if (!taken.has(base)) return base;
    for (let i = 2; ; i++) if (!taken.has(`${base}_${i}`)) return `${base}_${i}`;
  }

  upsert(c: McpServerConfig): void {
    const i = this.s.servers.findIndex((x) => x.id === c.id);
    if (i >= 0) this.s.servers[i] = c;
    else this.s.servers.push(c);
    this.save();
  }

  remove(id: string): void {
    this.s.servers = this.s.servers.filter((x) => x.id !== id);
    for (const c of Object.keys(this.s.chats)) delete this.s.chats[c][id];
    this.s.retired = [...this.s.retired.filter((x) => x !== id), id].slice(-MAX_RETIRED);
    this.save();
  }

  /** Máy chủ có bật cho đoạn chat này không: công tắc riêng của đoạn chat, nếu không thì theo "mọi đoạn chat". */
  isOn(id: string, chat: string | null): boolean {
    const c = this.s.servers.find((x) => x.id === id);
    if (!c || c.disabled) return false;
    const own = chat ? this.s.chats[chat]?.[id] : undefined;
    return own ?? c.allChats;
  }

  setChat(chat: string, id: string, on: boolean): void {
    if (!this.s.servers.some((x) => x.id === id)) throw new Error("Không có máy chủ MCP này");
    this.s.chats[chat] = { ...(this.s.chats[chat] ?? {}), [id]: on };
    this.s.chatOrder = [...this.s.chatOrder.filter((c) => c !== chat), chat];
    // Giữ gọn: chỉ nhớ công tắc của 500 đoạn chat gần nhất.
    while (this.s.chatOrder.length > MAX_CHATS) delete this.s.chats[this.s.chatOrder.shift()!];
    this.save();
  }

  /** Đoạn chat nháp ("new:…") vừa có id thật: chuyển công tắc sang id mới. */
  rebind(from: string, to: string): void {
    const own = this.s.chats[from];
    if (!own) return;
    this.s.chats[to] = { ...own, ...(this.s.chats[to] ?? {}) };
    delete this.s.chats[from];
    this.s.chatOrder = [...this.s.chatOrder.filter((c) => c !== from && c !== to), to];
    this.save();
  }
}
