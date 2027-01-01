// Kiểm thử app thật (Playwright _electron): mở Synchro Desktop với một máy chủ Synchro giả trên 127.0.0.1, kiểm cửa sổ,
// vùng web và vùng cục bộ, kênh IPC bị từ chối đúng chỗ, liên kết sâu, nhập nhanh, ngoại tuyến. Chạy: npm run test:app
// (cần đã dựng: npm run build). SHOTS=<thư mục> thì lưu ảnh chụp cả cửa sổ ở các trạng thái.
import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SHOTS = process.env.SHOTS || "";

// Trang Synchro giả: ghi lại API desktop thấy được và nội dung nhập nhanh gửi vào.
const PAGE = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Synchro</title>
<style>body{margin:0;font:14px system-ui;background:#EDEDED;color:#111111}main{padding:24px}
.composer{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);width:min(720px,90%);height:96px;
border-radius:24px;
background:#F7F7F7;border:1px solid #E3E3E3}</style></head>
<body><main><h1>Synchro giả</h1><p id="api"></p></main><div class="composer"></div>
<script>
window.__composed = [];
const d = window.synchroDesktop;
document.getElementById("api").textContent = d ? "desktop api " + d.api : "web";
if (d) { d.onCompose((c) => window.__composed.push({ text: c.text, files: c.files.length,
  send: c.send, folder: c.folder ? c.folder.id : null, chat: c.chat ?? null }));
  d.setView({ chat: "42", lang: "vi", theme: "light" }); }
</script></body></html>`;

let server;
let port = 0;
let up = true;
let app;

function listen() {
  return new Promise((ok) => {
    server = createServer((req, res) => {
      if (!up) {
        req.socket.destroy();
        return;
      }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(PAGE);
    });
    server.listen(port, "127.0.0.1", () => {
      port = server.address().port;
      ok();
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, what, ms = 10_000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`Hết giờ chờ: ${what}`);
    await sleep(150);
  }
}

const pageOf = (pred) => app.windows().find((w) => pred(w.url()));

/** Ảnh cả cửa sổ chính: ghép ảnh từng view theo đúng vị trí (BaseWindow không có capturePage chung). */
async function shot(name) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const parts = await app.evaluate(async ({ BaseWindow }) => {
    const win = globalThis.__mainWin();
    if (!win) return null;
    const [w, h] = win.getContentSize();
    const out = [];
    for (const v of win.contentView.children) {
      const b = v.getBounds();
      if (!v.getVisible() || !b.width || !b.height || !v.webContents) continue;
      const img = await v.webContents.capturePage();
      out.push({ b, png: img.toPNG().toString("base64") });
    }
    return { w, h, out };
  });
  if (!parts) return;
  const sharp = createRequire(join(ROOT, "..", "package.json"))("sharp");
  const comps = [];
  for (const p of parts.out) {
    const buf = await sharp(Buffer.from(p.png, "base64")).resize(p.b.width, p.b.height).png().toBuffer();
    comps.push({ input: buf, left: p.b.x, top: p.b.y });
  }
  const bg = { r: 238, g: 236, b: 229, alpha: 1 };
  await sharp({ create: { width: parts.w, height: parts.h, channels: 4, background: bg } }).composite(comps).png()
    .toFile(join(SHOTS, `${name}.png`));
}

before(async () => {
  await listen();
  const ud = mkdtempSync(join(tmpdir(), "synchro-e2e-"));
  writeFileSync(join(ud, "marker"), "");
  app = await _electron.launch({
    args: [ROOT, `--user-data-dir=${ud}`],
    env: { ...process.env, SYNCHRO_URL: `http://127.0.0.1:${port}` },
  });
  // Người chủ máy đang dùng màn hình: cửa sổ thử trong suốt và không nhận chuột thật (Playwright vẫn bấm được).
  await app.evaluate(({ BaseWindow }) => {
    // Cửa sổ chính là cửa sổ có khay khung (không còn view thanh tiêu đề để nhận ra theo số view).
    globalThis.__mainWin = () => BaseWindow.getAllWindows()
      .find((w) => w.contentView.children.some((v) => v.webContents?.getURL().startsWith("app://local/dock/")));
    for (const w of BaseWindow.getAllWindows()) {
      w.setOpacity(0);
      w.setIgnoreMouseEvents(true);
    }
  });
});

after(async () => {
  await app?.close();
  server?.close();
});

