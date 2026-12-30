// Lượt đã xong của Levitate gấp lại một dòng, bằng thành phần THẬT (AgentTurn) đóng gói bằng webpack trong Chrome ẩn,
// với đúng CSS của trang /code và của Prism:
// - Lúc đang làm: việc hiện tại và hai việc kế tiếp, số tệp là một dòng lớn dần. Xong: một dòng, không còn hàng nào.
// - Bấm thì mở tệp (8 hàng rồi "Hiện thêm"), việc; bấm lần nữa thì đóng. Phần hỏng hay dở dang ở lại không cần bấm.
// - Không giật: đang đọc phía trên thì dòng đang đọc đứng yên; ở đáy thì vẫn ở đáy; đang bôi chọn chữ thì đợi.
// - Tải lại (vẽ lại từ đầu với lượt đã lưu) giống hệt lúc vừa xong. Thứ tự mở lúc đang chạy thì ở lại mở.
// Chạy tay: node tests/ui/levitate-fold.mjs   SHOTS=<thư mục>: giữ ảnh.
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
const J = JSON.stringify;
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { AgentTurn } from "./ui/codespace/turn";
import { I18n } from "./ui/i18n";
import { usePref } from "./ui/store";
import { applyHostTheme } from "./ui/codespace/hosttheme";
Object.assign(window, { applyHostTheme, reviewed: [] });
function App() {
  const [o, set] = useState({ n: null, live: false, key: 0 });
  [, window.setLang] = usePref("uilang", "vi");
  window.put = (p) => set((x) => ({ ...x, ...p }));
  return <div className="cs-root"><I18n />
    <div data-testid="autoscroll-viewport" className="cs-scroll" style={{ height: "100vh", overflow: "auto" }}>
      <div className="cs-col" style={{ maxWidth: 740, margin: "0 auto", padding: "24px 20px" }}>
        {o.n && <div className="cs-turn" key={o.key}><AgentTurn n={o.n} live={o.live} onAnswer={async () => ""}
          say={() => {}} view="normal" sid={5} onReview={(p) => window.reviewed.push(p)} /></div>}
      </div></div></div>;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;
`);
const read = (fs1) => fs1.map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");
const CSS = read(["app/_shell/tokens.css", "app/_shell/globals.css", "public/code-space/adapter/type.css",
  "public/code-space/adapter/structure.css", "public/code-space/adapter/frame.css",
  "vendor/obsidian-prism/style.css"])
  // Màu của Levitate do Prism đặt lúc chạy; trang này không chạy Prism nên đặt sẵn một bộ sáng và một bộ tối.
  + `html{--background:#fff;--foreground:#1f2328;--card:#fff;--border:#e5e7eb;--secondary-foreground:#40464d;
    --muted-foreground:#656d76;--success:#1a7f37;--warning:#9a6700}
  html[data-theme="dark"]{--background:#101010;--foreground:#ddd;--card:#191919;--border:#2a2a2a;
    --secondary-foreground:#bbb;--muted-foreground:#8c8c8c;--success:#4ac26b;--warning:#d4a72c}
  body{background:var(--background);color:var(--foreground)}`;
const srv = http.createServer((q, r) => {
  const { pathname } = new URL(q.url, "http://x");
  const file = pathname.startsWith("/b/") ? path.join(bundle.dir, path.basename(pathname))
    : /^\/(code-space\/)?fonts\/[\w.-]+$/.test(pathname) ? path.join("public", pathname) : null;
  if (file && fs.existsSync(file)) {
    r.writeHead(200, { "content-type": file.endsWith(".js") ? "text/javascript" : "font/woff2" });
    return r.end(fs.readFileSync(file));
  }
  if (pathname.startsWith("/api/")) { r.writeHead(200, { "content-type": "application/json" }); return r.end("{}"); }
  r.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  r.end(`<!doctype html><html lang="vi" data-theme="light" data-code-space data-ag-cs-style=""><meta charset="utf-8">
<link rel="stylesheet" href="/code-space/fonts/fonts.css"><style>${CSS}</style>
<body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
});
await new Promise((y) => srv.listen(0, "127.0.0.1", y));
const t = await openChrome({ port: Number(process.env.CDP_PORT ?? 9640), name: `levfold-${process.pid}`,
  shots: process.env.SHOTS });

// ---------------------------------------------------------------- lượt mẫu
let seq = 0;
const tool = (name, input, o = {}) => ({ k: "tool", id: `t${++seq}`, name, input, done: true, ok: true, ...o });
const edits = (k) => Array.from({ length: k }, (_, i) => tool("edit_file", { path: `src/phan-${i + 1}/trang.tsx` },
  { diff: { path: `src/phan-${i + 1}/trang.tsx`, add: 12 + i, del: i, patch: "" } }));
const text = (k) => ({ k: "text", text: Array.from({ length: k },
  (_, i) => `Đoạn ${i + 1}. Trang đặt bàn giờ có đủ lịch, số khách và lời nhắn, chữ và nút vừa ở mọi cỡ màn.`).join("\n\n") });
const plan = (done, total, cur) => Array.from({ length: total }, (_, i) => ({ content: `Việc số ${i + 1}: chỉnh trang`,
  status: i < done ? "completed" : i === done && cur ? "in_progress" : "pending" }));
const node = (o) => ({ id: 1, parent: 0, user: "x", atts: [], ai: "", mode: "code", done: true, time: Date.now() - 1e5,
  took: 120000, ...o });
const put = async (n, live, o = {}) => {
  await t.ev(`window.put(${J({ n, live, ...o })})`); await t.ev("new Promise((y) => requestAnimationFrame(() => y(1)))");
  await sleep(120);
};
const see = () => t.ev(`(() => { const q = (s) => [...document.querySelectorAll(s)].filter((e) => e.offsetWidth);
  const l = q('[data-testid="cs-fold-line"]')[0]; return { line: l?.innerText.trim() ?? null,
    high: q(".cs-fold-h")[0]?.offsetHeight ?? 0, open: l?.getAttribute("aria-expanded") ?? null,
    files: q(".cs-changed-row").length, plan: q('[data-testid="step-plan-item"]').length,
    tools: q(".cs-tools-g").length, rest: q('[data-testid="cs-fold-rest"]').map((e) => e.innerText).join(),
    lines: q('[data-testid="cs-fold"]').length, live: q('[data-testid="cs-files-live"]').map((e) => e.innerText)[0] ?? null,
    more: q('[data-testid="cs-files-more"]').map((e) => e.innerText)[0] ?? null,
    over: document.querySelector(".cs-col").scrollWidth > document.querySelector(".cs-col").clientWidth }; })()`);
const click = (tid) => t.ev(`(document.querySelector('[data-testid="${tid}"]').click(), 1)`).then(() => sleep(150));
const vp = `document.querySelector('[data-testid="autoscroll-viewport"]')`;

try {
  await t.size(1440, 900);
  await t.P("Page.navigate", { url: `http://127.0.0.1:${srv.address().port}` });
  if (!(await t.until("window.ready", 15000))) throw new Error("không dựng được: " + t.logs.join(" | "));
  await t.ev(`window.applyHostTheme("light")`);

  const steps = [{ k: "text", text: "Tôi xem lại trang rồi sửa từng phần." }, ...edits(17), text(40)];
  const live = node({ steps, plan: plan(4, 10, true), done: false });
  const done = node({ steps, plan: plan(10, 10) });
  await put(live, true);
  let s = await see();
  ok(s.plan === 3 && s.files === 0 && s.live?.startsWith("17 tệp đã đổi") && s.lines === 0,
    "đang làm: ba việc quanh việc hiện tại, tệp là một dòng đếm", s);
  if (process.env.SHOTS) await t.shot("fold-live-1440");

  // Đang đọc phía trên: đoạn đang nhìn đứng yên.
  await t.ev(`${vp}.scrollTop = 420`); await sleep(100);
  ok((await t.ev(`${vp}.scrollTop`)) === 420, "luồng đủ dài để cuộn");
  const spot = `(() => { const top = ${vp}.getBoundingClientRect().top;
    const e = window.__spot ??= [...document.querySelectorAll(".cs-md p")].find((x) => x.getBoundingClientRect().top > top);
    return Math.round(e.getBoundingClientRect().top * 10) / 10; })()`;
  const before = await t.ev(spot);
  await put(done, false);
  const after = await t.ev(spot);
  ok(Math.abs(before - after) <= 1, "đang đọc phía trên: chữ đứng yên khi lượt gấp lại", { before, after });
  s = await see();
  ok(s.line === "17 tệp đã đổi · 10 việc đã xong" && s.high === 28 && s.lines === 1 && !s.files && !s.plan && !s.tools,
    "xong: một dòng 28px, không còn hàng nào đứng", s);
  const acts = () => t.ev(`[...document.querySelectorAll(".cs-fold-h > .cs-fold-a")].map((e) => { const c = getComputedStyle(e);
    return [c.fontSize, c.fontWeight, c.color, e.innerText].join("|"); })`);
  let a = await acts();
  ok(a.length === 2 && a[0].replace("Xem lại", "") === a[1].replace("Đưa lên web", ""), "hai nút cuối dòng cùng một kiểu chữ", a);
  if (process.env.SHOTS) { await t.ev(`${vp}.scrollTop = 1e6`); await sleep(100); await t.shot("fold-done-1440"); }
  const first = s;
  await put(done, false, { key: 1 });
  s = await see();
  ok(J(s) === J(first), "tải lại: giống hệt lúc vừa xong", { s, first });

  // Mở và đóng.
  await t.ev(`${vp}.scrollTop = 1e6`);
  await click("cs-fold-line");
  s = await see();
  ok(s.files === 8 && s.more === "Hiện thêm 9 tệp" && s.plan === 10 && s.open === "true", "bấm: tám tệp đầu, đủ việc", s);
  await click("cs-files-more");
  ok((await see()).files === 17, "Hiện thêm: đủ mười bảy tệp");
  await t.ev(`document.querySelectorAll(".cs-changed-row")[2].click()`);
  await click("changed-files-card-review");
  ok(J(await t.ev("window.reviewed")) === J(["src/phan-3/trang.tsx", "src/phan-1/trang.tsx"]),
    "hàng tệp và Xem lại mở đúng tệp", await t.ev("window.reviewed"));
  if (process.env.SHOTS) { await t.ev(`${vp}.scrollTop = 1e6`); await sleep(100); await t.shot("fold-open-1440"); }
  await click("cs-fold-line");
  s = await see();
  ok(!s.files && !s.plan && s.open === "false", "bấm lần nữa thì đóng hết", s);

  // Ở đáy thì vẫn ở đáy.
  await put(live, true, { key: 2 });
  await t.ev(`${vp}.scrollTop = 1e6`); await sleep(100);
  await put(done, false);
  const gap = await t.ev(`${vp}.scrollHeight - ${vp}.scrollTop - ${vp}.clientHeight`);
  ok(gap <= 1, "đang ở đáy: gấp xong vẫn ở đáy", gap);

  // Đang bôi chọn chữ trong phần sắp gấp: đợi tới lúc bỏ chọn.
  await put(live, true, { key: 3 });
  await t.ev(`(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector(".cs-tools-g .cs-group-l"));
    const g = getSelection(); g.removeAllRanges(); g.addRange(r); })()`);
  await put(done, false);
  s = await see();
  ok(s.lines === 0 && s.tools > 0 && (await t.ev("getSelection().toString()")).includes("17"),
    "đang bôi chọn: phần đó ở lại, chữ chọn không mất", s);
  await t.ev("getSelection().removeAllRanges()"); await sleep(200);
  ok((await see()).lines === 1 && (await see()).plan === 0, "bỏ chọn thì gấp");

  // Người dùng tự mở danh sách lúc đang chạy.
  await put(live, true, { key: 4 });
  await click("cs-plan-count");
  ok((await see()).plan === 10, "đang làm: bấm số đếm thì mở đủ danh sách");
  await put(done, false);
  s = await see();
  ok(s.open === "true" && s.plan === 10, "tự mở lúc đang chạy thì xong vẫn mở", s);

  // Hỏng và dở dang.
  const bad = node({ plan: plan(7, 10), stopped: true, steps: [...edits(17),
    tool("bash", { command: "npm test" }, { ok: false, output: "2 bài thử hỏng" }),
    tool("bash", { command: "npm run build" }, { ok: false, output: "lỗi" }), { k: "text", text: "Còn hai chỗ chưa xong." }] });
  await put(bad, false, { key: 5 });
  s = await see();
  ok(s.line === "2 bước lỗi · 7/10 việc · 17 tệp đã đổi" && !s.files, "phần hỏng nói trước", s);
  a = await acts();
  ok(a.length === 1 && a[0].endsWith("Xem lại"), "lượt còn dở: chưa mời đưa lên web", a);
  ok(/npm test/.test(s.rest) && /npm run build/.test(s.rest) && /Việc số 8/.test(s.rest) && !/Việc số 7/.test(s.rest),
    "hàng hỏng và việc chưa xong ở lại, việc đã xong thì không", s.rest);
  if (process.env.SHOTS) await t.shot("fold-bad-1440");

  // Ba bề ngang, hai giao diện, hai ngôn ngữ.
  for (const [lang, theme, w] of [["vi", "dark", 1024], ["en", "light", 390], ["en", "dark", 390]]) {
    await t.size(w, 844); await t.theme(theme);
    await t.ev(`window.applyHostTheme(${J(theme)}); window.setLang(${J(lang)})`); await sleep(300);
    for (const [k, n] of [["bad", bad], ["done", done]]) {
      await put(n, false, { key: `${w}${theme}${k}` });
      if (k === "done") { await click("cs-fold-line"); await t.ev(`${vp}.scrollTop = 1e6`); await sleep(100); }
      s = await see();
      const cut = await t.ev(`(() => { const e = document.querySelector(".cs-fold-l"); return e.scrollWidth > e.clientWidth; })()`);
      ok(!s.over && s.lines === 1 && !cut, `không tràn, dòng đọc đủ chữ: ${lang} ${theme} ${w} ${k}`, { ...s, cut });
      if (lang === "en") ok(s.line === (k === "bad" ? "2 steps failed · 7/10 tasks · 17 files changed"
        : "17 files changed · 10 tasks done"), "tiếng Anh", s.line);
      if (process.env.SHOTS) await t.shot(`fold-${k}-${lang}-${theme}-${w}`);
    }
  }
  ok(!t.logs.length, "không có lỗi trong trang", t.logs);
} finally {
  t.close(); srv.close(); bundle.remove();
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
