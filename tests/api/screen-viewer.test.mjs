// Khung xem trình duyệt Synchro (ui/screenview.ts, đúng mã của BrowserPane) chạy trong một Chrome thật, nhận hình từ
// screen() của workspace/browser-core.mjs với một Chrome khác: kiểm từng khung đã vẽ khi cuộn, đổi cỡ khung xem và mất
// kết nối — không khung nào bị kéo méo (tỉ lệ điểm ảnh khác tỉ lệ trang, hay vẽ khác cỡ CSS của chính nó), không khối
// xám / xanh của bộ giải mã hỏng, không dải trống / đoạn nội dung sai chỗ (thước đo vẽ trong trang mẫu), không lỗi giải
// mã; mất kết nối thì tự nối lại, hình quay lại; workspace khởi động chậm thì khung xem chờ chứ không nối lại mãi.
// Không cần máy chủ Next. Máy không có Chrome thì bỏ qua.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { WebSocketServer } from "ws";
import { findChrome } from "../../tools/mock-workspace.mjs";

process.env.SYNCHRO_VIDEO = "page";
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const { createBrowser, devJson, CDP } = await import("../../workspace/browser-core.mjs");
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x).slice(0, 600));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROME = findChrome();
if (!CHROME) { console.log("(máy này không có Chrome: bỏ qua)"); console.log("\n0 đạt, 0 lỗi"); process.exit(0); }

