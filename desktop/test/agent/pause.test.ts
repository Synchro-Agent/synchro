// R3 (tạm dừng / khóa máy hủy mọi việc kể cả việc chờ duyệt) và R9 (bỏ tạm dừng chỉ bằng thao tác cục bộ thật).
import assert from "node:assert/strict";
import test from "node:test";
import { localGesture } from "../../src/agent/brands";
import { PauseState } from "../../src/agent/pause";
import type { LocalGesture } from "../../src/contracts";
import { answer, env, grant, testCore, tmpDir } from "./helpers";

test("R9: web chỉ tạm dừng được; bỏ tạm dừng cần LocalGesture thật, không nhận đối tượng giả", () => {
  const p = new PauseState();
  p.pause("web");
  assert.equal(p.view().paused, true);
  assert.equal(p.resume({ brand: "gesture", at: Date.now() } as LocalGesture), false);
  assert.equal(p.resume(JSON.parse(JSON.stringify(localGesture()))), false);
  assert.equal(p.view().paused, true);
  assert.equal(p.resume(localGesture()), true);
  assert.equal(p.view().paused, false);
});

test("khóa máy tự tạm dừng và tự tiếp tục khi mở khóa; người dùng tự tạm dừng thì vẫn giữ", () => {
  const p = new PauseState();
  const s1 = p.signal();
  p.lock();
  assert.ok(s1.aborted);
  assert.equal(p.view().locked, true);
  p.unlock();
  assert.equal(p.view().paused, false);
  p.pause("tray");
  p.lock();
  p.unlock();
  assert.equal(p.view().paused, true);
});

test("R3: tạm dừng hủy việc đang chờ duyệt (trả paused), lời gọi mới trả paused, không công cụ nào chạy", async () => {
  const t = testCore();
  try {
    const dir = tmpDir("pz");
    await grant(t.core, dir);
    const p = t.core.invoke(
      env({ tool: "shell_run", input: { command: "npm test", why: "thử", cwd: dir } }),
      new AbortController().signal,
      () => {},
    );
    const end = Date.now() + 5000;
    while (!t.cards.length && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
    assert.equal(t.cards.length, 1);
    t.core.doPause("web");
    const r = await p;
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.code, "paused");
    assert.equal(t.cards.length, 0);
    const r2 = await t.core.invoke(env({ tool: "fs_list", input: {} }), new AbortController().signal, () => {});
    assert.equal(!r2.ok && r2.code, "paused");
    t.core.pause.lock();
    const r3 = await t.core.invoke(env({ tool: "fs_list", input: {} }), new AbortController().signal, () => {});
    assert.equal(!r3.ok && r3.code, "locked");
    const day = t.core.audit.days().at(-1)!;
    const ds = t.core.audit.read(day).map((l) => l.decision);
    assert.ok(ds.includes("paused") && ds.includes("locked"), ds.join());
    void answer;
  } finally {
    await t.close();
  }
});
