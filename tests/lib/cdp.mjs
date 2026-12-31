// Chrome ẩn điều khiển qua CDP cho các bài kiểm thử giao diện mới: đăng nhập tài khoản thử nghiệm của npm run dev:mock, mở một tab, tiện ích chờ / chụp.
// Dùng: const t = await openChrome({ base, port }); await t.P("Page.navigate", { url }); … await t.close();
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";

export { sleep, waitFor, settle } from "./wait.mjs";
import { sleep } from "./wait.mjs";

export async function login(base, email = "admin@synchro.test", password = "synchro-mock-123") {
  const r = await fetch(base + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ email, password }) });
  const cookie = (r.headers.getSetCookie?.() ?? []).find((c) => c.startsWith("synchro_session="))?.split(";")[0];
  if (!cookie) throw new Error("login failed");
  const uid = (await (await fetch(base + "/api/auth/me", { headers: { cookie } })).json()).user.id;
  freshPrefs(uid);
  return { cookie, uid };
}

/** Cơ sở dữ liệu của máy giả lập, chỉ khi chạy trên máy này. */
function mockDb(run) {
  const file = process.env.MOCK_DB ?? "data-mock/synchro.db";
  if (!existsSync(file)) return;
  const db = new (createRequire(`${process.cwd()}/package.json`)("better-sqlite3"))(file);
  db.pragma("busy_timeout = 5000");
  try { run(db); } finally { db.close(); }
}
/** Quên lựa chọn hiển thị mà tài khoản đang giữ: bộ kiểm trước để lại giao diện tối hay tiếng Anh thì bộ này, mở bằng
 *  hồ sơ Chrome mới, sẽ nhận về đúng như một máy mới của cùng người đó. */
export const freshPrefs = (uid) => mockDb((db) => db.prepare("DELETE FROM user_prefs WHERE user_id = ?").run(uid));

/** Model bằng khóa API của máy giả lập: trả lời có artifact, câu trả lời đoán trước được. Ở chế độ Tự động, máy chủ chọn
 *  theo gói mà bộ kiểm trước để lại trên tài khoản quản trị (CLI giả lập chỉ nhắc lại câu hỏi). */
export const API_MODEL = "anthropic/claude-sonnet-5-5";
/** Lệnh chạy trước mỗi trang: tài khoản uid dùng model này. Dùng với Page.addScriptToEvaluateOnNewDocument. */
export const pinModel = (uid, key = API_MODEL) =>
  `try { localStorage.setItem(${JSON.stringify(`u:${uid}:model`)}, ${JSON.stringify(key)}); } catch {}`;
/** Mức dùng của tài khoản về 0 (chỉ data-mock của máy này): bộ kiểm chạy trước dùng hết hạn mức thì lượt nào cũng bị chặn. */
export const freshUsage = (uid) =>
  mockDb((db) => db.prepare("DELETE FROM usage_events WHERE user_id = ?").run(uid));

/** Chrome ẩn riêng cho một lượt đo dài: cổng do Chrome tự chọn, hồ sơ riêng theo tiến trình, tắt theo bài kiểm.
 *  Cổng cố định thì một Chrome sót lại từ lần chạy hỏng trước vẫn giữ cổng: bài sau gắn nhầm vào nó, mang theo phiên
 *  đăng nhập cũ và hỏng giữa chừng. */
