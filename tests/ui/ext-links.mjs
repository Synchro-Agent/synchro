// Hai kết nối của tiện ích trong app, không cần máy chủ Synchro: thành phần giao diện THẬT (ExtSettings, BrowserHub)
// đóng gói bằng webpack (tests/lib/uibundle.mjs) trong Chrome ẩn, API do bài kiểm đóng vai và ghi lại mọi yêu cầu.
// - Hai dòng Web và Desktop, nơi đang mở đứng trước với thẻ "Tại đây"; mượn kết nối thì nói rõ, không đòi ghép thêm.
// - Dừng, bật / tắt, gỡ chỉ đụng đúng nơi đó. Chọn trình duyệt chỉ ghi lựa chọn của nơi đang mở, và chỉ khi người dùng
//   bấm.
// - Mã lấy ở đây: trình duyệt ghép ở nơi kia cùng lúc không bị nhận nhầm là "đã kết nối".
// - Máy chủ bản trước (chưa gửi surfaces) vẫn hiện đúng.
// - Thông báo hiện dưới dải nhắc xác minh email và dưới các hàng nút của khung trình duyệt, không phủ lên chúng.
// Chạy tay: node tests/ui/ext-links.mjs   SHOTS=<thư mục>: giữ ảnh.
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
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { BrowserHub, ExtSettings } from "./ui/browserhub";
import { VerifyBanner } from "./ui/verifybanner";
import { setUserScope } from "./ui/userscope";
const ME = { id: "U1", email: "nguoi.dung.moi.co.ten.kha.dai@vidu.example.com", verifyPending: true,
  verifyLocked: true };
setUserScope("U1");
window.__say = [];
const say = (m) => window.__say.push(m);
function App() {
  const [v, go] = useState("none");
  window.go = (x) => { window.__say = []; go("none"); setTimeout(() => go(x), 50); };
  return v === "narrow" ? <div style={{ width: 268 }}><ExtSettings say={say} /></div>
    : v === "set" ? <div style={{ width: 620, padding: 20 }}><ExtSettings say={say} /></div>
    : v === "hub" ? <div style={{ width: 620, height: 700, display: "flex", flexDirection: "column" }}>
      <BrowserHub ticket={async () => "x"} synchro={{ available: false, reason: "không có" }} visible say={say}
        busy={false} onStop={() => window.__say.push("stop-chat")} /></div>
    : v === "hub2" ? <div style={{ width: 620, height: 700 }}>
      <BrowserHub ticket={async () => { throw new Error("x"); }} synchro={{ available: true }} visible say={say} /></div>
    : v === "note" || v === "side" ? <div className="main has-art"
      style={{ position: "fixed", inset: 0, paddingTop: 56 }}>
      <VerifyBanner me={ME} onChange={() => {}} />
      {v === "side" && <div className="brw-panel"><BrowserHub ticket={async () => { throw new Error("x"); }}
        synchro={{ available: true }} visible say={say} onClose={() => {}} /></div>}
      <div className="toast" role="status"><span>Không kết nối được tới dịch vụ này vì máy chủ của họ trả lời chậm.
        Hãy thử lại sau vài phút, hoặc mở Cài đặt để kiểm tra lại tài khoản đã liên kết.</span></div></div>
    : null;
}
createRoot(document.getElementById("app")).render(<App />);
window.ready = true;
`);
const CSS = ["app/_shell/tokens.css", "app/_shell/globals.css", "app/_shell/glass.css", "app/_shell/synchro-ds.css",
  "app/_shell/features.css", "ui/styles/settings.css", "ui/styles/codeview.css",
  "ui/styles/toprow.css"]
  .map((f) => fs.readFileSync(f, "utf8").replace(/^@import .*$/gm, "")).join("\n");

// ---------------------------------------------------------------- API đóng vai
const NOW = Date.now();
const dev = (id, surface, o = {}) =>
  ({ id, name: `Google Chrome · macOS ${id}`, browser: "Google Chrome", createdAt: NOW,
  lastSeen: NOW, connected: true, active: true, scope: "all", tab: null, acting: false, paused: false, last: null,
  version: "1.2.0", surface, ...o });
const none = { paired: false, connected: false, via: null, off: false, mine: true, acting: false, paused: false,
  tab: null, last: null };
const own = (s, o = {}) => ({ ...none, paired: true, connected: true, via: s, ...o });
let st, caps = { mine: true, browse: true };
const sent = [];
const TAB = { title: "Đơn hàng của tôi", url: "https://shop.example.com/orders" };
const route = (m, p, j) => {
  if (m !== "GET") sent.push({ m, p, j });
  if (p === "/api/caps") return { caps, locks: {}, runner: null, paired: true };
  if (p === "/api/browser/ext" && m === "GET") return st;
  if (p === "/api/browser/ext") {
    if (j.op === "code") return { code: "ABCD-EFGH", expiresAt: Date.now() + 600_000, surface: st.here };
    if (j.op === "off") st.surfaces[j.surface] = { ...st.surfaces[j.surface], off: j.off, via: null };
    if (j.op === "remove") st.devices = st.devices.filter((d) => d.id !== j.id);
    if (j.op === "stop") return { ok: true };
    return st;
  }
  return {};
};
const TYPES = { ".js": "text/javascript", ".woff2": "font/woff2" };
const srv = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  let raw = ""; for await (const c of req) raw += c;
  if (u.pathname.startsWith("/b/") || u.pathname.startsWith("/fonts/")) {
    const f = u.pathname.startsWith("/b/") ? path.join(bundle.dir, u.pathname.slice(3)) : path.join("public",
      u.pathname);
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": TYPES[path.extname(f)] ?? "text/plain" });
    return res.end(fs.readFileSync(f));
  }
  if (u.pathname.startsWith("/api/")) {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify(route(req.method, u.pathname, raw ? JSON.parse(raw) : {})));
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><html lang="vi" data-theme="light"><meta charset="utf-8"><style>${CSS}</style>
    <body><div id="app"></div><script src="/b/main.js"></script></body></html>`);
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const t = await openChrome({ base, port: 9488, name: "ext-links", shots: process.env.SHOTS });

