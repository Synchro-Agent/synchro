// Tệp mang đuôi ảnh mà nội dung không phải ảnh: từ chối kèm lý do (từng nhận 200 rồi hiện một tấm hình vỡ), kể cả khi
// đúng nội dung đó đã được đọc trước dưới tên khác. Ảnh thật và đường chép nguyên tệp (raw) không đổi. Không cần máy chủ.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { loadTs } from "../lib/ts.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 400));
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-imgname-"));
process.env.DATA_DIR = path.join(tmp, "data");
process.env.DATA_KEY = "img-key";
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const { fileproc: FP, authstore: AS, "i18n-dict": D } = await loadTs(["fileproc", "authstore", "i18n-dict"]);
const uid = AS.createUser({ email: "a@img.test", name: "A", verified: true }).id;
const CACHE = path.join(process.cwd(), ".cache", "files"), made = new Set();
const send = async (buf, name, o) => {
  made.add(createHash("sha1").update(buf).digest("hex"));
  try { return await FP.processFile(buf, name, uid, o); } catch (e) { return { err: e.message, kindOf: e.constructor.name }; }
};
try {
  const text = Buffer.from(`Chỉ là chữ ${process.pid}-${Date.now()}`);
  const bad = await send(text, "x.png");
  ok(/không phải ảnh/.test(bad.err ?? "") && bad.kindOf === "FileError", "chữ mang tên x.png: từ chối, nói lý do", bad);
  ok(D.RULES_EN.some(([re]) => re.test(bad.err)), "lý do có bản tiếng Anh", bad.err);
  ok((await send(text, "x.txt")).kind === "text", "cùng nội dung tên x.txt: nhận");
  ok(/không phải ảnh/.test((await send(text, "y.jpg")).err ?? ""), "đã đọc dưới tên khác rồi vẫn từ chối tên y.jpg");
  ok(/không phải ảnh/.test((await send(Buffer.from([0, 1, 2, 3, 0, 9, 9]), "z.webp")).err ?? ""),
    "tệp nhị phân lạ: cùng một lý do");
  ok(!(await send(text, "x.png", { raw: true })).err, "chép nguyên tệp vào workspace: vẫn nhận");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64");
  const good = await send(png, "that.jpg");
  ok(good.kind === "image/png", "ảnh PNG đặt nhầm đuôi .jpg: vẫn là ảnh, nhận", good);
} finally {
  for (const id of made) for (const e of [".bin", ".json"]) fs.rmSync(path.join(CACHE, id + e), { force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exitCode = fail ? 1 : 0;
