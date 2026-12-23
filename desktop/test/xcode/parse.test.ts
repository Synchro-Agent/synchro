// Đọc đầu ra thật của Xcode (bản ghi trong fixtures) và tìm dự án: không cần Xcode trên máy.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { parseDestinations, parseSims, pickDest, withState } from "../../src/xcode/dest";
import { findProjects, parseList, where } from "../../src/xcode/project";
import { reason, sh } from "../../src/xcode/run";
import { parseBuild, parseTests, problemsFromLog } from "../../src/xcode/xcresult";
import { tmpDir } from "../agent/helpers";
import { fixture } from "./fake";

test("nơi chạy: máy giả lập, chỉ dựng; bỏ bản Designed for iPad và mục không hợp", () => {
  const list = parseDestinations(fixture("showdestinations.txt"));
  assert.ok(list.every((d) => !d.name.includes("My Mac")), "Designed for iPad không chạy được bằng dòng lệnh");
  assert.ok(!list.some((d) => d.platform === "iOS"), "bản ghi này không có iPhone thật");
  const any = list.filter((d) => d.kind === "any");
  assert.deepEqual(any.map((d) => d.id), ["generic/platform=iOS Simulator"]);
  const pro = list.find((d) => d.udid?.startsWith("31C01942"))!;
  assert.deepEqual([pro.name, pro.os, pro.kind], ["iPhone 18 Pro", "27.3", "sim"]);
  assert.equal(pro.id, `platform=iOS Simulator,id=${pro.udid}`);
  assert.ok(list.some((d) => d.name === "iPad (A16)"), "tên có ngoặc");
});

test("nơi chạy: gói Swift chỉ giữ máy Mac và máy giả lập iPhone; iPhone thật được nhận ra", () => {
  const list = parseDestinations(`
	Destinations compatible with the "Goi" scheme:
		{ platform:macOS, arch:arm64, id:0000, name:My Mac }
		{ platform:macOS, arch:arm64, variant:Mac Catalyst, id:0000, name:My Mac }
		{ platform:macOS, arch:arm64, variant:DriverKit, id:0000, name:My Mac }
		{ platform:macOS, arch:arm64, variant:Designed for [iPad,iPhone], id:0000, name:My Mac }
		{ platform:DriverKit, name:Any DriverKit Host }
		{ platform:iOS Simulator, id:dvt:placeholder, name:Any iOS Simulator Device }
		{ platform:tvOS Simulator, id:dvt:placeholder, name:Any tvOS Simulator Device }
		{ platform:iOS, arch:arm64, id:00008150-1, name:iPhone của Lan, đỏ }
`);
  assert.deepEqual(list.map((d) => d.id), ["platform=macOS", "platform=macOS,variant=Mac Catalyst",
    "generic/platform=iOS Simulator", "platform=iOS,id=00008150-1"]);
  assert.deepEqual([list[3].kind, list[3].name], ["device", "iPhone của Lan, đỏ"]);
  assert.equal(pickDest(list, true)?.id, "platform=macOS");
});

test("chọn sẵn: máy đang bật trước, không có thì iPhone đời mới nhất ở iOS mới nhất", () => {
  const list = parseDestinations(fixture("showdestinations.txt"));
  assert.equal(pickDest(list, false)?.name, "iPhone 18 Pro");
  const sims = parseSims(fixture("simctl-list.json"));
  assert.ok(sims.length > 5 && sims.some((s) => s.os === "27.0"));
  const duo = list.find((d) => d.name === "iPhone 17e" && d.os === "27.0")!;
  const on = withState(list, [{ udid: duo.udid!, name: duo.name, os: duo.os, booted: true, type: "" }]);
  assert.equal(pickDest(on, false)?.udid, duo.udid);
});

test("kết quả dựng: lỗi có tệp, dòng và cột đếm từ 1", () => {
  const b = parseBuild(fixture("build-failed.json"));
  assert.equal(b.ok, false);
  assert.deepEqual(b.problems[0], { kind: "error", message: "Value of type 'Counter' has no member 'm'",
    file: "/tmp/mau/Mau/Mau/ContentView.swift", line: 10, col: 30 });
  assert.deepEqual([b.problems[1].kind, b.problems[1].file], ["warning", undefined]);
  assert.equal(parseBuild(fixture("build-ok.json")).ok, true);
  const n = parseBuild(fixture("build-notrequested.json"));
  assert.deepEqual([n.ok, n.started], [false, false], "0 lỗi nhưng chưa dựng: không phải là thành công");
});

