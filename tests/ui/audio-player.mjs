// Xem trước tệp âm thanh trong đoạn chat (ui/filepreview.tsx dùng ui/audioplayer.tsx) bằng Chrome ẩn trên
// npm run dev:mock. Chạy tay: node tests/ui/audio-player.mjs (SHOTS=<thư mục> để lưu ảnh chụp).
// Bản ngắn: dạng sóng theo mẫu âm thanh thật, tua bằng phím. Bản dài: không tải lại và giải mã cả tệp để vẽ.
// Bấm, kéo, chạm, bản ghi không có thời lượng: tests/ui/audio-states.mjs (không cần máy chủ).
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";

const B = process.env.BASE ?? "http://localhost:3200";
const SCR = `${tmpdir()}/synchro-ui/`;
const SHOTS = process.env.SHOTS ?? "";
mkdirSync(SCR, { recursive: true });
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const PROF = SCR + "chrome-prof-audio-player";
rmSync(PROF, { recursive: true, force: true });
const email = "admin@synchro.test", password = "synchro-mock-123";
const JSON_HDR = { "content-type": "application/json" };
let cookie = "";
const api = async (method, p, body) => {
  const headers = { ...JSON_HDR, origin: B, cookie };
  const r = await fetch(B + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  for (const c of r.headers.getSetCookie?.() ?? []) if (c.startsWith("synchro_session=")) cookie = c.split(";")[0];
  let j = null;
  try { j = await r.json(); } catch { /* phản hồi không phải JSON (vd. 204): không cần nội dung */ }
  return { s: r.status, j };
};
await api("POST", "/api/auth/login", { email, password });
if (!cookie) throw new Error("login failed");

const R = createRequire(process.cwd() + "/package.json");
const openDb = () => {
  const d = new (R("better-sqlite3"))(process.cwd() + "/data-mock/synchro.db");
  d.pragma("busy_timeout = 5000");
  return d;
};
let uid = "";
{
  const db = openDb();
  uid = db.prepare("SELECT id FROM users WHERE email = ?").get(email).id;
  db.close();
}

// WAV 16-bit mono 8 kHz: một phần ba to, một phần ba rất nhỏ, một phần ba to — để kiểm dạng sóng lấy từ mẫu thật.
const wavOf = (sec) => {
  const rate = 8000, n = rate * sec, third = n / 3, b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const amp = i >= third && i < third * 2 ? 0.03 : 0.8;
    b.writeInt16LE(Math.round(Math.sin(i / 6) * amp * 32000), 44 + i * 2);
  }
  return b;
};

const CHROME = process.env.CHROME_PATH
  ?? (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");
// Cổng gỡ lỗi 0: Chrome tự chọn cổng trống rồi ghi vào DevToolsActivePort, không đụng các bộ kiểm thử chạy song song.
const chrome = spawn(CHROME, [
  "--headless=new", "--mute-audio", "--remote-debugging-port=0", `--user-data-dir=${PROF}`, "--window-size=1440,900",
  "--no-first-run", "--no-default-browser-check", "--autoplay-policy=no-user-gesture-required", "about:blank",
], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ver;
for (let i = 0; i < 300 && !ver; i++) {
  await sleep(200);
  const portFile = `${PROF}/DevToolsActivePort`;
  const port = existsSync(portFile) ? readFileSync(portFile, "utf8").split("\n")[0].trim() : "";
  if (!port) continue;
  ver = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json())
    .catch((e) => { console.debug("  (Chrome chưa sẵn sàng:", e.message, ")"); return null; });
}
if (!ver) throw new Error("Chrome không mở cổng gỡ lỗi");
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let seq = 0;
const waits = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (!m.id || !waits.has(m.id)) return;
  const [ok, no] = waits.get(m.id);
  waits.delete(m.id);
  if (m.error) no(new Error(JSON.stringify(m.error))); else ok(m.result);
});
const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
  const id = ++seq;
  waits.set(id, [ok, no]);
  ws.send(JSON.stringify({ id, method, params, sessionId }));
});
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId: S } = await send("Target.attachToTarget", { targetId, flatten: true });
const P = (method, params) => send(method, params, S);
await P("Runtime.enable"); await P("Page.enable"); await P("DOM.enable");
const view = (width, height, mobile) =>
  P("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
const desk = () => view(1440, 900, false);
await desk();
await P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });

