// Thanh thư mục của phiên Levitate trong Synchro Desktop, không cần máy chủ: thành phần giao diện THẬT (CodeDesk) và
// đường gửi lượt THẬT (streamAgent, wsStatus) đóng gói bằng webpack trong Chrome ẩn; app do tests/lib/deskfake.mjs
// đóng vai, API do bài kiểm đóng vai và ghi lại mọi yêu cầu.
// - Mở thư mục ở phiên chưa có gì thì tạo phiên theo tên thư mục; phiên đang có hội thoại thì mở phiên mới.
// - Tách bản riêng, nhập về (kể cả xung đột), bỏ; đang chạy thì khóa. Khung của app mở đúng tên.
// - Lượt của phiên có thư mục gửi kèm đúng máy; phiên không có thư mục thì không gửi và vẫn hỏi workspace đám mây.
// - Trang ngoài app không có gì.
// Chạy tay: node tests/ui/code-desk.mjs   SHOTS=<thư mục>: giữ ảnh.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { deskFake } from "../lib/deskfake.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 500));
};
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { CodeDesk } from "./ui/codespace/desk/codedesk";
import { streamAgent, wsStatus } from "./ui/wsclient";
import { I18n } from "./ui/i18n";
import { usePref } from "./ui/store";
import { applyHostTheme } from "./ui/codespace/hosttheme";
window.applyHostTheme = applyHostTheme;
window.wsStatus = wsStatus;
window.turn = async (sid) => {
  const got = [];
  try { await streamAgent({ sid, text: "x" }, (e) => got.push(e.t), new AbortController().signal); }
  catch (e) { return { err: e.message, status: e.status }; }
  return { got };
};
window.__say = []; window.__made = []; window.__ask = [];
function App() {
  const [o, set] = useState({ sid: null, used: false, busy: false });
  [, window.setLang] = usePref("uilang", "vi");
  window.put = (p) => set((x) => ({ ...x, ...p }));
  return <div className="cs-root"><I18n /><CodeDesk {...o} say={(m) => window.__say.push(m)}
    ask={(m) => window.__ask.push(m)}
    create={(id, title) => { window.__made.push([id, title]); set((x) => ({ ...x, sid: id, used: false })); }} />
    <div className="cs-split" /></div>;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "ui/styles/toprow.css", "ui/styles/desktop.css", "public/code-space/adapter/structure.css",
  "public/code-space/prism/style.css", "ui/codespace/desk/codedesk.css"]
  .map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");

const sent = [];
let known = [];
const srv = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  let raw = ""; for await (const c of req) raw += c;
  if (u.pathname.startsWith("/b/") || u.pathname.startsWith("/fonts/")) {
    const f = u.pathname.startsWith("/b/") ? path.join(bundle.dir, u.pathname.slice(3))
      : path.join("public", u.pathname);
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": f.endsWith(".js") ? "text/javascript" : "font/woff2" });
    return res.end(fs.readFileSync(f));
  }
  if (u.pathname.startsWith("/api/")) {
    const j = raw ? JSON.parse(raw) : null;
    sent.push({ m: req.method, p: u.pathname, j });
    if (u.pathname === "/api/agent") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      return res.end(`event: run\ndata: {"running":true}\n\nevent: done\ndata: {"s":1}\n\n`);
    }
    res.writeHead(200, { "content-type": "application/json" });
    if (u.pathname === "/api/ws") return res.end(JSON.stringify({ available: false, reason: "đám mây tắt" }));
    if (req.method === "GET") return res.end(JSON.stringify({ folders: known }));
    if (req.method === "DELETE") known = known.filter((f) => f.id !== u.searchParams.get("id"));
    return res.end(JSON.stringify({ ok: true, folder: { ...j?.folder, id: j?.id ?? j?.folder?.id, device: "dk_1",
      deviceName: "MacBook Air", files: 0, at: 1, fresh: { added: 0, changed: 0, removed: 0 } } }));
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><html lang="vi" data-theme="light"><meta charset="utf-8"><style>${CSS}</style>
    <body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const t = await openChrome({ base, port: 9741, name: "code-desk", shots: process.env.SHOTS });
