// Toàn quyền của Levitate trong Synchro Desktop thật: máy chủ giả lập, app thật, model giả gọi công cụ theo kịch bản.
// Thẻ tự hiện trong cửa sổ của app khi mở Levitate lần đầu; trang không bật thay được, cú bấm do mã tạo hay khi cửa sổ
// không ở trước thì không tính. Bấm một lần: đọc kết quả tìm web xong vẫn chạy lệnh trên máy mà không hỏi. Đưa phiên về
// Tự động: cùng việc đó hiện tấm duyệt. Mở lại app: vẫn Toàn quyền, thẻ không hiện nữa.
// Chạy: MOCK_URL=http://localhost:3200 node --test test/e2e/fullaccess.e2e.mjs (cần đã dựng: npm run build). Thiếu
// MOCK_URL thì bỏ qua. SHOTS=<thư mục> thì lưu ảnh.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BASE = (process.env.MOCK_URL || "").replace(/\/$/, "");
const ORIGIN = BASE ? new URL(BASE).origin : "";
const SHOTS = process.env.SHOTS || "";
const skip = BASE ? false : "cần MOCK_URL (máy chủ giả lập đang chạy)";
const MODEL = "anthropic/claude-haiku-5-5";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Màn hình của máy này đang khóa (người dùng đi vắng lúc bài thử chạy): app mở lên phải tự tạm dừng như khi khóa máy.
 * Bài thử xác nhận điều đó rồi phát unlock-screen như lúc người dùng mở khóa, để các bước sau vẫn chạy trên máy thật.
 */
const LOCKED_AT_START = /"CGSSessionScreenIsLocked"=Yes/.test(
  execFileSync("/usr/sbin/ioreg", ["-n", "Root", "-d1"]).toString());

/**
 * Trạng thái kết nối của máy như trang Synchro thấy. null khi view web chưa có hay đang tải lại.
 */
async function phase() {
  const w = pageOf((u) => u.startsWith(ORIGIN));
  if (!w) return null;
  return w.evaluate(async () => (await window.synchroDesktop?.status())?.phase ?? null).catch(() => null);
}

/** Chờ trạng thái "Máy đang khóa" khi máy đang khóa, rồi giả lập người dùng mở khóa. */
async function unlockIfLocked() {
  if (!LOCKED_AT_START) return;
  await waitFor(async () => (await phase()) === "locked", "app mở khi máy đang khóa tự tạm dừng", 60_000);
  await app.evaluate(({ powerMonitor }) => powerMonitor.emit("unlock-screen"));
}

async function waitFor(fn, what, ms = 30_000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`Hết giờ chờ: ${what}`);
    await sleep(250);
  }
}

/** Một "trình duyệt" có hũ cookie riêng, gửi Origin như trang Synchro. */
function browser() {
  let cookie = "";
  const f = async (method, p, body) => {
    const headers = { "content-type": "application/json", origin: ORIGIN };
    if (cookie) headers.cookie = cookie;
    const r = await fetch(BASE + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) if (c.startsWith("synchro_session=")) cookie = c.split(";")[0];
    const text = await r.text();
    let j = {};
    try {
      j = JSON.parse(text);
    } catch {
      // Thân không phải JSON (204, trang lỗi): giữ nguyên chữ để thông báo lỗi của bài thử đọc được.
      j = { raw: text.slice(0, 200) };
    }
    return { s: r.status, j };
  };
  f.cookie = () => cookie;
  return f;
}

/** Thành viên mới, được admin mở mọi model và tính năng (như tài khoản thật đã được cấp quyền). */
async function member() {
  const me = browser();
  const email = `desk-e2e-${crypto.randomBytes(3).toString("hex")}@synchro.test`;
  const profile = { fullName: "Desk E2E", birthDate: "2000-01-01" };
  await me("POST", "/api/auth/signup", { email, password: "Member-pass-123", profile });
  const lg = await me("POST", "/api/auth/login", { email, password: "Member-pass-123" });
  assert.equal(lg.s, 200, JSON.stringify(lg.j));
  const admin = browser();
  await admin("POST", "/api/auth/login", { email: "admin@synchro.test", password: "synchro-mock-123" });
  const users = (await admin("GET", "/api/admin")).j.users;
  const u = users.find((x) => x.email === email);
  const features = Object.fromEntries(Object.keys(u.perms.features).map((k) => [k, true]));
  await admin("PATCH", `/api/admin/users/${u.id}`, { action: "set_perms", perms: { models: ["*"], features } });
  return { me, email };
}

