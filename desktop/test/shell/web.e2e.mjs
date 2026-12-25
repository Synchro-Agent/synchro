// Kiểm thử app thật với trang Synchro thật (máy chủ giả lập npm run dev:mock): ô soạn tin trong Synchro Desktop có
// menu + của máy, hàng thư mục dưới ô soạn tin, lệnh gạch chéo, Plugin trên máy (chỉ khi đã cài), lượt chat gửi kèm
// thiết bị;
// Cài đặt → This Mac (chỉ có trong app), Connectors → Nâng cao → Trên máy này (thu gọn sẵn, mở thẳng từ menu Plugin
// trên máy), dòng "Mở Cài đặt" khi macOS từ chối quyền (lượt thật
// tới máy Mac giả lập tools/mock-desktop.mjs). Phía cầu nối / mcpcu là bản giả nhỏ trong bài thử (thay handler kênh
// desk:* ở tiến trình chính), vì ở đây chỉ kiểm phần của shell và web. Ảnh chụp ở bốn biến thể sáng / tối, VI / EN.
// Chạy: MOCK_URL=http://localhost:3200 node --test test/shell/web.e2e.mjs (cần đã dựng: npm run build). Thiếu MOCK_URL
// thì bỏ qua cả tệp. SHOTS=<thư mục> thì lưu ảnh chụp vùng web ở từng trạng thái.
import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";
import { mockDesktop } from "../../../tools/mock-desktop.mjs";
import { LIGHTS, MEASURE, rowCheck } from "../../../tests/lib/toprow.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BASE = process.env.MOCK_URL || "";
const SHOTS = process.env.SHOTS || "";
const ORIGIN = BASE ? new URL(BASE).origin : "";
const skip = BASE ? false : "cần MOCK_URL (máy chủ giả lập đang chạy)";

let app;
let web;
let session = "";
const posts = [];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, what, ms = 20_000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`Hết giờ chờ: ${what}`);
    await sleep(200);
  }
}

async function shot(name) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await web.screenshot({ path: join(SHOTS, `${name}.png`) });
}

async function signin(email, password) {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ email, password }),
  });
  const c = (r.headers.getSetCookie?.() ?? []).find((x) => x.startsWith("synchro_session="));
  if (!c) throw new Error(`Không đăng nhập được máy chủ giả lập (${r.status})`);
  return c.split(";")[0].split("=")[1];
}

/**
 * Phiên của một thành viên mới, được admin mở mọi model và tính năng. Không dùng chính tài khoản admin: dữ liệu của
 * máy chủ giả lập còn qua các lần chạy, các bộ kiểm khác để lại trên admin gói subscription đã nối (lượt Tự động đi
 * sang gói, không tới máy Mac giả lập) và máy đã ghép nối (mỗi tài khoản tối đa 10 máy).
 */
async function login() {
  const email = `web-e2e-${randomBytes(3).toString("hex")}@synchro.test`;
  const password = "Member-pass-123";
  await fetch(`${BASE}/api/auth/signup`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ email, password, profile: { fullName: "Web E2E", birthDate: "2000-01-01" } }),
  });
  const mine = await signin(email, password);
  const admin = { "content-type": "application/json", origin: ORIGIN,
    cookie: `synchro_session=${await signin("admin@synchro.test", "synchro-mock-123")}` };
  const users = (await (await fetch(`${BASE}/api/admin`, { headers: admin })).json()).users;
  const u = users.find((x) => x.email === email);
  const features = Object.fromEntries(Object.keys(u.perms.features).map((k) => [k, true]));
  const r = await fetch(`${BASE}/api/admin/users/${u.id}`, { method: "PATCH", headers: admin,
    body: JSON.stringify({ action: "set_perms", perms: { models: ["*"], features } }) });
  if (!r.ok) throw new Error(`Không mở được quyền cho thành viên thử (${r.status})`);
  return mine;
}

