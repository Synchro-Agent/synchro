// R6: mọi công cụ chạy qua Registry.invoke (gate → classify → decide → duyệt → run → che → nhật ký). Công cụ bị từ chối
// không chạy; lời gọi không phải đối tượng, công cụ lạ, quá giới hạn đều bị chặn và ghi nhật ký.
import assert from "node:assert/strict";
import test from "node:test";
import type { LocalTool } from "../../src/contracts";
import { answer, env, testCore } from "./helpers";

function probe(cls: "exec" | "fs-read", ran: string[]): LocalTool {
  return {
    def: {
      name: `probe_${cls.replace("-", "_")}`,
      description: "",
      input_schema: { type: "object" },
      readOnly: false,
      family: "apps",
      label: "",
    },
    classify: async () => [
      {
        cls,
        key: `probe:${cls}`,
        target: { kind: "none", id: "", label: "" },
        title: "Thử",
        detail: "",
        session: true,
        always: true,
      },
    ],
    run: async () => {
      ran.push(cls);
      return { content: "chạy rồi" };
    },
  };
}

test("công cụ đăng ký từ ngoài (như mcpcu) cũng phải qua duyệt; bị từ chối thì không chạy", async () => {
  const t = testCore();
  try {
    const ran: string[] = [];
    const off = t.core.registry.register(probe("exec", ran));
    t.core.registry.register(probe("fs-read", ran));
    assert.ok(t.core.registry.list().some((d) => d.name === "probe_exec"));
    const p = t.core.invoke(env({ tool: "probe_exec" }), new AbortController().signal, () => {});
    await answer(t, "deny");
    const r = await p;
    assert.equal(!r.ok && r.code, "denied");
    assert.deepEqual(ran, []);
    const r2 = await t.core.invoke(env({ tool: "probe_fs_read" }), new AbortController().signal, () => {});
    assert.ok(r2.ok);
    assert.deepEqual(ran, ["fs-read"]);
    off();
    const r3 = await t.core.invoke(env({ tool: "probe_exec" }), new AbortController().signal, () => {});
    assert.equal(!r3.ok && r3.code, "not_found");
    assert.throws(() => t.core.registry.register(probe("fs-read", ran)), /đã được đăng ký/);
  } finally {
    await t.close();
  }
});

test("sự kiện wait/waited gửi về máy chủ; tham số hỏng bị chặn; mọi lần đều có dòng nhật ký", async () => {
  const t = testCore();
  try {
    const ran: string[] = [];
    t.core.registry.register(probe("exec", ran));
    const evs: string[] = [];
    const p = t.core.invoke(env({ tool: "probe_exec" }), new AbortController().signal, (e) => evs.push(e.t));
    await answer(t, "once");
    assert.ok((await p).ok);
    assert.deepEqual(evs, ["wait", "waited"]);
    const bad = await t.core.invoke(
      env({ tool: "probe_exec", input: [] as unknown as Record<string, unknown> }),
      new AbortController().signal,
      () => {},
    );
    assert.equal(!bad.ok && bad.code, "bad_input");
    const wrong = await t.core.invoke(env({ tool: "probe_exec", uid: "u2" }), new AbortController().signal, () => {});
    assert.equal(!wrong.ok && wrong.code, "wrong_account");
    const day = t.core.audit.days().at(-1)!;
    assert.deepEqual(
      t.core.audit.read(day).map((l) => l.decision),
      ["once", "bad_input", "wrong_account"],
    );
    assert.deepEqual(t.core.audit.verify(day), { ok: true });
  } finally {
    await t.close();
  }
});

test("plugin tắt ở một đoạn chat: không khai trong manifest của đoạn chat đó, gọi thẳng cũng không chạy", async () => {
  const t = testCore();
  try {
    const ran: string[] = [];
    const tool = { ...probe("fs-read", ran), available: (conv: string | null) => conv !== "chat-off" };
    t.core.registry.register(tool);
    const names = async (conv: string) => (await t.core.manifest(conv, "desktop")).tools.map((d) => d.name);
    assert.ok((await names("chat1")).includes("probe_fs_read"));
    assert.ok(!(await names("chat-off")).includes("probe_fs_read"));
    const r = await t.core.invoke(
      env({ tool: "probe_fs_read", conv: "chat-off" }),
      new AbortController().signal,
      () => {},
    );
    assert.equal(!r.ok && r.code, "not_found");
    assert.deepEqual(ran, []);
  } finally {
    await t.close();
  }
});

test("Toàn quyền: manifest của đúng phiên báo full, nhật ký ghi mức lúc chạy, đổi mức thì rev đổi", async () => {
  const t = testCore({ mode: "auto" });
  try {
    t.core.registry.register(probe("fs-read", []));
    const before = t.core.rev("code-7");
    assert.equal((await t.core.manifest("code-7", "desktop")).full, undefined);
    t.core.setFull(true);
    assert.notEqual(t.core.rev("code-7"), before);
    assert.equal((await t.core.manifest("code-7", "desktop")).full, true);
    assert.equal((await t.core.manifest("code-7", "remote")).full, undefined);
    assert.equal((await t.core.manifest("7", "desktop")).full, undefined);
    for (const conv of ["code-7", "chat1"])
      await t.core.invoke(env({ tool: "probe_fs_read", conv }), new AbortController().signal, () => {});
    const day = new Date().toISOString().slice(0, 10);
    assert.deepEqual(t.core.audit.read(day).map((l) => l.full), [true, undefined]);
    assert.deepEqual(t.core.audit.verify(day), { ok: true });
  } finally {
    await t.close();
  }
});

test("R3 trước mọi thứ: đang tạm dừng thì công cụ lạ cũng trả paused (không lộ máy có công cụ nào)", async () => {
  const t = testCore();
  try {
    t.core.doPause("web");
    const r = await t.core.invoke(env({ tool: "khong_co" }), new AbortController().signal, () => {});
    assert.equal(!r.ok && r.code, "paused");
  } finally {
    await t.close();
  }
});