// Hình học hàng trên cùng (shared/desktop/toprow.ts): hàng cao 52px, đèn giao thông 14px cách nhau 23px, lề trái 16px.
const TOP_ROW = 52;
const LIGHT = 14;
const LIGHT_PITCH = 23;
const INSET = 16;

test("cửa sổ tràn viền: không thanh tiêu đề, view web từ mép trên, đèn giao thông giữa hàng trên cùng", async () => {
  const web = await waitFor(() => pageOf((u) => u.startsWith(`http://127.0.0.1:${port}`)), "view web");
  await web.waitForLoadState("domcontentloaded");
  const welcome = await waitFor(() => pageOf((u) => u.startsWith("app://local/welcome/")), "màn hình chào");
  await welcome.waitForSelector(".wl-act button");
  const r = await app.evaluate(({ BaseWindow }) => {
    const win = globalThis.__mainWin();
    return {
      views: win.contentView.children.map((v) => ({ url: v.webContents.getURL(), b: v.getBounds() })),
      size: win.getContentSize(),
      lights: win.getWindowButtonPosition(),
    };
  });
  const web0 = r.views.find((x) => x.url.startsWith("http://127.0.0.1"));
  assert.deepEqual(web0.b, { x: 0, y: 0, width: r.size[0], height: r.size[1] });
  for (const v of r.views) assert.ok(v.b.y === 0 || v.b.height === 0 || v.url.includes("/approval"), v.url);
  // Tâm đèn trùng tâm hàng; tâm cả nhóm trùng tâm cột thanh điều hướng 92px của trang.
  assert.equal(r.lights.y + LIGHT / 2, TOP_ROW / 2);
  assert.equal(r.lights.x, INSET);
  assert.equal(r.lights.x + (LIGHT + 2 * LIGHT_PITCH) / 2, 92 / 2);
  // Màn hình chào có dải kéo riêng cao đúng một hàng; nội dung bắt đầu dưới dải (không nằm dưới đèn).
  const wl = await welcome.evaluate(() => {
    const strip = document.querySelector(".k-drag");
    const b = strip.getBoundingClientRect();
    return { h: b.height, top: b.top, app: document.querySelector("#app").getBoundingClientRect().top };
  });
  assert.equal(wl.top, 0);
  assert.equal(wl.h, TOP_ROW);
  assert.ok(wl.app >= TOP_ROW, `nội dung màn hình chào bắt đầu ở ${wl.app}`);
  await shot("01-welcome-vi-light");
});

test("trang web chỉ thấy window.synchroDesktop, không có Node, không tải được trang cục bộ", async () => {
  const web = pageOf((u) => u.startsWith(`http://127.0.0.1:${port}`));
  const r = await web.evaluate(async () => {
    const d = window.synchroDesktop;
    let localFetch = "ok";
    try {
      await fetch("app://local/welcome/index.html");
    } catch {
      localFetch = "blocked";
    }
    return {
      api: d?.api,
      keys: d ? Object.keys(d).sort() : [],
      mark: document.documentElement.dataset.desktop,
      require: typeof window.require,
      process: typeof window.process,
      local: typeof window.synchroLocal,
      status: d ? await d.status() : null,
      localFetch,
    };
  });
  assert.equal(r.api, 1);
  assert.equal(r.mark, "1");
  assert.equal(r.require, "undefined");
  assert.equal(r.process, "undefined");
  assert.equal(r.local, "undefined");
  assert.equal(r.localFetch, "blocked");
  assert.equal(r.status.phase, "signed-out");
  for (const forbidden of ["readFile", "write", "approve", "resume", "invoke",
    "send"]) assert.ok(!r.keys.includes(forbidden), forbidden);
});

test("view cục bộ chỉ gọi được kênh của chính nó", async () => {
  const tb = pageOf((u) => u.startsWith("app://local/welcome/"));
  const res = await tb.evaluate(async () => {
    const L = window.synchroLocal;
    const tryIt = (c, p) => L.invoke(c, p).then(() => "ok", (e) => String(e.message || e));
    return {
      state: await tryIt("shell:state"),
      retry: await tryIt("shell:retry"),
      quit: await tryIt("shell:quit"),
      quickSend: await tryIt("shell:quick.send", { text: "x", files: [], folder: null, send: true }),
      approval: await tryIt("shell:approval.size", { height: 10 }),
      bogus: await tryIt("không hợp lệ"),
    };
  });
  assert.equal(res.state, "ok");
  for (const k of ["retry", "quit", "quickSend", "approval"]) assert.match(res[k], /Không được phép/, k);
  assert.match(res.bogus, /Kênh không hợp lệ/);
});

