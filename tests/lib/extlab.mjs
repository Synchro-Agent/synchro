// Phòng thử tiện ích THẬT: bản đóng gói (extension/build.mjs) nạp vào một Chrome ẩn riêng, và một cổng cục bộ đóng vai
// máy chủ Synchro dùng cầu nối thật (workspace/ext-relay.mjs). Không cần npm run dev:mock, không đụng Chrome của người
// ngồi trước máy. Dùng chung cho tests/ui/ext-*.mjs.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { WebSocketServer } from "ws";
import { writeExtension } from "../../extension/build.mjs";
import { createRelay } from "../../workspace/ext-relay.mjs";
import { sleep } from "./wait.mjs";

const USER = { name: "Nguyễn Minh Anh", email: "a@x.test", avatar: null };

/**
 * page(req, res): trả lời các trang thử; trả false thì phòng thử tự trả một trang có tiêu đề là đường dẫn.
 * codes: { MÃ: "web" | "desktop" | { s, u, user } }. root: thư mục mã nguồn để đóng gói tiện ích (EXT_ROOT trỏ tới một
 * bản cũ thì thử được bản tiện ích người dùng chưa cập nhật với máy chủ mới).
 */
export async function openExtLab({
  name = "extlab", codes = {}, page = () => false, args = [], root = process.env.EXT_ROOT ?? process.cwd(),
} = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `synchro-${name}-`));
  const relay = createRelay(), keys = new Map(), sockets = new Set();
  let n = 0;
  const srv = http.createServer(async (req, res) => {
    let raw = ""; for await (const c of req) raw += c;
    const send = (s, j) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(j)); };
    const key = (req.headers.authorization ?? "").slice(7), k = keys.get(key);
    // Như dịch vụ workspace: máy chủ Synchro (server/browsertools.ts) gửi lệnh tới đây.
    if (req.url === "/ext") {
      try { return send(200, await relay.http(JSON.parse(raw))); }
      catch (e) { return send(e.status ?? 500, { error: e.message }); }
    }
    if (req.url.endsWith("/ext/pair")) {
      const b = JSON.parse(raw), c = codes[b.code];
      if (!c) return send(400, { error: "Mã ghép nối không đúng hoặc đã hết hạn." });
      delete codes[b.code];
      const { s, u = "u", user = USER } = typeof c === "string" ? { s: c } : c;
      // Ghép lại cùng một tiện ích: máy chủ thật thay dòng cũ và đóng kết nối của nó.
      for (const [t, v] of keys) {
        if (v.u === u && v.s === s && b.install && v.install === b.install) { keys.delete(t); relay.kick(u, v.d); }
      }
      const token = `k${++n}`, d = `d-${s}-${n}`;
      keys.set(token, { s, d, u, user, install: b.install });
      return send(200, { token, device: { id: d, name: b.name }, surface: s, user });
    }
    if (req.url.endsWith("/ext/connect")) {
      if (!k) return send(401, { error: "Trình duyệt này đã bị gỡ khỏi Synchro." });
      const url = `ws://127.0.0.1:${srv.address().port}/ws?k=${key}`;
      return send(200, { url, surface: k.s, user: k.user });
    }
    if (req.url.endsWith("/ext/unpair")) {
      if (!k) return send(401, {});
      keys.delete(key); relay.kick(k.u, k.d);
      return send(200, { ok: true });
    }
    if (page(req, res, raw) !== false) return;
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><title>Trang ${req.url}</title><h1>Trang ${req.url}</h1><button id=b>Mua</button>`);
  });
  new WebSocketServer({ server: srv }).on("connection", (ws, req) => {
    const k = keys.get(new URL(req.url, "http://x").searchParams.get("k"));
    if (!k) return ws.close(4001);
    relay.attach(ws, k.u, k.d, { s: k.s });
    ws.surface = k.s;
    sockets.add(ws);
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port, SYN = `http://127.0.0.1:${port}`;

  // Chrome có thương hiệu không còn --load-extension: nạp tiện ích qua ống DevTools.
  const EXT = writeExtension(root, SYN, path.join(tmp, "ext"));
  const dl = path.join(tmp, "Downloads"), prof = path.join(tmp, "prof");
  fs.mkdirSync(path.join(prof, "Default"), { recursive: true });
  fs.writeFileSync(path.join(prof, "Default", "Preferences"), JSON.stringify({
    download: { default_directory: dl, prompt_for_download: false, directory_upgrade: true },
  }));
  const bin = process.env.CHROME_PATH ?? (process.platform === "darwin"
    ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");
  const chrome = spawn(bin, ["--headless=new", "--mute-audio", "--enable-unsafe-extension-debugging", "--remote-debugging-pipe",
    "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", "--lang=vi", "--accept-lang=vi",
    `--user-data-dir=${prof}`, ...args, "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  let id = 0, buf = Buffer.alloc(0);
  const wait = new Map();
  chrome.stdio[4].on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    for (let i; (i = buf.indexOf(0)) >= 0;) {
      const m = JSON.parse(buf.subarray(0, i).toString()); buf = buf.subarray(i + 1);
      const w = wait.get(m.id);
      if (w) { wait.delete(m.id); m.error ? w[1](new Error(m.error.message)) : w[0](m.result); }
    }
  });
  const cdp = (method, params = {}, sessionId) => new Promise((y, no) => {
    wait.set(++id, [y, no]);
    chrome.stdio[3].write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + "\0");
  });
  const attach = async (targetId) => (await cdp("Target.attachToTarget", { targetId, flatten: true })).sessionId;
  const ev = async (s, expression) => {
    const r = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, s);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const targets = async () => (await cdp("Target.getTargets")).targetInfos;

  const ext = (await cdp("Extensions.loadUnpacked", { path: EXT })).id;
  await sleep(1000);
  const { targetId } = await cdp("Target.createTarget", { url: `chrome-extension://${ext}/popup.html` });
  const pop = await attach(targetId);
  return {
    relay, keys, codes, sockets, srv, port, SYN, SITE: `http://localhost:${port}`, dl, tmp, ext, chrome,
    cdp, attach, ev, targets, pop,
    /** Gửi một việc như cửa sổ tiện ích gửi cho service worker. */
    op: (m) => ev(pop, `chrome.runtime.sendMessage(${JSON.stringify(m)})`),
    links: (u = "u") => relay.info(u).devices.map((d) => d.surface).sort().join(),
    /** Chrome tắt service worker của tiện ích (rảnh lâu, máy ngủ, thiếu bộ nhớ). */
    async killWorker() {
      const sw = (await targets()).find((t) => t.type === "service_worker" && t.url.includes(ext));
      if (sw) await cdp("Target.closeTarget", { targetId: sw.targetId });
      return !!sw;
    },
    stopServer() { srv.close(); for (const c of sockets) c.terminate(); srv.closeAllConnections(); },
    async close() {
      const gone = new Promise((r) => chrome.once("exit", r));
      chrome.kill(); await Promise.race([gone, sleep(3000)]);
      srv.closeAllConnections(); srv.close();
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}
