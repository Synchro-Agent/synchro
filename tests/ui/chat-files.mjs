// Tệp đính kèm đã gửi trên trang chat THẬT (tests/lib/homepage.mjs): mở và tải về sau khi tải lại trang, và hai tệp
// trùng tên ở hai đoạn chat không lẫn ảnh của nhau. Máy chủ do bài kiểm đóng vai.
// Chạy tay: node tests/ui/chat-files.mjs
import zlib from "node:zlib";
import { openHome } from "../lib/homepage.mjs";
import { sleep } from "../lib/wait.mjs";

let pass = 0,
  fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : (typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const H = await openHome({ name: "files" });
const { S } = H;
const poll = async (f, ms = 8000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(80)) if (await f()) return true;
  return false;
};
const run = async (n) => ((await poll(() => S.runs.length > n)) ? S.runs[n] : null);

/** Ảnh PNG một màu, cỡ w×w. */
function png(w, [r, g, b]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const x of buf) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(w, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [r, g, b]).flat())]);
  const raw = Buffer.concat(Array.from({ length: w }, () => row));
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const body = [chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))];
  const file = Buffer.concat([sig, ...body]);
  return `data:image/png;base64,${file.toString("base64")}`;
}
// Bấm tải về: ghi lại liên kết thay vì để trình duyệt tải thật.
const SPY = `window.__dl = []; HTMLAnchorElement.prototype.click = function () {
  window.__dl.push({ href: this.href, name: this.download }); };`;
const send = async (t, text) => {
  const n = S.runs.length;
  await t.send(text);
  const r = await run(n);
  r?.write("Đã xem");
  r?.done();
  await t.busy(false);
  return r;
};

const d = await H.device();
const t = await d.tab();
try {
  console.log("1. Tệp Word, PDF đã gửi: mở và tải về sau khi tải lại trang");
  await t.load();
  const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  await t.attach("hop-dong.docx", "PK nội dung word", DOCX);
  await t.until(`!document.querySelector(".ft-prog")`);
  await send(t, "Xem hợp đồng");
  await sleep(1200);
  await t.reload();
  await t.ev(SPY);
  ok(await t.click(`document.querySelector(".attach.sent .ft-card")`), "bấm thẻ tệp đã gửi");
  ok(await t.until(`!!document.querySelector(".modal.upl")`), "mở khung xem trước");
  const head = await t.ev(`document.querySelector(".modal.upl")?.innerText ?? ""`);
  await t.shot("xem-truoc-sau-tai-lai");
  ok(!/0 ký tự/.test(head), "không ghi 0 ký tự khi không có chữ", head);
  const dlBtn = `[...document.querySelectorAll(".modal.upl button")].find((b) => b.ariaLabel === "Tải về")`;
  ok(await t.click(dlBtn),
    "khung xem trước có nút Tải về", head);
  const dl = await t.ev("window.__dl");
  ok(/\/api\/files\/mine\?download=f1$/.test(dl[0]?.href ?? "") && dl[0]?.name === "hop-dong.docx",
    "tải đúng tệp gốc trên máy chủ", dl);
  const got = await t.ev(`fetch(${JSON.stringify("/api/files/mine?download=f1")}).then((r) => r.text())`);
  ok(got === "PK nội dung word", "máy chủ trả đúng nội dung", got);
  await t.key("Escape", 27);
  await t.ev(`document.querySelector(".attach.sent .ft").dispatchEvent(new MouseEvent("contextmenu",
    { bubbles: true, cancelable: true, clientX: 300, clientY: 300 })); 1`);
  ok(await t.until(`!!document.querySelector(".fm-menu")`, 3000), "chuột phải mở menu tệp");
  await t.click(`[...document.querySelectorAll(".fm-menu button")].find((b) => /Tải về/.test(b.textContent))`);
  const dl2 = await t.ev("window.__dl");
  ok(/download=f1$/.test(dl2[1]?.href ?? ""), "menu: Tải về lấy tệp trên máy chủ", dl2);

  console.log("2. Hai ảnh trùng tên ở hai đoạn chat");
  await t.load();
  await t.attach("image.png", png(6, [20, 90, 200]), "image/png");
  await t.until(`!document.querySelector(".ft-prog")`);
  await send(t, "Ảnh cây cầu");
  await sleep(1200);
  const one = await t.ev(`location.hash`);
  const fid1 = [...S.files.keys()].at(-1);
  await t.ev(`history.pushState(null, "", "/"); dispatchEvent(new PopStateEvent("popstate")); 1`);
  await t.until(`!document.querySelector(".attach.sent")`);
  await t.attach("image.png", png(3, [220, 30, 30]), "image/png");
  await t.until(`!document.querySelector(".ft-prog")`);
  await send(t, "Ảnh màu đỏ");
  const red = await t.ev(`document.querySelector(".attach.sent .ft-img img")?.src ?? ""`);
  await t.ev(`location.hash = ${JSON.stringify(one)}; 1`);
  ok(await t.sees("Ảnh cây cầu"), "về đoạn chat một");
  const src = await t.ev(`document.querySelector(".attach.sent .ft-img img")?.src ?? ""`);
  ok(src !== red && src.endsWith(`/api/files/thumb?id=${fid1}`), "thẻ ảnh vẫn là ảnh của đoạn chat này", { src, red });
  await t.click(`document.querySelector(".attach.sent .ft-card")`);
  const big = await t.until(`document.querySelector(".ft-lightbox img")?.src.endsWith("/api/files/thumb?id=${fid1}")`);
  ok(big, "mở ảnh lớn cũng đúng ảnh", await t.ev(`document.querySelector(".ft-lightbox img")?.src ?? ""`));
} catch (e) {
  ok(false, "không lỗi giữa chừng", String(e?.stack ?? e));
}
for (const r of S.runs) r.done();
if (H.errors.length) console.log("Lỗi script trên trang:", [...new Set(H.errors)].slice(0, 5));
ok(!H.errors.length, "trang không có lỗi script");
await d.close();
await H.close();
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