const ev = async (expr) => {
  const r = await P("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const until = async (expr, ms = 30000, what = expr) => {
  const t = Date.now();
  while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return; await sleep(200); }
  throw new Error("timeout: " + what);
};
const mouse = (type, x, y) => P("Input.dispatchMouseEvent", {
  type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1,
});
const tap = async (x, y) => {
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await mouse(type, x, y);
};
const rect = (expr) => ev(`(() => { const el = ${expr}; if (!el) return null; el.scrollIntoView({ block: "center" });
  const b = el.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`);
const click = async (expr, what) => {
  const r = await rect(expr);
  if (!r) throw new Error("not found: " + what);
  await tap(r[0] + r[2] / 2, r[1] + r[3] / 2);
};
const key = async (k, vk) => {
  await P("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k, windowsVirtualKeyCode: vk });
  await P("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: vk });
  await sleep(150);
};
const results = [];
const ok = (c, n, x = "") => {
  results.push([c, n]);
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500));
};
const shot = async (n) => {
  const { data } = await P("Page.captureScreenshot", { format: "png" });
  writeFileSync(`${SHOTS || SCR}/audio-player-${n}.png`, Buffer.from(data, "base64"));
};
// Trạng thái một trình phát: đồng hồ, giá trị thanh tua, phần trăm đã tô của dạng sóng, chiều cao các vạch.
const state = (root) => ev(`(() => {
  const p = ${root}; if (!p) return null;
  const w = p.querySelector(".aud-wave"), on = p.querySelector(".aud-wave-row.on");
  const m = /inset\\(0(?:px)? ([\\d.]+)%/.exec(on.style.clipPath || getComputedStyle(on).clipPath);
  return { time: p.querySelector(".aud-time").textContent, now: Number(w.getAttribute("aria-valuenow")),
    max: Number(w.getAttribute("aria-valuemax")), played: m ? 100 - Number(m[1]) : -1,
    bars: [...p.querySelectorAll(".aud-wave-row:not(.on) i")].map((i) => parseFloat(i.style.height)) }; })()`);
const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
// Đoạn giữa nhỏ tiếng hơn hẳn hai đoạn đầu / cuối (bỏ 2 vạch ở mỗi ranh giới).
const quietMiddle = (bars) => {
  const t = Math.floor(bars.length / 3), loud = mean(bars.slice(2, t - 2)), quiet = mean(bars.slice(t + 2, 2 * t - 2));
  return { ok: quiet < loud * 0.5, loud: Math.round(loud), quiet: Math.round(quiet) };
};
// Đã vẽ từ mẫu thật: vạch chờ đều 30%, còn dạng sóng thật của tiếng sin to / nhỏ chỉ có vài mức cao khác nhau.
const peaksIn = (root) => `(() => { const h = [...${root}.querySelectorAll(".aud-wave-row:not(.on) i")]
  .map((i) => parseFloat(i.style.height)); return Math.max(...h) - Math.min(...h) > 20; })()`;

