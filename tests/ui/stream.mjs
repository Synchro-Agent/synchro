// Kiểm thử giao diện bằng Chrome ẩn (hồ sơ riêng) trên npm run dev:mock. Chạy tay: node tests/ui/stream.mjs
// Chữ hiện dần theo thời gian thực, nút Dừng hủy luôn lượt ở máy chủ, bản sửa artifact (SEARCH/REPLACE) thành phiên bản mới.
import { settle, waitFor } from "../lib/wait.mjs";
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, readdirSync, statSync, writeFileSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";

const B = process.env.BASE ?? "http://localhost:3200", LLM = process.env.MOCK_URL ?? "http://127.0.0.1:4010";
const CDP = Number(process.env.CDP_PORT ?? 9334);
const SCR = (await import("node:os")).tmpdir() + "/synchro-ui/";
(await import("node:fs")).mkdirSync(SCR, { recursive: true });
const DL = SCR + `dl-${CDP}`, PROF = SCR + `chrome-prof-${CDP}`;
rmSync(DL, { recursive: true, force: true }); mkdirSync(DL, { recursive: true });
rmSync(PROF, { recursive: true, force: true });
const ONLY = process.argv[2] ?? "";

// Tài khoản test của bản local, xóa mức dùng cũ.
const email = "admin@synchro.test", password = "synchro-mock-123";
let cookie = "";
const api = async (p, body) => {
  const r = await fetch(B + p, { method: "POST", headers: { "content-type": "application/json", origin: B, cookie }, body: JSON.stringify(body) });
  for (const c of r.headers.getSetCookie?.() ?? []) if (c.startsWith("synchro_session=")) cookie = c.split(";")[0];
  return r.status;
};
await api("/api/auth/login", { email, password });
{ const R = createRequire(process.cwd() + "/package.json");
  const db = new (R("better-sqlite3"))(process.cwd() + "/data-mock/synchro.db"); db.pragma("busy_timeout = 5000");
  db.prepare("DELETE FROM usage_events WHERE user_id = (SELECT id FROM users WHERE email = ?)").run(email); db.close(); }
if (!cookie) throw new Error("login failed");

const chrome = spawn(process.env.CHROME_PATH ?? (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome"), ["--headless=new", "--mute-audio", `--remote-debugging-port=${CDP}`, `--user-data-dir=${PROF}`, "--window-size=1440,900", "--no-first-run", "--no-default-browser-check", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ver; for (let i = 0; i < 300 && !ver; i++) { await sleep(200); ver = await fetch(`http://127.0.0.1:${CDP}/json/version`).then((r) => r.json()).catch(() => null); }

const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let seq = 0; const waits = new Map(); const handlers = [];
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waits.has(m.id)) { const [ok, no] = waits.get(m.id); waits.delete(m.id); m.error ? no(new Error(JSON.stringify(m.error))) : ok(m.result); }
  else if (m.method) for (const h of handlers) h(m);
});
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { const id = ++seq; waits.set(id, [ok, no]); ws.send(JSON.stringify({ id, method, params, sessionId })); });

