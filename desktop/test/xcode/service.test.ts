// Dựng, kiểm thử, chạy, dừng qua lõi thật và Terminal thật (PtyHost), với Xcode giả trả bản ghi thật. Không đụng Xcode,
// máy giả lập hay thư mục nào của máy.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { findXcode } from "../../src/xcode/env";
import { run, type Runner } from "../../src/xcode/run";
import { type Job, Xcode, type XcodeDeps } from "../../src/xcode/service";
import { Show } from "../../src/xcode/show";
import { fixText, report } from "../../src/xcode/text";
import { xcodeTools } from "../../src/xcode/tools";
import { answer, env, grant, noop, SCRIPTS, type TestCore, testCore } from "../agent/helpers";
import { type FakeXcode, fakeXcode, fixture, sampleProject } from "./fake";

const CHAT = "code-1733300000009";
const IPHONE = "platform=iOS Simulator,id=31C01942-5E44-4B9E-BB6D-40DFBF4BDA96";
type Rig = { t: TestCore; f: FakeXcode; x: Xcode; dir: string; freed: string[]; shown: string[] };

async function rig(o: { mode?: "ask" | "auto"; f?: FakeXcode; over?: Partial<XcodeDeps> } = {}): Promise<Rig> {
  const t = testCore({ mode: o.mode ?? "auto" });
  const f = o.f ?? fakeXcode();
  const dir = sampleProject();
  await grant(t.core, dir, "rw", CHAT);
  const freed: string[] = [];
  const x = new Xcode({ run, env: () => t.core.env(), pty: () => t.core.pty(), events: t.core.ptyEvents,
    scripts: SCRIPTS(),
    roots: (c) => t.core.grants.views(c).map((g) => ({ root: g.root, mode: g.mode })), deny: t.core.deny,
    memo: path.join(t.dir, "xcode.json"), cache: path.join(t.dir, "cache"), halt: () => t.core.pause.signal(),
    xcode: { places: [f.dev], select: f.select }, releaseSim: (id) => void freed.push(id), ...o.over });
  const shown: string[] = [];
  const show = new Show({ viewed: () => CHAT, open: (u) => void shown.push(u), choose: () => {} });
  for (const q of xcodeTools(x, (c) => t.core.grants.list(c).length > 0, show)) t.core.registry.register(q);
  return { t, f, x, dir, freed, shown };
}
const until = async (f: () => boolean, what: string, ms = 15_000) => {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) throw new Error(`chờ quá lâu: ${what}`);
    await new Promise((r) => setTimeout(r, 30));
  }
};
const finish = async (r: Rig, a: "build" | "run" | "test", ask = {}): Promise<Job> => {
  const { job, done } = await r.x.start(CHAT, a, ask, "user");
  await done;
  return r.x.job(job.project)!;
};

test("chưa có Xcode: nói rõ, không gọi xcrun hay xcodebuild nào", async () => {
  const seen: string[] = [];
  const spy: Runner = async (file, args) => {
    seen.push(`${file} ${args.join(" ")}`);
    return { code: 2, out: "", err: "xcode-select: error" };
  };
  const e = await findXcode({ run: spy, env: async () => ({}), places: ["/khong/co"],
    select: "/usr/bin/xcode-select" });
  assert.equal(e.state, "none");
  assert.deepEqual(seen, ["/usr/bin/xcode-select -p"]);
  const r = await rig({ over: { run: spy, xcode: { places: ["/khong/co"] } } });
  try {
    const v = await r.x.view(CHAT);
    assert.deepEqual([v.env.state, v.projects.length], ["none", 1]);
    await assert.rejects(r.x.start(CHAT, "build", {}, "user"), /chưa có Xcode/);
    const names = r.t.core.registry.listFor(CHAT).map((d) => d.name).filter((n) => n.startsWith("xcode_"));
    assert.deepEqual(names, ["xcode_info"], "chỉ còn công cụ xem, để model nói được cho người dùng");
    assert.ok(seen.every((s) => s.startsWith("/usr/bin/xcode-select")), seen.join("\n"));
  } finally {
    await r.t.close();
  }
});