test("kết quả kiểm thử: đếm đúng, chỗ hỏng có tên, tệp, dòng", () => {
  const t = parseTests(fixture("tests-tree-failed.json"));
  assert.deepEqual([t.ok, t.passed, t.failed, t.skipped], [false, 5, 1, 0]);
  assert.deepEqual(t.problems, [{ kind: "test", where: "SynchroTour/test09List()", message: "XCTAssertTrue failed",
    file: "/Users/me/du-an/SynchroUITests/SynchroTour.swift", line: 630 }]);
  assert.equal(parseTests("{\"testNodes\":[]}").ok, false, "không chạy kiểm thử nào thì không phải là đạt");
});

test("dự phòng: đọc lỗi từ nhật ký", () => {
  const l = problemsFromLog(["/a b/X.swift:3:7: error: thiếu dấu", "/a b/X.swift:3:7: error: thiếu dấu",
    "/a/Y.m:9: warning: cũ", "xcodebuild: error: Unable to find a destination", "note: gì đó"].join("\n"));
  assert.deepEqual(l, [{ kind: "error", message: "thiếu dấu", file: "/a b/X.swift", line: 3, col: 7 },
    { kind: "warning", message: "cũ", file: "/a/Y.m", line: 9 },
    { kind: "error", message: "Unable to find a destination" }]);
});

test("danh sách scheme: dự án, workspace không có cấu hình, dòng nhật ký lẫn vào", () => {
  const r = (out: string) => ({ code: 0, out, err: "" });
  assert.deepEqual(parseList(r(fixture("list.json"))), { schemes: ["Mau"], configs: ["Debug", "Release"] });
  assert.deepEqual(parseList(r("2026-12-23 xcodebuild[1] gì đó\n{\"workspace\":{\"name\":\"G\",\"schemes\":[\"G\"]}}")),
    { schemes: ["G"], configs: ["Debug", "Release"] });
  assert.equal(parseList(r("xcodebuild: error: hỏng")), null);
  assert.equal(reason({ code: 65, out: "2026-12-23 07:00:00 nhật ký", err: "xcodebuild: error: hỏng rồi\n" }),
    "hỏng rồi");
});

test("tìm dự án: workspace thay project cùng tên, bỏ thư mục phụ thuộc, không theo liên kết", async () => {
  const root = tmpDir("tim");
  const mk = (...p: string[]) => fs.mkdirSync(path.join(root, ...p), { recursive: true });
  mk("App/App.xcodeproj/project.xcworkspace");
  mk("App/App.xcworkspace");
  mk("App/Pods/Pods.xcodeproj");
  mk("node_modules/x/Y.xcodeproj");
  mk("Lib/Sources");
  mk("a/b/c/d/e/Sau.xcodeproj");
  fs.writeFileSync(path.join(root, "Lib/Package.swift"), "");
  const out = tmpDir("ngoai");
  fs.mkdirSync(path.join(out, "Ngoai.xcodeproj"));
  fs.symlinkSync(out, path.join(root, "lien-ket"));
  const l = await findProjects(root);
  assert.deepEqual(l.map((p) => [p.kind, p.name]), [["workspace", "App"], ["package", "Lib"]]);
  assert.deepEqual(where(l[0]), { cwd: path.join(root, "App"),
    args: ["-workspace", path.join(root, "App/App.xcworkspace")] });
  assert.deepEqual(where(l[1]), { cwd: path.join(root, "Lib"), args: [] });
});

test("dòng lệnh cho Terminal: tên có dấu cách, dấu nháy, ký tự lạ đi nguyên vẹn", () => {
  assert.equal(sh(["xcodebuild", "-scheme", "Tên của tôi"]), "xcodebuild -scheme 'Tên của tôi'");
  assert.equal(sh(["a'b", "$(rm x)", "platform=macOS"]), "'a'\\''b' '$(rm x)' platform=macOS");
});