test("bỏ qua màn hình chào: lớp phủ đóng, nhớ cho lần sau", async () => {
  const welcome = pageOf((u) => u.startsWith("app://local/welcome/"));
  await welcome.locator(".wl-act button").last().click();
  await waitFor(() => !pageOf((u) => u.startsWith("app://local/welcome/")), "đóng màn hình chào");
  const done = await app.evaluate(({ app: a }) => a.getPath("userData"));
  assert.equal(JSON.parse(readFileSync(join(done, "prefs.json"), "utf8")).welcomeDone, true);
  await shot("02-web-vi-light");
});

test("liên kết sâu synchro://new: chữ điền sẵn có dải báo nguồn, Enter lần hai mới gửi", async () => {
  await app.evaluate(({ app: a }, url) => a.emit("open-url", { preventDefault() {} }, url),
    "synchro://new?text=Xin%20ch%C3%A0o");
  const q = await waitFor(() => pageOf((u) => u.startsWith("app://local/quickentry/")), "cửa sổ nhập nhanh");
  await q.waitForSelector(".qe-input");
  await waitFor(() => q.evaluate(() => document.querySelector(".qe-input").value === "Xin chào"), "chữ điền sẵn");
  const note = q.locator(".qe-link");
  await note.waitFor();
  assert.match(await note.innerText(), /Nội dung từ một liên kết/);
  if (SHOTS) await q.screenshot({ path: join(SHOTS, "03-quickentry.png") });
  const web = pageOf((u) => u.startsWith(`http://127.0.0.1:${port}`));
  await q.press(".qe-input", "Enter");
  await waitFor(async () => /lần nữa/.test(await note.innerText()), "nhắc nhấn Enter lần nữa");
  await sleep(300);
  assert.equal(await web.evaluate(() => window.__composed.length), 0, "một lần Enter chưa gửi chữ từ liên kết");
  if (SHOTS) await q.screenshot({ path: join(SHOTS, "03b-quickentry-armed.png") });
  await q.press(".qe-input", "Enter");
  const got = await waitFor(() => web.evaluate(() => window.__composed[0]), "nội dung gửi tới web");
  assert.equal(got.text, "Xin chào");
  assert.equal(got.files, 0);
  assert.equal(got.send, true);
  assert.equal(got.folder, null);
  assert.match(got.chat, /^new:q/, "luôn kèm khóa nháp để tiến trình chính dọn quyền thừa");
  assert.equal(await note.isVisible(), false, "gửi xong thì hết dải báo");
  const visible = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .filter((w) => w.webContents.getURL().includes("/quickentry/"))
      .map((w) => w.isVisible()));
  assert.deepEqual(visible, [false]);
});

test("nhập nhanh: chọn A, bỏ A (gỡ quyền), chọn B, gửi: chỉ B đi cùng nội dung", async () => {
  // Hộp chọn gốc không bấm được trong bài thử: thay kênh chọn thư mục bằng bản giả trả chip, ghi lại lời gỡ quyền.
  await app.evaluate(({ ipcMain }) => {
    const fx = { n: 0, unfolder: [] };
    globalThis.__qe = fx;
    ipcMain.removeHandler("shell:quick.folder");
    ipcMain.handle("shell:quick.folder", (_e, p) => {
      fx.n += 1;
      return { id: `g${fx.n}`, name: `Thư mục ${fx.n}`, path: `/Users/demo/T${fx.n}`, mode: "rw", chat: p.chat };
    });
    ipcMain.removeHandler("shell:quick.unfolder");
    ipcMain.handle("shell:quick.unfolder", (_e, p) => {
      fx.unfolder.push(p);
    });
  });
  await app.evaluate(({ app: a }) => a.emit("open-url", { preventDefault() {} }, "synchro://new"));
  const q = await waitFor(() => pageOf((u) => u.startsWith("app://local/quickentry/")), "cửa sổ nhập nhanh");
  await q.locator(".qe-chip", { hasText: "Thêm thư mục" }).click();
  await q.locator(".qe-chip.on", { hasText: "Thư mục 1" }).waitFor();
  await q.locator(".qe-chip.on", { hasText: "Thư mục 1" }).locator("button").click();
  await waitFor(() => app.evaluate(() => globalThis.__qe.unfolder.length === 1), "gỡ quyền thư mục 1");
  await q.locator(".qe-chip", { hasText: "Thêm thư mục" }).click();
  await q.locator(".qe-chip.on", { hasText: "Thư mục 2" }).waitFor();
  await q.fill(".qe-input", "Liệt kê tệp");
  await q.press(".qe-input", "Enter");
  const web = pageOf((u) => u.startsWith(`http://127.0.0.1:${port}`));
  const got = await waitFor(() => web.evaluate(() => window.__composed[1]), "nội dung thứ hai tới web");
  const [un] = await app.evaluate(() => globalThis.__qe.unfolder);
  assert.equal(un.id, "g1");
  assert.equal(got.folder, "g2", "chỉ thư mục còn trên chip đi cùng");
  assert.equal(got.chat, un.chat, "cùng khóa nháp: tiến trình chính gỡ mọi quyền khác dưới khóa này");
});

