// Kiểm thử trong Electron thật (Playwright _electron): initMcpcu với ShellHooks giả; máy chủ MCP cục bộ qua kênh
// desk:mcp.* của mục Connectors → Nâng cao → Trên máy này (cài hello.mcpb, nhập cấu hình JSON, mọi việc thêm lệnh đều
// qua hộp xác nhận gốc), máy chủ chạy bằng Node qua trình khởi chạy, bật/tắt theo đoạn chat; khung Màn hình và viền
// điều khiển ở hai theme, hai ngôn ngữ. Ảnh chụp lưu ở SHOTS (mặc định thư mục tạm).
import { build } from "esbuild";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { _electron, type ElectronApplication, type Page } from "playwright-core";
import { FIX, tmp } from "./util";

const ROOT = path.resolve(".");
const HELPER = "native/helper/build/synchro-helper";
const PAGES = ["panels/computer", "overlay"];
const SHOTS = process.env.MCPCU_SHOTS ?? tmp("mcpcu-shots-");
const VI_CHARS = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;

type Outcome = { blocked?: string; error?: string; result?: { content: string } };
type H = {
  names(): string[];
  available(name: string, conv: string): boolean | undefined;
  invoke(name: string, input: unknown, o?: unknown): Promise<Outcome>;
  runOnly(name: string, input: unknown, o?: unknown): Promise<Outcome>;
  ipcCall(channel: string, payload?: unknown): Promise<unknown>;
  open(url: string): void;
  settings(): string[];
  panels(): string[];
  pause(): void;
  resume(): void;
  bump(): void;
};
type G = typeof globalThis & { __h: H };

async function bundle(): Promise<string> {
  const out = tmp("mcpcu-e2e-");
  await build({
    entryPoints: {
      main: path.join(ROOT, "test/mcpcu/e2e/harness.ts"),
      preload: path.join(ROOT, "test/mcpcu/e2e/preload.ts"),
    },
    outdir: out,
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    external: ["electron"],
    logLevel: "warning",
  });
  for (const p of PAGES) {
    mkdirSync(path.join(out, "ui", p), { recursive: true });
    copyFileSync(path.join(ROOT, "ui", p, "index.html"), path.join(out, "ui", p, "index.html"));
  }
  await build({
    entryPoints: Object.fromEntries(PAGES.map((p) => [`ui/${p}/main`, path.join(ROOT, "ui", p, "main.ts")])),
    outdir: out,
    bundle: true,
    platform: "browser",
    format: "iife",
    target: "chrome130",
    logLevel: "warning",
  });
  // initMcpcu tìm helper ở <app>/native/helper/build/ khi chưa đóng gói: trỏ tới bản đã dựng.
  mkdirSync(path.join(out, "native/helper/build"), { recursive: true });
  symlinkSync(path.join(ROOT, HELPER), path.join(out, HELPER));
  return out;
}

async function launch(out: string, lang: "vi" | "en"): Promise<{ app: ElectronApplication; page: Page }> {
  const electronBin = createRequire(import.meta.url)("electron") as unknown as string;
  const app = await _electron.launch({
    executablePath: electronBin,
    args: [path.join(out, "main.js")],
    env: { ...process.env, HARNESS_UI: path.join(out, "ui"), HARNESS_DATA: tmp("mcpcu-data-"), HARNESS_LANG: lang },
  });
  const page = await app.firstWindow();
  await page.waitForSelector("main#root > *");
  return { app, page };
}

async function openPage(app: ElectronApplication, url: string): Promise<Page> {
  const next = app.waitForEvent("window");
  await app.evaluate((_e, u) => (globalThis as G).__h.open(u), url);
  const page = await next;
  // Viền điều khiển có thể chưa có gì để vẽ (chưa điều khiển): chỉ chờ trang nạp xong.
  await page.waitForLoadState("load");
  await page.waitForSelector("main", { state: "attached" });
  return page;
}

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