test("Xcode chưa mở lần nào: trạng thái riêng", async () => {
  const f = fakeXcode();
  const find = () => findXcode({ run, env: async () => ({ PATH: "/usr/bin:/bin" }), places: [f.dev],
    select: f.select });
  f.set("first", "69");
  assert.equal((await find()).state, "setup");
  f.set("first", "0");
  assert.deepEqual({ ...(await find()), dev: "" },
    { state: "ok", dev: "", version: "27.3", build: "27C47", selected: false });
  f.set("version-code", "69");
  assert.equal((await find()).state, "setup", "chưa đồng ý giấy phép");
});

test("dựng: hỏng thì có đúng lỗi, sửa xong thì xanh; lựa chọn được nhớ", async () => {
  const r = await rig();
  try {
    const v = await r.x.view(CHAT);
    assert.deepEqual([v.schemes, v.pick.scheme, v.pick.config], [["Mau"], "Mau", "Debug"]);
    assert.equal(v.pick.dest, IPHONE, "máy đang bật theo simctl được chọn sẵn");
    const lines: string[] = [];
    r.x.onLog((_p, s) => lines.push(s));

    r.f.set("failed", fixture("build-failed.json").replaceAll("/tmp/mau/Mau", encodeURI(r.dir)));
    r.f.set("next", "fail");
    const bad = await finish(r, "build", { dest: "generic/platform=iOS Simulator" });
    assert.equal(bad.state, "failed");
    const e = bad.problems.filter((p) => p.kind === "error");
    assert.deepEqual(e.map((p) => [p.file, p.line, p.col]), [[path.join(r.dir, "Mau/ContentView.swift"), 10, 30]]);
    const log = lines.join("");
    assert.match(log, /^\$ xcodebuild build · Mau · Debug · Any iOS Simulator Device\nCommand line invocation:/);
    assert.match(log, /BUILD FAILED \*\*\n$/);
    assert.ok(!log.includes("-resultBundlePath"), `dòng lệnh dài không nằm trong nhật ký của khung:\n${log}`);
    const x = await r.x.excerpt(CHAT, e[0].file!, 10);
    assert.deepEqual([x.from, x.lines[4]], [6, "      Text(\"Số đếm: \\(c.m)\")"]);
    assert.match(fixText(bad, e, r.dir, "vi"), /^- Mau\/ContentView\.swift:10:30: Value of type/m);
    assert.match(report(bad), /Lỗi \(1\):\n- .+ContentView\.swift:10:30/);

    r.f.set("next", "ok");
    const good = await finish(r, "build");
    assert.deepEqual([good.state, good.dest.kind], ["ok", "any"], "lần sau dùng lại nơi chạy vừa chọn");
    const cmd = r.f.calls().findLast((c) => c.startsWith("xcodebuild build"))!;
    assert.match(cmd,
      /-project .+Mau\.xcodeproj -scheme Mau -configuration Debug -destination generic\/platform=iOS Sim/);
    assert.ok(cmd.includes(`-derivedDataPath ${path.join(r.t.dir, "cache")}`), "không dùng DerivedData của Xcode");
    assert.equal(r.f.calls().filter((c) => c.includes("-showdestinations")).length, 1, "danh sách nơi chạy được nhớ");
  } finally {
    await r.t.close();
  }
});