try {
  const chatId = Date.now(), fdir = `${process.cwd()}/data-mock/outputs/${uid}`;
  mkdirSync(fdir, { recursive: true });
  // Bản 3 giây (có dạng sóng) và bản 4 phút (dài hơn mức giải mã: chỉ vạch đều, không tải lại cả tệp để vẽ).
  const outs = [["ban-thu.wav", 3], ["ban-dai.wav", 240]].map(([name, sec], i) => {
    const id = `aud${i}${Date.now().toString(36)}`, data = wavOf(sec);
    writeFileSync(`${fdir}/${id}`, data);
    return { id, name, size: data.length, mime: "audio/wav" };
  });
  {
    const db = openDb();
    const add = db.prepare("INSERT INTO outputs (id, user_id, name, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?)");
    for (const o of outs) add.run(o.id, uid, o.name, o.mime, o.size, Date.now());
    db.close();
  }
  const longOut = outs[1];
  const chat = { id: chatId, title: "Kiểm thử trình phát", msgs: [
    { role: "user", text: "Tạo một đoạn âm thanh", time: chatId },
    { role: "ai", done: true, time: chatId + 1, outs, text: "Đã tạo tệp âm thanh." },
  ] };
  const seed = `(() => { if (location.origin !== ${JSON.stringify(B)}) return;
    const k = "u:${uid}:chats", c = ${JSON.stringify(chat)}; let cur = [];
    try { cur = JSON.parse(localStorage.getItem(k) || "[]"); }
    catch (e) { console.debug("[test] danh sách đoạn chat trong máy hỏng, ghi đè:", e.message); }
    localStorage.setItem(k, JSON.stringify([c, ...cur.filter((x) => x.id !== c.id)])); })()`;
  const { identifier: seedJs } = await P("Page.addScriptToEvaluateOnNewDocument", { source: seed });
  await P("Page.navigate", { url: `${B}/?ap=1#c=${chatId}` });
  await until(`!!document.querySelector(".out-card")`, 40000, "file card");
  await P("Page.removeScriptToEvaluateOnNewDocument", { identifier: seedJs });
  await click(`document.querySelector(".out-card")`, "thẻ tệp");
  const fp = `document.querySelector(".fp-audio .aud-player")`;
  const fpTime = `${fp}.querySelector(".aud-time").textContent`;
  await until(`!!${fp} && / 0:03([.,]0)?$/.test(${fpTime})`, 20000, "file preview player");
  await until(peaksIn(fp), 10000, "chat peaks");
  let st = await state(fp);
  const q2 = quietMiddle(st.bars);
  ok(q2.ok, `đoạn chat: xem trước tệp dùng trình phát chung, dạng sóng theo mẫu thật (${q2.quiet}% < ${q2.loud}%)`, st);
  const native = await ev(`!!document.querySelector(".fp-audio audio[controls]")`);
  ok(!native, "đoạn chat: không còn thẻ <audio controls> riêng");
  await ev(`${fp}.querySelector(".aud-wave").focus()`);
  await key("End", 35);
  st = await state(fp);
  const end = Math.abs(st.now - 3) < 0.15 && st.played > 95;
  ok(end, `đoạn chat: phím End tua tới cuối (${st.now}s, tô ${st.played.toFixed(0)}%)`, st);
  await shot("4-chat-preview");
  await click(`document.querySelectorAll(".out-card")[1]`, "thẻ tệp dài");
  const lp = `document.querySelector(".fp-audio .aud-player")`;
  await until(`/ 4:00$/.test(${lp}.querySelector(".aud-time").textContent)`, 20000, "long preview duration");
  // Chờ quá thời hạn chờ thời lượng của trình phát (2,5 giây) để chắc chắn nó đã quyết định không giải mã.
  await sleep(3500);
  st = await state(lp);
  const fetched = await ev(`performance.getEntriesByType("resource")
    .filter((e) => e.name.includes(${JSON.stringify(longOut.id)}) && e.initiatorType === "fetch").length`);
  const even = st.bars.every((b) => b === 30);
  ok(even && fetched === 0, `đoạn chat: bản 4 phút hiện vạch đều, không tải lại để giải mã (${fetched} lần tải)`, st);
  await ev(`${lp}.querySelector(".aud-wave").focus()`);
  await key("End", 35);
  st = await state(lp);
  ok(Math.abs(st.now - 240) < 0.5, `đoạn chat: bản dài vẫn tua được bằng phím (End → ${st.now}s)`, st);
  {
    const db = openDb();
    const del = db.prepare("DELETE FROM outputs WHERE id = ?");
    for (const o of outs) del.run(o.id);
    db.close();
  }
  for (const o of outs) rmSync(`${fdir}/${o.id}`, { force: true });
  await ev(`(() => { const k = "u:${uid}:chats"; try { const cur = JSON.parse(localStorage.getItem(k) || "[]");
    localStorage.setItem(k, JSON.stringify(cur.filter((c) => c.id !== ${chatId}))); return true; }
    catch (e) { console.debug("[test] không dọn được đoạn chat mẫu trong máy:", e.message); return false; } })()`);
  const gone = { items: [{ kind: "chat", id: String(chatId), upd: Date.now(), deleted: true }] };
  const headers = { ...JSON_HDR, cookie, origin: B };
  await fetch(B + "/api/chats", { method: "PUT", headers, body: JSON.stringify(gone) })
    .catch((e) => console.log("  (cảnh báo: chưa xóa được đoạn chat mẫu trên máy chủ:", e.message, ")"));
} catch (e) {
  ok(false, "lỗi khi chạy", e.stack ?? e.message);
  await shot("error").catch((x) => console.log("  (không chụp được màn hình lỗi:", x.message, ")"));
} finally {
  ws.close();
  chrome.kill();
  // Hồ sơ Chrome tạm (hàng trăm MB): xóa sau khi chạy, đợi Chrome thoát hẳn để không còn tệp đang ghi.
  await new Promise((r) => {
    if (chrome.exitCode !== null) return r();
    chrome.once("exit", r);
    setTimeout(r, 3000);
  });
  rmSync(PROF, { recursive: true, force: true });
}
const bad = results.filter(([c]) => !c).length;
console.log(`\n${results.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
