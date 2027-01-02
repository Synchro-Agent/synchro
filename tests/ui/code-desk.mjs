// Levitate trong Synchro Desktop, không cần máy chủ: thanh ngữ cảnh dưới ô soạn, nhóm nút đầu khung, khung bên phải và
// chỗ đặt khung của app THẬT (DeskBar, HeadTools, PaneHost, useSlot) cùng đường gửi lượt THẬT (streamAgent, wsStatus)
// đóng gói bằng webpack trong Chrome ẩn; app do tests/lib/deskfake.mjs đóng vai, API do bài kiểm đóng vai và ghi lại
// mọi yêu cầu.
// - Mở thư mục ở phiên chưa có gì thì tạo phiên theo tên thư mục; phiên đang có hội thoại thì mở phiên mới.
// - Tách bản riêng, nhập về (kể cả xung đột), bỏ; đang chạy thì khóa.
// - Khung của app nằm đúng trong khung bên phải của trang, nhường menu và hộp thoại; app bản cũ mở ở cột riêng.
// - Lượt của phiên có thư mục gửi kèm đúng máy; phiên không có thư mục thì báo máy đang mở
//   (không kèm thư mục) và vẫn hỏi workspace đám mây.
// - Trang ngoài app không có gì.
// Chạy tay: node tests/ui/code-desk.mjs   SHOTS=<thư mục>: giữ ảnh.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { openChrome, sleep } from "../lib/cdp.mjs";
import { deskFake } from "../lib/deskfake.mjs";
import { loadTs } from "../lib/ts.mjs";
import { bundleUi } from "../lib/uibundle.mjs";

