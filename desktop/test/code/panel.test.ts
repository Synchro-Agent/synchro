// Khung Thay đổi trong Chrome ẩn, nối với lõi thật qua đúng các kênh app đăng ký (registerCodeChannels): bấm Giữ, Bỏ,
// Hoàn tác, Quay lại trên trang thì tệp thật trong repo tạm đổi đúng. Chỉ phần vận chuyển IPC là do bài thử đóng vai.
// CODE_SHOTS=<thư mục>: giữ ảnh hai giao diện, hai ngôn ngữ, ba bề ngang.
import { build } from "esbuild";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import test from "node:test";
import { chromium, type Page } from "playwright-core";
import { registerCodeChannels } from "../../src/code/channels";
import type { ShellHooks } from "../../src/contracts";
import { env, grant, testCore, tmpDir } from "../agent/helpers";

const ROOT = path.resolve(".");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const CHAT = "code-1733300000002";
const SHOTS = process.env.CODE_SHOTS;
const git = (cwd: string, ...a: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd }).toString();
const read = (...p: string[]) => fs.readFileSync(path.join(...p), "utf8");
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript",
  ".css": "text/css", ".woff2": "font/woff2" };
type Handler = (p: unknown) => unknown;

/** Phục vụ trang của khung như app://local, và nhận lời gọi kênh của trang ở /ipc. */
async function serve(handlers: Map<string, Handler>) {
  const js = tmpDir("panel");
  await build({ entryPoints: [path.join(ROOT, "ui/panels/diff/main.ts")], outfile: path.join(js, "main.js"),
    bundle: true, format: "esm", platform: "browser", target: "chrome140", logLevel: "warning" });
  const fileOf = (p: string) => p === "/panels/diff/main.js" ? path.join(js, "main.js")
    : p === "/_shared/tokens.css" ? path.join(ROOT, "../app/_shell/tokens.css")
      : p.startsWith("/_shared/fonts/") ? path.join(ROOT, "../public/fonts", path.basename(p)) : path.join(ROOT, "ui", p);
  const srv = http.createServer(async (req, res) => {
    const p = new URL(req.url ?? "/", "http://x").pathname;
    if (p === "/ipc") {
      let raw = "";
      for await (const c of req) raw += String(c);
      const { channel, payload } = JSON.parse(raw) as { channel: string; payload: unknown };
      try {
        const v = await handlers.get(channel)!(payload);
        res.end(JSON.stringify({ v: v ?? null }));
      } catch (e) {
        // Như Electron: lỗi của tiến trình chính tới trang kèm một câu tiếng Anh ở đầu.
        res.end(JSON.stringify({ e: `Error invoking remote method '${channel}': Error: ${(e as Error).message}` }));
      }
      return;
    }
    const f = fileOf(p);
    if (!fs.existsSync(f)) return void res.writeHead(404).end();
    res.writeHead(200, { "content-type": TYPES[path.extname(f)] ?? "text/plain" }).end(fs.readFileSync(f));
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}/panels/diff/index.html`, close: () => srv.close() };
}
const btn = (p: Page, name: string) => p.getByRole("button", { name, exact: true });

test("khung Thay đổi: giữ, bỏ, hoàn tác, quay lại", { skip: fs.existsSync(CHROME) ? false : "không có Chrome" },
  async () => {
    const t = testCore({ mode: "auto" });
    const dir = tmpDir("repo");
    const lines = Array.from({ length: 40 }, (_, i) => `dòng ${i + 1}`);
    fs.mkdirSync(path.join(dir, "src/giao-dien/thanh-phan"), { recursive: true });
    const main = path.join(dir, "src/giao-dien/thanh-phan/chinh.ts");
    fs.writeFileSync(main, `${lines.join("\n")}\n`);
    fs.writeFileSync(path.join(dir, "cu.txt"), "cũ\n");
    git(dir, "init", "-q", "-b", "main");
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "đầu");
    await grant(t.core, dir, "rw", CHAT);
    const handlers = new Map<string, Handler>([["panel:view", () => ({ chat: CHAT })]]);
    const pages: Page[] = [];
    const push = (channel: string, p: unknown) => Promise.all(pages.map((x) =>
      x.evaluate(([c, v]) => (window as unknown as { __push(c: unknown, v: unknown): void }).__push(c, v), [channel, p])));
    registerCodeChannels({ lang: () => "vi", mainWindow: () => null, web: () => null,
      ipc: { handle: (c: string, _v: string[], f: Handler) => void handlers.set(c, f),
        send: (_v: string, c: string, p: unknown) => void push(c, p).catch((e: unknown) => console.warn(String(e))) },
    } as unknown as ShellHooks, t.core);
    const srv = await serve(handlers);
    const chrome = await chromium.launch({ executablePath: CHROME, headless: true });
    const open = async (lang: "vi" | "en", theme: "light" | "dark", width: number) => {
      const ctx = await chrome.newContext({ viewport: { width, height: 760 }, colorScheme: theme });
      const page = await ctx.newPage();
      page.on("pageerror", (e) => assert.fail(`trang lỗi: ${e.message}`));
      await page.addInitScript(({ lang: l, theme: th }) => {
        const subs = new Map<string, Set<(p: unknown) => void>>();
        const w = window as unknown as Record<string, unknown>;
        w.__push = (c: string, p: unknown) => subs.get(c)?.forEach((f) => f(p));
        w.synchroLocal = { platform: "darwin", lang: () => l, theme: () => th, openPort: () => "",
          invoke: async (channel: string, payload: unknown) => {
            const r = await fetch("/ipc", { method: "POST", body: JSON.stringify({ channel, payload }) });
            const j = await r.json() as { v: unknown; e?: string };
            if (j.e) throw new Error(j.e);
            return j.v;
          },
          on: (c: string, f: (p: unknown) => void) => {
            const s = subs.get(c) ?? new Set();
            subs.set(c, s.add(f));
            return () => s.delete(f);
          } };
      }, { lang, theme });
      await page.goto(srv.url);
      return page;
    };
    const write = async (file: string, content: string, turn: string) => {
      const r = await t.core.invoke(env({ tool: "fs_write", conv: CHAT, turn, input: { path: file, content } }),
        new AbortController().signal, () => {});
      assert.ok(r.ok, JSON.stringify(r));
    };
    try {
      const p = await open("vi", "light", 420);
      pages.push(p);
      await p.getByText("Không có thay đổi nào chờ xem").waitFor();
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, "trong-vi-light.png") });

      const next = lines.slice();
      next[2] = "dòng 3 đã sửa, thêm một câu dài để thấy khung cuộn ngang được mà không vỡ bố cục của cả trang";
      next[30] = "dòng 31 đã sửa";
      await write(main, `${next.join("\n")}\n`, "t1");
      await write(path.join(dir, "moi.txt"), "mới\n", "t1");
      fs.rmSync(path.join(dir, "cu.txt"));
      await push("code:changed", { chat: CHAT });
      await p.getByText("3 tệp đã đổi").waitFor();
      await p.locator(".df-open", { hasText: "chinh.ts" }).click();
      await p.locator(".df-hunk").nth(1).waitFor();
      assert.equal(await p.locator(".df-hunk").count(), 2);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true,
        "dòng dài chỉ cuộn trong khối của nó");
      if (SHOTS) {
        for (const [l, th, w] of [["vi", "light", 420], ["vi", "dark", 420], ["en", "light", 320], ["en", "dark", 760]] as
          const) {
          const q = await open(l, th, w);
          await q.locator(".df-open", { hasText: "chinh.ts" }).click();
          await q.locator(".df-hunk").nth(1).waitFor();
          await q.screenshot({ path: path.join(SHOTS, `khung-${l}-${th}-${w}.png`) });
          await q.context().close();
        }
      }

      // Bỏ đoạn thứ nhất, giữ đoạn thứ hai.
      await p.locator(".df-hunk").nth(0).getByRole("button", { name: /^Bỏ/ }).click();
      await p.getByText("Đã bỏ một đoạn").waitFor();
      assert.ok(!read(main).includes("dòng 3 đã sửa") && read(main).includes("dòng 31 đã sửa"));
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, "hoan-tac-vi-light.png") });
      await btn(p, "Hoàn tác").click();
      await p.locator(".df-hunk").nth(1).waitFor();
      assert.ok(read(main).includes("dòng 3 đã sửa"));
      await p.locator(".df-hunk").nth(1).getByRole("button", { name: /^Giữ/ }).click();
      await p.waitForFunction(() => document.querySelectorAll(".df-hunk").length === 1);
      assert.ok(read(main).includes("dòng 31 đã sửa"), "giữ không đụng tới tệp");

      // Bỏ tệp đã xóa thì tệp trở lại; Bỏ hết thì tệp mới biến mất.
      await btn(p, "Bỏ cu.txt").click();
      await p.getByText("2 tệp đã đổi").waitFor();
      assert.equal(read(dir, "cu.txt"), "cũ\n");
      await btn(p, "Bỏ hết").click();
      await p.getByText("Không có thay đổi nào chờ xem").waitFor();
      assert.ok(!fs.existsSync(path.join(dir, "moi.txt")));
      assert.ok(read(main).includes("dòng 31 đã sửa") && !read(main).includes("dòng 3 đã sửa"), "phần đã giữ còn nguyên");

      // Lượt khác: tệp đổi sau lúc vẽ thì lời bấm cũ bị từ chối, trang tải lại chứ không bỏ nhầm đoạn khác.
      await write(path.join(dir, "cu.txt"), "một\n", "t2");
      await push("code:changed", { chat: CHAT });
      await p.locator(".df-open", { hasText: "cu.txt" }).click();
      await p.locator(".df-hunk").first().waitFor();
      fs.writeFileSync(path.join(dir, "cu.txt"), "hai\n");
      await p.locator(".df-hunk").first().getByRole("button", { name: /^Bỏ/ }).click();
      await p.getByText("Tệp vừa thay đổi. Xem lại rồi thử lần nữa.").waitFor();
      assert.equal(read(dir, "cu.txt"), "hai\n");

      await p.getByText("Quay lại trước đó").click();
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, "diem-vi-light.png") });
      await p.locator(".df-points .row", { hasText: "Trước lượt làm việc" }).last()
        .getByRole("button", { name: "Quay lại" }).click();
      await p.getByText("Đã quay lại").waitFor();
      assert.equal(read(main), `${lines.join("\n")}\n`);

      // Trang mở đoạn chat thường: khung nói phải mở phiên, không giữ danh sách của phiên trước.
      await push("panel:view", { chat: "17" });
      await p.getByText("Chưa mở thư mục").waitFor();
      assert.throws(() => handlers.get("code:list")!({ chat: "17" }), /Phiên không hợp lệ/);
      assert.throws(() => handlers.get("code:drop")!({ chat: CHAT }), /Phần thay đổi không hợp lệ/);
    } finally {
      await chrome.close();
      srv.close();
      await t.close();
    }
  });