/** Bản giả của cầu nối và mcpcu: thư mục theo đoạn chat, hai plugin, máy đã kết nối. Ghi lại mọi lời gọi. */
function installFixtures() {
  return app.evaluate(({ ipcMain, webContents }, origin) => {
    const g = { folders: new Map(), calls: [], plugins: [
      { id: "mcp:postgres", name: "Postgres cục bộ", kind: "mcp", on: true, tools: 4 },
      { id: "mcpb:image-tools", name: "Công cụ ảnh", kind: "mcpb", on: false, tools: 3 },
    ] };
    globalThis.__fx = g;
    const toWeb = (chat) => {
      const w = webContents.getAllWebContents().find((x) => x.getURL().startsWith(origin));
      w?.send("desk:onFolders", chat, g.folders.get(chat) ?? []);
    };
    const repl = (ch, fn) => {
      ipcMain.removeHandler(ch);
      ipcMain.handle(ch, (_e, p) => {
        g.calls.push([ch, p]);
        return fn(p);
      });
    };
    repl("desk:status", () => ({ phase: "online", device: { id: "dev-1", name: "MacBook Air" },
      user: { id: "u1", email: "admin@synchro.test" }, pending: 0, server: origin,
      shell: { panels: ["terminal", "files", "computer"], panel: null, fullscreen: false, testServer: true } }));
    repl("desk:addFolder", ({ chat }) => {
      const chip = { id: `g${g.calls.length}`, name: "Báo cáo quý 3", path: "/Users/demo/Documents/Báo cáo quý 3",
        mode: "rw" };
      g.folders.set(chat, [...(g.folders.get(chat) ?? []), chip]);
      toWeb(chat);
      return chip;
    });
    repl("desk:folders", ({ chat }) => g.folders.get(chat) ?? []);
    // Bản quét của thư mục giả: hai tệp, để hàng thư mục có số tệp như máy thật.
    repl("desk:folders.scan", ({ chat }) => (g.folders.get(chat) ?? []).map((c) => ({ ...c, at: Date.now(),
      truncated: false, skipped: 0, entries: [{ p: "tóm tắt.md", s: 1200, m: 1 }, { p: "bảng.csv", s: 640, m: 1 }] })));
    repl("desk:folders.reveal", () => undefined);
    repl("desk:folders.secrets", () => false);
    repl("desk:removeFolder", ({ chat, id }) => {
      g.folders.set(chat, (g.folders.get(chat) ?? []).filter((f) => f.id !== id));
      toWeb(chat);
    });
    repl("desk:rebindChat", ({ from, to }) => {
      g.folders.set(to, [...(g.folders.get(to) ?? []), ...(g.folders.get(from) ?? [])]);
      g.folders.delete(from);
      toWeb(to);
    });
    repl("desk:plugins", () => g.plugins);
    repl("desk:setPlugin", ({ id, on }) => {
      g.plugins = g.plugins.map((p) => (p.id === id ? { ...p, on } : p));
    });
    repl("desk:openPanel", () => null);
    repl("desk:turn", () => ({ device: g.device ?? "dev-1" }));
    // Cài đặt → This Mac.
    g.settings = { ask: false, remote: false, rules: 2, tampered: false, openAtLogin: false, hideDock: false,
      hotkeys: { quick: "Alt+Space", pause: "Alt+Command+P", quickOk: true, pauseOk: true } };
    repl("desk:settings", () => g.settings);
    repl("desk:setSettings", (p) => {
      g.settings = { ...g.settings, ...p };
      if (p.forgetRules) g.settings.rules = 0;
      delete g.settings.forgetRules;
      return g.settings;
    });
    repl("desk:grants", () => [
      { id: "g1", name: "Báo cáo quý 3", path: "/Users/demo/Documents/Báo cáo quý 3", mode: "rw", chat: "17",
        scope: "chat", at: 1 },
      { id: "g2", name: "Ảnh chuyến đi", path: "/Users/demo/Pictures/Ảnh chuyến đi", mode: "ro", chat: "",
        scope: "all", at: 2 },
    ]);
    const now = Date.now();
    repl("desk:activity", () => ({ days: ["2026-11-21", "2026-11-20"], day: "2026-11-21", broken: null, lines: [
      { ts: now - 60_000, chat: "17", tool: "fs_write", cls: "fs-write", target: "Báo cáo quý 3/tóm tắt.md",
        decision: "auto", ok: true, summary: "Đã ghi 2 KB" },
      { ts: now - 120_000, chat: "17", tool: "shell_run", cls: "exec", target: "npm test", decision: "auto", ok: true,
        summary: "TEST-OK" },
      { ts: now - 180_000, chat: "18", tool: "shell_run", cls: "exec-danger", target: "rm -rf ~/Downloads/x",
        decision: "denied", ok: false, summary: "" },
    ] }));
    repl("desk:activity.csv", () => true);
    g.update = { status: "none", version: null, current: "0.1.0", signed: false, error: null, at: now,
      channel: "stable" };
    repl("desk:update", () => g.update);
    repl("desk:update.check", () => g.update);
    repl("desk:update.install", () => null);
    repl("desk:openPrivacy", () => null);
    repl("desk:signIn", () => null);
    // Connectors → Nâng cao → Trên máy này.
    g.mcp = [{ id: "postgres", name: "Postgres cục bộ", kind: "mcp", source: "import", command: "npx -y @x/postgres",
      allChats: true, disabled: false, secrets: ["DATABASE_URL"], status: "ready", tools: ["query", "schema"] }];
    repl("desk:mcp.list", () => g.mcp);
    repl("desk:mcp.takeOffer", () => null);
    repl("desk:mcp.import", () => {
      g.mcp = [...g.mcp, { id: "github", name: "github", kind: "mcp", source: "import", command: "npx -y @x/github",
        allChats: true, disabled: false, secrets: ["GITHUB_TOKEN"], status: "starting", tools: [] }];
      return { added: ["github"], skipped: [] };
    });
    repl("desk:mcp.set", ({ id, ...p }) => {
      g.mcp = g.mcp.map((x) => (x.id === id ? { ...x, ...p } : x));
    });
  }, ORIGIN);
}

