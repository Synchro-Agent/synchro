// Quyền macOS không có thẻ hay trang cấp quyền: lần đầu thiếu quyền thì chính macOS hỏi (perms.request), không có dòng
// "Mở Cài đặt"; người dùng đã từ chối thì lỗi mang perm để câu trả lời trong chat có đúng một dòng ngắn với nút đó.
import assert from "node:assert/strict";
import test from "node:test";
import type { CallEnvelope } from "../../../shared/desktop/protocol";
import { HelperError } from "../../src/mcpcu/cu/helper";
import { PermGuard } from "../../src/mcpcu/cu/permguard";
import { AppleScriptTool } from "../../src/mcpcu/apps/applescript";
import { TierStore } from "../../src/mcpcu/cu/tierstore";
import { ctx, FakeHelper, SIGNER, tmp } from "./util";

const denied = (code: string) => new HelperError(code, "thiếu quyền");

test("lần đầu thiếu Ghi màn hình: macOS tự hỏi, không có dòng Mở Cài đặt; lần sau (đã từ chối) mới có", async () => {
  const fake = new FakeHelper((m) => (m === "screenshot" ? denied("no_screen_permission") : {}));
  const dir = tmp();
  const g = PermGuard.at(fake, dir, () => {});
  await assert.rejects(g.call("screenshot"), (e: HelperError) => {
    assert.equal(e.perm, undefined);
    assert.match(e.message, /macOS vừa hỏi/);
    return true;
  });
  assert.deepEqual(fake.calls.map((c) => [c.method, c.params.kind ?? ""]), [
    ["screenshot", ""],
    ["perms.request", "screen"],
  ]);
  await assert.rejects(g.call("screenshot"), (e: HelperError) => {
    assert.deepEqual(e.perm, { kind: "screen" });
    assert.match(e.message, /Mở Cài đặt/);
    return true;
  });
  assert.equal(fake.calls.filter((c) => c.method === "perms.request").length, 1, "không hỏi lại mãi");
  // Nhớ qua lần mở app sau.
  const again = PermGuard.at(fake, dir, () => {});
  assert.deepEqual(again.askedKinds(), ["screen"]);
  await assert.rejects(again.call("screenshot"), (e: HelperError) => e.perm?.kind === "screen");
});

test("Trợ năng cũng hỏi qua macOS; lỗi khác đi nguyên vẹn", async () => {
  const fake = new FakeHelper((m) => (m === "mouse" ? denied("no_ax_permission") : m === "x" ? denied("boom") : {}));
  const g = PermGuard.at(fake, tmp(), () => {});
  await assert.rejects(g.call("mouse"), (e: HelperError) => e.perm === undefined);
  assert.equal(fake.calls[1].params.kind, "ax");
  await assert.rejects(g.call("mouse"), (e: HelperError) => e.perm?.kind === "ax");
  await assert.rejects(g.call("x"), (e: HelperError) => e.code === "boom" && e.perm === undefined);
});

test("Tự động hóa bị từ chối: dòng Mở Cài đặt kèm tên ứng dụng (macOS đã tự hỏi ở lần Apple Event đầu)", async () => {
  const fake = new FakeHelper((m, p) => {
    if (m === "apps.info") return { name: "Notes", bundleId: "com.apple.Notes" };
    if (m === "perms.automation") return { status: p.bundleId === "com.apple.Notes" ? "denied" : "granted" };
    return {};
  });
  const g = PermGuard.at(fake, tmp(), () => {});
  const tool = new AppleScriptTool(g, new TierStore(tmp() + "/apps.json", () => {}, SIGNER));
  const c = ctx({ tool: "applescript_run" } as Partial<CallEnvelope>);
  await assert.rejects(
    tool.run({ app: "Notes", script: 'tell application "Notes" to get name of every note' }, c),
    (e: HelperError) => {
      assert.deepEqual(e.perm, { kind: "automation", app: "Notes" });
      return true;
    },
  );
});
