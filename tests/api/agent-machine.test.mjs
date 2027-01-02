// Lượt Levitate dùng được gì của người dùng ngoài workspace: trình duyệt nào là mặc định ở web, app Mac và việc nền;
// máy Mac góp công cụ khi phiên không mở thư mục; Toàn quyền chỉ có khi chính máy Mac nói vậy (app) hay người dùng
// chọn ở menu quyền (web), không bao giờ từ phần trang gửi lên và không bao giờ ở việc không ai theo dõi.
import { counter, noteServer, openPowers, tool } from "../lib/powerlab.mjs";

const { ok, end } = counter();
const live = { devices: [], mac: {}, calls: [], chrome: false, web: [], cloud: [] };
const t = (name, readOnly = false) => ({ name, description: name, readOnly, label: `${name} {path}`,
  input_schema: { type: "object", properties: {} } });
const relay = (url, b) => {
  if (url === "/desktop") {
    if (b.op === "status") return { devices: live.devices };
    if (b.op === "manifest") return { m: { device: { id: "dk1", name: "MacBook Air" }, state: "online", folders: [],
      tools: [t("fs_read", true), t("shell_run"), t("mac_notes")], draft: "/Users/demo/nhap", tree: "", ...live.mac } };
    live.calls.push(b.env);
    return { t: "result", r: { ok: true, content: "máy đã làm" } };
  }
  if (url === "/ext") {
    if (b.op === "status") return { connected: live.chrome, device: live.chrome ? "c1" : null, devices: [] };
    if (b.op === "call") live.web.push(b);
    return { url: "https://vi-du.test/", title: "Ví dụ", text: "chữ của trang", tree: "- nút", tabs: [] };
  }
  if (url !== "/browser") return null;
  live.cloud.push(b);
  return { url: "https://vi-du.test/", title: "Ví dụ", tree: "- nút", tabs: [] };
};
const L = await openPowers({ relay, more: ["server/agentmachine", "server/browserext", "server/desktop/devices",
  "shared/catalog"] });
const uid = L.user.id, db = L.m.authstore.db(), M = L.m["server/agentmachine"], X = L.m["server/browserext"];
const now = Date.now();
db.prepare(`INSERT INTO desktop_devices
  (id, user_id, pubkey, name, os, arch, app_version, remote, created_at, last_seen, revoked_at)
  VALUES ('dk1', ?, 'pk', 'MacBook Air', 'darwin', 'arm64', '0.1.0', 0, ?, ?, NULL)`).run(uid, now, now);
const pair = (surface) => X.redeemPairCode(X.newPairCode(uid, surface).code,
  { name: "Chrome", browser: "Chrome", install: surface });
const mac = (o = {}) => { live.devices = [{ id: "dk1", since: 1, remote: false }]; live.mac = o; };
const last = () => JSON.stringify(L.sent.at(-1)), offered = () => (L.sent.at(-1).tools ?? []).map((x) => x.name);
const FREE = { desktop: { device: "dk1", free: true } }, app = { from: "desktop" };
const yes = (e) => (e.t === "ask" ? { ok: true } : null);
const surf = (s) => ({ surface: s });

console.log("1. Ai cho phép Toàn quyền");
{
  const full = { mode: "full", allow: [] };
  const mode = (at, p = full) => M.effectivePerm(uid, p, at).mode;
  ok(mode(surf("web")) === "full", "web: theo menu quyền của phiên", mode(surf("web")));
  ok(mode(surf("desktop")) === "auto", "app Mac mà máy chưa nối: phần gửi lên không tính", mode(surf("desktop")));
  ok(mode({ ...surf("desktop"), mac: { desk: { full: false } } }) === "auto", "máy Mac chưa bật: không được tính");
  ok(mode({ ...surf("desktop"), mac: { desk: { full: true } } }, { mode: "ask", allow: [] }) === "full",
    "máy Mac đã bật: phiên nào của app cũng là Toàn quyền");
  L.prefs({ allowBypass: false });
  ok(mode(surf("web")) === "edits", "quản lý quyền tắt chế độ Tự động: hạ xuống Tự sửa tệp", mode(surf("web")));
  L.prefs({ allowBypass: true });
  const perm = { mode: "full", allow: [] };
  const of = (o) => M.machineFor({ user: L.user, sid: "9", surface: "web", mac: null, perm, attended: true,
    emit() {}, signal: new AbortController().signal, ...o });
  ok(of({}).full() && !of({ surface: "task", attended: false }).full(), "việc nền không bao giờ Toàn quyền");
  const m = of({});
  perm.mode = "ask";
  ok(!m.full(), "hạ quyền giữa lượt: có hiệu lực ngay");
}

