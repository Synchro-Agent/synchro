// iPhone sống trong Synchro Desktop, đầu tới cuối: app thật, máy giả lập thật, Xcode thật dựng dự án mẫu. Trang,
// máy chủ và người gửi lời gọi công cụ là bản giả trên 127.0.0.1, ký phong bì đúng như máy chủ thật. Lần lượt cho
// đoạn chat thường và phiên Levitate: khung tự hiện một lần, model chạm theo nhãn, gõ, xem màn hình; người dùng
// giành máy rồi trả lại; đóng khung thì khung không bật lại trong lượt; Dừng thì thôi ngay.
// Chạy: SIM=<udid máy giả lập của riêng bài thử> node --test test/e2e/simulator.e2e.mjs (cần đã dựng app và
// native/sim). Thiếu SIM thì bỏ qua. SHOTS=<thư mục> thì lưu ảnh.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { WebSocketServer } from "ws";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SIM = process.env.SIM || "";
const SHOTS = process.env.SHOTS || "";
const skip = SIM ? false : "cần SIM (mã máy giả lập của bài thử)";
const CHATS = [["đoạn chat thường", "42"], ["phiên Levitate", "code-1733300000077"]];

const PAGE = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Synchro</title>
<style>body{margin:0;font:14px system-ui;background:#EDEDED}</style></head><body></body></html>`;
const KEY = crypto.randomBytes(24).toString("base64url");
// Cùng cách ký với shared/desktop/canon.ts: JSON khóa xếp thứ tự, bỏ khóa không có giá trị.
const canonical = (v) => (Array.isArray(v) ? `[${v.map(canonical).join(",")}]` : v && typeof v === "object"
  ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}` : JSON.stringify(v));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, what, ms = 30_000) {
  for (const end = Date.now() + ms; ; await sleep(100)) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`Hết giờ chờ: ${what}`);
  }
}

let app;
let server;
let sock = null;
let web;
let origin = "";
let device = "";
let proj = "";
let ud = "";
const waiting = new Map();
const said = [];

/** Một lời gọi công cụ như máy chủ gửi xuống. */
function call(conv, turn, tool, input = {}) {
  const now = Date.now();
  const e = { v: 1, id: crypto.randomUUID(), uid: "u1", device, conv, turn, origin: "desktop", tool, input,
    taint: false, iat: now, exp: now + 60_000 };
  const mac = crypto.createHmac("sha256", KEY).update(canonical(e)).digest("base64url");
  const done = new Promise((r) => waiting.set(e.id, r));
  sock.send(JSON.stringify({ t: "call", env: { ...e, mac } }));
  return { done, stop: () => sock.send(JSON.stringify({ t: "cancel", id: e.id })) };
}
/** Tên các công cụ máy khai cho lượt này, như máy chủ hỏi đầu mỗi lượt. */
async function offered(conv) {
  const id = crypto.randomUUID();
  const got = new Promise((r) => waiting.set(id, r));
  sock.send(JSON.stringify({ t: "manifest", id, conv, origin: "desktop" }));
  return (await got).tools.map((q) => q.name);
}
const ran = async (c) => {
  const r = await c.done;
  assert.ok(r.ok && !r.isError, JSON.stringify({ ...r, images: r.images?.length }).slice(0, 1500));
  return r;
};

const local = (p) => app.windows().find((w) => w.url().startsWith(`app://local/${p}`));
const panel = () => local("panels/simulator/");
/** Khung máy có đang hiện trong cửa sổ không. */
const shown = () => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().some((w) =>
  w.contentView.children.some((v) => v.getVisible() && v.getBounds().width > 0
    && v.webContents?.getURL().startsWith("app://local/panels/simulator/"))));

/** Số tiến trình xcodebuild đang dựng dự án của bài thử. */
const building = () => execFileSync("/bin/ps", ["-Axww", "-o", "command"]).toString().split("\n")
  .filter((l) => /xcodebuild\b/.test(l) && l.includes(proj) && l.includes("-resultBundlePath")).length;
/** Người dùng bấm nút đóng trên khay khung. */
const shut = () => local("dock/").getByRole("button", { name: /^(Đóng|Đóng khung)$/ }).click();