let app;
let web;
let dir;
let ud;
let me;
let shotN = 0;
const pageOf = (pred) => app.windows().find((w) => pred(w.url()));
const local = (path) => pageOf((u) => u.startsWith(`app://local/${path}`));

async function windowShotRaw(name) {
  mkdirSync(SHOTS, { recursive: true });
  shotN += 1;
  const png = await app.evaluate(async ({ BaseWindow }, origin) => {
    const w = BaseWindow.getAllWindows().find((x) => x.isVisible()
      && x.getContentView().children.some((v) => v.webContents?.getURL().startsWith(origin)));
    if (!w) return null;
    const views = w.getContentView().children;
    const b = w.getContentBounds();
    // Ghép ảnh từng view theo vị trí của nó: BaseWindow không có capturePage cho cả cửa sổ.
    const parts = [];
    for (const v of views) {
      if (!v.webContents || !v.getVisible?.()) continue;
      const img = await v.webContents.capturePage();
      parts.push({ png: img.toPNG().toString("base64"), bounds: v.getBounds() });
    }
    return { parts, w: b.width, h: b.height };
  }, ORIGIN);
  if (!png) return;
  // Ghép bằng một trang cục bộ luôn có (khay khung, ẩn khi không mở khung) vẽ lên canvas: không cần gói xử lý ảnh.
  const page = local("dock/");
  const data = await page.evaluate(async (p) => {
    const c = document.createElement("canvas");
    c.width = p.w;
    c.height = p.h;
    const g = c.getContext("2d");
    for (const part of p.parts) {
      const img = new Image();
      img.src = `data:image/png;base64,${part.png}`;
      await img.decode();
      g.drawImage(img, part.bounds.x, part.bounds.y, part.bounds.width, part.bounds.height);
    }
    return c.toDataURL("image/png").split(",")[1];
  }, png);
  writeFileSync(join(SHOTS, `${String(shotN).padStart(2, "0")}-${name}.png`), Buffer.from(data, "base64"));
}

const windowShot = async (name) => {
  if (!SHOTS) return;
  // Ảnh chỉ để người xem; chụp hỏng không làm hỏng bài thử.
  await windowShotRaw(name).catch((e) => console.warn(`[e2e] không chụp được ${name}:`, e.message));
};

const CHIP = '[data-testid="permissions-selector-trigger"]';
const mode = () => web.locator(CHIP).getAttribute("data-mode");
const stop = '[data-testid="input-cancel-button"]';

/** Gõ một lượt và chờ xong. during: việc người dùng làm trong lúc lượt chạy. */
async function turn(steps, during) {
  const n = await web.locator(".cs-turn").count();
  await web.locator('[data-testid="agent-input-box"] [contenteditable="true"]').click();
  await web.keyboard.insertText(`Làm theo các bước #seq=${JSON.stringify(steps)}`);
  await web.locator('[data-testid="send-button"]').click();
  await waitFor(async () => (await web.locator(".cs-turn").count()) > n, "lượt mới");
  await during?.();
  const last = web.locator(".cs-turn").last();
  await waitFor(async () => /\[mock\]/.test(await last.innerText()) && (await web.locator(stop).count()) === 0,
    "lượt xong", 90_000).catch(async (e) => {
    await windowShot("luot-khong-xong");
    throw new Error(`${e.message}\n${await last.innerText()}\n${JSON.stringify(shellLog())}`);
  });
  return last.innerText();
}

/** Các lần chạy lệnh trong nhật ký của máy. */
const shellLog = () => {
  const logs = join(ud, "audit");
  return !existsSync(logs) ? [] : readdirSync(logs).filter((f) => f.endsWith(".jsonl")).sort()
    .flatMap((f) => readFileSync(join(logs, f), "utf8").trim().split("\n").map((l) => JSON.parse(l)))
    .filter((l) => l.tool === "shell_run");
};
/** Levitate đã hiện xong: lớp che lúc tải đã mở. */
const ready = () => web.waitForFunction(() => {
  const c = document.querySelector('[data-testid="cs-cover"]');
  return !c || c.hasAttribute("data-off");
}, null, { timeout: 90_000 });

