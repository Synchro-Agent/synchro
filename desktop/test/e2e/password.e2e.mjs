// Đăng nhập bằng email và mật khẩu ngay trong cửa sổ Synchro Desktop (màn hình chào → "Dùng email và mật khẩu" →
// biểu mẫu đăng nhập của trang Synchro trong view web của app), không qua trình duyệt hệ thống: máy vẫn tự nối, phiên
// đăng nhập đó thành phiên của máy, và ngay lượt đầu model đã có công cụ của máy (tệp trong thư mục vừa thêm).
// Chạy: MOCK_URL=http://localhost:3200 node --test test/e2e/password.e2e.mjs (cần đã dựng: npm run build). Thiếu
// MOCK_URL thì bỏ qua. SHOTS=<thư mục> thì lưu ảnh chụp vùng web ở từng bước.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { _electron } from "playwright-core";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BASE = (process.env.MOCK_URL || "").replace(/\/$/, "");
const ORIGIN = BASE ? new URL(BASE).origin : "";
const LLM = process.env.LLM_MOCK_URL || "http://127.0.0.1:4010";
const SHOTS = process.env.SHOTS || "";
const skip = BASE ? false : "cần MOCK_URL (máy chủ giả lập đang chạy)";
const MODEL = "anthropic/claude-haiku-5-5";
const PASSWORD = "Member-pass-123";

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

/** Gọi API của máy chủ giả lập bằng một hũ cookie riêng (như một trình duyệt khác). */
function client() {
  let cookie = "";
  const f = async (method, p, body) => {
    const headers = { "content-type": "application/json", origin: ORIGIN, ...(cookie ? { cookie } : {}) };
    const r = await fetch(BASE + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) if (c.startsWith("synchro_session=")) cookie = c.split(";")[0];
    return { s: r.status, j: await r.json().catch(() => null) };
  };
  return f;
}

/** Thành viên mới, được admin mở mọi model và tính năng. Chỉ tạo tài khoản: đăng nhập là việc của bài thử. */
async function member() {
  const me = client();
  const email = `desk-pw-${crypto.randomBytes(3).toString("hex")}@synchro.test`;
  const profile = { fullName: "Desk PW", birthDate: "2000-01-01" };
  await me("POST", "/api/auth/signup", { email, password: PASSWORD, profile });
  const admin = client();
  await admin("POST", "/api/auth/login", { email: "admin@synchro.test", password: "synchro-mock-123" });
  const u = (await admin("GET", "/api/admin")).j.users.find((x) => x.email === email);
  const features = Object.fromEntries(Object.keys(u.perms.features).map((k) => [k, true]));
  await admin("PATCH", `/api/admin/users/${u.id}`, { action: "set_perms", perms: { models: ["*"], features } });
  return email;
}

let app;
let web;
let proj;
let email;
const pageOf = (pred) => app.windows().find((w) => pred(w.url()));
const local = (path) => pageOf((u) => u.startsWith(`app://local/${path}`));

async function shot(name) {
  if (!SHOTS || !web) return;
  mkdirSync(SHOTS, { recursive: true });
  await web.screenshot({ path: join(SHOTS, `pw-${name}.png`) });
}

before(async () => {
  if (skip) return;
  email = await member();
  proj = realpathSync(mkdtempSync(join(tmpdir(), "synchro-e2e-pw-")));
  writeFileSync(join(proj, "so-tay.txt"), "PW-E2E-OK\n");
  const ud = mkdtempSync(join(tmpdir(), "synchro-e2e-pw-ud-"));
  writeFileSync(join(ud, "prefs.json"), JSON.stringify({ lang: "vi" }));
  mkdirSync(join(ud, "mcpcu"), { recursive: true });
  // Bài thử chạy trên máy của người đang dùng: không để app bật hộp hỏi quyền của macOS lên màn hình của họ.
  writeFileSync(join(ud, "mcpcu", "perms.json"), JSON.stringify({ asked: ["screen", "ax"] }));
  app = await _electron.launch({ args: [ROOT, `--user-data-dir=${ud}`], env: { ...process.env, SYNCHRO_URL: ORIGIN } });
  // Cửa sổ thử trong suốt, không nhận chuột thật; Playwright vẫn điều khiển được.
  await app.evaluate(({ BaseWindow }) => {
    for (const w of BaseWindow.getAllWindows()) {
      w.setOpacity(0);
      w.setIgnoreMouseEvents(true);
    }
  });
  // Chỉ thay hộp chọn thư mục của macOS (trả thư mục dựng sẵn) và việc mở trình duyệt hệ thống (không được dùng ở đây).
  await app.evaluate(({ shell, dialog }, dir) => {
    globalThis.__opened = [];
    shell.openExternal = async (u) => {
      globalThis.__opened.push(u);
    };
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
  }, proj);
});

