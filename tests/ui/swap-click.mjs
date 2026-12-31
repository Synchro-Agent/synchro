// Bấm trong lúc trang đang chuyển cảnh, không cần máy chủ: ui/motion.ts THẬT đóng gói bằng webpack trong Chrome ẩn.
// Chrome dồn cú bấm về <html> khi đang chuyển cảnh; trang phải trao lại cú bấm cho đúng chỗ, kể cả khi nhấn lúc đang
// chuyển mà nhả lúc đã xong (từng mất: bấm ô soạn tin của dự án vừa tạo rồi gõ thì chữ không vào đâu cả).
// Chạy tay: node tests/ui/swap-click.mjs
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 400));
};
const bundle = await bundleUi(`
import { installMotion } from "./ui/motion";
import { motionHook } from "./ui/motionhook";
installMotion();
window.hits = { a: 0, b: 0 };
for (const k of ["a", "b"]) document.getElementById(k).addEventListener("click", () => { window.hits[k]++; });
document.getElementById("go").addEventListener("click", () => {
  motionHook.swap("space", () => { document.getElementById("box").hidden = false; motionHook.ready?.(); });
});
window.busy = () => document.documentElement.dataset.vt === "space";
window.ready = true;
`);
const HTML = `<!doctype html><html><head><style>
body{margin:0;height:100vh}#go,#a,#b,#box{position:absolute;left:20px;width:200px;height:40px}
#go{top:20px}#a{top:80px}#b{top:140px}#box{top:200px}
::view-transition-group(*),::view-transition-old(*),::view-transition-new(*){animation-duration:2.5s}
</style></head><body><main><button id="go">Đi</button><button id="a">A</button><button id="b">B</button>
<textarea id="box" hidden></textarea></main><script src="/b/main.js"></script></body></html>`;
const server = http.createServer((q, r) => {
  const f = q.url.startsWith("/b/") && path.join(bundle.dir, path.basename(q.url));
  r.writeHead(200, { "content-type": f ? "text/javascript" : "text/html; charset=utf-8" });
  r.end(f ? fs.readFileSync(f) : HTML);
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const t = await openChrome({ port: Number(process.env.CDP_PORT ?? 9700 + (process.pid % 90)), name: `swapclick-${process.pid}` });
const mouse = (type, y, x = 100) => t.P("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
const Y = { go: 40, a: 100, b: 160, box: 220 };
/** Mở trang, bấm nút đổi trang, chờ tới giữa cảnh chuyển. */
const swapping = async () => {
  await t.P("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/?${Math.random()}` });
  await t.until("window.ready === true", 15000);
  // Trang chưa vẽ khung hình đầu thì trình duyệt bỏ cảnh chuyển.
  await t.ev("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 300))))");
  await mouse("mousePressed", Y.go); await mouse("mouseReleased", Y.go);
  if (!(await t.until("busy()", 5000))) throw new Error("không có cảnh chuyển");
  await sleep(150);
  return t.ev("busy()");
};
const settled = () => t.until("!busy()", 5000);
const hits = () => t.ev("window.hits");
try {
  console.log("1. Nhấn và nhả trong lúc chuyển cảnh");
  ok(await swapping(), "đang chuyển cảnh");
  await mouse("mousePressed", Y.a); await mouse("mouseReleased", Y.a);
  await settled(); await sleep(200);
  ok((await hits()).a === 1, "nút nhận đúng một cú bấm", await hits());
  console.log("2. Nhấn lúc đang chuyển, nhả lúc đã xong");
  ok(await swapping(), "đang chuyển cảnh");
  await mouse("mousePressed", Y.box); await settled(); await mouse("mouseReleased", Y.box);
  await sleep(100); await t.type("Xin chào");
  ok(await t.ev(`document.getElementById("box").value`) === "Xin chào", "ô chữ nhận tiêu điểm và chữ gõ",
    await t.ev("document.activeElement.tagName"));
  await swapping();
  await mouse("mousePressed", Y.a); await settled(); await mouse("mouseReleased", Y.a);
  await sleep(100);
  ok((await hits()).a === 1, "nút nhận đúng một cú bấm", await hits());
  console.log("3. Không bấm thay người dùng");
  await swapping();
  await mouse("mousePressed", Y.a); await settled(); await mouse("mouseMoved", Y.b); await mouse("mouseReleased", Y.b);
  await sleep(100);
  ok((await hits()).a + (await hits()).b === 0, "nhấn ở A rồi kéo sang B: không nút nào chạy", await hits());
  await mouse("mousePressed", Y.b); await mouse("mouseReleased", Y.b);
  await sleep(100);
  ok((await hits()).b === 1, "bấm thường sau đó: đúng một lần", await hits());
  ok(!t.logs.length, "không lỗi JavaScript", t.logs);
} catch (e) { ok(false, "bước bị ngắt: " + e.message); }
t.close(); server.close(); bundle.remove();
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