test("mỗi lỗi có đường đi: chưa dựng được, không đọc được gói kết quả, tên sai, ổ đầy", async () => {
  const r = await rig();
  try {
    r.f.set("next", "notreq");
    const n = await finish(r, "build");
    assert.deepEqual([n.state, n.problems.map((p) => p.message)], ["failed", ["Unable to find a destination"]]);
    r.f.set("next", "plain");
    const p = await finish(r, "build");
    assert.deepEqual(p.problems.map((q) => [q.line, q.col, q.message]), [[3, 7, "thiếu dấu ngoặc"]]);
    await assert.rejects(r.x.start(CHAT, "build", { scheme: "Sai" }, "model"), /Không có scheme "Sai"\. Đang có: Mau/);
    await assert.rejects(r.x.start(CHAT, "build", { dest: "iPhone 3" }, "model"), /Không có nơi chạy "iPhone 3"/);
    await assert.rejects(r.x.start(CHAT, "build", { project: "/khac.xcodeproj" }, "model"), /Không có dự án/);
    await assert.rejects(r.x.start(CHAT, "test", { dest: "generic/platform=iOS Simulator" }, "user"),
      /chỉ dùng để dựng/);
    await assert.rejects(r.x.start(CHAT, "test", { only: ["A/b; rm -rf x/c/d"] }, "model"), /không hợp lệ/);
    await assert.rejects(r.x.excerpt(CHAT, "/etc/passwd", 1), /thư mục/i);
  } finally {
    await r.t.close();
  }
  const full = await rig({ over: { free: async () => 1024 ** 3 } });
  try {
    await assert.rejects(full.x.start(CHAT, "build", {}, "user"), /chỉ còn 1\.0 GB/);
  } finally {
    await full.t.close();
  }
});

test("kiểm thử: số đạt, số hỏng và chỗ hỏng", async () => {
  const r = await rig();
  try {
    r.f.set("next", "test");
    const j = await finish(r, "test", { dest: "iPhone 18 Pro", only: ["MauTests/CounterTests"] });
    assert.deepEqual([j.state, j.tests], ["failed", { passed: 5, failed: 1, skipped: 0 }]);
    assert.deepEqual(j.problems.filter((p) => p.kind === "test").map((p) => [p.where, p.line]),
      [["SynchroTour/test09List()", 630]]);
    assert.ok(r.f.calls().some((c) => c.includes("-only-testing:MauTests/CounterTests")));
    assert.deepEqual(r.freed, ["31C01942-5E44-4B9E-BB6D-40DFBF4BDA96"], "nhường máy cho kiểm thử của dự án");
  } finally {
    await r.t.close();
  }
});

/** Scheme dựng ra một app iPhone. */
const phoneApp = (f: FakeXcode) => f.set("settings", JSON.stringify([{ target: "Mau", buildSettings: {
  TARGET_BUILD_DIR: "/dd/Debug-iphonesimulator", WRAPPER_NAME: "Mau.app", PRODUCT_BUNDLE_IDENTIFIER: "vn.mau.app",
  EXECUTABLE_PATH: "Mau.app/Mau", PRODUCT_TYPE: "com.apple.product-type.application" } }], null, 1));

test("chạy trên máy giả lập: bật, cài, mở; nhật ký của app; dừng được; chạy lại thay bản cũ", async () => {
  const r = await rig();
  try {
    phoneApp(r.f);
    const { job } = await r.x.start(CHAT, "run", { dest: "iPhone 18 Pro" }, "user");
    const now = () => r.x.job(job.project)!;
    await until(() => now().state === "running" && r.x.log(job.project).includes("Số đếm: 1"), "app chạy");
    const sim = r.f.calls().filter((c) => c.startsWith("simctl") && !c.includes("list")).map((c) => c.split(" ")[1]);
    // Bật ngay lúc bắt đầu dựng, rồi hỏi lại trước khi cài: người dùng có thể đã tắt máy trong lúc dựng.
    assert.deepEqual(sim, ["bootstatus", "bootstatus", "install", "launch"]);
    assert.ok(r.f.calls().some((c) => c.endsWith("31C01942-5E44-4B9E-BB6D-40DFBF4BDA96 vn.mau.app")));
    assert.deepEqual(r.freed, [], "chạy app không động tới trình điều khiển đang xem máy");
    const again = await r.x.start(CHAT, "build", {}, "model");
    await again.done;
    assert.equal(r.x.job(job.project)!.state, "ok");
    // simctl trả mã 0 cả khi app hỏng: lý do nằm trong nhật ký của máy, đúng app, dòng sau cùng.
    const died = (app: string, why: string) =>
      `launchd_sim[1:2] [user/501/UIKitApplication:${app}[1f][rb-legacy] [77]:] `
        + `exited due to ${why}, ran for 9ms\n`;
    for (const [log, state, crashed] of [
      [died("vn.mau.app", "SIGKILL | sent by a[1]") + died("vn.mau.app", "SIGTRAP | sent by exc handler[77]"),
        "failed", true],
      [died("vn.mau.app", "SIGTERM | sent by a[1]") + died("vn.khac", "SIGSEGV | sent by a[1]"), "ok", undefined],
      [died("vn.mau.app", "exit(0)"), "ok", undefined],
    ] as const) {
      r.f.set("sig", log);
      const end = await finish(r, "run", { dest: "iPhone 18 Pro" });
      assert.deepEqual([end.state, end.crashed], [state, crashed], log);
    }
    r.f.set("sig", "");
    r.f.set("boot", "1");
    const bad = await finish(r, "run", { dest: "iPhone 18 Pro" });
    assert.match(bad.note ?? "", /Không bật được máy giả lập/);
  } finally {
    await r.t.close();
  }
});

