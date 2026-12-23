// "Chỉ và sửa" trong lúc câu trả lời đang chạy, bằng khung artifact THẬT (ui/artifactui.tsx) đóng gói bằng webpack
// trong Chrome ẩn: nút chỉ vẫn thấy, bị khóa và nói vì sao; Alt+Click vẫn mở khung nhập kèm câu "Chờ trả lời xong rồi
// sửa"; chữ đã gõ không mất khi câu trả lời đổi artifact; đang chọn dở thì thôi chọn; trả lời xong thì sửa được.
// Chạy tay: node tests/ui/art-busy.mjs   SHOTS=<thư mục>: giữ ảnh.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 500));
};
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { ArtifactPanel } from "./ui/artifactui";
import { I18n, useLangReady } from "./ui/i18n";
import { AppCtx } from "./ui/store";
const app = { say() {}, confirm() {}, me: { id: "U1" } };
const art = (n) => ({ type: "html", ident: "quan", title: "Trang quán cà phê", complete: true,
  content: '<!doctype html><html><body style="margin:0"><h1 id="t" style="margin:0;height:200px">Tiêu đề ' + n
    + '</h1></body></html>' });
window.asked = [];
const Page = () => {
  const [busy, setBusy] = useState(false), [n, setN] = useState(1);
  Object.assign(window, { setBusy, setN });
  return useLangReady() ? <div className="main has-art" style={{ position: "fixed", inset: 0 }}>
    <ArtifactPanel versions={[art(n)]} index={0} setIndex={() => {}} ai={false} onClose={() => {}} busy={busy}
      onAsk={(x) => window.asked.push(x)} expanded={false} setExpanded={() => {}} say={() => {}} /></div> : null;
};
createRoot(document.getElementById("app")).render(<AppCtx.Provider value={app}><I18n /><Page /></AppCtx.Provider>);
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css"].map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");
const server = http.createServer((q, r) => {
  const { pathname } = new URL(q.url, "http://x");
  const file = pathname.startsWith("/b/") ? path.join(bundle.dir, path.basename(pathname))
    : /^\/fonts\/[\w.-]+$/.test(pathname) ? path.join("public", pathname) : null;
  if (file && fs.existsSync(file)) {
    r.writeHead(200, { "content-type": file.endsWith(".js") ? "text/javascript" : "font/woff2" });
    return r.end(fs.readFileSync(file));
  }
  if (pathname.startsWith("/api/")) {
    r.writeHead(200, { "content-type": "application/json" });
    return r.end("{}");
  }
  r.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  r.end(`<!doctype html><html lang="vi" data-theme="light"><head><meta name="viewport" content="width=device-width">
<style>${CSS}</style></head><body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const B = `http://127.0.0.1:${server.address().port}`;
const t = await openChrome({ port: Number(process.env.CDP_PORT ?? 9700 + (process.pid % 90)),
  name: `artbusy-${process.pid}`, shots: process.env.SHOTS });
// Tên của nút đổi theo ngôn ngữ; trong nhóm này chỉ nút chỉ có trạng thái bật / tắt.
const BTN = `document.querySelector(".art-acts .icon-btn[aria-pressed]")`;
const now = () => t.ev(`(() => { const b = ${BTN}; return b && { off: b.disabled, tip: b.dataset.tip,
  on: b.getAttribute("aria-pressed") }; })()`);
const form = () => t.ev(`(() => { const f = document.querySelector("form.pe-bar"); return f && {
  text: f.querySelector("input").value, off: f.querySelector(".btn.dark").disabled,
  wait: f.querySelector("[role=status]")?.textContent ?? "",
  fits: f.getBoundingClientRect().right <= innerWidth && f.getBoundingClientRect().bottom <= innerHeight }; })()`);
// Bấm vào tiêu đề của trang trong khung xem trước; mods 1 = giữ Alt.
const clickPage = async (mods) => {
  const [x, y] = await t.ev(`(() => { const b = document.querySelector("iframe.art-frame, .art-frame iframe")
    .getBoundingClientRect(); return [b.x + 60, b.y + 40]; })()`);
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
    await t.P("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, modifiers: mods });
};
// Kèm chữ xuống dòng thì Chrome mới gửi biểu mẫu như khi người dùng bấm Enter.
const enter = async () => {
  const k = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
  await t.P("Input.dispatchKeyEvent", { type: "keyDown", text: "\r", ...k });
  await t.P("Input.dispatchKeyEvent", { type: "keyUp", ...k });
  await sleep(200);
};
try {
  for (const [lang, w, theme] of [["vi", 1440, "light"], ["en", 390, "dark"]]) {
    const what = `${w}px ${lang}`, WAIT = lang === "vi" ? "Chờ trả lời xong rồi sửa" : "Edit once the reply finishes";
    await t.size(w, 844);
    if (lang === "vi") await t.P("Page.navigate", { url: B });
    await sleep(300);
    await t.ev(`localStorage.setItem("p:uilang", JSON.stringify("${lang}")); 1`);
    await t.P("Page.navigate", { url: `${B}/?${lang}` });
    if (!(await t.until(`!!${BTN}`, 15000))) throw new Error("không dựng được: " + t.logs.join(" | "));
    await t.theme(theme);
    await sleep(1500);
    let p = await now();
    ok(p && !p.off && p.on === "false", `${what}: rảnh thì nút chỉ dùng được`, p);
    await t.ev(`${BTN}.click()`);
    await t.until(`!!document.querySelector(".pe-hint")`, 3000);
    await t.ev("setBusy(true)");
    await sleep(200);
    p = await now();
    ok(p?.off && p.on === "false" && p.tip === WAIT, `${what}: đang trả lời: nút còn đó, bị khóa, nói vì sao`, p);
    ok(!(await t.ev(`!!document.querySelector(".pe-hint")`)), `${what}: đang chọn dở thì thôi chọn`);
    await clickPage(1);
    const open = await t.until(`!!document.querySelector("form.pe-bar")`, 4000);
    ok(open, `${what}: Alt+Click vẫn mở khung nhập`);
    await t.type("cho chữ to hơn");
    let f = await form();
    ok(f?.wait === WAIT && f.off && f.fits, `${what}: khung nhập nói phải chờ`, f);
    await t.shot(`art-busy-${w}-${lang}`);
    await enter();
    ok(!(await t.ev("asked.length")), `${what}: Enter lúc này không gửi gì`);
    await t.ev("setN(2)");
    await sleep(1200);
    await t.ev("setBusy(false)");
    await sleep(200);
    await clickPage(1);
    await t.until(`!!document.querySelector("form.pe-bar")`, 4000);
    f = await form();
    ok(f?.text === "cho chữ to hơn" && !f.wait && !f.off, `${what}: artifact đổi, chỉ lại thì chữ đã gõ còn nguyên`, f);
    await enter();
    const asked = await t.ev("asked");
    ok(asked.length === 1 && asked[0].includes("cho chữ to hơn") && asked[0].includes("Tiêu đề 2"),
      `${what}: trả lời xong thì gửi được, đúng bản mới`, asked);
    await clickPage(1);
    await t.until(`!!document.querySelector("form.pe-bar")`, 4000);
    ok((await form())?.text === "", `${what}: lần chỉ sau bắt đầu trống`);
  }
  ok(!t.logs.length, "không lỗi JavaScript", t.logs);
} catch (e) {
  fail++;
  console.log("  ✗", e.message);
} finally {
  t.close();
  server.close();
  bundle.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