const rows = () => t.ev(`[...document.querySelectorAll(".ext-lnk")].map((e) => ({
  name: e.getAttribute("aria-label"), here: !!e.querySelector(".ext-here"), s: e.querySelector(".ext-lnk-s").textContent,
  stop: !!e.querySelector(".ext-lnk-stop"), on: e.querySelector("[role=switch]")?.getAttribute("aria-checked"),
  pair: [...e.querySelectorAll(".ext-lnk-h .btn:not(.ext-lnk-stop)")].map((b) => b.textContent).join(),
  devs: [...e.querySelectorAll(".ext-row")].length, note: e.querySelector(".ext-note")?.textContent ?? "" }))`);
const show = async (v, s, shot) => {
  st = s; sent.length = 0;
  await t.ev(`go(${JSON.stringify(v)})`);
  await t.until(v === "hub2" ? `document.querySelector(".bh")` : `document.querySelector(".ext-lnk, .ext-step")`, 8000);
  await sleep(250);
  if (shot && process.env.SHOTS) {
    for (const th of ["light", "dark"]) { await t.theme(th); await sleep(200); await t.shot(`${shot}-${th}`); }
    await t.theme("light");
  }
  return rows();
};
const click = (sel) => t.ev(`document.querySelector(${JSON.stringify(sel)}).click()`).then(() => sleep(350));
const state = (here, devices, web, desktop, o = {}) => ({ allowed: true, connected: devices.some((d) => d.connected),
  devices, target: "user", mine: true, here, surfaces: { web, desktop }, task: null, ...o });