// Mã khung xem: biên dịch ui/screenview.ts (chỉ bỏ kiểu) để trang thử chạy đúng mã của ứng dụng.
const ts = createRequire(path.join(ROOT, "package.json"))("typescript");
const viewerJs = ts.transpileModule(fs.readFileSync(path.join(ROOT, "ui/screenview.ts"), "utf8"),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;

// Trang mẫu: thước đo dọc bên trái — mỗi dải 40 px CSS mang số thứ tự của nó (8 ô đen / trắng) và một ô đen luôn có;
// khung xem đọc lại thước trên từng khung đã vẽ để biết trang có liền mạch, đúng thứ tự, đúng chiều cao không.
const PAGE = `<!doctype html><meta charset=utf-8><title>thuoc</title>
<body style="margin:0;background:#fff;font:17px/1.6 Georgia,serif"><main style="margin-left:170px;padding:16px">
${Array.from({ length: 120 },
    (_, i) => `<p>Đoạn ${i}: trình duyệt của Synchro truyền hình bằng video, chữ nét ở mật độ 2x.</p>`).join("")}
</main><script>
const H = Math.min(10200, document.documentElement.scrollHeight), c = document.createElement("canvas");
c.width = 144; c.height = H; c.style.cssText = "position:absolute;left:0;top:0;width:144px;height:" + H + "px";
const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 144, H); g.fillStyle = "#000";
for (let n = 0; n * 40 < H && n < 256; n++) {
  [...Array(8)].map((_, i) => (n >> (7 - i)) & 1).concat([1])
    .forEach((b, i) => { if (b) g.fillRect(i * 16, n * 40, 16, 40); });
}
document.body.appendChild(c);
</script>`;
// Trang khung xem: canvas trong một ô cố định (như .bp-view), đo mỗi khung vừa vẽ (hook observe của khung xem).
const VIEWER = `<!doctype html><meta charset=utf-8><style>html,body{margin:0}
#view{position:relative;width:900px;height:640px;overflow:hidden;background:#fff}
#view canvas{display:block;height:auto;max-width:none}</style>
<div id=view><canvas id=cv></canvas></div>
<script type=module>
import { createScreenView } from "/screenview.js";
const cv = document.getElementById("cv"), view = document.getElementById("view");
const T = window.T = { draws: [], bad: [], states: [], errs: 0, n: 0 };
const sc = document.createElement("canvas"), g = sc.getContext("2d", { willReadFrequently: true });
const check = (e) => {
  const r = cv.getBoundingClientRect(), why = [];
  // Kéo méo: tỉ lệ điểm ảnh của canvas khác tỉ lệ trang của khung, hoặc canvas hiện khác cỡ CSS của chính khung.
  if (Math.abs(cv.height / cv.width - e.cssH / e.css) > 0.01) why.push("aspect");
  if (Math.abs(r.width - e.css) > 2 || Math.abs(r.height - e.cssH) > 2) why.push("scaled");
  const W = Math.round(cv.width / 4), H = Math.round(cv.height / 4), k = cv.height / e.cssH / 4;
  sc.width = W; sc.height = H; g.drawImage(cv, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  const L = (x, y) => { const i = (y * W + x) * 4; return (d[i] + d[i + 1] + d[i + 2]) / 3; };
  let green = 0, grey = 0;
  for (let by = 0; by + 8 <= H; by += 8) for (let bx = 0; bx + 8 <= W; bx += 8) {
    let r0 = 0, g0 = 0, b0 = 0, s = 0, s2 = 0;
    for (let y = by; y < by + 8; y++) for (let x = bx; x < bx + 8; x++) {
      const i = (y * W + x) * 4, v = (d[i] + d[i + 1] + d[i + 2]) / 3;
      r0 += d[i]; g0 += d[i + 1]; b0 += d[i + 2]; s += v; s2 += v * v;
    }
    r0 /= 64; g0 /= 64; b0 /= 64; const m = s / 64, sd = Math.sqrt(Math.max(0, s2 / 64 - m * m));
    if (g0 > r0 + 40 && g0 > b0 + 40) green++;
    if (sd < 1.5 && m > 100 && m < 150 && Math.abs(r0 - g0) < 6 && Math.abs(b0 - g0) < 6) grey++;
  }
  if (green) why.push("green"); if (grey > 2) why.push("grey");
  // Thước: các dải liền nhau phải tăng đúng 1, cao đúng 40 px CSS; hàng không có ô đen giữa hai dải là dải trống.
  const xs = [...Array(9)].map((_, i) => Math.min(W - 1, Math.round((8 + 16 * i) * k)));
  const runs = [];
  for (let y = 0; y < H; y++) {
    const b = xs.map((x) => (L(x, y) < 128 ? 1 : 0));
    const key = b[8] ? b.slice(0, 8).join("") : "-";
    const last = runs.at(-1); if (last && last.key === key) last.len++; else runs.push({ key, len: 1 });
  }
  const solid = runs.filter((x) => x.len >= 3);
  for (let i = 1; i < solid.length; i++) {
    const a = solid[i - 1], b = solid[i];
    if (a.key === "-" || b.key === "-") { if (i < solid.length - 1 && b.key === "-") why.push("blank"); continue; }
    if (parseInt(b.key, 2) !== parseInt(a.key, 2) + 1) why.push("order");
    if (i < solid.length - 1 && Math.abs(b.len - 40 * k) > 3) why.push("bandlen");
  }
  T.draws.push({ t: performance.now(), w: e.css, h: e.cssH, cw: cv.width });
  if (why.length) {
    T.bad.push({ why: [...new Set(why)], w: e.css, cw: cv.width, ch: cv.height, rw: Math.round(r.width) });
  }
};
const sv = createScreenView({ view, canvas: cv, ticket: async () => new URLSearchParams(location.search).get("ws"),
  viewport: () => null, onState: (s) => T.states.push(s), onMsg: () => {}, onShown: () => {},
  observe: (e) => { if (e.k === "draw" && e.kind === "v") check(e); if (e.k === "decerr") T.errs++;
    if (e.k === "connect") T.n++; } });
sv.setVisible(true);
T.send = (o) => sv.send(o);
</script>`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-screen-viewer-"));
const free = () => new Promise((r) => {
  const s = http.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); });
});
const chrome = async (name, extra = []) => {
  const port = await free(), prof = path.join(tmp, name);
  const proc = spawn(CHROME, ["--headless=new", "--no-first-run", "--no-default-browser-check", "--mute-audio",
    "--use-mock-keychain", "--password-store=basic", `--remote-debugging-port=${port}`, "--remote-allow-origins=*",
    `--user-data-dir=${prof}`, "--force-device-scale-factor=2", ...extra, "about:blank"], { stdio: "ignore" });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) {
    if (await devJson(`${base}/json/version`, "GET", 1500).then(() => true, () => false)) break;
    await sleep(150);
  }
  return { proc, base };
};
const src = await chrome("src", ["--window-size=1280,800", "--disable-features=ElasticOverscroll"]);
const vw = await chrome("viewer", ["--window-size=1200,900"]);
const core = createBrowser({ up: async () => src.base, downloads: () => path.join(tmp, "dl"), pageVideo: true });
// Workspace khởi động chậm (container / Chromium mới bật, VPS bận): lần bật đầu mất 8 giây.
let slowFirst = true;
const slowUp = async () => { if (slowFirst) { slowFirst = false; await sleep(8000); } return src.base; };
const slow = createBrowser({ up: slowUp,
  downloads: () => path.join(tmp, "dl2"), pageVideo: true });
const sockets = new Set();
const srv = http.createServer((q, s) => {
  const p = new URL(q.url, "http://x").pathname;
  const body = p === "/screenview.js" ? viewerJs : p === "/viewer.html" ? VIEWER : p === "/page.html" ? PAGE : null;
  if (body == null) return s.writeHead(404).end();
  s.writeHead(200, { "content-type": p.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8" }).end(body);
});
srv.on("connection", (c) => { sockets.add(c); c.on("close", () => sockets.delete(c)); });
const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false });
srv.on("upgrade", (q, sock, head) => wss.handleUpgrade(q, sock, head, (ws) => (q.url.startsWith("/slow")
  ? slow.screen(ws, "s") : core.screen(ws, "v")).catch((e) => {
  console.log("screen:", e.message); ws.close();
})));
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const HTTP = `http://127.0.0.1:${srv.address().port}`;
const vt = (await devJson(`${vw.base}/json/list`)).find((t) => t.type === "page");
const V = await CDP.open(vt.webSocketDebuggerUrl);
const ev = async (e) => (await V.send("Runtime.evaluate",
  { expression: e, returnByValue: true, awaitPromise: true }))?.result?.value;
