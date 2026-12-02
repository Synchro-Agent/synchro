// Nhật ký của máy chủ MCP cục bộ đưa ra trang Connectors: mọi thứ trông như khóa đều bị che, chữ thường giữ nguyên.
import assert from "node:assert/strict";
import test from "node:test";
import { redactLog } from "../../src/mcpcu/mcp/logredact";

test("che giá trị cho trước, token quen, JWT, cặp tên=giá trị nhạy cảm; giữ chữ thường", () => {
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";
  const log = [
    "listening on stdio",
    "env NOTION_KEY=ntn_abcdefghijklmnopqrstuvwxyz0123",
    `got token from oauth: ${jwt}`,
    "refresh: github_pat_11ABCDEFG0123456789_abcdefghijklmnop",
    "Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789",
    'config {"api_key": "plainkey-77"}',
    "custom server value: my-own-value-xyz",
    "session 7f3a9c1e5b2d4f6a8c0e1b3d5f7a9c1e started",
  ].join("\n");
  const out = redactLog(log, ["my-own-value-xyz"]);
  for (const leak of ["ntn_abc", jwt, "github_pat_", "abcdefghijklmnopqrstuvwxyz0123456789", "plainkey-77",
    "my-own-value-xyz", "7f3a9c1e5b2d4f6a8c0e1b3d5f7a9c1e"])
    assert.ok(!out.includes(leak), leak);
  assert.match(out, /listening on stdio/);
  assert.match(out, /"api_key": "\[bí mật\]/);
  assert.match(out, /Authorization: \[bí mật\]/);
});
