// Trang tải ứng dụng (/download), không cần máy chủ: thành phần giao diện THẬT đóng gói cho Chrome ẩn, dữ liệu bản phát
// hành do bài kiểm đưa vào.
// - Chưa phát hành: không có nút tải nào cho máy tính, chỉ có nút mở Synchro trên web.
// - Đã phát hành: nút chính đúng loại chip của máy đang xem, nút phụ cho loại chip kia, đủ phiên bản và cỡ tệp.
// - Đổi ngôn ngữ: câu có số và câu ghép đều sang tiếng Anh. Không tràn ngang ở 390 / 768 / 1440.
// Chạy tay: node tests/ui/download-page.mjs   SHOTS=<thư mục>: giữ ảnh.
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
import { DownloadView } from "./ui/download/view";
import { I18n } from "./ui/i18n";
import { usePref } from "./ui/store";
const mac = JSON.parse(new URL(location.href).searchParams.get("mac") ?? "null");
function App() {
  [, window.setLang] = usePref("uilang", "vi");
  return <><I18n /><DownloadView mac={mac} /></>;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "ui/styles/download.css"].map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  const f = u.pathname.startsWith("/b/") ? path.join(bundle.dir, u.pathname.slice(3)) : path.join("public", u.pathname);
  if (u.pathname !== "/" && fs.existsSync(f)) {
    res.writeHead(200, { "content-type": f.endsWith(".js") ? "text/javascript" : "application/octet-stream" });
    return res.end(fs.readFileSync(f));
  }
  res.writeHead(u.pathname === "/" ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><html lang="vi" data-theme="light"><meta charset="utf-8"><style>${CSS}</style>
    <body><div id="app" style="height:100vh"></div><script src="/b/main.js"></script></body></html>`);
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const t = await openChrome({ base, port: 9743, name: "download-page", shots: process.env.SHOTS });
const MAC = { version: "0.3.0", minMacos: "12.3", dmg: [
  { arch: "arm64", url: "/desktop/releases/stable/Synchro-0.3.0-arm64.dmg", size: 148_600_000 },
  { arch: "x64", url: "/desktop/releases/stable/Synchro-0.3.0-x64.dmg", size: 156_400_000 },
] };
const open = async (mac) => {
  await t.P("Page.navigate", { url: `${base}/?mac=${encodeURIComponent(JSON.stringify(mac))}` });
  await t.until(`window.ready && !!document.querySelector(".dl h1")`);
  await sleep(300);
};
const desk = () => t.ev(`document.querySelector("#desktop .dl-copy").innerText`);
const links = () => t.ev(`[...document.querySelectorAll("#desktop .dl-btns a, #desktop .dl-btns button")]
  .map((a) => [a.innerText.trim(), a.getAttribute("href")])`);
// Chrome trên máy Mac chip Apple tự khai "arm"; đóng vai máy Intel bằng đúng API mà trang hỏi.
const chip = (architecture) => t.P("Page.addScriptToEvaluateOnNewDocument", { source:
  `Object.defineProperty(navigator, "userAgentData", { configurable: true,
    value: { getHighEntropyValues: async () => ({ architecture: ${JSON.stringify(architecture)} }) } });` });

try {
  await t.size(1440, 900);
  await t.P("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140" });

  console.log("1. Chưa phát hành");
  await open(null);
  ok(JSON.stringify(await links()) === JSON.stringify([["Mở Synchro", "/"]]), "chỉ có nút Mở Synchro", await links());
  let s = await desk();
  ok(s.includes("Sắp ra mắt") && !s.includes("Tải cho") && !s.includes("Applications"), "không mời tải", s);

  console.log("2. Đã phát hành");
  await chip("arm");
  await open(MAC);
  let l = await links();
  ok(l[0]?.[0] === "Tải cho macOS" && l[0][1] === MAC.dmg[0].url, "nút chính: bản chip Apple", l);
  ok(l[1]?.[0] === "Máy chip Intel" && l[1][1] === MAC.dmg[1].url && l.length === 2, "nút phụ: bản chip Intel", l);
  s = await desk();
  ok(s.includes("Bản 0.3.0 cho máy chip Apple, 149 MB. Cần macOS 12.3 trở lên."), "phiên bản, cỡ tệp, mức macOS", s);
  ok(s.includes("Kéo Synchro vào thư mục Applications.") && !s.includes("Sắp ra mắt"), "ba bước cài", s);
  await chip("x86");
  await open(MAC);
  await t.until(`document.querySelector(".dl-main").getAttribute("href").includes("x64")`, 3000);
  l = await links();
  ok(l[0][1] === MAC.dmg[1].url && l[1][0] === "Máy chip Apple", "máy Intel: bản Intel lên trước", l);
  await open({ ...MAC, dmg: [MAC.dmg[0]] });
  l = await links();
  ok(l.length === 1 && l[0][1] === MAC.dmg[0].url, "chỉ có một dmg: không có nút phụ", l);

  console.log("3. Hai ngôn ngữ, sáng và tối, ba bề rộng");
  await chip("arm");
  for (const [name, mac] of [["chua", null], ["co", MAC]]) {
    await open(mac);
    for (const lang of ["en", "vi"]) {
      await t.ev(`window.setLang(${JSON.stringify(lang)})`);
      await sleep(700);
      s = await desk();
      const want = lang === "vi" ? (mac ? "Tải cho macOS" : "Mở Synchro") : mac ? "Download for macOS" : "Open Synchro";
      const viLeft = lang === "en" && /[ăâđêôơưạảấầậắặẹếềệịọốồộớờợụứừựỳỹ]/i.test(s);
      ok(s.includes(want) && !viLeft, `${name}, ${lang}: đúng ngôn ngữ`, s);
      for (const theme of ["light", "dark"]) {
        await t.theme(theme);
        for (const [w, h] of [[1440, 900], [768, 1024], [390, 844]]) {
          await t.size(w, h);
          await sleep(120);
          const over = await t.ev(`(() => { const d = document.querySelector(".dl"), w = innerWidth;
            return d.scrollWidth > w + 1 || [...document.querySelectorAll("#desktop .dl-copy *")]
              .some((e) => { const r = e.getBoundingClientRect(); return r.right > w + 1 || r.left < -1; }); })()`);
          ok(!over, `${name}, ${lang}, ${theme}, ${w}px: không tràn ngang`);
          await t.shot(`${name}-${lang}-${theme}-${w}`);
        }
      }
    }
  }
  ok(t.logs.length === 0, "không có lỗi JavaScript", t.logs);
} finally {
  t.close();
  srv.close();
  bundle.remove();
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