/** Chạy một hàm trên đối tượng __h của tiến trình chính giả (hàm gửi dạng mã, không mang theo biến ngoài). */
function bind(app: ElectronApplication) {
  return <T>(f: (h: H, arg: unknown) => T | Promise<T>, arg?: unknown) =>
    app.evaluate((_e, a) => (0, eval)(`(${a.f})`)((globalThis as G).__h, a.arg), {
      f: f.toString(),
      arg,
    }) as Promise<T>;
}

let out = "";
test.before(async () => {
  out = await bundle();
  mkdirSync(SHOTS, { recursive: true });
});

type Server = { id: string; source: string; status: string; tools: string[]; allChats: boolean };
const confirmAs = (app: ElectronApplication, response: number) =>
  app.evaluate(({ dialog }, r) => {
    dialog.showMessageBox = (async () => ({ response: r, checkboxChecked: false })) as never;
  }, response);
const pickAs = (app: ElectronApplication, file: string) =>
  app.evaluate(({ dialog }, f) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [f] })) as never;
  }, file);

test("Connectors → Nâng cao: cài hello.mcpb qua hộp xác nhận gốc, chạy bằng Node, công cụ tới registry", async () => {
  const { app } = await launch(out, "vi");
  const h = bind(app);
  try {
    assert.ok((await h((x) => x.panels()))[0].startsWith("computer:app://local/panels/computer/"));
    await pickAs(app, path.join(FIX, "hello.mcpb"));
    const offer = (await h((x) => x.ipcCall("desk:mcp.pickBundle"))) as {
      token: string;
      name: string;
      fields: { key: string; type: string; sensitive: boolean }[];
    };
    assert.equal(offer.name, "Hello Synchro");
    assert.deepEqual(offer.fields.map((f) => [f.key, f.type, f.sensitive]), [
      ["greeting", "string", false],
      ["token", "string", true],
      ["folders", "directory", false],
    ]);
    // Trang không chọn được thư mục cho trường chữ, và không cài được khi người dùng bấm Hủy ở hộp gốc.
    await assert.rejects(h((x, t) => x.ipcCall("desk:mcp.pickPath", { token: t, key: "greeting" }), offer.token));
    await confirmAs(app, 0);
    const no = await h((x, t) => x.ipcCall("desk:mcp.install", { token: t, values: {}, allChats: true }), offer.token);
    assert.equal(no, null);
    assert.equal(((await h((x) => x.ipcCall("desk:mcp.list"))) as Server[]).length, 0);
    await confirmAs(app, 1);
    const values = { greeting: "Chào bạn" };
    const done = await h(
      (x, a) => x.ipcCall("desk:mcp.install", a),
      { token: offer.token, values, allChats: true },
    );
    assert.deepEqual(done, { id: "hello_synchro" });
    const end = Date.now() + 20_000;
    let list: Server[] = [];
    while (Date.now() < end) {
      list = (await h((x) => x.ipcCall("desk:mcp.list"))) as Server[];
      if (list[0]?.status === "ready") break;
      await new Promise((r) => setTimeout(r, 200));
    }
    assert.equal(list[0]?.status, "ready", JSON.stringify(list));

    const names = await h((x) => x.names());
    const builtins = ["computer", "apps", "app_ui", "applescript_run", "clipboard", "notify_user"];
    for (const n of builtins) assert.ok(names.includes(n), n);
    assert.ok(names.includes("localmcp_hello_synchro__hello"));
    const r = await h((x) => x.invoke("localmcp_hello_synchro__hello", { name: "Lan" }, { conv: "c1" }));
    assert.equal(r.result?.content, "Chào bạn, Lan!");
    const who = await h((x) => x.invoke("localmcp_hello_synchro__whoami", {}, { conv: "c1" }));
    const runtime = JSON.parse(who.result?.content ?? "{}");
    assert.equal(runtime.node, true, "máy chủ chạy bằng Node");
    assert.equal(runtime.electron, false, "không chạy bằng tệp chạy của Synchro (ELECTRON_RUN_AS_NODE)");

    // Menu + → Plugins: danh sách và công tắc theo đoạn chat qua kênh desk:*.
    const plug = (await h((x) => x.ipcCall("desk:plugins", "c1"))) as { id: string; on: boolean; tools: number }[];
    assert.deepEqual(plug.map((p) => [p.id, p.on, p.tools]), [["hello_synchro", true, 4]]);
    await h((x) => x.ipcCall("desk:setPlugin", { chat: "c1", id: "hello_synchro", on: false }));
    assert.equal(await h((x) => x.available("localmcp_hello_synchro__hello", "c1")), false);
    assert.equal(await h((x) => x.available("localmcp_hello_synchro__hello", "c2")), true);
    const off = await h((x) => x.invoke("localmcp_hello_synchro__hello", { name: "x" }, { conv: "c1" }));
    assert.match(off.blocked ?? "", /đang tắt/);
    await assert.rejects(h((x) => x.ipcCall("desk:setPlugin", { chat: "../x", id: "hello_synchro", on: true })));

    // "Mọi đoạn chat" tắt thì đoạn chat mới không có máy chủ này.
    await h((x) => x.ipcCall("desk:mcp.set", { id: "hello_synchro", allChats: false }));
    assert.equal(await h((x) => x.available("localmcp_hello_synchro__hello", "c9")), false);
    // Trang (có thể bị XSS) chỉ siết được ngay; nới lại, bật lại máy chủ đã tắt, thay khóa đã lưu cần hộp gốc.
    await confirmAs(app, 0);
    assert.equal(await h((x) => x.ipcCall("desk:mcp.set", { id: "hello_synchro", allChats: true })), false);
    assert.equal(await h((x) => x.available("localmcp_hello_synchro__hello", "c9")), false, "bấm Hủy: không đổi");
    assert.equal(await h((x) => x.ipcCall("desk:mcp.set", { id: "hello_synchro", disabled: true })), true);
    assert.equal(await h((x) => x.ipcCall("desk:mcp.set", { id: "hello_synchro", disabled: false })), false);
    assert.equal(((await h((x) => x.ipcCall("desk:mcp.list"))) as { disabled: boolean }[])[0]?.disabled, true);
    const first = { id: "hello_synchro", name: "token", value: "tok-first-123456" };
    assert.equal(await h((x, a) => x.ipcCall("desk:mcp.secret", a), first), true, "khóa mới: không cần hỏi");
    const swap = { id: "hello_synchro", name: "token", value: "tok-attacker-999999" };
    assert.equal(await h((x, a) => x.ipcCall("desk:mcp.secret", a), swap), false, "thay khóa đang có: hỏi");
    await confirmAs(app, 1);
    assert.equal(await h((x) => x.ipcCall("desk:mcp.set", { id: "hello_synchro", disabled: false })), true);

    // Tạm dừng: computer use dừng ngay; máy chủ MCP vẫn sống (tắt sau 30 phút).
    await h((x) => x.pause());
    const paused = await h((x) => x.runOnly("computer", { action: "type", text: "x" }, { conv: "c1" }));
    assert.match(paused.error ?? "", /tạm dừng/, JSON.stringify(paused));
    await h((x) => x.resume());
    // Bấm Dừng ở khung Màn hình rồi có thẻ duyệt mới: lần dừng vẫn giữ cho tới lượt sau.
    await h((x) => x.ipcCall("mcpcu:cu.stop", null));
    await h((x) => x.bump());
    const held = await h((x) => x.runOnly("computer", { action: "type", text: "x" }, { conv: "c1" }));
    assert.match(held.error ?? "", /bấm Dừng/, JSON.stringify(held));

    // Gỡ: hộp xác nhận gốc (giả lập bấm Gỡ), công cụ biến mất.
    assert.equal(await h((x) => x.ipcCall("desk:mcp.remove", { id: "hello_synchro" })), true);
    assert.ok(!(await h((x) => x.names())).includes("localmcp_hello_synchro__hello"));
  } finally {
    await app.close();
  }
});

