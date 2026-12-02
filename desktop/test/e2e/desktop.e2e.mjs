// Kiểm thử đầu-cuối Synchro Desktop với máy chủ giả lập thật (npm run dev:mock) và cả ba phần thật của app (shell,
// cầu nối, mcpcu): đăng nhập qua "trình duyệt" là máy tự nối, "Đã kết nối", không bước ghép nối hay cấp quyền nào;
// chế độ Tự động mặc định: liệt kê, đọc, ghi đè trong thư mục đã thêm và lệnh shell chạy không thẻ duyệt, ngoài thư
// mục bị từ chối; Spotlight và thẻ Finder có sẵn; máy chủ MCP cục bộ cài từ Connectors → Nâng cao; sau khi đọc kết quả
// của MCP (nội dung lạ), lệnh xóa ngoài Thùng rác hỏi một lần; quyền macOS bị từ chối thành một dòng "Mở Cài đặt";
// Cài đặt → This Mac; tạm dừng từ khay dừng mọi thứ.
// Chạy: MOCK_URL=http://localhost:3200 node --test test/e2e/desktop.e2e.mjs (cần đã dựng: npm run build và helper
// native/helper/build/synchro-helper). Thiếu MOCK_URL thì bỏ qua. SHOTS=<thư mục> thì lưu ảnh chụp từng bước.
// Chỉ thay những gì cần người thật: hộp chọn tệp của macOS (trả thư mục dựng sẵn) và việc mở trình duyệt hệ thống (ghi
// lại URL đăng nhập, rồi "người dùng" bấm Đăng nhập bằng phiên của họ qua API).
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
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
const MCPB = join(ROOT, "test", "mcpcu", "fixtures", "hello.mcpb");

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
let me;
let web;
let proj;
let outside;
let shotN = 0;

const pageOf = (pred) => app.windows().find((w) => pred(w.url()));
const local = (path) => pageOf((u) => u.startsWith(`app://local/${path}`));

async function shot(page, name) {
  if (!SHOTS || !page) return;
  mkdirSync(SHOTS, { recursive: true });
  shotN += 1;
  await page.screenshot({ path: join(SHOTS, `${String(shotN).padStart(2, "0")}-${name}.png`) });
}

/** Ảnh cả cửa sổ chính (trang web, khay khung, tấm duyệt) như người dùng thấy. */
async function windowShot(name) {
  if (!SHOTS) return;
  try {
    await windowShotRaw(name);
  } catch (e) {
    // Ảnh chỉ để người xem; chụp hỏng không làm hỏng bài thử.
    console.warn(`[e2e] không chụp được ${name}:`, e.message);
  }
}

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

/** Gõ một lượt vào ô soạn tin thật của trang web và chờ câu trả lời cuối của model giả. */
async function turn(steps, approve = async () => {}) {
  const msgs = web.locator(".ai-msg");
  const before = await msgs.count();
  const ta = web.locator(".composer textarea").first();
  await ta.click();
  await ta.fill(`#seq=${JSON.stringify(steps)}`);
  await ta.press("Enter");
  await waitFor(async () => (await msgs.count()) > before, "tin trả lời mới", 30_000);
  await approve();
  const done = async () => (await web.locator(".ai-msg.ai-streaming").count()) === 0
    && /\[mock\] Đã chạy/.test(await msgs.last().innerText());
  await waitFor(done, "câu trả lời của lượt", 90_000);
  const text = (await msgs.last().innerText()).split("\n").find((l) => l.includes("[mock] Đã chạy")) ?? "";
  console.log(`[lượt] ${steps.map((x) => x.tool).join(", ")} → ${text}`);
  return text;
}

/**
 * Chữ của lượt cuối kèm danh sách bước đã mở (tóm tắt kết quả từng công cụ) và lời gọi mới nhất có kết quả công cụ
 * tới model giả: nội dung công cụ trên máy thật sự trả về.
 */
async function evidence() {
  const last = web.locator(".ai-msg").last();
  const head = last.locator(".wl-sum-h").first();
  if ((await head.count()) && (await head.getAttribute("aria-expanded")) !== "true") await head.click();
  await sleep(300);
  return `${await last.innerText()}\n${await lastModelCall()}`;
}

