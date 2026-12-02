// R2: lời gọi phải có HMAC đúng (callKey của kết nối hiện tại), còn hạn (lệch ≤ 60 giây), id không lặp lại.
// Kiểm cả đường thật: kết nối qua máy chủ giả (connect → WebSocket), lời gọi sai bị từ chối và ghi nhật ký.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { signEnvelope } from "../../../shared/desktop/canon";
import type { CallResult, DeskToRelay } from "../../../shared/desktop/protocol";
import { Channel, type ChannelDeps, type WsLike } from "../../src/agent/channel";
import { env, KEY } from "./helpers";

class FakeWs extends EventEmitter implements WsLike {
  readyState = 1;
  sent: DeskToRelay[] = [];
  send(d: string) {
    this.sent.push(JSON.parse(d));
  }
  close() {
    this.readyState = 3;
    this.emit("close");
  }
}

function setup(now = Date.now) {
  const ws = new FakeWs();
  const calls: string[] = [];
  const rejected: string[] = [];
  const deps: ChannelDeps = {
    http: async (p) =>
      p === "/api/desktop/connect"
        ? { status: 200, json: { url: "wss://relay/desk?t=x", iat: 1, callKey: KEY, user: { id: "u1", email: "a@b" } } }
        : { status: 404, json: null },
    ws: () => ws,
    device: () => ({ id: "d1", sign: () => "sig" }),
    state: () => ({ state: "online", rev: "r", remote: false }),
    hello: () => ({ app: "0", os: "darwin", arch: "arm64" }),
    call: async (e) => {
      calls.push(e.id);
      return { ok: true, content: "ok" };
    },
    manifest: async () => {
      throw new Error("không dùng");
    },
    rejected: (_e, code) => rejected.push(code),
    stopAll: () => {},
    phase: () => {},
    bye: () => {},
    now,
  };
  return { ch: new Channel(deps), ws, calls, rejected };
}
const until = async (f: () => boolean) => {
  const end = Date.now() + 3000;
  while (!f() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
};

test("verify: đúng thì nhận; sai khóa, sửa tham số, hết hạn, lệch giờ, id lặp đều bị từ chối", async () => {
  const { ch, ws } = setup();
  ch.start();
  await until(() => ws.listenerCount("open") > 0);
  ws.emit("open");
  const good = env({ tool: "fs_list" });
  assert.equal(ch.verify(good), null);
  assert.equal(ch.verify(good)?.code, "bad_mac", "id lặp lại");
  assert.equal(ch.verify(env({ tool: "fs_list" }, "khóa-khác"))?.code, "bad_mac");
  const tampered = { ...env({ tool: "fs_read", input: { path: "/a" } }), input: { path: "/etc/passwd" } };
  assert.equal(ch.verify(tampered)?.code, "bad_mac");
  const now = Date.now();
  assert.equal(ch.verify(env({ tool: "x", iat: now - 600_000, exp: now - 120_000 }))?.code, "expired");
  assert.equal(ch.verify(env({ tool: "x", iat: now + 300_000, exp: now + 400_000 }))?.code, "expired");
  assert.equal(ch.verify(signEnvelope(KEY, { ...env({ tool: "x" }), v: 2 as 1 }))?.code, "bad_input");
  ch.stop();
});

test("đường thật: lời gọi HMAC sai trả bad_mac và không chạy; lời gọi đúng chạy và trả kết quả", async () => {
  const { ch, ws, calls, rejected } = setup();
  ch.start();
  await until(() => ws.listenerCount("open") > 0);
  ws.emit("open");
  assert.equal(ws.sent[0].t, "hello");
  const bad = env({ tool: "fs_list" }, "khóa-đoán");
  ws.emit("message", JSON.stringify({ t: "call", env: bad }));
  const good = env({ tool: "fs_list" });
  ws.emit("message", JSON.stringify({ t: "call", env: good }));
  await until(() => ws.sent.filter((m) => m.t === "res").length === 2);
  const res = ws.sent.filter((m): m is { t: "res"; id: string; r: CallResult } => m.t === "res");
  assert.deepEqual(calls, [good.id]);
  assert.equal(res.find((r) => r.id === bad.id)?.r.ok, false);
  assert.equal(res.find((r) => r.id === good.id)?.r.ok, true);
  assert.deepEqual(rejected, ["bad_mac"]);
  ch.stop();
});
