// Các khung Mac nằm cạnh Levitate giữ nguyên chữ và icon khi giao diện chung của Synchro đổi: mở từng khung trong
// Chrome ẩn với dữ liệu mẫu, đo mọi loại phần tử (tests/lib/looksig.mjs) rồi so với look.json cạnh tệp này,
// sáng và tối.
// LOOK_SHOTS=<thư mục>: giữ ảnh từng trạng thái. UPDATE=1: ghi lại bản mẫu, chỉ khi chủ ý đổi giao diện khung trong
// Levitate.
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { chromium, type Page } from "playwright-core";
import { addState, CAPTURE, diffLook, type LookKinds, saveLook } from "../../../tests/lib/looksig.mjs";
import { CHROME, type Handler, noChrome, PanelRig } from "../panelrig";

const CHAT = "code-1733300000021";
const BASE = path.join(process.env.SYNCHRO_DESKTOP_ROOT!, "test/levitate/look.json");
const AT = 1_733_300_000_000;
const ROOT = "/Users/demo/ung-dung";

const HTML = `<!doctype html><style>:root{--nen:#f5efe6;--muc:#1b3a2f}</style><h1 class="to">Về chúng tôi</h1>`;
const DOT = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const PICK = { tag: "h1", id: "", cls: ["to"], at: HTML.indexOf("<h1"), same: 1, texts: ["Về chúng tôi"], path: [0],
  up: [{ tag: "body", id: "", cls: [], nth: 0, of: 1 }], prev: "", next: "", nth: 0, of: 2, attrs: {}, inline: {},
  css: { color: "rgb(27, 58, 47)", "font-size": "40px", "font-weight": "500", "font-family": "Georgia, serif",
    "line-height": "48px", "letter-spacing": "normal", "text-align": "left", "background-color": "rgba(0, 0, 0, 0)",
    opacity: "1" }, rect: { x: 0, y: 0, w: 400, h: 48 }, html: "<h1>", url: "/", vw: 480, dark: false };
/** Khung Xem trước đang mở trang nào chưa; bước cuối trả lại như lúc đầu cho lượt nền tối. */
let seen = false;
const site = (open: boolean) => ({ url: open ? "synchro-site://a/b/trang/gioi-thieu.html" : "", title: "",
  loading: false, back: false, fwd: false, error: "", dead: false, size: "fit", own: 0, look: "auto",
  slides: { n: open ? 5 : 0, cur: 1 }, file: open ? "trang/gioi-thieu.html" : "", errors: [] });

type Step = [state: string, act: (p: Page) => Promise<unknown>];
type Panel = { name: string; on: Record<string, Handler>; ready: string; steps?: Step[] };
const click = (sel: string) => (p: Page) => p.locator(sel).first().click();

const tab = (id: string, more: object = {}) => ({ id, title: "zsh", chat: CHAT, cwd: ROOT, busy: false, program: "zsh",
  atPrompt: true, mode: "osc", alive: true, shell: "zsh", model: false, ...more });
const files = [{ path: "src/giao-dien/chinh.ts", state: "edit", add: 4, del: 1, binary: false },
  { path: "moi.txt", state: "new", add: 1, del: 0, binary: false },
  { path: "cu.png", state: "gone", add: 0, del: 0, binary: true }];
const dest = { id: "id=1", kind: "sim", platform: "iOS Simulator", name: "iPhone 17", os: "26.0", udid: "U1",
  booted: true };
const xcode = { env: { state: "ok", version: "26.0" }, root: ROOT,
  projects: [{ path: `${ROOT}/App.xcodeproj`, name: "App", kind: "project" }], project: `${ROOT}/App.xcodeproj`,
  schemes: ["App"], configs: ["Debug", "Release"], dests: [dest], noRuntime: true, old: true,
  pick: { scheme: "App", config: "Debug", dest: "id=1" },
  job: { id: "j1", action: "test", state: "failed", project: `${ROOT}/App.xcodeproj`, scheme: "App", config: "Debug",
    dest, tab: "t1", at: AT, ended: AT + 9000, hint: "Mở khóa điện thoại rồi thử lại.",
    tests: { passed: 3, failed: 1, skipped: 1 }, problems: [
      { kind: "error", message: "Cannot find 'x' in scope", file: `${ROOT}/App/Main.swift`, line: 12, col: 3 },
      { kind: "test", message: "XCTAssertEqual failed", where: "AppTests.testSum" },
      { kind: "warning", message: "Unused variable", file: `${ROOT}/App/Main.swift`, line: 3 }] } };