export async function ownChrome(name, args = []) {
  const prof = `${tmpdir()}/synchro-ui/chrome-prof-${name}-${process.pid}`;
  // Tiến trình phụ của Chrome còn ghi hồ sơ một lúc sau khi Chrome chính thoát: thử lại thay vì báo ENOTEMPTY.
  const wipe = () => rmSync(prof, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  wipe();
  const chrome = spawn(process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ["--headless=new", "--mute-audio", "--remote-debugging-port=0", `--user-data-dir=${prof}`, "--window-size=1440,900",
      "--no-first-run", "--no-default-browser-check", ...args, "about:blank"], { stdio: "ignore" });
  const kill = () => chrome.kill("SIGKILL");
  process.once("exit", kill);
  // Chrome ghi cổng và đường dẫn WebSocket vào tệp này khi đã sẵn sàng; máy bận thì có thể mất hơn 10 giây.
  let url = "";
  for (let i = 0; i < 300 && !url && chrome.exitCode === null; i++) {
    await sleep(200);
    try {
      const [port, ws] = readFileSync(`${prof}/DevToolsActivePort`, "utf8").split("\n");
      if (ws) url = `ws://127.0.0.1:${port}${ws}`;
    } catch { /* chưa có tệp: Chrome còn đang mở */ }
  }
  if (!url) { kill(); throw new Error("Chrome không mở được sau 60 giây"); }
  return { url, async quit() {
    if (chrome.exitCode === null) {
      const gone = new Promise((y) => chrome.once("exit", y)), late = setTimeout(kill, 5000);
      chrome.kill(); await gone; clearTimeout(late);
    }
    process.off("exit", kill);
    wipe();
  } };
}

// args: cờ thêm cho Chrome (vd. giả làm máy đang để giao diện tối). prefs: cài đặt sẵn trong hồ sơ của Chrome (vd. mức
// phóng trang mặc định, thứ không có cờ hay lệnh CDP nào đặt được).
export async function openChrome({ base, port = 9360, name = "r9", shots, args = [], prefs }) {
  // Kèm cổng: hai lượt cùng một bài chạy cạnh nhau mà chung hồ sơ thì lượt sau xóa mất hồ sơ Chrome của lượt trước.
  const PROF = `${tmpdir()}/synchro-ui/chrome-prof-${name}-${port}`;
  rmSync(PROF, { recursive: true, force: true });
  if (shots) mkdirSync(shots, { recursive: true });
  if (prefs) {
    mkdirSync(`${PROF}/Default`, { recursive: true });
    writeFileSync(`${PROF}/Default/Preferences`, JSON.stringify(prefs));
  }
  const chrome = spawn(process.env.CHROME_PATH ?? (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome"),
    ["--headless=new", "--mute-audio", `--remote-debugging-port=${port}`, `--user-data-dir=${PROF}`, "--window-size=1440,900", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars",
      ...args], { stdio: "ignore" });
  // Máy đang bận thì Chrome mở mất vài chục giây: chờ tới một phút rồi mới coi là hỏng.
  let ver; for (let i = 0; i < 300 && !ver; i++) { await sleep(200); ver = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json()).catch(() => null); }
  if (!ver) { chrome.kill(); throw new Error("Chrome không mở được"); }
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let seq = 0; const waits = new Map(), reqs = [], logs = [], hooks = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waits.has(m.id)) { const [y, n] = waits.get(m.id); waits.delete(m.id); m.error ? n(new Error(JSON.stringify(m.error))) : y(m.result); return; }
    if (m.method === "Network.requestWillBeSent") reqs.push(m.params.request.url);
    if (m.method === "Runtime.exceptionThrown") logs.push(m.params.exceptionDetails?.exception?.description ?? "exception");
    for (const f of hooks.get(m.method) ?? []) f(m.params);
  });
  const send = (method, params = {}, sessionId) => new Promise((y, n) => { const id = ++seq; waits.set(id, [y, n]); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  // Nút tải trong trang lưu tệp thật: để vào hồ sơ thử, không bao giờ vào Downloads của người chạy bài thử.
  const downloads = `${PROF}/downloads`;
  mkdirSync(downloads, { recursive: true });
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId: S } = await send("Target.attachToTarget", { targetId, flatten: true });
  const P = (m, p) => send(m, p, S);
  await P("Page.enable"); await P("Runtime.enable"); await P("Network.enable");
  const ev = async (expr) => {
    const r = await P("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(() => false)) return true; await sleep(150); } return false; };
  const size = async (width, height, mobile = false) => P("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
  const theme = async (t) => { await P("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: t }] }); await ev(`try { localStorage.setItem("theme", ${JSON.stringify(t)}) } catch {}; document.documentElement.dataset.theme = ${JSON.stringify(t)}`).catch(() => {}); };
  const shot = async (file) => { if (!shots) return; const { data } = await P("Page.captureScreenshot", { format: "png" }); writeFileSync(`${shots}/${file}.png`, Buffer.from(data, "base64")); };
  const click = async (x, y) => { for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await P("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };
  const hover = (x, y) => P("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  const key = async (k, code = k, kc = 0, mods = 0) => { await P("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: kc, modifiers: mods }); await P("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: kc, modifiers: mods }); };
  const type = (text) => P("Input.insertText", { text });
  const close = () => { try { ws.close(); } catch {} chrome.kill(); };
  // Sự kiện CDP của tab (Fetch.requestPaused…): on("Fetch.requestPaused", (p) => …).
  const on = (method, f) => { if (!hooks.has(method)) hooks.set(method, []); hooks.get(method).push(f); };
  return { P, ev, until, size, theme, shot, click, hover, key, type, close, on, reqs, logs, downloads };
}
