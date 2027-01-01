// Đọc một tệp chữ hay CSV rất lớn mà không giữ nó trong bộ nhớ: phần đầu nguyên văn, mục lục theo số dòng, phần cuối,
// và thống kê cột của cả bảng. Model đọc chừng đó để biết tệp có gì; phần còn lại thì mở bản gốc bằng code.
const HEAD = 60_000, TAIL = 2_000, LINE = 160, SAMPLES = 100, HEADINGS = 300;
/** Một dòng dài hơn mức này (JSON một dòng) chỉ giữ phần đầu, không gom cả dòng vào bộ nhớ. */
const LINE_MAX = 1_000_000;
const COLS = 200;
const HEADING = /^(?:#{1,4}\s+\S|(?:chương|phần|mục|chapter|part|section)\s+[\divxlc]+\b)/i;

/** Tách một dòng CSV; null khi còn dấu nháy chưa đóng (ô có xuống dòng). */
export function splitCsv(line, sep) {
  if (!line.includes('"')) return line.split(sep);
  const out = [];
  let i = 0;
  for (;;) {
    if (line[i] === '"') {
      let v = "";
      for (;;) {
        const q = line.indexOf('"', i + 1);
        if (q < 0) return null;
        v += line.slice(i + 1, q);
        i = q + 1;
        if (line[i] !== '"') break;
        v += '"';
      }
      const next = line.indexOf(sep, i);
      out.push(v);
      if (next < 0) return out;
      i = next + 1;
    } else {
      const next = line.indexOf(sep, i);
      out.push(next < 0 ? line.slice(i) : line.slice(i, next));
      if (next < 0) return out;
      i = next + 1;
    }
  }
}
export const sepOf = (line) => [",", ";", "\t", "|"].map((s) => [s, line.split(s).length]).sort((a, b) =>
  b[1] - a[1])[0][0];
const num = (n) => n.toLocaleString("vi-VN");

/**
 * src: luồng byte; enc: bảng mã (phía gọi đã dò từ phần đầu tệp); size: cỡ tệp, để chia đều các điểm lấy mẫu;
 * toNum: cách nhận một ô là số (dùng chung với CSV cỡ thường).
 */
export async function bigText(src, { csv, enc, size, name, toNum }) {
  const dec = new TextDecoder(enc), clean = (s) => (enc === "windows-1258" ? s.normalize("NFC") : s);
  let head = "", tail = "", rest = "", long = false, open = "", bytes = 0, lines = 0, due = 0, rows = 0, sep = ",";
  const samples = [], headings = [], cols = [];
  let names = null;
  const short = (s) => (s.length > LINE ? `${s.slice(0, LINE)}…` : s);
  const cells = (line) => {
    // Ô có xuống dòng: nối với dòng sau. Dấu nháy lạc không được nuốt cả tệp: quá dài thì coi là dòng thường.
    const whole = open ? `${open}\n${line}` : line;
    const c = splitCsv(whole, sep);
    if (!c && whole.length < 20_000) { open = whole; return null; }
    open = "";
    return c ?? line.split(sep);
  };
  const take = (raw) => {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    lines++;
    if (bytes >= due && line.trim()) { samples.push([lines, short(line)]); due += size / SAMPLES; }
    if (!csv && headings.length < HEADINGS && line.length < 200 &&
      HEADING.test(line)) headings.push([lines, line.trim()]);
    if (!csv || !line) return;
    if (!names) sep = sepOf(line);
    const c = cells(line);
    if (!c) return;
    if (!names) { names = c.slice(0, COLS).map((x) => x.trim()); return; }
    rows++;
    for (let i = 0; i < c.length && i < COLS; i++) {
      const v = c[i].trim(), s = (cols[i] ??= { full: 0, n: 0, sum: 0, min: Infinity, max: -Infinity });
      if (!v) continue;
      s.full++;
      const x = toNum(v);
      if (Number.isNaN(x)) continue;
      s.n++; s.sum += x;
      if (x < s.min) s.min = x;
      if (x > s.max) s.max = x;
    }
  };
  const feed = (t) => {
    if (head.length < HEAD) head += t.slice(0, HEAD - head.length);
    tail = (tail + t).slice(-TAIL);
    let from = 0;
    for (;;) {
      const at = t.indexOf("\n", from);
      if (at < 0) break;
      take(long ? rest : rest + t.slice(from, at));
      rest = ""; long = false; from = at + 1;
    }
    if (!long) rest += t.slice(from);
    if (rest.length > LINE_MAX) { rest = rest.slice(0, 2_000); long = true; }
  };
  for await (const c of src) { bytes += c.length; feed(clean(dec.decode(c, { stream: true }))); }
  const last = clean(dec.decode());
  if (last) feed(last);
  if (rest) take(rest);
  const cut = head.lastIndexOf("\n"), top = head.length >= HEAD && cut > HEAD / 2 ? head.slice(0, cut) : head;
  const out = [`(Tệp "${name}" dài ${num(+(size / 1048576).toFixed(1))} MB, ${num(lines)} dòng. Dưới đây chỉ có phần đầu, `
    + `${csv ? "các dòng mẫu, thống kê cột của cả bảng" : "mục lục"} và phần cuối, không phải toàn bộ. Muốn đọc đoạn khác, `
    + `tìm hay tính trên cả tệp thì dùng run_code mở inputs/${name}, đọc từng phần. Trả lời dựa trên phần này thì nói rõ `
    + "với người dùng.)", `--- Phần đầu (${num(top.split("\n").length)} dòng) ---\n${top}`];
  if (csv && names) {
    const stats = cols.flatMap((s, i) => (s && s.n > s.full / 2
      ? [`- ${names[i] || `cột ${i + 1}`}: min=${s.min}, max=${s.max}, trung bình=${+(s.sum / s.n).toFixed(2)}, `
        + `tổng=${+s.sum.toFixed(2)}, ${num(s.n)} ô số`] : []));
    out.push(`--- Cả bảng: ${num(rows)} dòng dữ liệu, ${names.length} cột ---\nCột: ${names.join(" | ").slice(0, 4_000)}`
      + (stats.length ? `\nThống kê cột số (toàn bộ dữ liệu, tính cả hàng tổng nếu có):\n${stats.join("\n")}` : ""));
  }
  const toc = headings.length >= 5 ? headings : samples;
  if (lines > 200) {
    out.push(`--- ${headings.length >= 5 ? "Mục lục" : "Dòng mẫu, trải đều cả tệp"} (số dòng: nội dung) ---\n`
      + toc.map(([n, s]) => `${n}: ${s}`).join("\n"));
  }
  if (size > HEAD * 2) out.push(`--- Phần cuối ---\n${tail}`);
  return out.join("\n\n");
}
