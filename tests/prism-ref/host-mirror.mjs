// Dựng bộ đệm "host mirror" mà replica của upstream đọc (workbench/server.cjs: /api/host-mirror/native.css,
// blueprint.json, fonts/ trong <upstream>/.antigravity/host-mirror/, thư mục bị .gitignore). Thiếu bộ đệm thì replica
// chỉ có CSS dự phòng và trông như chưa định kiểu, nên ảnh tham chiếu vô giá trị.
//
// Nguồn: bản Antigravity cài trên máy này, CHỈ ĐỌC. Giao diện của nó không nằm trong app.asar (vỏ Electron, không có
// CSS) mà nằm trong một tệp zip nhúng ở cuối Contents/Resources/bin/language_server, cùng bộ tệp index.html phục vụ:
// jetbox.css rồi compiled_tailwind.css (đúng thứ tự <link> của index.html, để thứ tự đè CSS như trên máy thật).
// - native.css = hai tệp đó nối theo thứ tự trên, không sửa byte nào.
// - blueprint.json: KHÔNG ghi. replica.js chỉ dùng parts.svgIcons với tên riêng của replica (appLogo, sidebarToggle…);
//   chủ nhà vẽ biểu tượng bằng mã React trong main.js, không có bảng tên tương ứng, nên ghép tay sẽ là bịa. Không có
//   tệp thì server.cjs trả bản dự phòng và replica dùng bộ SVG của chính upstream (FALLBACK_SVG).
// - fonts/: KHÔNG có gì để chép. Chủ nhà tải Google Sans / Inter từ fonts.googleapis.com lúc chạy (index.html chỉ có
//   preconnect), không đóng gói phông nào; máy này cũng không cài. Ảnh tham chiếu vì vậy dùng phông dự phòng của hệ
//   thống.
//
// Chạy: node tests/prism-ref/host-mirror.mjs [đường dẫn upstream] [đường dẫn Antigravity.app]
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { inflateRawSync } from "node:zlib";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const WORK = path.resolve(HERE, "../../../..");
const UP = process.argv[2] ?? path.join(WORK, "refs/obsidian-prism");
const APP = process.argv[3] ?? "/Applications/Antigravity.app";
const BIN = path.join(APP, "Contents/Resources/bin/language_server");
const OUT = path.join(UP, ".antigravity/host-mirror");
// Thứ tự <link rel="stylesheet"> trong index.html của chủ nhà (kiểm lại bên dưới, sai thì dừng).
const SHEETS = ["jetbox.css", "compiled_tailwind.css"];

/** Đọc mục lục zip (central directory) nằm ngay trước bản ghi EOCD đầu tiên đứng sau tên tệp neo. */
function readEmbeddedZip(buf, anchorName) {
  const anchor = buf.lastIndexOf(Buffer.from(anchorName));
  if (anchor < 0) throw new Error(`không thấy ${anchorName} trong ${BIN}`);
  const eocd = buf.indexOf(Buffer.from([0x50, 0x4b, 5, 6]), anchor);
  if (eocd < 0) throw new Error("không thấy bản ghi EOCD của zip nhúng");
  const count = buf.readUInt16LE(eocd + 10), cdSize = buf.readUInt32LE(eocd + 12), cdOff = buf.readUInt32LE(eocd + 16);
  const cdAbs = eocd - cdSize, start = cdAbs - cdOff;
  const entries = new Map();
  for (let i = 0, p = cdAbs; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("mục lục zip hỏng ở mục " + i);
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    const local = start + buf.readUInt32LE(p + 42);
    entries.set(buf.toString("utf8", p + 46, p + 46 + nl), { method, csize, usize, local });
    p += 46 + nl + xl + cl;
  }
  const read = (name) => {
    const e = entries.get(name);
    if (!e) throw new Error(`zip nhúng không có ${name}`);
    const data = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
    const raw = buf.subarray(data, data + e.csize);
    const out = e.method === 8 ? inflateRawSync(raw) : e.method === 0 ? Buffer.from(raw) : null;
    if (!out) throw new Error(`${name}: kiểu nén ${e.method} chưa hỗ trợ`);
    if (out.length !== e.usize) throw new Error(`${name}: giải nén ra ${out.length} byte, mục lục ghi ${e.usize}`);
    return out;
  };
  return { names: [...entries.keys()], read };
}

function readWhole(file) {
  // Đọc bằng fd chỉ đọc: tệp nhị phân ~200 MB, không bao giờ mở để ghi.
  const fd = openSync(file, "r");
  try {
    const buf = Buffer.alloc(statSync(file).size);
    readSync(fd, buf, 0, buf.length, 0);
    return buf;
  } finally {
    closeSync(fd);
  }
}

const sha = (b) => createHash("sha256").update(b).digest("hex");
const bin = readWhole(BIN);
const zip = readEmbeddedZip(bin, "compiled_tailwind.css");
const html = zip.read("index.html").toString("utf8");
const order = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="\/([^"]+)"/g)].map((m) => m[1]);
if (order.join(",") !== SHEETS.join(",")) throw new Error("index.html của chủ nhà đổi thứ tự CSS: " + order.join(","));
const parts = SHEETS.map((n) => ({ name: n, bytes: zip.read(n) }));
const native = Buffer.concat(parts.flatMap((p, i) => (i ? [Buffer.from("\n"), p.bytes] : [p.bytes])));
mkdirSync(OUT, { recursive: true });
writeFileSync(path.join(OUT, "native.css"), native);
const plist = readFileSync(path.join(APP, "Contents/Info.plist"), "utf8");
const version = plist.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/)?.[1] ?? "?";
const fonts = zip.names.filter((n) => /\.(woff2?|ttf|otf)$/i.test(n));
const report = {
  source: BIN, hostVersion: version, binarySha256: sha(bin),
  sheets: parts.map((p) => ({ name: p.name, bytes: p.bytes.length, sha256: sha(p.bytes) })),
  nativeCss: { bytes: native.length, sha256: sha(native) },
  blueprint: "không ghi (replica dùng FALLBACK_SVG của upstream)",
  fontsInBundle: fonts, fontsNote: fonts.length ? "" : "chủ nhà không đóng gói phông; tải từ Google Fonts lúc chạy",
};
// Báo cáo nằm ngoài host-mirror để server.cjs không phục vụ nó.
writeFileSync(path.join(UP, ".antigravity/host-mirror.source.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