test("máy thật: có trong nơi chạy khi đã nối, cài rồi mở; lỗi ký và khóa máy nói rõ việc cần bấm", async () => {
  const r = await rig();
  const id = "00008140-000000000000002C";
  try {
    r.f.set("dests", fixture("showdestinations.txt").replace(/(\t\t\{ platform:iOS,[^\n]*\n)/,
      `$1\t\t{ platform:iOS, arch:arm64, id:${id}, name:Máy thử }\n`));
    r.f.set("settings", JSON.stringify([{ target: "Mau", buildSettings: { TARGET_BUILD_DIR: "/dd/Debug-iphoneos",
      WRAPPER_NAME: "Mau.app", PRODUCT_BUNDLE_IDENTIFIER: "vn.mau.app", EXECUTABLE_PATH: "Mau.app/Mau",
      PRODUCT_TYPE: "com.apple.product-type.application" } }], null, 1));
    const dest = `platform=iOS,id=${id}`;
    assert.ok((await r.x.view(CHAT)).dests.some((d) => d.id === dest && d.kind === "device"));
    const j = await finish(r, "run", { dest });
    assert.equal(j.state, "ok", j.note);
    assert.match(r.x.log(j.project), /Xin chào từ máy thật/);
    assert.ok(r.f.calls().includes(`devicectl device install app -q -d ${id} /dd/Debug-iphoneos/Mau.app`));
    r.f.set("install", "error: The device was not, or could not be, unlocked.");
    const locked = await finish(r, "run", { dest });
    assert.match(locked.hint ?? "", /Mở khóa màn hình/);
    r.f.set("next", "fail");
    r.f.set("failed", fixture("build-failed.json").replace(/"message" ?: ?"[^"]*"/,
      "\"message\": \"Signing for Mau requires a development team.\""));
    const sign = await finish(r, "build", { dest });
    assert.match(sign.hint ?? "", /Signing & Capabilities/);
    assert.match(report(sign), /Người dùng cần làm: Mở dự án trong Xcode/);
    assert.equal((await finish(r, "build", { dest: IPHONE })).hint, undefined, "máy giả lập không cần ký");
  } finally {
    await r.t.close();
  }
});

test("dừng giữa lúc dựng: bằng nút, và khi máy tạm dừng; không dựng chồng", async () => {
  const r = await rig();
  try {
    r.f.set("next", "slow");
    const { job, done } = await r.x.start(CHAT, "build", {}, "user");
    await until(() => r.x.log(job.project).includes("dòng 2"), "nhật ký sống");
    await assert.rejects(r.x.start(CHAT, "build", {}, "model"), /đang dựng dở/);
    assert.equal(await r.x.stop(job.project), true);
    await done;
    assert.equal(r.x.job(job.project)!.state, "stopped");
    const b = await r.x.start(CHAT, "build", {}, "user");
    await until(() => r.x.log(job.project).includes("dòng 2"), "nhật ký sống lần hai");
    r.t.core.doPause("tray");
    await b.done;
    assert.equal(r.x.job(job.project)!.state, "stopped");
  } finally {
    await r.t.close();
  }
});

