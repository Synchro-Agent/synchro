// Trình khách helper với helper giả; rồi synchro-helper thật (Swift) trên máy này: giao thức, mã lỗi, tự bảo vệ (R13).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import test from "node:test";
import { Helper, HelperError } from "../../src/mcpcu/cu/helper";
import { captureFilter } from "../../src/mcpcu/cu/tiers";
import { FIX, tmp } from "./util";

const fake = (log: string[] = []) =>
  new Helper({
    bin: path.join(FIX, "fake-helper.mjs"),
    argv0: [process.execPath, path.join(FIX, "fake-helper.mjs")],
    selfPid: 4242,
    selfBundles: ["nz.net.synchro.desktop"],
    log: (m) => log.push(m),
  });

test("trình khách: trả lời theo id, lỗi có mã kèm cách khắc phục, sự kiện, hết giờ", async () => {
  const h = fake();
  try {
    const r = await h.call<{ argv: string[] }>("echo", { a: 1 });
    assert.deepEqual(r.argv, ["--self-pid", "4242", "--self-bundle", "nz.net.synchro.desktop"]);
    await assert.rejects(h.call("fail", { code: "locked" }), (e: HelperError) => {
      assert.equal(e.code, "locked");
      assert.match(e.message, /Mở khóa máy Mac rồi thử lại/);
      return true;
    });
    const seen: string[] = [];
    h.onEvent((e) => seen.push(e.event));
    await h.call("event");
    assert.ok(seen.includes("user_input"));
    await assert.rejects(h.call("slow", {}, { timeoutMs: 100 }), /không trả lời/);
    const ac = new AbortController();
    const p = h.call("slow", {}, { signal: ac.signal });
    ac.abort();
    await assert.rejects(p, /Đã hủy/);
    // Hủy một lời gọi thì helper cũng được báo dừng việc đang làm; tạm dừng được gửi thẳng, không chờ trả lời.
    h.pause(true);
    const seen2 = await h.call<{ control: string[] }>("echo");
    assert.deepEqual(seen2.control, ["cancel", "pause:true"]);
  } finally {
    h.stop();
  }
});

test("helper chết: lời gọi đang chờ báo lỗi, lời gọi sau mở lại helper; chết liên tục thì dừng hẳn", async () => {
  const h = fake();
  try {
    await assert.rejects(h.call("die"), /thoát giữa chừng/);
    assert.ok((await h.call<{ params: object }>("echo", { b: 2 })).params);
    // Năm lần mở trong một phút là trần: lần thứ sáu không mở nữa.
    for (let i = 0; i < 4; i++) await h.call("die").catch(() => undefined);
    await assert.rejects(h.call("echo"), (e: HelperError) => e.code === "crashing");
  } finally {
    h.stop();
  }
});

const BIN = path.resolve("native/helper/build/synchro-helper");

