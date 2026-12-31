// Công cụ chung cho bộ tham chiếu gốc của Prism (tests/prism-ref): Chrome ẩn mở cổng gỡ lỗi ngẫu nhiên
// (--remote-debugging-port=0) với HOME giả, phiên CDP gắn vào từng tab, chạy / dừng tiến trình con theo pid.
// HOME giả là bắt buộc: bộ tiêm của Prism đọc cổng CDP từ ~/Library/Application Support/Antigravity/DevToolsActivePort,
// mà máy chủ dự án có thể đang mở Antigravity thật; HOME thật sẽ khiến Prism tiêm vào cửa sổ đó.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { sleep, waitFor } from "../lib/wait.mjs";

export { sleep, waitFor };

export const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

/** Thư mục cấu hình mà upstream đọc trên macOS khi HOME = home (src/utils/fs-safe.cjs: APP_DATA). */
export const antigravityDataDir = (home) => path.join(home, "Library", "Application Support", "Antigravity");

/**
 * Chạy một tiến trình con, ghi log ra tệp (append: nối tiếp thay vì ghi lại từ đầu); trả { pid, child, stop() }
 * (stop gửi SIGTERM rồi SIGKILL nếu còn sống).
 */
export function launch(cmd, args, { cwd, env, log, append = false }) {
  const out = log ? openLog(log, append) : "ignore";
  const child = spawn(cmd, args, { cwd, env, stdio: ["ignore", out, out], detached: false });
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode) return;
    child.kill("SIGTERM");
    const gone = await waitFor(() => child.exitCode !== null || child.signalCode, 8000);
    if (!gone) child.kill("SIGKILL");
  };
  return { pid: child.pid, child, stop };
}

function openLog(file, append) {
  mkdirSync(path.dirname(file), { recursive: true });
  if (!append) writeFileSync(file, "");
  // spawn nhận số mô tả tệp: log đi thẳng vào tệp, không qua bộ đệm của tiến trình này.
  return openSync(file, "a");
}

/**
 * Mở Chrome ẩn với HOME giả, cổng gỡ lỗi ngẫu nhiên (extraArgs: cờ thêm, vd. --host-resolver-rules). Trả { port, wsUrl,
 * browser, newTab, close }.
 * Cổng lấy từ DevToolsActivePort trong user-data-dir (Chrome tự ghi khi dùng cổng 0).
 */
export async function openChrome({ home, profile, log, extraArgs = [] }) {
  rmSync(profile, { recursive: true, force: true });
  mkdirSync(profile, { recursive: true });
  const env = { ...process.env, HOME: home };
  delete env.AG_CDP_PORT;
  const proc = launch(CHROME, [
    "--headless=new", "--mute-audio", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1440,900",
    "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--use-mock-keychain",
    "--password-store=basic", "--disable-background-networking", "--disable-component-update",
    "--disable-sync", "--metrics-recording-only", "--disable-features=Translate,OptimizationHints", ...extraArgs,
  ], { env, log });
  const portFile = path.join(profile, "DevToolsActivePort");
  const firstLine = () => existsSync(portFile) && readFileSync(portFile, "utf8").split(/\r?\n/)[0].trim();
  // Máy đang chạy nhiều việc thì Chrome mở mất hơn nửa phút.
  const okPort = await waitFor(firstLine, 90000);
  if (!okPort) { await proc.stop(); throw new Error("Chrome không ghi DevToolsActivePort"); }
  const port = Number(okPort);
  const ver = await waitFor(() => fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json()), 10000);
  if (!ver) { await proc.stop(); throw new Error("Chrome không trả /json/version"); }
  const browser = await connect(ver.webSocketDebuggerUrl);
  // Tệp trang tải về (như Xuất cài đặt của Prism) nằm trong hồ sơ thử, không rơi vào thư mục Tải về của người chạy.
  await browser.send("Browser.setDownloadBehavior",
    { behavior: "allow", downloadPath: path.join(profile, "downloads"), eventsEnabled: false });
  const newTab = async (url = "about:blank") => {
    const { targetId } = await browser.send("Target.createTarget", { url });
    const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
    return makeTab(browser, sessionId, targetId);
  };
  const close = async () => { browser.close(); await proc.stop(); };
  return { port, portFileText: readFileSync(portFile, "utf8"), browser, newTab, close, pid: proc.pid };
}

/** Một kết nối WebSocket CDP; send(method, params, sessionId) và on(method, f, sessionId). */
export async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((ok, no) => { ws.addEventListener("open", ok); ws.addEventListener("error", no); });
  let seq = 0;
  const waits = new Map(), hooks = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waits.has(m.id)) {
      const [y, n] = waits.get(m.id); waits.delete(m.id);
      if (m.error) n(new Error(JSON.stringify(m.error))); else y(m.result);
      return;
    }
    for (const h of hooks) if (h.method === m.method && (!h.sessionId || h.sessionId === m.sessionId)) h.f(m.params);
  });
  const send = (method, params = {}, sessionId) => new Promise((y, n) => {
    const id = ++seq; waits.set(id, [y, n]);
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
  const on = (method, f, sessionId) => hooks.push({ method, f, sessionId });
  const close = () => { try { ws.close(); } catch (e) { console.warn("[prism-ref] đóng WebSocket", e); } };
  return { send, on, close };
}

function makeTab(browser, S, targetId) {
  const P = (m, p) => browser.send(m, p, S);
  const ev = async (expr) => {
    const r = await P("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const until = (expr, ms = 30000) => waitFor(() => ev(expr), ms, { every: 150 });
  const size = (width, height, mobile = false) => P("Emulation.setDeviceMetricsOverride", {
    width, height, deviceScaleFactor: 1, mobile, screenWidth: width, screenHeight: height,
  });
  const shot = async (file) => {
    const { data } = await P("Page.captureScreenshot", { format: "png" });
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(data, "base64"));
  };
  const click = async (x, y) => {
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
      await P("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    }
  };
  const key = async (k, code, kc, mods = 0) => {
    await P("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code, windowsVirtualKeyCode: kc, modifiers: mods });
    await P("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: kc, modifiers: mods });
  };
  const navigate = async (url, ready = "document.readyState === 'complete'", ms = 60000) => {
    await P("Page.navigate", { url });
    await sleep(300);
    if (!(await until(ready, ms))) throw new Error("trang chưa sẵn sàng: " + url);
  };
  const on = (method, f) => browser.on(method, f, S);
  return { P, ev, until, size, shot, click, key, navigate, on, targetId, sessionId: S };
}

/** Ghi cổng CDP của Chrome thử vào chỗ upstream đọc (HOME giả), đúng định dạng Chrome ghi (dòng 1 là cổng). */
export function writeHostPortFile(home, text) {
  const dir = antigravityDataDir(home);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "DevToolsActivePort"), text);
}

/** Đợi một cổng TCP trả HTTP (bất kỳ mã nào < 500). */
export const waitHttp = (url, ms = 120000) =>
  waitFor(() => fetch(url, { redirect: "manual" }).then((r) => r.status < 500), ms, { every: 500 });