test("công cụ cho model: quyền như chạy lệnh, lỗi trả về theo tệp và dòng, đọc nội dung lạ rồi thì hỏi", async () => {
  const r = await rig();
  const call = (tool: string, input: Record<string, unknown> = {}, more = {}) =>
    r.t.core.invoke(env({ tool, conv: CHAT, input, ...more }), new AbortController().signal, noop);
  try {
    await r.x.env();
    const names = r.t.core.registry.listFor(CHAT).filter((d) => d.family === "sim").map((d) => d.name);
    assert.deepEqual(names, ["xcode_info", "xcode_build", "xcode_run", "xcode_test"]);
    assert.ok(!r.t.core.registry.listFor("99").some((d) => d.name.startsWith("xcode_")), "đoạn chat không có thư mục");
    const info = await call("xcode_info");
    assert.ok(info.ok && /Scheme: Mau/.test(info.content) && /iPhone 18 Pro \(27\.3\) · đang bật/.test(info.content),
      JSON.stringify(info));
    r.f.set("next", "fail");
    const bad = await call("xcode_build", { scheme: "Mau", why: "xem lỗi" });
    assert.ok(bad.ok && bad.isError && /ContentView\.swift:10:30 Value of type/.test(bad.content), JSON.stringify(bad));
    assert.ok(!bad.taint);
    const wait = call("xcode_build", {}, { taint: true });
    const shown = await answer(r.t, "deny");
    assert.ok(shown);
    assert.deepEqual([(await wait).ok], [false]);
  } finally {
    await r.t.close();
  }
});

test("model chạy app iOS: khung hiện một lần, cài app là một bước trên máy, Dừng lúc đang đọc dự án thì không dựng",
  async () => {
    const steps: string[] = [];
    const r = await rig({ over: { asStep: (udid, chat, _s, f) => {
      steps.push(`${udid} ${chat}`);
      return f();
    } } });
    const said: string[] = [];
    const call = (tool: string, input = {}, signal = new AbortController().signal, turn = "t1") =>
      r.t.core.invoke(env({ tool, conv: CHAT, input, turn }), signal,
        (m) => { if (m.t === "progress") said.push(m.text); });
    try {
      await r.x.env();
      const early = new AbortController();
      const cut = call("xcode_run", { destination: IPHONE }, early.signal);
      early.abort();
      await cut.catch(() => undefined);
      await new Promise((ok) => setTimeout(ok, 300));
      assert.ok(!r.f.calls().some((c) => / build$| build /.test(c)), "không có lần dựng nào");
      assert.deepEqual(r.shown, []);
      phoneApp(r.f);
      const a = await call("xcode_run", { destination: IPHONE });
      assert.ok(a.ok && !a.isError && /sim_screenshot/.test(a.content), JSON.stringify(a));
      assert.deepEqual(steps, ["31C01942-5E44-4B9E-BB6D-40DFBF4BDA96 " + CHAT]);
      assert.ok(said.some((s) => /Chạy Mau/.test(s)), said.join("|"));
      // Nhật ký của app là nội dung lạ: lần chạy sau hỏi một lần, đúng luật cũ.
      const again = call("xcode_run", { destination: IPHONE });
      await answer(r.t, "session");
      assert.ok((await again).ok);
      assert.deepEqual(r.shown, ["31C01942-5E44-4B9E-BB6D-40DFBF4BDA96"], "cùng lượt: không bật lại");
      await call("xcode_build", { destination: "platform=macOS" }, undefined, "t2");
      assert.equal(r.shown.length, 1, "app máy Mac không cần khung iPhone");
      await r.x.halt(CHAT);
      const n = steps.length;
      const mine = await r.x.start(CHAT, "run", { dest: IPHONE }, "user");
      await until(() => r.x.job(mine.job.project)!.state === "running", "app chạy");
      assert.equal(steps.length, n, "chính người dùng bấm Chạy thì không phải bước của model");
      await r.x.halt(CHAT);
    } finally {
      await r.t.close();
    }
  });

