// Đọc tệp lớn (trên IN_MEMORY_BYTES) ngay trên đĩa. Tệp cỡ thường vẫn đi qua extractors.ts với nội dung trong bộ nhớ; ở
// đây chỉ có thứ khác đi khi tệp nặng: đưa đường dẫn cho tiến trình đọc, và nói thật model đọc được phần nào.
import "server-only";
import { openAsBlob } from "node:fs";
import { open, readFile, stat } from "node:fs/promises";
import jschardet from "jschardet";
import sharp from "sharp";
import { type ContentBlock, FileError, FileTooHard, IMAGE_MAX_EDGE } from "../../shared/fileproc/types";
import { detectKind, sniffUtf16, utf16LooksText } from "./detect";
import { BadPdf, badPdf, convertLegacyOffice, decodeText, IMAGE_MAX_PIXELS, normLabel, pdfFallback, PDF_MAX_PAGES,
  pickExtractor, readHead, textBlocks } from "./extractors";
import { parseInWorker, withConvertSlot, withParseSlot } from "./sandbox";
import { audioPrecheck, transcribeAudio } from "./transcribe";

export type BigRead = { kind: string; blocks: ContentBlock[]; note?: string };
type Ctx = { name: string; uid?: string; signal?: AbortSignal };
const text = (t: string): ContentBlock[] => [{ type: "text", text: t }];

/** Loại tệp, xét từ đoạn đầu và (với zip) danh mục nằm ở cuối tệp. */
export async function bigKind(file: string, name: string): Promise<string> {
  const { size } = await stat(file), n = Math.min(size, 8 * 1048576), at = size - n;
  const head = await readHead(file);
  if (head.readUInt32LE(0) !== 0x04034b50) return detectKind(head, name);
  const fh = await open(file, "r");
  try {
    const { buffer } = await fh.read({ buffer: Buffer.alloc(n), position: at });
    return await detectKind(head, name, { buf: buffer, at });
  } finally { await fh.close(); }
}

/** Bảng mã của tệp chữ, dò từ đoạn đầu: bảng nào giải ra đúng thứ decodeText đọc được ở tệp cỡ thường. */
export function encodingOf(head: Buffer): string {
  if (head[0] === 0xff && head[1] === 0xfe) return "utf-16le";
  if (head[0] === 0xfe && head[1] === 0xff) return "utf-16be";
  const u16 = sniffUtf16(head);
  if (u16 && utf16LooksText(head, u16)) return u16;
  // Bỏ vài byte cuối: đoạn đầu có thể cắt ngang một ký tự nhiều byte.
  for (let cut = 0; cut < 4; cut++) {
    try { new TextDecoder("utf-8", { fatal: true }).decode(head.subarray(0, head.length - cut)); return "utf-8";
    } catch {
      // Cắt thêm một byte rồi thử lại; hết bốn lần thì không phải UTF-8.
    }
  }
  const seen = decodeText(head);
  for (const l of [normLabel(jschardet.detect(head.toString("binary")).encoding || ""), "windows-1258",
    "windows-1252"]) {
    try { if (l && new TextDecoder(l).decode(head).normalize("NFC") === seen.normalize("NFC")) return l; } catch {
      // Nhãn Node không biết: thử nhãn sau.
    }
  }
  return "utf-8";
}

/** Tệp nguyên vẹn nhưng không trích được nội dung vì quá nặng: giữ tệp, nói thật với model và người dùng. */
function unread(kind: string, name: string, why: string, seen = ""): BigRead {
  return {
    kind,
    blocks: text(`(Tệp "${name}": ${why} Synchro chưa đọc hết nội dung. Tệp gốc còn nguyên ở inputs/${name} khi chạy run_code: `
      + `mở bằng code, đọc từng phần. Nói rõ với người dùng phần nào đã đọc.)${seen ? `\n\n${seen}` : ""}`),
    note: `"${name}" quá lớn để đọc nội dung ngay. Tệp gốc vẫn được giữ, Synchro mở bằng code khi cần.`,
  };
}

