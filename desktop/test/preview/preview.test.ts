// Khung Xem trước trong Electron thật: trang web của một máy chủ dev thật nằm đúng chỗ trống của khung, công cụ của
// model xem, bấm, gõ được mà không động tới con trỏ của người dùng, trang không tự nhảy ra ngoài, không có quyền của
// app. Ảnh cả cửa sổ lưu ở PREVIEW_SHOTS nếu có.
import { build } from "esbuild";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { _electron } from "playwright-core";
import { run } from "../../src/xcode/run";
import { devServers, parseListen } from "../../src/preview/servers";
import { isLocal, typedUrl } from "../../src/preview/url";
import { tmpDir } from "../agent/helpers";

const ROOT = path.resolve(".");
const SHOTS = process.env.PREVIEW_SHOTS ?? "";

test("địa chỉ gõ vào: cổng trần, tên máy, trang ngoài, và thứ không phải web", () => {
  const go = (s: string) => typedUrl(s)?.href ?? null;
  assert.equal(go("3000"), "http://localhost:3000/");
  assert.equal(go(":5173/a?b=1"), "http://localhost:5173/a?b=1");
  assert.equal(go("localhost:8080"), "http://localhost:8080/");
  assert.equal(go("http://0.0.0.0:4000/x"), "http://localhost:4000/x");
  assert.equal(go("example.com/a"), "https://example.com/a");
  assert.equal(go("192.168.1.5:3000"), "http://192.168.1.5:3000/");
  for (const bad of ["", "file:///etc/passwd", "app://local/approval/", "javascript:alert(1)", "xin chào", "abc",
    "http://a:b@localhost/"]) assert.equal(go(bad), null, bad);
  const local = (s: string) => isLocal(new URL(s));
  for (const ok of ["http://localhost:1", "https://127.0.0.1", "http://[::1]:3", "http://app.localhost:3"])
    assert.ok(local(ok), ok);
  for (const no of ["http://localhost.evil.com", "http://127.0.0.1.nip.io", "http://10.0.0.1", "ftp://localhost"])
    assert.ok(!local(no), no);
});

test("danh sách cổng của lsof: gộp theo tiến trình, bỏ cổng trùng IPv4 và IPv6", () => {
  assert.deepEqual(parseListen("p10\ncnode\nf20\nn127.0.0.1:3000\nf21\nn[::1]:3000\nf22\nn*:9229\np11\ncrapportd\n"),
    [{ pid: 10, name: "node", ports: [3000, 9229] }]);
});

const HTML = `<!doctype html><meta charset="utf-8"><title>Cửa hàng</title><style>
body{margin:0;font:16px system-ui;background:#f4f1ea;color:#222}main{padding:28px}h1{font-weight:500}
.ds{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px}
.ds div{background:#fff;border-radius:12px;padding:28px}button,input{font:inherit;padding:9px 14px;margin:4px 8px 4px 0}
</style><main><h1>Cửa hàng thử</h1><button id="b">Thêm vào giỏ</button><input id="i" placeholder="Tìm hàng">
<input id="p" type="password" aria-label="Mật khẩu"><a id="out" href="http://192.0.2.1/ra-ngoai">Ra ngoài</a>
<p id="s"></p><div class="ds">${"<div>Sản phẩm</div>".repeat(12)}</div><div style="height:1600px"></div>
<button id="cuoi">Nút ở cuối</button></main><script>
let n=0;b.onclick=()=>s.textContent="Trong giỏ: "+(++n)+" · rộng "+innerWidth;
cuoi.onclick=()=>s.textContent="đã bấm cuối";
i.onkeydown=(e)=>{if(e.key==="Enter")s.textContent="Tìm: "+i.value};
console.error("Không tải được giá",{ma:7});alert("chặn");s.textContent="sẵn sàng "+typeof window.synchroLocal;
</script>`;

type Out = { content: string; isError?: boolean; images?: { data: string }[]; taint?: boolean;
  perms: { cls: string; key: string; title: string }[] };
