// Lưu trữ đoạn chat ở thanh bên, không cần máy chủ Synchro: thanh bên THẬT đóng gói bằng webpack trong Chrome ẩn.
// Cất từ menu của hàng và từ chọn hàng loạt; nhóm "Đã lưu trữ" chỉ có khi có đoạn đã cất và gập sẵn; bỏ lưu trữ thì
// đoạn về lại danh sách; đang mở đúng đoạn vừa cất thì về trang chat mới.
// Chạy tay: node tests/ui/side-archive.mjs   SHOTS=<thư mục>: giữ ảnh.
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
import { useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import { Sidebar } from "./ui/Sidebar";
import { useChatStore, useSideUi } from "./ui/chatstore.client";
import { I18n, useLangReady } from "./ui/i18n";
import { setUserScope } from "./ui/userscope";
setUserScope("U1");
window.said = []; window.news = 0;
const at = (id, title, more) => ({ id, title, msgs: [{ role: "user", text: title, time: id }], ...more });
useChatStore.getState().setChats([at(3, "Kế hoạch tháng 12"), at(2, "Bài thuyết trình"), at(1, "Công thức phở", { pinned: true })]);
useChatStore.getState().setCur(3);
window.rename = (id) => useSideUi.getState().setRenaming(id);
window.keep = (id) => useChatStore.getState().archiveChats([id], true);
window.many = () => useChatStore.getState().setChats((l) => [...Array.from({ length: 30 },
  (_, i) => at(100 + i, "Đoạn " + i)), ...l]);
window.titles = () => useChatStore.getState().chats.filter((c) => c.archived).map((c) => c.id);
const App = () => {
  const ready = useLangReady(), [cur] = useState(3);
  const hx = useRef({ goNew: () => { window.news++; }, setView() {}, say: (m) => window.said.push(m), setCurProj() {}, patchProj() {},
    setDelId() {}, setDelProj() {}, setEditProj() {}, confirm() {}, stop() {}, forget() {}, openSearch() {} });
  return ready ? <><I18n /><aside className="sidebar" style={{ width: 280, height: "96vh", display: "flex", flexDirection: "column" }}>
    <Sidebar view="chat" cur={cur} curProj={null} approvalChat={null} hx={hx} /></aside></> : null;
};
createRoot(document.getElementById("app")).render(<App />);
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/synchro-ds.css", "app/_shell/features.css",
  "app/_shell/glass.css"].map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");