async function bigPdf(file: string, { name, uid, signal }: Ctx): Promise<BigRead> {
  const kind = "application/pdf";
  try {
    const fb = await pdfFallback(file, uid, signal);
    const pages = Math.min(fb.images.length, PDF_MAX_PAGES);
    const say = `(Tệp PDF "${name}" có ${fb.total} trang, quá nặng để gửi nguyên tệp. Ở đây là phần chữ đọc được và ảnh của `
      + `${pages} trang đầu; hình ở các trang sau không có. Tệp gốc nằm ở inputs/${name} khi chạy run_code.)`;
    return {
      kind, blocks: [...text(say), ...textBlocks(fb)],
      note: `"${name}" quá nặng để gửi nguyên tệp: model đọc phần chữ và xem ảnh ${pages} trang đầu.`,
    };
  } catch (e) {
    if (e instanceof BadPdf) throw badPdf(name);
    if (e instanceof FileError) throw e;
    // Quá giờ, quá bộ nhớ, hay máy chủ thiếu Python: tệp không hỏng nên vẫn giữ.
    console.warn("[pdf] không đọc được tệp lớn:", (e as Error).message.slice(0, 200));
    return unread(kind, name, "PDF quá nặng để trích chữ trong thời gian cho phép.");
  }
}

async function bigOffice(kind: string, file: string, { name, uid, signal }: Ctx): Promise<BigRead> {
  try {
    return { kind, blocks: text(await parseInWorker(kind, file, name, uid, signal)) };
  } catch (e) {
    if (!(e instanceof FileTooHard)) throw e;
    if (kind !== "xlsx") return unread(kind, name, e.message);
    const seen = await parseInWorker("xlsxhead", file, name, uid, signal).catch((err) => {
      console.warn("[fileproc] không đọc được mục lục bảng tính:", (err as Error).message);
      return "";
    });
    return unread(kind, name, e.message, seen);
  }
}

export async function readBig(file: string, ctx: Ctx, known?: string): Promise<BigRead> {
  const { name, uid, signal } = ctx, kind = known ?? await bigKind(file, name);
  if (kind === "application/pdf") return bigPdf(file, ctx);
  if (kind === "audio") {
    audioPrecheck(uid);
    const job = async () => transcribeAudio(await openAsBlob(file), name, uid, signal);
    return { kind, blocks: text(await withConvertSlot(uid, job, { long: true, signal })) };
  }
  if (kind === "text" || kind === "csv") {
    const enc = encodingOf(await readHead(file)), { size } = await stat(file);
    const got = await parseInWorker(kind === "csv" ? "bigcsv" : "bigtext", file, name, uid, signal,
      [enc, String(size)]);
    return {
      kind, blocks: text(got),
      note: `"${name}" rất dài: model đọc phần đầu, mục lục và phần cuối, cần thêm thì mở bản gốc bằng code.`,
    };
  }
  if (kind === "legacy-office") {
    const conv = await withConvertSlot(uid, () => convertLegacyOffice(file, name), { signal });
    return { kind, blocks: text(await parseInWorker(conv.kind, conv.buf, name, uid, signal)) };
  }
  if (kind === "image/heic") {
    return { kind, blocks: await pickExtractor(kind, name).run(await readFile(file), { name, kind, uid, signal }) };
  }
  if (kind.startsWith("image/")) {
    // Thu nhỏ thẳng từ đĩa rồi đi tiếp như một ảnh nhỏ (nén, trần dung lượng gửi cho model).
    const small = await withParseSlot(uid, () => sharp(file, { limitInputPixels: IMAGE_MAX_PIXELS, failOn: "error" })
      .rotate().resize({ width: IMAGE_MAX_EDGE, height: IMAGE_MAX_EDGE, fit: "inside", withoutEnlargement: true }).png()
      .toBuffer(), signal, true).catch((e) => {
      if (e instanceof FileError) throw e;
      throw new FileError(`Ảnh "${name}" quá lớn hoặc bị hỏng nên không xử lý được (giới hạn ~40 triệu điểm ảnh).`);
    });
    return { kind, blocks: await pickExtractor("image/png", name).run(small,
      { name, kind: "image/png", uid, signal }) };
  }
  return bigOffice(kind, file, ctx);
}