try {
  await t.size(680, 760);
  await t.P("Page.navigate", { url: base });
  await t.until("window.ready");

  console.log("1. Hai dòng");
  let r = await show("set", state("web", [dev("a", "web"), dev("b", "desktop")], own("web"), own("desktop")), "two");
  ok(r.length === 2 && r[0].name === "Web" && r[0].here && r[1].name === "Desktop" && !r[1].here,
    "web: Web trước, Tại đây", r);
  ok(r.every((x) => x.s === "Đã kết nối" && x.on === "true" && x.devs === 1 && !x.pair && !x.stop), "cả hai đã nối", r);
  r = await show("set", state("desktop", [dev("a", "web"), dev("b", "desktop")], own("web"), own("desktop")));
  ok(r[0].name === "Desktop" && r[0].here, "Desktop: Desktop trước, Tại đây", r);
  r = await show("set", state("desktop", [dev("a", "web")], own("web"), { ...none, via: "web" }), "borrow");
  ok(r[0].s === "Dùng chung kết nối Web" && /Không cần ghép thêm/.test(r[0].note) && r[0].pair === "Ghép nối",
    "Desktop chưa ghép: dùng chung của Web, vẫn ghép riêng được", r);
  r = await show("set", state("web", [dev("a", "web")], own("web"), none));
  ok(r[1].s === "Ghép nối từ Synchro Desktop" && !r[1].pair, "dòng nơi kia chỉ chỗ lấy mã, không có nút", r);
  r = await show("set", state("web", [dev("a", "web", { connected: false })],
    { ...own("web"), connected: false, via: null }, none));
  ok(r[0].s === "Ngoại tuyến", "đã ghép mà trình duyệt đóng: Ngoại tuyến", r);

  console.log("2. Mỗi nút chỉ đụng đúng một nơi");
  const act = own("desktop", { acting: true, tab: TAB, last: { kind: "click", label: "Mua", at: NOW } });
  r = await show("set", state("web", [dev("a", "web"), dev("b", "desktop")], own("web"), act,
    { task: { acting: true, paused: false, tab: { title: "Báo cáo sáng", url: "https://report.example.com" } } }),
      "acting");
  ok(!r[0].stop && r[1].stop && r[2]?.name === "Autopilot" && r[2].stop && r[2].on === undefined,
    "chỉ Desktop và Autopilot có nút Dừng", r);
  const tips = await t.ev(`[...document.querySelectorAll(".ext-lnk [role=switch]")].map((e) => e.dataset.tip)`);
  ok(/ở web không/.test(tips[0]) && /ở Desktop không/.test(tips[1]), "chú thích nút gạt nói đúng nơi của dòng đó",
    tips);
  await click("[aria-label=Desktop] .ext-lnk-stop"); await click("[aria-label=Autopilot] .ext-lnk-stop");
  const stops = sent.filter((x) => x.j.op === "stop").map((x) => x.j.surface).join();
  ok(stops === "desktop,task", "Dừng gửi đúng nơi", sent);
  await click("[aria-label=Desktop] [role=switch]");
  ok(sent.some((x) => x.j.op === "off" && x.j.surface === "desktop" && x.j.off === true), "tắt đúng Desktop", sent);
  r = await rows();
  ok(r[1].s === "Đang tắt" && r[1].on === "false" && r[0].on === "true", "Desktop Đang tắt, Web giữ nguyên", r);
  await click("[aria-label=Web] .ext-row [aria-label='Gỡ trình duyệt này']");
  ok(sent.some((x) => x.j.op === "remove" && x.j.id === "a"), "gỡ đúng trình duyệt", sent);

  const held = { acting: false, paused: true, tab: TAB };
  r = await show("set", state("web", [dev("a", "web"), dev("b", "desktop")], own("web"), own("desktop", held),
    { task: held }), "paused");
  ok(!r[0].stop && r[1].stop && r[2]?.name === "Autopilot" && r[2].stop,
    "đang tạm dừng trên Chrome: Desktop và Autopilot vẫn có nút Dừng", r);

  console.log("3. Ghép nối");
  await show("set", state("desktop", [dev("a", "web")], own("web"), { ...none, via: "web" }));
  await click("[aria-label=Desktop] .ext-lnk-h .btn");
  await t.ev(`[...document.querySelectorAll(".ext-setup .btn")].at(-1).click()`);
  ok(await t.until(`document.querySelector(".ext-code code")?.textContent === "ABCD-EFGH"`, 4000), "hiện mã");
  st.devices = [...st.devices, dev("w2", "web")];
  await sleep(2000);
  ok(!(await t.ev(`!!document.querySelector(".ext-ok")`)), "trình duyệt mới của Web không tính là mã này");
  st.devices = [...st.devices, dev("d1", "desktop")]; st.surfaces.desktop = own("desktop");
  ok(await t.until(`document.querySelector(".ext-ok b b, .ext-ok [data-notr]")?.textContent.endsWith("d1")`, 4000),
    "nhận đúng trình duyệt");

  console.log("4. Khung cạnh chat");
  r = await show("hub", state("web", [dev("a", "web", { version: "1.1.0" })],
    own("web", { acting: true, tab: TAB }), { ...none, via: "web" }), "hub");
  ok(r[0].stop && await t.ev(`/Tiện ích có bản mới/.test(document.body.textContent)`), "bản cũ: nhắc cập nhật", r);
  await click("[aria-label=Web] .ext-lnk-stop");
  ok((await t.ev("window.__say")).includes("stop-chat"), "Dừng ở nơi đang mở thì dừng cả lượt chat");
  caps = { mine: false, browse: true };
  await show("hub2", { ...state("web", [dev("a", "web")], own("web"), none), target: "synchro" });
  await sleep(600);
  ok(!sent.some((x) => x.j.op === "prefer" || x.m === "PATCH"), "mở khung không tự ghi lựa chọn", sent);
  await t.ev(`document.querySelectorAll(".bh-seg button")[1].click()`); await sleep(400);
  ok(sent.some((x) => x.j.op === "prefer" && x.j.mine === true) && !sent.some((x) => x.m === "PATCH"),
    "bấm Chrome của bạn: chỉ ghi cho nơi này", sent);

  console.log("5. Máy chủ bản trước");
  const old = { allowed: true, connected: true, target: "user", mine: true,
    devices: [{ ...dev("a", undefined), last: { kind: "click", label: "Gửi", at: NOW } }] };
  r = await show("set", old);
  ok(r[0].name === "Web" && r[0].s === "Đã kết nối" && r[0].devs === 1, "chưa có surfaces: tính là Web", r);
  const wide = await t.ev(`[...document.querySelectorAll(".ext-lnk *")].filter((e) => e.scrollWidth > e.clientWidth + 1
    && getComputedStyle(e).overflow === "visible" && e.clientWidth).map((e) => e.className)`);
  ok(!wide.length, "không chữ nào tràn", wide);

  console.log("6. Điện thoại: thẻ rộng 268px");
  await show("narrow", state("web", [dev("a", "web", { name: "Google Chrome · macOS" }),
    dev("b", "desktop", { name: "Google Chrome · macOS" })], own("web"), act), "narrow");
  const cut = await t.ev(`(() => { const box = document.querySelector(".cap-ext").getBoundingClientRect();
    return [...document.querySelectorAll(".cap-ext *")].filter((e) => e.getClientRects().length
      && (e.getBoundingClientRect().right > box.right + 0.5
        || (e.classList.contains("cv-ell") && e.scrollWidth > e.clientWidth + 1)))
      .map((e) => (e.className || e.tagName) + ": " + e.innerText); })()`);
  ok(!cut.length, "không nút nào tràn khỏi thẻ, không tên hay trạng thái nào bị cắt", cut);
  console.log("7. Thông báo không phủ dải nhắc và các hàng nút của trình duyệt");
  st = { ...state("web", [dev("a", "web")], own("web"), none), target: "synchro" };
  const over = `(() => { const box = (e) => e.getBoundingClientRect(), m = box(document.querySelector(".toast"));
    const rows = [...document.querySelectorAll(".verify-banner, .bh-h, .bp-tabs, .bp-bar")]
      .filter((e) => box(e).height);
    return { n: rows.length, top: Math.round(m.top), low: Math.round(Math.max(...rows.map((e) => box(e).bottom))),
      over: rows.filter((e) => box(e).left < m.right && m.left < box(e).right && box(e).top < m.bottom
        && m.top < box(e).bottom).map((e) => e.className) }; })()`;
  for (const w of [1440, 900, 390]) {
    await t.size(w, 844);
    await t.ev(`go("note")`);
    await t.until(`!!document.querySelector(".verify-banner")`, 5000);
    await sleep(400);
    let p = await t.ev(over);
    ok(p.n === 1 && !p.over.length && p.top - p.low <= 12, `${w}px: ngay dưới dải nhắc xác minh email`, p);
    if (process.env.SHOTS) await t.shot(`toast-note-${w}`);
    await t.ev(`go("side")`);
    await t.until(`!!document.querySelector(".bp-bar")`, 5000);
    await sleep(500);
    p = await t.ev(over);
    ok(p.n >= 3 && !p.over.length && p.top - p.low <= 12, `${w}px: dưới hàng địa chỉ của trình duyệt`, p);
    if (process.env.SHOTS) await t.shot(`toast-side-${w}`);
    await t.ev(`document.querySelectorAll(".bh-seg button")[1].click()`);
    await sleep(400);
    p = await t.ev(over);
    ok(p.n >= 2 && !p.over.length && p.top - p.low <= 12, `${w}px: Chrome của bạn: dưới hàng chọn trình duyệt`, p);
  }
  await t.ev(`go("none")`);
  await sleep(200);
  ok(!(await t.ev(`document.documentElement.style.getPropertyValue("--toast-top")`)), "đóng hết: về chỗ mặc định");
  ok(!t.logs.length, "không lỗi JavaScript", t.logs);
} catch (e) { ok(false, "chạy hết bài", e.message); }
finally { t.close(); srv.close(); bundle.remove(); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