const J = JSON.stringify;
const bar = () => t.ev(`document.querySelector(".cdk-bar")?.innerText.replace(/\\s+/g, " ").trim() ?? null`);
const press = async (name) => {
  const done = await t.ev(`(() => { const b = [...document.querySelectorAll(".cdk-bar button")]
    .find((x) => (x.getAttribute("aria-label") || x.innerText).trim() === ${J(name)});
    if (!b || b.disabled) return false; b.click(); return true; })()`);
  await sleep(250);
  return done;
};
const said = () => t.ev(`window.__say.splice(0)`);
const calls = (n) => t.ev(`window.__deskCalls.filter((c) => c[0] === ${J(n)}).map((c) => c[1])`);
const FOLDER = { id: "f1", name: "ung-dung", path: "/Users/demo/ung-dung", mode: "rw" };

try {
  await t.size(1440, 900);
  const fake = await t.P("Page.addScriptToEvaluateOnNewDocument", { source: deskFake({ turn: true,
    shell: { panel: null, panels: ["terminal", "files", "diff"], fullscreen: false } }) });
  await t.P("Page.navigate", { url: base });
  ok(await t.until(`window.ready && !!document.querySelector(".cdk-bar")`), "thanh hiện trong app");
  await sleep(300);
  let b = await bar();
  ok(b.includes("Mở thư mục") && b.includes("Đang chạy trên đám mây"), "chưa có thư mục: nói rõ đang chạy ở đâu", b);
  ok(b.includes("Terminal") && !b.includes("Thay đổi"), "chưa có thư mục thì không có nút Thay đổi", b);
  await t.ev(`window.applyHostTheme("light")`); await sleep(150);
  if (process.env.SHOTS) await t.shot("bar-empty-vi-light-1440");

  // Người dùng đóng hộp chọn: không tạo phiên nào.
  await press("Mở thư mục");
  ok((await t.ev("window.__made.length")) === 0, "đóng hộp chọn thư mục thì không tạo phiên");
  await t.ev(`window.__deskPick = ${J(FOLDER)}`);
  await press("Mở thư mục");
  await sleep(400);
  const [id, title] = (await t.ev("window.__made"))[0] ?? [];
  ok(title === "ung-dung", "phiên mới mang tên thư mục", title);
  ok((await calls("addFolder")).at(-1)[0] === `code-${id}`, "quyền thư mục gắn đúng phiên vừa tạo");
  ok((await said()).join().includes("ung-dung"), "báo phiên làm việc trong thư mục nào");
  ok((await calls("setView")).at(-1)[0].chat === `code-${id}`, "khung của app đi theo phiên đang mở");
  b = await bar();
  ok(b.includes("ung-dung") && b.includes("Tệp") && !b.includes("Mở thư mục"), "thanh hiện thư mục và khung Tệp", b);

  const chat = `code-${id}`;
  const code = (o) => t.ev(`window.__deskCode[${J(chat)}] = ${J(o)}; window.__deskCodeEmit(${J(chat)})`);
  await code({ git: true, branch: "main", files: 3, add: 24, del: 7 });
  await sleep(200);
  b = await bar();
  ok(b.includes("main") && b.includes("+24") && b.includes("−7"), "nhánh và số dòng đổi tới ngay", b);
  await press("Thay đổi");
  ok((await calls("togglePanel")).at(-1)[0] === "diff", "nút Thay đổi mở đúng khung");
  ok(await t.ev(`document.querySelector('.cdk-side[aria-label="Thay đổi"]').getAttribute("aria-pressed") === "true"`),
    "nút sáng khi khung đang mở");

  // Khung Xcode: nút chỉ có khi app báo thư mục có dự án; "Sửa lỗi này" vào đúng phiên đang mở.
  ok(!(await bar()).includes("Xcode"), "thư mục không có dự án Xcode thì không có nút");
  await t.ev(`window.__deskSet({ shell: { panels: ["terminal", "files", "diff", "simulator"] } })`); await sleep(150);
  ok((await bar()).includes("Xcode") && await press("Xcode"), "có dự án: nút Xcode hiện và bấm được");
  ok((await calls("togglePanel")).at(-1)[0] === "simulator", "nút mở khung Xcode");
  await t.ev(`window.__deskCompose({ text: "sửa A", send: true, chat: ${J(chat)} });
    window.__deskCompose({ text: "phiên khác", send: true, chat: "code-1" });
    window.__deskCompose({ text: "chưa gửi", send: false, chat: ${J(chat)} })`);
  ok((await t.ev("window.__ask")).join() === "sửa A", "chỉ gửi tin dành cho phiên đang mở", await t.ev("window.__ask"));

  // Xem trước trang web, màn hình máy Mac, máy chủ MCP của phiên.
  await t.ev(`window.__deskSet({ shell: { panels: ["terminal", "files", "diff", "simulator", "preview",
    "computer"] } });
    window.__mcp = [{ id: "db", name: "Kho dữ liệu", on: false, tools: 3 }, { id: "x", name: "Hỏng", on: true, tools: 0,
      error: "không chạy được" }];
    window.synchroDesktop.plugins = async () => structuredClone(window.__mcp);
    window.synchroDesktop.setPlugin = async (c, id, on) => { window.__mcpSet = [c, id, on];
      window.__mcp.find((p) => p.id === id).on = on; }`);
  await t.ev(`window.__mcp[1].on = false`);
  await sleep(150);
  ok(await press("Xem trước") && (await calls("togglePanel")).at(-1)[0] === "preview", "nút mở khung Xem trước");
  await press("Thêm");
  b = await t.ev(`document.querySelector(".cdk-right").innerText`);
  ok(/Kho dữ liệu\s+3 công cụ/.test(b) && /Hỏng\s+Lỗi/.test(b), "menu Thêm có máy chủ MCP của máy", b);
  await t.ev(`document.querySelector(".cdk-plug").click()`); await sleep(150);
  ok(J(await t.ev("window.__mcpSet")) === J([chat, "db", true]), "bật máy chủ MCP đúng phiên này");
  ok(await t.ev(`document.querySelector(".cdk-plug").getAttribute("aria-checked") === "true"`), "công tắc đổi ngay");
  await t.ev(`document.querySelector(".cdk-right .cdk-item").click()`); await sleep(150);
  ok((await calls("togglePanel")).at(-1)[0] === "computer" && !(await t.ev(`!!document.querySelector(".cdk-menu")`)),
    "mở khung Màn hình rồi đóng menu");

  // Bản riêng.
  await t.ev(`window.__deskTree = (chat, op) => {
    const f = window.__deskFs.folders[chat][0];
    if (op === "on") { f.path = "/Users/demo/.synchro/worktrees/x";
      f.tree = { branch: "levitate/x", from: ${J(FOLDER.path)} }; window.__deskEmit(chat); return { done: true, left: 2 }; }
    if (window.__clash) return { done: false, clash: ["src/a.ts", "b.ts"] };
    if (window.__no) return { done: false };
    f.path = ${J(FOLDER.path)}; delete f.tree; window.__deskEmit(chat);
    return op === "merge" ? { done: true, files: 4, kept: null } : { done: true }; }`);
  await press("main");
  if (process.env.SHOTS) await t.shot("bar-branch-vi-light-1440");
  ok(await press("Tách bản riêng"), "tách được bản riêng");
  ok((await said()).join().includes("2 tệp chưa commit"), "nói rõ phần chưa commit không theo sang bản riêng");
  b = await bar();
  ok(b.includes("Bản riêng"), "thanh cho biết đang ở bản riêng", b);
  await press("Bản riêng");
  await t.ev("window.__clash = true");
  await press("Nhập về");
  ok((await said()).join().includes("src/a.ts, b.ts"), "xung đột thì nêu tên tệp");
  await t.ev("window.__clash = false; window.__no = true");
  await press("Bản riêng"); await press("Nhập về");
  ok((await said()).length === 0, "người dùng bấm Hủy ở hộp gốc thì không báo gì");
  await t.ev("window.__no = false");
  await t.ev("window.put({ busy: true })");
  await press("Bản riêng");
  ok((await press("Nhập về")) === false, "đang chạy lượt thì chưa nhập về được");
  await t.ev("window.put({ busy: false })");
  await sleep(100);
  await press("Nhập về");
  ok((await said()).join().includes("4 tệp về, chưa commit"), "nhập về xong thì báo số tệp");
  await t.ev(`document.querySelector(".cdk-main").click()`); await sleep(150);
  ok(await t.ev(`!!document.querySelector(".cdk-menu")`), "bảng thư mục mở");
  await t.ev(`document.querySelector(".cdk-menu button").focus()`);
  await t.key("Escape", "Escape", 27); await sleep(150);
  ok(await t.ev(`!document.querySelector(".cdk-menu")`), "Escape đóng bảng");

  // Gửi lượt.
  sent.length = 0;
  let r = await t.ev(`window.turn(${id})`);
  ok(r.got?.join() === "run,end" && sent.find((x) => x.p === "/api/agent").j.desktop?.device === "dk_1",
    "lượt của phiên có thư mục gửi kèm đúng máy", { r, sent });
  ok((await t.ev(`window.wsStatus(${id})`)).available === true, "workspace đám mây tắt vẫn chạy được trên máy");
  sent.length = 0;
  r = await t.ev("window.turn(99)");
  ok(r.got && !("desktop" in sent.find((x) => x.p === "/api/agent").j), "phiên không có thư mục không gửi máy nào");
  ok((await t.ev("window.wsStatus(99)")).available === false, "phiên đám mây vẫn hỏi workspace");
  await t.ev("window.synchroDesktop.turn = async () => null");
  sent.length = 0;
  r = await t.ev(`window.turn(${id})`);
  ok(r.status === 503 && !sent.some((x) => x.p === "/api/agent"),
    "app chưa nối máy chủ: báo lỗi, không lặng lẽ chạy trên đám mây", { r, sent });

  // Phiên đã có hội thoại: mở thư mục thì sang phiên mới, phiên cũ còn nguyên.
  await t.ev(`window.put({ sid: 500, used: true }); window.__made.length = 0;
    window.__deskPick = ${J({ ...FOLDER, id: "f2", name: "khac", path: "/Users/demo/khac" })}`);
  await sleep(250);
  await press("Mở thư mục");
  await sleep(300);
  ok((await t.ev("window.__made"))[0]?.[0] !== 500 && !(await t.ev(`window.__deskFs.folders["code-500"]`)),
    "phiên đang dở không bị đổi chỗ làm việc");

  // Máy mất quyền: máy chủ còn nhớ tên thư mục.
  known = [{ ...FOLDER, id: "old", name: "du-an-cu", device: "dk_1", deviceName: "MacBook Air", secrets: false,
    files: null, truncated: false, at: null, fresh: { added: 0, changed: 0, removed: 0 } }];
  await t.ev(`window.put({ sid: 600, used: true })`);
  ok(await t.until(`document.querySelector(".cdk-bar").innerText.includes("du-an-cu")`, 4000), "nói rõ mất quyền", await bar());
  await t.ev(`window.__deskPick = ${J({ ...FOLDER, id: "f3", name: "du-an-cu" })}; window.__made.length = 0`);
  await press("Chọn lại thư mục"); await sleep(400);
  ok((await t.ev("window.__made.length")) === 0 && (await t.ev(`!!window.__deskFs.folders["code-600"]?.length`)),
    "chọn lại thì ở nguyên phiên đó");
  ok(!known.length, "dòng cũ trên máy chủ được bỏ");

  // Ngắt.
  known = [];
  await t.ev(`window.put({ sid: ${id}, used: true }); window.__say.length = 0`); await sleep(300);
  await t.ev(`document.querySelector(".cdk-main").click()`); await sleep(100);
  await press("Ngắt kết nối"); await sleep(400);
  ok((await bar()).includes("Mở thư mục"), "ngắt xong trở lại chạy trên đám mây", await bar());

  // Ảnh và bố cục: hai ngôn ngữ, hai giao diện, ba bề ngang.
  await t.ev(`window.__deskFs.folders[${J(chat)}] = [${J({ ...FOLDER, name: "mot-du-an-co-ten-that-dai-de-thu-bo-cuc" })}];
    window.__deskEmit(${J(chat)})`);
  await code({ git: true, branch: "tinh-nang/ten-nhanh-cung-rat-dai-de-thu", files: 12, add: 1240, del: 387 });
  await t.ev(`window.__deskSet({ pending: 2 })`);
  for (const [lang, theme, w] of [["vi", "light", 1440], ["vi", "dark", 768], ["en", "light", 768], ["en", "dark", 390],
    ["vi", "light", 390]]) {
    await t.size(w, 700); await t.theme(theme);
    await t.ev(`window.applyHostTheme(${J(theme)})`); await t.ev(`window.setLang(${J(lang)})`); await sleep(350);
    const over = await t.ev(`(() => { const b = document.querySelector(".cdk-bar"); const r = [...b.querySelectorAll(
      ".cdk-btn")].map((e) => e.getBoundingClientRect()); return { page: document.documentElement.scrollWidth > innerWidth,
      bar: b.scrollWidth > b.clientWidth + 1, hit: r.some((x, i) => i && x.left < r[i - 1].right - 1),
      cut: [...b.querySelectorAll(".cdk-side")].filter((e) => e.scrollWidth > e.clientWidth + 1).length }; })()`);
    ok(!over.page && !over.bar && !over.hit && !over.cut, `không tràn, không đè: ${lang} ${theme} ${w}`, over);
    if (lang === "en") ok(!/[ăâđêôơưạảấầậếềệịọốồộớợụứừựỳ]/i.test(await t.ev(`[...document.querySelectorAll(
      ".cdk-bar button:not(.cdk-main):not(.cdk-branch)")].map((e) => e.getAttribute("aria-label") + e.innerText).join(" ")`)),
    "tiếng Anh không sót chữ Việt");
    for (const k of ["branch", "main", "more"]) {
      await t.ev(`document.querySelector(".cdk-${k}").click()`); await sleep(150);
      ok(await t.ev(`(() => { const r = document.querySelector(".cdk-menu").getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth; })()`), `bảng ${k} nằm trong màn: ${lang} ${w}`);
      if (process.env.SHOTS) await t.shot(`bar-${lang}-${theme}-${w}-${k}`);
      await t.ev(`document.querySelector(".cdk-${k}").click()`); await sleep(100);
    }
  }
  ok(!t.logs.length, "không có lỗi trong trang", t.logs);

  // Trình duyệt thường: mã gửi lượt không thêm gì.
  await t.P("Page.removeScriptToEvaluateOnNewDocument", { identifier: fake.identifier });
  await t.P("Page.navigate", { url: `${base}/?web` });
  await t.until(`location.search === "?web" && window.ready`); await sleep(200);
  sent.length = 0;
  r = await t.ev("window.turn(99)");
  ok(r.got && !("desktop" in sent.find((x) => x.p === "/api/agent").j), "ngoài app: lượt gửi như cũ");
} finally {
  t.close(); srv.close(); bundle.remove();
}
console.log(`\n${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