const until = async (e, ms = 15_000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await ev(e)) return true; await sleep(100); }
  return false;
};
const wsUrl = (p) => `${HTTP}/viewer.html?ws=${encodeURIComponent(HTTP.replace("http", "ws") + p)}`;
const wheel = (dy) => V.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 500, y: 320, deltaX: 0, deltaY: dy });
const done = async () => {
  V.close(); for (const c of wss.clients) c.terminate(); srv.close();
  src.proc.kill("SIGKILL"); vw.proc.kill("SIGKILL");
  await sleep(300); fs.rmSync(tmp, { recursive: true, force: true });
};

try {
  await V.send("Page.enable");
  await V.send("Page.navigate", { url: wsUrl("/") });
  ok(await until("window.T && T.states.includes('open')"), "khung xem nối được tới screen()");
  await ev(`T.send({ t: "go", url: ${JSON.stringify(`${HTTP}/page.html`)} })`);
  ok(await until("T.draws.length > 0", 20_000), "có khung hình đầu");
  await sleep(1500);
  const snap = () => ev("({ n: T.draws.length, bad: T.bad.length, errs: T.errs })");

  console.log("1. Cuộn: không khung méo / hỏng / dải trống");
  let s0 = await snap();
  for (let b = 0; b < 4; b++) { for (let i = 0; i < 10; i++) { await wheel(90); await sleep(16); } await sleep(350); }
  for (let i = 0; i < 40; i++) { await wheel(-60); await sleep(16); }
  await sleep(1200);
  let s1 = await snap();
  ok(s1.n - s0.n >= 10, "cuộn: nhận và vẽ nhiều khung", { drawn: s1.n - s0.n });
  ok(s1.bad === s0.bad && s1.errs === 0, "cuộn: 0 khung hỏng, 0 lỗi giải mã", await ev("T.bad.slice(-5)"));

  console.log("2. Đổi cỡ khung xem (kéo từng bước rồi dừng): khung cũ không bị kéo giãn, khung đúng cỡ tới nhanh");
  s0 = await snap();
  for (let i = 1; i <= 12; i++) {
    await ev(`document.getElementById("view").style.width = "${900 - i * 20}px"`);
    await sleep(60);
  }
  const t0 = await ev("performance.now()");
  ok(await until(`T.draws.some((d) => d.t > ${t0} && d.w === 660)`, 5000), "khung đúng cỡ mới (660 px CSS) tới");
  const lag = await ev(`(T.draws.find((d) => d.t > ${t0} && d.w === 660)?.t ?? 1e9) - ${t0}`);
  ok(lag < 1000, "khung đúng cỡ tới trong 1 giây sau lần đổi cuối", { lag });
  await ev(`document.getElementById("view").style.width = "900px"`);
  await until(`T.draws.at(-1)?.w === 900`, 5000);
  await sleep(500);
  s1 = await snap();
  ok(s1.bad === s0.bad && s1.errs === 0, "đổi cỡ: 0 khung kéo méo / hỏng", await ev("T.bad.slice(-5)"));

  console.log("3. Mất kết nối: tự nối lại, hình quay lại, không khung hỏng");
  s0 = await snap();
  for (const c of wss.clients) c.terminate();
  ok(await until("T.states.at(-1) === 'open' && T.states.length > 1", 8000), "tự nối lại (không cần bấm Kết nối lại)",
    await ev("T.states"));
  const n0 = await ev("T.draws.length");
  for (let i = 0; i < 10; i++) { await wheel(80); await sleep(16); }
  ok(await until(`T.draws.length > ${n0}`, 5000), "sau khi nối lại: có khung mới");
  await sleep(800);
  s1 = await snap();
  ok(!(await ev("T.states.includes('closed')")), "mất kết nối ngắn: không chuyển sang trạng thái đã ngắt",
    await ev("T.states"));
  ok(s1.bad === s0.bad && s1.errs === 0, "nối lại: 0 khung hỏng", await ev("T.bad.slice(-5)"));

  console.log("4. Workspace khởi động chậm (8 giây): khung xem chờ, không nối lại liên tục");
  await V.send("Page.navigate", { url: "about:blank" });
  await sleep(500);
  await V.send("Page.navigate", { url: wsUrl("/slow") });
  ok(await until("window.T && T.draws.length > 0", 25_000), "có khung hình đầu sau khi workspace bật xong",
    await ev("window.T && T.states"));
  ok((await ev("T.n")) === 1, "chỉ một lần nối (máy chủ trả lời ping trong lúc khởi động)", await ev("T.n"));
} catch (e) {
  fail++;
  console.log("  ✗ lỗi:", e.stack ?? e);
} finally {
  await done();
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
