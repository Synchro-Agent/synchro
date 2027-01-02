// Xuất CSV từ lưới Dữ liệu. Chữ bắt đầu bằng = + - @ (hay tab, xuống dòng) được Excel, Sheets hiểu là công thức: dữ
// liệu người lạ nhập vào bảng có thể chạy lệnh trên máy người mở tệp, nên thêm dấu ' ở trước.
import { DATA_LIMITS, type Cell, type DataPage } from "./types";

export function csvCell(v: Cell): string {
  if (v === null) return "";
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  const raw = typeof v === "string" ? v : "blob" in v ? `[${v.blob} byte]` : v.text;
  const s = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const csvRow = (r: Cell[]) => `${r.map(csvCell).join(",")}\r\n`;
/** Cả bảng hay kết quả một câu lệnh thành CSV, đọc từng trang, tới 10.000 dòng hoặc 5 MB. */
export async function buildCsv(page: (offset: number, limit: number) => Promise<DataPage>) {
  let text = "\ufeff", rows = 0, cut = false;
  for (let more = true; more;) {
    const limit = Math.min(2000, DATA_LIMITS.csvRows - rows);
    if (limit <= 0) { cut = true; break; }
    const p = await page(rows, limit);
    if (!rows) text += csvRow(p.columns.map((c) => c.name));
    for (const r of p.rows) {
      text += csvRow(r);
      rows++;
      if (text.length > DATA_LIMITS.csvBytes) { cut = true; break; }
    }
    more = p.more && !cut && p.rows.length > 0;
  }
  return { text, rows, cut };
}
/** Ô thành chữ để chép: không đổi gì, vì dán vào chỗ khác cần đúng giá trị. */
export const cellText = (v: Cell): string => (v === null ? "" : typeof v === "object"
  ? ("blob" in v ? `[${v.blob} byte]` : v.text) : String(v));
/** Nhiều ô dán vào bảng tính: cách nhau bằng tab, xuống dòng trong ô thành dấu cách. */
export const tsv = (rows: Cell[][]) =>
  rows.map((r) => r.map((v) => cellText(v).replace(/[\t\r\n]+/g, " ")).join("\t")).join("\n");
