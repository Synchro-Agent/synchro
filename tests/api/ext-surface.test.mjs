// Máy chủ khi tiện ích có hai kết nối: mã ghép nối thuộc nơi lấy mã, ghép lại thay dòng cũ, tắt / bật từng nơi, trình
// duyệt mặc định theo nơi, tự ngắt, và đoạn chat ở mỗi nơi tới đúng kết nối. Chạy chính các route thật cùng cầu nối
// thật (workspace/ext-relay.mjs) sau một cổng HTTP cục bộ; WebSocket của tiện ích là giả.
// Chạy: node tests/api/ext-surface.test.mjs
import { EventEmitter } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { loadTs } from "../lib/ts.mjs";
import { createRelay } from "../../workspace/ext-relay.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => {
  c ? pass++ : fail++;
  console.log(c ? "  ✓" : "  ✗", n, c ? "" : JSON.stringify(x ?? null).slice(0, 500));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "synchro-extsurf-"));
process.env.DATA_DIR = path.join(tmp, "data");
process.env.DATA_KEY = "ext-surface-key";
process.env.WS_AGENT_SECRET = "x".repeat(40);
fs.mkdirSync(process.env.DATA_DIR, { recursive: true });
const relay = createRelay();
const srv = http.createServer(async (req, res) => {
  let raw = ""; for await (const c of req) raw += c;
  const send = (code, j) =>
    { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(j)); };
  if (req.url !== "/ext") return send(200, { url: "https://example.com/", title: "Example" });
  try { send(200, await relay.http(JSON.parse(raw))); } catch (e) { send(e.status ?? 500, { error: e.message }); }
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
process.env.WS_AGENT_URL = `http://127.0.0.1:${srv.address().port}`;

const M = await loadTs(["authstore", "browserext", "browsertools", "server/surface", "desktop/rules",
  "app/api/browser/ext/route", "app/api/browser/ext/pair/route", "app/api/browser/ext/connect/route",
  "app/api/browser/ext/unpair/route", "app/api/caps/route"]);
const { authstore: Au, browserext: X, browsertools: B, "server/surface": Su } = M;
const EXT = M["app/api/browser/ext/route"], CAPS = M["app/api/caps/route"];
const HOST = "http://localhost:3000";
const UA = { web: "Mozilla/5.0 Chrome/140", desktop: "Mozilla/5.0 Chrome/140 SynchroDesktop/1.2.0" };
const req = (p, o = {}) => new Request(HOST + p, {
  method: o.body ? o.method ?? "POST" : "GET", ...(o.body ? { body: JSON.stringify(o.body) } : {}),
  headers: { origin: HOST, host: "localhost:3000", "content-type": "application/json", ...o.headers },
});
let ip = 0;
const user = (email) => {
  const u = Au.createUser({ email, name: email.split("@")[0], verified: true });
  Au.db().prepare("UPDATE users SET status = 'active' WHERE id = ?").run(u.id);
  const login = (m) => Au.createSession(Au.getUser(u.id), req("/"), m).split(";")[0];
  const cookie = login("password");
  const as = (s) => ({ cookie, "user-agent": UA[s] });
  const j = async (r) => ({ status: r.status, j: await r.json() });
  return {
    id: u.id, as,
    get: async (s) => j(await EXT.GET(req("/api/browser/ext", { headers: as(s) }))),
    post: async (s, body) => j(await EXT.POST(req("/api/browser/ext", { body, headers: as(s) }))),
    caps: async (s, body) => j(await (body ? CAPS.PATCH : CAPS.GET)(req("/api/caps",
      { body, method: "PATCH", headers: as(s) }))),
  };
};
const key = (token) => ({ authorization: `Bearer ${token}`, "x-forwarded-for": `10.0.0.${++ip}`,
  "x-real-ip": `10.0.0.${ip}` });
const hit = async (name, token, body = {}) => {
  const r = await M[`app/api/browser/ext/${name}/route`].POST(req(`/api/browser/ext/${name}`,
    { body, headers: key(token) }));
  return { status: r.status, j: await r.json() };
};
const pair = async (u, s, o = {}) =>
  (await hit("pair", "", { code: (await u.post(s, { op: "code" })).j.code, name: `Chrome ${s}`, ...o }));
// Tiện ích nối bằng đúng vé máy chủ cấp (cùng cách đọc vé với workspace/agent.mjs).
async function link(token) {
  const { j } = await hit("connect", token);
  const t = JSON.parse(Buffer.from(new URL(j.url).searchParams.get("t").split(".")[0], "base64url").toString());
  const ws = new EventEmitter();
  Object.assign(ws, { readyState: 1, got: [], closed: 0 });
  ws.say = (o) => ws.emit("message", Buffer.from(JSON.stringify(o)));
  ws.send = (m) => { const o = JSON.parse(m); ws.got.push(o);
  if (o.t === "call") queueMicrotask(() =>
    ws.say({ t: "res", id: o.id, r: { url: "https://a.test/", title: j.surface } })); };
  ws.close = (code) => { ws.readyState = 3; ws.closed = code; ws.emit("close", code); };
  relay.attach(ws, t.u, t.d, { s: t.s });
  ws.say({ t: "hello", ext: "1.1.0", lanes: 1, scope: "all" });
  return Object.assign(ws, { ticket: t });
}

try {
  console.log("1. Nơi đang dùng do máy chủ xác định");
  const a = user("a@ext.test");
  const at = (h, session) => Su.surfaceOf(new Request(HOST, { headers: h }), session);
  ok(at({ "user-agent": UA.web }) === "web" && at({ "user-agent": UA.desktop }) === "desktop",
    "theo cửa sổ app Desktop");
  ok(at({ "user-agent": UA.web }, { method: "desktop" }) === "desktop", "phiên đăng nhập qua app Desktop");
  ok((await a.get("web")).j.here === "web" && (await a.get("desktop")).j.here === "desktop",
    "danh sách nói rõ đang ở đâu");

  console.log("2. Ghép nối");
  const cw = (await a.post("web", { op: "code" })).j, cd = (await a.post("desktop", { op: "code", surface: "web" })).j;
  ok(cw.surface === "web" && cd.surface === "desktop", "mã thuộc nơi lấy mã, không theo lời trình duyệt gửi lên",
    [cw, cd]);
  const w = await hit("pair", "", { code: cw.code, name: "Chrome", install: "install-aaaa" });
  const d = await hit("pair", "", { code: cd.code, name: "Chrome", install: "install-aaaa" });
  ok(w.j.surface === "web" && d.j.surface === "desktop", "hai mã cùng còn hiệu lực, mỗi mã vào đúng nơi",
    [w.j.surface, d.j.surface]);
  ok((await hit("pair", "", { code: cw.code })).status === 400, "mã chỉ dùng một lần");
  let o = (await a.get("web")).j;
  ok(o.devices.length === 2 && o.surfaces.web.paired && o.surfaces.desktop.paired && !o.connected,
    "hai dòng cho một trình duyệt", o.surfaces);
  const w2 = await pair(a, "web", { install: "install-aaaa" });
  o = (await a.get("web")).j;
  ok(o.devices.length === 2 && !o.devices.some((x) => x.id === w.j.device.id) &&
    (await hit("connect", w.j.token)).status === 401, "ghép lại: thay dòng cũ, khóa cũ hết dùng", o.devices);
  await pair(a, "web", { install: "install-bbbb" });
  ok((await a.get("web")).j.devices.length === 3, "hồ sơ Chrome khác: thêm dòng, không thay");

  console.log("3. Chat tới đúng kết nối");
  const lw = await link(w2.j.token), ld = await link(d.j.token);
  ok(lw.ticket.s === "web" && ld.ticket.s === "desktop", "vé ghi nơi của kết nối", [lw.ticket, ld.ticket]);
  const run = (s, not = [], extra = {}) =>
    B.runBrowserTool(a.id, "browser_read", { browser: "user" },
    { def: "user", surface: s, not, synchro: true, user: true, ...extra });
  await run("web"); await run("desktop");
  const calls = (x) => x.got.filter((m) => m.t === "call").map((m) => m.s).join();
  ok(calls(lw) === "web" && calls(ld) === "desktop", "chat ở web tới Web, chat ở Desktop tới Desktop",
    [calls(lw), calls(ld)]);
  ld.close(1006);
  await run("desktop");
  ok(calls(lw) === "web,desktop", "Desktop mất kết nối: dùng chung Web, không phải ghép lại", calls(lw));
  lw.say({ t: "status", s: "desktop", acting: true, tab: { title: "Đơn hàng", url: "https://shop.test/" } });
  o = (await a.get("desktop")).j;
  ok(o.surfaces.desktop.via === "web" && o.surfaces.desktop.acting && !o.surfaces.web.acting &&
    o.surfaces.desktop.tab.title === "Đơn hàng", "giao diện: Desktop đang làm qua kết nối Web", o.surfaces);

  console.log("4. Tắt, bật, mặc định");
  o = (await a.post("web", { op: "off", surface: "desktop", off: true })).j;
  await sleep(20);
  ok(o.surfaces.desktop.off && o.surfaces.desktop.via === null && !o.surfaces.web.off, "tắt Desktop từ web",
    o.surfaces);
  ok(lw.got.some((m) => m.t === "stop" && m.s === "desktop") &&
    !lw.got.some((m) => m.t === "stop" && m.s !== "desktop"), "việc đang làm của Desktop dừng, của Web thì không",
    lw.got);
  const prefs = X.surfacePrefs(a.id), n = lw.got.length;
  const r = await run("desktop", X.surfacesOff(prefs));
  ok(r.is_error && /tắt/i.test(r.content) && lw.got.length === n,
    "đang tắt: model được báo rõ, không lệnh nào tới Chrome", r);
  ok(!(await run("task", X.surfacesOff(prefs))).is_error, "Autopilot không theo nút này");
  ok((await a.get("desktop")).j.target === "synchro" && (await a.get("web")).j.target === "user",
    "mặc định của Desktop về trình duyệt của Synchro, Web giữ nguyên");
  await a.post("web", { op: "off", surface: "desktop", off: false });
  await a.post("web", { op: "prefer", mine: false });
  ok((await a.get("web")).j.target === "synchro" && (await a.get("desktop")).j.target === "user",
    "chọn trình duyệt ở web không đổi Desktop");
  ok((await a.caps("web")).j.caps.mine === false && (await a.caps("desktop")).j.caps.mine === true,
    "nút gạt trong Cài đặt nói đúng lựa chọn ở nơi đang mở");
  await a.caps("web", { mine: true });
  ok((await a.get("web")).j.target === "user" && X.surfacePrefs(a.id).web.mine === null,
    "gạt nút chung: bỏ lựa chọn riêng của từng nơi");
  ok((await a.post("web", { op: "off", surface: "task", off: true })).status === 400, "không có nút tắt cho Autopilot");
  ok((await a.post("web", { op: "stop", surface: "desktop" })).j.ok === true, "dừng từ xa");

  console.log("5. Ngắt");
  ok((await hit("unpair", w2.j.token)).j.ok && lw.closed === 4001 && (await hit("connect", w2.j.token)).status === 401,
    "tiện ích tự ngắt: dòng bị gỡ, kết nối đóng");
  ok((await hit("connect", d.j.token)).status === 200, "dòng Desktop không bị đụng");
  ok((await hit("unpair", "sxt_khong-co")).status === 401, "khóa lạ không gỡ được gì");
  const b = user("b@ext.test"), bd = await pair(b, "web");
  ok((await a.post("web", { op: "remove", id: bd.j.device.id })).status === 404 &&
    (await b.get("web")).j.devices.length === 1, "không gỡ được trình duyệt của người khác");
  for (let i = 0; i < 19; i++) X.redeemPairCode(X.newPairCode(b.id, "web").code, { name: `C${i}` });
  const full = X.newPairCode(b.id, "web").code;
  let e; try { X.redeemPairCode(full, { name: "thừa" }); } catch (x) { e = x; }
  ok(e?.status === 400 && /20 trình duyệt/.test(e.message), "tối đa 20 trình duyệt", e?.message);
  await X.removeDevice(b.id, bd.j.device.id);
  ok(X.redeemPairCode(full, { name: "vừa" }).surface === "web", "dọn chỗ rồi nhập lại đúng mã đó được");
  await X.removeUserDevices(b.id);
  ok(!X.devicesOf(b.id).length, "xóa tài khoản, đổi mật khẩu: gỡ hết");

  console.log("6. Mã chạy song song lúc deploy và lời dặn Desktop");
  const db = Au.db(), old = "old-row";
  db.prepare(`INSERT INTO browser_devices (id, user_id, token_hash, name, browser, created_at, last_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(old, b.id, "h", "Cũ", null, 1, 1);
  ok((await b.get("web")).j.devices[0].surface === "web", "dòng do bản cũ ghi (không có nơi) là của Web");
  const rules = (chrome) => M["desktop/rules"].DESKTOP_RULES({ name: "Mac", tree: "", draft: "/tmp", paused: false,
    origin: "desktop", folders: [], tools: ["mac_browser", "mac_notes"], chrome });
  ok(/browser="user"/.test(rules(true)) && !/Safari\/Chrome/.test(rules(true)),
    "có tiện ích: việc trong Chrome dùng browser_*", rules(true).slice(0, 300));
  ok(/Safari\/Chrome/.test(rules(false)) && !/tiện ích Synchro/.test(rules(false)), "không có thì giữ như trước");
} catch (e) { ok(false, "chạy hết bài", e.stack); }
finally { srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
