// Đưa công cụ của máy chủ MCP cục bộ vào ToolRegistry của agent: tên localmcp_<máy chủ>__<công cụ>, chỉ đọc theo
// annotations.readOnlyHint (không khai thì đoán theo tiền tố), quá 40 công cụ thì chỉ gửi hai công cụ đại diện
// localmcp_find / localmcp_call. Công cụ của máy chủ đang tắt ở đoạn chat thì không có mặt trong lượt của đoạn chat đó.
import { createHash } from "node:crypto";
import type { DeskToolDef } from "../../../../shared/desktop/protocol";
import type { LocalTool, PermSpec, ToolCtx, ToolRegistry, ToolResult } from "../../contracts";
import { InputError, perm, reqStr, str } from "../common";
import type { McpConfigStore } from "./config";
import type { McpManager, McpTool } from "./manager";

export const PROXY_OVER = 40;
const MAX_NAME = 64;

/** Tên công cụ hợp lệ cho mọi nhà cung cấp model (^[a-zA-Z0-9_-]{1,64}$), ổn định, không trùng. */
export function toolName(server: string, tool: string): string {
  const clean = (s: string) => s.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "x";
  const full = `localmcp_${clean(server)}__${clean(tool)}`;
  if (full.length <= MAX_NAME) return full;
  const h = createHash("sha256").update(`${server}/${tool}`).digest("hex").slice(0, 8);
  return `${full.slice(0, MAX_NAME - 9)}_${h}`;
}

/** Chỉ đọc: theo annotations của máy chủ; không khai thì đoán theo tiền tố tên như connector. */
export function isReadOnly(t: McpTool): boolean {
  if (t.annotations?.readOnlyHint === true) return true;
  if (t.annotations?.readOnlyHint === false || t.annotations?.destructiveHint === true) return false;
  return /^(get|list|search|read)_/i.test(t.name);
}

export type Entry = { server: string; serverName: string; tool: McpTool; name: string; readOnly: boolean };

/** Công cụ có thể gọi trong đoạn chat (máy chủ đang chạy và bật cho đoạn chat). */
export function entriesFor(mgr: McpManager, store: McpConfigStore, chat: string | null): Entry[] {
  const out: Entry[] = [];
  for (const c of store.list()) {
    if (!store.isOn(c.id, chat)) continue;
    const st = mgr.state(c.id);
    if (st.status !== "ready") continue;
    for (const tool of st.tools) {
      out.push({ server: c.id, serverName: c.name, tool, name: toolName(c.id, tool.name), readOnly: isReadOnly(tool) });
    }
  }
  return out;
}

function specFor(e: Entry, args: unknown): PermSpec {
  const target = { kind: "server" as const, id: e.server, label: e.serverName };
  const key = `mcp:${e.server}/${e.tool.name}`;
  const detail = `${e.serverName} · ${e.tool.name}\n${JSON.stringify(args ?? {}, null, 2)}`;
  if (e.readOnly) return perm("mcp-read", target, key, `Đọc qua ${e.serverName}?`, detail);
  return perm("mcp-write", target, key, `Cho ${e.serverName} chạy ${e.tool.title ?? e.tool.name}?`, detail);
}

function offSpec(server: string, chat: string | null): PermSpec {
  return perm("mcp-read", { kind: "server", id: server, label: server }, `mcp:${server}`, "Máy chủ MCP đang tắt", "", {
    blocked: `Máy chủ MCP ${server} đang tắt cho đoạn chat ${chat ?? ""}. Người dùng bật lại ở menu + → Plugins.`,
  });
}

// available(conv) của hợp đồng LocalTool: bridge dùng khi dựng manifest để công cụ của máy chủ tắt ở đoạn chat không có
// mặt trong lượt. classify vẫn chặn lại lần nữa, phòng khi lời gọi tới bằng tên cũ.
export type ChatAwareTool = LocalTool & Required<Pick<LocalTool, "available">>;

export class McpToolBridge {
  private registered = new Map<string, { off: () => void; sig: string }>();

  constructor(
    private readonly reg: ToolRegistry,
    private readonly mgr: McpManager,
    private readonly store: McpConfigStore,
  ) {}

  private allReady(): Entry[] {
    const out: Entry[] = [];
    for (const c of this.store.list()) {
      if (c.disabled) continue;
      const st = this.mgr.state(c.id);
      if (st.status !== "ready") continue;
      for (const tool of st.tools) {
        const name = toolName(c.id, tool.name);
        out.push({ server: c.id, serverName: c.name, tool, name, readOnly: isReadOnly(tool) });
      }
    }
    return out;
  }