let shotN = 0;
async function shot(name) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const p = await app.evaluate(async ({ webContents }) => {
    const w = webContents.getAllWebContents().find((x) => x.getURL().startsWith("app://local/panels/simulator/"));
    return w ? (await w.capturePage()).toPNG().toString("base64") : "";
  });
  if (p) writeFileSync(join(SHOTS, `${String(++shotN).padStart(2, "0")}-${name}.png`), Buffer.from(p, "base64"));
}
const line = async () => (await panel()?.locator(".dv-line").innerText().catch(() => "")) ?? "";
const took = {};
const clock = (name, t0) => { (took[name] ??= []).push(Date.now() - t0); };

before(async () => {
  if (skip) return;
  proj = realpathSync(mkdtempSync(join(tmpdir(), "sim-e2e-")));
  cpSync(join(ROOT, "test/xcode/fixtures/sample-Mau"), proj, { recursive: true });
  server = createServer((req, res) => {
    if (process.env.LOUD) console.log(req.method, req.url);
    const json = (o) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(o));
    };
    if (req.url === "/api/auth/me") return json({ user: { id: "u1", email: "sim@synchro.test" } });
    if (req.url === "/api/desktop/pair") {
      device = `dk_${crypto.randomUUID()}`;
      return json({ deviceId: device, uid: "u1", name: "Mac" });
    }
    if (req.url === "/api/desktop/connect") {
      return json({ url: `${origin.replace("http", "ws")}/relay`, callKey: KEY, iat: Date.now(),
        user: { id: "u1", email: "sim@synchro.test" } });
    }
    if (req.url?.startsWith("/api/")) return json({});
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return res.end(PAGE);
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  origin = `http://127.0.0.1:${server.address().port}`;
  new WebSocketServer({ server, path: "/relay" }).on("connection", (ws) => {
    sock = ws;
    ws.on("message", (b) => {
      const m = JSON.parse(String(b));
      if (m.t === "ev") said.push(m.ev.text ?? m.ev.t);
      if (m.t !== "res" && m.t !== "mres") return;
      waiting.get(m.id)?.(m.r ?? m.m);
      waiting.delete(m.id);
    });
  });
  ud = mkdtempSync(join(tmpdir(), "synchro-e2e-ud-"));
  writeFileSync(join(ud, "prefs.json"), JSON.stringify({ lang: "vi" }));
  mkdirSync(join(ud, "mcpcu"), { recursive: true });
  writeFileSync(join(ud, "mcpcu", "perms.json"), JSON.stringify({ asked: ["screen", "ax"] }));
  // Kho khóa giả của Chromium: bài thử không chạm Keychain của người dùng.
  app = await _electron.launch({ args: [ROOT, `--user-data-dir=${ud}`, "--use-mock-keychain"],
    env: { ...process.env, SYNCHRO_URL: origin } });
  app.process().stderr?.on("data", (d) => { if (process.env.LOUD) process.stderr.write(d); });
  // Máy bận thì cửa sổ mở sau lúc này: ẩn lại mỗi khi có trang mới, để không cản người đang dùng máy.
  await app.evaluate(({ app: a, BaseWindow, dialog }, dir) => {
    const hide = () => {
      for (const w of BaseWindow.getAllWindows()) {
        w.setOpacity(0);
        w.setIgnoreMouseEvents(true);
        w.setFocusable(false);
      }
    };
    hide();
    a.on("web-contents-created", () => setTimeout(hide, 0));
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
  }, proj);
  web = await waitFor(() => app.windows().find((w) => w.url().startsWith(origin)), "view web", 60_000);
  let phase = "";
  await waitFor(async () => {
    phase = await web.evaluate(async () => (await window.synchroDesktop?.status())?.phase ?? "").catch(() => "");
    // Máy đang khóa thì app tự tạm dừng đúng như thiết kế: báo mở khóa để chạy tiếp bài thử.
    if (phase === "locked") await app.evaluate(({ powerMonitor }) => powerMonitor.emit("unlock-screen"));
    return phase === "online";
  }, "máy đã nối", 40_000).catch((e) => { throw new Error(`${e.message} (đang là "${phase}")`); });
});
after(async () => {
  if (Object.keys(took).length) console.log("[đo, mili giây]", JSON.stringify(took));
  await app?.close();
  server?.closeAllConnections();
  server?.close();
  if (!proj) return;
  // Sản phẩm dựng của dự án thử nằm trong bộ nhớ tạm của app, theo mã băm của đường dẫn (service.ts): dọn đúng nó.
  const built = crypto.createHash("sha256").update(join(proj, "Mau.xcodeproj")).digest("hex").slice(0, 16);
  rmSync(join(homedir(), "Library/Caches/nz.net.synchro.desktop/xcode", built), { recursive: true, force: true });
  for (const d of [proj, ud]) if (d) rmSync(d, { recursive: true, force: true, maxRetries: 5 });
});