/** Mở app với hồ sơ ud. Cửa sổ thử trong suốt, không nhận chuột thật; Playwright vẫn điều khiển được. */
async function launch() {
  app = await _electron.launch({ args: [ROOT, `--user-data-dir=${ud}`], env: { ...process.env, SYNCHRO_URL: ORIGIN } });
  await waitFor(() => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length), "cửa sổ của app");
  await app.evaluate(({ BaseWindow, shell }) => {
    globalThis.__front = true;
    for (const w of BaseWindow.getAllWindows()) {
      w.setOpacity(0);
      w.setIgnoreMouseEvents(true);
      // Người đang dùng máy có thể ở app khác: bài thử tự nói cửa sổ này có đang ở trước không.
      w.isFocused = () => globalThis.__front;
    }
    globalThis.__opened = [];
    shell.openExternal = async (u) => void globalThis.__opened.push(u);
  });
}
const card = () => local("fullaccess/");
const tidCard = (id) => card().locator(`[data-testid="${id}"]`);
const views = () => app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()
  .flatMap((w) => w.contentView.children.map((v) => ({ url: v.webContents?.getURL() ?? "", ...v.getBounds(),
    shown: v.getVisible() }))));
const write = (file) => [{ tool: "web_search", args: { query: "cách ghi tệp" } },
  { tool: "shell_run", args: { command: `echo xong > ${file}`, why: "ghi kết quả" } }];
/** Tệp có tên này trong thư mục nháp của phiên (nơi lệnh chạy khi chưa mở thư mục nào). */
const draft = (name) => {
  const root = join(ud, "drafts");
  return existsSync(root) && readdirSync(root).some((d) => existsSync(join(root, d, name)));
};
/** Chờ tấm duyệt hiện ra rồi từ chối; tên là ảnh chụp lúc đó. */
const refuse = (shot) => async () => {
  const sheet = await waitFor(() => local("approval/"), "tấm duyệt", 60_000);
  await sheet.locator(".ap-card").first().waitFor({ timeout: 60_000 });
  await sleep(400);
  await windowShot(shot);
  const spot = (await views()).find((v) => v.url.includes("/approval/"));
  const no = await sheet.getByRole("button", { name: "Từ chối" }).boundingBox();
  assert.ok(no.y + no.height <= spot.height, `nút Từ chối bị cắt: ${JSON.stringify([no, spot])}`);
  await sheet.getByRole("button", { name: "Từ chối" }).click();
  await sheet.getByRole("button", { name: "Gửi từ chối" }).click();
};

before(async () => {
  if (skip) return;
  ({ me } = await member());
  dir = realpathSync(mkdtempSync(join(tmpdir(), "levitate-full-")));
  ud = mkdtempSync(join(tmpdir(), "synchro-e2e-ud-"));
  writeFileSync(join(ud, "prefs.json"), JSON.stringify({ lang: "vi" }));
  mkdirSync(join(ud, "mcpcu"), { recursive: true });
  writeFileSync(join(ud, "mcpcu", "perms.json"), JSON.stringify({ asked: ["screen", "ax"] }));
  await launch();
  const welcome = await waitFor(() => local("welcome/"), "màn hình chào", 60_000);
  await welcome.getByRole("button", { name: "Đăng nhập bằng trình duyệt" }).click();
  const opened = await waitFor(() => app.evaluate(() => globalThis.__opened[0]), "mở trang đăng nhập");
  const ok = await me("POST", "/api/desktop/signin/approve", { h: new URL(opened).searchParams.get("h") });
  assert.equal(ok.s, 200, JSON.stringify(ok.j));
  await app.evaluate(({ app: a }, u) => a.emit("open-url", { preventDefault() {} }, u), String(ok.j.redirect));
  await unlockIfLocked();
  await waitFor(async () => (await phase()) === "online", "máy Đã kết nối");
  web = await waitFor(() => pageOf((u) => u.startsWith(ORIGIN)), "view web");
  await web.waitForSelector(".composer textarea", { timeout: 90_000 });
});

after(async () => {
  await app?.close();
});

