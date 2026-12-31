// Bản thu nhỏ của puppeteer-core cho bài thử: đúng các hàm mà script kiểm artifact dùng (server/rendercheck.ts), nói
// chuyện với Chrome thật trên máy qua ống lệnh CDP (không mở cổng nào). Máy phát triển không cài puppeteer-core, thứ
// chỉ có trong image workspace. PUPPET_CPU=<n>: làm chậm luồng chính của trang n lần, để giống máy chủ 2 nhân.
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");

const MAC = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const CPU = Number(process.env.PUPPET_CPU) || 1;
// Cờ mặc định của puppeteer thật có ảnh hưởng tới tốc độ và hẹn giờ của trang.
const FLAGS = ["--headless=new", "--remote-debugging-pipe", "--no-first-run", "--no-default-browser-check",
  "--disable-gpu", "--mute-audio", "--disable-extensions", "--disable-component-extensions-with-background-pages",
  "--disable-background-networking", "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
  "--disable-backgrounding-occluded-windows", "--disable-component-update", "--disable-default-apps", "--disable-sync"];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch({ args = [] } = {}) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-puppet-"));
  const bin = process.env.CHROME_PATH || (process.platform === "darwin" ? MAC : "/usr/bin/google-chrome");
  const p = spawn(bin, [...FLAGS, `--user-data-dir=${prof}`, ...args, "about:blank"],
  { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const kill = () => p.kill("SIGKILL");
  process.once("exit", () => { kill(); fs.rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); });
  let seq = 0, buf = [];
  const waits = new Map(), hooks = new Set();
  const take = (s) => {
    const m = JSON.parse(s);
    if (!m.id) { for (const f of hooks) f(m); return; }
    const w = waits.get(m.id);
    waits.delete(m.id);
    if (m.error) w?.[1](new Error(m.error.message)); else w?.[0](m.result);
  };
  // Mỗi lệnh kết thúc bằng một byte 0; giữ các khúc rồi mới ghép, trang vài chục MB không bị chép lại nhiều lần.
  p.stdio[4].on("data", (d) => {
    for (let i = d.indexOf(0); i >= 0; i = d.indexOf(0)) {
      buf.push(d.subarray(0, i));
      take(Buffer.concat(buf).toString("utf8"));
      buf = [];
      d = d.subarray(i + 1);
    }
    if (d.length) buf.push(d);
  });
  const send = (method, params = {}, sessionId) => new Promise((y, n) => {
    const id = ++seq;
    waits.set(id, [y, n]);
    p.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  });
  p.once("exit", () => { for (const [, n] of waits.values()) n(new Error("Chrome đã tắt")); });
  // Giây CPU của mọi tiến trình Chrome này: máy đang bận thì đồng hồ treo tường không so được hai lần chạy, số này thì được.
  const cpu = () => execFileSync("ps", ["-Ao", "time=,command="], { maxBuffer: 1 << 26 }).toString().split("\n")
    .filter((l) => l.includes(prof)).reduce((n, l) => n + l.trim().split(" ")[0].split(":").reduce((a, x) => a * 60 + +x, 0), 0);
  const close = async () => {
    if (process.env.PUPPET_STAT) fs.writeFileSync(process.env.PUPPET_STAT, String(cpu()));
    kill();
    await wait(50);
  };
  return { newPage: () => newPage(send, hooks), close };
}