test("chế độ hỏi trước: dựng hỏi một lần cho cả dự án, xem thông tin không hỏi", async () => {
  const r = await rig({ mode: "ask" });
  const call = (tool: string) => r.t.core.invoke(env({ tool, conv: CHAT }), new AbortController().signal, noop);
  try {
    await r.x.env();
    assert.ok((await call("xcode_info")).ok);
    const first = call("xcode_build");
    await until(() => r.t.cards.length === 1, "thẻ duyệt");
    assert.equal(r.t.cards[0].items[0].title, "Dựng Mau bằng Xcode?");
    await answer(r.t, "session");
    assert.ok((await first).ok);
    assert.ok((await call("xcode_build")).ok, "cùng dự án trong phiên: không hỏi lại");
  } finally {
    await r.t.close();
  }
});

test("hai dự án cùng thư mục: thẻ duyệt nói đúng dự án sẽ dựng", async () => {
  const r = await rig({ mode: "ask" });
  const call = (tool: string, input: Record<string, unknown> = {}) =>
    r.t.core.invoke(env({ tool, conv: CHAT, input }), new AbortController().signal, noop);
  try {
    const at = (n: string) => {
      const p = path.join(r.dir, n, "Mau.xcodeproj");
      fs.mkdirSync(p, { recursive: true });
      fs.writeFileSync(path.join(p, "project.pbxproj"), "// !$*UTF8*$!\n");
      return p;
    };
    fs.rmSync(path.join(r.dir, "Mau.xcodeproj"), { recursive: true });
    const [a, b] = [at("A"), at("B")];
    await r.x.env();
    assert.ok((await call("xcode_info", { project: b })).ok);
    const first = call("xcode_build");
    await until(() => r.t.cards.length === 1, "thẻ duyệt");
    assert.equal(r.t.cards[0].items[0].detail, path.dirname(b));
    // Trong lúc thẻ còn chờ, khung Xcode chuyển sang dự án khác: vẫn dựng đúng dự án đã duyệt.
    await r.x.set(CHAT, { project: a });
    await answer(r.t, "session");
    assert.ok((await first).ok);
    const built = () => r.f.calls().filter((c) => c.startsWith("xcodebuild build"));
    assert.ok(built().length === 1 && built()[0].includes(b), built().join("\n"));
    const other = call("xcode_build", { project: path.dirname(a) });
    await until(() => r.t.cards.length > 0 && r.t.cards.at(-1)!.items[0].detail === path.dirname(a), "thẻ cho A");
    await answer(r.t, "deny");
    assert.ok(!(await other).ok, "đồng ý cho B không dùng được cho A");
    const wrong = await call("xcode_build", { project: "/khac.xcodeproj" });
    assert.ok(!wrong.ok && /Không có dự án/.test(wrong.message), JSON.stringify(wrong));
    assert.equal(built().length, 1);
  } finally {
    await r.t.close();
  }
});

test("dọn sản phẩm dựng lâu không dùng, chỉ thư mục của app", async () => {
  const r = await rig();
  try {
    const cache = path.join(r.t.dir, "cache");
    const mk = (n: string, days: number) => {
      fs.mkdirSync(path.join(cache, n), { recursive: true });
      fs.writeFileSync(path.join(cache, n, ".used"), "");
      const at = Date.now() / 1000 - days * 86_400;
      fs.utimesSync(path.join(cache, n, ".used"), at, at);
    };
    mk("0123456789abcdef", 20);
    mk("fedcba9876543210", 2);
    mk("cua-nguoi-khac", 90);
    await r.x.prune();
    assert.deepEqual(fs.readdirSync(cache).sort(), ["cua-nguoi-khac", "fedcba9876543210"]);
  } finally {
    await r.t.close();
  }
});
