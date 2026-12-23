// Bản Synchro Desktop đã phát hành: nằm trong DATA_DIR/desktop-releases/<kênh>/, chép nguyên từ desktop/out/release/
// của máy dựng (desktop/README.md). Web chỉ đọc, không tạo hay sửa gì ở đây.
// release.json là công tắc: trang /download chỉ hiện nút tải khi nó hợp lệ và mọi dmg nó kể tên đều đủ byte trên đĩa.
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./db/db";
import type { DesktopDmg, DesktopRelease } from "../shared/desktop/release";

const CHANNELS = ["stable", "beta"];
const VERSION = "\\d+\\.\\d+\\.\\d+(?:-[\\w.]+)?";
const DMG = new RegExp(`^Synchro-${VERSION}-(?:arm64|x64)\\.dmg$`);
const FILE = new RegExp(`^(?:latest-mac\\.yml|release\\.json|Synchro-${VERSION}-(?:arm64|x64)(?:\\.dmg|-mac\\.zip))$`);
const TYPES: Record<string, string> = {
  yml: "text/yaml; charset=utf-8", json: "application/json; charset=utf-8",
  dmg: "application/x-apple-diskimage", zip: "application/zip",
};

const channelDir = (channel: string) => path.join(DATA_DIR, "desktop-releases", channel);
const missing = (e: unknown) => ["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException).code ?? "");

export type ReleaseFile = { path: string; name: string; size: number; mtime: number; type: string; fixed: boolean };

/** Tệp được phép tải của một kênh. Tên phải khớp đúng mẫu, nên không có đường nào ra ngoài thư mục; tệp lạ là null. */
export function releaseFile(channel: string, name: string): ReleaseFile | null {
  if (!CHANNELS.includes(channel) || !FILE.test(name)) return null;
  const p = path.join(channelDir(channel), name);
  try {
    const st = fs.lstatSync(p);
    if (!st.isFile()) return null;
    const ext = path.extname(name).slice(1);
    // Hai tệp mô tả đổi ở mỗi lần phát hành; dmg và zip mang số phiên bản trong tên nên không đổi.
    return { path: p, name, size: st.size, mtime: st.mtimeMs, type: TYPES[ext], fixed: ext === "dmg" || ext === "zip" };
  } catch (e) {
    if (!missing(e)) console.warn("[releases] không đọc được", name, e);
    return null;
  }
}

function dmgOf(channel: string, v: unknown): DesktopDmg | null {
  const d = (v ?? {}) as Record<string, unknown>;
  if ((d.arch !== "arm64" && d.arch !== "x64") || typeof d.name !== "string" || !DMG.test(d.name)) return null;
  const f = releaseFile(channel, d.name);
  // Chép dở (mạng đứt giữa chừng) thì cỡ lệch: coi như chưa phát hành, không đưa người dùng một dmg hỏng.
  if (!f || f.size !== d.size) return null;
  return { arch: d.arch, url: `/desktop/releases/${channel}/${d.name}`, size: f.size };
}

/** Bản đang phát hành của kênh, null khi chưa có. Bản mô tả hỏng cũng là null, kèm lý do trong nhật ký máy chủ. */
export function desktopRelease(channel: "stable" | "beta" = "stable"): DesktopRelease | null {
  const file = releaseFile(channel, "release.json");
  if (!file) return null;
  const unusable = (why: unknown) => {
    console.warn(`[releases] bản mô tả kênh ${channel} không dùng được, trang tải coi như chưa phát hành:`, why);
    return null;
  };
  try {
    const j = JSON.parse(fs.readFileSync(file.path, "utf8")) as Record<string, unknown>;
    const list = Array.isArray(j.dmg) ? j.dmg : [];
    const dmg = list.map((x) => dmgOf(channel, x)).filter((x) => x !== null);
    if (!list.length || dmg.length !== list.length) return unusable("có dmg thiếu, sai cỡ hoặc sai tên");
    if (typeof j.version !== "string" || typeof j.minMacos !== "string" || !/^[\d.]+$/.test(j.minMacos)) {
      return unusable("thiếu version hoặc minMacos");
    }
    return { version: j.version, minMacos: j.minMacos, dmg };
  } catch (e) {
    return unusable(e);
  }
}