async function newPage(send, hooks) {
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const S = (m, p) => send(m, p, sessionId);
  const on = new Map(), open = new Map();
  let loads = 0, quietAt = Date.now();
  const emit = (n, v) => { for (const f of on.get(n) ?? []) f(v); };
  hooks.add((m) => {
    if (m.sessionId !== sessionId) return;
    const a = m.params;
    if (m.method === "Page.loadEventFired") loads++;
    else if (m.method === "Network.requestWillBeSent" && !/^(data|blob):/.test(a.request.url)) {
      const url = a.request.url;
      open.set(a.requestId, { url: () => url });
      emit("request", open.get(a.requestId));
    } else if (m.method === "Network.loadingFinished" || m.method === "Network.loadingFailed") {
      const q = open.get(a.requestId);
      open.delete(a.requestId);
      if (q) { quietAt = Date.now(); emit(m.method.endsWith("Failed") ? "requestfailed" : "requestfinished", q); }
    } else if (m.method === "Runtime.exceptionThrown") {
      const x = a.exceptionDetails, text = x.exception?.description ?? x.text;
      emit("pageerror", Object.assign(new Error(text.split("\n")[0].replace(/^\w*Error: /, "")), { name: "Error" }));
    } else if (m.method === "Runtime.consoleAPICalled") {
      emit("console", { type: () => a.type, text: () => a.args.map((x) => x.value ?? x.description ?? "").join(" ") });
    } else if (m.method === "Log.entryAdded") {
      emit("console", { type: () => a.entry.level, text: () => a.entry.text });
    }
  });
  await S("Page.enable"); await S("Runtime.enable"); await S("Network.enable"); await S("Log.enable");
  if (CPU > 1) await S("Emulation.setCPUThrottlingRate", { rate: CPU });
  const evaluate = async (f, ...args) => {
    const expression = `(${f})(${args.map((x) => (x === undefined ? "undefined" : JSON.stringify(x))).join(",")})`;
    const r = await S("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    const x = r.exceptionDetails;
    if (x) throw new Error(x.exception?.description ?? x.text);
    return r.result.value;
  };
  const idle = async (ms, end, what) => {
    while (open.size || Date.now() - quietAt < ms) {
      if (Date.now() > end) throw new Error(`${what} timeout`);
      await wait(25);
    }
  };
  let box = { width: 800, height: 600 };
  return {
    evaluate,
    authenticate: async () => {},
    on: (n, f) => { on.set(n, [...(on.get(n) ?? []), f]); },
    setViewport: async (v) => {
      box = v;
      const { width, height, deviceScaleFactor = 1, isMobile: mobile = false } = v;
      await S("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor, mobile });
    },
    goto: async (url) => {
      const n = loads, end = Date.now() + 30_000;
      await S("Page.navigate", { url });
      while (loads === n && Date.now() < end) await wait(20);
    },
    setContent: async (html, { waitUntil = "load", timeout = 30_000 } = {}) => {
      const n = loads, end = Date.now() + timeout;
      quietAt = Date.now();
      const put = (h) => { document.open(); document.write(h); document.close(); };
      const wrote = evaluate(put, html);
      while (loads === n) {
        if (Date.now() > end) { void wrote.catch(() => {}); throw new Error(`Navigation timeout of ${timeout} ms exceeded`); }
        await wait(20);
      }
      await wrote;
      if (waitUntil === "networkidle0") await idle(500, end, "networkidle0");
    },
    $: async (sel) => {
      const { result } = await S("Runtime.evaluate", { expression: `document.querySelector(${JSON.stringify(sel)})` });
      if (!result.objectId) return null;
      const files = (xs) => ({ files: xs.map((x) => path.resolve(x)), objectId: result.objectId });
      return { uploadFile: (...xs) => S("DOM.setFileInputFiles", files(xs)) };
    },
    waitForNetworkIdle: ({ idleTime = 500, timeout = 30_000 } = {}) => idle(idleTime, Date.now() + timeout, "idle"),
    screenshot: async ({ type = "png", quality, fullPage } = {}) => {
      let clip;
      if (fullPage) {
        const { cssContentSize: c } = await S("Page.getLayoutMetrics");
        clip = { x: 0, y: 0, width: Math.max(box.width, c.width), height: Math.max(box.height, c.height), scale: 1 };
      }
      const o = { format: type, quality, captureBeyondViewport: !!fullPage, ...(clip ? { clip } : {}) };
      const { data } = await S("Page.captureScreenshot", o);
      return new Uint8Array(Buffer.from(data, "base64"));
    },
    close: () => send("Target.closeTarget", { targetId }),
  };
}

module.exports = { launch };
