// Trang Quyền riêng tư: nêu đủ các dịch vụ nhận dữ liệu, bản tiếng Anh không sót câu tiếng Việt, đọc được ở màn hẹp.
// Trang THẬT đóng gói bằng webpack, bộ dịch thật của ứng dụng; không cần máy chủ. SHOTS=<thư mục>: giữ ảnh.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0,
  fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 700));
};
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import Privacy from "./app/privacy/page";
import { I18n } from "./ui/i18n";
createRoot(document.getElementById("app")).render(<><I18n /><Privacy /></>);
window.ready = true;
`);
const CSS = ["tokens", "globals", "glass", "synchro-ds", "features"]
  .map((n) => fs.readFileSync(`app/_shell/${n}.css`, "utf8").replace(/^@import .*$/gm, ""))
  .join("\n");
const server = http.createServer((q, r) => {
  const p = new URL(q.url, "http://x").pathname;
  if (p === "/") {
    r.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return r.end(`<!doctype html><html data-theme="light"><head><meta name="viewport" content="width=device-width">
<style>${CSS}</style></head><body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
  }
  const f = path.join(bundle.dir, path.basename(p));
  if (!p.startsWith("/b/") || !fs.existsSync(f)) return r.writeHead(404), r.end();
  r.writeHead(200, { "content-type": "text/javascript" });
  r.end(fs.readFileSync(f));
});
await new Promise((y) => server.listen(0, "127.0.0.1", y));
const t = await openChrome({
  port: Number(process.env.CDP_PORT ?? 9300 + (process.pid % 500)),
  name: `privacy-${process.pid}`,
  shots: process.env.SHOTS,
});
const url = () => `http://127.0.0.1:${server.address().port}/?${Math.random()}`;
const SERVICES = ["Anthropic", "OpenAI", "Google", "xAI", "DeepSeek", "Replicate", "ElevenLabs", "Microsoft", "GitHub",
  "Composio", "Zapier", "Jina", "Firecrawl", "Cloudflare", "jsDelivr", "DuckDuckGo"];
try {
  for (const lang of ["vi", "en"]) {
    for (const [w, h, theme] of [[1440, 900, "light"], [390, 844, "dark"]]) {
      await t.size(w, h, w < 500);
      await t.P("Page.navigate", { url: url() });
      await t.until("window.ready === true", 20000);
      await t.ev(`localStorage.setItem("p:uilang", ${JSON.stringify(JSON.stringify(lang))}); 1`);
      await t.P("Page.navigate", { url: url() });
      const h2 = lang === "en" ? "Who data is sent to" : "Dữ liệu được gửi cho ai";
      ok(await t.until(`[...document.querySelectorAll("h2")].some((x) => x.textContent === ${JSON.stringify(h2)})`, 20000),
        `${lang} ${w}: có mục ${h2}`, await t.ev("document.body.innerText.slice(0, 300)"));
      await t.ev(`document.documentElement.dataset.theme = "${theme}"; 1`);
      const list = await t.ev(`[...document.querySelectorAll("h2")].find((x) => x.textContent === ${JSON.stringify(h2)})
        .nextElementSibling.innerText`);
      const miss = SERVICES.filter((s) => !list.includes(s));
      ok(!miss.length, `${lang} ${w}: nêu đủ dịch vụ nhận dữ liệu`, miss);
      const wide = await t.ev("document.documentElement.scrollWidth - innerWidth");
      ok(wide <= 0, `${lang} ${w}: không tràn ngang`, wide);
      if (lang === "en") {
        const left = await t.ev(`(() => { const o = [], main = document.querySelector("main");
          const k = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
          while (k.nextNode()) { const n = k.currentNode; if (n.parentElement.closest("[data-notr]")) continue;
            if (/[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i.test(n.data)) o.push(n.data.slice(0, 80)); }
          return o; })()`);
        ok(!left.length, `en ${w}: không sót câu tiếng Việt`, left);
      }
      await t.ev(`[...document.querySelectorAll("h2")].find((x) => x.textContent === ${JSON.stringify(h2)}).scrollIntoView(); 1`);
      await sleep(600);
      await t.shot(`privacy-${lang}-${w}`);
    }
  }
} catch (e) {
  ok(false, "lỗi khi chạy kiểm thử", e.stack);
}
t.close();
server.close();
bundle.remove();
console.log(`\n${pass}/${pass + fail} đạt`);
process.exit(fail ? 1 : 0);
