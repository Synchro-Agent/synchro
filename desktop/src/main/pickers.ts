// Hộp chọn tệp và thư mục gốc của macOS. Đây là nơi DUY NHẤT tạo PickedPath: quyền thư mục chỉ sinh ra khi
// người dùng tự chọn trong hộp chọn của hệ điều hành, không từ đường dẫn do trang web, máy chủ hay model đưa vào.
import { dialog, type BaseWindow } from "electron";
import { open, stat } from "node:fs/promises";
import { basename, extname } from "node:path";
import type { PickedPath } from "../contracts";
import type { PickedFile } from "../../../shared/desktop/webapi";
import { MAX_ATTACH_BYTES } from "../../../shared/fileproc/types";
import { t } from "../i18n";

const PICKED = new WeakSet<object>();

/** agent/grants.ts kiểm lúc chạy: đối tượng do chính hộp chọn tạo ra, không phải giả bằng { brand }. */
export function isPicked(p: unknown): p is PickedPath {
  return typeof p === "object" && p !== null && PICKED.has(p);
}

function mint(path: string): PickedPath {
  const p: PickedPath = Object.freeze({ path, brand: "picked" as const });
  PICKED.add(p);
  return p;
}

// Tệp lớn hơn mức này không đọc vào bộ nhớ để gửi qua luồng đính kèm: thành tham chiếu, model đọc dần qua fs_read.
export const INLINE_MAX = 30 * 1048576;
// Tổng byte đọc vào một lần chọn: đúng mức web nhận cho một tin (MAX_ATTACH_BYTES). Đọc thêm chỉ tốn RAM (20 tệp × 30
// MB trên máy 8 GB) rồi bị web từ chối; tệp vượt mức thành tham chiếu như tệp lớn.
export const INLINE_BUDGET = MAX_ATTACH_BYTES;
const MAX_FILES = 20;

const MIME: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".heic": "image/heic", ".svg": "image/svg+xml", ".pdf": "application/pdf", ".txt": "text/plain",
  ".md": "text/markdown",
  ".csv": "text/csv", ".json": "application/json", ".html": "text/html",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".doc": "application/msword", ".xls": "application/vnd.ms-excel", ".ppt": "application/vnd.ms-powerpoint",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".mp4": "video/mp4", ".mov": "video/quicktime",
  ".zip": "application/zip",
};
export const mimeOf = (name: string): string => MIME[extname(name).toLowerCase()] ?? "application/octet-stream";

const IMAGE_EXT = ["png", "jpg", "jpeg", "gif", "webp", "heic", "svg"];

export async function pickFolder(win: BaseWindow | null, defaultPath?: string): Promise<PickedPath | null> {
  const o = {
    title: t("Thêm thư mục"),
    buttonLabel: t("Cho Synchro dùng thư mục này"),
    message: t("Synchro sẽ đọc và làm việc trên các tệp trong thư mục bạn chọn."),
    defaultPath,
    properties: ["openDirectory", "createDirectory"] as ("openDirectory" | "createDirectory")[],
  };
  const r = win ? await dialog.showOpenDialog(win, o) : await dialog.showOpenDialog(o);
  if (r.canceled || !r.filePaths[0]) return null;
  return mint(r.filePaths[0]);
}

async function readWhole(path: string, size: number): Promise<ArrayBuffer> {
  const fh = await open(path, "r");
  try {
    const buf = new Uint8Array(size);
    let off = 0;
    while (off < size) {
      const { bytesRead } = await fh.read(buf, off, size - off, off);
      if (!bytesRead) break;
      off += bytesRead;
    }
    return buf.buffer.slice(0, off);
  } finally {
    await fh.close();
  }
}

/** Tệp nào được đọc vào bộ nhớ (theo thứ tự chọn): tệp ≤ INLINE_MAX khi tổng còn trong INLINE_BUDGET. */
export function inlinePlan(sizes: readonly number[]): boolean[] {
  let used = 0;
  return sizes.map((n) => {
    if (n > INLINE_MAX || used + n > INLINE_BUDGET) return false;
    used += n;
    return true;
  });
}

/** Tệp người dùng chọn: nhỏ thì kèm byte (vào luồng đính kèm sẵn có của web), lớn thì kèm đường dẫn để đọc dần. */
export async function pickFiles(win: BaseWindow | null, o: { images?: boolean } = {}): Promise<PickedFile[]> {
  const opts = {
    title: o.images ? t("Thêm ảnh") : t("Thêm tệp hoặc ảnh"),
    properties: ["openFile", "multiSelections"] as ("openFile" | "multiSelections")[],
    filters: o.images ? [{ name: t("Ảnh"), extensions: IMAGE_EXT }] : undefined,
  };
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  if (r.canceled) return [];
  const found: { path: string; size: number }[] = [];
  for (const p of r.filePaths.slice(0, MAX_FILES)) {
    const st = await stat(p);
    if (st.isFile()) found.push({ path: p, size: st.size });
  }
  const plan = inlinePlan(found.map((x) => x.size));
  const out: PickedFile[] = [];
  for (const [i, x] of found.entries()) {
    const name = basename(x.path);
    const f: PickedFile = { name, mime: mimeOf(name), size: x.size };
    if (plan[i]) f.bytes = await readWhole(x.path, x.size);
    else f.ref = x.path;
    out.push(f);
  }
  return out;
}
