// Đọc tệp trên máy cho model mà người dùng không phải tải lên: chữ theo dòng, bảng tính (SheetJS: tóm tắt từng sheet và
// CSV N dòng đầu), .docx (mammoth), PDF (pdfjs), ảnh (thu nhỏ bằng sips của macOS, kể cả HEIC), .doc/.rtf/.pages cũ
// (textutil của macOS). Thư viện nặng chỉ nạp khi cần.
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DeskImage } from "../../../../shared/desktop/protocol";
import { readNoFollow } from "./pathguard";

export type ReadOpts = { offset?: number; limit?: number; sheet?: string; rows?: number };
export type ReadOut = { content: string; images?: DeskImage[] };

const TEXT_MAX = 2 * 1048576;
const BIN_MAX = 20 * 1048576;
const SHEET = new Set([".xlsx", ".xlsm", ".xls", ".xlsb", ".ods", ".csv", ".tsv", ".numbers"]);
const IMAGE = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".heic", ".heif", ".tif", ".tiff", ".bmp"]);
const TEXTUTIL = new Set([".doc", ".rtf", ".rtfd", ".odt", ".wordml", ".webarchive"]);

export const run = (cmd: string, args: string[], timeout = 60_000) =>
  new Promise<{ out: Buffer; err: string }>((ok, no) => {
    execFile(cmd, args, { timeout, maxBuffer: 64 * 1048576, encoding: "buffer" }, (e, out, err) => {
      if (e) no(new Error(`${cmd}: ${String(err || e.message).slice(0, 300)}`));
      else ok({ out, err: String(err) });
    });
  });

export async function readForModel(p: string, o: ReadOpts = {}): Promise<ReadOut> {
  const ext = path.extname(p).toLowerCase();
  const st = await fs.promises.stat(p);
  if (st.isDirectory()) throw new Error(`${p} là thư mục; dùng fs_list.`);
  if (SHEET.has(ext)) return sheet(p, o);
  if (ext === ".docx") return docx(p);
  if (ext === ".pdf") return pdf(p, o);
  if (IMAGE.has(ext)) return image(p);
  if (TEXTUTIL.has(ext))
    return lines((await run("/usr/bin/textutil", ["-convert", "txt", "-stdout", p])).out.toString("utf8"), o, p);
  const buf = await readNoFollow(p, TEXT_MAX);
  if (buf.subarray(0, 8000).includes(0)) {
    return {
      content:
        `${p} là tệp nhị phân (${Math.round(st.size / 1024)} KB), không đọc thành chữ được. ` +
        "Thử fs_convert, hoặc shell_run với công cụ phù hợp.",
    };
  }
  const more = st.size > TEXT_MAX ? `\n[Tệp dài ${Math.round(st.size / 1048576)} MB, mới đọc 2 MB đầu.]` : "";
  const r = lines(buf.toString("utf8"), o, p);
  return { content: r.content + more };
}

function lines(text: string, o: ReadOpts, p: string): ReadOut {
  const all = text.split(/\r?\n/);
  const from = Math.max(1, Math.floor(o.offset ?? 1));
  const n = Math.max(1, Math.min(Math.floor(o.limit ?? 2000), 5000));
  const part = all.slice(from - 1, from - 1 + n);
  const width = String(from + part.length).length;
  const body = part
    .map((l, i) => `${String(from + i).padStart(width)}│${l.length > 2000 ? `${l.slice(0, 2000)}…` : l}`)
    .join("\n");
  const tail =
    from - 1 + n < all.length ? `\n[Còn ${all.length - (from - 1 + n)} dòng; đọc tiếp với offset=${from + n}.]` : "";
  return { content: `${p} · ${all.length} dòng\n${body}${tail}` };
}