const { agentfold: { foldAgentEvent } } = await loadTs(["agentfold"]);

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 500));
};
const bundle = await bundleUi(`
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { DeskBar, DeskFrame } from "./ui/codespace/desk/deskbar";
import { useMacPanes } from "./ui/codespace/desk/macpanes";
import { useWorkspace } from "./ui/codespace/panes";
import { PaneHost } from "./ui/codespace/frame/panehost";
import { HeadTools } from "./ui/codespace/frame/headtools";
import { AgentTurn } from "./ui/codespace/turn";
import { streamAgent, wsStatus } from "./ui/wsclient";
import { I18n, useLangVer } from "./ui/i18n";
import { usePref } from "./ui/store";
import { applyHostTheme, setHostTheme } from "./ui/codespace/hosttheme";
window.applyHostTheme = applyHostTheme; window.setHostTheme = setHostTheme;
window.wsStatus = wsStatus;
window.turn = async (sid) => {
  const got = [];
  try { await streamAgent({ sid, text: "x" }, (e) => got.push(e.t), new AbortController().signal); }
  catch (e) { return { err: e.message, status: e.status }; }
  return { got };
};
window.__say = []; window.__made = []; window.__ask = []; window.__seed = [];
const say = (m) => window.__say.push(m);
function App() {
  const [o, set] = useState({ sid: null, used: false, busy: false });
  [, window.setLang] = usePref("uilang", "vi");
  useLangVer();
  window.put = (p) => set((x) => ({ ...x, ...p }));
  const create = (id, title) => { window.__made.push([id, title]); set((x) => ({ ...x, sid: id, used: false })); };
  const ensureSid = () => o.sid ?? (create(77, ""), 77);
  const mac = useMacPanes(o.sid);
  const w = useWorkspace({ sid: o.sid, ensureSid, say, fills: false, mac });
  window.w = w;
  const c = { sid: o.sid, ensureSid, busy: o.busy, step: null, perm: { mode: "ask", set: () => {} }, desk: true,
    folder: mac.folder, narrow: false, say, send: () => {}, seed: () => {}, stop: () => {}, go: () => {},
    openPane: w.show, openSettings: () => {} };
  return <div className="cs-root"><I18n />
    <DeskFrame sid={o.sid} ask={(m) => window.__ask.push(m)} seed={(m) => window.__seed.push(m)} />
    <section className="cs-cols"><main className="cs-mainbody">
      <header className="cs-head"><div className="cs-head-lead" /><div className="cs-tools">
        <HeadTools w={w} sid={o.sid} rail={false} onRail={() => {}} /></div></header>
      <div style={{ flex: 1 }}>{o.turn && <div className="cs-turn-test"><AgentTurn n={o.turn} live={!!o.live}
        onAnswer={async () => ""} say={() => {}} view={o.view ?? "normal"} sid={o.sid} /></div>}</div>
      <div className="cs-dock"><DeskBar c={c} w={w} used={o.used} create={create} /></div>
    </main><PaneHost w={w} c={c} onFix={() => {}} rail={false} over={false} /></section></div>;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "ui/styles/toprow.css", "ui/styles/desktop.css", "public/code-space/adapter/structure.css", "public/code-space/adapter/frame.css",
  "vendor/obsidian-prism/style.css", "ui/codespace/desk/codedesk.css", "ui/codespace/desk/macsteps.css"]
  .map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n")
  // Màu của Levitate do Prism đặt lúc chạy; trang này không chạy Prism nên đặt sẵn một bộ sáng và một bộ tối.
  + `html,body,#app{height:100%;margin:0} html{--background:#fff;--foreground:#1f2328;--popover:#fff;--border:#e5e7eb;--secondary:#eaeef2;
    --muted-foreground:#656d76;--card:#fff;--secondary-foreground:#3b424a}
  html[data-theme="dark"]{--background:#101010;--foreground:#ccc;--popover:#191919;--border:#222;
    --secondary:#272727;--muted-foreground:#8c8c8c;--card:#191919;--secondary-foreground:#b8b8b8}`;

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
  res.end(`<!doctype html><html lang="vi" data-theme="light" data-code-space><meta charset="utf-8"><style>${CSS}</style>
    <body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const t = await openChrome({ base, port: Number(process.env.CDP_PORT ?? 9741), name: "code-desk", shots: process.env.SHOTS });
const J = JSON.stringify;
const bar = () => t.ev(`document.querySelector(".cs-cxbar")?.innerText.replace(/\\s+/g, " ").trim() ?? null`);
const press = async (name) => {
  const done = await t.ev(`(() => { const b = [...document.querySelectorAll(".cs-cxbar button, .cdk-menu button")]
    .find((x) => (x.getAttribute("aria-label") || x.innerText).trim() === ${J(name)});
    if (!b || b.disabled) return false; b.click(); return true; })()`);
  await sleep(250);
  return done;
};
const pressId = async (id) => { const r = await t.ev(`(() => { const b = document.querySelector(${J(`[data-testid="${id}"]`)});
  b?.click(); return !!b; })()`); await sleep(300); return r; };
const has = (sel) => t.ev(`!!document.querySelector(${J(sel)})`);
const said = () => t.ev(`window.__say.splice(0)`);
const calls = (n) => t.ev(`window.__deskCalls.filter((c) => c[0] === ${J(n)}).map((c) => c[1])`);
const FOLDER = { id: "f1", name: "ung-dung", path: "/Users/demo/ung-dung", mode: "rw" };

try {
  await t.size(1440, 900);
  const fake = await t.P("Page.addScriptToEvaluateOnNewDocument", { source: deskFake({ turn: true,
    shell: { panel: null, panels: ["terminal", "files", "diff"], fullscreen: false, slot: true } }) });
  await t.P("Page.navigate", { url: base });
  ok(await t.until(`window.ready && !!document.querySelector(".cs-cxbar .cdk-main")`), "thanh ngữ cảnh hiện trong app");
  await sleep(300);
  let b = await bar();
  ok(b.includes("Mở thư mục") && b.includes("Đám mây"), "chưa có thư mục: nói rõ đang chạy ở đâu", b);
  ok(!(await has('[data-testid="cs-pane-changes"] .cs-head-n')), "chưa có thư mục thì nút Thay đổi không có số");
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
  ok(/ung-dung/.test(await t.ev(`document.querySelector('[data-testid="cs-context"]')?.innerText ?? ""`))
    && !(await said()).join().includes("ung-dung"), "chip dưới ô soạn nói phiên ở thư mục nào, không kèm thông báo");
  ok((await calls("setView")).at(-1)[0].chat === `code-${id}`, "khung của app đi theo phiên đang mở");
  for (const [set, want] of [["dark", "dark"], ["auto", "system"], ["light", "light"]]) {
    await t.ev(`window.setHostTheme(${J(set)})`);
    await t.until(`window.__deskCalls.filter((c) => c[0] === "setView").at(-1)[1][0].theme === ${J(want)}`, 4000);
    const v = (await calls("setView")).at(-1)[0];
    ok(v.theme === want && v.chat === `code-${id}`, `đổi giao diện sang ${set}: khung của app đổi theo ngay`, v);
  }
  b = await bar();
  ok(b.includes("ung-dung") && b.includes("Máy Mac này") && !b.includes("Mở thư mục") && !b.includes("Đám mây"),
    "thanh hiện thư mục và máy Mac này", b);

  const chat = `code-${id}`;
  const code = (o) => t.ev(`window.__deskCode[${J(chat)}] = ${J(o)}; window.__deskCodeEmit(${J(chat)})`);
  await code({ git: true, branch: "main", files: 3, add: 24, del: 7 });
  await sleep(200);
  b = await bar();
  ok(b.includes("main"), "nhánh tới ngay", b);
  const sum = await t.ev(`document.querySelector('[data-testid="cs-pane-changes"]').innerText.replace(/\\s+/g, " ").trim()`);
  ok(sum === "+24 −7" || sum === "+24−7", "nút Thay đổi có số dòng", sum);

  // Khung của app nằm trong khung bên phải của trang.
  const slot = () => t.ev(`window.__deskSlot`);
  const spot = () => t.ev(`(() => { const r = document.querySelector(".cs-slot")?.getBoundingClientRect();
    return r && { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }; })()`);
  const fits = async (panel) => { const s = await slot(), r = await spot();
    return !!s && !!r && s.panel === panel && ["x", "y", "width", "height"].every((k) => r[k] === s[k])
      && r.x + r.width === 1440 && r.y + r.height === 900; };
  await pressId("cs-pane-changes");
  ok(await fits("diff"), "nút Thay đổi: khung của app nằm khít khung bên phải, tới mép phải và mép dưới",
    [await slot(), await spot()]);
  ok(await t.ev(`document.querySelector('[data-testid="cs-pane-changes"]').getAttribute("aria-pressed") === "true"`),
    "nút sáng khi khung đang mở");
  ok(!(await calls("togglePanel")).length && !(await calls("openPanel")).length, "không mở thêm cột riêng của app");
  await pressId("cs-pane-terminal");
  ok(await fits("terminal"), "Terminal của máy Mac nằm trong khung", [await slot(), await spot()]);
  ok((await t.ev(`document.querySelectorAll('[data-testid="cs-pane-tab-terminal"]').length`)) === 1
    && (await t.ev(`document.querySelector('[data-testid="cs-term-mac"]').getAttribute("aria-checked")`)) === "true",
  "một thẻ Terminal, bên trong chọn sẵn máy Mac");
  // Đổi thẻ: khung cũ không bị cất giữa chừng (nếu không màn hình nháy một nhịp trống).
  await t.ev(`window.__deskCalls.length = 0`);
  await pressId("cs-pane-tab-changes");
  ok(await fits("diff") && !(await calls("slot")).some(([s]) => s === null), "đổi thẻ thì đổi khung liền, không nháy",
    await calls("slot"));
  await t.ev(`window.__deskCalls.length = 0`);
  await pressId("cs-term-cloud"); await pressId("cs-pane-tab-terminal"); await pressId("cs-term-cloud");
  ok((await slot()) === null && (await t.ev(`document.querySelector('[data-testid="bottom-terminal-panel"]').innerText`))
    .includes("đám mây tắt"), "chọn Đám mây: khung của app cất, trang nói đám mây đang tắt", await slot());
  await pressId("cs-term-mac");
  ok(await fits("terminal"), "chọn lại Máy Mac: khung của app trở lại", await slot());
  // Menu mở đè lên khung thì khung của app (luôn nằm trên trang) phải nhường.
  await pressId("cs-pane-add"); await sleep(300);
  ok((await slot()) === null && await has('[data-testid="cs-pane-add-files"]'), "menu mở trên khung thì khung nhường chỗ",
    await slot());
  await t.key("Escape", "Escape", 27); await sleep(450);
  ok(await fits("terminal"), "đóng menu thì khung trở lại", await slot());
  // Kéo đường chia: trong lúc kéo không gửi chỗ mới, thả ra gửi đúng một lần.
  const sp = await t.ev(`(() => { const r = document.querySelector('[data-testid="tiling-splitter"]').getBoundingClientRect();
    return [r.x + r.width / 2, r.y + 300]; })()`);
  await t.ev(`window.__deskCalls.length = 0`);
  await t.P("Input.dispatchMouseEvent", { type: "mousePressed", x: sp[0], y: sp[1], button: "left", clickCount: 1 });
  for (let i = 1; i <= 8; i++) {
    await t.P("Input.dispatchMouseEvent", { type: "mouseMoved", x: sp[0] - i * 15, y: sp[1], button: "left", buttons: 1 });
  }
  await sleep(120);
  const mid = (await calls("slot")).map(([s]) => s && s.width);
  await t.P("Input.dispatchMouseEvent", { type: "mouseReleased", x: sp[0] - 120, y: sp[1], button: "left", clickCount: 1 });
  await sleep(300);
  const end = (await calls("slot")).map(([s]) => s && s.width);
  ok(J(mid) === "[null]" && end.length === 2 && await fits("terminal"), "kéo: cất một lần, đặt lại một lần khi thả",
    { mid, end });
  // App (agent chạy máy chủ thử) xin mở khung: trang mở đúng khung.
  await t.ev(`window.__deskSlotOpen("files")`); await sleep(300);
  ok(await fits("files"), "app xin mở khung Tệp thì trang mở nó", await slot());
  await t.ev(`window.__deskSlotOpen("simulator")`); await sleep(200);
  ok((await slot()).panel === "files", "khung app không có thì không mở");
  await pressId("cs-pane-close");
  ok((await slot()) === null && !(await has('[data-testid="cs-pane"]')), "đóng khung thì app cất khung");

  // Khung Xcode: chỉ có khi app báo thư mục có dự án; "Sửa lỗi này" vào đúng phiên đang mở.
  const more = async () => { await pressId("cs-head-more"); await sleep(100);
    const l = await t.ev(`[...document.querySelectorAll(".cdk-menu button")].map((e) => e.innerText.trim())`);
    return l; };
  let menu = await more();
  ok(!menu.includes("Xcode") && !menu.includes("Terminal") && menu.includes("Tổng quan phiên"),
    "menu ⋮ có các khung chưa có nút bên cạnh; không có dự án Xcode thì không có mục đó", menu);
  await t.key("Escape", "Escape", 27); await sleep(200);
  await t.ev(`window.__deskSet({ shell: { panels: ["terminal", "files", "diff", "simulator"] } })`); await sleep(150);
  menu = await more();
  ok(menu.includes("Xcode") && await pressId("cs-head-xcode") && await fits("simulator"),
    "có dự án: mục Xcode hiện và mở được", menu);
  await t.ev(`window.__deskCompose({ text: "sửa A", send: true, chat: ${J(chat)} });
    window.__deskCompose({ text: "phiên khác", send: true, chat: "code-1" });
    window.__deskCompose({ text: "chưa gửi", send: false, chat: ${J(chat)} })`);
  ok((await t.ev("window.__ask")).join() === "sửa A", "chỉ gửi tin dành cho phiên đang mở", await t.ev("window.__ask"));
  ok((await t.ev("window.__seed")).join() === "chưa gửi", "tin chưa gửi thì nằm chờ trong ô soạn", await t.ev("window.__seed"));

  // Máy chủ MCP của phiên nằm trong menu "Máy Mac này".
  await t.ev(`window.__mcp = [{ id: "db", name: "Kho dữ liệu", on: false, tools: 3 }, { id: "x", name: "Hỏng", on: false,
      tools: 0, error: "không chạy được" }];
    window.synchroDesktop.plugins = async () => structuredClone(window.__mcp);
    window.synchroDesktop.setPlugin = async (c, id, on) => { window.__mcpSet = [c, id, on];
      window.__mcp.find((p) => p.id === id).on = on; }`);
  await press("Máy Mac này"); await sleep(150);
  b = await t.ev(`document.querySelector(".cdk-menu").innerText`);
  ok(/Kho dữ liệu\s+3 công cụ/.test(b) && /Hỏng\s+Lỗi/.test(b), "menu máy Mac có máy chủ MCP của máy", b);
  await t.ev(`document.querySelector(".cdk-plug").click()`); await sleep(150);
  ok(J(await t.ev("window.__mcpSet")) === J([chat, "db", true]), "bật máy chủ MCP đúng phiên này");
  ok(await t.ev(`document.querySelector(".cdk-plug").getAttribute("aria-checked") === "true"`), "công tắc đổi ngay");
  await t.key("Escape", "Escape", 27); await sleep(200);
  await pressId("cs-pane-close");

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
  // Bàn phím: mở ra thì mục đầu nhận phím, mũi tên đi vòng, Escape về lại nút, Tab ra ngoài thì đóng.
  const at = () => t.ev(`document.activeElement?.innerText?.trim() ?? ""`);
  ok((await at()) === "Mở trong Finder", "mở bảng thì mục đầu nhận phím", await at());
  await t.key("ArrowDown", "ArrowDown", 40);
  ok((await at()).startsWith("Mở thư mục khác"), "mũi tên xuống mục kế", await at());
  await t.key("End", "End", 35);
  ok((await at()) === "Ngắt kết nối", "End về mục cuối", await at());
  await t.key("ArrowDown", "ArrowDown", 40);
  ok((await at()) === "Mở trong Finder", "cuối bảng thì vòng về đầu", await at());
  await t.key("Escape", "Escape", 27); await sleep(150);
  ok(await t.ev(`!document.querySelector(".cdk-menu") && document.activeElement?.classList.contains("cdk-main")`),
    "Escape đóng bảng, về lại nút đã mở");
  await t.ev(`document.activeElement.click()`); await sleep(100);
  await t.ev(`document.querySelector('[data-testid="cs-pane-terminal"]').focus()`); await sleep(150);
  ok(await t.ev(`!document.querySelector(".cdk-menu")`), "đi sang nút khác thì bảng đóng");

  // App bản cũ: chưa đặt được khung vào trang thì mở ở cột riêng như trước, chưa có lệnh mở Finder thì không có mục đó.
  await t.ev(`window.__deskCalls.length = 0; window.__deskSet({ shell: { slot: false } }),
    window.__reveal = window.synchroDesktop.revealFolder, delete window.synchroDesktop.revealFolder, 1`);
  await sleep(200);
  await pressId("cs-pane-terminal");
  ok((await calls("togglePanel")).join() === "terminal" && !(await has('[data-testid="cs-pane"]'))
    && await t.ev(`document.querySelector('[data-testid="cs-pane-terminal"]').getAttribute("aria-pressed") === "true"`),
  "app bản cũ: Terminal mở ở cột riêng, nút vẫn sáng", await calls("togglePanel"));
  await t.ev(`document.querySelector(".cdk-main").click()`); await sleep(150);
  const oldMenu = await t.ev(`[...document.querySelectorAll(".cdk-menu button")].map((e) => e.innerText.trim())`);
  ok(!oldMenu.includes("Mở trong Finder") && oldMenu.at(-1) === "Ngắt kết nối",
    "app bản cũ: không có mục Mở trong Finder", oldMenu);
  await t.key("Escape", "Escape", 27); await sleep(150);
  await t.ev(`window.synchroDesktop.revealFolder = window.__reveal, window.__deskSet({ shell: { slot: true, panel: null } }), 1`);

  // Gửi lượt.
  sent.length = 0;
  let r = await t.ev(`window.turn(${id})`);
  ok(r.got?.join() === "run,end" && sent.find((x) => x.p === "/api/agent").j.desktop?.device === "dk_1",
    "lượt của phiên có thư mục gửi kèm đúng máy", { r, sent });
  ok((await t.ev(`window.wsStatus(${id})`)).available === true, "workspace đám mây tắt vẫn chạy được trên máy");
  sent.length = 0;
  r = await t.ev("window.turn(99)");
  const free = sent.find((x) => x.p === "/api/agent").j.desktop;
  ok(r.got && free?.free === true && free.device === "dk_1", "phiên không có thư mục: báo máy đang mở, không kèm thư mục",
    free);
  ok((await t.ev("window.wsStatus(99)")).available === false, "phiên đám mây vẫn hỏi workspace");
  await t.ev("window.synchroDesktop.turn = async () => null");
  sent.length = 0;
  r = await t.ev(`window.turn(${id})`);
  ok(r.status === 503 && !sent.some((x) => x.p === "/api/agent"),
    "app chưa nối máy chủ: báo lỗi, không lặng lẽ chạy trên đám mây", { r, sent });

  // Lượt trên máy: tên việc theo ngôn ngữ, ảnh trước / sau nằm ngay dưới câu trả lời khi đã xong.
  const PIX = (c) => t.ev(`(() => { const c = document.createElement("canvas"); c.width = 390; c.height = 700;
    const x = c.getContext("2d"); x.fillStyle = ${J(c)}; x.fillRect(0, 0, 390, 700);
    return c.toDataURL("image/jpeg").split(",")[1]; })()`);
  const [a1, a2] = [await PIX("#c9d4e5"), await PIX("#3f5f4b")];
  const step = (n, name, summary, image) => ({ k: "tool", id: `t${n}`, name, input: {}, done: true, ok: true, summary,
    ...(image ? { image } : {}) });
  const node = (steps) => ({ id: 1, parent: 0, user: "x", atts: [], ai: "Đã sửa màu nền.", mode: "code", done: true,
    time: Date.now(), took: 9000, steps });
  const lap = [step(1, "sim_screenshot", "Xem màn hình máy giả lập", a1),
    step(2, "sim_tap", "Chạm màn hình máy giả lập"),
    step(3, "sim_screenshot", "Xem màn hình máy giả lập", a2), { k: "text", text: "Đã sửa màu nền." }];
  await t.ev(`window.put({ turn: ${J(node(lap))}, view: "normal" })`); await sleep(400);
  const shots = () => t.ev(`[...document.querySelectorAll(".cdk-shots figure")].map((f) => f.innerText.trim())`);
  ok((await shots()).join() === "Lúc đầu,Sau khi sửa", "ảnh trước và sau hiện ngay trong lượt", await shots());
  if (process.env.SHOTS) await t.shot("turn-vi-light-1440");
  await t.ev(`window.put({ view: "verbose" }); window.setLang("en")`); await sleep(400);
  b = await t.ev(`[...document.querySelectorAll(".cs-tool-h b")].map((e) => e.innerText).join("|")`);
  ok(b === "Viewing the simulator screen|Tapping the simulator screen|Viewing the simulator screen",
    "tiếng Anh: bước trên máy có tên dễ hiểu", b);
  ok((await shots()).join() === "Before,After", "tiếng Anh: chú thích ảnh", await shots());
  await t.ev(`window.setLang("vi"); window.put({ turn: ${J(node(lap.slice(2)))} })`); await sleep(300);
  ok((await shots()).length === 1 && !(await shots())[0], "chỉ một ảnh thì không ghi trước / sau", await shots());
  await t.ev(`window.put({ turn: ${J({ ...node(lap), done: false })}, live: true })`); await sleep(300);
  ok((await shots()).length === 0, "đang làm thì chưa hiện");
  // Đang dựng: dòng của bước và dòng trạng thái nói việc bằng lời, không hiện tên mã của công cụ.
  const building = foldAgentEvent({ ...node([]), done: false },
    { t: "tool", id: "x1", name: "xcode_build", input: { why: "Kiểm tra lại" }, label: "Dựng bằng Xcode" });
  await t.ev(`window.put({ turn: ${J(building)}, view: "normal" })`); await sleep(300);
  const doing = () => t.ev(`[document.querySelector(".cs-group-l"), document.querySelector(".cs-status-l")]
    .map((e) => e?.innerText).join("|")`);
  ok(await doing() === "Dựng bằng Xcode…|Dựng bằng Xcode", "đang dựng: có tên việc bằng lời", await doing());
  await t.ev(`window.setLang("en")`); await sleep(300);
  ok(await doing() === "Building with Xcode…|Building with Xcode", "tiếng Anh: tên việc đang làm", await doing());
  // Dựng xong: dòng tóm tắt nói tên việc, không chỉ "1 thao tác"; công cụ lạ thì vẫn chỉ đếm, không lộ tên mã.
  const group = () => t.ev(`document.querySelector(".cs-group-l")?.innerText`);
  const past = async (s) => { await t.ev(`window.setLang("vi");
    window.put({ turn: ${J(node([s]))}, live: false, view: "verbose" })`); await sleep(300); return group(); };
  r = await past(step(1, "xcode_build", "Dựng bằng Xcode"));
  ok(r === "Dựng bằng Xcode", "dựng xong: tóm tắt nói tên việc", r);
  r = await past(step(1, "la_lam", ""));
  ok(r === "1 thao tác", "công cụ lạ: chỉ đếm", r);
  await t.ev(`window.put({ turn: null })`);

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
  ok(await t.until(`document.querySelector(".cs-cxbar").innerText.includes("du-an-cu")`, 4000), "nói rõ mất quyền", await bar());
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
    const over = await t.ev(`(() => { const b = document.querySelector(".cs-cxbar");
      const r = [...b.querySelectorAll(".cs-cx")].map((e) => e.getBoundingClientRect());
      return { page: document.documentElement.scrollWidth > innerWidth, bar: b.scrollWidth > b.clientWidth + 1,
        hit: r.some((x, i) => i && x.left < r[i - 1].right - 1), tall: r.some((x) => x.height > (innerWidth > 600 ? 30 : 40)) }; })()`);
    ok(!over.page && !over.bar && !over.hit && !over.tall, `không tràn, không đè, một hàng: ${lang} ${theme} ${w}`, over);
    const one = await has('[data-testid="cs-context-one"]');
    ok(one === (w < 500), `${w}: ${w < 500 ? "một chip gộp" : "từng chip riêng"}`);
    ok((await bar()).includes(lang === "en" ? "2 to approve" : "2 việc chờ duyệt"), "có số việc chờ duyệt", await bar());
    if (lang === "en") ok(!/[ăâđêôơưạảấầậếềệịọốồộớợụứừựỳ]/i.test(await t.ev(`[...document.querySelectorAll(
      ".cs-cxbar button, .cs-head button")].map((e) => e.getAttribute("aria-label") ?? "").join(" ")
      .replaceAll("tinh-nang/ten-nhanh-cung-rat-dai-de-thu", "")`)), "tiếng Anh không sót chữ Việt");
    if (one) {
      await pressId("cs-context-one"); await sleep(250);
      const sh = await t.ev(`(() => { const s = document.querySelector('[data-testid="cs-context-sheet"]');
        const r = s?.getBoundingClientRect(); return s && { in: r.left >= 0 && r.right <= innerWidth,
          text: s.innerText }; })()`);
      ok(sh?.in && sh.text.includes("mot-du-an") && sh.text.includes("tinh-nang/")
        && sh.text.includes(lang === "en" ? "This Mac" : "Máy Mac này"), "bảng gộp có đủ thư mục, nhánh, nơi chạy", sh);
      if (process.env.SHOTS) await t.shot(`bar-${lang}-${theme}-${w}-sheet`);
      await t.key("Escape", "Escape", 27); await sleep(250);
      ok(!(await has('[data-testid="cs-context-sheet"]')), "Escape đóng bảng gộp");
      continue;
    }
    for (const k of ["branch", "main", "place"]) {
      await t.ev(`document.querySelector(".cdk-${k}").click()`); await sleep(150);
      ok(await t.ev(`(() => { const r = document.querySelector(".cdk-menu").getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })()`),
      `bảng ${k} nằm trong màn: ${lang} ${w}`);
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