const ent = (dir: string, ...list: [string, boolean][]) => ({ more: 2, at: AT,
  list: list.map(([name, d]) => ({ name, dir: d, path: `${dir}/${name}` })) });

const PANELS: Panel[] = [
  { name: "terminal", ready: ".tm-tabs button", on: {
    "terminal:tabs": () => [tab("t1"), tab("t2", { program: "node", busy: true, atPrompt: false }),
      tab("t3", { alive: false })],
    "terminal:folder": () => ROOT, "terminal:resize": () => null, "terminal:scrollback": () => "",
    "terminal:hosts": () => [{ name: "may-chu", host: "10.0.0.2", user: "demo", port: "22" }],
  }, steps: [["SSH", click(".tm-ssh button")]] },
  { name: "diff", ready: ".df-file", on: {
    "code:status": () => ({ folder: { id: "f1", name: "ung-dung", path: ROOT, mode: "rw" }, git: true, branch: "main",
      files: 3, add: 5, del: 1 }),
    "code:list": () => files, "code:points": () => [{ id: "p1", at: AT, label: "Trước lượt 1" }],
    "code:drop": () => null,
    "code:patch": (p) => ({ path: (p as { file: string }).file, binary: false, hunks: [{ id: "h1",
      head: "@@ -1,2 +1,3 @@", lines: [" a", "-b", "+c", "\\ No newline at end of file"] }] }),
  }, steps: [["mở một tệp", click(".df-open")], ["vừa bỏ một đoạn", click(".df-hunk .btn")]] },
  { name: "files", ready: ".fp-row", on: {
    "files:roots": () => ({ draft: `${ROOT}-nhap`, grants: [
      { id: "g1", root: ROOT, name: "ung-dung", mode: "rw", scope: "chat" },
      { id: "g2", root: "/Users/demo/tai-lieu", name: "tai-lieu", mode: "ro", scope: "chat" }] }),
    "files:list": (p) => ent((p as { path: string }).path, ["src", true], ["ghi-chu.md", false]),
    "files:backups": () => [{ id: "b1", orig: `${ROOT}/a.ts`, copy: "/x", at: AT, op: "overwrite", chat: CHAT }],
    "files:watch": () => null,
    // Khung soát đĩa mỗi 2 giây; thiếu lời đáp này thì máy chậm chụp phải dòng báo lỗi.
    "files:stat": (p) => (p as { paths: string[] }).paths.map(() => AT),
    "files:read": (p) => ({ path: (p as { path: string }).path, text: "Chào\n", rev: "r1", at: AT, writable: true,
      secret: false }),
  }, steps: [["mở bản sao", click(".fp-copies summary")], ["menu của tệp", click(".fp-row .fp-more")],
    ["đang sửa một tệp", async (p) => {
      await p.keyboard.press("Escape");
      await p.locator(".fp-name", { hasText: "ghi-chu.md" }).first().click();
    }]] },
  { name: "preview", ready: ".xc-empty", on: {
    "preview:view": () => site(seen),
    "preview:servers": () => [{ url: "http://localhost:3000", name: "node", dir: "ung-dung" }],
    "preview:pages": () => [{ root: ROOT, pages: [{ path: "trang/gioi-thieu.html", at: AT },
      { path: "anh/bia.png", at: AT - 60_000 }], dev: ["npm run dev"] }],
    "preview:go": () => { seen = true; return site(true); }, "preview:stage": () => null, "preview:snap": () => null,
      "preview:tell": () => null,
    "preview:edit": () => ({ page: "trang/gioi-thieu.html" }),
    "preview:sources": () => ({ more: false, files: [{ path: "trang/gioi-thieu.html", text: HTML }] }),
    "preview:read": () => ({ text: HTML, rev: "r1" }),
    "preview:versions": () => [{ id: "v1", at: AT, label: "Trước khi chỉnh trên trang" }],
    "preview:compare": () => ({ before: DOT, after: DOT, w: 640, h: 400 }),
  }, steps: [["trang đang mở", click(".pv-files button")], ["các bản", click("button[title='Các bản']")],
    ["so hai bản", click(".pv-row")], ["về bản hiện tại", click(".pv-vh .xc-ib")],
    ["đang chỉnh", click("button:has-text('Chỉnh')")],
    ["chọn một phần", async (p) => {
      await p.evaluate((m) => (window as unknown as { __push(c: string, v: unknown): void }).__push("preview:said", m),
        { chat: CHAT, m: { t: "pick", pick: PICK } });
      await p.locator(".vx-texts textarea").waitFor();
    }], ["giao diện chung", async (p) => {
      await p.locator("[role=tab]", { hasText: "Giao diện" }).click();
      seen = false;
    }]] },
  { name: "simulator", ready: "#tab-device", on: {
    "xcode:view": () => xcode, "xcode:log": () => "** TEST FAILED **\n",
    "xcode:bridge": () => ({ phase: "off", tools: 0 }),
    "xcode:code": () => ({ from: 11, lines: ["let a = 1", "print(x)", "}"] }),
    "sim:frame": () => null,
    "sim:view": () => ({ list: [{ udid: "U1", name: "iPhone 17", os: "26.0", booted: true, family: "iPhone" }],
      phones: [], udid: "U1", driver: { phase: "ready" }, rec: null, look: null, lock: true }),
  }, steps: [["thẻ Dự án", click("#tab-build")], ["xem một lỗi", click(".xc-row[aria-expanded]")], ["cảnh báo",
    click(".xc-warns summary")],
    ["nhật ký", click("button[aria-expanded]:has-text('Nhật ký')")]] },
  { name: "computer", ready: ".k-title", on: {
    "mcpcu:cu.state": () => ({ state: { active: false, stopped: "panel" },
      perms: { screen: false, ax: true, asked: ["screen"] } }),
  }, steps: [["đang điều khiển", (p) => p.evaluate((at) => (window as unknown as {
    __push(c: string, v: unknown): void }).__push("mcpcu:cu.feed", { shot: null, state: { active: true, stopped: null },
    items: [{ at, action: "click", text: "Bấm nút Lưu", ok: true }, { at, action: "type", text: "Gõ chữ", ok: false }],
  }), AT)]] },
  { name: "/dock", ready: ".dk-title", on: {
    "shell:state": () => ({ lang: "vi", dark: false, phase: "online", server: "", testServer: false, panel: "terminal",
      panels: [{ id: "terminal", title: "Terminal", icon: "" }],
      hotkeys: { quick: "", pause: "", quickOk: true, pauseOk: true } }),
  } },
];

