// App thật tối thiểu cho kiểm thử khung Xem trước: cửa sổ, khung, trang, và một máy chủ dev thật trong thư mục dự án.
import { build } from "esbuild";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { _electron } from "playwright-core";
import { tmpDir } from "../agent/helpers";

const ROOT = path.resolve(".");
const SHOTS = process.env.PREVIEW_SHOTS ?? "";
export const bundle = () => void execFileSync(process.execPath, ["scripts/bundle.mjs"], { cwd: ROOT,
  stdio: "inherit" });

export type Out = { content: string; isError?: boolean; images?: { data: string }[]; taint?: boolean;
  perms: { cls: string; key: string; title: string }[] };
type T = { sent: { text: string; chat: string }[]; win: Electron.BaseWindow; view(c: string | null): void;
  mode(m: "ro" | "rw"): void;
  look(a: [boolean, number]): void; available(n: string): boolean; tool(n: string, i: unknown): Promise<Out>;
  panels: { showPanel(id: string): boolean; hidePanel(): void; panelOpen(): string | null } };
type G = { __t: T };

/** App thật với một trang do máy chủ dev thật (tiến trình riêng, chạy trong thư mục dự án) trả về. */
export async function rig(lang: "vi" | "en", html: string) {
  const dir = tmpDir("trang");
  const data = tmpDir("trang-data");
  const out = tmpDir("trang-app");
  fs.writeFileSync(path.join(dir, "server.js"), `require("http").createServer((q, r) => {
    if (q.url === "/tai") { r.setHeader("content-disposition", "attachment; filename=a.bin"); return r.end("x"); }
    r.setHeader("content-type", "text/html; charset=utf-8");
    if (q.url === "/cham") return setTimeout(() => r.end("<p>đến nơi</p>"), 2000);
    r.end(q.url === "/dev/xem" ? require("fs").readFileSync("src/trang.html") : ${JSON.stringify(html)});
  }).listen(0, "127.0.0.1", function () { console.log(this.address().port); });`);
  const srv = spawn(process.execPath, ["server.js"], { cwd: dir, stdio: ["ignore", "pipe", "inherit"] });
  const port = Number(await new Promise<string>((r) => srv.stdout.once("data", (d) => r(String(d)))));
  await build({ entryPoints: [path.join(ROOT, "test/preview/e2e/harness.ts")], outfile: path.join(out, "main.js"),
    bundle: true, platform: "node", format: "cjs", target: "node22", external: ["electron"], logLevel: "warning" });
  fs.writeFileSync(path.join(out, "package.json"), '{"name":"synchro-thu","main":"main.js"}');
  fs.symlinkSync(path.join(ROOT, "dist"), path.join(out, "dist"));
  const el = await _electron.launch({ executablePath: createRequire(import.meta.url)("electron") as unknown as string,
    args: [out], env: { ...process.env, HARNESS_DATA: data, HARNESS_DIR: dir, HARNESS_LANG: lang,
      HARNESS_WEB: `http://127.0.0.1:${port}` } });
  if (process.env.PREVIEW_LOG) { el.process().stderr!.pipe(process.stderr); el.process().stdout!.pipe(process.stderr); }
  const t = <R, A>(f: (t: T, a: A) => R | Promise<R>, a?: A) =>
    el.evaluate((_e, q) => (0, eval)(`(${q.f})`)((globalThis as unknown as G).__t, q.a),
      { f: f.toString(), a }) as Promise<R>;
  const until = async <R>(f: () => R | Promise<R>, what: string): Promise<NonNullable<R>> => {
    for (let i = 0; i < 80; i++) {
      const v = await f();
      if (v) return v as NonNullable<R>;
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error(`Hết giờ chờ: ${what}`);
  };
  await until(() => t((x) => !!x), "app dựng xong");
  return {
    dir, data, srv, port, t, until,
    tool: (n: string, i: Record<string, unknown> = {}) => t((x, q: [string, unknown]) => x.tool(q[0], q[1]),
      [n, i] as [string, unknown]),
    find: (part: string) => until(() => el.windows().find((w) => w.url().includes(part)), part)
      .catch((e: Error) => { throw new Error(`${e.message}; đang mở: ${el.windows().map((w) => w.url()).join(", ")}`);
        }),
    /** Trang web có đang hiện trong cửa sổ không. */
    shown: () => t((x) => x.win.contentView.children.some((v) => v.getVisible()
      && (v as Electron.WebContentsView).webContents.getURL().includes("/xem"))),
    /** Bề ngang của khung, và giao diện sáng tối. */
    look: (dark: boolean, width: number) => t((x, a: [boolean, number]) => x.look(a), [dark, width] as [boolean,
      number]),
    /** Ảnh cả cửa sổ: ghép ảnh từng view theo đúng vị trí và thứ tự chồng. */
    async shot(name: string) {
      if (!SHOTS) return;
      fs.mkdirSync(SHOTS, { recursive: true });
      // Đợi giao diện vẽ xong lần đổi vừa rồi (nền sáng tối, chuyển động), không thì ảnh là hình cũ.
      await new Promise((ok) => { setTimeout(ok, 500); });
      const got = await t(async (x) => Promise.all(x.win.contentView.children.filter((v) => v.getVisible())
        .map(async (v) => {
          // Máy đang nặng thì bộ dựng hình có lúc từ chối: xin lại, ảnh không phải thứ đang được kiểm.
          const take = (n: number): Promise<Electron.NativeImage> => (v as Electron.WebContentsView).webContents
            .capturePage().catch((e: Error) => { if (!n) throw e;
              return new Promise<void>((r) => setTimeout(r, 400)).then(() => take(n - 1)); });
          return { b: v.getBounds(), png: (await take(5)).toPNG().toString("base64") };
        })));
      const sharp = createRequire(path.join(ROOT, "../package.json"))("sharp");
      await sharp({ create: { width: 1280, height: 820, channels: 4, background: "#ddd" } })
        .composite(await Promise.all(got.filter((g) => g.b.width && g.b.height).map(async (g) => ({ left: g.b.x,
          top: g.b.y, input: await sharp(Buffer.from(g.png, "base64")).resize(g.b.width, g.b.height).png()
            .toBuffer() })))).png().toFile(path.join(SHOTS, `${name}.png`));
    },
    async close() {
      srv.kill();
      await el.close();
      for (const d of [dir, data, out]) fs.rmSync(d, { recursive: true, force: true });
    },
  };
}
