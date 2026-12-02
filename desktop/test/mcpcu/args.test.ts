import assert from "node:assert/strict";
import test from "node:test";
import { chatArg, setPluginArgs } from "../../src/mcpcu/args";

test("mã đoạn chat từ preload web: nhận chuỗi, đối tượng, mảng; từ chối ký tự lạ", () => {
  assert.equal(chatArg("c_123"), "c_123");
  assert.equal(chatArg({ chat: "new:abc" }), "new:abc");
  assert.equal(chatArg(["c1", "x"]), "c1");
  for (const bad of ["", "../x", "a b", 5, null, { chat: "x/y" }, "x".repeat(200)]) {
    assert.throws(() => chatArg(bad), /không hợp lệ/);
  }
});

test("bật tắt plugin: id và on phải đúng kiểu", () => {
  assert.deepEqual(setPluginArgs({ chat: "c1", id: "hello", on: false }), { chat: "c1", id: "hello", on: false });
  assert.deepEqual(setPluginArgs(["c1", "hello_2", true]), { chat: "c1", id: "hello_2", on: true });
  assert.throws(() => setPluginArgs({ chat: "c1", id: "hello", on: "yes" }));
  assert.throws(() => setPluginArgs({ chat: "c1", id: "../../x", on: true }));
});