test("khung Mac cạnh Levitate: chữ và icon giữ nguyên", { skip: noChrome, timeout: 300_000 }, async () => {
  const chrome = await chromium.launch({ executablePath: CHROME, headless: true });
  const got: Record<string, LookKinds> = {};
  try {
    for (const x of PANELS) {
      const rig = new PanelRig(x.name, CHAT);
      for (const [c, f] of Object.entries(x.on)) rig.handlers.set(c, f);
      // Luồng hình của iPhone sống: cổng mở mà chưa có khung nào, khung vẽ phần vỏ và nút của nó.
      rig.ipc().onPort("sim:live", [], () => {});
      await rig.serve();
      try {
        for (const theme of ["light", "dark"] as const) {
          const kinds: LookKinds = got[`${x.name.replace("/", "")}-${theme}`] = {};
          const p = await rig.open(chrome, "vi", theme, 480);
          const snap = async (state: string) => {
            await p.waitForTimeout(300);
            addState(kinds, await p.evaluate(CAPTURE), state);
            if (process.env.LOOK_SHOTS) await p.screenshot({ path: path.join(process.env.LOOK_SHOTS,
              `${x.name.replace("/", "")}-${theme}-${state}.png`) });
          };
          await p.locator(x.ready).first().waitFor();
          await p.waitForSelector("html[data-space=levitate]");
          await p.waitForLoadState("networkidle");
          await snap("mới mở");
          for (const [state, act] of x.steps ?? []) {
            await act(p);
            await snap(state);
          }
          await p.context().close();
        }
      } finally {
        rig.close();
      }
    }
  } finally {
    await chrome.close();
  }
  if (process.env.UPDATE === "1") return void console.log(saveLook(BASE, got));
  const bad = Object.entries(diffLook(BASE, got)).flatMap(([run, l]) => l.map((s) => `${run}: ${s}`));
  assert.equal(bad.length, 0, `${bad.length} chỗ khác bản mẫu\n${bad.slice(0, 30).join("\n")}`);
});