const calls = (ch) => app.evaluate((_e, c) => globalThis.__fx.calls.filter((x) => x[0] === c).map((x) => x[1]), ch);

before(async () => {
  if (skip) return;
  const ud = mkdtempSync(join(tmpdir(), "synchro-web-e2e-"));
  writeFileSync(join(ud, "prefs.json"), JSON.stringify({ welcomeDone: true }));
  app = await _electron.launch({ args: [ROOT, `--user-data-dir=${ud}`], env: { ...process.env, SYNCHRO_URL: ORIGIN } });
  // Người chủ máy đang dùng màn hình: cửa sổ thử trong suốt, không nhận chuột thật, cỡ cố định cho ảnh chụp.
  await app.evaluate(({ BaseWindow }) => {
    for (const w of BaseWindow.getAllWindows()) {
      w.setContentSize(1280, 820);
      w.setOpacity(0);
      w.setIgnoreMouseEvents(true);
    }
  });
  // Thay handler sau khi app khởi động xong (view web đã có): cầu nối và mcpcu đăng ký kênh desk:* lúc khởi động, đăng
  // ký trước chúng thì app dừng vì kênh trùng.
  web = await waitFor(() => app.windows().find((w) => w.url().startsWith(ORIGIN)), "view web", 120_000);
  await installFixtures();
  session = await login();
  await app.evaluate(async ({ session: S }, a) => {
    await S.fromPartition("persist:synchro").cookies.set({ url: a.origin, name: "synchro_session", value: a.session });
  }, { origin: ORIGIN, session });
  web.on("request", (r) => {
    if (r.method() === "POST") posts.push(r.postData() ?? "");
  });
  await web.evaluate(() => {
    localStorage.setItem("p:uilang", JSON.stringify("vi"));
    localStorage.setItem("theme", "light");
  });
  await web.reload();
  await web.waitForSelector(".composer textarea", { timeout: 60_000 });
});

after(async () => {
  await app?.close();
});

const plus = () => web.locator(".composer button[aria-label='Thêm'], .composer button[aria-label='Add']").first();

test("trang thật biết đang chạy trong desktop", { skip }, async () => {
  const r = await web.evaluate(() => ({ mark: document.documentElement.dataset.desktop,
    api: window.synchroDesktop?.api, req: typeof window.require }));
  assert.deepEqual(r, { mark: "1", api: 1, req: "undefined" });
});