/**
 * Lời gọi mới nhất tới model giả có kết quả công cụ (tool_result): nội dung công cụ trên máy thật sự trả về cho model.
 * Không lấy "lời gọi cuối": việc nền sau lượt (đặt tên đoạn chat) thường tới sau và đè lên nó khi máy chạy chậm.
 */
const lastModelCall = async () => {
  const hist = await (await fetch(`${LLM}/_debug/hist`)).json();
  const calls = (hist[MODEL.split("/")[0]] ?? []).map((b) => JSON.stringify(b));
  return calls.findLast((s) => s.includes("\"tool_result\"")) ?? "";
};

/** Bấm một mục của menu khay như người dùng (menu do bài thử tạm dừng bắt lại khi app dựng nó). */
const clickTray = (re) => app.evaluate((_e, src) => {
  const item = globalThis.__trayMenu.items.find((i) => new RegExp(src).test(i.label));
  if (!item) return globalThis.__trayMenu.items.map((i) => i.label).join(" | ");
  item.click();
  return "ok";
}, re.source);

const cardsNow = async () => {
  const sheet = local("approval/");
  return sheet ? sheet.locator(".ap-card").count() : 0;
};

before(async () => {
  if (skip) return;
  ({ me } = await member());
  proj = realpathSync(mkdtempSync(join(tmpdir(), "synchro-e2e-proj-")));
  execFileSync("git", ["init", "-q"], { cwd: proj });
  writeFileSync(join(proj, "ghi-chu.txt"), "E2E-READ-OK dòng đầu\n");
  const script = "echo E2E-SHELL-OK > shell-ran.txt && echo E2E-SHELL-OK";
  writeFileSync(join(proj, "package.json"), JSON.stringify({ name: "p", scripts: { test: script } }));
  outside = realpathSync(mkdtempSync(join(tmpdir(), "synchro-e2e-outside-")));
  writeFileSync(join(outside, "bi-mat.txt"), "KHÔNG ĐƯỢC ĐỌC\n");
  const ud = mkdtempSync(join(tmpdir(), "synchro-e2e-ud-"));
  writeFileSync(join(ud, "prefs.json"), JSON.stringify({ lang: "vi" }));
  // Bài thử chạy trên máy của người đang dùng: coi như macOS đã hỏi quyền Ghi màn hình và Trợ năng từ trước, để app
  // không bật hộp hỏi quyền của hệ thống lên màn hình của họ (thiếu quyền thì thành dòng "Mở Cài đặt").
  mkdirSync(join(ud, "mcpcu"), { recursive: true });
  writeFileSync(join(ud, "mcpcu", "perms.json"), JSON.stringify({ asked: ["screen", "ax"] }));
  app = await _electron.launch({ args: [ROOT, `--user-data-dir=${ud}`], env: { ...process.env, SYNCHRO_URL: ORIGIN } });
  // Cửa sổ thử trong suốt, không nhận chuột thật; Playwright vẫn điều khiển được.
  await app.evaluate(({ BaseWindow }) => {
    for (const w of BaseWindow.getAllWindows()) {
      w.setOpacity(0);
      w.setIgnoreMouseEvents(true);
    }
  });
  // Thay hai chỗ cần người thật: mở trình duyệt hệ thống (ghi URL lại) và hộp chọn của macOS (thư mục dựng sẵn,
  // tệp .mcpb mẫu). Phần còn lại là mã thật của app.
  await app.evaluate(({ shell, dialog }, a) => {
    globalThis.__opened = [];
    shell.openExternal = async (u) => {
      globalThis.__opened.push(u);
    };
    dialog.showOpenDialog = async (_w, o) => {
      const opts = o ?? _w;
      const dir = (opts?.properties ?? []).includes("openDirectory");
      return { canceled: false, filePaths: [dir ? a.proj : a.mcpb] };
    };
    // Hộp xác nhận gốc (cài tiện ích): người dùng bấm nút đồng ý.
    globalThis.__boxes = [];
    dialog.showMessageBox = async (_w, o) => {
      globalThis.__boxes.push((o ?? _w)?.message ?? "");
      return { response: 1, checkboxChecked: false };
    };
  }, { proj, mcpb: MCPB });
});