test("synchro-helper thật: giao thức, quyền, AppleScript, mã lỗi, không thao tác vào chính Synchro", async () => {
  if (!existsSync(BIN)) execFileSync("bash", [path.resolve("native/helper/build.sh")], { stdio: "inherit" });
  const log: string[] = [];
  const h = new Helper({ bin: BIN, selfPid: process.pid, selfBundles: [], log: (m) => log.push(m) });
  const F = ["com.apple.finder"];
  let lockedAtStart = false;
  try {
    const ping = await h.call<{ version: string; selfPids: number[] }>("ping");
    assert.ok(ping.selfPids.includes(process.pid));
    const perms = await h.call<{ screen: boolean; ax: boolean }>("perms");
    assert.equal(typeof perms.screen, "boolean");
    assert.equal(typeof perms.ax, "boolean");
    const { locked } = await h.call<{ locked: boolean }>("locked");
    assert.equal(typeof locked, "boolean");
    lockedAtStart = locked;
    const displays = await h.call<{ id: number; w: number; main: boolean }[]>("displays");
    assert.ok(displays.some((d) => d.main && d.w > 0));
    const te = await h.call<{ bundleId: string }>("apps.info", { name: "TextEdit" });
    assert.equal(te.bundleId, "com.apple.TextEdit");
    if (locked) {
      // R3: màn hình khóa thì helper tự từ chối mọi thao tác, kể cả AppleScript.
      const one = { source: "return 1", allowEvents: F };
      await assert.rejects(h.call("script", one), (e: HelperError) => e.code === "locked");
      await assert.rejects(h.call("apps.open", { name: "TextEdit" }), (e: HelperError) => e.code === "locked");
    } else {
      assert.deepEqual(await h.call("script", { source: "return 6 * 7", allowEvents: F }), { result: "42" });
      const jxa = { lang: "jxa", source: "['a','b'].join('+')", allowEvents: F };
      assert.deepEqual(await h.call("script", jxa), { result: "a+b" });
      const bad = { source: 'error "hỏng" number 9', allowEvents: F };
      await assert.rejects(h.call("script", bad), /script_error|hỏng/);
      await assert.rejects(h.call("script", { source: "return 1" }), (e: HelperError) => e.code === "bad_request");
    }
    await assert.rejects(h.call("nope"), (e: HelperError) => e.code === "bad_request");
    if (!perms.screen) {
      const code = locked ? "locked" : "no_screen_permission";
      await assert.rejects(h.call("screenshot"), (e: HelperError) => e.code === code);
    }
    const running = await h.call<{ bundleId?: string }[]>("apps.running");
    assert.ok(running.some((r) => r.bundleId === "com.apple.finder"));
  } finally {
    h.stop();
  }
  // R13: lấy app đang nằm dưới một điểm, coi app đó là "Synchro" rồi xin click / gõ vào đó: helper phải từ chối.
  // Màn hình đang khóa thì R3 chặn trước (mã locked): cũng là từ chối, và là đúng thứ tự kiểm.
  const probe = new Helper({ bin: BIN, selfPid: process.pid, selfBundles: [], log: () => undefined });
  const windows = await probe.call<{ frame?: number[]; bundleId?: string }[]>("windows");
  const front = await probe.call<{ bundleId?: string } | null>("focused");
  probe.stop();
  const w = windows.find((x) => x.frame && x.frame[2] > 50 && x.frame[3] > 50 && x.bundleId);
  // Máy khóa lâu thì màn hình tắt, không còn cửa sổ nào để lấy làm "Synchro"; R3 (khóa thì từ chối mọi thao tác) đã
  // kiểm ở trên, và không thử click thật nào trên máy người dùng phòng khi họ vừa mở khóa.
  if (!w && lockedAtStart) return;
  assert.ok(w, "cần ít nhất một cửa sổ đang mở trên màn hình");
  const [x, y, ww, hh] = w.frame!;
  const pt = { x: x + ww / 2, y: y + hh / 2 };
  const who = await (async () => {
    const p = new Helper({ bin: BIN, selfPid: process.pid, selfBundles: [], log: () => undefined });
    try {
      return await p.call<{ bundleId: string }>("whoAt", pt);
    } finally {
      p.stop();
    }
  })();
  const guarded = new Helper({
    bin: BIN,
    selfPid: process.pid,
    selfBundles: [who.bundleId, front?.bundleId ?? who.bundleId],
    log: () => undefined,
  });
  try {
    const lockedNow = (await guarded.call<{ locked: boolean }>("locked")).locked;
    const self = (e: HelperError) => e.code === (lockedNow ? "locked" : "self_target");
    await assert.rejects(guarded.call("mouse", { action: "click", ...pt }), self);
    if (front?.bundleId) {
      await assert.rejects(guarded.call("type", { text: "x" }), self);
      await assert.rejects(guarded.call("key", { keys: "cmd+a" }), self);
    }
  } finally {
    guarded.stop();
  }
});

