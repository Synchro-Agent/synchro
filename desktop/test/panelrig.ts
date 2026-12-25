// Khung cục bộ (ui/panels/<tên>/) chạy trong Chrome ẩn cho kiểm thử: phục vụ trang như app://local và nối /ipc với đúng
// các hàm mà app đăng ký qua ShellHooks.ipc. Chỉ phần vận chuyển IPC là do bài thử đóng vai.
import { build } from "esbuild";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import type { Browser, Page } from "playwright-core";
import type { ShellHooks } from "../src/contracts";
import { tmpDir } from "./agent/helpers";

const ROOT = path.resolve(".");
export const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export const noChrome = fs.existsSync(CHROME) ? false : "không có Chrome";
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript",
  ".css": "text/css", ".woff2": "font/woff2" };
export type Handler = (p: unknown) => unknown;

export class PanelRig {
  readonly handlers = new Map<string, Handler>();
  /** Trang nhận sự kiện của tiến trình chính (push). */
  readonly pages: Page[] = [];
  private srv: http.Server | null = null;
  /** name: tên khung trong ui/panels, hay đường dẫn từ ui ("/dock"). */
  constructor(private name: string, chat: string) {
    this.handlers.set("panel:view", () => ({ chat }));
    this.handlers.set("panel:space", () => (chat.startsWith("code-") ? "levitate" : "chat"));
  }
  private get base() {
    return this.name.startsWith("/") ? this.name : `/panels/${this.name}`;
  }
  /** Phần ipc của ShellHooks: giữ hàm đã đăng ký, sự kiện đẩy tới mọi trang đang mở. */
  ipc(): ShellHooks["ipc"] {
    return { handle: (c, _v, f) => void this.handlers.set(c, f),
      send: (_v, c, p) => void this.push(c, p).catch((e: unknown) => console.warn(String(e))) };
  }
  push(channel: string, p: unknown) {
    return Promise.all(this.pages.map((x) => x.evaluate(([c, v]) =>
      (window as unknown as { __push(c: unknown, v: unknown): void }).__push(c, v), [channel, p])));
  }
  async serve() {
    const js = tmpDir("panel");
    const { base } = this;
    await build({ entryPoints: [path.join(ROOT, `ui${base}/main.ts`)], outfile: path.join(js, "main.js"), bundle: true,
      format: "esm", platform: "browser", target: "chrome140", logLevel: "warning" });
    const fileOf = (p: string) => p === `${base}/main.js` || p === `${base}/main.css` ? path.join(js, path.basename(p))
      : p === "/_shared/tokens.css" ? path.join(ROOT, "../app/_shell/tokens.css")
        : p.startsWith("/_shared/fonts/") ? path.join(ROOT, "../public/fonts", path.basename(p))
          : path.join(ROOT, "ui", p);
    this.srv = http.createServer(async (req, res) => {
      const p = new URL(req.url ?? "/", "http://x").pathname;
      if (p === "/ipc") {
        let raw = "";
        for await (const c of req) raw += String(c);
        const { channel, payload } = JSON.parse(raw) as { channel: string; payload: unknown };
        try {
          const v = await this.handlers.get(channel)!(payload);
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
    await new Promise<void>((r) => this.srv!.listen(0, "127.0.0.1", r));
  }
  async open(chrome: Browser, lang: "vi" | "en", theme: "light" | "dark", width: number): Promise<Page> {
    const ctx = await chrome.newContext({ viewport: { width, height: 760 }, colorScheme: theme });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => assert.fail(`trang lỗi: ${e.message}`));
    await page.addInitScript(({ lang: l, theme: th }) => {
      const subs = new Map<string, Set<(p: unknown) => void>>();
      const w = window as unknown as Record<string, unknown>;
      // Như preload thật: ngôn ngữ trên địa chỉ thắng ngôn ngữ lúc mở, rồi theo sự kiện shell:look.
      let now = new URLSearchParams(location.search).get("lang") ?? l;
      w.__push = (c: string, p: unknown) => {
        if (c === "shell:look") now = String(p);
        subs.get(c)?.forEach((f) => f(p));
      };
      w.synchroLocal = { platform: "darwin", lang: () => now, theme: () => th, openPort: () => "",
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
    await page.goto(`http://127.0.0.1:${(this.srv!.address() as AddressInfo).port}${this.base}/index.html`);
    return page;
  }
  close() {
    this.srv?.close();
  }
}
