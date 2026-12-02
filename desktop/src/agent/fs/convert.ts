// Đổi định dạng tệp bằng công cụ có sẵn của macOS: sips (ảnh, HEIC, PDF → ảnh, đổi cỡ), textutil
// (doc/docx/rtf/html/txt), afconvert (âm thanh); bảng tính xlsx ↔ csv bằng SheetJS. Không tải gì lên máy chủ.
import fs from "node:fs";
import path from "node:path";
import { readNoFollow, writeAtomic } from "./pathguard";
import { run } from "./readers";

const IMG = new Set(["jpg", "jpeg", "png", "heic", "tiff", "gif", "bmp", "pdf"]);
const IMG_IN = new Set([".jpg", ".jpeg", ".png", ".heic", ".heif", ".tif", ".tiff", ".gif", ".bmp", ".webp", ".pdf"]);
const DOC = new Set(["txt", "html", "rtf", "rtfd", "doc", "docx", "odt", "wordml", "webarchive"]);
const DOC_IN = new Set([".txt", ".html", ".htm", ".rtf", ".rtfd", ".doc", ".docx", ".odt", ".wordml", ".webarchive"]);
const AUDIO: Record<string, string[]> = {
  m4a: ["-f", "m4af", "-d", "aac"],
  wav: ["-f", "WAVE", "-d", "LEI16"],
  aiff: ["-f", "AIFF", "-d", "BEI16"],
  caf: ["-f", "caff", "-d", "aac"],
  aac: ["-f", "adts", "-d", "aac"],
};
const AUDIO_IN = new Set([".mp3", ".m4a", ".wav", ".aiff", ".aif", ".caf", ".aac", ".flac"]);
const SHEET_IN = new Set([".xlsx", ".xls", ".xlsm", ".ods", ".csv", ".tsv", ".numbers"]);

export const targetExt = (to: string) => to.toLowerCase().replace(/^\./, "");

/** Có đổi được không (để phân loại và báo lỗi trước khi hỏi duyệt). */
export function canConvert(src: string, to: string) {
  const e = path.extname(src).toLowerCase();
  const t = targetExt(to);
  if (IMG_IN.has(e) && IMG.has(t)) return true;
  if (DOC_IN.has(e) && DOC.has(t)) return true;
  if (AUDIO_IN.has(e) && AUDIO[t]) return true;
  return SHEET_IN.has(e) && (t === "csv" || t === "xlsx");
}

export async function convert(src: string, to: string, out: string, o: { size?: number } = {}): Promise<string> {
  const e = path.extname(src).toLowerCase();
  const t = targetExt(to);
  await fs.promises.mkdir(path.dirname(out), { recursive: true });
  if (IMG_IN.has(e) && IMG.has(t)) {
    const fmt = t === "jpg" ? "jpeg" : t;
    const args = [
      "-s",
      "format",
      fmt,
      ...(o.size ? ["-Z", String(Math.max(16, Math.min(o.size, 10_000)))] : []),
      src,
      "--out",
      out,
    ];
    await run("/usr/bin/sips", args, 120_000);
    return out;
  }
  if (DOC_IN.has(e) && DOC.has(t)) {
    await run("/usr/bin/textutil", ["-convert", t, src, "-output", out], 120_000);
    return out;
  }
  if (AUDIO_IN.has(e) && AUDIO[t]) {
    await run("/usr/bin/afconvert", [...AUDIO[t], src, out], 600_000);
    return out;
  }
  if (SHEET_IN.has(e) && (t === "csv" || t === "xlsx")) {
    const XLSX = await import("xlsx");
    const wb = XLSX.read(await readNoFollow(src, 20 * 1048576), { type: "buffer" });
    if (t === "csv") await writeAtomic(out, XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]]));
    else await writeAtomic(out, XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer);
    return out;
  }
  throw new Error(`Chưa đổi được ${e || "tệp này"} sang ${t}.`);
}
