// Micro phải tắt thật khi người dùng rời chỗ đang nghe: mọi track, AudioContext và WebSocket tới hãng đều đóng, không
// gửi thêm mẩu âm thanh nào, và lời đã chép / bản ghi dở còn nguyên. Chạy trên npm run dev:mock (ElevenLabs giả lập)
// với micro giả của Chrome. Chạy tay: BASE=http://localhost:3200 node tests/ui/mic-release.mjs [đoạn tên ca…]
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { sleep, waitFor } from "../lib/wait.mjs";
import { tempUser } from "../lib/tempuser.mjs";

const B = process.env.BASE ?? process.env.SYNCHRO_URL ?? "http://localhost:3200";
const MOCK = process.env.MOCK ?? "http://127.0.0.1:4010";
const PORT = Number(process.env.CDP_PORT ?? 9437), DIR = `${tmpdir()}/synchro-ui/`;
const PROF = `${DIR}chrome-prof-mic-release`, only = process.argv.slice(2);
mkdirSync(DIR, { recursive: true });
rmSync(PROF, { recursive: true, force: true });
let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : (typeof x === "string" ? x : JSON.stringify(x)).slice(0, 400));
};

const u = await tempUser(B, "mic-release", { verified: true });
// Khóa phiên Realtime lấy thẳng từ hãng giả lập, dùng khi hạn mức giọng AI chung đã cạn (xem fetch bên dưới).
const RT = await fetch(`${MOCK}/elevenlabs/v1/convai/realtime/client_secrets`, {
  method: "POST", headers: { "xi-api-key": "sk_mock_eleven_0001", "content-type": "application/json" },
  body: JSON.stringify({ session: { model: "eleven_realtime_v1_max" } }),
}).then((r) => r.json()).catch(() => ({}));
// Phiên riêng của trang: ca đăng xuất và hết hạn hủy phiên ở máy chủ, phiên dọn dẹp của tempUser vẫn còn.
let cookie = "";
const login = async () => {
  const r = await fetch(`${B}/api/auth/login`, {
    method: "POST", headers: { "content-type": "application/json", origin: B },
    body: JSON.stringify({ email: u.email, password: u.password }),
  });
  cookie = (r.headers.getSetCookie() ?? []).find((c) => c.startsWith("synchro_session="))?.split(";")[0] ?? "";
  if (!cookie) throw new Error(`đăng nhập lỗi ${r.status}`);
};
const api = (p) => fetch(B + p, { headers: { cookie } }).then((r) => r.json());
// Mỗi ca bắt đầu với hạn mức Speech trong ngày còn nguyên: cả bài cộng lại dài hơn phần của một tài khoản.
const db = new (createRequire(`${process.cwd()}/package.json`)("better-sqlite3"))(`${process.cwd()}/data-mock/synchro.db`);
db.pragma("busy_timeout = 5000");
const refill = () => db.prepare("DELETE FROM speech_budget WHERE user_id = ?").run(u.uid);
const WSS = MOCK.replace(/^http/, "ws") + "/elevenlabs/v1";
const mac = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const chrome = spawn(process.env.CHROME_PATH ?? (process.platform === "darwin" ? mac : "google-chrome"), [
  "--headless=new", "--mute-audio", `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROF}`, "--window-size=1440,900",
  "--no-first-run", "--no-default-browser-check", "--autoplay-policy=no-user-gesture-required",
  "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "about:blank",
], { stdio: "ignore" });
const getVer = () => fetch(`http://127.0.0.1:${PORT}/json/version`).then((r) => r.json());
const ver = await waitFor(getVer, 15_000, { every: 200 });
if (!ver) { chrome.kill(); await u.remove(); throw new Error("Chrome không mở được"); }
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let seq = 0;
const waits = new Map(), errs = [], dialogs = [];
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.method === "Runtime.exceptionThrown") errs.push(m.params.exceptionDetails?.exception?.description ?? "lỗi");
  // Trang hỏi "Rời trang?" (đang ghi âm): đồng ý, để lần tải lại của bài thử đi tiếp.
  if (m.method === "Page.javascriptDialogOpening") {
    dialogs.push(m.params.type);
    void P("Page.handleJavaScriptDialog", { accept: true });
  }
  if (!m.id || !waits.has(m.id)) return;
  const [y, n] = waits.get(m.id);
  waits.delete(m.id);
  if (m.error) n(new Error(JSON.stringify(m.error))); else y(m.result);
});
const send = (method, params = {}, sessionId) => new Promise((y, n) => {
  const id = ++seq;
  waits.set(id, [y, n]);
  ws.send(JSON.stringify({ id, method, params, sessionId }));
});
const { targetId } = await send("Target.createTarget", { url: "about:blank" });
const { sessionId: S } = await send("Target.attachToTarget", { targetId, flatten: true });
const P = (m, p) => send(m, p, S);
await P("Page.enable"); await P("Runtime.enable"); await P("Network.enable");
await P("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

// Đếm ngay tại API của trình duyệt: track micro còn sống, AudioContext chưa đóng, WebSocket tới hãng, số lần gửi.
// __mic.gate(true): lời xin quyền đứng chờ tới __mic.gate(false), như người dùng chưa bấm Cho phép.
await P("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
  const tracks = [], ctxs = [], socks = []; let sent = 0, hold = null, open = null, asked = 0, forced = null;
  const md = navigator.mediaDevices, gum = md.getUserMedia.bind(md);
  md.getUserMedia = async (c) => {
    asked++;
    if (hold) await hold;
    const s = await gum(c); tracks.push(...s.getTracks()); return s;
  };
  const AC = window.AudioContext;
  window.AudioContext = class extends AC { constructor(...a) { super(...a); ctxs.push(this); } };
  const WS = window.WebSocket;
  window.WebSocket = class extends WS {
    constructor(u, p) { super(u, p); if (/speech-to-text|convai/.test(String(u))) socks.push(this); }
    send(d) { if (socks.includes(this)) sent++; super.send(d); }
  };
  // Hạn mức giọng AI chung của bản giả lập có thể đã cạn vì bộ thử khác: khi đó nối thẳng tới Scribe giả lập.
  const f0 = window.fetch.bind(window), el = ${JSON.stringify(WSS)};
  const rt = {
    value: ${JSON.stringify(RT.value ?? "")}, model: "eleven_realtime_v1_max", url: el + "/convai/realtime",
  };
  window.fetch = async (...a) => {
    const r = await f0(...a), p = String(a[0]);
    const scribe = { token: "t", url: el + "/speech-to-text/realtime", model: "scribe_v2_realtime",
      params: { include_timestamps: "true", include_language_detection: "true" } };
    if (p.includes("/api/speech/live/token")) return r.ok ? r : Response.json(scribe);
    if (!p.endsWith("voice/session") && !p.endsWith("agent/session")) return r;
    if (forced) return Response.json(forced);
    return (await r.clone().json()).value ? r : Response.json(rt);
  };
  window.__mic = {
    gate: (on) => { if (on) hold = new Promise((r) => { open = r; }); else { hold = null; open?.(); } },
    session: (x) => { forced = x; },
    cut: () => socks.forEach((s) => s.close()),
    now: () => ({ asked, tracks: tracks.filter((t) => t.readyState === "live").length, sent,
      ctx: ctxs.filter((c) => c.state !== "closed").length, socks: socks.filter((s) => s.readyState < 2).length }),
  };
})();` });

const ev = async (expression) => {
  const r = await P("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const need = async (expr, what, ms = 45_000) => {
  if (!(await waitFor(() => ev(expr), ms))) throw new Error(`hết giờ: ${what}`);
};
const at = (sel, text = "") => `[...document.querySelectorAll(${JSON.stringify(sel)})]
  .find((e) => e.textContent.trim().startsWith(${JSON.stringify(text)}))`;
const click = async (sel, text) => {
  const el = at(sel, text);
  await need(`!!${el}`, `${sel} ${text ?? ""}`);
  const [x, y] = await ev(`(() => { const e = ${el}; e.scrollIntoView({ block: "center" });
    const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
    await P("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
};
const now = () => ev(`window.__mic.now()`);
const open = async () => {
  await P("Page.navigate", { url: B + "/" });
  await need(`!!document.querySelector(".composer textarea")`, "mở app", 90_000);
  await sleep(1200);
};
// Mỗi công cụ Speech là một hàng ở trang Công cụ, mở bằng khóa của nó (ui/speech/tabs.ts). Đang ở trong một công cụ
// thì bấm Công cụ ở hàng trên để về danh sách.
const tool = async (k) => {
  if (!(await ev(`!!document.querySelector(".sx-app")`))) await click(".nav-item", "Speech");
  else if (!(await ev(`!!document.querySelector(".sx-ways")`))) await click(".sx-pl", "Công cụ");
  await click(`.sx-way[data-tool=${k}]`);
};
const chat = () => click(".nav-item", "Đoạn chat mới");
/** Nút chính ở chân thẻ: Bật micro, Dừng và lưu. Trong lúc nghe, bàn nghe có thêm nút tròn đỏ. */
const MIC = ".sx-act .sx-btn.big", LISTENING = `/Dừng và lưu/.test(document.querySelector(".sx-act")?.innerText ?? "")`;
const live = async () => {
  await tool("live");
  await need(`!!${at(MIC)}`, "Chép lời trực tiếp");
};
const lines = () => ev(`[...document.querySelectorAll(".sx-livet p")].map((e) => e.textContent)`);
const liveOn = async () => {
  await live();
  await click(MIC);
  await need(`document.querySelectorAll(".sx-livet p:not(.part)").length > 0`, "câu chốt đầu tiên");
};
const word = () => ev(`document.querySelector(".composer textarea")?.value ?? ""`);
/** Đã tắt hết: cho 1,3 giây để câu chốt cuối về, rồi không còn gì sống và không gửi thêm gì trong một giây nữa. */
const quiet = async (what) => {
  await sleep(1300);
  const a = await now();
  await sleep(1000);
  const b = await now();
  const off = !a.tracks && !a.ctx && !a.socks && a.sent === b.sent && !b.tracks;
  ok(off, `${what}: micro, AudioContext, kết nối đều đóng`, { a, b });
};
/** Track tắt ngay khi rời, không đợi hãng trả câu cuối. */
const fast = async (what) => {
  const t = Date.now();
  const r = await waitFor(async () => !(await now()).tracks, 400, { every: 30 });
  ok(r, `${what}: micro tắt ngay (${Date.now() - t} ms)`, await now());
};

const CASES = {
  "chép trực tiếp: sang mục khác": async () => {
    await liveOn();
    await chat();
    await fast("rời mục Speech");
    await quiet("rời mục Speech");
    await live();
    ok((await lines()).some((l) => l.includes("Xin chào Synchro")), "quay lại: lời đã chép còn nguyên", await lines());
    ok(await ev(`!!${at(".sx-foot .sx-tb", "Lưu")}`), "vẫn lưu được vào lịch sử");
    ok(!(await now()).tracks && !(await ev(LISTENING)),
      "quay lại không tự bật micro");
  },
  "chép trực tiếp: đổi công cụ Speech": async () => {
    await liveOn();
    await tool("tts");
    await quiet("sang Đọc văn bản");
  },
  "chép trực tiếp: sang Chép lời từ tệp": async () => {
    await liveOn();
    await tool("stt");
    await quiet("sang Chép lời từ tệp");
  },
  "chép trực tiếp: cho phép micro sau khi đã rời": async () => {
    await live();
    await ev(`window.__mic.gate(true)`);
    await click(MIC);
    await need(`window.__mic.now().asked > 0`, "hỏi quyền");
    await chat();
    await ev(`window.__mic.gate(false)`);
    await quiet("bấm Cho phép sau khi rời");
  },
  "chép trực tiếp: bấm micro hai lần khi đang chờ quyền": async () => {
    await live();
    await ev(`window.__mic.gate(true)`);
    await click(MIC);
    await need(`window.__mic.now().asked > 0`, "hỏi quyền");
    await click(MIC);
    await ev(`window.__mic.gate(false)`);
    await quiet("bấm lần hai là thôi");
  },
  "chép trực tiếp: hãng đóng kết nối": async () => {
    await liveOn();
    await ev(`window.__mic.cut()`);
    await quiet("hãng đóng kết nối");
    ok(!(await ev(LISTENING)), "nút chính về Bật micro");
    ok((await lines()).length > 0, "lời đã chép còn nguyên", await lines());
  },
  "chép trực tiếp: dừng rồi bật lại ngay": async () => {
    await liveOn();
    const before = await lines();
    await click(MIC);
    await sleep(200);
    await click(MIC);
    await sleep(1500);
    const n = await now();
    ok(n.tracks === 1 && n.socks === 1, "chỉ một phiên đang chạy", n);
    ok(await ev(LISTENING), "vẫn báo đang nghe");
    ok((await lines()).join(" ").includes(before[0]), "lời của lần trước chưa lưu không bị xóa", await lines());
    await click(MIC);
    await quiet("bấm dừng");
  },
  "chép trực tiếp: trang bị ẩn đi (pagehide) rồi tải lại": async () => {
    await liveOn();
    await ev(`window.dispatchEvent(new PageTransitionEvent("pagehide"))`);
    const n = await now();
    ok(!n.tracks && !n.ctx && !n.socks, "pagehide: đóng hết ngay trong sự kiện", n);
    await open();
    await live();
    const l = await lines();
    ok(l.some((x) => x.includes("Xin chào Synchro")), "tải lại trang: lời đã chép còn nguyên", l);
  },
  "đọc chính tả: sang mục khác": async () => {
    await click(".mic-main");
    await need(`document.querySelector(".composer textarea").value.includes("Synchro")`, "chữ đọc vào ô soạn");
    await click(".nav-item", "Speech");
    await quiet("rời ô soạn tin");
    await open();
    ok((await word()).includes("Xin chào Synchro"), "chữ đã đọc còn trong bản nháp", await word());
  },
  "đọc chính tả: gõ ngay sau khi bấm dừng": async () => {
    await click(".mic-main");
    await need(`document.querySelector(".composer textarea").value.includes("Synchro")`, "chữ đọc vào ô soạn");
    await click(".mic-main");
    await ev(`(() => { const e = document.querySelector(".composer textarea"); e.focus();
      e.setSelectionRange(e.value.length, e.value.length); })()`);
    await P("Input.insertText", { text: " GO-TAY" });
    await sleep(1500);
    const w = await word();
    ok(w.includes("GO-TAY") && w.includes("Synchro"), "chữ tự gõ không bị lời nghe được ghi đè", w);
    await quiet("bấm dừng");
  },
  "đọc chính tả: bấm lại khi đang chờ quyền": async () => {
    await ev(`window.__mic.gate(true)`);
    await click(".mic-main");
    await need(`window.__mic.now().asked > 0`, "hỏi quyền");
    await click(".mic-main");
    await ev(`window.__mic.gate(false)`);
    await quiet("bấm lần hai là thôi");
    ok(await ev(`!document.querySelector(".mic-main").classList.contains("ghost-on")`), "nút micro tắt");
  },
  "đọc chính tả: gửi tin khi micro còn bật": async () => {
    await click(".mic-main");
    await need(`document.querySelector(".composer textarea").value.includes("Synchro")`, "chữ đọc vào ô soạn");
    await click(".composer .send");
    await quiet("gửi tin");
    ok(!(await word()).includes("Synchro"), "chữ đã gửi không quay lại ô soạn", await word());
  },
  "đọc chính tả: mở chế độ giọng nói": async () => {
    await click(".mic-main");
    await need(`window.__mic.now().socks === 1`, "đang đọc chính tả");
    if (!(await ev(`!!document.querySelector(".vm-open")`))) return ok(true, "đã có chữ nên nút giọng nói ẩn");
    await click(".vm-open");
    await need(`!!document.querySelector(".vm")`, "chế độ giọng nói");
    await sleep(2500);
    ok((await now()).socks <= 1, "chỉ một nơi nghe tại một lúc", await now());
    await click(".vm-btn.end");
    await quiet("đóng chế độ giọng nói");
  },
  "chế độ giọng nói: đóng khi đang nghe": async () => {
    await click(".vm-open");
    await need(`window.__mic.now().socks === 1`, "nối giọng nói");
    await sleep(600);
    await click(".vm-btn.end");
    await quiet("đóng chế độ giọng nói");
  },
  "chế độ giọng nói: đóng khi đang chờ quyền": async () => {
    await ev(`window.__mic.gate(true)`);
    await click(".vm-open");
    await need(`window.__mic.now().asked > 0`, "hỏi quyền");
    await click(".vm-btn.end");
    await sleep(500);
    await ev(`window.__mic.gate(false)`);
    await quiet("bấm Cho phép sau khi đóng");
  },
  "ghi âm: sang mục khác giữa chừng": async () => {
    await tool("stt");
    await click(".sx-dz button", "Ghi âm");
    await need(`!!${at(".sx-recn", "Đang ghi")}`, "đang ghi âm");
    await sleep(2300);
    await chat();
    await fast("rời khi đang ghi âm");
    await quiet("rời khi đang ghi âm");
    await tool("stt");
    await click(".sx-kept button", "Dùng");
    await need(`/Ghi âm/.test(document.querySelector(".sx-src")?.textContent ?? "")`, "bản ghi dở thành tệp nguồn");
    ok(true, "quay lại: dùng được bản ghi dở");
  },
  "ghi âm: tải lại trang giữa chừng": async () => {
    await tool("stt");
    await click(".sx-dz button", "Ghi âm");
    await need(`!!${at(".sx-recn", "Đang ghi")}`, "đang ghi âm");
    await sleep(600);
    const n = dialogs.length;
    await open();
    ok(dialogs.slice(n).includes("beforeunload"), "trình duyệt hỏi trước khi bỏ bản ghi đang dở", dialogs);
  },
  "ghi âm: cho phép micro sau khi đã rời": async () => {
    await tool("stt");
    await ev(`window.__mic.gate(true)`);
    await click(".sx-dz button", "Ghi âm");
    await need(`window.__mic.now().asked > 0`, "hỏi quyền");
    await chat();
    await ev(`window.__mic.gate(false)`);
    await quiet("bấm Cho phép sau khi rời");
  },
  "gọi thử agent: kết thúc khi đang nối": async () => {
    await tool("agent");
    await ev(`window.__mic.gate(true)`);
    await click(MIC, "Gọi");
    await need(`window.__mic.now().asked > 0`, "hỏi quyền");
    await click(MIC, "Kết thúc");
    await ev(`window.__mic.gate(false)`);
    await quiet("kết thúc khi đang nối");
  },
  "gọi thử agent: sang mục khác giữa cuộc gọi": async () => {
    await tool("agent");
    await click(MIC, "Gọi");
    await need(`document.querySelectorAll(".sx-card .sx-sl1").length > 0`, "có lời thoại", 60_000);
    await chat();
    await quiet("rời giữa cuộc gọi");
    const saved = await waitFor(async () => (await api("/api/speech/items?kinds=call")).items?.length, 6000);
    ok(saved === 1, "lời thoại đã lưu vào lịch sử", saved);
  },
  "gọi thử agent nối tiếp: rời khi agent đang chào": async () => {
    await ev(`window.__mic.session({ cascade: true })`);
    await tool("agent");
    await click(MIC, "Gọi");
    await need(`window.__mic.now().socks === 1`, "phiên nghe");
    await sleep(700);
    await tool("tts");
    await quiet("rời cuộc gọi nối tiếp");
  },
  "chế độ giọng nói nối tiếp: hãng đóng phiên nghe rồi đóng": async () => {
    await ev(`window.__mic.session({ fallback: true, cascade: true })`);
    await click(".vm-open");
    await need(`window.__mic.now().socks === 1`, "phiên nghe");
    await sleep(300);
    await ev(`window.__mic.cut()`);
    await sleep(400);
    await click(".vm-btn.end");
    await quiet("đóng chế độ nối tiếp");
  },
  "chế độ giọng nói bằng trình duyệt: đóng": async () => {
    await ev(`window.__mic.session({ fallback: true })`);
    await click(".vm-open");
    await need(`window.__mic.now().asked > 0`, "đo âm lượng");
    await click(".vm-btn.end");
    await quiet("đóng chế độ trình duyệt");
  },
  "phiên đăng nhập hết hạn khi đang chép": async () => {
    await liveOn();
    await ev(`fetch("/api/auth/logout", { method: "POST" }).then(() => fetch("/api/auth/me")).then(() => 1)`);
    // Một thao tác bất kỳ nhận 401 là app biết phiên đã hết: màn hình đăng nhập phủ lên.
    await ev(`window.dispatchEvent(new Event("focus")); document.dispatchEvent(new Event("visibilitychange")); 1`);
    await need(`!!document.querySelector(".app[inert]")`, "màn hình đăng nhập lại", 70_000);
    await quiet("phiên hết hạn");
    ok((await lines()).some((l) => l.includes("Xin chào Synchro")), "lời đã chép còn nguyên dưới màn hình đăng nhập");
  },
  "đăng xuất kèm xóa dữ liệu khi đang chép": async () => {
    // Dừng một lần chép là lưu luôn, nên các ca trước đã có bản của mình: chỉ đếm bản mới.
    const old = new Set(((await api("/api/speech/items?kinds=live")).items ?? []).map((x) => x.id));
    await liveOn();
    await click(".side-user .user");
    await click(".menu-item", "Đăng xuất");
    await click(".overlay .btn.dark, .overlay .btn.danger, .modal .btn.dark", "Đăng xuất");
    await need(`!document.querySelector(".app")`, "màn hình đăng nhập");
    await quiet("đăng xuất");
    await login();
    const l = ((await api("/api/speech/items?kinds=live")).items ?? []).filter((x) => !old.has(x.id));
    ok(l.length === 1 && /Synchro/.test(l[0].meta.preview), "lời đang chép đã vào lịch sử trước khi xóa dữ liệu", l);
  },
};

try {
  for (const [name, run] of Object.entries(CASES)) {
    if (only.length && !only.some((o) => name.includes(o))) continue;
    console.log(name);
    refill();
    if ((await api("/api/auth/me").catch(() => null))?.user == null) await login();
    await P("Network.setCookie", { name: "synchro_session", value: cookie.split("=")[1], url: B });
    // Dữ liệu Speech trên máy bắt đầu trống, để ca trước không làm ca sau đạt nhầm.
    if (await ev(`location.origin`).catch(() => "") === B) {
      await ev(`Object.keys(localStorage).filter((k) => k.includes(":sp:")).forEach((k) => localStorage.removeItem(k));
        sessionStorage.clear()`);
    }
    try { await open(); await run(); }
    catch (e) {
      ok(false, name, e.message);
      const { data } = await P("Page.captureScreenshot", { format: "png" });
      writeFileSync(`${DIR}mic-release-fail.png`, Buffer.from(data, "base64"));
    }
  }
  ok(!errs.length, "không có lỗi JavaScript chưa bắt", errs);
} finally { db.close(); ws.close(); chrome.kill(); await u.remove(); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