console.log("\n2. Trình duyệt mặc định");
{
  const NAV = tool("browser_navigate", { url: "https://vi-du.test/" });
  await L.turn({ text: NAV, body: { perm: { mode: "auto", allow: [] } } });
  ok(live.cloud.some((b) => b.action === "navigate") && !live.web.length, "chưa ghép Chrome: trình duyệt của Synchro",
    [live.cloud, live.web]);
  pair("web");
  live.chrome = true;
  const run = async (o) => {
    live.web.length = live.cloud.length = 0;
    const r = await L.turn({ text: NAV, body: { perm: { mode: "auto", allow: [] }, ...o.body }, from: o.from });
    return { r, chrome: live.web.filter((b) => b.a.action === "navigate").map((b) => b.s),
      cloud: live.cloud.filter((b) => b.action === "navigate").length };
  };
  let x = await run({});
  ok(x.chrome[0] === "web" && !x.cloud, "đã ghép và chọn Chrome ở web: vào Chrome qua kết nối Web", x);
  ok(/Chrome của người dùng/.test(last()), "model được dặn đang dùng Chrome");
  X.setSurface(uid, "web", { mine: false });
  x = await run({});
  ok(!x.chrome.length && x.cloud === 1, "chọn trình duyệt của Synchro: không đụng Chrome", x);
  x = await run({ body: { perm: { mode: "full", allow: [] } } });
  ok(x.chrome[0] === "web", "Toàn quyền và Chrome đang nối: Chrome trước", x);
  live.chrome = false;
  x = await run({ body: { perm: { mode: "full", allow: [] } } });
  ok(!x.chrome.length && x.cloud === 1, "Toàn quyền mà Chrome không nối: trình duyệt của Synchro", x);
  live.chrome = true;
  X.setSurface(uid, "web", { off: true });
  x = await run({ body: { perm: { mode: "full", allow: [] } } });
  ok(!x.chrome.length, "đã tắt Chrome ở web: không mức quyền nào mở lại", x);
  X.setSurface(uid, "desktop", { mine: true });
  x = await run(app);
  ok(x.chrome[0] === "desktop", "app Mac dùng lựa chọn và kết nối của app", x);
  X.setSurface(uid, "web", { off: false, mine: true });
  const task = await M.machineFor({ user: L.user, sid: "9", surface: "task", perm: { mode: "auto", allow: [] },
    attended: false, emit() {}, signal: new AbortController().signal }).browser();
  ok(task.def === "synchro", "việc nền: luôn trình duyệt của Synchro", task);
}

console.log("\n3. Phiên không mở thư mục, có máy Mac bên cạnh");
{
  await L.turn({ text: "chào", body: FREE, ...app });
  ok(!offered().includes("shell_run"), "máy chưa nối: lượt vẫn chạy ở workspace, không báo lỗi", offered());
  mac();
  let r = await L.turn({ text: tool("mac_notes", { op: "list" }), ...app,
    body: { ...FREE, perm: { mode: "auto", allow: [] } } });
  ok(["bash", "read_file", "shell_run", "mac_notes"].every((n) => offered().includes(n)),
    "đủ công cụ của workspace và của máy", offered());
  const env = live.calls.at(-1);
  ok(env?.tool === "mac_notes" && env.conv === `code-${r.sid}` && env.origin === "desktop",
    "gọi tới máy, đúng khóa phiên", env);
  live.calls.length = L.ran.length = 0;
  await L.turn({ text: tool("bash", { command: "echo mây", description: "thử" }),
    body: { ...FREE, perm: { mode: "auto", allow: [] } }, ...app });
  ok(L.ran.includes("echo mây") && !live.calls.length, "bash vẫn là của workspace", [L.ran, live.calls]);
  live.calls.length = 0;
  r = await L.turn({ text: tool("mac_notes", { op: "add" }), body: FREE, ...app,
    on: (e) => (e.t === "ask" ? { ok: false } : null) });
  ok(r.of("ask").length === 1 && !live.calls.length, "Hỏi trước: công cụ của máy cũng hỏi, từ chối thì không chạy",
    [r.of("ask"), live.calls]);
  await L.turn({ text: tool("mac_notes", { op: "list" }), body: FREE });
  ok(!offered().includes("mac_notes") && !live.calls.length,
    "từ web khi máy không cho thiết bị khác: không có công cụ máy", offered());
}

