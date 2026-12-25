// Dòng trạng thái cạnh vòng chờ (ui/worklog.tsx WorkStatus) với các giai đoạn chờ của lượt (shared/stage.ts): đủ chữ hai
// ngôn ngữ, không tràn màn hẹp, số token của hãng đổi mà vòng chờ và dòng chữ không vẽ lại từ đầu. Thành phần thật đóng
// gói bằng webpack trong Chrome ẩn. Chạy tay: node tests/ui/wait-status.mjs   SHOTS=<thư mục>: giữ ảnh.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 700));
};
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { WorkStatus } from "./ui/worklog";
import { stageText } from "./shared/stage";
import { useLangReady } from "./ui/i18n";
const Page = () => {
  const [n, setN] = useState(1234);
  window.setN = setN;
  const st = [{ p: "prep" }, { p: "start", who: "Claude" }, { p: "sent", who: "ChatGPT" }, { p: "sent" },
    { p: "think", who: "Claude", n }, { p: "think" }];
  return useLangReady() ? <div className="main" style={{ padding: 16 }}>{st.map((s, i) =>
    <WorkStatus key={i} label={stageText(s)} since={Date.now() - 12000} steps={0} tokens={s.n} />)}</div> : null;
};
createRoot(document.getElementById("app")).render(<Page />);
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
  r.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  r.end(`<!doctype html><html lang="vi" data-theme="light"><head><meta name="viewport" content="width=device-width">
<style>${CSS}</style></head><body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const url = `http://127.0.0.1:${server.address().port}/`;
const t = await openChrome({ port: Number(process.env.CDP_PORT ?? 9700 + (process.pid % 90)),
  name: `wait-${process.pid}`, shots: process.env.SHOTS });
const read = () => t.ev(`[...document.querySelectorAll(".wl-status")].map((e) => {
  const m = e.querySelector(".wl-st-m").getBoundingClientRect(), s = e.querySelector(".wl-st-t");
  return { say: s.textContent, meta: e.querySelector(".wl-st-m").textContent, right: Math.round(m.right),
    line: Math.round(m.height), rows: Math.round(s.getBoundingClientRect().height / m.height),
    dots: Math.round(s.previousElementSibling.getBoundingClientRect().width) }; })`);
const WANT = { vi: ["Đang chuẩn bị câu trả lời", "Đang khởi động Claude",
  "ChatGPT đã nhận yêu cầu, đang chờ model phản hồi", "Đang chờ model phản hồi",
  "Claude đang suy nghĩ, chưa viết chữ nào", "Đang suy nghĩ…"],
en: ["Preparing the answer", "Starting Claude", "ChatGPT has the request and is waiting for the model to respond",
  "Waiting for the model to respond", "Claude is thinking and has not written anything yet", "Thinking…"] };
try {
  await t.P("Page.navigate", { url });
  await t.until(`document.querySelectorAll(".wl-status").length === 6`);
  for (const lang of ["vi", "en"]) {
    await t.ev(`localStorage.setItem("p:uilang", '"${lang}"')`);
    for (const w of [1280, 390, 320]) {
      await t.size(w, 700, w < 800);
      await t.P("Page.navigate", { url });
      await t.until(`document.querySelectorAll(".wl-status").length === 6`);
      await sleep(400);
      const r = await read();
      ok(r.map((x) => x.say).join("|") === WANT[lang].join("|"), `${lang} ${w}px: đúng chữ sáu giai đoạn`, r);
      ok(r.every((x) => x.right <= w && x.line < 30 && x.rows <= 3) && r.every((x) => x.dots === 14)
        && await t.ev("document.documentElement.scrollWidth <= innerWidth"), `${lang} ${w}px: không tràn`, r);
      await t.shot(`${lang}-${w}`);
    }
  }
  await t.ev(`window.a = [...document.querySelectorAll(".wl-status")][4]; window.b = a.querySelector(".wl-st-t");
    window.c = b.previousElementSibling; setN(5678)`);
  await sleep(200);
  ok(await t.ev(`a.querySelector(".wl-st-m").textContent.includes("5,678") && a.querySelector(".wl-st-t") === b
    && b.previousElementSibling === c`), "số token đổi: vòng chờ và dòng chữ giữ nguyên, không chạy lại hiệu ứng");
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