test("menu +: Thêm tệp hoặc ảnh (⌘U), Thêm thư mục, Lệnh gạch chéo, Plugins thay cho mục tải lên của web", { skip },
  async () => {
    await plus().click();
    const menu = web.locator(".plus-menu");
    await menu.waitFor();
    // Mục của máy là phần tải chậm (chỉ trong app): chờ phần đó có trong menu.
    const text = await waitFor(async () => {
      const t = await menu.innerText();
      return t.includes("Thêm thư mục") && t;
    }, "mục của máy trong menu +");
    const want = ["Thêm tệp hoặc ảnh", "⌘U", "Thêm thư mục", "Chụp ảnh màn hình", "Lệnh gạch chéo", "Plugin trên máy"];
    for (const s of want) {
      assert.ok(text.includes(s), s);
    }
    assert.ok(!text.includes("Tải lên hoặc thêm tệp"), "mục tải lên của web đã được thay");
    await shot("web-01-plus-vi-light");
    await menu.locator(".menu-item", { hasText: "Plugin trên máy" }).first().click();
    const rows = web.locator(".desk-plugin");
    await waitFor(async () => (await rows.count()) === 2, "hai plugin");
    assert.match(await rows.first().innerText(), /Postgres cục bộ[\s\S]*4 công cụ/);
    // Menu con hiện dần: chờ hết hiệu ứng rồi mới chụp.
    await sleep(400);
    await shot("web-02-plugins-vi-light");
    await rows.nth(1).locator("[role=switch]").click();
    await waitFor(async () => (await calls("desk:setPlugin")).length === 1, "bật plugin");
    const [set] = await calls("desk:setPlugin");
    assert.equal(set.id, "mcpb:image-tools");
    assert.equal(set.on, true);
    assert.equal(await rows.nth(1).locator("[role=switch]").getAttribute("aria-checked"), "true");
    // "Quản lý trong Connectors…" mở Cài đặt → Connectors với mục Nâng cao đã trải sẵn và nằm trong khung nhìn.
    await web.locator(".plus-menu .menu-item", { hasText: "Quản lý trong Connectors" }).click();
    const adv = web.locator(".lm-adv");
    await adv.waitFor({ timeout: 30_000 });
    await waitFor(async () => (await adv.locator(".dk-more").getAttribute("aria-expanded")) === "true", "trải sẵn");
    await waitFor(() => adv.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.top < window.innerHeight;
    }), "cuộn tới mục Nâng cao");
    await shot("web-02b-connectors-local-vi-light");
    await web.keyboard.press("Escape");
    await web.mouse.click(5, 300);
  });

test("chưa cài máy chủ MCP cục bộ nào: menu + và lệnh gạch chéo không có mục Plugin trên máy", { skip }, async () => {
  const saved = await app.evaluate(({ webContents }, origin) => {
    const keep = globalThis.__fx.plugins;
    globalThis.__fx.plugins = [];
    webContents.getAllWebContents().find((x) => x.getURL().startsWith(origin))?.send("desk:mcp.changed", null);
    return keep;
  }, ORIGIN);
  try {
    await sleep(300);
    await plus().click();
    const menu = web.locator(".plus-menu");
    const text = await waitFor(async () => {
      const t = await menu.innerText();
      return t.includes("Thêm thư mục") && t;
    }, "mục của máy trong menu +");
    assert.ok(!text.includes("Plugin trên máy"), "không có mục Plugin trên máy");
    await web.keyboard.press("Escape");
    await web.mouse.click(5, 300);
    const ta = web.locator(".composer textarea").first();
    await ta.click();
    await ta.fill("");
    await ta.type("/");
    await web.locator(".slash-menu").waitFor();
    const ids = await web.locator(".slash-menu .sc").allInnerTexts();
    assert.ok(!ids.includes("/plugins"), ids.join(","));
    await ta.fill("");
  } finally {
    await app.evaluate(({ webContents }, a) => {
      globalThis.__fx.plugins = a.saved;
      webContents.getAllWebContents().find((x) => x.getURL().startsWith(a.origin))?.send("desk:mcp.changed", null);
    }, { saved, origin: ORIGIN });
    await sleep(300);
  }
});

// Ngắt kết nối thư mục qua menu của chip (hàng thư mục dưới ô soạn tin).
async function disconnect(chip) {
  await chip.first().click();
  await web.locator(".fbar .fb-menu .menu-item.del").click();
}

