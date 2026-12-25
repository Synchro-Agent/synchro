// Máy có Xcode chưa, dùng được chưa. Không gọi xcrun hay các lệnh nối của /usr/bin khi chưa chắc có Xcode: trên máy
// không có công cụ lập trình, chúng bật hộp cài đặt của macOS lên giữa màn hình.
import fs from "node:fs";
import path from "node:path";
import { type Runner } from "./run";

// none: chưa có Xcode (kể cả khi chỉ có Command Line Tools). setup: có nhưng chưa mở lần nào (giấy phép, thành phần).
export type XcodeState = "none" | "setup" | "ok";
export type XcodeEnv = {
  state: XcodeState;
  /** …/Xcode.app/Contents/Developer */
  dev: string;
  version: string;
  build: string;
  /** Xcode này là bản máy đang chọn (xcode-select); không phải thì mọi lệnh phải kèm DEVELOPER_DIR. */
  selected: boolean;
};
export const NO_XCODE: XcodeEnv = { state: "none", dev: "", version: "", build: "", selected: false };

export type EnvDeps = {
  run: Runner;
  env(): Promise<Record<string, string>>;
  /** Nơi hay đặt Xcode; kiểm thử trỏ sang thư mục tạm. */
  places?: string[];
  select?: string;
};
const PLACES = ["/Applications/Xcode.app/Contents/Developer", "/Applications/Xcode-beta.app/Contents/Developer"];
const isDev = (d: string) => !!d && path.isAbsolute(d) && fs.existsSync(path.join(d, "usr/bin/xcodebuild"));

export async function findXcode(d: EnvDeps): Promise<XcodeEnv> {
  const env = await d.env();
  const sel = await d.run(d.select ?? "/usr/bin/xcode-select", ["-p"], { timeout: 5000 });
  const now = sel.code === 0 ? sel.out.trim() : "";
  const list = [env.DEVELOPER_DIR ?? "", now, ...(d.places ?? PLACES)];
  let dev = list.find(isDev) ?? "";
  // Xcode đổi tên hay đặt chỗ khác (Xcode-27.app, ổ ngoài): hỏi Spotlight.
  if (!dev && !d.places) {
    const m = await d.run("/usr/bin/mdfind", ["kMDItemCFBundleIdentifier == 'com.apple.dt.Xcode'"], { timeout: 5000 });
    dev = m.out.split("\n").map((p) => path.join(p.trim(), "Contents/Developer")).find(isDev) ?? "";
  }
  if (!dev) return NO_XCODE;
  const tool = path.join(dev, "usr/bin/xcodebuild");
  const own = { ...env, DEVELOPER_DIR: dev };
  const v = await d.run(tool, ["-version"], { env: own, timeout: 30_000 });
  const base = {
    dev,
    version: /Xcode ([\d.]+)/.exec(v.out)?.[1] ?? "",
    build: /Build version (\w+)/.exec(v.out)?.[1] ?? "",
    selected: dev === now,
  };
  // Mã 69: chưa đồng ý giấy phép. checkFirstLaunchStatus khác 0: còn thành phần Xcode phải tự cài.
  if (v.code !== 0) return { ...base, state: "setup" };
  const first = await d.run(tool, ["-checkFirstLaunchStatus"], { env: own, timeout: 30_000 });
  return { ...base, state: first.code === 0 ? "ok" : "setup" };
}

/** …/Xcode.app của bản đang dùng (mở app, mở tệp đúng dòng). */
export const xcodeApp = (e: XcodeEnv) => path.resolve(e.dev, "../..");
export const major = (e: XcodeEnv) => Number.parseInt(e.version, 10) || 0;
