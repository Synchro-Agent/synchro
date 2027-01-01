// Kiểm thử giao diện bằng Chrome ẩn trên npm run dev:mock (ElevenLabs giả lập). Chạy tay: node tests/ui/speech-g65.mjs
// Các lỗi tìm thấy khi thử Speech trên bản thật (G6.5), xem ở giao diện tiếng Anh, gói Starter (ẩn nhân bản chuyên sâu):
// ước tính credit theo model và theo thời lượng nhạc, chi phí thật của Nhạc / Tách stem khi ElevenLabs không báo trong header và thanh credit cập nhật,
// âm thanh dưới một giây không còn “0:00 / 0:00”, Voice Agent báo rõ khi micro bị chặn, số nhiều tiếng Anh, dấu thập phân, hướng dẫn Tạo giọng khớp số thẻ,
// không còn chữ Việt, danh sách lồng tiếng tự chuyển sang xong (kể cả khi một lần hỏi trạng thái lỗi) và có tiến độ; bố cục điện thoại không tràn ngang.
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const B = process.env.BASE ?? process.env.SYNCHRO_URL ?? "http://localhost:3200";
const CDP = Number(process.env.CDP_PORT ?? 9391);
const M = process.env.MOCK_URL ?? "http://127.0.0.1:4010";
const SCR = (await import("node:os")).tmpdir() + "/synchro-ui/";
mkdirSync(SCR, { recursive: true });
const PROF = SCR + "chrome-prof-speech-g65";
rmSync(PROF, { recursive: true, force: true });
const email = "admin@synchro.test", password = "synchro-mock-123";
let cookie = "";
const api = async (method, p, body) => {
  const r = await fetch(B + p, { method, headers: { "content-type": "application/json", origin: B, cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  for (const c of r.headers.getSetCookie?.() ?? []) if (c.startsWith("synchro_session=")) cookie = c.split(";")[0];
  let j = null; try { j = await r.json(); } catch {}
  return { s: r.status, j };
};
const el = (body) => fetch(`${M}/_debug/el`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
await api("POST", "/api/auth/login", { email, password });
if (!cookie) throw new Error("login failed");
{ const R = createRequire(process.cwd() + "/package.json");
  const db = new (R("better-sqlite3"))(process.cwd() + "/data-mock/synchro.db"); db.pragma("busy_timeout = 5000");
  db.prepare("DELETE FROM usage_events WHERE user_id = (SELECT id FROM users WHERE email = ?)").run(email);
  // Lịch sử Speech của tài khoản thử: bắt đầu sạch để đếm đúng mục vừa tạo.
  db.prepare("DELETE FROM speech_items WHERE user_id = (SELECT id FROM users WHERE email = ?)").run(email); db.close(); }
await api("POST", "/api/admin/apikeys", { id: "elevenlabs", kind: "elevenlabs", key: "sk_mock_eleven_0001", baseUrl: `${M}/elevenlabs` });
// Gói Starter: có nhân bản nhanh, thiết kế, remix nhưng không có nhân bản chuyên sâu (như tài khoản thật lúc thử). Như bản thật: Nhạc / Tách stem không báo character-cost.
await el({ tier: "starter", studio: false, lockMusic: false, used: 1000, reset: true, noPerms: [], noCost: true });
await api("GET", "/api/speech/plan?fresh=1");

// Tệp WAV thật (1,5 giây im lặng) để thả vào các ô chọn tệp.
const wavFile = (sec, name) => { const n = Math.round(sec * 8000), b = Buffer.alloc(44 + n * 2); b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40); const p = SCR + name; writeFileSync(p, b); return p; };
const SONG = wavFile(6, "g65-song.wav"), CLIP = wavFile(5, "g65-clip.wav"),
  VIDEO = wavFile(5, "g65-clip.mp4"); // chỉ cần tên tệp video: máy chủ giả không đọc hình

const chrome = spawn(process.env.CHROME_PATH ?? (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome"),
  ["--headless=new", "--mute-audio", `--remote-debugging-port=${CDP}`, `--user-data-dir=${PROF}`, "--window-size=1440,900", "--no-first-run", "--no-default-browser-check", "--autoplay-policy=no-user-gesture-required", "about:blank"], { stdio: "ignore" });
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
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId: S } = await send("Target.attachToTarget", { targetId, flatten: true });
const P = (method, params) => send(method, params, S);
await P("Runtime.enable"); await P("Page.enable"); await P("DOM.enable"); await P("Network.enable");
const desk = () => P("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await desk();
await P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
// Giao diện tiếng Anh; micro bị trình duyệt chặn khi window.__micDeny (getUserMedia ném NotAllowedError như khung nhúng không có quyền micro).
await P("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.setItem("p:uilang", '"en"');  } catch {}
  (() => { const real = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
    if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async (c) => { if (window.__micDeny) throw new DOMException("Permission denied", "NotAllowedError"); return real(c); }; })();`, runImmediately: true });
// Lần hỏi trạng thái lồng tiếng đầu tiên trả lỗi 504 (như proxy cắt khi máy chủ còn tải âm thanh về): vòng hỏi phải chạy tiếp.
let failDub = 1, dubPolls = 0;
await P("Fetch.enable", { patterns: [{ urlPattern: "*/api/speech/dub?id=*", requestStage: "Request" }] });
handlers.push((m) => {
  if (m.method !== "Fetch.requestPaused" || m.sessionId !== S) return;
  dubPolls++;
  if (failDub-- > 0) void P("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 504, responseHeaders: [{ name: "content-type", value: "text/html" }], body: Buffer.from("<html>504 Gateway Time-out</html>").toString("base64") });
  else void P("Fetch.continueRequest", { requestId: m.params.requestId });
});

const ev = async (expr) => { const r = await P("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
const until = async (expr, ms = 30000, what = expr) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return; await sleep(200); } throw new Error("timeout: " + what); };
const click = async (expr, what) => {
  const r = await ev(`(() => { const el = ${expr}; if (!el) return null; el.scrollIntoView({ block: "center" }); const b = el.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  if (!r) throw new Error("not found: " + what);
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await P("Input.dispatchMouseEvent", { type, x: r[0], y: r[1], button: "left", clickCount: 1 });
};
const fill = (sel, v) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); const set = Object.getOwnPropertyDescriptor(e.constructor.prototype, "value").set; set.call(e, ${JSON.stringify(v)}); e.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
const upload = async (sel, file) => { const { root } = await P("DOM.getDocument", { depth: -1 }); const { nodeId } = await P("DOM.querySelector", { nodeId: root.nodeId, selector: sel }); await P("DOM.setFileInputFiles", { nodeId, files: [file] }); };
const byText = (sel, text) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((e) => e.textContent.trim().startsWith(${JSON.stringify(text)}))`;
const text = (sel) => ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].map((e) => e.textContent.trim()).join(" | ")`);
const results = [];
const ok = (c, n, x = "") => { results.push([c, n]); console.log(c ? "  ✓" : "  ✗", n, c ? "" : String(typeof x === "string" ? x : JSON.stringify(x)).slice(0, 500)); };
const shot = async (n) => { const { data } = await P("Page.captureScreenshot", { format: "png" }); writeFileSync(`${SCR}speech-g65-${n}.png`, Buffer.from(data, "base64")); };
// Chữ Việt còn sót trong vùng Speech (bỏ nội dung người dùng đánh dấu data-notr, ô nhập).
const viLeft = () => ev(`(() => { const VI = /[ạảãâầấậẩẫăằắặẳẵẹẻẽêềếệểễỉĩịọỏõôồốộổỗơờớợởỡụủũưừứựửữỳỵỷỹđ]/i; const out = [];
  const w = document.createTreeWalker(document.querySelector(".sx-app") ?? document.body, NodeFilter.SHOW_TEXT);
  let n; while ((n = w.nextNode())) { const p = n.parentElement; if (!p || p.closest("[data-notr],textarea,input,script,style,pre") || !p.getClientRects().length) continue; if (VI.test(n.nodeValue)) out.push(n.nodeValue.trim().slice(0, 60)); }
  return [...new Set(out)]; })()`);
// Mở công cụ như người dùng: mục Speech ở thanh bên, rồi hàng của nó ở trang Công cụ (khóa: ui/speech/tabs.ts).
// Mỗi lần tải lại trang để bắt đầu sạch.
const openTool = async (k) => {
  await P("Page.navigate", { url: B + "/" });
  await until(`!!document.querySelector('[data-nav="speech"]')`, 40000, "app");
  await sleep(600);
  await click(`document.querySelector('[data-nav="speech"]')`, "speech");
  // Gói tới sau thì danh sách đổi theo tính năng: chờ số credit hiện rồi mới bấm.
  await until(`!!document.querySelector(".sx-top .sx-tb.num")`, 20000, "credit");
  await click(`document.querySelector(".sx-way[data-tool=${k}]")`, k);
  await sleep(700);
};
/** Mở tấm Tùy chỉnh cạnh thẻ. */
const options = async () => { await click(`document.querySelector(".sx-opts")`, "options"); await sleep(400); };
/** Mở một lựa chọn ở chân thẻ theo nhãn của nó. */
const pickOf = async (label) => { await click(byText(".sx-pick", label), label); await sleep(300); };
/** Nút chính ở góc phải dưới, và giá đứng cạnh nó. */
const MAIN = `document.querySelector(".sx-act .sx-btn.big:not(:disabled)")`;
const run = async (what) => { await until(`!!${MAIN}`, 8000, "nút chính: " + what); await click(MAIN, what); };
const price = () => text(".sx-act .sx-price");
// Khung điện thoại 390px với ngăn kéo thanh bên ĐÓNG (đổi cỡ khi thanh bên máy tính đang mở thì ngăn kéo phủ cả trang, kiểm tràn ngang sẽ không thấy công cụ).
// sel: phần cần kiểm, cuộn tới và phải thấy thật (không bị gì phủ) trước khi kiểm tràn ngang và chụp màn hình.
const phone = async (sel, what) => {
  await P("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(800);
  for (let i = 0; i < 3 && (await ev(`!!document.querySelector(".side-scrim")`)); i++) {
    const at = await ev(`(() => { const b = document.querySelector(".side-scrim").getBoundingClientRect(); return [b.right - 12, b.top + b.height / 2]; })()`);
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await P("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: "left", clickCount: 1 });
    await sleep(700);
  }
  ok(!(await ev(`!!document.querySelector(".side-scrim")`)), `điện thoại: ngăn kéo thanh bên đã đóng trước khi kiểm ${what}`);
  const seen = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return "không có " + ${JSON.stringify(sel)}; e.scrollIntoView({ block: "center" });
    const b = e.getBoundingClientRect(); if (!b.width || b.right > innerWidth + 1 || b.left < -1) return "ngoài khung: " + JSON.stringify([b.left, b.right]);
    const top = document.elementFromPoint(b.left + b.width / 2, b.top + Math.min(b.height / 2, 20)); return top && e.contains(top) ? "" : "bị phủ bởi " + (top?.className || top?.tagName); })()`);
  ok(!seen, `điện thoại: thấy ${what} (không bị ngăn kéo phủ)`, seen);
  ok(await ev(`document.documentElement.scrollWidth <= innerWidth + 1`), `điện thoại: ${what} không tràn ngang`);
};
const key = async (k, code) => { for (const type of ["keyDown", "keyUp"])
  await P("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: code }); };
const credit = () => ev(`document.querySelector(".sx-top .sx-tb.num")?.innerText ?? ""`);
const num = (s) => Number(String(s).replace(/[^\d]/g, "")) || 0;

/** Sửa ô chữ lớn: đặt con trỏ rồi gõ như bàn phím. */
const write = async (v) => {
  await ev(`(() => { const e = document.querySelector(".sx-card .sx-paper"); e.focus();
    getSelection().selectAllChildren(e); return 1; })()`);
  await P("Input.insertText", { text: v });
  await sleep(300);
};
const slide = async (label, v) => {
  const done = await ev(`(() => { const e = [...document.querySelectorAll(".sx-menu .sx-sld, .sx-panel .sx-sld")]
    .find((x) => x.innerText.trim().startsWith(${JSON.stringify(label)}))?.querySelector("input[type=range]");
    if (!e) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, "${v}");
    e.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  if (!done) throw new Error(`không có thanh kéo ${label}: ${await text(".sx-menu, .sx-panel")}`);
};
const items = async (kinds) => (await api("GET", `/api/speech/items?kinds=${kinds}`)).j?.items ?? [];

try {
  console.log("1. Đọc văn bản: ước tính theo bảng giá model, định dạng 44.1 kHz");
  await openTool("tts");
  await write("a".repeat(71));
  await sleep(500);
  ok(/\b28 credits/.test(await price()), `Eleven v4, 71 ký tự: “${await price()}” (bản thật tốn 28; trước đây 71)`, await price());
  await options(); await click(byText(".sx-panel .sx-set", "File type"), "file type"); await sleep(300);
  const fmts = await text(".sx-fold");
  ok(/44\.1 kHz/.test(fmts) && !/44,1/.test(fmts), "định dạng tải xuống viết theo tiếng Anh: 44.1 kHz", fmts);
  ok(!(await viLeft()).length, "không còn chữ Việt ở Đọc văn bản", await viLeft());

  console.log("2. Nhạc: ước tính 30 giây và chi phí thật, số credit cập nhật");
  await openTool("music");
  await write("Upbeat lo-fi for studying");
  ok(/\b375 credits/.test(await price()), `ước tính nhạc 30 giây: “${await price()}” (bản thật 375)`, await price());
  await pickOf("Length"); await slide("Length", 120); await sleep(300);
  ok(/\b1,500 credits/.test(await price()), `ước tính nhạc 2 phút: “${await price()}”`, await price());
  await slide("Length", 30); await key("Escape", 27); await sleep(300);
  // Số credit đo theo gói thật của mock (đọc lại sau lần gọi): mọi lần gói tăng đều phải hiện ở hàng trên.
  const used = async () => (await api("GET", "/api/speech/plan?fresh=1")).j?.credits?.used ?? NaN;
  const u0 = await used(), c0 = num(await credit());
  await run("create music");
  await until(`!!document.querySelector(".sx-deck .sx-lane")`, 30000, "music lane");
  await until(`!document.querySelector(".sx-deck .sx-wv.run")`, 30000, "music done");
  const u1 = await used();
  await until(`Number(document.querySelector(".sx-top .sx-tb.num").innerText.replace(/\\D/g, "")) === ${c0 - 375}`,
    8000,
    "số credit mới").catch(() => {});
  const c1 = num(await credit());
  ok(c0 > 0 && u1 - u0 === 375 && c0 - c1 === 375, `số credit cập nhật ngay sau Nhạc: ${c0} → ${c1} (gói ${u0} → ${u1})`,
    [c0, c1, u0, u1]);
  // Mock trừ 12,5 credit/giây như bản thật mà không báo header: mục phải ghi 375 (độ tăng của gói), không phải 0.
  ok((await items("music"))[0]?.meta.cost === 375, "mục Nhạc lưu chi phí thật (độ tăng gói)", (await items("music"))[0]?.meta);
  ok(!(await viLeft()).length, "không còn chữ Việt ở Nhạc", await viLeft());
  await shot("1-music");

  console.log("3. Tách nhạc, Nhạc cho video: tên các phần bằng tiếng Anh, chi phí");
  await openTool("stems");
  await upload(".sx-dz input[type=file]", SONG); await sleep(500);
  await pickOf("Split into"); await click(byText(".sx-menu button", "2 parts"), "2 parts"); await sleep(300);
  await run("split");
  // Máy chủ giả trả gói rỗng: phải nói rõ là không mở được, vẫn tải cả gói về được. Đủ các phần: xem speech-follow.mjs.
  await until(`!!${byText(".sx-act button", "Download all")}`, 30000, "stems");
  await until(`/could not open/i.test(document.querySelector(".sx-deck").innerText)`, 8000, "gói rỗng").catch(() => {});
  ok(/could not open/i.test(await text(".sx-deck")), "gói rỗng thì báo không mở được", await text(".sx-deck"));
  const u2 = await used();
  ok(u2 - u1 === 300 && num(await credit()) === c1 - 300, `số credit cập nhật sau Tách nhạc (gói ${u1} → ${u2})`,
    [await credit(), u1, u2]);
  ok((await items("stems"))[0]?.meta.cost === 300, "Tách nhạc lưu chi phí thật", (await items("stems"))[0]?.meta);
  ok(!(await viLeft()).length, "không còn chữ Việt ở Tách nhạc", await viLeft());
  await openTool("vmusic");
  await upload(".sx-dz input[type=file]", VIDEO); await sleep(500);
  await run("video music");
  await until(`!!document.querySelector(".sx-deck .sx-lane") && !document.querySelector(".sx-deck .sx-wv.run")`,
    30000, "video music");
  // Giá Nhạc cho video chưa đo trên bản thật: ghi đúng độ tăng của gói (mock 600), không thay bằng ước lượng theo giá Nhạc.
  const u4 = await used(), vm = (await items("music"))[0];
  ok(u4 - u2 === 600 && vm?.meta.cost === 600, `Nhạc cho video lưu đúng độ tăng gói (${u4 - u2})`, [vm?.meta, u2, u4]);
  ok(!(await viLeft()).length, "không còn chữ Việt ở Nhạc cho video", await viLeft());

  console.log("4. Tiếng động dưới một giây và gần 10 giây: độ dài đúng ở Đã tạo và ở bàn nghe");
  await api("POST", "/api/speech/sfx", { text: "Almost ten seconds", duration: 9.97 });
  await api("POST", "/api/speech/sfx", { text: "Short click", duration: 0.5 });
  await openTool("sfx");
  await click(byText(".sx-pl", "Created"), "created");
  await until(`document.querySelectorAll(".sx-it").length >= 2`, 15000, "created list");
  const rows = await ev(`[...document.querySelectorAll(".sx-it")].map((e) => e.innerText.replace(/\\s+/g, " "))`);
  ok(/0:00\.5/.test(rows[0]) && /0:10/.test(rows[1]), `Đã tạo: “${rows.slice(0, 2).join("” và “")}”`, rows);
  await click(byText(".sx-it .nm", "Short click"), "short"); await sleep(600);
  ok(/0:00\.5/.test(await text(".sx-deck")), "bàn nghe ghi 0:00.5, không phải 0:00", await text(".sx-deck"));
  await phone(".sx-deck .sx-play", "bàn nghe tiếng động");
  await shot("4b-sfx-phone");
  await desk();

  console.log("5. Từ điển: “1 word”");
  await api("POST", "/api/speech/dicts", { name: "G65 one", rules: [{ word: "Synchro", say: "sin-crow" }] });
  await openTool("dict");
  await until(`!!${byText(".sx-foot .sx-tb", "G65 one")}`, 15000, "dict");
  await click(byText(".sx-foot .sx-tb", "G65 one"), "dict list"); await sleep(300);
  await until(`/\\d word/.test(document.querySelector(".sx-menu")?.innerText ?? "")`, 15000, "dict list");
  const dl = await ev(`document.querySelector(".sx-menu").innerText`);
  ok(/\b1 word\b/.test(dl) && !/\b1 words/.test(dl), "số từ đúng số ít", dl);

  console.log("6. Tạo giọng: chỉ những cách gói Starter có");
  await openTool("tts"); await click(byText(".sx-pl", "Voices"), "voices"); await sleep(400);
  await click(byText(".sx-seek .sx-btn", "New voice"), "new voice"); await sleep(500);
  const ways = await ev(`document.querySelectorAll(".sx-card .sx-bl").length`);
  ok(ways === 3, `${ways} cách (không có Giọng của tôi, giống nhất)`, await text(".sx-card"));
  ok(!(await viLeft()).length, "không còn chữ Việt ở Tạo giọng", await viLeft());

  console.log("7. Nhúng web: xem trước trình phát");
  await openTool("native");
  const pv = await text(".sx-embed b");
  ok(pv === "Listen to this article", `xem trước: “${pv}”`, pv);

  console.log("8. Trợ lý giọng nói: micro bị chặn thì báo rõ");
  await openTool("agent");
  await ev(`window.__micDeny = true; 1`);
  await run("call");
  await until(`!!document.querySelector(".sx-card [role=alert]")`, 25000, "mic error");
  const me = await text(".sx-card [role=alert]");
  ok(/blocking the microphone/.test(me) && /address bar/.test(me), `lỗi ngay trên trang: “${me.slice(0, 90)}…”`, me);
  ok(await ev(`!!${MAIN}`), "nút gọi quay lại, gọi lại được sau khi cho phép micro");
  await options();
  const nick = await ev(`[...document.querySelectorAll(".sx-panel input")].map((e) => e.value)
    .find((v) => /assistant/i.test(v)) ?? ""`);
  ok(nick === "Synchro assistant", "tên trợ lý mặc định ở tiếng Anh: “Synchro assistant”", nick);
  await shot("2-agent-mic");
  await key("Escape", 27); await sleep(400); // Tùy chỉnh thành tấm đáy ở điện thoại, mở sẵn thì phủ lời báo.
  await phone(".sx-card [role=alert]", "lời báo micro bị chặn");
  await shot("3-agent-phone");
  await desk();

  console.log("9. Lồng tiếng: tự chuyển sang xong, có tiến độ, tên ngôn ngữ tiếng Anh");
  await openTool("dub");
  await upload(".sx-dz input[type=file]", CLIP); await sleep(500);
  await run("dub");
  await until(`!!document.querySelector(".sx-deck .sx-wv.run")`, 20000, "progress");
  await until(`/English/.test(document.querySelector(".sx-deck").innerText)`, 15000, "dub language").catch(() => {});
  const pg = await text(".sx-deck");
  ok(/English/.test(pg) && /leave/.test(pg), "đang lồng: tên thứ tiếng và còn bao lâu", pg);
  await shot("4-dub-progress");
  await phone(".sx-deck .sx-wv.run", "tiến độ lồng tiếng");
  await shot("5-dub-phone");
  await desk();
  await until(`!document.querySelector(".sx-deck .sx-wv.run")`, 60000, "dub done");
  ok(dubPolls >= 3, `tự chuyển sang xong dù lần hỏi đầu lỗi 504 (${dubPolls} lần hỏi), không phải mở lại trang`, dubPolls);
  ok(!(await viLeft()).length, "không còn chữ Việt ở Lồng tiếng", await viLeft());
  await shot("6-dub-done");
} catch (e) {
  ok(false, "lỗi khi chạy", e.stack ?? e.message);
  await shot("error").catch(() => {});
} finally {
  await el({ noCost: false, tier: "free", used: 0 }).catch(() => {});
  ws.close(); chrome.kill();
  // Ngôn ngữ đi theo tài khoản: trả về tiếng Việt, nếu không bài chạy sau mở ra giao diện tiếng Anh.
  const uid = (await api("GET", "/api/prefs")).j?.uid;
  await api("POST", "/api/prefs", { uid, items: { uilang: { v: "vi", age: 0 } } });
}
const bad = results.filter(([c]) => !c).length;
console.log(`\n${results.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