test("Thêm thư mục: chip dưới ô soạn tin, rê thấy đường dẫn, ngắt kết nối được", { skip }, async () => {
  await plus().click();
  await web.locator(".plus-menu .menu-item", { hasText: "Thêm thư mục" }).click();
  const chip = web.locator(".fbar .fchip");
  await chip.first().waitFor();
  assert.match(await chip.first().innerText(), /Báo cáo quý 3/);
  assert.equal(await chip.first().getAttribute("title"), "/Users/demo/Documents/Báo cáo quý 3");
  const [add] = await calls("desk:addFolder");
  assert.match(add.chat, /^new:/, "đoạn chat chưa có id: quyền theo khóa nháp");
  await shot("web-03-folder-chip-vi-light");
  await disconnect(chip);
  await waitFor(async () => (await chip.count()) === 0, "gỡ chip");
});

test("gõ / mở danh sách lệnh của máy; /ter + Enter mở khung Terminal", { skip }, async () => {
  const ta = web.locator(".composer textarea").first();
  await ta.click();
  await ta.fill("");
  await ta.type("/");
  const menu = web.locator(".slash-menu");
  await menu.waitFor();
  const ids = await menu.locator(".sc").allInnerTexts();
  const want = ["/moi", "/model", "/skill", "/thu-muc", "/terminal", "/tep", "/man-hinh", "/tam-dung", "/plugins"];
  for (const id of want) assert.ok(ids.includes(id), id);
  await sleep(300);
  await shot("web-04-slash-vi-light");
  await ta.type("ter");
  await waitFor(async () => (await menu.locator(".menu-item").count()) === 1, "lọc còn /terminal");
  await ta.press("Enter");
  await waitFor(async () => (await calls("desk:openPanel")).some((p) => p.id === "terminal"), "mở khung Terminal");
  assert.equal(await ta.inputValue(), "");
});

test("gửi tin đầu: thư mục theo sang đoạn chat mới, lượt chat kèm thiết bị", { skip }, async () => {
  await plus().click();
  await web.locator(".plus-menu .menu-item", { hasText: "Thêm thư mục" }).click();
  await web.locator(".fbar .fchip").first().waitFor();
  const ta = web.locator(".composer textarea").first();
  await ta.fill("Liệt kê các tệp trong thư mục vừa thêm");
  await ta.press("Enter");
  await waitFor(async () => (await calls("desk:rebindChat")).length > 0, "đổi khóa nháp sang id thật");
  const [rb] = await calls("desk:rebindChat");
  assert.match(rb.from, /^new:/);
  assert.match(rb.to, /^\d+$/);
  await waitFor(() => posts.some((p) => p.includes('"desktop":{"device":"dev-1"}')), "thân yêu cầu có desktop");
  await web.locator(".fbar .fchip").first().waitFor();
  await shot("web-05-chat-folder-vi-light");
});

test("tiếng Anh, giao diện tối: menu + và danh sách lệnh dịch đủ", { skip }, async () => {
  await web.evaluate(() => {
    localStorage.setItem("p:uilang", JSON.stringify("en"));
    localStorage.setItem("theme", "dark");
  });
  await web.goto(ORIGIN);
  await web.waitForSelector(".composer textarea", { timeout: 60_000 });
  await plus().click();
  const menu = web.locator(".plus-menu");
  await menu.waitFor();
  const text = await waitFor(async () => {
    const t = await menu.innerText();
    return t.includes("Add folder") && t;
  }, "mục của máy trong menu +");
  for (const s of ["Add files or photos", "Add folder", "Slash commands", "Plugins on this Mac"])
    assert.ok(text.includes(s), s);
  await shot("web-06-plus-en-dark");
  await web.keyboard.press("Escape");
  await web.mouse.click(5, 300);
  const ta = web.locator(".composer textarea").first();
  await ta.click();
  await ta.type("/");
  await web.locator(".slash-menu").waitFor();
  const all = await web.locator(".slash-menu").innerText();
  for (const s of ["Commands", "Open the Terminal panel", "Pause Synchro on this Mac"]) assert.ok(all.includes(s), s);
  await sleep(300);
  await shot("web-07-slash-en-dark");
  await ta.fill("");
});