type T = { sent: { text: string; chat: string }[]; win: Electron.BaseWindow; view(c: string | null): void;
  look(a: [boolean, number]): void; available(n: string): boolean; tool(n: string, i: unknown): Promise<Out>;
  panels: { showPanel(id: string): boolean; hidePanel(): void; panelOpen(): string | null } };
type G = { __t: T };

/** App thật với một trang do máy chủ dev thật (tiến trình riêng, chạy trong thư mục dự án) trả về. */
async function rig(lang: "vi" | "en") {
  const dir = tmpDir("trang");
  const data = tmpDir("trang-data");
  const out = tmpDir("trang-app");
  fs.writeFileSync(path.join(dir, "server.js"), `require("http").createServer((q, r) => {
    if (q.url === "/tai") { r.setHeader("content-disposition", "attachment; filename=a.bin"); return r.end("x"); }
    r.setHeader("content-type", "text/html"); r.end(${JSON.stringify(HTML)});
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
    find: (part: string) => until(() => el.windows().find((w) => w.url().includes(part)), part),
    /** Trang web có đang hiện trong cửa sổ không. */
    shown: () => t((x) => x.win.contentView.children.some((v) => v.getVisible()
      && (v as Electron.WebContentsView).webContents.getURL().includes("/xem"))),
    /** Ảnh cả cửa sổ: ghép ảnh từng view theo đúng vị trí và thứ tự chồng. */
    async shot(name: string) {
      if (!SHOTS) return;
      fs.mkdirSync(SHOTS, { recursive: true });
      const got = await t(async (x) => Promise.all(x.win.contentView.children.filter((v) => v.getVisible())
        .map(async (v) => ({ b: v.getBounds(), png: (await (v as Electron.WebContentsView).webContents.capturePage())
          .toPNG().toString("base64") }))));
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
test.before(() => { execFileSync(process.execPath, ["scripts/bundle.mjs"], { cwd: ROOT, stdio: "inherit" }); });

test("xem trước trang của dự án: khung, công cụ của model, giới hạn của trang", async () => {
  const r = await rig("vi");
  const { t, until, tool, shot, shown, port, srv } = r;
  try {
    const found = await devServers(run, [r.dir]);
    assert.deepEqual(found.map((s) => s.url), [`http://localhost:${port}`]);
    assert.deepEqual(await devServers(run, [r.data]), [], "máy chủ của thư mục khác không lộ ra");

    // Khung đang đóng: model vẫn mở và xem được trang, khung tự hiện vì không có khung nào khác đang mở.
    await until(() => t((x) => !!x), "app dựng xong");
    assert.ok(await t((x) => x.available("preview_open")));
    const first = await tool("preview_open", { url: `localhost:${port}/xem`, text: true });
    assert.equal(first.isError, undefined, first.content);
    assert.deepEqual(first.perms.map((p) => [p.cls, p.key]), [["simulator", `preview:localhost:${port}`]]);
    assert.match(first.content, /"Cửa hàng"/);
    assert.match(first.content, /Không tải được giá/, "lỗi console tới được model");
    assert.match(first.content, /sẵn sàng undefined/, "trang không thấy API nào của app, alert không treo trang");
    assert.ok(first.taint && first.images![0].data.length > 3000);
    assert.equal(await t((x) => x.panels.panelOpen()), "preview");
    const panel = await r.find("/panels/preview/");
    const page = await r.find("/xem");

    // Trang nằm đúng chỗ trống của khung, dưới thanh địa chỉ.
    const box = await until(async () => {
      const s = await panel.locator(".pv-stage").boundingBox();
      const b = await t((x) => x.win.contentView.children.filter((v) => v.getVisible())
        .map((v) => v.getBounds()).at(-1)!);
      const d = await t((x) => x.win.contentView.children.map((v) => ({ b: v.getBounds(),
        u: (v as Electron.WebContentsView).webContents.getURL() })).find((q) => q.u.includes("/panels/preview/"))!.b);
      return s && b.y === d.y + Math.round(s.y) && b.x === d.x && b.width === Math.round(s.width)
        && b.y + b.height === d.y + d.height ? b : null;
    }, "trang vào đúng chỗ");
    assert.ok(box.height > 400);
    await shot("vua-khung");

    // Bấm bằng tọa độ và bằng tên, gõ, phím, ô mật khẩu, cuộn tới nút ở xa.
    const seen = await tool("preview_look", { elements: true });
    const at = /button "Thêm vào giỏ" @ (\d+),(\d+)/.exec(seen.content)!;
    assert.ok(at, seen.content);
    await tool("preview_click", { x: Number(at[1]), y: Number(at[2]) });
    assert.match(await page.locator("#s").innerText(), /^Trong giỏ: 1/);
    await tool("preview_look", { size: "desktop" });
    const wide = await tool("preview_click", { name: "Thêm vào giỏ" });
    assert.match(wide.content, /ảnh 1280×/);
    assert.equal(await page.locator("#s").innerText(), "Trong giỏ: 2 · rộng 1280", "bấm đúng chỗ khi trang thu nhỏ");
    await shot("may-tinh");
    await tool("preview_look", { size: "phone" });
    const ph = await tool("preview_click", { name: "thêm vào" });
    assert.equal(await page.locator("#s").innerText(), "Trong giỏ: 3 · rộng 390");
    await shot("dien-thoai");
    await tool("preview_click", { name: "Tìm hàng" });
    await tool("preview_type", { text: "áo mưa", key: "Enter" });
    assert.equal(await page.locator("#s").innerText(), "Tìm: áo mưa");
    await tool("preview_type", { text: "ô", clear: true });
    assert.equal(await page.locator("#i").inputValue(), "ô");
    await tool("preview_click", { name: "Mật khẩu" });
    assert.match((await tool("preview_type", { text: "bi-mat" })).content, /ô mật khẩu/);
    assert.equal(await page.locator("#p").inputValue(), "");
    await tool("preview_click", { name: "Nút ở cuối" });
    assert.equal(await page.locator("#s").innerText(), "đã bấm cuối");
    const y = () => page.evaluate(() => scrollY);
    const was = await y();
    await tool("preview_scroll", { dy: -400 });
    assert.equal(await y(), was - 400);
    await tool("preview_look", { size: "fit" });

    // Model không ra ngoài được: bấm liên kết ngoài bị chặn, địa chỉ ngoài bị từ chối.
    const out1 = await tool("preview_click", { name: "Ra ngoài" });
    assert.match(out1.content, /Đã chặn trang tự chuyển sang 192\.0\.2\.1/);
    assert.ok(page.url().includes("/xem"));
    assert.match((await tool("preview_open", { url: "https://example.com" })).content,
      /chỉ mở trang chạy trên máy này/);
    assert.match((await tool("preview_open", { url: "file:///etc/passwd" })).content, /không hợp lệ/);
    // Quyền trình duyệt và tải tệp đều bị chặn.
    assert.equal(await page.evaluate(() => Notification.requestPermission()), "denied");
    assert.equal(await page.evaluate(() => new Promise((r) => navigator.geolocation.getCurrentPosition(() => r(0),
      (e) => r(e.code)))), 1, "vị trí bị từ chối");
    await page.evaluate(() => { location.href = "/tai"; });
    await panel.getByText("Đã chặn trang tải tệp a.bin về máy.").waitFor();
    assert.ok(page.url().includes("/xem"));

    // Người dùng: lỗi console gửi vào đoạn chat, chụp rồi vẽ rồi gửi, trang ẩn khi đang vẽ.
    await panel.getByRole("button", { name: "1 lỗi" }).click();
    await panel.getByText("Không tải được giá").waitFor();
    await shot("loi");
    await panel.getByRole("button", { name: "Sửa hết" }).click();
    await panel.getByText("Đã gửi vào đoạn chat").waitFor();
    assert.match((await t((x) => x.sent[0].text)), /Sửa các lỗi này trên http:\/\/localhost:\d+\/xem:\n\n- Không tải/);
    await panel.getByRole("button", { name: "Chụp và vẽ" }).click();
    const cv = panel.locator(".pv-pic");
    await cv.waitFor();
    await until(async () => !(await shown()), "trang nhường chỗ cho ảnh");
    const c = (await cv.boundingBox())!;
    await panel.mouse.move(c.x + 40, c.y + 60);
    await panel.mouse.down();
    await panel.mouse.move(c.x + 160, c.y + 120, { steps: 6 });
    await panel.mouse.up();
    await shot("ve");
    await panel.getByLabel("Cần sửa gì ở đây?").fill("Nút này to quá");
    await panel.getByRole("button", { name: "Gửi", exact: true }).click();
    await until(shown, "trang hiện lại");
    const msg = await t((x) => x.sent[1].text);
    assert.match(msg,
      /^Nút này to quá\n\nhttp:\/\/localhost:\d+\/xem, rộng \d+px, đã vẽ chỗ cần xem: .*trang-\d+\.png$/);
    assert.ok(fs.statSync(msg.split(": ").at(-1)!).size > 5000);

    // Đóng khung thì trang ẩn nhưng model vẫn xem được; mở lại đúng trang cũ; sang đoạn chat khác thì trống.
    await t((x) => x.panels.hidePanel());
    assert.equal(await shown(), false);
    assert.equal((await tool("preview_look")).isError, undefined);
    await t((x) => x.panels.showPanel("preview"));
    await until(shown, "trang hiện lại khi mở khung");
    await t((x) => x.view("code-2"));
    await panel.getByText("Chưa mở trang nào").waitFor();
    await panel.getByRole("button", { name: new RegExp(`localhost:${port}`) }).waitFor();
    assert.equal(await shown(), false);
    await shot("chua-mo");
    await t((x) => x.view("code-1"));
    await until(shown, "trang của phiên cũ");

    // Máy chủ tắt: nói rõ, không để trang trống.
    srv.kill();
    await panel.getByRole("button", { name: "Tải lại" }).click();
    await panel.getByText("Chưa có máy chủ nào chạy ở địa chỉ này.").waitFor();
    assert.match((await tool("preview_open", { url: String(port) })).content, /Chưa có máy chủ nào/);
    await shot("tat");
  } finally {
    await r.close();
  }
});

