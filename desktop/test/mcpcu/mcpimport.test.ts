// Nhập cấu hình MCP từ tệp JSON người dùng chọn (định dạng mcpServers chuẩn): chỉ thêm máy chủ chạy được, máy chủ đã
// có hay máy chủ từ xa thì bỏ kèm lý do, khóa API vào kho bí mật chứ không nằm rõ trong servers.json.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { McpConfigStore } from "../../src/mcpcu/mcp/config";
import { importCandidates, importServers, parseMcpJson } from "../../src/mcpcu/mcp/mcpimport";
import { MemVault, SIGNER, tmp } from "./util";

test("nhập cấu hình MCP: chỉ thêm máy chủ chạy được, khóa API vào kho, máy chủ đã có thì bỏ", () => {
  const dir = tmp();
  const store = new McpConfigStore(path.join(dir, "servers.json"), () => {}, SIGNER);
  const vault = new MemVault();
  const servers = parseMcpJson(
    JSON.stringify({
      mcpServers: {
        github: { command: "npx", args: ["-y", "@x/github"], env: { GITHUB_TOKEN: "ghp_bimat", LOG: "info" } },
        remote: { url: "https://mcp.example.com/sse" },
        broken: { args: [] },
      },
    }),
  );
  const list = importCandidates(servers, store);
  assert.deepEqual(
    list.map((c) => [c.key, c.skip ?? ""]),
    [
      ["github", ""],
      ["remote", "máy chủ từ xa (url): thêm ở Connector của Synchro"],
      ["broken", "thiếu lệnh chạy"],
    ],
  );
  assert.deepEqual(list[0].secretNames, ["GITHUB_TOKEN"]);
  const added = importServers(servers, list.filter((c) => !c.skip).map((c) => c.key), store, vault, true);
  assert.equal(added.length, 1);
  assert.equal(added[0].source, "import");
  assert.deepEqual(added[0].env, { LOG: "info" });
  assert.equal(vault.get(`mcp:${added[0].id}:GITHUB_TOKEN`), "ghp_bimat");
  assert.ok(!fs.readFileSync(path.join(dir, "servers.json"), "utf8").includes("ghp_bimat"));
  assert.equal(importCandidates(servers, store)[0].skip, "đã có");
});

test("tệp cấu hình hỏng hay không có máy chủ: báo lỗi bằng lời", () => {
  assert.throws(() => parseMcpJson("{"), /không phải JSON/);
  assert.throws(() => parseMcpJson("[]"), /bảng JSON/);
  assert.throws(() => parseMcpJson(JSON.stringify({ mcpServers: {} })), /chưa có máy chủ/);
  assert.throws(() => parseMcpJson("x".repeat(2 * 1024 * 1024)), /quá lớn/);
  // Tệp chỉ có bảng máy chủ (không bọc mcpServers) vẫn đọc được.
  assert.deepEqual(Object.keys(parseMcpJson(JSON.stringify({ fs: { command: "node" } }))), ["fs"]);
});