test("đổi khóa đoạn chat: trang web chỉ chuyển được khung soạn nháp sang id thật", async () => {
  const web = pageOf((u) => u.startsWith(`http://127.0.0.1:${port}`));
  const r = await web.evaluate(async () => {
    const d = window.synchroDesktop;
    const tryIt = (a, b) => d.rebindChat(a, b).then(() => "ok", (e) => String(e.message || e));
    return {
      realToReal: await tryIt("17", "42"),
      draftToDraft: await tryIt("new:abc", "new:def"),
      draftToReal: await tryIt("new:abc", "43"),
    };
  });
  assert.match(r.realToReal, /khung soạn nháp/);
  assert.match(r.draftToDraft, /không hợp lệ/);
  assert.equal(r.draftToReal, "ok");
});

test("synchro://settings mở Cài đặt của trang Synchro (không cửa sổ riêng), không mở được đăng nhập", async () => {
  const web = pageOf((u) => u.startsWith(`http://127.0.0.1:${port}`));
  const windows = () => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length);
  const before = await windows();
  await web.evaluate(() => window.open("synchro://signin?h=a&code=b"));
  await web.evaluate(() => window.open("synchro://settings/general"));
  await waitFor(async () => (await web.evaluate(() => location.hash)) === "#s=This%20Mac", "mục This Mac của trang");
  await web.evaluate(() => window.open("synchro://settings/extensions"));
  await waitFor(async () => (await web.evaluate(() => location.hash)) === "#v=connectors", "trang Connectors");
  assert.equal(await windows(), before, "không mở thêm cửa sổ nào");
  assert.equal(pageOf((u) => u.startsWith("app://local/settings/")), undefined, "không còn trang cài đặt cục bộ");
  const shellPages = await app.evaluate(({ webContents }) =>
    webContents.getAllWebContents().map((w) => w.getURL()).filter((u) => u.includes("/onboarding/")));
  assert.deepEqual(shellPages, [], "không có trang hướng dẫn cấp quyền");
});

test("trang web đổi giao diện tối và tiếng Anh: các view cục bộ và menu gốc đổi theo", async () => {
  const web = pageOf((u) => u.startsWith(`http://127.0.0.1:${port}`));
  const setView = (v) => web.evaluate((x) => window.synchroDesktop.setView(x), v);
  await setView({ chat: "7", lang: "en", theme: "dark" });
  // Khay khung là view cục bộ luôn có (ẩn khi không mở khung): đổi giao diện, ngôn ngữ theo trang.
  const tb = pageOf((u) => u.startsWith("app://local/dock/"));
  await waitFor(() => tb.evaluate(() => document.documentElement.dataset.theme === "dark"
    && document.documentElement.lang === "en"), "tối + EN");
  const menu = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.map((i) => i.label));
  assert.ok(menu.includes("Edit") && menu.includes("Window"), menu.join(","));
  await shot("04-web-en-dark");
  await setView({ chat: "7", lang: "vi", theme: "light" });
  await waitFor(() => tb.evaluate(() => document.documentElement.dataset.theme === "light"
    && document.documentElement.lang === "vi"), "sáng + VI");
});