test("đăng nhập connector: trang đăng nhập mở đúng một lần ở trình duyệt, không báo cửa sổ bị chặn", { skip },
  async () => {
    // Không mở trình duyệt thật trong bài thử: ghi lại mọi lần app đưa liên kết ra ngoài.
    await app.evaluate(({ shell }) => {
      globalThis.__ext = [];
      shell.openExternal = async (u) => {
        globalThis.__ext.push(u);
      };
    });
    const AUTH = "https://login.example.test/authorize?state=e2e";
    await web.route("**/api/connectors", (route) => {
      if (route.request().method() !== "POST") return route.continue();
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        connectors: [],
        connector: { id: "e2e-wiki", name: "Wiki", status: "needs_auth", checkedAt: 0, lastError: null },
        authorizeUrl: AUTH,
      }) });
    });
    await web.goto(`${ORIGIN}/?settings=Connectors`);
    const add = web.locator(".cn-bar .btn:not(.dark)").first();
    await add.waitFor({ timeout: 60_000 });
    await add.click();
    await web.locator("#cn-name").fill("Wiki");
    await web.locator("#cn-url").fill("https://wiki.example.test/mcp");
    await web.locator(".cn-custom button[type=submit]").click();
    await waitFor(() => app.evaluate(() => globalThis.__ext.length > 0), "mở trang đăng nhập ra ngoài");
    await sleep(800);
    assert.deepEqual(await app.evaluate(() => globalThis.__ext), [AUTH]);
    assert.equal(await web.locator(".cn-pop").count(), 0, "không có dải 'trình duyệt đã chặn cửa sổ'");
    assert.equal(new URL(web.url()).origin, ORIGIN, "trang vẫn ở Synchro, không đăng nhập ngay trong view của app");
    await shot("web-08-connector-login");
    await web.unroute("**/api/connectors");
  });

// —— Phần của máy trong Cài đặt và Connectors, dòng quyền macOS; ảnh ở bốn biến thể ——
const VARIANTS = [["vi", "light"], ["vi", "dark"], ["en", "light"], ["en", "dark"]];
async function look(lang, theme, hash = "") {
  await web.evaluate(([l, t]) => {
    localStorage.setItem("p:uilang", JSON.stringify(l));
    localStorage.setItem("theme", t);
  }, [lang, theme]);
  await web.goto(`${ORIGIN}/${hash}`);
  // Chỉ đổi phần # thì trình duyệt không nạp lại trang, ngôn ngữ và theme cũ còn trong bộ nhớ: nạp lại cho chắc.
  await web.reload();
  await web.waitForSelector(".composer textarea", { timeout: 60_000 });
}
const T = (lang, vi, en) => (lang === "vi" ? vi : en);

test("Cài đặt → This Mac: thiết bị, Hỏi trước khi thao tác (tắt sẵn), thư mục, hoạt động, cập nhật; không tab quyền",
  { skip }, async () => {
    for (const [lang, theme] of VARIANTS) {
      await look(lang, theme, "#s=This%20Mac");
      const body = web.locator(".s-body");
      await body.locator(".dk-dev").waitFor({ timeout: 30_000 });
      const nav = await web.locator(".s-item .s-lbl").allInnerTexts();
      assert.ok(nav.includes(T(lang, "Máy Mac này", "This Mac")), nav.join(","));
      for (const bad of ["Quyền", "Permissions", "Tiện ích & MCP", "Extensions & MCP", "Ứng dụng & computer use",
        "Apps & computer use"]) assert.ok(!nav.includes(bad), `không có mục ${bad}`);
      const ask = body.locator(".row", { hasText: T(lang, "Hỏi trước khi thao tác", "Ask before acting") });
      await ask.waitFor();
      assert.equal(await ask.locator("[role=switch]").getAttribute("aria-checked"), "false", "mặc định Tự động");
      const text = await body.innerText();
      for (const s of [T(lang, "Đã kết nối", "Connected"), "Báo cáo quý 3", "Ảnh chuyến đi",
        T(lang, "Thư mục", "Folders"), T(lang, "Hoạt động", "Activity"), T(lang, "Cập nhật", "Updates")]) {
        assert.ok(text.includes(s), `${lang}: ${s}`);
      }
      await shot(`settings-mac-${lang}-${theme}`);
      await body.locator(".dk-act .dk-more").click();
      await body.locator(".dk-log-r").first().waitFor();
      await body.evaluate((el) => el.scrollTo(0, el.scrollHeight));
      await sleep(250);
      await shot(`settings-mac-${lang}-${theme}-2`);
    }
    // Bật "Hỏi trước khi thao tác" từ trang: gửi đúng một thay đổi tới app (tắt lại thì app hỏi bằng hộp gốc).
    const ask = web.locator(".s-body .row", { hasText: "Ask before acting" });
    await ask.locator("[role=switch]").click();
    await waitFor(async () => (await calls("desk:setSettings")).some((p) => p.ask === true), "bật Hỏi trước");
    await waitFor(async () => (await ask.locator("[role=switch]").getAttribute("aria-checked")) === "true", "công tắc");
    await web.locator(".s-body .row", { hasText: "Remembered permissions" }).locator("button").click();
    await waitFor(async () => (await calls("desk:setSettings")).some((p) => p.forgetRules === true), "quên quyền");
  });

