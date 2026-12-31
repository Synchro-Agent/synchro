// Trang chat THẬT (ui/home.tsx và mọi thứ nó nạp, đóng gói bằng tests/lib/uibundle.mjs) trong Chrome ẩn, với một máy
// chủ do bài kiểm đóng vai: lượt trả lời do bài kiểm điều khiển từng bước, kho đoạn chat là server/chatstore.ts thật.
// Mỗi "thiết bị" là một vùng trình duyệt riêng (localStorage, IndexedDB riêng); mở nhiều thẻ trong một thiết bị được.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { bundleUi } from "./uibundle.mjs";
import { loadTs } from "./ts.mjs";
import { sleep } from "./wait.mjs";

const s = JSON.stringify;
export const CSS = ["tokens", "unbounded-preload", "globals", "glass", "synchro-ds", "features"]
  .map((f) => fs.readFileSync(`app/_shell/${f}.css`, "utf8").replace(/^@import .*$/gm, ""))
  // CSS nạp cùng thành phần (khung nền, thanh công cụ, các khung bên): thiếu thì bố cục và ảnh chụp không như thật.
  .concat(["ui/backdrop/backdrop.css", ...["toprow", "workbar", "orchestra", "projects", "sessionpanel"]
    .map((f) => `ui/styles/${f}.css`)].filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, "utf8")))
  .join("\n");

