// Tệp RTF đính kèm: model nhận chữ đọc được (chuyển bằng LibreOffice như Office cũ), không phải mã RTF thô
// ({\rtf1\ansi…, chữ Việt thành 硓?). Máy chủ không có LibreOffice thì báo lưu lại thành .docx. Tệp RTF đã đọc
// sai từ trước (lưu theo nội dung tệp) được đọc lại. Không cần máy chủ web; LibreOffice giả bằng tệp shell.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { loadTs } from "../lib/ts.mjs";

let pass = 0,
  fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-rtf-"));
process.env.DATA_DIR = path.join(tmp, "data");
process.env.DATA_KEY = "rtf-key";
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
delete process.env.SYNCHRO_SOFFICE_BIN;
const { fileproc: FP, authstore: AS, "i18n-dict": D } = await loadTs(["fileproc", "authstore", "i18n-dict"]);
// Cùng thứ tự tra của tr(): câu nguyên văn trước, rồi các luật.
const en = (t) => {
  if (Object.prototype.hasOwnProperty.call(D.VI2EN, t)) return D.VI2EN[t];
  for (const [re, f] of D.RULES_EN) {
    const m = t.match(re);
    if (m) return f(m);
  }
  return t;
};
const uid = AS.createUser({ email: "a@rtf.test", name: "A", verified: true }).id;
const CACHE = path.join(process.cwd(), ".cache", "files");
const made = [];
const errOf = async (p) => {
  try {
    await p;
    return null;
  } catch (e) {
    return e;
  }
};
const textOf = (rec) => rec.blocks.map((b) => b.text ?? b.fallbackText ?? "").join("\n");

// Mỗi lần chạy một nội dung riêng: kết quả đọc lưu theo nội dung tệp, lần chạy trước không được che lần này.
const stamp = `${process.pid}-${Date.now()}`;
const rtf = (s) => Buffer.from(`{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}\\f0 ${s} Xin ch\\u224?o ${stamp}\\par}`);
const idOf = (b) => createHash("sha1").update(b).digest("hex");

// LibreOffice giả: nhận in.rtf, ghi in.docx có chữ đánh dấu.
const JSZip = createRequire(path.join(process.cwd(), "package.json"))("jszip");
const W = "http://schemas.openxmlformats.org";
const zip = new JSZip();
zip.file(
  "[Content_Types].xml",
  `<?xml version="1.0"?><Types xmlns="${W}/package/2006/content-types">` +
    `<Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ` +
    `ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
);
zip.file(
  "_rels/.rels",
  `<?xml version="1.0"?><Relationships xmlns="${W}/package/2006/relationships">` +
    `<Relationship Id="r1" Type="${W}/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
    "</Relationships>",
);
zip.file(
  "word/document.xml",
  `<?xml version="1.0"?><w:document xmlns:w="${W}/wordprocessingml/2006/main">` +
    "<w:body><w:p><w:r><w:t>DAUHIEU_RTF Xin chào</w:t></w:r></w:p></w:body></w:document>",
);
const docx = path.join(tmp, "converted.docx");
fs.writeFileSync(docx, await zip.generateAsync({ type: "nodebuffer" }));
const calls = path.join(tmp, "calls.log");
const soffice = path.join(tmp, "soffice");
fs.writeFileSync(
  soffice,
  [
    "#!/bin/sh",
    `echo "$@" >> "${calls}"`,
    `if [ "$2" = "--version" ]; then echo "LibreOffice 7.6.4.1"; exit 0; fi`,
    `out=""; prev=""; for a; do [ "$prev" = "--outdir" ] && out="$a"; prev="$a"; last="$a"; done`,
    `case "$last" in *.rtf) cp "${docx}" "$out/in.docx" ;; *) exit 3 ;; esac`,
  ].join("\n"),
);
fs.chmodSync(soffice, 0o755);

try {
  console.log("1. Máy chủ không có LibreOffice");
  const a = rtf("mot");
  const e = await errOf(FP.processFile(a, "ghi-chu.rtf", uid));
  ok(/RTF/.test(e?.message ?? "") && /\.docx/.test(e?.message ?? ""), "báo lưu lại thành .docx, không gửi mã RTF thô",
    e?.message ?? "không lỗi");
  ok(/^"ghi-chu\.rtf" is an RTF file\b/.test(en(e?.message ?? "")), "lời báo có bản tiếng Anh", en(e?.message ?? ""));

  console.log("2. Có LibreOffice: chuyển rồi đọc như .docx");
  process.env.SYNCHRO_SOFFICE_BIN = soffice;
  const b = rtf("hai");
  const rec = await FP.processFile(b, "ghi-chu.rtf", uid);
  made.push(rec.id);
  ok(textOf(rec).includes("DAUHIEU_RTF Xin chào") && !textOf(rec).includes("\\rtf"), "model nhận chữ đọc được",
    textOf(rec).slice(0, 200));
  const last = fs.readFileSync(calls, "utf8").trim().split("\n").pop();
  ok(/--convert-to docx --outdir \S+ \S+in\.rtf$/.test(last), "gọi LibreOffice với đúng đuôi .rtf", last);

  console.log("3. Tệp RTF đã đọc thành mã thô từ trước được đọc lại");
  const c = rtf("ba");
  const id = idOf(c);
  made.push(id);
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(path.join(CACHE, id + ".bin"), c);
  const old = { id, name: "cu.rtf", kind: "text", tokens: 10, large: false };
  old.blocks = [{ type: "text", text: String(c) }];
  fs.writeFileSync(path.join(CACHE, id + ".json"), JSON.stringify(old));
  const again = await FP.processFile(c, "cu.rtf", uid);
  ok(textOf(again).includes("DAUHIEU_RTF") && !textOf(again).includes("\\rtf"), "đọc lại bằng LibreOffice",
    textOf(again).slice(0, 200));
  // Tin cũ gửi lại tệp theo mã (lịch sử đoạn chat): cũng đọc lại, không đưa mã thô cho model.
  const old2 = { ...old, id: rec.id, name: "ghi-chu.rtf", blocks: [{ type: "text", text: String(b) }] };
  fs.writeFileSync(path.join(CACHE, rec.id + ".json"), JSON.stringify(old2));
  const ctx = (await FP.buildContext([rec.id], { [rec.id]: "ghi-chu.rtf" }, "", uid)).map((x) => x.text).join("\n");
  ok(ctx.includes("DAUHIEU_RTF") && !ctx.includes("\\rtf"), "tệp gửi lại theo mã trong lịch sử", ctx.slice(0, 200));
} catch (e) {
  ok(false, "không lỗi giữa chừng", String(e?.stack ?? e));
}
for (const id of made) for (const x of [".bin", ".json"]) fs.rmSync(path.join(CACHE, id + x), { force: true });
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