const downloads = [];
handlers.push((m) => {
  if (m.method === "Browser.downloadWillBegin") downloads.push({ guid: m.params.guid, name: m.params.suggestedFilename, state: "start" });
  if (m.method === "Browser.downloadProgress") { const d = downloads.find((x) => x.guid === m.params.guid); if (d && m.params.state !== "inProgress") d.state = m.params.state; }
});
await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: DL, eventsEnabled: true });
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId: S } = await send("Target.attachToTarget", { targetId, flatten: true });
const P = (method, params) => send(method, params, S);
const logs = [];
handlers.push((m) => { if (m.method === "Runtime.consoleAPICalled") logs.push(m.params.args.map((a) => a.value ?? a.description ?? "").join(" ")); });
// Khung artifact (sandbox, nguồn gốc ẩn danh) chạy ở tiến trình riêng: gắn vào từng khung con để chặn in và đọc log.
handlers.push(async (m) => {
  if (m.method !== "Target.attachedToTarget") return;
  const s = m.params.sessionId;
  await send("Runtime.enable", {}, s).catch(() => {});
  await send("Page.enable", {}, s).catch(() => {});
  await send("Page.addScriptToEvaluateOnNewDocument", { source: HOOK, runImmediately: true }, s).catch(() => {});
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, s).catch(() => {});
  await send("Runtime.runIfWaitingForDebugger", {}, s).catch(() => {});
});
await P("Runtime.enable"); await P("Page.enable"); await P("Network.enable");
await P("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
await P("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
// Chặn hộp thoại in ở mọi khung (kể cả khung artifact và khung ẩn cùng nguồn gốc), ghi lại nội dung sẽ in.
var HOOK; await P("Page.addScriptToEvaluateOnNewDocument", { runImmediately: true, source: HOOK = `(() => {
  const hook = (w) => { try { w.print = () => { const d = w.document; console.log("PRINT", JSON.stringify({ title: d.title, slides: d.querySelectorAll("section.slide,[data-slide]").length, html: d.documentElement.outerHTML })); }; } catch {} };
  hook(window);
  if (window === top) new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.tagName === "IFRAME" && !n.src && !n.srcdoc) hook(n.contentWindow); }).observe(document, { childList: true, subtree: true });
})();` });

const ev = async (expr) => { const r = await P("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
const until = async (expr, ms = 30000, what = expr) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return; await sleep(300); } throw new Error("timeout: " + what); };
// Bấm chuột thật vào giữa phần tử.
const click = async (expr, what) => {
  const r = await ev(`(() => { const el = ${expr}; if (!el) return null; el.scrollIntoView({ block: "center" }); const b = el.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  if (!r) throw new Error("not found: " + what);
  const hit = await ev(`(() => { const e = document.elementFromPoint(${r[0]}, ${r[1]}); return e ? e.tagName + "." + e.className : "none"; })()`);
  if (process.env.DBG) { await sleep(250); console.log("    click", what, r.map(Math.round), "→", hit, await ev("JSON.stringify(window.__ev)")); }
  if (process.env.DBG) await ev(`window.__ev = []; for (const t of ["pointerdown","mousedown","mouseup","click"]) addEventListener(t, (e) => __ev.push(t + ":" + e.target.tagName), { capture: true, once: true }); 1`);
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await P("Input.dispatchMouseEvent", { type, x: r[0], y: r[1], button: "left", clickCount: 1 });
};
const byText = (sel, text) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.textContent.trim().startsWith(${JSON.stringify(text)}))`;

await P("Page.navigate", { url: B + "/" });
await until(`!!document.querySelector("textarea")`, 30000, "app loaded");
await sleep(1500);







let pass = 0, fail = 0;
const ok = (c, n, x = "") => { c ? pass++ : fail++; console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(x).slice(0, 300)); };
const shot = async (n) => { const { data } = await P("Page.captureScreenshot", { format: "png" }); writeFileSync(`${SCR}st-${n}.png`, Buffer.from(data, "base64")); };
const sendMsg = async (t) => { await click(`document.querySelector("textarea")`, "composer"); await P("Input.insertText", { text: t }); await P("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }); };
const aiText = `(() => { const m = [...document.querySelectorAll(".ai-msg")].at(-1)?.cloneNode(true); if (!m) return ""; m.querySelectorAll(".wl-status").forEach((x) => x.remove()); return m.textContent; })()`;
const lastAi = () => ev(aiText);
const streams = () => fetch(`${LLM}/_debug/streams`).then((r) => r.json());
await fetch(B + "/api/caps", { method: "PATCH", headers: { "content-type": "application/json", origin: B, cookie }, body: JSON.stringify({ art: true }) });
try {
  await sleep(800);
  await click(byText(".nav-item", "Đoạn chat mới"), "new"); await sleep(800);
  const s0 = await streams();
  await sendMsg("kể một câu chuyện dài #streamslow");
  await until(`${aiText}.length > 20`, 15000, "first words");
  const a = (await lastAi()).length; await sleep(900); const b = (await lastAi()).length;
  ok(a > 0 && b > a, `chữ hiện dần khi model đang viết (${a} → ${b} ký tự)`);
  ok(await ev(`!document.querySelector(".ai-msg .thinking")`), "có chữ rồi thì không còn dòng Đang suy nghĩ");
  await shot("1-streaming");
  await click(`document.querySelector("button.send")`, "stop");
  await sleep(700);
  const c = (await lastAi()).length; await sleep(1200); const d = (await lastAi()).length;
  ok(c > 0 && c === d, `bấm Dừng: chữ ngừng ngay, giữ phần đã viết (${d} ký tự)`);
  ok(await ev(`!!document.querySelector(".actions.in")`), "câu trả lời bị dừng vẫn có nút sao chép, viết lại");
  const s1 = await streams();
  ok(s1.aborted > s0.aborted, "luồng tới nhà cung cấp bị ngắt (máy chủ hủy lượt, không tốn thêm token)", JSON.stringify({ s0, s1 }));
  await shot("2-stopped");

  await click(byText(".nav-item", "Đoạn chat mới"), "new"); await sleep(800);
  await sendMsg("tạo trang web giới thiệu quán cà phê");
  await until(`[...document.querySelectorAll(".art-card:not(.busy)")].length >= 1 && !document.querySelector(".ai-msg .thinking")`, 30000, "artifact v1");
  await sleep(1500);
  await sendMsg("#rev 7");
  await until(`[...document.querySelectorAll(".art-card")].length >= 2 && ![...document.querySelectorAll(".art-card")].some((x) => x.classList.contains("busy"))`, 30000, "artifact v2");
  await waitFor(async () => /Phiên bản 2/.test(await ev(`[...document.querySelectorAll(".art-card")].at(-1)?.textContent ?? ""`)), 5000);
  const card = await ev(`[...document.querySelectorAll(".art-card")].at(-1).textContent`);
  ok(/Phiên bản 2/.test(card) && /Đã sửa 1 chỗ/.test(card), "bản sửa SEARCH/REPLACE thành phiên bản 2, thẻ ghi số chỗ đã sửa: " + card);
  ok(await ev(`(() => { const f = document.querySelector(".art-panel iframe, .art-frame iframe, iframe"); return !!f; })()`), "khung xem trước mở phiên bản mới");
  await shot("3-patch");
  await P("Page.reload", {}); await sleep(3500);
  await click(`[...document.querySelectorAll(".chat-item")].find((e) => /giới thiệu quán/i.test(e.textContent))`, "open chat");
  await waitFor(async () => /Phiên bản 2/.test(await ev(`[...document.querySelectorAll(".art-card")].at(-1)?.textContent ?? ""`)), 8000);
  // Vế phủ định (không hiện "chưa khớp"): thẻ phải đứng yên một lúc rồi mới đọc, không đọc ngay khi "Phiên bản 2" vừa xuất hiện.
  const card2 = (await settle(() => ev(`[...document.querySelectorAll(".art-card")].at(-1)?.textContent ?? ""`), 500, 4000)) ?? "";
  ok(/Phiên bản 2/.test(card2) && !/chưa khớp/.test(card2), "tải lại trang: bản sửa vẫn áp đúng từ lịch sử");
} catch (e) { ok(false, "lỗi khi chạy", e.stack); await shot("fail"); }
console.log(`${pass}/${pass + fail} đạt`);
ws.close(); chrome.kill(); process.exit(fail ? 1 : 0);
