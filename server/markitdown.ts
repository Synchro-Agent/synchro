// Chuyển một tệp thành Markdown bằng MarkItDown (Python), ảnh và PDF quét thì nhận dạng chữ. Dùng chung cho tệp gửi một
// lần (app/api/markitdown) và tệp lớn gửi theo khúc (app/api/files/upload/[id]).
import "server-only";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, link, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { FileError, IN_MEMORY_BYTES } from "../shared/fileproc/types";
import { AuthError, limit } from "./authstore";
import { lowPriority, parserEnv, withConvertSlot } from "./fileproc/sandbox";

const run = promisify(execFile);
const bin = () => process.env.MARKITDOWN_BIN || path.join(process.cwd(), ".mkvenv", "bin", "markitdown");

/** Từ chối trước khi nhận tệp: chưa cài công cụ, hay một người chuyển quá nhiều. */
export function checkMarkdown(uid: string) {
  if (!existsSync(bin()) && !process.env.MARKITDOWN_BIN) {
    throw new AuthError(
      "Chưa cài MarkItDown. Chạy: python3 -m venv .mkvenv && .mkvenv/bin/pip install 'markitdown[all]'", 501);
  }
  limit("markitdown:" + uid, 30, 3_600_000);
}

// Ưu tiên thấp và không có biến môi trường bí mật: chương trình Python đọc tệp người dùng không làm chậm web, lỗi của nó
// cũng không đọc được khóa của máy chủ.
function convert(file: string, args: string[], timeout: number, signal: AbortSignal) {
  const p = run(file, args, { maxBuffer: 64 * 1024 * 1024, timeout, killSignal: "SIGKILL", env: parserEnv(), signal });
  lowPriority(p.child.pid);
  return p;
}

export async function markdownOf(file: string, size: number, name: string, uid: string, signal: AbortSignal) {
  const dir = await mkdtemp(path.join(tmpdir(), "mkd-"));
  try {
    return await withConvertSlot(uid, async () => {
      // MarkItDown chọn cách đọc theo đuôi tệp. Khác ổ đĩa thì không liên kết được, chép ra.
      const ext = (name.match(/\.[A-Za-z0-9]{1,8}$/) ?? [""])[0], src = path.join(dir, "input" + ext);
      await link(file, src).catch(() => copyFile(file, src));
      const { stdout } = await convert(bin(), [src], size > IN_MEMORY_BYTES ? 600_000 : 120_000, signal);
      if (stdout.replace(/\s+/g, "").length >= 20 || !/\.(pdf|png|jpe?g|webp|bmp|tiff?)$/i.test(ext)) {
        return { markdown: stdout, ocr: false };
      }
      const py = path.join(path.dirname(bin()), "python"), script = path.join(process.cwd(), "scripts", "ocr.py");
      const text = await convert(py, [script, src], 600_000, signal).then((r) => r.stdout, (e) => {
        console.warn("[markitdown] không nhận dạng được chữ", e);
        return "";
      });
      return text.trim() ? { markdown: text, ocr: true } : { markdown: stdout, ocr: false };
    }, { signal });
  } catch (e) {
    if (e instanceof FileError || e instanceof AuthError) throw e;
    const { stderr, message } = e as { stderr?: string; message?: string };
    const last = String(stderr || message || e).trim().split("\n").filter(Boolean).pop() ?? "Lỗi không xác định";
    throw new AuthError("Không chuyển được: " + last.slice(0, 300), 422);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