async function sheet(p: string, o: ReadOpts): Promise<ReadOut> {
  const XLSX = await import("xlsx");
  const buf = await readNoFollow(p, BIN_MAX);
  const wb = XLSX.read(buf, { type: "buffer", cellDates: true, dense: true });
  const rows = Math.max(1, Math.min(o.rows ?? 50, 2000));
  const names = o.sheet ? wb.SheetNames.filter((n) => n === o.sheet) : wb.SheetNames;
  if (!names.length) throw new Error(`Không có sheet "${o.sheet}". Các sheet: ${wb.SheetNames.join(", ")}`);
  const parts = [`${p} · ${wb.SheetNames.length} sheet: ${wb.SheetNames.join(", ")}`];
  for (const name of names.slice(0, 20)) {
    const ws = wb.Sheets[name];
    const ref = ws["!ref"];
    const range = ref ? XLSX.utils.decode_range(ref) : null;
    const total = range ? range.e.r - range.s.r + 1 : 0;
    const cols = range ? range.e.c - range.s.c + 1 : 0;
    const head = range ? { ...range, e: { ...range.e, r: Math.min(range.e.r, range.s.r + rows - 1) } } : undefined;
    const csv = head
      ? XLSX.utils.sheet_to_csv(ws, { blankrows: false, ...{ range: head } } as Parameters<
          typeof XLSX.utils.sheet_to_csv
        >[1])
      : "";
    const formulas =
      Object.keys(ws).length && Array.isArray(ws["!data"]) ? countFormulas(ws["!data"] as unknown[][]) : 0;
    parts.push(
      `\n## Sheet "${name}" · ${total} dòng × ${cols} cột${formulas ? ` · ${formulas} ô công thức` : ""}\n` +
        csv.slice(0, 60_000),
    );
    if (total > rows)
      parts.push(
        `[Mới hiện ${rows} dòng đầu; đọc thêm với rows=…, hoặc tính bằng shell_run (python/node) rồi chỉ trả kết quả.]`,
      );
  }
  return { content: parts.join("\n") };
}
function countFormulas(data: unknown[][]) {
  let n = 0;
  for (const row of data) for (const c of row ?? []) if (c && typeof c === "object" && "f" in (c as object)) n++;
  return n;
}

async function docx(p: string): Promise<ReadOut> {
  const mammoth = await import("mammoth");
  const buf = await readNoFollow(p, BIN_MAX);
  const r = await mammoth.extractRawText({ buffer: buf });
  return lines(r.value, { limit: 5000 }, p);
}

async function pdf(p: string, o: ReadOpts): Promise<ReadOut> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const buf = await readNoFollow(p, BIN_MAX);
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, useSystemFonts: false })
    .promise;
  const pages: string[] = [];
  const first = Math.max(1, Math.floor(o.offset ?? 1));
  const last = Math.min(doc.numPages, first + Math.max(1, Math.min(o.limit ?? 50, 200)) - 1);
  for (let i = first; i <= last; i++) {
    const page = await doc.getPage(i);
    const t = await page.getTextContent();
    pages.push(
      `--- Trang ${i} ---\n${t.items
        .map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : " ") : ""))
        .join("")
        .trim()}`,
    );
  }
  await doc.destroy();
  const text = pages.join("\n\n");
  const scanned = !text.replace(/--- Trang \d+ ---/g, "").trim();
  const note = scanned
    ? "\n[PDF không có lớp chữ (ảnh scan). Đọc từng trang bằng ảnh: fs_convert sang png rồi fs_read ảnh.]"
    : "";
  const more = last < doc.numPages ? `\n[Còn ${doc.numPages - last} trang; đọc tiếp với offset=${last + 1}.]` : "";
  return { content: `${p} · ${doc.numPages} trang\n${text}${note}${more}` };
}

/** Ảnh thu nhỏ cho model: JPEG, cạnh dài ≤ 1456 px, ≤ 1,5 MB. sips đọc được cả HEIC. */
export async function image(p: string): Promise<ReadOut> {
  const tmp = path.join(os.tmpdir(), `synchro-${crypto.randomBytes(6).toString("hex")}.jpg`);
  try {
    let q = 80;
    let data = Buffer.alloc(0);
    for (const side of [1456, 1200, 900]) {
      await run("/usr/bin/sips", [
        "-Z",
        String(side),
        "-s",
        "format",
        "jpeg",
        "-s",
        "formatOptions",
        String(q),
        p,
        "--out",
        tmp,
      ]);
      data = await fs.promises.readFile(tmp);
      if (data.length <= 1_500_000) break;
      q = 65;
    }
    const info = (await run("/usr/bin/sips", ["-g", "pixelWidth", "-g", "pixelHeight", p])).out.toString("utf8");
    const w = /pixelWidth: (\d+)/.exec(info)?.[1] ?? "?";
    const h = /pixelHeight: (\d+)/.exec(info)?.[1] ?? "?";
    return {
      content: `${p} · ảnh ${w}×${h} px (gửi kèm bản thu nhỏ)`,
      images: [{ data: data.toString("base64"), mime: "image/jpeg" }],
    };
  } finally {
    await fs.promises.rm(tmp, { force: true });
  }
}