after(async () => {
  await app?.close();
});

test("email và mật khẩu trong cửa sổ app: máy tự nối, phiên thành phiên của máy, lượt đầu có công cụ của máy",
  { skip }, async () => {
    const welcome = await waitFor(() => local("welcome/"), "màn hình chào", 60_000);
    await welcome.getByRole("button", { name: "Dùng email và mật khẩu" }).click();
    web = await waitFor(() => pageOf((u) => u.startsWith(ORIGIN)), "view web", 60_000);
    const box = web.locator("input[type=email]");
    await box.waitFor({ timeout: 90_000 });
    await shot("01-form");
    // Biểu mẫu đăng nhập thật của trang: email → Enter → mật khẩu → Enter, như người dùng gõ.
    await box.fill(email);
    await box.press("Enter");
    // Theo kiểu ô, không theo nhãn: nhãn đã dịch theo ngôn ngữ giao diện ("Mật khẩu" ở bản tiếng Việt).
    const pw = web.locator("input[type=password]");
    await pw.waitFor({ timeout: 30_000 });
    await pw.fill(PASSWORD);
    await pw.press("Enter");
    await web.waitForSelector(".composer textarea", { timeout: 90_000 });
    assert.deepEqual(await app.evaluate(() => globalThis.__opened), [], "không mở trình duyệt hệ thống");
    await unlockIfLocked();
    await waitFor(async () => (await phase()) === "online", "Đã kết nối", 60_000);
    // Phiên tạo bằng mật khẩu trong view web đã thành phiên của máy (máy ký bằng khóa riêng của nó).
    const method = () => web.evaluate(async () => {
      const j = await (await fetch("/api/auth/sessions")).json();
      return j.sessions?.find((s) => s.current)?.method ?? null;
    });
    await waitFor(async () => (await method()) === "desktop", "phiên trong app thành phiên của máy", 30_000);
    await web.evaluate(async (m) => {
      const me = await (await fetch("/api/auth/me")).json();
      localStorage.setItem(`u:${me.user?.id ?? me.id}:model`, m);
    }, MODEL);
    await web.reload();
    await web.waitForSelector(".composer textarea", { timeout: 90_000 });
    await web.locator(".composer button[aria-label='Thêm']").first().click();
    await web.locator(".plus-menu .menu-item", { hasText: "Thêm thư mục" }).click();
    await web.locator(".desk-folder").first().waitFor();
    // Lượt đầu tiên sau khi đăng nhập: model thấy và dùng được công cụ của máy.
    const msgs = web.locator(".ai-msg");
    const ta = web.locator(".composer textarea").first();
    await ta.fill(`#seq=${JSON.stringify([{ tool: "fs_read", args: { path: join(proj, "so-tay.txt") } }])}`);
    await ta.press("Enter");
    await waitFor(async () => (await web.locator(".ai-msg.ai-streaming").count()) === 0
      && /\[mock\] Đã chạy/.test(await msgs.last().innerText()), "câu trả lời của lượt đầu", 90_000);
    const last = await msgs.last().innerText();
    // Lượt từ thiết bị khác (chưa cho phép) không có fs_read: bước đó sẽ lỗi, câu trả lời không là "mọi bước".
    assert.match(last, /Mọi bước đều được làm/, last);
    // Mở danh sách bước (tóm tắt kết quả từng công cụ) và lời gọi mới nhất có kết quả công cụ tới model giả: nội dung
    // tệp thật đã về model. Không lấy "lời gọi cuối": việc đặt tên đoạn chat chạy nền sau lượt đầu có thể đè lên nó.
    const head = msgs.last().locator(".wl-sum-h").first();
    if ((await head.count()) && (await head.getAttribute("aria-expanded")) !== "true") await head.click();
    await sleep(300);
    const hist = await (await fetch(`${LLM}/_debug/hist`)).json();
    const sent = (hist[MODEL.split("/")[0]] ?? []).map((b) => JSON.stringify(b))
      .findLast((s) => s.includes("\"tool_result\"")) ?? "";
    const seen = `${await msgs.last().innerText()}\n${sent}`;
    assert.ok(seen.includes("PW-E2E-OK"), "fs_read trên máy trả nội dung tệp thật cho model");
    await shot("02-first-turn");
  });