console.log("\n4. Sau khi đọc nội dung bên ngoài");
{
  await L.connect(await noteServer());
  const CT = L.m["server/convtrust"], taint = (sid) => CT.markConvUntrusted(uid, L.conv(sid));
  const CLICK = tool("browser_click", { ref: 3, browser: "user" }), READ = tool("browser_read", { browser: "user" });
  const go = async (sid, text, mode, o = {}) => {
    taint(sid);
    live.web.length = 0;
    const r = await L.turn({ sid, text, body: { perm: { mode, allow: [] }, ...o.body }, from: o.from,
      on: o.on ?? yes });
    return { asks: r.of("ask"), web: live.web.map((b) => b.a.action) };
  };
  let x = await go("501", CLICK, "auto");
  ok(x.asks.length === 1 && x.web.includes("click"), "Tự động: bấm trong Chrome hỏi một lần rồi mới bấm", x);
  x = await go("501", CLICK, "auto", { on: (e) => (e.t === "ask" ? { ok: false } : null) });
  ok(x.asks.length === 1 && !x.web.includes("click"), "từ chối: không bấm", x);
  x = await go("502", READ, "auto");
  ok(!x.asks.length && x.web.includes("read"), "chỉ đọc: không hỏi", x);
  x = await go("503", CLICK, "full");
  ok(!x.asks.length && x.web.includes("click"), "web Toàn quyền: không hỏi lại", x);
  x = await go("504", CLICK, "full", { ...app, body: FREE });
  ok(x.asks.length === 1, "app Mac tự khai Toàn quyền mà máy chưa bật: vẫn hỏi", x);
  mac({ full: true });
  x = await go("505", CLICK, "ask", { ...app, body: FREE });
  ok(!x.asks.length && x.web.includes("click"), "máy Mac đã bật Toàn quyền: không hỏi", x);
  mac();
  for (const [sid, command, n] of [["507", "curl -s https://vi-du.test/", 1], ["508", "curl -s localhost:3000", 0]]) {
    const body = { ...FREE, perm: { mode: "auto", allow: [] } };
    await L.turn({ sid, text: tool("bash", { command, description: "tải" }), body, ...app });
    live.calls.length = 0;
    await L.turn({ sid, text: tool("mac_notes", { op: "list" }), body, ...app });
    const r = await L.turn({ sid, text: CLICK, body, on: yes, ...app });
    ok(r.of("ask").length === n && !!live.calls[0]?.taint === !!n,
      `${command}: ${n ? "Chrome hỏi lại, máy Mac biết là đã đọc nội dung ngoài" : "không tính là nội dung ngoài"}`,
      [r.of("ask"), live.calls]);
  }
  mac({ full: true });
  const C = L.m["server/connectors"];
  const probe = new C.ConnectorSession(uid, { pol: L.m["shared/catalog"].FULL_CONN });
  const fq = (n) => probe.tools.find((k) => k.fq.endsWith(n)).fq;
  for (const n of ["send_note", "delete_note"]) {
    x = await go("506", tool(fq(n), { to: "a@b.test", id: "1" }), "full");
    ok(x.asks.length === 1, `Toàn quyền vẫn hỏi: ${n}`, x);
  }
}
end();