/** Máy chủ đóng vai. runs: các lượt theo thứ tự gửi; uploads: các lần tải tệp đang chờ bài kiểm cho xong. */
async function fakeServer(dir, css) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-home-"));
  process.env.DATA_DIR = path.join(tmp, "data");
  process.env.DATA_KEY = "k";
  process.env.SYNCHRO_MIN_FREE_MB = "1";
  fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
  const { authstore: A, chatstore: CS } = await loadTs(["authstore", "chatstore"]);
  const user = A.createUser({ email: "an@x.test", name: "An", verified: true });
  const own = A.publicUser(A.getUser(user.id));
  const me = { ...own, needsProfile: false, profile: { ...own.profile, fullName: "An", instructions: "" } };
  // me: tài khoản trả cho trang; bài kiểm sửa quyền của nó trước khi mở trang.
  const S = { me, runs: [], uploads: [], asks: [], files: new Map(), holdUploads: false, contextError: "", lang: "vi",
    // Nhóm Orchestra của tài khoản (/api/orchestra) và trình duyệt của Synchro (/api/browser).
    flows: [], browser: { available: false } };
  const frame = (event, data, id) => `${id !== undefined ? `id: ${id}\n` : ""}event: ${event}\ndata: ${s(data)}\n\n`;
  const startRun = (body) => {
    const r = {
      id: `run_${S.runs.length + 1}`,
      body,
      events: [],
      text: "",
      end: null,
      subs: new Set(),
      steers: [],
      metas: [],
      cancelled: false,
    };
    const emit = (f) => r.subs.forEach((w) => w.write(f));
    /** Một bước của lượt (say, tool, steer…). */
    r.step = (kind, text) => {
      const ev = { seq: r.events.length + 1, at: Date.now(), kind, text };
      r.events.push(ev);
      if (kind === "say" || kind === "steer") r.text = "";
      emit(frame("step", ev, ev.seq));
    };
    /** Model đọc tin nhắn thêm thứ n: tin rồi tới phần đi kèm, như máy chủ thật. */
    r.read = (n) => {
      const { text, ...meta } = r.metas[n];
      r.step("steer", text);
      if (meta.files || meta.pick) r.step("added", s({ ref: r.events.length, ...meta }));
    };
    /** Giai đoạn chờ (shared/stage.ts): khung không có id, không lưu vào các bước. */
    r.stage = (d) => emit(frame("stage", d));
    r.write = (t) => {
      r.text += t;
      emit(frame("delta", { s: 0, text: r.text, reset: true }));
    };
    r.done = (result = {}, http = 200) => {
      if (r.end) return;
      r.end = { http, result: { text: r.text, model: "m", ...result } };
      emit(frame("done", r.end));
      r.subs.forEach((w) => w.end());
    };
    S.runs.push(r);
    return r;
  };
  const approvals = new Set();
  /** Kết thúc lượt bằng một thẻ duyệt công cụ; over: thông tin khác của lời gọi. */
  S.askApproval = (r, over = {}) => {
    const id = `ap_${r.id}`;
    approvals.add(id);
    const call = {
      id: "c1",
      connector: { id: "x", name: "Sổ việc" },
      tool: { name: "write", title: "Ghi việc", description: "", destructive: false },
      input: { a: 1 },
      ...over,
    };
    r.done({ approval: { id, calls: [call] } });
  };
  const api = async (m, u, raw, q) => {
    const p = u.pathname;
    let j = {};
    if (/json/.test(q.headers["content-type"] ?? "") && raw.length) j = JSON.parse(raw.toString("utf8"));
    if (p === "/api/auth/me") return { user: me, providers: {}, signupOpen: true, speechReady: false };
    if (p === "/api/models") return S.models;
    if (p === "/api/orchestra") return { flows: S.flows };
    if (p === "/api/browser") return S.browser;
    if (p === "/api/caps") return { caps: { art: true, crit: false, ai: true }, admin: false };
    if (p === "/api/chats" && m === "GET") {
      const keys = u.searchParams.get("keys");
      if (keys !== null) return { items: CS.itemsByKey(user.id, keys.split(",").filter(Boolean)) };
      return { ...(await CS.changesSince(user.id, Number(u.searchParams.get("since")) || 0)), now: Date.now() };
    }
    if (p === "/api/chats") {
      if (j.wipe !== undefined) return (CS.wipeItems(user.id, j.wipe), { ok: true });
      return { results: CS.pushItems(user.id, j.items), now: Date.now() };
    }
    if (p === "/api/llm") {
      if (j.resume) {
        S.asks.push(j);
        if (!approvals.delete(j.resume)) {
          return { status: 410, error: "Yêu cầu chờ duyệt đã hết hạn. Hãy gửi lại tin nhắn." };
        }
      }
      if (!j.async) return { text: "" };
      return { run: startRun(j).id };
    }
    const rid = /^\/api\/runs\/(run_\d+)$/.exec(p)?.[1],
      r = S.runs.find((x) => x.id === rid);
    if (rid && !r) return { status: 404, error: "Không tìm thấy lượt trả lời này." };
    if (r && m === "DELETE") {
      r.cancelled = true;
      r.done({ cancelled: true, steer: r.steers });
      return { ok: true };
    }
    if (r && m === "POST") {
      // Gửi thay tin nhắn thêm chưa đọc của lượt đã xong: như máy chủ thật, chỉ nơi xin đầu tiên được nhận.
      if (typeof j.claim === "string") {
        const left = r.end?.result?.steer ?? [],
          k = left.indexOf(j.claim);
        if (k < 0) return { claimed: false };
        left.splice(k, 1);
        return { claimed: true };
      }
      if (r.end) return { queued: false };
      const no = S.steerNo?.(j);
      if (no) return { queued: false, why: no };
      r.steers.push(j.text);
      r.metas.push(j);
      return { queued: true, ...(S.steerLate ? { late: true } : {}) };
    }
    if (p === "/api/files/context") {
      if (S.contextError) return { status: 500, error: S.contextError };
      return { blocks: j.ids.map((id) => ({ type: "text", text: `<file name="${j.names?.[id]}">nội dung</file>` })) };
    }
    if (p === "/api/files" && m === "POST") {
      const name = /filename="([^"]+)"/.exec(raw.toString("latin1"))?.[1] ?? "a.txt";
      if (S.holdUploads) await new Promise((go) => S.uploads.push({ name, go }));
      const id = `f${S.files.size + 1}`;
      const at = raw.indexOf("\r\n\r\n") + 4;
      S.files.set(id, {
        name: Buffer.from(name, "latin1").toString("utf8"),
        data: raw.subarray(at, raw.lastIndexOf("\r\n--")),
      });
      return { id };
    }
    return { status: 404, error: "không có" };
  };
  const server = http.createServer(async (q, w) => {
    const u = new URL(q.url, "http://x");
    const parts = [];
    for await (const c of q) parts.push(c);
    const send = (code, type, b, h = {}) => {
      w.writeHead(code, { "content-type": type, "cache-control": "no-store", ...h });
      w.end(b);
    };
    if (u.pathname === "/") {
      return send(
        200,
        "text/html; charset=utf-8",
        `<!doctype html><html lang="vi" data-theme="light"><head>` +
          `<meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head>` +
          `<body><div id="app"></div><script src="/b/main.js"></script></body></html>`,
      );
    }
    if (u.pathname.startsWith("/b/")) {
      const f = path.join(dir, path.basename(u.pathname));
      return fs.existsSync(f) ? send(200, "text/javascript", fs.readFileSync(f)) : send(404, "text/plain", "");
    }
    // Phông và logo thật: chữ có đúng bề rộng, ảnh chụp giống ứng dụng.
    if (/^\/(fonts|connectors)\/[\w.-]+$/.test(u.pathname) && fs.existsSync(`public${u.pathname}`)) {
      const type = u.pathname.endsWith(".svg") ? "image/svg+xml" : "font/woff2";
      return send(200, type, fs.readFileSync(`public${u.pathname}`));
    }
    if (!u.pathname.startsWith("/api/")) return send(404, "text/plain", "");
    const r = q.method === "GET" && S.runs.find((x) => u.pathname === `/api/runs/${x.id}`);
    if (r && !u.searchParams.get("json")) {
      w.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache" });
      w.write(`retry: 500\n\n${frame("clock", { now: Date.now() })}`);
      const after = Number(q.headers["last-event-id"] ?? 0) || 0;
      for (const ev of r.events) if (ev.seq > after) w.write(frame("step", ev, ev.seq));
      if (r.end) return w.end(frame("done", r.end));
      if (r.text) w.write(frame("snapshot", { s: 0, text: r.text }));
      r.subs.add(w);
      q.on("close", () => r.subs.delete(w));
      return;
    }
    const file = u.pathname === "/api/files/thumb" ? u.searchParams.get("id") : u.searchParams.get("download");
    if (q.method === "GET" && file && S.files.has(file)) {
      const f = S.files.get(file);
      const h = { "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` };
      if (u.pathname === "/api/files/mine") return send(200, "application/octet-stream", f.data, h);
      return send(200, /\.svg$/.test(f.name) ? "image/svg+xml" : "image/png", f.data);
    }
    try {
      // Bài kiểm nối vài đường dẫn vào route thật (S.extra trả true: đã trả lời).
      if (S.extra && await S.extra(q, w, u, Buffer.concat(parts))) return;
      const { status = 200, ...j } = await api(q.method, u, Buffer.concat(parts), q);
      send(status, "application/json", s(j));
    } catch (e) {
      console.error("[máy chủ đóng vai]", u.pathname, e);
      send(500, "application/json", s({ error: String(e) }));
    }
  });
  await new Promise((y) => server.listen(0, "127.0.0.1", y));
  S.models = {
    providers: [
      {
        id: "anthropic",
        name: "Claude",
        kind: "anthropic",
        source: "api",
        models: [{ key: "anthropic/m", id: "m", name: "M" }],
      },
    ],
    default: "anthropic/m",
    allowed: ["*"],
  };
  /** Bản của một đoạn chat đang có trên máy chủ. */
  S.chats = async () =>
    (await CS.changesSince(user.id, 0)).items
      .filter((x) => x.kind === "chat" && x.data)
      .map((x) => JSON.parse(x.data));
  S.user = user;
  S.base = `http://127.0.0.1:${server.address().port}`;
  S.close = () => {
    server.closeAllConnections();
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  };
  return S;
}