test("trang biết khung nào có, khung nào mở, toàn màn hình; chỉ xin mở / đóng được khung đã đăng ký", async () => {
  const web = pageOf((u) => u.startsWith(`http://127.0.0.1:${port}`));
  const shell = () => web.evaluate(async () => (await window.synchroDesktop.status()).shell);
  const dockShown = () => app.evaluate(({ BaseWindow }) => {
    const win = globalThis.__mainWin();
    const v = win.contentView.children.find((x) => x.webContents.getURL().startsWith("app://local/dock/"));
    return v.getVisible() && v.getBounds().width > 0;
  });
  const s0 = await shell();
  assert.ok(s0.panels.includes("terminal") && s0.panels.includes("files"), s0.panels.join(","));
  assert.equal(s0.panel, null);
  assert.equal(s0.fullscreen, false);
  assert.equal(s0.testServer, true, "máy chủ 127.0.0.1 không phải máy chủ chính thức");
  await web.evaluate(() => window.synchroDesktop.togglePanel("terminal"));
  await waitFor(async () => (await shell()).panel === "terminal", "khung Terminal mở");
  assert.equal(await dockShown(), true);
  await web.evaluate(() => window.synchroDesktop.togglePanel("terminal"));
  await waitFor(async () => (await shell()).panel === null, "bấm lại thì đóng");
  // Người dùng tự mở Terminal ở menu Xem của app: trang không đóng được khung đó (không giấu được việc đang chạy).
  const menuClick = (label) => app.evaluate(({ Menu }, l) => {
    const view = Menu.getApplicationMenu().items.find((i) => i.label === "Xem");
    view.submenu.items.find((i) => i.label === l).click();
  }, label);
  await menuClick("Terminal");
  await waitFor(async () => (await shell()).panel === "terminal", "menu Xem mở Terminal");
  await web.evaluate(() => window.synchroDesktop.togglePanel("terminal"));
  await sleep(400);
  assert.equal((await shell()).panel, "terminal", "trang không đóng khung người dùng tự mở");
  await menuClick("Terminal");
  await waitFor(async () => (await shell()).panel === null, "menu Xem đóng Terminal");
  // id lạ hay khung đang ẩn (Xcode khi đoạn chat không có thư mục dự án): tiến trình chính bỏ qua.
  assert.ok(!s0.panels.includes("simulator") && s0.panels.includes("preview"), s0.panels.join(","));
  await web.evaluate(() => {
    window.synchroDesktop.togglePanel("không-có");
    window.synchroDesktop.openPanel("simulator");
  });
  await sleep(400);
  assert.equal((await shell()).panel, null);
  assert.equal(await dockShown(), false);
  // Toàn màn hình (phát sự kiện như macOS, không thật sự đổi Space trên máy của người đang dùng): trang bỏ khoảng chừa.
  const mark = () => web.evaluate(() => document.documentElement.hasAttribute("data-fullscreen"));
  const emit = (ev) => app.evaluate(({ BaseWindow }, e) => {
    globalThis.__mainWin().emit(e);
  }, ev);
  await emit("enter-full-screen");
  await waitFor(async () => (await shell()).fullscreen && (await mark()), "trang biết đang toàn màn hình");
  await emit("leave-full-screen");
  await waitFor(async () => !(await shell()).fullscreen && !(await mark()), "ra khỏi toàn màn hình");
});

test("máy chủ không trả lời: lớp phủ ngoại tuyến; có lại thì Thử lại đưa về trang", async () => {
  up = false;
  await app.evaluate(({ BaseWindow }) => {
    const win = globalThis.__mainWin();
    const web = win.contentView.children.find((v) => v.webContents.getURL().startsWith("http://127.0.0.1"));
    web.webContents.reload();
  });
  const off = await waitFor(() => pageOf((u) => u.startsWith("app://local/offline/")), "lớp phủ ngoại tuyến");
  await off.waitForSelector(".off button");
  // Trang dự phòng gốc duy nhất: máy chủ, thử lại, đăng nhập (khi chưa đăng nhập), thoát.
  const t = await off.locator(".off").innerText();
  for (const x of ["127.0.0.1", "Thử lại", "Đăng nhập bằng trình duyệt", "Thoát Synchro"]) assert.ok(t.includes(x), x);
  await shot("05-offline-vi-light");
  up = true;
  await off.click(".off button");
  await waitFor(() => !pageOf((u) => u.startsWith("app://local/offline/")), "hết ngoại tuyến");
});
