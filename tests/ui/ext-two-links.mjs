// Tiện ích THẬT (bản đóng gói, nạp vào Chrome ẩn riêng) với hai kết nối Web và Desktop cùng lúc: ghép nối qua chính cửa
// sổ tiện ích, hai WebSocket mở song song, hai bên cùng làm trên hai tab ở hai nhóm, dừng một bên bên kia chạy tiếp,
// Chrome tắt service worker rồi cả hai tự nối lại, ngắt một bên không đụng bên kia. Máy chủ là một cổng cục bộ đóng vai
// Synchro, dùng cầu nối thật (workspace/ext-relay.mjs). Không cần npm run dev:mock.
// Chạy tay: node tests/ui/ext-two-links.mjs   SHOTS=<thư mục>: giữ ảnh. CHROME_PATH: Chrome khác.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { WebSocketServer } from "ws";
import { writeExtension } from "../../extension/build.mjs";
import { createRelay } from "../../workspace/ext-relay.mjs";
import { sleep } from "../lib/wait.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 500));
};
const until = async (f, ms = 10_000) => {
  for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) { const v = await f(); if (v) return v; }
  return null;
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-twolinks-"));

// ---------------------------------------------------------------- máy chủ đóng vai
const relay = createRelay();
const codes = { WEBCODE1: "web", DESKTOP1: "desktop", WEBCODE2: "web" }, keys = new Map();
let n = 0;
const srv = http.createServer(async (req, res) => {
  let raw = ""; for await (const c of req) raw += c;
  const send = (s, j) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(j)); };
  const b = raw ? JSON.parse(raw) : {}, key = (req.headers.authorization ?? "").slice(7);
  const user = { name: "Nguyễn Minh Anh", email: "a@x.test", avatar: null };
  if (req.url.endsWith("/ext/pair")) {
    const s = codes[b.code];
    if (!s) return send(400, { error: "Mã ghép nối không đúng hoặc đã hết hạn." });
    delete codes[b.code];
    // Ghép lại cùng một tiện ích: máy chủ thật thay dòng cũ và đóng kết nối của nó.
    for (const [k, v] of keys) if (v.s === s && v.install === b.install) { keys.delete(k); relay.kick("u", v.d); }
    const token = `k${++n}`, d = `d-${s}-${n}`;
    keys.set(token, { s, d, install: b.install });
    return send(200, { token, device: { id: d, name: b.name }, surface: s, user });
  }
  const k = keys.get(key);
  if (req.url.endsWith("/ext/connect")) {
    if (!k) return send(401, { error: "Trình duyệt này đã bị gỡ khỏi Synchro." });
    return send(200, { url: `ws://127.0.0.1:${srv.address().port}/ws?k=${key}`, surface: k.s, user });
  }
  if (req.url.endsWith("/ext/unpair")) {
    if (!k) return send(401, {});
    keys.delete(key); relay.kick("u", k.d);
    return send(200, { ok: true });
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><title>Trang ${req.url}</title><h1>Trang ${req.url}</h1><button id=b>Mua</button>`);
});
const relayed = new Set();
new WebSocketServer({ server: srv }).on("connection", (ws, req) => {
  const k = keys.get(new URL(req.url, "http://x").searchParams.get("k"));
  if (!k) return ws.close(4001);
  relay.attach(ws, "u", k.d, { s: k.s });
  relayed.add(ws);
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const SYN = `http://127.0.0.1:${srv.address().port}`, SITE = `http://localhost:${srv.address().port}`;

// ---------------------------------------------------------------- Chrome riêng, nạp tiện ích qua ống DevTools
const EXT = writeExtension(process.cwd(), SYN, path.join(tmp, "ext"));
const bin = process.env.CHROME_PATH ?? (process.platform === "darwin"
  ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");
const chrome = spawn(bin, ["--headless=new", "--mute-audio", "--enable-unsafe-extension-debugging", "--remote-debugging-pipe",
  "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", "--lang=vi", "--accept-lang=vi",
  `--user-data-dir=${path.join(tmp, "prof")}`, "--window-size=1100,800", "about:blank"],
{ stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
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
const shot = async (s, name) => {
  if (!process.env.SHOTS) return;
  fs.mkdirSync(process.env.SHOTS, { recursive: true });
  const { data } = await cdp("Page.captureScreenshot", { format: "png" }, s);
  fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from(data, "base64"));
};
const call = (s, a, turn = `t-${s}`) => relay.call("u", a, { s, turn, timeout: 20_000 });
const err = (p) => p.then(() => 0, (e) => e.status);

try {
  const ext = (await cdp("Extensions.loadUnpacked", { path: EXT })).id;
  await sleep(1000);
  const { targetId: popT } = await cdp("Target.createTarget", { url: `chrome-extension://${ext}/popup.html` });
  const pop = await attach(popT);
  await cdp("Emulation.setDeviceMetricsOverride", { width: 360, height: 600, deviceScaleFactor: 1, mobile: false },
    pop);
  const status = (s) => ev(pop, `document.querySelector("#row-${s}")?.innerText ?? ""`);
  const type = (code) => ev(pop, `(() => { const c = document.querySelector("#code"); c.focus(); c.value = "";
    document.execCommand("insertText", false, "${code}"); document.querySelector("button.pri").click(); })()`);
  const links = () => relay.info("u").devices.map((d) => d.surface).sort().join();

  console.log("1. Ghép nối hai bên qua cửa sổ tiện ích");
  await until(() => ev(pop, `!!document.querySelector("#code")`));
  ok(await ev(pop, `!document.querySelector(".lnk")`), "chưa ghép: màn hình đầu như cũ");
  await type("webcode1");
  ok(await until(() => links() === "web"), "ghép Web", links());
  ok(await until(async () => /Đang dùng kết nối Web/.test(await status("desktop"))), "Desktop hiện đang dùng chung Web",
    await status("desktop"));
  await ev(pop, `document.querySelector("#pair-desktop").click()`);
  ok(await ev(pop, `document.activeElement.id === "code" && /Synchro Desktop/.test(document.querySelector(".lnk-f").innerText)`), "mở ô mã ngay trong dòng Desktop, con trỏ sẵn trong ô");
  await type("saisaisa");
  ok(await until(() => ev(pop, `/không đúng/.test(document.querySelector(".hint.bad")?.innerText ?? "")`)) &&
    links() === "web", "mã sai: báo tại chỗ, Web vẫn nối");
  await type("desktop1");
  ok(await until(() => links() === "desktop,web"), "ghép Desktop: hai kết nối cùng mở", links());
  await until(async () => !/Ghép nối/.test(await status("desktop")));
  await shot(pop, "real-two");

  console.log("2. Hai bên cùng làm");
  await Promise.all([call("web", { action: "navigate", url: `${SITE}/web` }),
    call("desktop", { action: "navigate", url: `${SITE}/desktop` })]);
  const [a, b] = await Promise.all([call("web", { action: "text" }), call("desktop", { action: "text" })]);
  ok(/Trang \/web/.test(a.text ?? a.title) && /Trang \/desktop/.test(b.text ?? b.title),
    "mỗi bên đọc đúng trang của mình", [a, b]);
  const groups = await ev(pop, `chrome.tabGroups.query({}).then((g) => g.map((x) => x.title).sort().join())`);
  ok(groups === "Synchro · Desktop,Synchro · Web", "hai nhóm tab", groups);
  const other = await ev(pop, `chrome.tabs.query({}).then((t) => t.find((x) => x.url.endsWith("/desktop")).id)`);
  ok(await err(call("web", { action: "tabs", op: "switch", id: other })) === 423,
    "Web không lấy được tab Desktop đang giữ");
  const has = (sel) => ev(pop, `!!document.querySelector(${JSON.stringify(sel)})`);
  ok(await until(async () => (await has("#stop-web")) && (await has("#stop-desktop")) && !(await has("#leave-web"))) &&
    /Đang làm trên/.test(await status("web")),
    "model đang nghĩ giữa hai thao tác: vẫn còn nút Dừng, không đổi thành nút Ngắt", await status("web"));
  relay.release("u", "web", "t-web");
  ok(await until(() => has("#leave-web")), "hết lượt của Web: dòng Web về trạng thái nghỉ", await status("web"));
  const slow = call("desktop", { action: "wait", text: "không bao giờ có", timeout: 8000 }).then(() => 0,
    (e) => e.status);
  await until(() => ev(pop, `!!document.querySelector("#stop-desktop")`));
  ok(/Trang \/desktop/.test(await status("desktop")) && !(await ev(pop, `!!document.querySelector("#stop-web")`)),
    "cửa sổ tiện ích: chỉ dòng Desktop có nút Dừng, kèm tên tab", await status("desktop"));
  await shot(pop, "real-acting");
  await ev(pop, `document.querySelector("#stop-desktop").click()`);
  ok(await slow === 499, "bấm Dừng ở dòng Desktop: thao tác của Desktop dừng");
  ok((await call("web", { action: "text" })).title === "Trang /web", "Web làm tiếp bình thường");
  ok(await err(call("desktop", { action: "text" })) === 499, "phần còn lại của lượt đó bị từ chối");
  ok((await call("desktop", { action: "text" }, "t2")).title === "Trang /desktop",
    "lượt sau của Desktop làm lại trên tab cũ");
  relay.release("u", "web", "t-web"); relay.release("u", "desktop", "t2");
  await until(() => has("#leave-desktop"));
  const webTab = await ev(pop, `chrome.tabs.query({}).then((t) => t.find((x) => x.url.endsWith("/web")).id)`);
  // Mở lại cửa sổ tiện ích khi đang ở tab của Web.
  const onWeb = async () => {
    await ev(pop, `chrome.tabs.update(${webTab}, { active: true })
      .then(() => { window.__old = true; setTimeout(() => location.reload(), 50); })`);
    // Trang cũ còn hiện một lúc sau khi gọi tải lại: đợi đúng trang mới, đã vẽ xong dòng của tab Web.
    await until(() => ev(pop, `!window.__old && /Synchro Web mở/.test(document.querySelector(".tabrow")?.innerText)`)
      .catch(() => false)); // đang chuyển trang thì chưa đọc được: hỏi lại
  };
  await onWeb();
  const share = () => ev(pop, `[document.querySelector("#share")?.getAttribute("aria-checked"),
    document.querySelector(".tabrow")?.innerText].join()`);
  const take = () => err(call("desktop", { action: "tabs", op: "switch", id: webTab }, "t2b"));
  ok(/^false,.*mọi bên[^]*Synchro Web mở/.test(await share()) && await take() === 423,
    "tab Web mở: nút chia sẻ đang tắt, Desktop chưa dùng được", await share());
  await shot(pop, "real-share");
  await ev(pop, `document.querySelector("#share").click()`);
  ok(await until(async () => /^true/.test(await share())) && await take() === 0,
    "bật chia sẻ: Desktop làm tiếp trên trang Web đã mở", await share());
  relay.release("u", "desktop", "t2b");
  await call("desktop", { action: "tabs", op: "switch", id: other }, "t2c"); relay.release("u", "desktop", "t2c");
  await onWeb();
  await ev(pop, `document.querySelector("#share").click()`);
  ok(await until(async () => /^false/.test(await share())) && await take() === 423, "tắt chia sẻ: lại chỉ của Web",
    await share());
  await call("web", { action: "text" }, "t2d");
  const site = (await cdp("Target.getTargets")).targetInfos.find((t) => t.url.endsWith("/web"));
  const page = await attach(site.targetId);
  ok(await until(() => ev(page, `!!document.querySelector("synchro-control")`)), "trang đang làm có dải điều khiển");
  await shot(page, "real-bar");

  console.log("3. Chrome tắt service worker");
  const sw = () => cdp("Target.getTargets").then((r) =>
    r.targetInfos.find((t) => t.type === "service_worker" && t.url.includes(ext)));
  // Nhìn vào chính hai socket cũ: Chrome có thể chạy lại service worker và nối lại nhanh hơn một nhịp hỏi links().
  const before = [...relayed].filter((c) => c.readyState === c.OPEN);
  await cdp("Target.closeTarget", { targetId: (await sw()).targetId });
  ok(before.length === 2 && await until(() => before.every((c) => c.readyState === c.CLOSED), 5000),
    "hai kết nối cùng rớt", before.map((c) => c.readyState));
  await ev(pop, `chrome.runtime.sendMessage({ op: "state" }).then(() => 1)`);
  ok(await until(() => links() === "desktop,web", 15_000), "cả hai tự nối lại, không phải ghép", links());
  ok((await call("web", { action: "text" }, "t3")).title === "Trang /web" &&
    (await call("desktop", { action: "text" }, "t3")).title === "Trang /desktop", "mỗi bên nhớ đúng tab của mình");

  console.log("4. Ghép lại, ngắt");
  await ev(pop, `chrome.runtime.sendMessage({ op: "pair", code: "WEBCODE2", slot: "desktop" }).then((r) => { window.__r = r; })`);
  ok(await ev(pop, "window.__r.pairedSlot") === "web" && await until(() => links() === "desktop,web"),
    "mã của Web gõ ở dòng Desktop: vào mục Web, thay khóa cũ", links());
  await sleep(500);
  ok((await ev(pop, `chrome.storage.local.get(null).then((c) => [c["link.web"]?.token, c["link.desktop"]?.token].join())`)) === "k3,k2", "khóa mới không bị xóa nhầm");
  await ev(pop, `location.reload()`); await sleep(900);
  relay.release("u", "web", "t3"); relay.release("u", "desktop", "t3");
  await until(() => has("#leave-web"));
  // Như người dùng bàn phím: con trỏ ở nút rồi bấm Enter.
  const press = async (sel) => {
    await ev(pop, `(() => { const b = document.querySelector("${sel}"); b.focus(); b.click(); })()`);
    await sleep(150);
  };
  const at = () => ev(pop, `document.activeElement.id`);
  await press("#leave-web");
  ok(await at() === "keep-web", "hỏi lại: con trỏ ở nút Hủy", await at());
  await press("#keep-web");
  ok(await at() === "leave-web", "bấm Hủy: con trỏ về lại nút Ngắt của dòng đó", await at());
  await press("#leave-web");
  ok(/Ngắt Web\?/.test(await status("web")), "bấm Ngắt: hỏi lại tại dòng", await status("web"));
  await shot(pop, "real-cut");
  await press("#cut-web");
  ok(await until(() => links() === "desktop") && ![...keys.values()].some((k) => k.s === "web"),
    "ngắt Web: máy chủ gỡ dòng Web, Desktop vẫn nối", links());
  ok(await until(async () => await at() === "pair-web"), "ngắt xong: con trỏ ở nút Ghép nối của dòng đó", await at());
  await press("#pair-web");
  ok(await at() === "code", "mở ô mã: con trỏ trong ô", await at());
  await press("#pair-web");
  ok(await at() === "pair-web", "đóng ô mã: con trỏ về nút Ghép nối", await at());
  codes.WEBCODE3 = "web";
  await press("#pair-web"); await type("webcode3");
  ok(await until(async () => await at() === "leave-web"), "ghép xong: con trỏ ở dòng vừa ghép", await at());
  await press("#leave-web"); await press("#cut-web");
  await until(() => links() === "desktop");
  ok((await call("web", { action: "text" }, "t4")).title !== undefined, "Web dùng chung kết nối Desktop ngay");
  relay.release("u", "web", "t4");
  srv.close(); for (const c of relayed) c.terminate(); srv.closeAllConnections();
  const text = () => ev(pop, "document.body.innerText");
  ok(await until(async () => /Mất kết nối, đang thử lại/.test(await status("desktop")), 12_000) &&
    !/Failed|fetch/i.test(await text()), "máy chủ tắt: báo bằng tiếng Việt, không lộ câu lỗi của Chrome", await text());
  await shot(pop, "real-offline");
} catch (e) { ok(false, "chạy hết bài", e.stack); }
finally {
  const gone = new Promise((r) => chrome.once("exit", r));
  chrome.kill(); await Promise.race([gone, sleep(3000)]);
  srv.closeAllConnections?.(); srv.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
