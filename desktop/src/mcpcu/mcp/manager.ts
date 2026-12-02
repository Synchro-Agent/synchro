// Chạy máy chủ MCP cục bộ qua stdio bằng @modelcontextprotocol/sdk. Mỗi máy chủ: một tiến trình, nhật ký stderr riêng,
// tự khởi động lại khi chết (lùi dần, tối đa 5 lần trong 10 phút), danh sách công cụ cập nhật khi máy chủ báo đổi.
import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ToolListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import type { DeskImage } from "../../../../shared/desktop/protocol";
import type { ToolResult } from "../../contracts";
import { cut } from "../common";
import type { McpConfigStore, McpServerConfig } from "./config";
import type { Launch } from "./install";

export type McpTool = {
  name: string;
  title?: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; title?: string };
};
export type ServerStatus = "stopped" | "starting" | "ready" | "error";
export type ServerState = { id: string; status: ServerStatus; tools: McpTool[]; error?: string; pid?: number | null };

type Live = {
  client: Client;
  transport: StdioClientTransport;
  stopping: boolean;
};

export type ManagerOptions = {
  store: McpConfigStore;
  launch: (c: McpServerConfig) => Promise<Launch>;
  logDir: string;
  log: (m: string) => void;
  version: string;
  restartWindowMs?: number;
  maxRestarts?: number;
  baseBackoffMs?: number;
};

const LOG_CAP = 1024 * 1024;

export class McpManager {
  private live = new Map<string, Live>();
  private states = new Map<string, ServerState>();
  private crashes = new Map<string, number[]>();
  private timers = new Map<string, NodeJS.Timeout>();
  private listeners = new Set<() => void>();

  constructor(private readonly o: ManagerOptions) {}

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    for (const cb of this.listeners) cb();
  }

  private set(id: string, patch: Partial<ServerState>): void {
    const prev = this.states.get(id) ?? { id, status: "stopped" as const, tools: [] };
    this.states.set(id, { ...prev, ...patch, id });
    this.emit();
  }

  state(id: string): ServerState {
    return this.states.get(id) ?? { id, status: "stopped", tools: [] };
  }

  all(): ServerState[] {
    return this.o.store.list().map((c) => this.state(c.id));
  }

  logFile(id: string): string {
    return path.join(this.o.logDir, `${id}.log`);
  }

  private writeLog(id: string, text: string): void {
    const file = this.logFile(id);
    try {
      mkdirSync(this.o.logDir, { recursive: true });
      const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
      if (size > LOG_CAP) renameSync(file, `${file}.1`);
      appendFileSync(file, text);
    } catch (e) {
      this.o.log(`không ghi được nhật ký MCP ${id}: ${(e as Error).message}`);
    }
  }

  async startAll(): Promise<void> {
    const on = this.o.store.list().filter((c) => !c.disabled);
    await Promise.all(on.map((c) => this.start(c.id)));
  }

  async start(id: string): Promise<void> {
    const c = this.o.store.get(id);
    if (!c || c.disabled || this.live.has(id)) return;
    const pending = this.timers.get(id);
    if (pending) clearTimeout(pending);
    this.timers.delete(id);
    this.set(id, { status: "starting", error: undefined });
    let spec: Launch;
    try {
      spec = await this.o.launch(c);
    } catch (e) {
      this.set(id, { status: "error", error: (e as Error).message, tools: [] });
      return;
    }
    const transport = new StdioClientTransport({ ...spec, stderr: "pipe" });
    const client = new Client({ name: "synchro-desktop", version: this.o.version }, { capabilities: {} });
    const live: Live = { client, transport, stopping: false };
    this.live.set(id, live);
    transport.stderr?.on("data", (d: Buffer) => this.writeLog(id, d.toString()));
    client.onclose = () => this.onClosed(id, live);
    client.onerror = (e) => this.writeLog(id, `[synchro] lỗi kết nối: ${e.message}\n`);
    client.setNotificationHandler(ToolListChangedNotificationSchema, async () => {
      const failed = (e: Error) => this.writeLog(id, `[synchro] không đọc lại được công cụ: ${e.message}\n`);
      await this.refresh(id).catch(failed);
    });
    try {
      this.writeLog(id, `[synchro] khởi động ${new Date().toISOString()}: ${spec.command} ${spec.args.join(" ")}\n`);
      await client.connect(transport, { timeout: 30_000 });
      const tools = await this.listAll(client);
      this.set(id, { status: "ready", tools, pid: transport.pid, error: undefined });
    } catch (e) {
      const msg = (e as Error).message;
      this.writeLog(id, `[synchro] không khởi động được: ${msg}\n`);
      live.stopping = true;
      this.live.delete(id);
      await client.close().catch((err: Error) => this.writeLog(id, `[synchro] đóng lỗi: ${err.message}\n`));
      this.set(id, { status: "error", error: `Không khởi động được: ${msg}`, tools: [] });
    }
  }

  private async listAll(client: Client): Promise<McpTool[]> {
    const out: McpTool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page++) {
      const r = await client.listTools(cursor ? { cursor } : undefined, { timeout: 30_000 });
      out.push(...(r.tools as McpTool[]));
      cursor = r.nextCursor;
      if (!cursor) break;
    }
    return out;
  }

  private async refresh(id: string): Promise<void> {
    const l = this.live.get(id);
    if (!l) return;
    this.set(id, { tools: await this.listAll(l.client) });
  }

  private onClosed(id: string, live: Live): void {
    if (this.live.get(id) === live) this.live.delete(id);
    if (live.stopping) {
      this.set(id, { status: "stopped", tools: [], pid: null });
      return;
    }
    const now = Date.now();
    const win = this.o.restartWindowMs ?? 10 * 60_000;
    const recent = [...(this.crashes.get(id) ?? []).filter((t) => now - t < win), now];
    this.crashes.set(id, recent);
    const max = this.o.maxRestarts ?? 5;
    this.writeLog(id, `[synchro] máy chủ dừng bất ngờ (lần ${recent.length} trong 10 phút)\n`);
    if (recent.length > max) {
      this.set(id, {
        status: "error",
        tools: [],
        pid: null,
        error: `Máy chủ dừng ${max} lần trong 10 phút. Xem nhật ký rồi bấm Khởi động lại.`,
      });
      return;
    }
    const delay = (this.o.baseBackoffMs ?? 1000) * 2 ** (recent.length - 1);
    const error = `Đang khởi động lại sau ${Math.round(delay / 1000)} giây`;
    this.set(id, { status: "starting", tools: [], pid: null, error });
    const t = setTimeout(() => {
      this.timers.delete(id);
      void this.start(id);
    }, delay);
    t.unref?.();
    this.timers.set(id, t);
  }

  async stop(id: string): Promise<void> {
    const t = this.timers.get(id);
    if (t) clearTimeout(t);
    this.timers.delete(id);
    const l = this.live.get(id);
    if (!l) {
      this.set(id, { status: "stopped", tools: [], pid: null });
      return;
    }
    l.stopping = true;
    this.live.delete(id);
    await l.client.close().catch((e: Error) => this.writeLog(id, `[synchro] đóng lỗi: ${e.message}\n`));
    this.set(id, { status: "stopped", tools: [], pid: null });
  }

  /** Người dùng bấm Khởi động lại: xóa đếm lần chết rồi chạy lại. */
  async restart(id: string): Promise<void> {
    this.crashes.delete(id);
    await this.stop(id);
    await this.start(id);
  }

  async stopAll(): Promise<void> {
    await Promise.all([...new Set([...this.live.keys(), ...this.timers.keys()])].map((id) => this.stop(id)));
  }

  async call(id: string, tool: string, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolResult> {
    const l = this.live.get(id);
    if (!l || this.state(id).status !== "ready") {
      throw new Error(`Máy chủ MCP ${id} đang không chạy (${this.state(id).error ?? this.state(id).status}).`);
    }
    const r = await l.client.callTool({ name: tool, arguments: args }, undefined, {
      signal,
      timeout: 10 * 60_000,
      resetTimeoutOnProgress: true,
    });
    return toResult(r as CallResultLike);
  }
}