test("synchro-helper thật: script trong hộp cát không chạy lệnh, không điều khiển app khác, dừng ngay", async (t) => {
  if (!existsSync(BIN)) execFileSync("bash", [path.resolve("native/helper/build.sh")], { stdio: "inherit" });
  const h = new Helper({ bin: BIN, selfPid: process.pid, selfBundles: [], log: () => undefined });
  try {
    if ((await h.call<{ locked: boolean }>("locked")).locked) {
      t.skip("màn hình đang khóa: helper từ chối mọi script, đã kiểm ở bài trên");
      return;
    }
    // Không gửi Apple Event nào tới Finder (không làm hiện hộp hỏi quyền Tự động hóa); chỉ thử đường thoát ra ngoài.
    const F = ["com.apple.finder"];
    const outside = path.join(homedir(), `.synchro-sandbox-probe-${process.pid}.txt`);
    const escapes: [string, string][] = [
      ["applescript", '«event sysoexec» "id"'],
      ["applescript", '<<event sysoexec>> "id"'],
      ["applescript", 'do shell script "id"'],
      ["jxa", 'var a=Application.currentApplication();a.includeStandardAdditions=true;a["do"+"ShellScript"]("id")'],
      ["jxa", 'ObjC.import("Foundation");$.NSTask.launchedTaskWithLaunchPathArguments("/usr/bin/id",$([]));"x"'],
      ["jxa", 'Application("Ter"+"minal").doScript("id")'],
      // Thư mục tạm của người dùng ghi được (osascript cần); ngoài đó thì không.
      ["applescript", `set f to open for access POSIX file "${outside}" with write permission`],
    ];
    for (const [lang, source] of escapes) {
      await assert.rejects(
        h.call("script", { lang, source, allowEvents: F }),
        (e: HelperError) => ["script_confined", "script_error"].includes(e.code),
        `${lang}: ${source}`,
      );
    }
    assert.equal(existsSync(outside), false, "không ghi được tệp ngoài thư mục tạm");
    // Hủy giữa chừng: helper dừng osascript ngay, không chờ hết delay.
    const t0 = Date.now();
    const slow = h.call("script", { source: "delay 20\nreturn 1", allowEvents: F }, { timeoutMs: 30_000 });
    setTimeout(() => h.cancel(), 300);
    await assert.rejects(slow, (e: HelperError) => e.code === "cancelled");
    assert.ok(Date.now() - t0 < 5000, "dừng trong vài giây");
    // Tạm dừng: helper tự từ chối, kể cả khi tiến trình chính lỡ gửi.
    h.pause(true);
    const paused = (e: HelperError) => e.code === "paused";
    await assert.rejects(h.call("script", { source: "return 1", allowEvents: F }), paused);
    await assert.rejects(h.call("mouse", { action: "move", x: 1, y: 1 }), paused);
    h.pause(false);
    assert.deepEqual(await h.call("script", { source: "return 2", allowEvents: F }), { result: "2" });
    await assert.rejects(h.call("key", { keys: "cmd+space" }), (e: HelperError) => e.code === "blocked");
    // Bản macOS mới chỉ tìm app mở tệp khi tệp có thật, nên tạo một tệp .command thật trong thư mục tạm của bài.
    const cmd = path.join(tmp(), "x.command");
    writeFileSync(cmd, "#!/bin/sh\n");
    const handler = await h.call<{ bundleId: string; executable: boolean }>("apps.handler", { file: cmd });
    assert.equal(handler.bundleId, "com.apple.Terminal");
    // Luật giấu app của tiến trình chính (mẫu tên Unicode) chạy đúng trong helper: không còn cửa sổ nào khớp.
    const filter = captureFilter({ unblocked: [], blocked: [{ name: "Finder" }] });
    const wins = await h.call<{ name: string; bundleId?: string }[]>("windows", filter);
    const re = new RegExp(filter.excludeNamePattern, "iu");
    for (const w of wins) {
      assert.ok(!re.test(w.name.toLowerCase()) && w.name !== "Finder", `cửa sổ của ${w.name} phải bị giấu`);
      assert.ok(!filter.excludeBundles.includes((w.bundleId ?? "").toLowerCase()), w.name);
    }
  } finally {
    h.stop();
  }
});

test("synchro-helper thật: máy chủ MCP qua trình khởi chạy tự chịu trách nhiệm TCC, không thừa hưởng Synchro", (t) => {
  if (!existsSync(BIN)) execFileSync("bash", [path.resolve("native/helper/build.sh")], { stdio: "inherit" });
  const echo = execFileSync(BIN, ["--exec-disclaimed", "--", "/bin/echo", "xin chào"], { encoding: "utf8" });
  assert.equal(echo, "xin chào\n");
  // Chương trình nhỏ in tiến trình chịu trách nhiệm cho chính nó (hàm riêng của libsystem, như Activity Monitor dùng).
  const dir = tmp("mcpcu-resp-");
  const src = path.join(dir, "resp.c");
  writeFileSync(
    src,
    "#include <stdio.h>\n#include <unistd.h>\n#include <dlfcn.h>\ntypedef pid_t (*fn)(pid_t);\n" +
      'int main(){fn f=(fn)dlsym(RTLD_DEFAULT,"responsibility_get_pid_responsible_for_pid");' +
      'if(!f)return 2;printf("%d %d\\n",getpid(),f(getpid()));return 0;}\n',
  );
  try {
    execFileSync("clang", ["-o", path.join(dir, "resp"), src], { stdio: "ignore" });
  } catch (e) {
    t.skip(`không có clang để dựng chương trình kiểm (${(e as Error).message.slice(0, 80)})`);
    return;
  }
  const direct = execFileSync(path.join(dir, "resp"), { encoding: "utf8" }).trim().split(" ").map(Number);
  assert.notEqual(direct[0], direct[1], "chạy thẳng thì trách nhiệm thuộc về app cha");
  const out = execFileSync(BIN, ["--exec-disclaimed", "--", path.join(dir, "resp")], { encoding: "utf8" });
  const [self, responsible] = out.trim().split(" ").map(Number);
  assert.equal(responsible, self, "qua trình khởi chạy thì máy chủ tự chịu trách nhiệm");
});