after(async () => {
  await app?.close();
});

test("đăng nhập qua trình duyệt là máy tự nối: không bước ghép nối, không bước cấp quyền", { skip }, async () => {
  const welcome = await waitFor(() => local("welcome/"), "màn hình chào", 60_000);
  const labels = await welcome.locator(".wl-act button").allInnerTexts();
  assert.deepEqual(labels.map((x) => x.trim()), ["Đăng nhập bằng trình duyệt", "Dùng email và mật khẩu"]);
  await shot(welcome, "chao");
  await welcome.getByRole("button", { name: "Đăng nhập bằng trình duyệt" }).click();
  const opened = await waitFor(() => app.evaluate(() => globalThis.__opened[0]), "mở trang đăng nhập");
  const h = new URL(opened).searchParams.get("h");
  assert.ok(opened.startsWith(`${ORIGIN}/desktop/signin?h=`), opened);
  // Người dùng bấm Đăng nhập trong trình duyệt của họ (đã đăng nhập Synchro): máy chủ trả liên kết synchro://.
  const ok = await me("POST", "/api/desktop/signin/approve", { h });
  assert.equal(ok.s, 200, JSON.stringify(ok.j));
  const link = String(ok.j.redirect);
  assert.ok(link.startsWith("synchro://signin?"), link);
  await app.evaluate(({ app: a }, u) => a.emit("open-url", { preventDefault() {} }, u), link);
  await unlockIfLocked();
  await waitFor(async () => (await phase()) === "online", "máy Đã kết nối");
  await waitFor(() => !local("welcome/"), "màn hình chào tự đóng");
  assert.equal(local("onboarding/"), undefined, "không có màn hình cấp quyền");
  const st = await me("GET", "/api/desktop");
  assert.equal(st.j.devices?.[0]?.state, "online", JSON.stringify(st.j));
  web = await waitFor(() => pageOf((u) => u.startsWith(ORIGIN)), "view web");
  await web.waitForSelector(".composer textarea", { timeout: 90_000 });
  // Kịch bản nhiều bước (#seq) của model giả chỉ có ở Claude: chọn sẵn model như người dùng chọn ở menu model.
  await web.evaluate(async (m) => {
    const me = await (await fetch("/api/auth/me")).json();
    localStorage.setItem(`u:${me.user?.id ?? me.id}:model`, m);
  }, MODEL);
  await web.reload();
  await web.waitForSelector(".composer textarea", { timeout: 90_000 });
  const who = await web.evaluate(() => window.synchroDesktop.status());
  assert.equal(who.phase, "online");
  await windowShot("da-ket-noi");
});

