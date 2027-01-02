// Levitate trong Synchro Desktop, đầu tới cuối: máy chủ giả lập thật (npm run dev:mock), app thật, model giả gọi công cụ
// theo kịch bản. Mở thư mục từ hàng trên cùng, một lượt ghi / sửa tệp và chạy lệnh trong shell đăng nhập của người dùng
// ngay trong thư mục đó, số dòng đổi hiện trên hàng, rồi Bỏ và quay lại trong khung Thay đổi trả tệp về đúng như cũ.
// Chạy: MOCK_URL=http://localhost:3200 node --test test/e2e/levitate.e2e.mjs (cần đã dựng: npm run build). Thiếu
// MOCK_URL thì bỏ qua. SHOTS=<thư mục> thì lưu ảnh. Không thử bản làm việc riêng ở đây: nó tạo thư mục trong thư mục
// nhà và Thùng rác của người đang dùng máy (test/code/sessions.test.ts thử phần đó trong thư mục tạm).
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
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
 * Trạng thái kết nối của máy như trang Synchro thấy (cửa sổ không có thanh trạng thái riêng: trạng thái nằm ở Cài đặt →
 * Máy Mac này). null khi view web chưa có hay đang tải lại.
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
let proj;
let shotN = 0;
const pageOf = (pred) => app.windows().find((w) => pred(w.url()));
const local = (path) => pageOf((u) => u.startsWith(`app://local/${path}`));
const read = (f) => readFileSync(join(proj, f), "utf8");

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

/** Gõ một lượt vào ô soạn của Levitate và chờ lượt xong. */
async function turn(steps) {
  const n = await web.locator(".cs-turn").count();
  await web.locator('[data-testid="agent-input-box"] [contenteditable="true"]').click();
  await web.keyboard.insertText(`Làm theo các bước #seq=${JSON.stringify(steps)}`);
  await web.locator('[data-testid="send-button"]').click();
  await waitFor(async () => (await web.locator(".cs-turn").count()) > n, "lượt mới");
  const last = web.locator(".cs-turn").last();
  await waitFor(async () => /\[mock\]/.test(await last.innerText())
    && (await web.locator('[data-testid="input-cancel-button"]').count()) === 0, "lượt xong", 90_000);
  return last.innerText();
}

before(async () => {
  if (skip) return;
  const { me } = await member();
  proj = realpathSync(mkdtempSync(join(tmpdir(), "levitate-e2e-")));
  const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: proj });
  writeFileSync(join(proj, "chao.ts"), "export const chao = 'cũ';\nexport const so = 1;\n");
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-qm", "đầu");
  const ud = mkdtempSync(join(tmpdir(), "synchro-e2e-ud-"));
  writeFileSync(join(ud, "prefs.json"), JSON.stringify({ lang: "vi" }));
  mkdirSync(join(ud, "mcpcu"), { recursive: true });
  writeFileSync(join(ud, "mcpcu", "perms.json"), JSON.stringify({ asked: ["screen", "ax"] }));
  app = await _electron.launch({ args: [ROOT, `--user-data-dir=${ud}`], env: { ...process.env, SYNCHRO_URL: ORIGIN } });
  // Cửa sổ thử trong suốt, không nhận chuột thật; Playwright vẫn điều khiển được.
  await app.evaluate(({ BaseWindow, shell, dialog }, dir) => {
    for (const w of BaseWindow.getAllWindows()) {
      w.setOpacity(0);
      w.setIgnoreMouseEvents(true);
    }
    globalThis.__opened = [];
    shell.openExternal = async (u) => void globalThis.__opened.push(u);
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
  }, proj);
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
  await web.goto(`${ORIGIN}/code`);
  await web.waitForSelector(".cs-cxbar .cdk-main", { timeout: 90_000 });
  // Lần đầu mở Levitate app hỏi Toàn quyền (fullaccess.e2e.mjs thử riêng): để sau, phiên ở Tự động.
  const full = await waitFor(() => local("fullaccess/"), "thẻ Toàn quyền");
  await full.getByRole("button", { name: "Để sau" }).click();
  await waitFor(() => !local("fullaccess/"), "thẻ đóng");
  // Lớp che lúc tải đã mở thì mới chụp được giao diện.
  await web.waitForFunction(() => document.querySelector('[data-testid="cs-cover"]')?.hasAttribute("data-off") ?? true,
    null, { timeout: 90_000 });
  // Kịch bản công cụ của model giả chỉ chạy ở chế độ Code với một model Claude: chọn ở đúng hai bảng của ô soạn.
  await web.locator('[data-testid="cs-mode-trigger"]').click();
  await web.locator('[data-testid="cs-mode-code"]').click();
  await web.locator('[data-testid="model-selector-trigger"]').click();
  await web.locator(`[data-testid="model-selector-effort-group-row"][data-key="${MODEL}"]`).first().click();
  await web.keyboard.press("Escape");
});

after(async () => {
  await app?.close();
});

