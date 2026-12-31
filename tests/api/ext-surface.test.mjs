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
const relay = createRelay({ stickyWait: 200 });
const srv = http.createServer(async (req, res) => {
  let raw = ""; for await (const c of req) raw += c;
  const send = (code, j) =>
    { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(j)); };
  if (req.url !== "/ext") return send(200, { url: "https://example.com/", title: "Example" });
  try { send(200, await relay.http(JSON.parse(raw))); } catch (e) { send(e.status ?? 500, { error: e.message }); }
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
process.env.WS_AGENT_URL = `http://127.0.0.1:${srv.address().port}`;

const M = await loadTs(["authstore", "caps", "browserext", "browsertools", "server/surface",
  "desktop/rules", "runs/live", "app/api/browser/ext/route", "app/api/browser/ext/pair/route",
  "app/api/browser/ext/connect/route",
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
  const run = (s, extra = {}, input = { browser: "user" }) =>
    B.runBrowserTool(a.id, "browser_read", input, { def: "user", surface: s, synchro: true, user: true, ...extra });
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
  const n = lw.got.length;
  const r = await run("desktop");
  ok(r.is_error && /tắt/i.test(r.content) && lw.got.length === n,
    "đang tắt: model được báo rõ, không lệnh nào tới Chrome", r);
  ok(!(await run("task")).is_error, "Autopilot không theo nút này");
  const both = await run("desktop", { synchro: false }, {});
  ok(both.is_error && /đã tắt Chrome cho Synchro Desktop/.test(both.content) && !/browser="/.test(both.content),
    "cả hai trình duyệt đều không dùng được: không chỉ model sang trình duyệt đang tắt", both.content);
  ok(!(await X.chromeReady(a.id, true, "desktop")) && await X.chromeReady(a.id, true, "web"),
    "lời dặn Desktop: đang tắt thì không bảo dùng tiện ích");
  ok((await a.get("desktop")).j.target === "synchro" && (await a.get("web")).j.target === "user",
    "mặc định của Desktop về trình duyệt của Synchro, Web giữ nguyên");
  await a.post("web", { op: "off", surface: "desktop", off: false });
  await a.post("web", { op: "prefer", mine: false });
  ok((await a.get("web")).j.target === "synchro" && (await a.get("desktop")).j.target === "user",
    "chọn trình duyệt ở web không đổi Desktop");
  ok((await a.caps("web")).j.caps.mine === false && (await a.caps("desktop")).j.caps.mine === true,
    "nút gạt trong Cài đặt nói đúng lựa chọn ở nơi đang mở");
  await a.caps("web", { mine: true });
  await a.caps("desktop", { mine: false });
  ok((await a.get("web")).j.target === "user" && (await a.get("desktop")).j.target === "synchro",
    "gạt nút trong Cài đặt ở Desktop: chỉ đổi Desktop");
  await a.caps("desktop", { mine: true });
  // Chỉ Web có kết nối, và người dùng tắt Web vì giờ chỉ dùng Desktop: Desktop vẫn mượn được.
  const ctx = { def: "user", surface: "web", synchro: true, user: true };
  await B.runBrowserTool(a.id, "browser_read", {}, ctx);
  o = (await a.post("desktop", { op: "off", surface: "web", off: true })).j;
  ok(o.surfaces.web.off && o.surfaces.web.via === null && o.surfaces.desktop.via === "web",
    "tắt Web: chỉ đoạn chat ở web thôi dùng, Desktop vẫn mượn kết nối Web", o.surfaces);
  ok(!(await run("desktop")).is_error && calls(lw).endsWith("desktop"), "đoạn chat ở Desktop vẫn làm được", calls(lw));
  const m = lw.got.length;
  ok(/đã tắt Chrome cho Synchro Web/.test((await B.runBrowserTool(a.id, "browser_read", {}, ctx)).content) &&
    lw.got.length === m, "tắt giữa lượt: thao tác kế tiếp của lượt đó không tới Chrome nữa");
  await a.post("desktop", { op: "off", surface: "web", off: false });
  lw.say({ t: "status", s: "task", acting: false, paused: true, tab: { title: "Báo cáo", url: "https://r.test/" } });
  o = (await a.get("web")).j;
  ok(o.task?.paused && o.task.acting === false, "Autopilot đang tạm dừng vẫn hiện để dừng hẳn được", o.task);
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
  X.setSurface(b.id, "web", { off: true }); await X.removeUserDevices(b.id);
  X.redeemPairCode(X.newPairCode(b.id, "desktop").code, { name: "ghép lại" });
  ok(X.surfacePrefs(b.id).web.off, "đổi mật khẩu rồi ghép lại ở Desktop: web vẫn đang tắt như người dùng đã chọn");
  await X.removeUserDevices(b.id);

  console.log("6. Mã chạy song song lúc deploy và lời dặn Desktop");
  {
    const p = await link((await pair(b, "web")).j.token), n = () => p.got.filter((m) => m.t === "stop");
    await b.post("web", { op: "stop" });
    ok(n().length === 1 && !n()[0].s, "trang mở từ trước (một nút Dừng chung): dừng mọi nơi", n());
    await b.post("web", { op: "stop", surface: "desktop" });
    ok(n()[1]?.s === "desktop", "trang mới: chỉ dừng nơi được chọn", n());
    await X.removeUserDevices(b.id);
  }
  const db = Au.db(), old = "old-row";
  db.prepare(`INSERT INTO browser_devices (id, user_id, token_hash, name, browser, created_at, last_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(old, b.id, "h", "Cũ", null, 1, 1);
  ok((await b.get("web")).j.devices[0].surface === "web", "dòng do bản cũ ghi (không có nơi) là của Web");
  const c = user("c@ext.test"), st = M.caps.capsState(Au.getUser(c.id));
  ok(!st.locks.mine && st.caps.browse && !(await X.chromeReady(c.id, !!st.paired, "desktop")),
    "chưa cài tiện ích: lời dặn Desktop không chỉ model sang tiện ích", st);
  const cd2 = await pair(c, "desktop"), paired = () => !!M.caps.capsState(Au.getUser(c.id)).paired;
  ok(paired() && !(await X.chromeReady(c.id, paired(), "desktop")), "đã ghép mà Chrome đang tắt: cũng không");
  const lc = await link(cd2.j.token);
  ok(await X.chromeReady(c.id, paired(), "desktop"), "tiện ích đang nối: có");
  lc.close(1006);
  ok(await X.chromeReady(c.id, paired(), "desktop"), "vừa rớt (Chrome cho tiện ích ngủ): vẫn có");
  const rules = (chrome) => M["desktop/rules"].DESKTOP_RULES({ name: "Mac", tree: "", draft: "/tmp", paused: false,
    origin: "desktop", folders: [], tools: ["mac_browser", "mac_notes"], chrome });
  ok(/browser="user"/.test(rules(true)) && !/Safari\/Chrome/.test(rules(true)),
    "có tiện ích: việc trong Chrome dùng browser_*", rules(true).slice(0, 300));
  ok(/Safari\/Chrome/.test(rules(false)) && !/tiện ích Synchro/.test(rules(false)), "không có thì giữ như trước");

  console.log("7. Dừng và hết lượt Code (không có lượt chat nào để dựa vào)");
  {
    const v = user("code@ext.test"), l = await link((await pair(v, "desktop")).j.token);
    const reply = l.send, turnOf = (t) => l.got.filter((x) => x.t === t).at(-1)?.turn;
    const go = (ctx) => B.runBrowserTool(v.id, "browser_read", { browser: "user" }, ctx);
    const base = { def: "synchro", surface: "desktop", synchro: true, user: true };
    const ac = new AbortController();
    l.send = (x) => { l.got.push(JSON.parse(x)); }; // Chrome đang làm, chưa trả lời
    const run = go({ ...base, signal: ac.signal }), t0 = Date.now();
    await sleep(50); ac.abort();
    const r = await run;
    ok(r.is_error && /đã dừng/.test(r.content) && Date.now() - t0 < 2000, "bấm Dừng ở khung Code: dừng ngay", r);
    ok(turnOf("stop") === turnOf("call") && !!turnOf("stop"), "Chrome được báo dừng đúng lượt đó", l.got);
    let stopped = 0;
    const own = go({ ...base, cancel: () => { stopped++; } });
    await sleep(50); l.say({ t: "stopped", s: "desktop" });
    ok((await own).is_error && stopped === 1, "bấm Dừng trên Chrome: cả lượt Code dừng", [await own, stopped]);
    l.send = reply;
    const end = { ...base };
    await go(end);
    await B.runBrowserTool(v.id, "browser_read", { browser: "synchro" }, end);
    B.releaseBrowser(v.id, end); await sleep(50);
    ok(turnOf("release") === end.turn, "hết lượt: trả Chrome dù thao tác cuối ở trình duyệt Synchro", l.got.at(-1));

    // Lượt chat đổi model giữa chừng: hai model cùng một lượt, model trước còn thao tác đang chạy.
    const { live, inRun } = M["runs/live"], ctl = new AbortController(), one = { ...base }, two = { ...base };
    live.set("r1", { store: "sqlite", s: 0, text: "", ctl, conv: "c1", uid: v.id, inbox: [] });
    l.send = (x) => { l.got.push(JSON.parse(x)); };
    const dying = inRun("r1", () => go(one));
    await sleep(50);
    const call = l.got.findLast((x) => x.t === "call");
    B.releaseBrowser(v.id, one); await sleep(50);
    ok(turnOf("release") === call.turn, "model hỏng: trả Chrome của đúng phần nó làm");
    l.say({ t: "res", id: call.id, error: "Lượt giao thao tác này đã kết thúc", status: 410 });
    ok((await dying).is_error && !ctl.signal.aborted, "thao tác bị cắt không hủy cả lượt", await dying);
    l.send = reply;
    ok(!(await inRun("r1", () => go(two))).is_error && turnOf("call") !== call.turn,
      "model sau làm bằng mã riêng", l.got.at(-1));
    B.releaseBrowser(v.id, two); live.delete("r1");
  }

  console.log("Đổi tên trình duyệt, số bản, hoạt động gần đây");
  {
    const r = user("r@ext.test"), other = user("o@ext.test");
    const p = await pair(r, "web"), id = p.j.device?.id ?? (await r.get("web")).j.devices[0].id;
    const name = async () => (await r.get("web")).j.devices[0].name;
    ok((await r.post("web", { op: "rename", id, name: "  Máy   ở nhà " })).status === 200
      && await name() === "Máy ở nhà", "đặt tên");
    X.touchDevice(id, { name: "Google Chrome · macOS" });
    ok(await name() === "Máy ở nhà", "tiện ích nối lại không đè tên người dùng đặt", await name());
    ok((await other.post("web", { op: "rename", id, name: "x" })).status === 404 && await name() === "Máy ở nhà",
      "tài khoản khác không đổi được");
    await r.post("web", { op: "rename", id, name: " " });
    ok(await name() === "Google Chrome · macOS", "để trống: về tên tiện ích tự báo", await name());
    const w = await link(p.j.token);
    w.say({ t: "act", s: "web", kind: "click", label: "Mua" });
    const v = (await r.get("web")).j;
    ok(/^\d+\.\d+\.\d+$/.test(v.latest) && v.log[0].label === "Mua"
      && v.log[0].d === id, "có số bản mới nhất và thao tác", v);
  }
} catch (e) { ok(false, "chạy hết bài", e.stack); }
finally { srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