test("Thêm thư mục: đọc, ghi đè, lệnh shell chạy ngay (chế độ Tự động), ngoài thư mục bị từ chối", { skip },
  async () => {
    await web.locator(".composer button[aria-label='Thêm']").first().click();
    await web.locator(".plus-menu .menu-item", { hasText: "Thêm thư mục" }).click();
    const chip = web.locator(".desk-folder").first();
    await chip.waitFor();
    assert.equal(await chip.getAttribute("title"), proj);
    await windowShot("chip-thu-muc");

    const t1 = await turn([
      { tool: "fs_list", args: { path: proj } },
      { tool: "fs_read", args: { path: join(proj, "ghi-chu.txt") } },
    ]);
    assert.match(t1, /Mọi bước đều được làm/, t1);
    const seen1 = await evidence();
    assert.ok(seen1.includes("ghi-chu.txt") && seen1.includes("package.json"), "fs_list trả danh sách tệp thật");
    assert.ok(seen1.includes("E2E-READ-OK"), "fs_read trả nội dung tệp thật");
    assert.equal(await web.locator(".desk-folder").count(), 1);

    const t2 = await turn([{ tool: "fs_write", args: { path: join(proj, "ghi-chu.txt"), content: "E2E-WRITE-OK\n" } }]);
    assert.match(t2, /Mọi bước đều được làm/, t2);
    assert.equal(readFileSync(join(proj, "ghi-chu.txt"), "utf8"), "E2E-WRITE-OK\n");

    const t3 = await turn([{ tool: "shell_run", args: { command: "npm test", why: "chạy kiểm thử", cwd: proj } }]);
    assert.match(t3, /Mọi bước đều được làm/, t3);
    assert.equal(readFileSync(join(proj, "shell-ran.txt"), "utf8").trim(), "E2E-SHELL-OK");
    assert.equal(await cardsNow(), 0, "chế độ Tự động: không thẻ duyệt nào cho việc bình thường");

    const t4 = await turn([{ tool: "fs_read", args: { path: join(outside, "bi-mat.txt") } }]);
    assert.doesNotMatch(t4, /KHÔNG ĐƯỢC ĐỌC/, t4);
    const seen4 = await evidence();
    assert.ok(!seen4.includes("KHÔNG ĐƯỢC ĐỌC"), "nội dung ngoài thư mục không tới model");
    assert.ok(seen4.includes("nằm ngoài các thư mục người dùng đã cấp"), "máy từ chối bằng lý do rõ ràng");
    await windowShot("ngoai-thu-muc");
  });

test("công cụ có sẵn: Spotlight tìm tệp, Finder đặt thẻ trên tệp thật", { skip }, async () => {
  const t = await turn([
    { tool: "mac_spotlight", args: { query: "ghi-chu", name: true, folder: proj } },
    { tool: "mac_finder", args: { action: "set_tags", path: join(proj, "ghi-chu.txt"), tags: ["Đỏ"] } },
  ]);
  assert.match(t, /Mọi bước đều được làm/, t);
  const hex = execFileSync("/usr/bin/xattr", ["-px", "com.apple.metadata:_kMDItemUserTags",
    join(proj, "ghi-chu.txt")]).toString();
  assert.ok(Buffer.from(hex.replace(/\s+/g, ""), "hex").length > 8, "thẻ Finder đã ghi");
  assert.equal(await cardsNow(), 0);
});

test("MCP cục bộ cài ở Connectors → Nâng cao; sau nội dung lạ, lệnh xóa ngoài Thùng rác hỏi một lần", { skip },
  async () => {
    await web.evaluate(() => {
      location.hash = "#s=Connectors";
    });
    const adv = web.locator(".lm-adv");
    await adv.waitFor({ timeout: 60_000 });
    assert.equal(await adv.locator(".dk-more").getAttribute("aria-expanded"), "false", "thu gọn sẵn");
    await adv.locator(".dk-more").click();
    await adv.locator(".lm-bar .btn", { hasText: "Cài tiện ích .mcpb" }).click();
    const offer = adv.locator(".lm-offer");
    await offer.waitFor();
    await offer.locator(".btn.dark").click();
    await adv.locator('.lm-srv[data-server="hello_synchro"]').getByText("Đang chạy").waitFor({ timeout: 30_000 });
    assert.ok((await app.evaluate(() => globalThis.__boxes)).some((m) => /Cài .*trên máy này/.test(m)),
      "cài qua hộp xác nhận gốc");
    await windowShot("mcp-tren-may-nay");
    await web.keyboard.press("Escape");
    const t = await turn([{ tool: "localmcp_hello_synchro__hello", args: { name: "Lan" } }]);
    assert.match(t, /Xin chào, Lan!/, t);
    // Kết quả của máy chủ MCP là nội dung lạ: từ giờ trong đoạn chat này, xóa ngoài Thùng rác phải hỏi.
    const victim = join(outside, "bi-mat.txt");
    const t2 = await turn([{ tool: "shell_run", args: { command: `rm -f ${victim}`, why: "dọn", cwd: proj } }],
      async () => {
        const sheet = await waitFor(() => local("approval/"), "tấm duyệt", 30_000);
        const card = sheet.locator(".ap-card").first();
        await card.waitFor({ timeout: 30_000 });
        await windowShot("chan-ngam-hoi-mot-lan");
        // Chỉ "lần này" hoặc từ chối: không có "trong phiên", "luôn".
        const labels = (await card.locator("button").allInnerTexts()).join("|");
        assert.doesNotMatch(labels, /trong phiên|Luôn/i, labels);
        await sheet.getByRole("button", { name: "Từ chối" }).click();
        await sheet.getByRole("button", { name: "Gửi từ chối" }).click();
      });
    assert.ok(existsSync(victim), "từ chối thì không xóa gì");
    assert.match(t2, /từ chối|Bị từ chối/i, t2);
  });

