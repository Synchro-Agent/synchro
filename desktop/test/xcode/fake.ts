// Thư mục Developer giả cho kiểm thử: các lệnh của Xcode là script nhỏ trả bản ghi thật (fixtures) và ghi lại lời
// gọi. Kịch bản của lần dựng kế tiếp nằm trong tệp "next": ok, fail, notreq, slow, test, plain (Xcode không ghi gói
// kết quả).
import fs from "node:fs";
import path from "node:path";
import { tmpDir } from "../agent/helpers";

export const FIX = path.join(process.env.SYNCHRO_DESKTOP_ROOT!, "test/xcode/fixtures");
export const fixture = (n: string) => fs.readFileSync(path.join(FIX, n), "utf8");

const HEAD = `#!/bin/bash
S="$(cd "$(dirname "$0")/../.." && pwd)/state"
echo "$(basename "$0") $*" >> "$S/calls"
`;
const XCODEBUILD = `${HEAD}
case "$*" in
  -version) cat "$S/version"; exit "$(cat "$S/version-code")";;
  -checkFirstLaunchStatus) exit "$(cat "$S/first")";;
  -list*-derivedDataPath*) echo "xcodebuild: error: The flag -scheme is required" >&2; exit 64;;
  -list*) cat "${FIX}/list.json"; exit 0;;
  -showdestinations*) cat "$S/dests"; exit 0;;
  -showBuildSettings*) cat "$S/settings"; exit 0;;
esac
while [ $# -gt 0 ]; do [ "$1" = -resultBundlePath ] && R="$2"; shift; done
N="$(cat "$S/next")"
echo "Command line invocation:"
echo "    CompileSwift normal arm64 ContentView.swift"
[ "$N" != plain ] && mkdir -p "$R" && echo "$N" > "$R/kind"
case "$N" in
  ok) echo "** BUILD SUCCEEDED **";;
  slow) trap 'echo "** BUILD INTERRUPTED **"; exit 75' INT; for i in $(seq 100); do echo "dòng $i"; sleep 0.2; done;;
  plain) echo "/tmp/mau/A.swift:3:7: error: thiếu dấu ngoặc"; echo "** BUILD FAILED **"; exit 65;;
  notreq) echo "xcodebuild: error: Unable to find a destination"; exit 70;;
  *) echo "** BUILD FAILED **"; exit 65;;
esac`;
const SIMCTL = `${HEAD}
case "$1" in
  list) cat "${FIX}/simctl-list.json";;
  bootstatus) sleep 0.2; exit "$(cat "$S/boot")";;
  install) exit 0;;
  launch) trap 'exit 0' INT; echo "Số đếm: 1"; for i in $(seq 100); do sleep 0.2; done;;
esac`;
const XCRESULT = `${HEAD}
while [ $# -gt 0 ]; do [ "$1" = --path ] && R="$2"; [ "$1" = test-results ] && T=1; shift; done
K="$(cat "$R/kind")"
[ "$K" = test ] && [ -z "$T" ] && K=fail0
case "$K" in
  ok|slow) cat "${FIX}/build-ok.json";;
  fail) cat "$S/failed";;
  test) cat "${FIX}/tests-tree-failed.json";;
  notreq) cat "${FIX}/build-notrequested.json";;
  *) cat "${FIX}/build-notrequested.json";;
esac`;

export type FakeXcode = {
  dev: string;
  set(name: string, value: string): void;
  calls(): string[];
  clear(): void;
  /** xcode-select giả trỏ tới Xcode này. */
  select: string;
};
export function fakeXcode(o: { selected?: boolean } = {}): FakeXcode {
  const dir = tmpDir("xcode");
  const dev = path.join(dir, "Xcode.app/Contents/Developer");
  const bin = path.join(dev, "usr/bin");
  const state = path.join(dev, "state");
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(state);
  const script = (f: string, s: string) => fs.writeFileSync(f, s, { mode: 0o755 });
  script(path.join(bin, "xcodebuild"), XCODEBUILD);
  script(path.join(bin, "simctl"), SIMCTL);
  script(path.join(bin, "xcresulttool"), XCRESULT);
  script(path.join(bin, "xed"), HEAD);
  const select = path.join(dir, "xcode-select");
  script(select, `#!/bin/bash\necho ${o.selected ? dev : "/Library/Developer/CommandLineTools"}\n`);
  const set = (n: string, v: string) => fs.writeFileSync(path.join(state, n), v);
  set("version", "Xcode 27.3\nBuild version 27C47\n");
  set("version-code", "0");
  set("first", "0");
  set("boot", "0");
  set("next", "ok");
  set("dests", fixture("showdestinations.txt"));
  set("failed", fixture("build-failed.json"));
  set("settings", "[\n]");
  set("calls", "");
  return { dev, set, select, clear: () => set("calls", ""),
    calls: () => fs.readFileSync(path.join(state, "calls"), "utf8").split("\n").filter(Boolean) };
}

/** Thư mục dự án giả: chỉ cần đúng tên tệp, xcodebuild giả không đọc nội dung. */
export function sampleProject(name = "Mau") {
  const dir = tmpDir("du-an");
  fs.mkdirSync(path.join(dir, `${name}.xcodeproj/project.xcworkspace`), { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.xcodeproj/project.pbxproj`), "// !$*UTF8*$!\n");
  fs.mkdirSync(path.join(dir, name));
  fs.writeFileSync(path.join(dir, name, "ContentView.swift"),
    Array.from({ length: 16 }, (_, i) => (i === 9
      ? "      Text(\"Số đếm: \\(c.m)\")" : `// dòng ${i + 1}`)).join("\n"));
  return dir;
}
