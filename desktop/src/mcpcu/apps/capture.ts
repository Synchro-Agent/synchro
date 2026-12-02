// Chụp vùng màn hình do người dùng tự chọn bằng công cụ của macOS (screencapture -i), trả về như tệp đính kèm.
// Người dùng bấm Esc thì không có tệp: trả về null.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { PickedFile } from "../../../../shared/desktop/webapi";

export function captureName(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `Ảnh màn hình ${day} ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}.png`;
}

export async function captureRegion(
  log: (m: string) => void,
  bin = "/usr/sbin/screencapture",
): Promise<PickedFile | null> {
  const dir = await mkdtemp(path.join(tmpdir(), "synchro-cap-"));
  const file = path.join(dir, "shot.png");
  try {
    await new Promise<void>((resolve, reject) => {
      execFile(bin, ["-i", "-x", "-t", "png", file], { timeout: 5 * 60_000 }, (err) => {
        // screencapture thoát mã 1 khi người dùng bấm Esc: đó không phải lỗi.
        if (err && (err as { code?: unknown }).code !== 1) reject(err);
        else resolve();
      });
    });
    const st = await stat(file).catch(() => null);
    if (!st || st.size === 0) return null;
    const buf = await readFile(file);
    const bytes = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
    return { name: captureName(new Date()), mime: "image/png", size: buf.byteLength, bytes };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch((e: Error) => log(`không xóa được ảnh tạm: ${e.message}`));
  }
}