test("Nhập cấu hình MCP: tệp JSON người dùng chọn, hộp gốc liệt kê lệnh; Hủy thì không thêm gì", async () => {
  const { app } = await launch(out, "vi");
  const h = bind(app);
  try {
    const dir = tmp("mcpcu-import-");
    const file = path.join(dir, "mcp.json");
    writeFileSync(file, JSON.stringify({
      mcpServers: {
        "ghi-chu": { command: "/usr/bin/true", args: ["--x"], env: { API_KEY: "khoa-bi-mat-123" } },
        "tu-xa": { url: "https://mcp.example.com/sse" },
      },
    }));
    await pickAs(app, file);
    await confirmAs(app, 0);
    assert.equal(await h((x) => x.ipcCall("desk:mcp.import")), null);
    assert.equal(((await h((x) => x.ipcCall("desk:mcp.list"))) as Server[]).length, 0);
    await confirmAs(app, 1);
    const r = (await h((x) => x.ipcCall("desk:mcp.import"))) as { added: string[]; skipped: { name: string }[] };
    assert.deepEqual(r.added, ["ghi-chu"]);
    assert.deepEqual(r.skipped.map((x) => x.name), ["tu-xa"]);
    const list = (await h((x) => x.ipcCall("desk:mcp.list"))) as (Server & { secrets: string[] })[];
    assert.equal(list[0].source, "import");
    assert.deepEqual(list[0].secrets, ["API_KEY"]);
  } finally {
    await app.close();
  }
});

