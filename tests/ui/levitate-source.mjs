// Dòng giấy phép trong Cài đặt của Levitate, không cần máy chủ Synchro: hộp thoại THẬT đóng gói bằng webpack
// (tests/lib/uibundle.mjs) trong Chrome ẩn, với style.css của Prism và structure.css của phần nối.
// - Thấy được ở mục Giao diện: tên giấy phép, tác giả gốc, nút Mã nguồn mở đúng địa chỉ trong tab mới.
// - Tiếng Việt và tiếng Anh, sáng và tối, 1440 / 768 / 390: không tràn, không bị cắt.
// Chạy tay: node tests/ui/levitate-source.mjs   SHOTS=<thư mục>: giữ ảnh.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { loadTs } from "../lib/ts.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 400));
};
const { CODE_SPACE_SOURCE, CODE_SPACE_LICENSE } = (await loadTs(["shared/spacename"]))["shared/spacename"];
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { SettingsDialog } from "./ui/codespace/settingsdialog";
import { setHostTheme } from "./ui/codespace/hosttheme";
import { I18n, useLangReady } from "./ui/i18n";
window.setTheme = setHostTheme;
const App = () => (useLangReady() ? <><I18n />
  <SettingsDialog onClose={() => {}} say={() => {}} nSessions={0} onClearAll={async () => {}} /></> : null);
createRoot(document.getElementById("app")).render(<App />);
`);
const read = (f) => fs.readFileSync(f, "utf8");
const CSS = [read("app/_shell/tokens.css"), read("app/_shell/globals.css").replace(/^@import .*$/gm, ""),
  read("public/code-space/adapter/structure.css"), read("vendor/obsidian-prism/style.css")].join("\n");
const TYPES = { ".js": "text/javascript", ".woff2": "font/woff2", ".css": "text/css" };
const srv = http.createServer((req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  const f = p.startsWith("/b/") ? path.join(bundle.dir, p.slice(3)) : path.join("public", p);
  if (p !== "/" && fs.existsSync(f)) {
    res.writeHead(200, { "content-type": TYPES[path.extname(f)] ?? "text/plain" });
    return res.end(fs.readFileSync(f));
  }
  res.writeHead(p === "/" ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
  res.end(p === "/" ? `<!doctype html><html data-theme="light" data-code-space><meta charset="utf-8">
    <script>localStorage.setItem("p:uilang", JSON.stringify(new URLSearchParams(location.search).get("lang")))</script>
    <style>${CSS}</style>
    <link rel="stylesheet" href="/code-space/fonts/fonts.css">
    <body><div id="app"></div><script src="/b/main.js"></script></body></html>` : "");
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const t = await openChrome({ base, port: 9731, name: "levitate-source", shots: process.env.SHOTS });
const WORDS = {
  vi: { link: "Mã nguồn", base: "dựa trên Obsidian Prism của RMvdesi", title: `Giấy phép ${CODE_SPACE_LICENSE}` },
  en: { link: "Source code", base: "is based on Obsidian Prism by RMvdesi", title: `License ${CODE_SPACE_LICENSE}` },
};
try {
  for (const lang of ["vi", "en"]) {
    for (const [w, h] of [[1440, 900], [768, 1024], [390, 844]]) {
      await t.size(w, h);
      await t.P("Page.navigate", { url: `${base}/?lang=${lang}` });
      ok(await t.until(`!!document.querySelector("[data-testid=cs-source-row] a")`, 15000),
        `${lang} ${w}: có dòng giấy phép ở mục Giao diện`);
      for (const th of ["light", "dark"]) {
        await t.ev(`setTheme("${th}")`);
        await sleep(250);
        const r = await t.ev(`(() => {
          const row = document.querySelector("[data-testid=cs-source-row]"), a = row.querySelector("a");
          a.scrollIntoView({ block: "center" });
          const b = a.getBoundingClientRect(), s = getComputedStyle(a);
          const c = row.closest(".cs-setdlg-card").getBoundingClientRect();
          const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
          const d = row.querySelector("[data-k=d]").getBoundingClientRect();
          return { link: a.textContent, href: a.href, target: a.target, rel: a.rel,
            title: row.querySelector("[data-k=t]").textContent, desc: row.querySelector("[data-k=d]").textContent,
            inside: b.left >= c.left && b.right <= c.right + .5 && b.right <= innerWidth, h: Math.round(b.height),
            hit: a.contains(hit), over: d.right > b.left + .5 && d.bottom > b.top && d.top < b.bottom,
            wide: row.scrollWidth - row.clientWidth, deco: s.textDecorationLine, fw: s.fontWeight };
        })()`);
        const v = WORDS[lang];
        ok(r.link === v.link && r.title === v.title && r.desc.includes(v.base),
          `${lang} ${w} ${th}: tên giấy phép, tác giả gốc, nút ${v.link}`, r);
        ok(r.href === CODE_SPACE_SOURCE && r.target === "_blank" && /noreferrer/.test(r.rel),
          `${lang} ${w} ${th}: mở đúng địa chỉ trong tab mới`, r);
        ok(r.inside && r.hit && !r.over && r.wide <= 0 && r.h >= 24 && r.deco === "none" && Number(r.fw) <= 500,
          `${lang} ${w} ${th}: nằm gọn trong thẻ, bấm được, không gạch chân, chữ mảnh`, r);
        await t.shot(`${lang}-${w}-${th}`);
      }
    }
  }
  ok(!t.logs.length, "không lỗi JavaScript", t.logs);
} catch (e) { ok(false, "chạy hết bài", e.message); }
finally { t.close(); srv.close(); bundle.remove(); }
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