/** css: thêm tệp ở ui/styles cho màn hình riêng (Cài đặt, Connectors…). */
export async function openHome({ name = "home", shots = process.env.SHOTS, css = [] } = {}) {
  const bundle = await bundleUi(`import { createRoot } from "react-dom/client";
import Home from "./ui/home";
import { I18n } from "./ui/i18n";
createRoot(document.getElementById("app")).render(<><Home boot={null} /><I18n /></>);`);
  const S = await fakeServer(bundle.dir,
    [CSS, ...css.map((f) => fs.readFileSync(`ui/styles/${f}.css`, "utf8"))].join("\n"));
  const port = Number(process.env.CDP_PORT ?? 9300 + (process.pid % 500));
  const prof = `${os.tmpdir()}/synchro-ui/chrome-prof-${name}-${process.pid}`;
  fs.mkdirSync(prof, { recursive: true });
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const bin =
    process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome";
  const flags = ["--headless=new", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--window-size=1280,860"];
  const chrome = spawn(
    process.env.CHROME_PATH ?? bin,
    [...flags, `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`],
    { stdio: "ignore" },
  );
  let ver;
  for (let i = 0; i < 80 && !ver; i++) {
    await sleep(200);
    ver = await fetch(`http://127.0.0.1:${port}/json/version`)
      .then((r) => r.json())
      .catch(() => null);
  }
  if (!ver) {
    chrome.kill();
    throw new Error("Chrome không mở được");
  }
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let seq = 0;
  const waits = new Map(),
    errors = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waits.has(m.id)) {
      const [y, n] = waits.get(m.id);
      waits.delete(m.id);
      if (m.error) n(new Error(s(m.error)));
      else y(m.result);
    } else if (m.method === "Runtime.exceptionThrown") {
      errors.push(m.params.exceptionDetails?.exception?.description ?? "lỗi");
    }
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((y, n) => {
      waits.set(++seq, [y, n]);
      ws.send(s({ id: seq, method, params, sessionId }));
    });

  const tab = async (browserContextId) => {
    const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const P = (m, p) => send(m, p, sessionId);
    for (const d of ["Page", "Runtime", "Network"]) await P(`${d}.enable`);
    // Thẻ nền trong Chrome ẩn vẫn được coi là đang hiện, như người dùng nhìn hai thiết bị cùng lúc.
    await P("Emulation.setFocusEmulationEnabled", { enabled: true });
    await P("Page.addScriptToEvaluateOnNewDocument", {
      source: `try { localStorage.setItem("p:uilang", '"vi"') } catch {}`,
    });
    const t = { P, errors };
    t.ev = async (x) => {
      const r = await P("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };
    t.until = async (x, ms = 12_000) => {
      for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(80))
        if (await t.ev(x).catch(() => false)) return true;
      return false;
    };
    t.load = async (hash = "") => {
      await P("Page.navigate", { url: `${S.base}/?${Math.random()}${hash}` });
      // Mở thẳng Kho kỹ năng (#v=skills) thì trang không có khối soạn tin: chờ chính trang đó.
      if (!(await t.until(`!!document.querySelector("textarea, .cz-page [role=tab]")`, 20_000))) {
        await t.shot("khong-mo-duoc");
        const seen = await t.ev("document.body.innerText").catch(() => "");
        throw new Error(`trang chat không mở được: ${errors.join(" | ")} ${seen}`.slice(0, 2000));
      }
    };
    /** Tải lại đúng địa chỉ đang mở (như ⌘R): sessionStorage của thẻ còn nguyên. */
    t.reload = async () => {
      await P("Page.reload");
      await sleep(300);
      await t.until(`!!document.querySelector("textarea")`, 20_000);
    };
    t.type = async (text) => {
      await t.ev(`(() => { const e = document.querySelector("textarea"); e.focus();
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(e, ${s(text)});
        e.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      await sleep(60);
    };
    t.key = async (key, code, mods = 0) => {
      const k = { key, code: key, windowsVirtualKeyCode: code, modifiers: mods };
      await P("Input.dispatchKeyEvent", { type: "keyDown", ...k });
      await P("Input.dispatchKeyEvent", { type: "keyUp", ...k });
      await sleep(80);
    };
    t.send = async (text, later = false) => {
      await t.type(text);
      await t.key("Enter", 13, later ? 4 : 0);
    };
    /** Chọn tệp qua ô chọn tệp ẩn của khung soạn. */
    t.attach = (n, body, type = "text/plain") =>
      t.ev(`(async () => { const i = document.querySelector('input[type=file]');
        const b = await (await fetch(${s(/^data:/.test(body) ? body : `data:,${encodeURIComponent(body)}`)})).blob();
        const d = new DataTransfer(); d.items.add(new File([b], ${s(n)}, { type: ${s(type)} }));
        i.files = d.files; i.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    t.click = async (q, ms = 6000) => {
      if (!(await t.until(`!!(${q})`, ms))) return false;
      await t.ev(`(${q}).click(); 1`);
      await sleep(80);
      return true;
    };
    t.button = (label) =>
      `[...document.querySelectorAll("button")].find((b) => !b.disabled
        && ((b.getAttribute("aria-label") ?? "") === ${s(label)} || b.textContent.trim() === ${s(label)}))`;
    t.text = () => t.ev(`document.querySelector("main")?.innerText ?? document.body.innerText`);
    t.sees = (x, ms) => t.until(`(document.querySelector("main") ?? document.body).innerText.includes(${s(x)})`, ms);
    /** Đoạn chat đang mở có lượt đang chạy (nút gửi thành nút Dừng). */
    t.busy = (on = true, ms = 8000) =>
      t.until(
        `/Dừng|Gửi thêm/.test(document.querySelector("button.send")?.getAttribute("aria-label") ?? "") === ${on}`,
        ms,
      );
    t.stop = () => t.click(t.button("Dừng"));
    t.shot = async (f) => {
      if (!shots) return;
      const { data } = await P("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(`${shots}/${f}.png`, Buffer.from(data, "base64"));
    };
    t.close = () => send("Target.closeTarget", { targetId });
    return t;
  };
  return {
    S,
    errors,
    /** Một thiết bị: vùng trình duyệt riêng, d.tab() mở thêm thẻ. */
    device: async () => {
      const { browserContextId } = await send("Target.createBrowserContext");
      return {
        tab: () => tab(browserContextId),
        close: () => send("Target.disposeBrowserContext", { browserContextId }),
      };
    },
    close: async () => {
      ws.close();
      chrome.kill();
      S.close();
      bundle.remove();
      await sleep(400);
      fs.rmSync(prof, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}