type ContentItem = {
  type: string;
  text?: string;
  data?: string;
  mimeType?: string;
  resource?: { uri?: string; text?: string };
  uri?: string;
};
type CallResultLike = {
  content?: ContentItem[];
  structuredContent?: unknown;
  isError?: boolean;
  toolResult?: unknown;
};

/** Kết quả MCP → kết quả công cụ của Synchro: chữ nối lại (≤ 100 000 ký tự), tối đa 3 ảnh PNG/JPEG ≤ 1,5 MB. */
export function toResult(r: CallResultLike): ToolResult {
  const texts: string[] = [];
  const images: DeskImage[] = [];
  for (const c of r.content ?? []) {
    if (c.type === "text" && c.text !== undefined) texts.push(c.text);
    else if (c.type === "image" && c.data) {
      const ok = (c.mimeType === "image/png" || c.mimeType === "image/jpeg") && c.data.length * 0.75 <= 1_500_000;
      if (ok && images.length < 3) images.push({ data: c.data, mime: c.mimeType as DeskImage["mime"] });
      else texts.push(`[ảnh ${c.mimeType ?? ""} bị bỏ: quá lớn, sai định dạng hoặc quá 3 ảnh]`);
    } else if (c.type === "resource") texts.push(c.resource?.text ?? `[tài nguyên ${c.resource?.uri ?? ""}]`);
    else if (c.type === "resource_link") texts.push(`[liên kết ${c.uri ?? ""}]`);
    else if (c.type === "audio") texts.push("[âm thanh: Synchro chưa đưa âm thanh từ máy chủ MCP vào lượt]");
  }
  if (!texts.length && r.structuredContent !== undefined) texts.push(JSON.stringify(r.structuredContent));
  if (!texts.length && r.toolResult !== undefined) texts.push(JSON.stringify(r.toolResult));
  const res: ToolResult = { content: cut(texts.join("\n\n") || "(máy chủ không trả về nội dung)", 100_000) };
  if (images.length) res.images = images;
  if (r.isError) res.isError = true;
  return res;
}