  /** Đăng ký đúng tập công cụ hiện có; gỡ những gì đã mất. Gọi lại mỗi khi máy chủ hay cấu hình đổi. */
  sync(): void {
    const all = this.allReady();
    const want = new Map<string, ChatAwareTool>();
    if (all.length > PROXY_OVER) {
      want.set("localmcp_find", this.findTool());
      want.set("localmcp_call", this.callTool());
    } else {
      for (const e of all) want.set(e.name, this.direct(e));
    }
    for (const [name, r] of this.registered) {
      const next = want.get(name);
      if (!next || JSON.stringify(next.def) !== r.sig) {
        r.off();
        this.registered.delete(name);
      }
    }
    for (const [name, t] of want) {
      if (this.registered.has(name)) continue;
      this.registered.set(name, { off: this.reg.register(t), sig: JSON.stringify(t.def) });
    }
  }

  unregisterAll(): void {
    for (const r of this.registered.values()) r.off();
    this.registered.clear();
  }

  private lookup(name: string, chat: string | null): Entry | undefined {
    return entriesFor(this.mgr, this.store, chat).find((e) => e.name === name);
  }

  private direct(e: Entry): ChatAwareTool {
    const def: DeskToolDef = {
      name: e.name,
      description: `[${e.serverName}] ${(e.tool.description ?? e.tool.title ?? e.tool.name).slice(0, 1500)}`,
      input_schema: e.tool.inputSchema ?? { type: "object" },
      readOnly: e.readOnly,
      family: "localmcp",
      label: `${e.serverName}: ${e.tool.annotations?.title ?? e.tool.title ?? e.tool.name}`,
    };
    return {
      def,
      available: (conv) => this.store.isOn(e.server, conv),
      classify: async (input, ctx) => {
        const now = this.lookup(e.name, ctx.env.conv);
        return [now ? specFor(now, input) : offSpec(e.serverName, ctx.env.conv)];
      },
      run: async (input, ctx) => {
        const now = this.lookup(e.name, ctx.env.conv);
        if (!now) throw new Error(`${e.serverName} đang tắt hoặc không chạy.`);
        return this.mgr.call(now.server, now.tool.name, input, ctx.signal);
      },
    };
  }

  private findTool(): ChatAwareTool {
    return {
      def: {
        name: "localmcp_find",
        description:
          "Tìm công cụ của các máy chủ MCP cục bộ trên máy Mac (đang bật cho đoạn chat này). Trả về tên, mô tả và " +
          "input_schema; gọi bằng localmcp_call.",
        input_schema: {
          type: "object",
          properties: { query: { type: "string" }, server: { type: "string" } },
        },
        readOnly: true,
        family: "localmcp",
        label: "Tìm công cụ MCP: {query}",
      },
      available: (conv) => entriesFor(this.mgr, this.store, conv).length > 0,
      classify: async () => [],
      run: async (input, ctx: ToolCtx): Promise<ToolResult> => {
        const q = (str(input, "query", 200) ?? "").toLowerCase();
        const server = str(input, "server", 100);
        const hits = entriesFor(this.mgr, this.store, ctx.env.conv).filter(
          (e) =>
            (!server || e.server === server || e.serverName === server) &&
            (!q || `${e.tool.name} ${e.tool.description ?? ""} ${e.serverName}`.toLowerCase().includes(q)),
        );
        const lines = hits.slice(0, 25).map((e) =>
          JSON.stringify({
            tool: e.name,
            server: e.serverName,
            readOnly: e.readOnly,
            description: (e.tool.description ?? "").slice(0, 400),
            input_schema: e.tool.inputSchema,
          }),
        );
        return { content: hits.length ? lines.join("\n") : "Không có công cụ MCP nào khớp." };
      },
    };
  }

  private callTool(): ChatAwareTool {
    return {
      def: {
        name: "localmcp_call",
        description: "Gọi một công cụ MCP cục bộ tìm được bằng localmcp_find: { tool, arguments }.",
        input_schema: {
          type: "object",
          properties: { tool: { type: "string" }, arguments: { type: "object" } },
          required: ["tool"],
        },
        readOnly: false,
        family: "localmcp",
        label: "Công cụ MCP: {tool}",
      },
      available: (conv) => entriesFor(this.mgr, this.store, conv).length > 0,
      classify: async (input, ctx) => {
        const name = reqStr(input, "tool", 100);
        const e = this.lookup(name, ctx.env.conv);
        if (!e) throw new InputError(`Không có công cụ ${name} đang bật; tìm lại bằng localmcp_find.`);
        return [specFor(e, input.arguments)];
      },
      run: async (input, ctx) => {
        const name = reqStr(input, "tool", 100);
        const e = this.lookup(name, ctx.env.conv);
        if (!e) throw new InputError(`Không có công cụ ${name} đang bật; tìm lại bằng localmcp_find.`);
        const raw = input.arguments;
        const args = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
        return this.mgr.call(e.server, e.tool.name, args, ctx.signal);
      },
    };
  }
}