test("khung Xem trước ở tiếng Anh, sáng và tối, hẹp và rộng", async () => {
  const r = await rig("en");
  try {
    await r.t((x) => x.panels.showPanel("preview"));
    const panel = await r.find("/panels/preview/");
    const local = new RegExp(`localhost:${r.port}`);
    const check = async (name: string) => {
      const at = await panel.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth,
        vi: [...document.querySelectorAll("#root *")].flatMap((e) => [e.getAttribute("aria-label") ?? "",
          e.childElementCount ? "" : e.textContent ?? ""])
          .filter((s) => /[ăâđêôơưạảấầẩậắằặẹẻẽếềểệỉịọỏốồổộớờởợụủứừửựỳỹ]/i.test(s)) }));
      assert.equal(at.over, 0, `${name}: không cuộn ngang`);
      assert.deepEqual(at.vi.filter((s) => !/Không tải được giá/.test(s)), [], "không sót chữ Việt");
      await r.shot(name);
    };
    await panel.getByRole("button", { name: local }).waitFor();
    await r.t((x) => x.look([false, 326]));
    await panel.waitForTimeout(300);
    await check("en-chua-mo-326");
    await panel.getByLabel("Page address").fill(`${r.port}/xem`);
    await panel.getByLabel("Page address").press("Enter");
    await r.until(r.shown, "trang hiện");
    await panel.getByRole("button", { name: "Problems: 1" }).click();
    for (const [dark, w] of [[true, 326], [true, 766], [false, 426]] as [boolean, number][]) {
      await r.t((x, a) => x.look(a), [dark, w] as [boolean, number]);
      await panel.emulateMedia({ colorScheme: dark ? "dark" : "light" });
      await panel.waitForTimeout(500);
      await check(`en-${dark ? "toi" : "sang"}-${w}`);
    }
  } finally {
    await r.close();
  }
});