test("lượt của phiên chạy thật trong thư mục trên máy, bỏ và quay lại trả tệp về như cũ", { skip }, async () => {
  await windowShot("chua-mo-thu-muc");
  await web.getByRole("button", { name: "Mở thư mục" }).click();
  await web.locator(".cdk-main", { hasText: proj.split("/").pop() }).waitFor();
  await web.locator(".cdk-branch", { hasText: "main" }).waitFor();
  const [toast, box] = await Promise.all([".cs-toast", ".surface-composer-card"].map((x) => web.locator(x).boundingBox()));
  assert.ok(toast.y + toast.height <= box.y, `thông báo không đè ô soạn: ${JSON.stringify([toast, box])}`);
  await windowShot("da-mo-thu-muc");

  const text = await turn([
    { tool: "edit_file", args: { path: "chao.ts", old_str: "'cũ'", new_str: "'mới'" } },
    { tool: "write_file", args: { path: "src/them.ts", content: "export const them = 2;\n" } },
    { tool: "bash", args: { command: "[[ -o login ]] && echo DANG-NHAP > login.txt; pwd > noi-chay.txt",
      description: "xem đang ở shell nào" } },
  ]);
  assert.ok(!/không làm được|từ chối/i.test(text), text);
  assert.equal(read("chao.ts"), "export const chao = 'mới';\nexport const so = 1;\n");
  assert.equal(read("src/them.ts"), "export const them = 2;\n");
  assert.equal(read("noi-chay.txt").trim(), proj, "lệnh chạy ở thư mục của phiên");
  assert.equal(read("login.txt").trim(), "DANG-NHAP", "shell đăng nhập của người dùng");
  await web.locator('[data-testid="cs-pane-changes"]', { hasText: "+4" }).waitFor({ timeout: 20_000 });
  // Prism đổi màu nền dần khi vừa nạp xong: chụp khi đã yên.
  await sleep(2500);
  await windowShot("sau-luot");

  await web.locator('[data-testid="cs-pane-changes"]').click();
  const panel = await waitFor(() => local("panels/diff/"), "khung Thay đổi");
  await panel.getByText("4 tệp đã đổi").waitFor();
  // Khung thật của app nằm khít khung bên phải của trang, tới mép phải và mép dưới cửa sổ; trang vẫn rộng hết cửa sổ.
  const spot = await web.locator(".cs-slot").boundingBox();
  const fit = await app.evaluate(({ BaseWindow }) => {
    const w = BaseWindow.getAllWindows().find((x) => x.contentView.children.length > 1), [W, H] = w.getContentSize();
    const at = (re) => w.contentView.children.find((v) => re.test(v.webContents?.getURL() ?? ""))?.getBounds();
    return { W, H, web: at(/\/code/), diff: at(/panels\/diff/) };
  });
  assert.deepEqual(fit.diff, { x: Math.round(spot.x), y: Math.round(spot.y), width: Math.round(spot.width),
    height: Math.round(spot.height) });
  assert.equal(fit.diff.x + fit.diff.width, fit.W);
  assert.equal(fit.diff.y + fit.diff.height, fit.H);
  assert.equal(fit.web.width, fit.W);
  await panel.locator(".df-open", { hasText: "chao.ts" }).click();
  await panel.locator(".df-hunk").first().waitFor();
  // Hội thoại hẹp lại vì có khung: đường dẫn dài trong câu trả lời phải xuống dòng, không bị cắt ở mép cột.
  const wide = await web.locator(".cs-md").evaluateAll((all) =>
    all.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.innerText.slice(0, 80)));
  assert.deepEqual(wide, []);
  await windowShot("khung-thay-doi");
  await panel.getByRole("button", { name: "Bỏ chao.ts" }).click();
  await panel.getByText("3 tệp đã đổi").waitFor();
  assert.equal(read("chao.ts"), "export const chao = 'cũ';\nexport const so = 1;\n");
  await panel.getByText("Quay lại trước đó").click();
  await panel.locator(".df-points .row", { hasText: "Trước lượt làm việc" }).last()
    .getByRole("button", { name: "Quay lại" }).click();
  await panel.getByText("Không có thay đổi nào chờ xem").waitFor();
  assert.throws(() => read("src/them.ts"), /ENOENT/);

  // Terminal: một lối mở, một khung. Terminal của máy vào đúng khung bên phải, không còn cột terminal riêng của app.
  // Khung Thay đổi đang mở làm hội thoại hẹp, nên mở qua nút + ở cuối dải thẻ.
  await web.locator('[data-testid="cs-pane-add"]').click();
  await web.locator('[data-testid="cs-pane-add-terminal"]').click();
  await waitFor(() => local("panels/terminal/"), "terminal của máy");
  await web.locator('.cs-slot[data-panel="terminal"][data-on]').waitFor();
  const shown = await app.evaluate(({ BaseWindow }) => {
    const w = BaseWindow.getAllWindows().find((x) => x.contentView.children.length > 1);
    return { W: w.getContentSize()[0], views: w.contentView.children.filter((v) => v.getVisible())
      .map((v) => ({ url: v.webContents.getURL(), b: v.getBounds() }))
      .filter((v) => /panels\/|\/dock\/|\/code/.test(v.url)) };
  });
  assert.deepEqual(shown.views.map((v) => /panels\/(\w+)|\/(code|dock)/.exec(v.url).slice(1).find(Boolean)).sort(),
    ["code", "terminal"]);
  assert.equal(shown.views.find((v) => /\/code/.test(v.url)).b.width, shown.W, "trang vẫn rộng hết cửa sổ");
  await sleep(1500);
  await windowShot("terminal-cua-may");

  // Mở lại trang: phiên còn đúng thư mục của nó, phiên mới thì không.
  await web.locator('[data-testid="cs-pane-close"]').click();
  await web.reload();
  await web.locator(".cdk-main", { hasText: proj.split("/").pop() }).waitFor({ timeout: 60_000 });
  await web.locator('[data-testid="new-conversation-button"]').click();
  await web.getByRole("button", { name: "Mở thư mục" }).waitFor();
});
