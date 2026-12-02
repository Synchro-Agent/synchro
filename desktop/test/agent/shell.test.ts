// Tích hợp shell thật: zsh đăng nhập trong PTY thật (PtyHost tiến trình riêng). Dấu nhắc của người dùng không đổi, dấu
// OSC 633 không lộ ra khung Terminal, HISTFILE trỏ đúng tệp lịch sử thật, ZDOTDIR trả về như cũ, mã thoát đúng,
// cấu hình .zshenv/.zprofile/.zshrc/.zlogin của người dùng đều được nạp. bash cũng vậy.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import type { RunResult } from "../../src/agent/shell/pty";
import { PtyClient } from "../../src/agent/shell/ptyclient";
import { forkPty, SCRIPTS, tmpDir } from "./helpers";

function fakeHome() {
  const home = tmpDir("home");
  fs.writeFileSync(path.join(home, ".zshenv"), "export SX_ENV=1\n");
  fs.writeFileSync(path.join(home, ".zprofile"), "export SX_PROFILE=1\n");
  fs.writeFileSync(path.join(home, ".zshrc"), "PROMPT='tester@mac %~ %% '\nexport SX_RC=1\nalias ll='ls -l'\n");
  fs.writeFileSync(path.join(home, ".zlogin"), "export SX_LOGIN=1\n");
  fs.writeFileSync(path.join(home, ".bash_profile"), "PS1='bash-tester \\$ '\nexport SX_BASH=1\n");
  return home;
}
const baseEnv = (home: string) => ({
  HOME: home,
  PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
  LANG: "en_US.UTF-8",
  USER: "tester",
  SHELL: "/bin/zsh",
});

async function withTab(
  shell: string,
  f: (c: PtyClient, tab: string, data: () => string, home: string) => Promise<void>,
) {
  const c = new PtyClient(forkPty());
  const home = fakeHome();
  let data = "";
  c.on((e) => {
    if (e.ev === "data") data += e.data;
  });
  try {
    const t = await c.open({ cwd: home, title: "thử", chat: "c1", env: baseEnv(home), scripts: SCRIPTS(), shell });
    assert.equal(t.mode, "osc");
    assert.equal(
      await c.call<boolean>({ op: "ready", tab: t.id, ms: 10_000 }),
      true,
      `tab không về dấu nhắc:\n${data}`,
    );
    await f(c, t.id, () => data, home);
  } finally {
    c.close();
  }
}

test("zsh: dấu nhắc không đổi, dấu vô hình không lộ, HISTFILE và ZDOTDIR đúng, mã thoát đúng", async () => {
  await withTab("/bin/zsh", async (c, tab, data, home) => {
    assert.ok(data().includes("tester@mac ~ % "), JSON.stringify(data().slice(-300)));
    assert.ok(!data().includes("633;"), "dấu OSC 633 không được tới khung Terminal");
    const r1 = await c.exec(tab, "false", 10_000);
    assert.deepEqual([r1.done, r1.done && r1.code], [true, 1]);
    const r2 = await c.exec(
      tab,
      'echo "H=$HISTFILE Z=${ZDOTDIR-unset} N=${SYNCHRO_NONCE-none} $SX_ENV$SX_PROFILE$SX_RC$SX_LOGIN"',
      10_000,
    );
    assert.ok(r2.done && r2.code === 0);
    const out = (r2 as Extract<RunResult, { done: true }>).output;
    // Không có /etc/zshrc đặt HISTFILE thì để trống như Terminal; có thì phải là tệp thật trong HOME.
    const h = /H=(\S*)/.exec(out)?.[1] ?? "";
    assert.ok(h === "" || h === path.join(home, ".zsh_history"), out);
    assert.match(out, /Z=unset N=none 1111/);
    const r3 = await c.exec(tab, "cd /tmp && pwd", 10_000);
    assert.ok(r3.done && r3.cwd.endsWith("/tmp"), JSON.stringify(r3));
    const r4 = await c.exec(tab, "echo một\necho hai", 10_000);
    assert.ok(r4.done && /một[\s\S]*hai/.test(r4.output), JSON.stringify(r4));
    const r5 = await c.exec(tab, "sleep 5", 500);
    assert.equal(r5.done, false);
    assert.equal(await c.call<boolean>({ op: "ready", tab, ms: 100 }), false, "tab đang bận khi lệnh còn chạy");
    await c.call({ op: "kill", tab });
    assert.equal(await c.call<boolean>({ op: "ready", tab, ms: 5000 }), true);
  });
});

test("chương trình in chuỗi OSC 633 giả (sai nonce) không đánh lừa được việc biết lệnh xong", async () => {
  await withTab("/bin/zsh", async (c, tab) => {
    const r = await c.exec(
      tab,
      "printf '\\033]633;D;deadbeefdeadbeefdeadbeef;0\\007'; sleep 1; exit_code_is() { return 7; }; exit_code_is",
      10_000,
    );
    assert.ok(r.done && r.code === 7, JSON.stringify(r));
  });
});

test("người dùng đang gõ dở thì tab không nhận lệnh của model", async () => {
  await withTab("/bin/zsh", async (c, tab) => {
    await c.call({ op: "input", tab, data: "ech" });
    assert.equal(await c.call<boolean>({ op: "ready", tab, ms: 300 }), false);
    await c.call({ op: "input", tab, data: "o\r" });
    assert.equal(await c.call<boolean>({ op: "ready", tab, ms: 5000 }), true);
  });
});

test("bash: nạp .bash_profile, dấu nhắc không đổi, mã thoát đúng", async () => {
  await withTab("/bin/bash", async (c, tab, data) => {
    assert.ok(data().includes("bash-tester $ "), JSON.stringify(data().slice(-300)));
    const r = await c.exec(tab, "echo $SX_BASH; (exit 3)", 10_000);
    assert.ok(r.done && r.code === 3 && r.output.includes("1"), JSON.stringify(r));
  });
});
