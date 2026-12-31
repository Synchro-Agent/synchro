// Tệp mẫu đúng 100 MB cho các bài thử tải lên: PDF nhiều trang có ảnh nặng, CSV, ZIP, MP4. Ghi dần xuống đĩa nên bài
// thử không tốn bộ nhớ; nội dung cố định theo tên nên mã băm so được.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

export const BIG = 100 * 1024 * 1024;
const noise = (seed, n) => crypto.createCipheriv("aes-128-ctr", crypto.createHash("md5").update(seed).digest(),
  Buffer.alloc(16)).update(Buffer.alloc(n));
const writer = (file) => {
  const fd = fs.openSync(file, "w");
  let at = 0;
  return { at: () => at, add: (b) => { const x = Buffer.isBuffer(b) ? b : Buffer.from(b, "latin1"); fs.writeSync(fd, x);
  at += x.length; },
    end: () => fs.closeSync(fd) };
};

/** PDF có chữ thật ở mọi trang và một ảnh nặng không nén mỗi trang, đệm cho đúng 100 MB. */
export function bigPdf(file, pages = 40) {
  const w = writer(file), pos = [], px = 900, imgH = Math.floor((BIG - 200_000) / pages / (px * 3));
  const obj = (n, head, data) => {
    pos[n] = w.at(); w.add(`${n} 0 obj\n${head}\n`);
    if (data) { w.add("stream\n"); w.add(data); w.add("\nendstream\n"); }
    w.add("endobj\n");
  };
  w.add("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n");
  const id = (i, k) => 4 + i * 3 + k;
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, i) => `${id(i, 0)} 0 R`).join(" ")}] >>`);
  obj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  for (let i = 0; i < pages; i++) {
    const text = `q 400 0 0 300 100 100 cm /I Do Q BT /F 14 Tf 72 720 Td (Page ${i + 1} of the survey: total for region ${i + 1} is ${(i + 1) * 1111}.) Tj ET`;
    obj(id(i, 0), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${id(i, 1)} 0 R /Resources << /Font << /F 3 0 R >> /XObject << /I ${id(i, 2)} 0 R >> >> >>`);
    obj(id(i, 1), `<< /Length ${text.length} >>`, text);
    obj(id(i, 2), `<< /Type /XObject /Subtype /Image /Width ${px} /Height ${imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${px * imgH * 3} >>`,
      noise(`pdf${i}`, px * imgH * 3));
  }
  const n = 4 + pages * 3, tail = (x) => `xref\n0 ${n}\n0000000000 65535 f \n${pos.slice(1).map((a) => `${String(a).padStart(10, "0")} 00000 n \n`).join("")}`
    + `trailer\n<< /Size ${n} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  // Chú thích dài đẩy tệp tới đúng cỡ; số chữ số của vị trí bảng xref không đổi (đều 9 chữ số).
  w.add(`%${" ".repeat(BIG - w.at() - 2 - tail(BIG).length)}\n`);
  w.add(tail(w.at())); w.end();
}
export function bigCsv(file) {
  const w = writer(file);
  w.add(Buffer.from("Mã đơn,Tỉnh,Số tiền\n"));
  let i = 0, sum = 0;
  while (w.at() < BIG - 200_000) {
    let s = "";
    for (let k = 0; k < 4000; k++) { i++; sum += i % 1000; s += `D${String(i).padStart(9, "0")},Huế,${i % 1000}\n`; }
    w.add(Buffer.from(s));
  }
  w.add(Buffer.from(`"${"x".repeat(BIG - w.at() - 7)}",a,0\n`)); w.end();
  return { rows: i + 1, sum };
}
/** ZIP với các tệp lưu không nén: vài tệp chữ và một tệp nhị phân nặng. */
export function bigZip(file) {
  const w = writer(file), dir = [];
  const add = (name, data) => {
    const crc = zlib.crc32(data), at = w.at(), h = Buffer.alloc(30), n = Buffer.from(name);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18);
    h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
    w.add(h); w.add(n); w.add(data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); h.copy(c, 16, 14, 26);
    c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    dir.push(Buffer.concat([c, n]));
  };
  add("README.md", Buffer.from("# Gói dữ liệu\nMật khẩu kho: hoa-sen-42\n"));
  add("src/main.py", Buffer.from("print('xin chao')\n"));
  const rest = 22 + dir.reduce((n, d) => n + d.length, 0) + 30 + 46 + 2 * "data/raw.bin".length;
  add("data/raw.bin", noise("zip", BIG - w.at() - rest));
  const at = w.at(), cd = Buffer.concat(dir), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(3, 8); e.writeUInt16LE(3, 10); e.writeUInt32LE(cd.length, 12);
  e.writeUInt32LE(at, 16);
  w.add(cd); w.add(e); w.end();
}
export function bigMp4(file) {
  const w = writer(file), head = Buffer.from("0000001c667479706d703432000000006d70343269736f6d61766331", "hex");
  w.add(head);
  const m = Buffer.alloc(8); m.writeUInt32BE(BIG - head.length); m.write("mdat", 4); w.add(m);
  for (let i = 0; w.at() < BIG; i++) w.add(noise(`v${i}`, Math.min(4 * 1048576, BIG - w.at())));
  w.end();
}
export function sha1File(file) {
  const h = crypto.createHash("sha1"), fd = fs.openSync(file), b = Buffer.alloc(1048576);
  for (let n; (n = fs.readSync(fd, b)) > 0;) h.update(b.subarray(0, n));
  fs.closeSync(fd);
  return h.digest("hex");
}
/** Bốn tệp mẫu trong dir. */
export function makeBig(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const f = (n) => path.join(dir, n), csv = bigCsv(f("don-hang.csv"));
  bigPdf(f("khao-sat.pdf")); bigZip(f("goi.zip")); bigMp4(f("phim.mp4"));
  return { csv, pdf: f("khao-sat.pdf"), csvFile: f("don-hang.csv"), zip: f("goi.zip"), mp4: f("phim.mp4") };
}