test("Connectors → Nâng cao → Trên máy này: thu gọn sẵn, mở ra mới thấy máy chủ MCP, Nhập cấu hình MCP", { skip },
  async () => {
    for (const [lang, theme] of VARIANTS) {
      await look(lang, theme, "#s=Connectors");
      const adv = web.locator(".lm-adv");
      await adv.waitFor({ timeout: 60_000 });
      const btn = adv.locator(".dk-more");
      assert.equal(await btn.innerText(), T(lang, "Nâng cao", "Advanced"));
      assert.equal(await btn.getAttribute("aria-expanded"), "false", "thu gọn sẵn");
      assert.equal(await adv.locator(".lm-body").count(), 0);
      await btn.click();
      await adv.locator(".lm-srv").first().waitFor();
      assert.match(await adv.innerText(), new RegExp(T(lang, "Trên máy này", "On this Mac")));
      await adv.scrollIntoViewIfNeeded();
      await sleep(250);
      await shot(`connectors-local-${lang}-${theme}`);
    }
    await web.locator(".lm-bar .btn").first().click();
    await waitFor(async () => (await calls("desk:mcp.import")).length === 1, "nhập cấu hình MCP");
    await web.locator('.lm-srv[data-server="github"]').waitFor();
  });

test("composer: menu + và chip thư mục ở bốn biến thể", { skip }, async () => {
  for (const [lang, theme] of VARIANTS) {
    await look(lang, theme);
    await plus().click();
    const menu = web.locator(".plus-menu");
    await menu.waitFor();
    await waitFor(async () => (await menu.innerText()).includes(T(lang, "Thêm thư mục", "Add folder")), "mục của máy");
    await sleep(300);
    await shot(`composer-plus-${lang}-${theme}`);
    await menu.locator(".menu-item", { hasText: T(lang, "Thêm thư mục", "Add folder") }).click();
    const chip = web.locator(".fbar .fchip");
    await chip.first().waitFor();
    await chip.first().hover();
    await sleep(300);
    await shot(`folder-chip-${lang}-${theme}`);
    await disconnect(chip);
    await waitFor(async () => (await chip.count()) === 0, "gỡ chip");
  }
});

