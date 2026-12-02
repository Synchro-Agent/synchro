// Máy chủ MCP thật qua stdio (hello.mcpb chạy bằng Node như Node có sẵn trong app), công cụ tới ToolRegistry, công tắc
// theo đoạn chat, khởi động lại khi chết, đại diện khi quá 40 công cụ.
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import type { DeskToolDef } from "../../../shared/desktop/protocol";
import type { LocalTool, ToolRegistry } from "../../src/contracts";
import { McpConfigStore } from "../../src/mcpcu/mcp/config";
import { installMcpb, launchSpec } from "../../src/mcpcu/mcp/install";
import { McpManager, type ServerState } from "../../src/mcpcu/mcp/manager";
import { isReadOnly, McpToolBridge, PROXY_OVER, toolName, type ChatAwareTool } from "../../src/mcpcu/mcp/tools";
import { ctx, FIX, MemVault, SIGNER, tmp } from "./util";

class Reg implements ToolRegistry {
  tools = new Map<string, LocalTool>();
  register(t: LocalTool) {
    this.tools.set(t.def.name, t);
    return () => this.tools.delete(t.def.name);
  }
  list(): DeskToolDef[] {
    return [...this.tools.values()].map((t) => t.def);
  }
}

async function until(f: () => boolean, ms = 15_000) {
  const t = Date.now();
  while (!f()) {
    if (Date.now() - t > ms) throw new Error("hết giờ chờ");
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function setup() {
  const root = tmp();
  const store = new McpConfigStore(path.join(root, "servers.json"), () => undefined, SIGNER);
  const vault = new MemVault();
  const cfg = await installMcpb({
    file: path.join(FIX, "hello.mcpb"),
    extRoot: path.join(root, "ext"),
    store,
    vault,
    values: { token: "tok-1" },
    picked: () => false,
    allChats: true,
    origin: "file",
  });
  const mgr = new McpManager({
    store,
    log: () => undefined,
    version: "0.0.0-test",
    logDir: path.join(root, "logs"),
    launch: async (c) => launchSpec(c, vault, process.env, process.execPath),
    baseBackoffMs: 50,
    maxRestarts: 2,
  });
  const reg = new Reg();
  const bridge = new McpToolBridge(reg, mgr, store);
  mgr.onChange(() => bridge.sync());
  return { store, mgr, reg, bridge, id: cfg.id };
}

test("tên công cụ hợp lệ cho mọi nhà cung cấp và đoán chỉ đọc", () => {
  assert.equal(toolName("hello_synchro", "get_time"), "localmcp_hello_synchro__get_time");
  const long = toolName("a".repeat(40), "b".repeat(40));
  assert.ok(long.length <= 64 && /^[a-zA-Z0-9_-]+$/.test(long));
  assert.notEqual(long, toolName("a".repeat(40), "b".repeat(39) + "c"));
  assert.equal(isReadOnly({ name: "list_items", inputSchema: {} }), true);
  assert.equal(isReadOnly({ name: "list_items", inputSchema: {}, annotations: { readOnlyHint: false } }), false);
  assert.equal(isReadOnly({ name: "create", inputSchema: {}, annotations: { readOnlyHint: true } }), true);
  assert.equal(isReadOnly({ name: "send_email", inputSchema: {} }), false);
});

test("máy chủ .mcpb chạy thật, công cụ tới registry, gọi được, bí mật tới đúng tiến trình", async () => {
  const { mgr, reg, store, id } = await setup();
  try {
    await mgr.start(id);
    assert.equal(mgr.state(id).status, "ready");
    const name = "localmcp_hello_synchro__hello";
    await until(() => reg.tools.has(name));
    const t = reg.tools.get(name) as ChatAwareTool;
    assert.equal(t.def.family, "localmcp");
    const c = ctx({ conv: "c1" });
    const specs = await t.classify({ name: "Lan" }, c);
    assert.equal(specs[0].cls, "mcp-write");
    assert.equal(specs[0].key, "mcp:hello_synchro/hello");
    const read = await reg.tools.get("localmcp_hello_synchro__get_time")!.classify({}, c);
    assert.equal(read[0].cls, "mcp-read");
    const r = await t.run({ name: "Lan" }, c);
    assert.equal(r.content, "Xin chào, Lan!");
    const who = JSON.parse((await reg.tools.get("localmcp_hello_synchro__whoami")!.run({}, c)).content);
    assert.equal(who.token, "tok-1");
    // Tắt ở đoạn chat c1: không còn trong lượt của c1, bị chặn nếu vẫn gọi; đoạn chat khác vẫn dùng được.
    store.setChat("c1", id, false);
    assert.equal(t.available("c1"), false);
    assert.equal(t.available("c2"), true);
    const off = await t.classify({ name: "x" }, c);
    assert.match(off[0].blocked ?? "", /đang tắt/);
    store.rebind("c1", "c1-real");
    assert.equal(t.available("c1-real"), false);
  } finally {
    await mgr.stopAll();
  }
  assert.equal(reg.tools.size, 0, "dừng máy chủ thì gỡ công cụ");
});

test("máy chủ chết thì tự khởi động lại, chết quá nhiều thì báo lỗi rõ", async () => {
  const { mgr, reg, id } = await setup();
  try {
    await mgr.start(id);
    const crash = () => reg.tools.get("localmcp_hello_synchro__crash")!.run({}, ctx()).catch(() => undefined);
    await crash();
    await until(() => mgr.state(id).status === "ready" && reg.tools.size > 0);
    await crash();
    await until(() => mgr.state(id).status === "ready" && reg.tools.size > 0);
    await crash();
    await until(() => mgr.state(id).status === "error");
    assert.match(mgr.state(id).error ?? "", /Khởi động lại/);
    assert.equal(reg.tools.size, 0);
    await mgr.restart(id);
    assert.equal(mgr.state(id).status, "ready");
  } finally {
    await mgr.stopAll();
  }
});

test("quá 40 công cụ thì chỉ gửi localmcp_find và localmcp_call", async () => {
  const store = new McpConfigStore(path.join(tmp(), "s.json"), () => undefined, SIGNER);
  const base = { kind: "mcp" as const, source: "manual" as const, env: {}, secretEnv: [], allChats: true, added: 0 };
  store.upsert({ ...base, id: "big", name: "Big", command: "x", args: [] });
  const tools = Array.from({ length: PROXY_OVER + 1 }, (_, i) => ({
    name: i === 0 ? "get_one" : `do_${i}`,
    inputSchema: { type: "object" },
  }));
  const calls: string[] = [];
  const fake = {
    state: (sid: string): ServerState => ({ id: sid, status: "ready", tools }),
    call: async (sid: string, tool: string) => {
      calls.push(`${sid}/${tool}`);
      return { content: "ok" };
    },
  } as unknown as McpManager;
  const reg = new Reg();
  new McpToolBridge(reg, fake, store).sync();
  assert.deepEqual([...reg.tools.keys()].sort(), ["localmcp_call", "localmcp_find"]);
  const found = await reg.tools.get("localmcp_find")!.run({ query: "one" }, ctx());
  assert.match(found.content, /localmcp_big__get_one/);
  const call = reg.tools.get("localmcp_call")!;
  const spec = await call.classify({ tool: "localmcp_big__do_3", arguments: {} }, ctx());
  assert.equal(spec[0].cls, "mcp-write");
  await call.run({ tool: "localmcp_big__do_3", arguments: { a: 1 } }, ctx());
  assert.deepEqual(calls, ["big/do_3"]);
  await assert.rejects(call.classify({ tool: "localmcp_none__x" }, ctx()), /localmcp_find/);
});
