// Thư mục Developer giả cho kiểm thử: các lệnh của Xcode là script nhỏ trả bản ghi thật (fixtures) và ghi lại lời
// gọi. Kịch bản của lần dựng kế tiếp nằm trong tệp "next": ok, fail, notreq, slow, test, plain (Xcode không ghi gói
// kết quả).
import fs from "node:fs";
import path from "node:path";
import { tmpDir } from "../agent/helpers";

const ROOT = process.env.SYNCHRO_DESKTOP_ROOT!;
export const FIX = path.join(ROOT, "test/xcode/fixtures");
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
  build-for-testing*) while [ $# -gt 0 ]; do [ "$1" = -derivedDataPath ] && D="$2"; shift; done
    [ -s "$S/kit" ] && cat "$S/kit" && exit 65
    mkdir -p "$D/Build/Products"; echo x > "$D/Build/Products/Driver.xctestrun"; exit 0;;
  test-without-building*) [ -s "$S/nodriver" ] && cat "$S/nodriver" && exit 65
    while [ $# -gt 0 ]; do [ "$1" = -resultBundlePath ] && mkdir -p "$2"; shift; done
    exec "${process.execPath}" "${ROOT}/test/xcode/fakedriver.mjs" "$S";;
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
  list) if [ "$3" = devicetypes ]; then sed "s|@|${FIX}/devicetypes|" "$S/types"; else
    [ -f "$S/off" ] && sed s/Booted/Shutdown/ "${FIX}/simctl-list.json" || cat "${FIX}/simctl-list.json"; fi;;
  io) case "$3" in
    screenshot) [ -f "$S/off" ] && echo "current state: Shutdown" >&2 && exit 60; cat "$S/screen" > "\${@: -1}";;
    recordVideo) F="\${@: -1}"; trap 'echo phim > "$F"; exit 0' INT; echo "Recording started" >&2
      for i in $(seq 100); do sleep 0.2; done;; esac;;
  ui) if [ -n "$4" ]; then printf %s "$4" > "$S/ui-$3"; else cat "$S/ui-$3"; fi;;
  shutdown) touch "$S/off";;
  openurl) [ "$3" = "hong://x" ] && echo "An error was encountered: no app" >&2 && exit 1; exit 0;;
  listapps) cat "$S/apps";;
  get_app_container) echo "/Users/a/Mau.app";;
  spawn) [ -s "$S/sig" ] && cat "$S/sig" && exit 0; printf 'dòng 1\\ndòng 2\\ndòng 3\\n';;
  bootstatus) printf 'Status=0, x\\n\\tBooting\\nStatus=1, x\\n'; sleep 0.8; echo "Status=4, x"
    rm -f "$S/off"; exit "$(cat "$S/boot")";;
  install) exit 0;;
  launch) trap 'exit 0' INT; echo "Số đếm: 1"; [ -s "$S/sig" ] && exit 0; for i in $(seq 100); do sleep 0.2; done;;
esac`;
const DEVICECTL = `${HEAD}
case "$*" in
  list*) cat "${FIX}/devices.json";;
  "device orientation get"*) printf '{"orientation":"%s"}' "$(cat "$S/orient")";;
  "device orientation set"*) [ -s "$S/norotate" ] && exit 1; printf %s "$6" > "$S/orient";;
  "device install"*) if [ -s "$S/install" ]; then cat "$S/install" >&2; exit 1; fi;;
  "device process launch"*) echo "Xin chào từ máy thật"; exit "$(cat "$S/launch-code")";;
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
  /** Lệnh mà trình điều khiển giả đã nhận. */
  ops(): Record<string, unknown>[];
  state: string;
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
  script(path.join(bin, "devicectl"), DEVICECTL);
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
  set("ops", "");
  set("orient", "portrait");
  set("launch-code", "0");
  set("ui-appearance", "light");
  set("ui-increase_contrast", "disabled");
  set("ui-content_size", "large");
  set("types", JSON.stringify({ devicetypes: ["iPhone-18-Pro", "iPad-Pro"].map((n) => ({
    identifier: `com.apple.CoreSimulator.SimDeviceType.${n}`, bundlePath: `@/${n}` })) }).replaceAll("}", "}\n"));
  set("apps", `{\n    "vn.mau.App" =     {\n        ApplicationType = User;\n    };\n    "com.apple.Maps" =     {
        ApplicationType = System;\n    };\n}\n`);
  fs.copyFileSync(path.join(FIX, "man-hinh.jpg"), path.join(state, "screen"));
  return { dev, set, select, state,
    ops: () => fs.readFileSync(path.join(state, "ops"), "utf8").split("\n").filter(Boolean)
      .map((l) => JSON.parse(l) as Record<string, unknown>), clear: () => set("calls", ""),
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