test("macOS từ chối quyền: câu trả lời có đúng một dòng ngắn, nút Mở Cài đặt mở trang Quyền riêng tư", { skip },
  async () => {
    // Máy Mac giả lập nói đúng giao thức, ghép nối vào cùng tài khoản; lượt từ ô soạn tin gửi kèm máy đó.
    const browser = async (method, p, body) => {
      const r = await fetch(ORIGIN + p, { method, headers: { "content-type": "application/json", origin: ORIGIN,
        cookie: `synchro_session=${session}` }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { s: r.status, j: await r.json().catch(() => null) };
    };
    const mac = await mockDesktop({ base: ORIGIN, browser, name: "MacBook Air" });
    await mac.signin();
    const pr = await mac.pair();
    assert.equal(pr.s, 200, JSON.stringify(pr.j));
    await mac.connect();
    await app.evaluate((_e, id) => {
      globalThis.__fx.device = id;
    }, mac.deviceId);
    // Trang trong app dùng chính phiên đăng nhập của app (phiên kiểu desktop), nên lượt từ ô soạn tin là lượt
    // "desktop" của máy này. Phiên mật khẩu của bài thử là lượt từ thiết bị khác: máy giả lập chưa cho phép thì không
    // có công cụ.
    const setSession = (value) => app.evaluate(async ({ session: S }, a) => {
      await S.fromPartition("persist:synchro").cookies.set({ url: a.origin, name: "synchro_session", value: a.value });
    }, { origin: ORIGIN, value });
    await setSession(mac.cookie().split("=")[1]);
    try {
      for (const [lang, theme] of VARIANTS) {
        await look(lang, theme);
        await web.evaluate(async (m) => {
          const me = await (await fetch("/api/auth/me")).json();
          localStorage.setItem(`u:${me.user?.id ?? me.id}:model`, m);
        }, "anthropic/claude-haiku-5-5");
        await web.reload();
        await web.waitForSelector(".composer textarea", { timeout: 60_000 });
        const ta = web.locator(".composer textarea").first();
        const steps = [{ tool: "shell_run", args: { command: "#perm-screen", why: "chụp" } }];
        await ta.fill(`#seq=${JSON.stringify(steps)}`);
        await ta.press("Enter");
        const line = web.locator(".wl-perm").last();
        await line.waitFor({ timeout: 90_000 });
        await waitFor(async () => (await web.locator(".ai-msg.ai-streaming").count()) === 0, "xong lượt", 90_000);
        assert.match(await line.innerText(), new RegExp(T(lang, "Ghi màn hình", "Screen Recording")));
        assert.equal(await web.locator(".ai-msg").last().locator(".wl-perm").count(), 1, "đúng một dòng");
        await line.scrollIntoViewIfNeeded();
        await sleep(300);
        await shot(`perm-line-${lang}-${theme}`);
      }
      await web.locator(".wl-perm button").last().click();
      await waitFor(async () => (await calls("desk:openPrivacy")).some((p) => p.kind === "screen"), "mở trang quyền");
    } finally {
      mac.close();
      await setSession(session);
    }
  });

test("hàng trên cùng với đèn giao thông thật: mọi nút cùng tâm, không gì dưới đèn; sáng / tối, VI / EN, mở / thu gọn",
  { skip }, async () => {
    // Cửa sổ chính là cửa sổ chứa view của trang Synchro (không còn view thanh tiêu đề để nhận ra theo số view).
    const pos = await app.evaluate(({ BaseWindow }, o) => BaseWindow.getAllWindows()
      .find((w) => w.contentView.children.some((v) => v.webContents?.getURL().startsWith(o)))
      .getWindowButtonPosition(), ORIGIN);
    assert.deepEqual(pos, { x: LIGHTS.x, y: LIGHTS.y }, "đèn đặt đúng chỗ trang chừa (shared/desktop/toprow.ts)");
    for (const [lang, theme] of [["vi", "light"], ["vi", "dark"], ["en", "light"], ["en", "dark"]]) {
      await web.evaluate(([l, t]) => {
        localStorage.setItem("p:uilang", JSON.stringify(l));
        localStorage.setItem("theme", t);
      }, [lang, theme]);
      await web.goto(ORIGIN);
      await web.waitForSelector(".composer textarea", { timeout: 60_000 });
      await web.waitForSelector(".deskrow .dr-btn");
      await web.waitForSelector(".workbar .wb-btn");
      for (const open of [true, false]) {
        const closed = await web.evaluate(() => !!document.querySelector(".app>aside.sidebar.closed"));
        if (closed === open) await web.click(open ? ".side-toggle" : ".side-mark");
        // Chuột rời logo: rê vào thì logo thành icon bảng đoạn chat (đúng thiết kế), ảnh phải thấy logo.
        await web.mouse.move(640, 700);
        await sleep(500);
        const tag = `${lang}-${theme}-${open ? "open" : "collapsed"}`;
        const bad = [];
        rowCheck(await web.evaluate(MEASURE), tag, "desk", (c, n, x) => {
          if (!c) bad.push(`${n} ${JSON.stringify(x ?? "")}`);
        });
        // Chụp trước khi kiểm: hỏng thì vẫn có ảnh để xem.
        await shot(`web-08-toprow-${tag}`);
        assert.deepEqual(bad, []);
      }
    }
  });
