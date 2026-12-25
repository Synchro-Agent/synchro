// Dòng trạng thái khi câu trả lời đã xong mà Synchro còn soát: thành phần thật (ui/worklog.tsx) trong Chrome ẩn, nhận
// đúng chuỗi sự kiện máy chủ gửi. Chạy tay: node tests/ui/ready-line.mjs
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { CHROME } from "../lib/checkbox.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  if (c) pass++;
  else fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x)?.slice(0, 400));
};
const b = await bundleUi(`
import { createRoot } from "react-dom/client";
import { applyEvent, doing, WorkStatus } from "./ui/worklog";
import { I18n, setPageLang, useLangReady } from "./ui/i18n";
const root = createRoot(document.getElementById("app"));
const Line = ({ w }) => (useLangReady() ? <WorkStatus label={doing(w)} since={Date.now()} /> : null);
window.show = (kinds, lang) => {
  setPageLang(lang);
  const w = kinds.reduce((m, kind, i) => applyEvent(m, { seq: i + 1, kind, text: "việc" }), {});
  root.render(<><I18n /><Line w={{ ...w, prog: "Đang suy nghĩ" }} /></>);
};
`);
const PAGE = '<!doctype html><meta charset="utf-8"><div id="app"></div><script src="/b/main.js"></script>';
const web = http.createServer((q, r) => {
  const f = path.join(b.dir, path.basename(q.url));
  if (q.url === "/") return r.setHeader("content-type", "text/html").end(PAGE);
  if (!fs.existsSync(f)) return r.writeHead(404).end();
  r.setHeader("content-type", "text/javascript; charset=utf-8").end(fs.readFileSync(f));
});
await new Promise((y) => web.listen(0, "127.0.0.1", y));
process.env.CHROME_PATH ??= CHROME;
const chrome = await createRequire(import.meta.url)("../lib/puppet.cjs").launch();
try {
  const page = await chrome.newPage();
  await page.goto(`http://127.0.0.1:${web.address().port}/`);
  const line = async (kinds, want, lang = "vi") => {
    await page.evaluate((k, l) => window.show(k, l), kinds, lang);
    let got = "";
    for (let i = 0; i < 60 && !got.includes(want); i++) {
      await new Promise((r) => setTimeout(r, 100));
      got = await page.evaluate(() => document.getElementById("app").innerText);
    }
    return { got, ok: got.includes(want) };
  };
  const has = (r, n) => ok(r.ok, n, r.got);
  has(await line(["note"], "Đang suy nghĩ"), "đang làm: dòng tiến độ như cũ");
  has(await line(["note", "ready"], "Đã xong · đang soát thêm"), "câu trả lời đã xong: nói rõ là xong");
  has(await line(["note", "ready", "note"], "Đã xong · đang soát thêm"), "bước soát ghi thêm việc: vẫn là đã xong");
  has(await line(["note", "ready", "steer"], "Đang suy nghĩ"), "nhắn thêm: lại là đang làm");
  has(await line(["note", "ready"], "Done · still checking", "en"), "tiếng Anh");
} finally {
  await chrome.close();
  web.close();
  b.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