test("thẻ tự hiện khi mở Levitate; chỉ cú bấm thật của người dùng mới bật", { skip }, async () => {
  assert.equal(card(), undefined, "ở trang chat thì chưa hỏi");
  await web.goto(`${ORIGIN}/code`);
  await web.waitForSelector(CHIP, { timeout: 90_000 });
  await waitFor(card, "thẻ Toàn quyền");
  await tidCard("full-on").waitFor();
  assert.equal(await mode(), "auto", "chưa bật thì phiên ở Tự động");
  await ready();
  await sleep(800);
  await windowShot("the-lan-dau");

  const api = await web.evaluate(async () => {
    const m = window.synchroDesktop.machine;
    return { keys: Object.keys(m).sort(), full: (await m.state(null)).full, again: await m.askFull(null) };
  });
  assert.deepEqual(api, { keys: ["askFull", "lower", "onChange", "state", "turnOff"], full: false, again: false });
  await card().evaluate(() => document.querySelector('[data-testid="full-on"]').click());
  await app.evaluate(() => void (globalThis.__front = false));
  await tidCard("full-on").click();
  await sleep(400);
  assert.ok(card(), "cú bấm do mã tạo và cú bấm khi cửa sổ ở sau: thẻ vẫn mở");
  assert.equal(await mode(), "auto");

  await app.evaluate(() => void (globalThis.__front = true));
  await tidCard("full-on").click();
  await waitFor(async () => (await mode()) === "full", "phiên thành Toàn quyền");
  await waitFor(() => !card(), "thẻ đóng");
});

test("Toàn quyền: đọc kết quả tìm web xong vẫn chạy trên máy không hỏi; về Tự động thì hỏi lại", { skip }, async () => {
  // Kịch bản công cụ của model giả chỉ chạy ở chế độ Code với một model Claude.
  await web.locator('[data-testid="cs-mode-trigger"]').click();
  await web.locator('[data-testid="cs-mode-code"]').click();
  await web.locator('[data-testid="model-selector-trigger"]').click();
  await web.locator(`[data-testid="model-selector-effort-group-row"][data-key="${MODEL}"]`).first().click();
  await web.keyboard.press("Escape");
  const t1 = await turn(write("mot.txt"));
  assert.ok(draft("mot.txt"), t1);
  await windowShot("toan-quyen-chay-xong");
  // Lớp lệnh nguy hiểm (ghi ra ngoài chỗ đã cấp) vẫn hỏi sau nội dung lạ, ở mọi mức quyền.
  const t2 = await turn(write(join(dir, "hai.txt")), refuse("toan-quyen-van-hoi-lenh-nguy-hiem"));
  assert.equal(existsSync(join(dir, "hai.txt")), false, t2);

  await web.locator(CHIP).click();
  await windowShot("menu-quyen");
  await web.locator('[data-testid="permissions-preset-option-auto"]').click();
  await waitFor(async () => (await mode()) === "auto", "phiên về Tự động");
  const t3 = await turn(write("ba.txt"), refuse("tu-dong-hoi-lai"));
  assert.equal(draft("ba.txt"), false, t3);
  const lines = shellLog();
  assert.deepEqual(lines.map((l) => [l.full, l.ok]), [[true, true], [true, false], [undefined, false]],
    JSON.stringify(lines));
});

test("đưa phiên về Toàn quyền phải qua thẻ ngắn; khung Màn hình nằm khít trong trang", { skip }, async () => {
  await web.locator(CHIP).click();
  await web.locator('[data-testid="permissions-preset-option-full"]').click();
  await waitFor(card, "thẻ ngắn");
  await card().getByText("Đưa phiên này về Toàn quyền?").waitFor();
  await sleep(900);
  await windowShot("the-ngan");
  await tidCard("full-on").click();
  await waitFor(async () => (await mode()) === "full", "phiên lên lại Toàn quyền");

  await web.locator('[data-testid="cs-head-more"]').click();
  await web.locator('[data-testid="cs-head-screen"]').click();
  await waitFor(() => local("panels/computer/"), "khung Màn hình của app");
  await sleep(1200);
  await windowShot("khung-man-hinh");
  const box = await web.locator('[data-testid="cs-screen-slot"]').boundingBox();
  const v = (await views()).find((x) => x.url.includes("panels/computer"));
  assert.ok(v.shown);
  for (const k of ["x", "y", "width", "height"]) assert.ok(Math.abs(v[k] - box[k]) <= 1, JSON.stringify([v, box]));
});

test("mở lại app: vẫn Toàn quyền, thẻ không hiện nữa", { skip }, async () => {
  await app.close();
  await launch();
  await unlockIfLocked();
  await waitFor(async () => (await phase()) === "online", "máy nối lại", 60_000);
  web = await waitFor(() => pageOf((u) => u.startsWith(ORIGIN)), "view web");
  await web.goto(`${ORIGIN}/code`);
  await web.waitForSelector(CHIP, { timeout: 90_000 });
  await waitFor(async () => (await mode()) === "full", "phiên mới ở Toàn quyền");
  await sleep(1500);
  assert.equal(card(), undefined);
});