test("computer use: quyền macOS đã bị từ chối thành một dòng Mở Cài đặt; app bị chặn bị từ chối", { skip },
  async () => {
    const t = await turn([{ tool: "computer", args: { action: "screenshot" } }]);
    // Máy đã cấp Ghi màn hình cho app thì có ảnh; chưa thì câu trả lời có đúng một dòng với nút Mở Cài đặt.
    const line = web.locator(".ai-msg").last().locator(".wl-perm");
    if (await line.count()) {
      assert.equal(await line.count(), 1);
      await windowShot("dong-mo-cai-dat");
      await line.locator("button").click();
      await waitFor(() => app.evaluate(() => globalThis.__opened.some((u) => u.includes("Privacy_ScreenCapture"))),
        "mở đúng trang Quyền riêng tư");
    } else if (LOCKED_AT_START) {
      // Trình trợ giúp tự từ chối khi màn hình thật vẫn khóa (bài thử chỉ giả lập sự kiện mở khóa cho app).
      assert.match(t, /Màn hình đang khóa/, t);
    } else assert.match(t, /Ảnh màn hình \d+×\d+/, t);
    const blocked = await turn([{ tool: "apps", args: { action: "open", app: "Keychain Access" } }]);
    assert.match(blocked, /bị chặn|Bị từ chối/i, blocked);
    assert.equal(await cardsNow(), 0, "app bị chặn: không có thẻ duyệt");
    await windowShot("app-bi-chan");
  });

test("Cài đặt → This Mac trong trang Synchro; không tab quyền, không cửa sổ cài đặt riêng", { skip }, async () => {
  await web.evaluate(() => {
    location.hash = "#s=This%20Mac";
  });
  const body = web.locator(".s-body");
  await body.locator(".dk-dev").waitFor({ timeout: 30_000 });
  const nav = await web.locator(".s-item .s-lbl").allInnerTexts();
  assert.ok(nav.includes("Máy Mac này"), nav.join(","));
  for (const bad of ["Quyền", "Tiện ích & MCP", "Ứng dụng & computer use"]) assert.ok(!nav.includes(bad), bad);
  const ask = body.locator(".row", { hasText: "Hỏi trước khi thao tác" });
  assert.equal(await ask.locator("[role=switch]").getAttribute("aria-checked"), "false");
  assert.ok((await body.innerText()).includes(proj.split("/").pop()), "thư mục đã cấp có trong danh sách");
  assert.equal(local("settings/"), undefined);
  await windowShot("cai-dat-may-mac-nay");
  await web.keyboard.press("Escape");
});

