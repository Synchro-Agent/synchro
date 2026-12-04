// Màn hình trực tiếp của trình duyệt Synchro, chạy thẳng screen() của workspace/browser-core.mjs với Chrome trên máy
// (không cần
// máy chủ Next): đầu khung v2 (số bộ nén, số thứ tự, cỡ trang, vị trí cuộn), báo nhận theo số thứ tự, xin khung khóa
// theo số bộ
// nén, khung xem bản cũ (1 byte cờ), ping / pong, một khung xem một luồng (cid), đổi sang tab đã mở có hình ngay, đóng
// tab không làm
// khung méo cỡ, không ai xem thì Chrome thôi vẽ (cửa sổ thu nhỏ) mà agent vẫn thao tác được. Bộ nén: VP9 trong Chrome
// (như dev:mock)
// để chạy được ở máy không có ffmpeg. Máy không có Chrome thì bỏ qua.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { WebSocket, WebSocketServer } from "ws";
import { findChrome } from "../../tools/mock-workspace.mjs";

process.env.SYNCHRO_VIDEO = "page";
const { createBrowser, devJson, CDP } = await import("../../workspace/browser-core.mjs");
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 500));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 15_000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const v = f(); if (v) return v; await sleep(50); }
  return f();
};
const CHROME = findChrome();
if (!CHROME) { console.log("(máy này không có Chrome: bỏ qua)"); console.log("\n0 đạt, 0 lỗi"); process.exit(0); }

const free = () => new Promise((r) => {
  const s = http.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); });
});
const PROF = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-screen-core-"));
const CDPPORT = await free();
const base = `http://127.0.0.1:${CDPPORT}`;
const proc = spawn(CHROME, ["--headless=new", "--no-first-run", "--no-default-browser-check",
  "--disable-background-networking", "--mute-audio", "--use-mock-keychain", "--password-store=basic",
  `--remote-debugging-port=${CDPPORT}`, "--remote-allow-origins=*", `--user-data-dir=${PROF}`,
  "--window-size=1280,800", "--force-device-scale-factor=2", "about:blank"], { stdio: "ignore" });
const alive = () => devJson(`${base}/json/version`, "GET", 1500).then(() => true, () => false);
for (let i = 0; i < 80 && !(await alive()); i++) await sleep(150);
const core = createBrowser({ up: async () => base, downloads: () => path.join(PROF, "dl"), pageVideo: true });
const srv = http.createServer();
const wss = new WebSocketServer({ server: srv, perMessageDeflate: false });
wss.on("connection", (ws) => core.screen(ws, "t").catch((e) => { console.log("screen:", e.message); ws.close(); }));
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const URL0 = `ws://127.0.0.1:${srv.address().port}/`;
const done = async () => {
  for (const c of wss.clients) c.terminate();
  srv.close(); proc.kill("SIGKILL");
  await sleep(300);
  fs.rmSync(PROF, { recursive: true, force: true });
};

// Một khung xem thử: ghi lại mọi tin JSON và khung nhị phân (đầu khung v2 đọc sẵn); ack: tự báo nhận theo số thứ tự.
function viewer({ v = 2, cid = "", ack = true } = {}) {
  const ws = new WebSocket(URL0);
  ws.binaryType = "arraybuffer";
  const got = { json: [], bin: [], closed: false };
  const me = { ws, got, ack, send: (o) => ws.readyState === 1 && ws.send(JSON.stringify(o)) };
  ws.on("message", (d, isBin) => {
    if (!isBin) {
      try { got.json.push({ at: Date.now(), ...JSON.parse(String(d)) }); } catch { /* máy chủ chỉ gửi JSON */ }
      return;
    }
    const b = Buffer.from(d);
    const f = { at: Date.now(), n: b.length, key: (b[0] & 1) === 1 };
    if (v === 2 && b.length >= 14) {
      Object.assign(f, { e: b[1], seq: b.readUInt32LE(2), w: b.readUInt16LE(6), h: b.readUInt16LE(8) });
      f.y = b.readInt32LE(10) / 10;
    }
    got.bin.push(f);
    if (me.ack) me.send(v === 2 ? { t: "fa", s: f.seq } : { t: "fa" });
  });
  ws.on("close", () => { got.closed = true; });
  me.open = new Promise((r) => ws.once("open", r));
  me.size = (w, h) => me.send({ t: "size", w, h, dpr: 2, bin: true, fa: true, vid: true,
    ...(v === 2 ? { v: 2 } : {}), ...(cid ? { cid } : {}) });
  me.cfgs = () => got.json.filter((m) => m.t === "video" && m.codec);
  return me;
}
const page = (title, body = "", bg = "#fff") => "data:text/html;charset=utf-8," + encodeURIComponent(
  `<!doctype html><meta charset=utf-8><title>${title}</title>`
  + `<body style="margin:0;background:${bg};font:18px sans-serif">${body}</body>`);
