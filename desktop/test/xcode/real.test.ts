// Dựng thật bằng Xcode của máy (tốn CPU, vài phút): chỉ chạy khi XCODE_REAL=1. Không bật máy giả lập nào: dự án iOS
// dựng cho "mọi máy giả lập", kiểm thử và chạy dùng một gói Swift trên chính máy Mac.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { run } from "../../src/xcode/run";
import { type Action, type Ask, Xcode } from "../../src/xcode/service";
import { grant, SCRIPTS, testCore, tmpDir } from "../agent/helpers";
import { FIX } from "./fake";

const CHAT = "code-1733300000010";
const skip = process.env.XCODE_REAL === "1" ? false : "đặt XCODE_REAL=1 để dựng thật";
const put = (dir: string, files: Record<string, string>) => {
  for (const [f, s] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), s);
  }
};

async function rig(dir: string) {
  const t = testCore({ mode: "auto" });
  await grant(t.core, dir, "rw", CHAT);
  const x = new Xcode({ run, env: () => t.core.env(), pty: () => t.core.pty(), events: t.core.ptyEvents,
    scripts: SCRIPTS(),
    roots: (c) => t.core.grants.views(c).map((g) => ({ root: g.root, mode: g.mode })), deny: t.core.deny,
    memo: path.join(t.dir, "xcode.json"), cache: path.join(t.dir, "cache"), halt: () => t.core.pause.signal(),
    showSim: async () => assert.fail("bài thử này không mở máy giả lập") });
  const go = async (a: Action, ask: Ask = {}) => {
    const { job, done } = await x.start(CHAT, a, ask, "user");
    await done;
    const j = x.job(job.project)!;
    console.log(`  ${a}: ${j.state}, ${Math.round((j.ended! - j.at) / 1000)} giây`);
    return j;
  };
  const close = async () => {
    await t.close();
    fs.rmSync(t.dir, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { x, go, close };
}

test("dự án iOS: xanh, làm hỏng một chỗ thì báo đúng một lỗi đúng dòng, sửa lại thì xanh", { skip }, async () => {
  const dir = tmpDir("mau");
  fs.cpSync(path.join(FIX, "sample-Mau"), dir, { recursive: true });
  const r = await rig(dir);
  const view = path.join(dir, "Mau/ContentView.swift");
  const good = fs.readFileSync(view, "utf8");
  const ask = { dest: "generic/platform=iOS Simulator" };
  try {
    const v = await r.x.view(CHAT);
    assert.deepEqual([v.env.state, v.schemes, v.error], ["ok", ["Mau"], undefined]);
    assert.ok(v.dests.some((d) => d.kind === "sim" && d.name.startsWith("iPhone")));
    const a = await r.go("build", ask);
    assert.equal(a.state, "ok", a.note);
    fs.writeFileSync(view, good.replace("\\(c.n)", "\\(c.m)"));
    const b = await r.go("build", ask);
    assert.equal(b.state, "failed");
    const line = good.split("\n").findIndex((l) => l.includes("\\(c.n)")) + 1;
    const errors = b.problems.filter((p) => p.kind === "error");
    assert.deepEqual(errors.map((p) => [p.file, p.line]), [[view, line]], JSON.stringify(b.problems));
    assert.match(errors[0].message, /has no member 'm'/);
    const col = errors[0].col!;
    // Trình biên dịch đếm cột theo byte UTF-8, không theo chữ: dòng này có tiếng Việt đứng trước chỗ sai.
    const at = Buffer.from(good.split("\n")[line - 1]).subarray(col - 1, col).toString();
    assert.equal(at, "n", "cột chỉ đúng chữ bị sai");
    fs.writeFileSync(view, good);
    assert.equal((await r.go("build", ask)).state, "ok");
  } finally {
    await r.close();
  }
});

test("gói Swift: kiểm thử hỏng chỉ đúng dòng (Swift Testing và XCTest), chạy chương trình", { skip }, async () => {
  const dir = tmpDir("goi");
  put(dir, {
    "Package.swift": `// swift-tools-version: 6.0
import PackageDescription
let package = Package(name: "Goi", platforms: [.macOS(.v14)], targets: [.target(name: "Loi"),
  .executableTarget(name: "Goi", dependencies: ["Loi"]), .testTarget(name: "LoiTests", dependencies: ["Loi"])])
`,
    "Sources/Loi/Loi.swift": "public func cong(_ a: Int, _ b: Int) -> Int { a + b }\n",
    "Sources/Goi/main.swift": "import Loi\nprint(\"Tổng: \\(cong(1, 2))\")\n",
    "Tests/LoiTests/Moi.swift": `import Testing
@testable import Loi

@Test func dung() { #expect(cong(1, 2) == 3) }
@Test func saiCoY() {
  let x = cong(1, 2)
  #expect(x == 4)
}
`,
    "Tests/LoiTests/Cu.swift": `import XCTest
@testable import Loi

final class Cu: XCTestCase {
  func testSai() {
    let x = cong(2, 2)
    XCTAssertEqual(x, 5)
  }
}
`,
  });
  const r = await rig(dir);
  try {
    const v = await r.x.view(CHAT);
    console.log("  scheme:", v.schemes.join(", "), "· nơi chạy:", v.pick.dest, v.error ?? "");
    const all = v.schemes.find((s) => s.endsWith("-Package")) ?? v.schemes[0];
    const t = await r.go("test", { scheme: all, dest: "platform=macOS" });
    assert.deepEqual(t.tests, { passed: 1, failed: 2, skipped: 0 }, t.note);
    const at = t.problems.filter((p) => p.kind === "test").map((p) => [path.basename(p.file ?? ""), p.line]);
    assert.deepEqual(at.sort(), [["Cu.swift", 7], ["Moi.swift", 7]], JSON.stringify(t.problems));
    const j = await r.go("run", { scheme: "Goi", dest: "platform=macOS" });
    assert.equal(j.state, "ok", j.note);
    assert.match(r.x.log(j.project), /Tổng: 3/);
  } finally {
    await r.close();
  }
});
