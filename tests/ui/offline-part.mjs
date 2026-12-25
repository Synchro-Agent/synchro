// Mất mạng khi đang mở một phần tải chậm của Synchro: trang vẫn còn, nói đang mất mạng, có mạng lại thì phần đó tự mở.
// Không cần máy chủ Synchro: lazyView, dải báo và ChunkGuard THẬT đóng gói bằng webpack trong Chrome ẩn.
// Chạy tay: node tests/ui/offline-part.mjs   SHOTS=<thư mục>: giữ ảnh.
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
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { lazyView } from "./ui/lazy";
import { ChunkGuard } from "./ui/chunkguard";
import { OfflineBar } from "./ui/offlinebar";
import { I18n, useLangReady } from "./ui/i18n";
const Part = lazyView(() => import("./ui/askcard").then((m) => m.AskCard));
const App = () => { const [on, set] = useState(false); window.openPart = () => set(true);
  return useLangReady() ? <div className="main"><I18n /><ChunkGuard /><OfflineBar /><textarea id="ta" />
    {on && <Part live closed code='{"q":"Tông nào?","options":["Xanh","Đỏ"]}' />}</div> : null; };
createRoot(document.getElementById("app")).render(<App />);
`);
const read = (f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "");
const CSS = ["tokens.css", "globals.css", "synchro-ds.css", "features.css"].map((f) => read(`app/_shell/${f}`)).join("\n");
const srv = http.createServer((req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  if (p.startsWith("/b/") || p === "/icon-192.png") {
    res.writeHead(200, { "content-type": p.endsWith(".js") ? "text/javascript" : "image/png" });
    return res.end(fs.readFileSync(p.startsWith("/b/") ? path.join(bundle.dir, p.slice(3)) : "public/icon-192.png"));
  }
  res.writeHead(p === "/" ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
  res.end(p === "/" ? `<!doctype html><html data-theme="light"><meta charset="utf-8">
    <script>const q = new URLSearchParams(location.search);
      localStorage.setItem("p:uilang", JSON.stringify(q.get("lang"))); document.documentElement.dataset.theme = q.get("th");
    </script><style>${CSS} #app{display:flex;height:100vh} .main{flex:1;display:flex;flex-direction:column}</style>
    <body><div id="app"></div><script src="/b/main.js"></script></body></html>` : "");
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const t = await openChrome({ base, port: Number(process.env.CDP_PORT ?? 9681), name: "offline-part", shots: process.env.SHOTS });
const net = (offline) => t.P("Network.emulateNetworkConditions",
  { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
const text = () => t.ev("document.body.innerText");
try {
  await t.P("Network.enable");
  for (const [lang, th, w] of [["vi", "light", 1440], ["en", "dark", 390]]) {
    await t.size(w, 844);
    await t.P("Page.navigate", { url: `${base}/?lang=${lang}&th=${th}` });
    await t.until(`!!window.openPart && !!document.querySelector("#ta")`, 15000);
    await t.ev(`document.querySelector("#ta").value = "đang gõ dở"`);
    ok(!(await t.ev(`!!document.querySelector(".verify-banner")`)), `${lang}: có mạng thì không có dải báo`);
    await net(true);
    await sleep(200);
    await t.ev(`window.openPart()`);
    await sleep(1500);
    const s = await text();
    ok(lang === "vi" ? /Mất mạng\..*Đang mất mạng/s.test(s) : /You are offline\..*This part opens/s.test(s),
      `${lang} ${w}: trang còn nguyên và nói đang mất mạng`, s);
    ok((await t.ev(`document.querySelector("#ta")?.value`)) === "đang gõ dở", `${lang}: chữ đang gõ còn`);
    ok((await t.ev(`document.documentElement.scrollWidth - innerWidth`)) <= 0, `${lang} ${w}: không tràn ngang`);
    await t.shot(`offline-${lang}-${th}-${w}`);
    await net(false);
    ok(await t.until(`!!document.querySelector(".ask-card")`, 8000), `${lang}: có mạng lại thì phần đó tự mở`);
    ok((await t.ev(`document.querySelector("#ta")?.value`)) === "đang gõ dở"
      && !(await t.ev(`!!document.querySelector(".verify-banner")`)), `${lang}: không tải lại trang, dải báo tự mất`);
  }
} catch (e) { ok(false, "chạy hết bài", e.message); }
finally { t.close(); srv.close(); bundle.remove(); }
console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
