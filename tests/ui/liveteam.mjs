// Lượt làm slide nhìn từ người dùng, không cần máy chủ: thẻ nhóm chạy song song và khung xem hiện slide lúc đang viết.
// Thành phần THẬT (ArtifactPanel, OrchestraCard) đóng gói trong Chrome ẩn, bài kiểm rót chữ vào từng đoạn.
// - Đủ hai slide là có bản xem trước; thêm slide thì khung không nháy trắng và giữ slide đang xem; xong thì mở đúng
//   slide đó. Tab Mã vẫn dùng được. Trang web thường vẫn hiện mã khi đang viết.
// - Thẻ nhóm: trưởng nhóm "Đang thiết kế" từ đầu, số thật của từng nhánh, đủ tiếng Anh, không tràn ở 390, 768, 1440 px,
//   sáng và tối.
// Chạy tay: node tests/ui/liveteam.mjs   SHOTS=<thư mục>: giữ ảnh.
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
import { flushSync } from "react-dom";
import { useState } from "react";
import { ArtifactPanel } from "./ui/artifactui";
import { OrchestraCard } from "./ui/orchestra";
import * as i18n from "./ui/i18n";
import { VI2EN, RULES_EN } from "./shared/i18n-dict";
window.i18n = i18n; window.dict = { VI2EN, RULES_EN };
const noop = () => {};
function App() {
  const [v, set] = useState({ view: "none" });
  window.set = (x) => flushSync(() => set(x));
  if (v.view === "art") return <div className="main has-art" style={{ position: "fixed", inset: 0, display: "flex" }}>
    <ArtifactPanel versions={[{ ident: "d", title: "Marie Curie", type: "html", lang: null, ...v.art }]} index={0}
      setIndex={noop} ai={false} onClose={noop} expanded={false} setExpanded={noop} say={noop} live={v.live} /></div>;
  if (v.view === "card") return <div className="thread" style={{ padding: 16 }}>
    <OrchestraCard s={v.s} live={v.live} /></div>;
  return null;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css", "ui/styles/artpanel.css", "ui/styles/orchestra.css"]
  .map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");
const TYPES = { ".js": "text/javascript", ".woff2": "font/woff2", ".css": "text/css" };
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x"), b = u.pathname.startsWith("/b/");
  if (b || /^\/(?:fonts|kitfonts|vendor)\//.test(u.pathname)) {
    const f = b ? path.join(bundle.dir, u.pathname.slice(3)) : path.join("public", u.pathname);
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": TYPES[path.extname(f)] ?? "text/plain", "access-control-allow-origin": "*" });
    return res.end(fs.readFileSync(f));
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><html lang="vi" data-theme="light"><meta charset="utf-8"><style>${CSS}</style>
    <body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const t = await openChrome({
  base, port: Number(process.env.CDP_PORT ?? 9590), name: "liveteam", shots: process.env.SHOTS,
});

const COLORS = ["#7a3b2e", "#22577a", "#386641", "#5f0f40", "#264653"];
const HEAD = '<!doctype html><html><head><style>body{margin:0}.slide{width:1280px;height:720px;'
  + "display:grid;place-items:center;font:300 64px sans-serif;color:#fff}</style></head><body>";
const slide = (i) => `<section class="slide" style="background:${COLORS[i % 5]}">Slide ${i + 1}</section>`;
const deck = (n) => HEAD + Array.from({ length: n }, (_, i) => slide(i)).join("");
const art = (content, complete = false, live = true) =>
  t.ev(`set(${JSON.stringify({ view: "art", live, art: { content, complete } })})`);
const look = () => t.ev(`(() => {
  const f = [...document.querySelectorAll(".deck-stage iframe")];
  return { frames: f.length, seen: f.filter((e) => getComputedStyle(e).visibility === "visible").length,
    count: document.querySelector(".deck-count")?.textContent.replace(/\\s+/g, " ").trim() ?? "",
    say: document.querySelector(".deck-bar [role=status]")?.textContent ?? "",
    code: !!document.querySelector(".art-code"), over: document.documentElement.scrollWidth - innerWidth };
})()`);
const seen = `[...document.querySelectorAll(".deck-stage iframe")]
  .some((e) => getComputedStyle(e).visibility === "visible")`;
const themes = async (name) => {
  if (!process.env.SHOTS) return;
  for (const th of ["light", "dark"]) { await t.theme(th); await sleep(250); await t.shot(`${name}-${th}`); }
  await t.theme("light");
};

try {
  await t.size(1440, 900);
  await t.P("Page.navigate", { url: base });
  await t.until("window.ready");
  await t.ev(`window.__drawn = new Set(); addEventListener("message", (e) => {
    if (e.data?.t === "slides") window.__drawn.add(e.source); })`);
  console.log("1. Slide hiện lúc đang viết");
  await art(`${deck(1)}<section class="slide">Đang vi`);
  let s = await look();
  ok(s.code && !s.frames, "mới một slide: vẫn hiện mã như trước", s);
  await art(`${deck(2)}<section class="slide">Slide thứ ba đang vi`);
  ok(await t.until(seen, 12000), "đủ hai slide: hiện bản xem trước, chưa cần viết xong");
  s = await look();
  ok(!s.code && s.count === "Slide 1 / 2" && s.say === "Đã có 2 slide · đang viết tiếp", "nói rõ đã có mấy slide", s);
  await t.ev(`document.querySelector('[aria-label="Slide sau"]').click()`);
  ok(await t.until(`document.querySelector(".deck-count").textContent.includes("2 / 2")`, 3000), "chuyển slide được");
  // Ghi lại mỗi khung hình trong lúc thay bản: lúc nào cũng phải có đúng một khung nhìn thấy.
  await t.ev(`window.__min = 9; window.__max = 0; window.__on = true; (function f() {
    const n = [...document.querySelectorAll(".deck-stage iframe")]
      .filter((e) => getComputedStyle(e).visibility === "visible").length;
    window.__min = Math.min(window.__min, n); window.__max = Math.max(window.__max, n);
    if (window.__on) requestAnimationFrame(f); })()`);
  await art(deck(4));
  ok(await t.until(`document.querySelector(".deck-count").textContent.includes("/ 4")`, 15000),
    "thêm hai slide: khung cập nhật");
  s = await look();
  const flick = await t.ev(`window.__on = false, [window.__min, window.__max]`);
  ok(s.count === "Slide 2 / 4", "vẫn đứng ở slide đang xem", s);
  ok(flick[0] === 1 && flick[1] === 1, "không lúc nào trống khung hay chồng hai khung", flick);
  await themes("deck-1440");
  await t.ev(`[...document.querySelectorAll(".art-tabs button")].at(-1).click()`);
  await sleep(200);
  ok((await look()).code, "tab Mã vẫn mở được lúc đang viết");
  await t.ev(`document.querySelector(".art-tabs button").click()`);
  await sleep(200);
  // Khung nhìn thấy phải luôn là khung đã vẽ xong (đã báo số slide), kể cả lúc chuyển sang bản đầy đủ.
  await t.until(seen, 12000);
  await t.ev(`window.__blank = 0; window.__on = true; (function f() {
    const b = document.querySelector(".deck-stage").getBoundingClientRect();
    const e = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
    if (e?.tagName !== "IFRAME" || !window.__drawn.has(e.contentWindow)) window.__blank++;
    if (window.__on) requestAnimationFrame(f); })()`);
  await art(`${deck(5)}</body></html>`, true, false);
  ok(await t.until(`document.querySelector(".deck-count")?.textContent.replace(/\\s+/g, " ").includes("2 / 5")`, 15000),
    "viết xong: bản đầy đủ mở đúng slide đang xem", await look());
  await sleep(500);
  const blank = await t.ev("window.__on = false, window.__blank");
  ok(blank === 0, "viết xong: không lúc nào lộ khung chưa vẽ", blank);
  await art(deck(3), false, false);
  await t.until(seen, 12000);
  ok((await look()).say === "Đã có 3 slide · chưa viết xong", "đã dừng giữa chừng: nói chưa viết xong", await look());
  await art(`${HEAD}<section class="hero">A</section><section class="more">B</section>`);
  s = await look();
  ok(s.code && !s.frames, "trang web thường đang viết: vẫn hiện mã", s);
  // Slide về dồn dập: nhịp thay không nhanh hơn 2 giây một lần nhưng bản cuối luôn hiện.
  await art(deck(2)); await t.until(seen, 12000);
  await t.ev(`window.__made = new Set(); new MutationObserver((l) => l.forEach((m) => m.addedNodes.forEach((n) =>
    n.tagName === "IFRAME" && window.__made.add(n))))
    .observe(document.querySelector(".deck-stage"), { childList: true })`);
  const from = Date.now();
  for (let n = 3; n <= 14; n++) { await art(deck(n)); await sleep(150); }
  ok(await t.until(`document.querySelector(".deck-count").textContent.includes("/ 14")`, 15000), "bản cuối luôn hiện");
  const made = await t.ev("window.__made.size"), most = Math.ceil((Date.now() - from) / 2000) + 1;
  ok(made <= most, "12 slide về dồn: chỉ nạp vài bản", { made, most });

  console.log("2. Thẻ của nhóm");
  const NOW = Date.now();
  const task = (id, title, role, o) =>
    ({ id, title, role, model: "m", name: "Haiku 4.5", deps: [], tokens: 900, ...o });
  const card = (o = {}) => ({
    v: 1, kind: "material", phase: "work", started: NOW - 42_000, tokens: 1800, usd: 0, id: "x",
    title: "Làm slide về cuộc đời Marie Curie", log: [{ at: NOW - 42_000, k: "start", t: "f1", m: "Haiku 4.5" }],
    members: [{ role: "boss", model: "b", name: "Opus 5.5", status: "working", tokens: 0 },
      { role: "staff", model: "m", name: "Haiku 4.5", status: "done", tokens: 900 }],
    tasks: [task("f1", "Dữ kiện và nguồn", "staff", { status: "done", ms: 38_000, got: { facts: 14, sources: 9 } }),
      task("p1", "Ảnh có giấy phép", "intern", { status: "done", ms: 21_000, got: { images: 31 } })], ...o,
  });
  const show = (s_, live = true) => t.ev(`set(${JSON.stringify({ view: "card", live, s: s_ })})`);
  const open = () => t.ev(`document.querySelector(".orc-h[aria-expanded=false]")?.click()`).then(() => sleep(300));
  const text = (sel) => t.ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].map((e) => e.textContent)`);
  const run = card();
  run.tasks = run.tasks.map((x) => ({ ...x, status: "run", got: undefined, ms: undefined }));
  await show(run);
  ok((await text(".orc-sub")).join().includes("Đang thiết kế"), "từ đầu: trưởng nhóm Đang thiết kế",
    await text(".orc-sub"));
  ok(await t.ev(`document.querySelectorAll(".orc-c.run").length`) === 3, "cả hai nhánh và trưởng nhóm cùng chạy");
  await show(card());
  await open();
  const got = await text(".orc-got");
  ok(got[0] === "14 dữ kiện · 9 nguồn" && got[1] === "31 ảnh", "số thật ở từng nhánh", got);
  await show(card({ phase: "final" }));
  ok((await text(".orc-sub")).join().includes("Đang viết sản phẩm"), "mở artifact: Đang viết sản phẩm");
  for (const [w, h] of [[390, 844], [768, 1024], [1440, 900]]) {
    await t.size(w, h);
    await show(card());
    await sleep(200);
    const wide = await t.ev(`[...document.querySelectorAll(".orc, .orc *")].filter((e) => {
      const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 || r.left < -1; }).length`);
    ok(wide === 0, `${w} px: thẻ không tràn`, wide);
    await themes(`card-${w}`);
    await art(deck(3)); await t.until(seen, 12000);
    const cut = await t.ev(`(() => { const b = document.querySelector(".deck-bar"), r = b.getBoundingClientRect();
      const a = document.querySelector(".art-panel").getBoundingClientRect();
      const kids = [...b.children].filter((e) => e.getBoundingClientRect().width);
      const at = kids.map((e) => e.getBoundingClientRect()), hit = at.some((e, i) => i && e.left < at[i - 1].right - 1);
      return { over: b.scrollWidth - b.clientWidth, out: r.right - a.right, hit }; })()`);
    ok(cut.over <= 1 && cut.out <= 1 && !cut.hit, `${w} px: thanh slide không tràn, không chồng chữ`, cut);
    if (w !== 1440) await themes(`deck-${w}`);
  }
  await t.ev(`i18n.setLang ? i18n.setLang("en") : 0`);
  const en = await t.ev(`["Đang thiết kế", "Đang viết sản phẩm", "Dữ kiện và nguồn", "Ảnh có giấy phép", "{n} dữ kiện",
    "Đã có {n} slide · đang viết tiếp", "Đã có {n} slide · chưa viết xong", "Mốc thời gian và số liệu",
    "Bối cảnh và con người", "Trưởng nhóm đã bắt đầu viết"].filter((k) => !dict.VI2EN[k])`);
  ok(!en.length, "mọi chữ mới có bản tiếng Anh", en);
  const note = await t.ev(`dict.RULES_EN.some(([re]) =>
    re.test("Orchestra · 3 model · trưởng nhóm Opus 5.5 thiết kế và viết"))`);
  ok(note, "dòng ghi chú lúc bắt đầu có bản tiếng Anh");
} catch (e) { ok(false, "lỗi khi chạy", e.stack); await t.shot("liveteam-fail").catch(() => {}); }
const errs = t.logs.filter((l) => !/ResizeObserver loop|favicon/.test(l));
ok(!errs.length, "không có lỗi JS trên trang", errs);
console.log(`${pass}/${pass + fail} đạt`);
t.close(); srv.close(); bundle.remove();
process.exit(fail ? 1 : 0);