const srv = http.createServer((req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  if (p.startsWith("/b/")) {
    res.writeHead(200, { "content-type": "text/javascript" });
    return res.end(fs.readFileSync(path.join(bundle.dir, p.slice(3))));
  }
  res.writeHead(p === "/" ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
  res.end(p === "/" ? `<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><script>
      localStorage.clear(); const q = new URLSearchParams(location.search);
      localStorage.setItem("p:uilang", JSON.stringify(q.get("lang"))); document.documentElement.dataset.theme = q.get("th");
    </script><style>${CSS}</style><body><div id="app"></div><script src="/b/main.js"></script></body></html>` : "");
});
await new Promise((y) => srv.listen(0, "127.0.0.1", y));
const base = `http://127.0.0.1:${srv.address().port}`;
const c = await openChrome({ base, port: Number(process.env.CDP_PORT ?? 9687), name: "side-archive",
  shots: process.env.SHOTS });
await c.size(1000, 700);
const EN = { "Lưu trữ": "Archive", "Bỏ lưu trữ": "Unarchive", "Đã lưu trữ": "Archived", "Tùy chọn": "Options",
  "Chọn hàng loạt": "Select multiple" };

/** Hàng đang thấy được (không tính hàng nằm trong nhóm gập). */
const SEEN = `[...document.querySelectorAll(".chat-item .ct-t")].filter((e) => {
  const f = e.closest(".fold"); return !f || f.classList.contains("open"); }).map((e) => e.textContent)`;
const HEAD = (t) => `[...document.querySelectorAll(".sec-btn")].find((b) => b.innerText.trim() === ${JSON.stringify(t)})`;
const menuOf = (title) => `[...document.querySelectorAll(".chat-wrap")].find((r) => r.innerText.includes(${JSON.stringify(title)}))
  .querySelector(".dots").click()`;
const pick = (t) => `[...document.querySelectorAll(".chat-wrap .menu-item")].find((b) => b.innerText.trim() === ${JSON.stringify(t)}
  && b.offsetParent)?.click()`;

try {
  for (const [lang, th] of [["vi", "light"], ["en", "dark"]]) {
    const L = (s) => (lang === "en" ? EN[s] ?? s : s);
    console.log(`── ${lang} ${th}`);
    await c.P("Page.navigate", { url: `${base}/?lang=${lang}&th=${th}` });
    await c.until(`document.querySelectorAll(".chat-item").length === 3`, 15000);
    ok(!(await c.ev(`!!${HEAD(L("Đã lưu trữ"))}`)), "chưa cất gì: không có nhóm Đã lưu trữ");
    await c.ev(menuOf("Bài thuyết trình"));
    await sleep(300);
    await c.ev(pick(L("Lưu trữ")));
    await sleep(300);
    ok(!(await c.ev(SEEN)).includes("Bài thuyết trình") && await c.ev(`!!${HEAD(L("Đã lưu trữ"))}`),
      "cất từ menu của hàng: rời danh sách, nhóm Đã lưu trữ hiện và gập sẵn", await c.ev(SEEN));
    ok(await c.ev(`window.news`) === 0, "cất đoạn không mở: đoạn đang mở giữ nguyên");
    await c.ev(`${HEAD(L("Đã lưu trữ"))}.click()`);
    await sleep(400);
    ok((await c.ev(SEEN)).includes("Bài thuyết trình"), "mở nhóm: thấy đoạn đã cất", await c.ev(SEEN));
    await c.shot(`side-archive-${lang}-${th}`);
    await c.ev(menuOf("Bài thuyết trình"));
    await sleep(300);
    await c.ev(pick(L("Bỏ lưu trữ")));
    await sleep(300);
    ok((await c.ev(`window.titles()`)).length === 0 && !(await c.ev(`!!${HEAD(L("Đã lưu trữ"))}`))
      && (await c.ev(SEEN)).length === 3, "bỏ lưu trữ: về danh sách, nhóm biến mất", await c.ev(SEEN));
    await c.ev(`document.querySelector(".bk-side").click()`);
    await sleep(200);
    await c.ev(`[...document.querySelectorAll(".chat-item")].forEach((b) => b.click())`);
    await sleep(300);
    await c.ev(`[...document.querySelectorAll("button")].find((b) => b.offsetParent
      && [b.innerText.trim(), b.getAttribute("aria-label")].includes(${JSON.stringify(L("Lưu trữ"))}))?.click()`);
    await sleep(400);
    ok((await c.ev(`window.titles()`)).length === 3, "chọn hàng loạt rồi cất", await c.ev(`window.titles()`));
    ok(await c.ev(`window.news`) === 1, "đoạn đang mở cũng bị cất: về trang chat mới", await c.ev(`window.news`));
  }
  console.log("── đổi tên từ thanh trên");
  await c.P("Page.navigate", { url: `${base}/?lang=vi&th=light` });
  await c.until(`document.querySelectorAll(".chat-item").length === 3`, 15000);
  // Ô sửa thấy được và đang có con trỏ: gõ là vào ngay.
  const EDIT = `(() => { const e = document.activeElement, r = e.getBoundingClientRect(), f = e.closest(".fold");
    return e.tagName === "INPUT" && r.height > 20 && (!f || f.classList.contains("open")) ? e.value : ""; })()`;
  const rename = async (id) => { await c.ev(`window.rename(${id})`); await sleep(500); return c.ev(EDIT); };
  await c.ev(`window.keep(2)`);
  await sleep(200);
  ok(await rename(2) === "Bài thuyết trình", "đoạn đã lưu trữ, nhóm đang gập: nhóm mở ra với ô sửa", await c.ev(EDIT));
  await c.ev(`window.rename(null)`);
  await c.ev(`${HEAD("Đã ghim")}.click()`);
  await sleep(400);
  ok(await rename(1) === "Công thức phở", "đoạn đã ghim, nhóm đang gập", await c.ev(EDIT));
  await c.ev(`window.rename(null); window.many()`);
  await sleep(300);
  ok(await rename(3) === "Kế hoạch tháng 12", "đoạn ở trang sau của danh sách", await c.ev(EDIT));

  console.log("── menu ⋮ trên điện thoại");
  // Mục 44px: danh sách cao 450px mà menu cao hơn 300px, hàng nào mở ra cũng phải thấy trọn, kể cả mục Xóa cuối menu.
  await c.ev(`window.rename(null)`);
  await c.P("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await c.size(390, 480, true);
  await sleep(400);
  const cut = [];
  for (const i of [0, 2, 4, 5, 6, 8, 10]) {
    const m = await c.ev(`(async () => {
      const box = document.querySelector(".chat-scroll"), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
      box.scrollTop = 0;
      const dots = document.querySelectorAll(".chat-wrap .dots")[${i}];
      dots.click(); await wait(400);
      const r = document.querySelector(".chat-scroll .menu").getBoundingClientRect(), b = box.getBoundingClientRect();
      dots.click(); await wait(300);
      return { i: ${i}, h: r.height, over: b.top - r.top, under: r.bottom - b.bottom }; })()`);
    if (m.h < 280 || m.over > 0.5 || m.under > 0.5) cut.push(m);
  }
  ok(!cut.length, "mở menu của hàng nào cũng thấy trọn, không bị đáy danh sách cắt", cut);
  ok(!c.logs.length, "không có ngoại lệ JS", c.logs);
} finally {
  c.close();
  srv.close();
  bundle.remove();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