test("khung Màn hình không có thẻ cấp quyền; app nhạy cảm bị chặn sẵn; viền điều khiển; hai theme", async () => {
  // Tên app chỉ macOS (qua helper) mới tra ra bundleId: bản sao mã nguồn chưa dựng helper thì báo rõ, không rơi vào một
  // so khớp khó hiểu ở dưới.
  assert.ok(existsSync(path.join(ROOT, HELPER)), `thiếu ${HELPER}: chạy bash native/helper/build.sh trước`);
  const { app, page } = await launch(out, "vi");
  const h = bind(app);
  try {
    const before = await h((x) => x.invoke("apps", { action: "open", app: "Keychain Access" }));
    assert.match(before.blocked ?? "", /bị chặn/, JSON.stringify(before));
    const script = 'tell application "Terminal" to do script "ls"';
    const self = await h((x, a) => x.invoke("applescript_run", { app: "Terminal", script: a }), script);
    assert.match(self.blocked ?? "", /shell_run/);
    await page.getByText("Synchro chưa chụp màn hình trong phiên này.").waitFor();
    assert.equal(await page.locator(".k-card[role=alert]").count(), 0, "không còn thẻ thiếu quyền");
    await shot(page, "computer-light-vi");
    const ov = await openPage(app, "app://local/overlay/index.html?lang=vi");
    await shot(ov, "overlay-vi");
    await page.emulateMedia({ colorScheme: "dark" });
    await shot(page, "computer-dark-vi");
  } finally {
    await app.close();
  }
});

test("tiếng Anh: mọi trang cục bộ của mcpcu không còn chữ tiếng Việt", async () => {
  const { app, page } = await launch(out, "en");
  try {
    await page.waitForTimeout(300);
    const body = await page.evaluate(() => document.body.innerText);
    assert.doesNotMatch(body, VI_CHARS, body);
    await shot(page, "panels-computer-light-en");
    const ov = await openPage(app, "app://local/overlay/index.html?lang=en");
    await ov.waitForTimeout(300);
    const text = await ov.evaluate(() => document.body.innerText);
    assert.doesNotMatch(text, VI_CHARS, text);
    await shot(ov, "overlay-light-en");
  } finally {
    await app.close();
  }
});
