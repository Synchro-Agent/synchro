// Cầu MCP của Xcode: không bao giờ chạy khi Xcode đang đóng (kể cả cấu hình người dùng tự nhập và lần tự khởi động
// lại), nối theo từng đoạn chat, ngắt thì tắt hẳn. mcpbridge ở đây là một máy chủ MCP nhỏ chạy thật qua stdio.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import type { LocalIpc } from "../../src/contracts";
import { McpConfigStore } from "../../src/mcpcu/mcp/config";
import { McpManager } from "../../src/mcpcu/mcp/manager";
import {
  guardXcodeBridge, isXcodeBridge, registerXcodeBridge, type XcodeBridge,
} from "../../src/mcpcu/mcp/xcodebridge";
import { run as real, type Runner } from "../../src/xcode/run";
import { fakeXcode } from "../xcode/fake";
import { SIGNER, tmp } from "./util";

const SERVER = `#!${process.execPath}
require("node:fs").appendFileSync(__filename + ".runs", "x");
let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  for (let i = buf.indexOf("\\n"); i >= 0; i = buf.indexOf("\\n")) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    const say = (result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result }) + "\\n");
    if (m.method === "initialize") say({ protocolVersion: m.params.protocolVersion, capabilities: { tools: {} },
      serverInfo: { name: "xcode", version: "1" } });
    if (m.method === "tools/list") say({ tools: ["RenderPreview", "DocumentationSearch"].map((name) => ({ name,
      inputSchema: { type: "object" } })) });
  }
});`;

test("nối với Xcode: chỉ khi Xcode đang mở, theo đoạn chat, ngắt thì dừng", async () => {
  const root = tmp();
  const f = fakeXcode();
  const bin = path.join(f.dev, "usr/bin/mcpbridge");
  let open = false;
  const run: Runner = async (file, args, o) =>
    (file === "/usr/bin/pgrep" ? { code: open ? 0 : 1, out: "", err: "" } : real(file, args, o));
  const store = new McpConfigStore(path.join(root, "servers.json"), () => undefined, SIGNER);
  const mgr = new McpManager({ store, log: () => undefined, version: "0", logDir: path.join(root, "logs"),
    baseBackoffMs: 30, launch: async (c) => {
      await guardXcodeBridge(c, run);
      return { command: c.command, args: c.args, env: {} };
    } });
  const on = new Map<string, (p: unknown) => unknown>();
  const ipc = { handle: (c: string, _v: string[], fn: (p: unknown) => unknown) => void on.set(c, fn),
    send: () => {}, onPort: () => {} } as LocalIpc;
  registerXcodeBridge({ ipc, store, mgr, run, env: async () => ({}), places: [f.dev], select: f.select });
  const ask = async (c: string, chat = "code-1") => (await on.get(c)!({ chat })) as XcodeBridge;
  const runs = () => (fs.existsSync(`${bin}.runs`) ? fs.readFileSync(`${bin}.runs`, "utf8").length : 0);
  try {
    assert.equal((await ask("xcode:bridge")).phase, "none", "Xcode cũ không có cầu");
    fs.writeFileSync(bin, SERVER, { mode: 0o755 });
    assert.equal((await ask("xcode:bridge")).phase, "closed");
    await assert.rejects(ask("xcode:bridge.on"), /Mở Xcode/);
    assert.equal(store.list().length, 0);
    open = true;
    assert.deepEqual(await ask("xcode:bridge.on"), { phase: "ready", tools: 2 });
    assert.equal((await ask("xcode:bridge", "code-2")).phase, "off", "đoạn chat khác chưa bật");
    assert.equal((await ask("xcode:bridge.on", "code-2")).phase, "ready");
    assert.equal(store.list().length, 1, "không thêm trùng");
    assert.equal(runs(), 2);

    // Xcode đóng: lần mở lại app sau không chạy cầu nên không kéo Xcode lên.
    open = false;
    await mgr.stopAll();
    await mgr.startAll();
    assert.equal(runs(), 2);
    assert.match(mgr.state(store.list()[0].id).error ?? "", /Mở Xcode/);
    assert.equal((await ask("xcode:bridge")).phase, "closed");

    open = true;
    await ask("xcode:bridge.on");
    assert.equal((await ask("xcode:bridge.off")).phase, "off");
    assert.equal(mgr.state(store.list()[0].id).status, "stopped");
    assert.ok(store.list()[0].disabled);
  } finally {
    await mgr.stopAll();
  }
  assert.ok(isXcodeBridge({ command: "/usr/bin/xcrun", args: ["mcpbridge"] }));
  assert.ok(isXcodeBridge({ command: "xcrun", args: ["--sdk", "macosx", "mcpbridge"] }));
  assert.ok(!isXcodeBridge({ command: "npx", args: ["-y", "x"] }));
});