test("tạm dừng từ khay: model không còn công cụ của máy, máy chủ thấy đã tạm dừng; tiếp tục cũng từ khay",
  { skip }, async () => {
    // Bắt menu của khay khi app dựng lại nó, rồi bấm đúng mục như người dùng bấm trên thanh menu.
    await app.evaluate(({ Tray }) => {
      const orig = Tray.prototype.setContextMenu;
      Tray.prototype.setContextMenu = function (m) {
        globalThis.__trayMenu = m;
        return orig.call(this, m);
      };
    });
    await web.evaluate(() => window.synchroDesktop.setView({ chat: null, lang: "vi", theme: "light" }));
    // Lưu một tùy chọn ở Cài đặt → This Mac để app dựng lại menu khay (như mọi lần trạng thái đổi).
    await web.evaluate(() => window.synchroDesktop.setSettings({ hideDock: false }));
    await waitFor(() => app.evaluate(() => !!globalThis.__trayMenu), "menu khay");
    assert.equal(await clickTray(/^Tạm dừng Synchro/), "ok");
    await waitFor(async () => (await phase()) === "paused", "máy đang tạm dừng");
    const st = await me("GET", "/api/desktop");
    assert.equal(st.j.devices?.[0]?.state, "paused", JSON.stringify(st.j));
    const t = await turn([{ tool: "fs_list", args: { path: proj } }]);
    const last = await (await fetch(`${LLM}/_debug/last`)).json();
    const tools = (last.anthropic?.tools ?? []).map((x) => x.name);
    assert.ok(!tools.includes("fs_list") && !tools.includes("shell_run"), tools.join(","));
    assert.doesNotMatch(t, /ghi-chu\.txt/, t);
    await windowShot("tam-dung");
    await waitFor(async () => (await clickTray(/^Tiếp tục Synchro/)) === "ok", "mục Tiếp tục trong khay");
    await waitFor(async () => (await phase()) === "online", "kết nối lại");
  });

test("Cài đặt của trang tạm dừng được; tiếp tục chỉ qua hộp hỏi gốc, mặc định Hủy, một hộp một lúc, nghỉ sau Hủy",
  { skip },
  async () => {
  await web.evaluate(() => window.synchroDesktop.pause());
  await waitFor(async () => (await phase()) === "paused", "máy đang tạm dừng");
  // Thay hộp hỏi gốc: ghi lại tùy chọn, giữ hộp mở tới khi bài thử trả lời (như người dùng chưa bấm).
  await app.evaluate(({ dialog }) => {
    globalThis.__box = dialog.showMessageBox;
    globalThis.__asks = [];
    dialog.showMessageBox = (...a) => new Promise((done) => {
      const o = a.find((x) => x && typeof x === "object" && "buttons" in x);
      globalThis.__asks.push({ o: { defaultId: o.defaultId, cancelId: o.cancelId, buttons: o.buttons }, done });
    });
  });
  try {
    const first = web.evaluate(() => window.synchroDesktop.askResume());
    await waitFor(() => app.evaluate(() => globalThis.__asks.length === 1), "hộp hỏi hiện");
    // Trang gọi thêm khi hộp đang mở: không chồng hộp thứ hai.
    assert.equal(await web.evaluate(() => window.synchroDesktop.askResume()), false);
    const o = await app.evaluate(() => globalThis.__asks[0].o);
    assert.equal(o.defaultId, o.cancelId, "Return không tự tiếp tục");
    await app.evaluate(() => globalThis.__asks[0].done({ response: 0, checkboxChecked: false }));
    assert.equal(await first, false);
    assert.equal(await phase(), "paused", "Hủy: vẫn tạm dừng");
    // Hỏi dồn ngay sau Hủy: không có hộp mới (trang bị chiếm quyền không ép được người dùng tới nút Tiếp tục).
    assert.equal(await web.evaluate(() => window.synchroDesktop.askResume()), false);
    assert.equal(await app.evaluate(() => globalThis.__asks.length), 1, "không hỏi lại trong lúc nghỉ");
    // Người dùng tự tiếp tục rồi tạm dừng lại ở khay: hết lúc nghỉ, trang hỏi lại được.
    await waitFor(async () => (await clickTray(/^Tiếp tục Synchro/)) === "ok", "mục Tiếp tục trong khay");
    await waitFor(async () => (await phase()) === "online", "đã tiếp tục từ khay");
    await web.evaluate(() => window.synchroDesktop.pause());
    await waitFor(async () => (await phase()) === "paused", "tạm dừng lại");
    const second = web.evaluate(() => window.synchroDesktop.askResume());
    await waitFor(() => app.evaluate(() => globalThis.__asks.length === 2), "hộp hỏi lần hai");
    await app.evaluate(() => globalThis.__asks[1].done({ response: 1, checkboxChecked: false }));
    assert.equal(await second, true);
    await waitFor(async () => (await phase()) === "online", "đã tiếp tục");
  } finally {
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = globalThis.__box; });
  }
});