const anim = `<div style="width:60px;height:60px;background:#36c;animation:s 1s linear infinite"></div>`
  + "<style>@keyframes s{to{transform:translateX(400px)}}</style>";

try {
  console.log("1. Đầu khung v2: số bộ nén, số thứ tự tăng dần, cỡ trang của chính khung");
  const a = viewer({ cid: "pane-1" });
  await a.open;
  a.size(900, 700);
  a.send({ t: "go", url: page("dau", anim + "<p>Xin chào</p>".repeat(80)) });
  const cfg = await until(() => a.cfgs().find((m) => m.w === 900), 20_000);
  // Trước khi bộ nén mở xong, máy chủ gửi vài ảnh JPEG như trước: chỉ xét khung video của bộ nén này.
  await until(() => a.got.bin.filter((f) => f.e === cfg?.e).length >= 3, 15_000);
  const fr = a.got.bin.filter((f) => f.e === cfg?.e);
  ok(cfg && typeof cfg.e === "number" && cfg.h === 700, "cấu hình video kèm số bộ nén (e) và cỡ trang", cfg);
  ok(fr.length >= 3 && fr[0].key && fr.every((f) => f.w === 900 && f.h === 700),
    "khung đầu của bộ nén là khung khóa; mọi khung mang cỡ 900×700", fr.slice(0, 3));
  ok(fr.every((f, i) => !i || f.seq > fr[i - 1].seq), "số thứ tự tăng dần", fr.map((f) => f.seq).slice(0, 10));

  console.log("2. Báo nhận theo số thứ tự: không báo thì tối đa 2 khung trên đường, báo lại thì chạy tiếp");
  a.ack = false;
  await sleep(300);
  const n0 = a.got.bin.length;
  await sleep(1500);
  const held = a.got.bin.length - n0;
  ok(held <= 2, "trang đang chạy hoạt ảnh, người xem chưa báo nhận: không quá 2 khung", { held });
  for (const f of a.got.bin.slice(-4)) a.send({ t: "fa", s: f.seq });
  a.ack = true;
  const n1 = a.got.bin.length;
  await until(() => a.got.bin.length > n1 + 3, 5000);
  ok(a.got.bin.length > n1 + 3, "báo nhận theo số thứ tự: khung chạy tiếp", { more: a.got.bin.length - n1 });
  // Khung xem trả lời ping (kết nối còn sống dù trang đứng yên).
  a.send({ t: "ping" });
  ok(!!(await until(() => a.got.json.find((m) => m.t === "pong"), 3000)), "ping → pong");

  console.log("3. Xin khung khóa theo số bộ nén");
  const e1 = a.cfgs().at(-1).e, nc = a.cfgs().length;
  a.send({ t: "vkey", e: (e1 + 200) & 255 });
  await sleep(800);
  ok(a.cfgs().length === nc, "xin cho bộ nén đã thay: bỏ qua (khung khóa của bộ mới đang tới)", a.cfgs().slice(nc));
  a.send({ t: "vkey", e: e1 });
  const c2 = await until(() => a.cfgs()[nc], 8000);
  const k2 = await until(() => a.got.bin.find((f) => f.e === c2?.e), 8000);
  ok(c2 && c2.e === ((e1 + 1) & 255) && k2?.key, "xin đúng bộ nén: bộ nén mới (e + 1), khung đầu là khung khóa",
    { e1, c2, k2 });

  console.log("4. Đổi sang tab đã mở: có hình của tab đó ngay (Chrome không vẽ tab nền)");
  const tabs0 = await until(() => a.got.json.filter((m) => m.t === "tabs").at(-1), 5000);
  const first = tabs0?.active;
  a.send({ t: "newtab", url: page("hai", anim, "#fafaf0") });
  await until(() => a.got.json.some((m) => m.t === "tabs" && m.list.length === 2), 8000);
  await sleep(800);
  let okSwitch = 0;
  for (let i = 0; i < 4; i++) {
    const tabs = a.got.json.filter((m) => m.t === "tabs").at(-1);
    const to = tabs.list.find((t) => t.id !== tabs.active)?.id;
    const t0 = Date.now();
    a.send({ t: "tab", id: to });
    if (await until(() => a.got.bin.some((f) => f.at > t0 + 30), 1500)) okSwitch++;
    await until(() => a.got.json.filter((m) => m.t === "tabs").at(-1)?.active === to, 3000);
  }
  ok(okSwitch === 4, "4/4 lần đổi tab đều có khung mới trong 1,5 giây", { okSwitch });

  console.log("5. Đóng tab: tab còn lại vẫn đúng cỡ khung xem (không 1280×800 của cửa sổ)");
  const cur = a.got.json.filter((m) => m.t === "tabs").at(-1);
  const other = cur.list.find((t) => t.id !== first)?.id;
  if (cur.active !== other) { a.send({ t: "tab", id: other }); await sleep(800); }
  const t5 = Date.now();
  a.send({ t: "closetab", id: other });
  await until(() => a.got.bin.filter((f) => f.at > t5 + 300).length >= 3, 6000);
  const after = a.got.bin.filter((f) => f.at > t5 + 300);
  ok(after.length >= 3 && after.every((f) => f.w === 900 && f.h === 700), "khung sau khi đóng tab: 900×700",
    after.slice(0, 4).map((f) => `${f.w}x${f.h}`));

  console.log("6. Khung xem bản cũ (không xin v: 2): 1 byte cờ như trước");
  const o1 = viewer({ v: 1 });
  await o1.open;
  o1.size(800, 600);
  await until(() => o1.cfgs().find((m) => m.w === 800) && o1.got.bin.length >= 2, 15_000);
  const ob = o1.got.bin[0];
  // Khung xem bản cũ đọc cỡ trang từ cấu hình video (và tin meta khi cỡ đổi), cờ khung khóa ở byte đầu, phần còn lại là
  // dữ liệu VP9.
  ok(ob && ob.key && ob.e === undefined && o1.cfgs().some((m) => m.w === 800 && m.h === 600),
    "khung 1 byte cờ, cỡ trang trong cấu hình video như trước", { ob, cfg: o1.cfgs() });
  o1.ws.close();

  console.log("7. Một khung xem một luồng hình: kết nối mới cùng cid thay kết nối cũ");
  const b = viewer({ cid: "pane-1" });
  await b.open;
  b.size(900, 700);
  await until(() => a.got.closed, 5000);
  await sleep(300);
  ok(a.got.closed && core.state("t").viewers.size === 1, "kết nối cũ bị đóng, chỉ còn một người xem",
    { closed: a.got.closed, viewers: core.state("t").viewers.size });
  const c3 = viewer({ cid: "pane-2" });
  await c3.open;
  c3.size(900, 700);
  await sleep(500);
  ok(!b.got.closed && core.state("t").viewers.size === 2, "cid khác (khung xem thứ hai): không đóng nhau",
    core.state("t").viewers.size);
  c3.ws.close(); b.ws.close();

  console.log("8. Không ai xem 5 giây: cửa sổ thu nhỏ (Chrome thôi vẽ); agent thao tác thì mở lại");
  await until(() => core.state("t").viewers.size === 0, 3000);
  await sleep(5800);
  const bc = await CDP.open((await devJson(`${base}/json/version`)).webSocketDebuggerUrl);
  const state = async () => {
    const t = (await devJson(`${base}/json/list`)).find((x) => x.type === "page" && x.id === core.state("t").tab);
    const w = await bc.send("Browser.getWindowForTarget", { targetId: t.id });
    return (await bc.send("Browser.getWindowBounds", { windowId: w.windowId })).bounds.windowState;
  };
  ok((await state()) === "minimized", "không người xem, agent rảnh: cửa sổ thu nhỏ", await state());
  const r = await core.tool("t", { action: "eval", expression: "document.visibilityState" });
  ok((await state()) === "normal" && /visible/.test(JSON.stringify(r)), "agent thao tác: cửa sổ mở lại, trang hiện",
    { st: await state(), r });

  console.log("9. Agent đang làm việc (giữa hai lần gọi công cụ), không ai xem: không thu nhỏ, trang giữ focus");
  await core.tool("t", { action: "navigate", url: page("menu", `<input id=q><ul id=m hidden><li>Một<li>Hai</ul><script>
    q.onfocus = () => { m.hidden = false; }; q.onblur = () => { m.hidden = true; };
    window.vis = 0; document.addEventListener("visibilitychange", () => { window.vis++; });</script>`) });
  await core.tool("t", { action: "eval", expression: "document.getElementById('q').focus()" });
  await sleep(6500);
  const r9 = await core.tool("t", { action: "eval",
    expression: "JSON.stringify({ open: !document.getElementById('m').hidden, vis: window.vis })" });
  const j9 = JSON.stringify(r9);
  ok((await state()) === "normal" && /open\W+true/.test(j9) && /vis\W+0\b/.test(j9),
    "6,5 giây sau thao tác: cửa sổ vẫn mở, danh sách gợi ý vẫn mở, trang không bị ẩn", { st: await state(), r9 });
  bc.close();

  console.log("10. Hai khung xem khác cỡ: không thay nhau đặt cỡ trang mãi");
  await core.tool("t", { action: "navigate", url: page("hai-cho", anim) });
  const p1 = viewer({ cid: "pane-a" }), p2 = viewer({ cid: "pane-b" });
  await Promise.all([p1.open, p2.open]);
  p1.size(900, 700);
  await until(() => p1.got.bin.some((f) => f.w === 900), 15_000);
  p2.size(700, 500);
  await sleep(1500);
  const t10 = Date.now();
  await sleep(2500);
  const seen = p1.got.bin.filter((f) => f.at > t10 && f.w).map((f) => `${f.w}x${f.h}`);
  const flips = seen.filter((x, i) => i && x !== seen[i - 1]).length;
  ok(seen.length >= 5 && flips === 0 && seen[0] === "700x500",
    "khung xem đặt cỡ sau cùng giữ cỡ trang; khung kia nhận hình ở cỡ đó, cỡ không đổi qua lại",
    { n: seen.length, flips, first: seen[0] });
  p1.send({ t: "mouse", type: "mousePressed", x: 10, y: 10, button: "left", buttons: 1, clickCount: 1 });
  p1.send({ t: "mouse", type: "mouseReleased", x: 10, y: 10, button: "left", buttons: 0, clickCount: 1 });
  ok(!!(await until(() => p2.got.bin.find((f) => f.at > Date.now() - 300 && f.w === 900), 5000)),
    "khung kia bấm vào trang: thành chủ cỡ, trang về cỡ của nó");

  console.log("11. Trang của khung xem bị ẩn: tạm dừng nhận hình (kết nối vẫn mở), hiện lại có hình ngay");
  p2.ws.close();
  await sleep(500);
  p1.send({ t: "pause", on: true });
  await sleep(800);
  const n11 = p1.got.bin.length;
  await sleep(1500);
  ok(p1.got.bin.length - n11 <= 1 && !p1.got.closed, "tạm dừng: không còn khung (trang có hoạt ảnh), kết nối còn",
    { more: p1.got.bin.length - n11 });
  const t11 = Date.now();
  p1.send({ t: "pause", on: false });
  const f11 = await until(() => p1.got.bin.find((f) => f.at > t11), 3000);
  ok(!!f11 && f11.at - t11 < 2000, "xem lại: khung mới trong 2 giây (máy thử có thể rất bận)", f11 && f11.at - t11);
  p1.ws.close();
} catch (e) {
  fail++;
  console.log("  ✗ lỗi:", e.stack ?? e);
} finally {
  await done();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