for (const [name, chat] of CHATS) {
  test(`${name}: một chiếc iPhone cho cả model và người dùng`, { skip }, async () => {
    await web.evaluate(async (c) => {
      window.synchroDesktop.setView({ chat: c, lang: "vi", theme: "light" });
      await window.synchroDesktop.addFolder(c);
    }, chat);
    if (await shown()) await shut();
    await waitFor(async () => !(await shown()), "khung đang đóng");

    await waitFor(async () => {
      const names = await offered(chat);
      return names.includes("xcode_run") && names.includes("sim_tap");
    }, "máy khai công cụ Xcode và máy giả lập", 60_000);

    // Lượt 1: chạy app. Khung tự hiện ngay từ lúc dựng.
    const t0 = Date.now();
    const go = call(chat, `${chat}-1`, "xcode_run", { destination: SIM, why: "Thử app" });
    let early = null;
    void go.done.then((r) => { early = r; });
    await waitFor(async () => (await shown()) || early, "khung tự hiện", 90_000);
    assert.ok(await shown(), `chưa thấy khung: ${JSON.stringify(early)?.slice(0, 1500)}`);
    clock("khung hiện", t0);
    const first = await ran(go);
    clock("app chạy", t0);
    assert.match(first.content, /sim_screenshot/);
    const p = panel();
    assert.equal(await p.getByRole("tab", { selected: true }).innerText(), "Thiết bị");
    await p.locator(".dv-stage.lit").waitFor({ timeout: 60_000 });
    clock("có hình sống", t0);
    // Ghi lại mọi chấm và câu ngắn đã hiện, kể cả thứ chỉ hiện nửa giây.
    await p.evaluate(() => {
      window.__dots = [];
      window.__lines = [];
      new MutationObserver(() => {
        const l = document.querySelector(".dv-line")?.textContent;
        if (l && l !== window.__lines.at(-1)) window.__lines.push(l);
        const d = document.querySelector(".dv-dots i.on.model");
        const on = window.__dots.at(-1);
        if (d && (!on || on.end)) window.__dots.push({ at: Date.now(), x: d.style.left, y: d.style.top });
        else if (!d && on && !on.end) on.end = Date.now();
      }).observe(document.querySelector(".dv"), { subtree: true, childList: true, attributes: true,
        characterData: true });
    });

    const see = await ran(call(chat, `${chat}-1`, "sim_screenshot", { elements: true }));
    assert.ok(see.images?.length === 1 && /"Tăng"/.test(see.content) && /Số đếm: 0/.test(see.content), see.content);
    const t1 = Date.now();
    const tap = await ran(call(chat, `${chat}-1`, "sim_tap", { label: "Tăng" }));
    clock("chạm và ảnh", t1);
    assert.match(tap.content, /Đã chạm "Tăng"/);
    await shot(`${chat.slice(0, 4)}-cham`);
    const x = await ran(call(chat, `${chat}-1`, "sim_screenshot", { elements: true }));
    assert.match(x.content, /Số đếm: 1/, "app thật nhận cú chạm");
    await ran(call(chat, `${chat}-1`, "sim_tap", { label: "Tên" }));
    const typed = await ran(call(chat, `${chat}-1`, "sim_type", { text: "Xin chào" }));
    assert.match(typed.content, /Xin chào/);
    await shot(`${chat.slice(0, 4)}-go`);
    const saw = await p.evaluate(() => ({ dots: window.__dots, lines: window.__lines }));
    assert.ok(saw.dots.length >= 2 && saw.dots.every((d) => !d.end || d.end - d.at >= 300), JSON.stringify(saw.dots));
    (took["chấm ở lại"] ??= []).push(...saw.dots.filter((d) => d.end).map((d) => d.end - d.at));
    for (const want of ["Synchro: Chạm Tăng", 'Synchro: Gõ "Xin chào"'])
      assert.ok(saw.lines.includes(want), saw.lines.join(" | "));

    // Người dùng chạm vào máy: model đứng chờ, trả máy rồi thì xem lại chứ không chạm theo chỗ cũ.
    const g = await p.locator(".dv-holder").boundingBox();
    await p.mouse.click(g.x + g.width / 2, g.y + g.height * 0.2);
    const held = call(chat, `${chat}-1`, "sim_tap", { label: "Tăng" });
    const back = p.getByRole("button", { name: "Trả lại cho Synchro" });
    await back.waitFor();
    await waitFor(async () => /đang chờ bạn/.test(await line()), "nói rõ model đang chờ");
    await shot(`${chat.slice(0, 4)}-gianh-may`);
    await back.click();
    const late = await ran(held);
    assert.ok(/CHƯA làm/.test(late.content) && late.images?.length === 1, late.content);
    const y = await ran(call(chat, `${chat}-1`, "sim_screenshot", { elements: true }));
    assert.match(y.content, /Số đếm: 1/, "chưa chạm thêm lần nào");

    // Đóng khung giữa lượt: cùng lượt không bật lại, lượt sau thì có.
    await shut();
    await waitFor(async () => !(await shown()), "khung đóng");
    await ran(call(chat, `${chat}-1`, "sim_tap", { label: "Tăng" }));
    await sleep(500);
    assert.equal(await shown(), false, "người dùng đã đóng khung thì để yên");
    await ran(call(chat, `${chat}-2`, "sim_tap", { label: "Tăng" }));
    assert.equal(await shown(), true, "lượt mới thì hiện lại");

    // Dừng giữa một cú vuốt dài: lời gọi trả về ngay, máy dùng tiếp được.
    await panel().locator(".dv-stage.lit").waitFor({ timeout: 60_000 });
    const long = call(chat, `${chat}-2`, "sim_swipe", { x1: 200, y1: 700, x2: 200, y2: 300, ms: 8000 });
    await waitFor(async () => /Vuốt/.test(await line()), "đang vuốt");
    const t2 = Date.now();
    long.stop();
    const cut = await long.done;
    clock("Dừng cú vuốt", t2);
    assert.ok(!cut.ok || cut.isError, "bước bị dừng không báo là xong");
    assert.ok(Date.now() - t2 < 1500, `${Date.now() - t2} ms`);
    await waitFor(async () => !/Vuốt/.test(await line()), "hết câu đang vuốt", 2000);
    await ran(call(chat, `${chat}-2`, "sim_tap", { label: "Tăng" }));

    // Dừng giữa lúc dựng: không còn gì chạy tiếp. Nhật ký app là nội dung lạ nên lần dựng này hỏi trước.
    const build = call(chat, `${chat}-3`, "xcode_build", { destination: SIM, clean: true });
    const ok = await waitFor(async () => {
      const b = local("approval/")?.getByRole("button", { name: "Chỉ lần này" });
      return b && (await b.count()) ? b.first() : null;
    }, "thẻ duyệt", 20_000);
    // Thẻ duyệt không nhận cú bấm ngay lúc vừa hiện.
    await sleep(900);
    await ok.click();
    await waitFor(() => building() > 0, "xcodebuild đang chạy", 30_000);
    await waitFor(async () => /Đang dựng/.test(await line()), "đang dựng");
    await sleep(1000);
    assert.ok(building() > 0, "dừng đúng lúc đang dựng dở");
    const t3 = Date.now();
    build.stop();
    await build.done;
    clock("Dừng lần dựng", t3);
    await waitFor(async () => !/Đang dựng/.test(await line()), "khung thôi báo đang dựng", 10_000);
    await waitFor(() => building() === 0, "xcodebuild tắt hẳn", 10_000);
    clock("dựng tắt hẳn", t3);
    const info = await ran(call(chat, `${chat}-3`, "xcode_info"));
    assert.match(info.content, /đã dừng/);
  });
}
