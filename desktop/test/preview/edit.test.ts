// Chỉnh thẳng trên trang trong Electron thật: trang tĩnh trong thư mục và trang của máy chủ dev, bằng chuột và bàn phím
// thật. Đo tệp trên đĩa từng ký tự: chỉ đúng chỗ đó đổi. Ngoài thư mục, thư mục chỉ đọc, tệp vừa đổi ở nơi khác thì
// không ghi. Ảnh cả cửa sổ lưu ở PREVIEW_SHOTS nếu có.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import type { Page as Win } from "playwright-core";
import { linked } from "../../src/preview/keep";
import { Sites } from "../../src/preview/site";
import { tmpDir } from "../agent/helpers";
import { bundle, rig } from "./rig";

const PAGE = `<!doctype html>
<html>
<head>
\t<title>Tiệm hoa</title>
\t<link rel="stylesheet" href="/css/hoa.css">
</head>
<body>
\t<h1   class="ten">Tiệm hoa Sớm</h1>
\t<p>Mở cửa từ 7 giờ.</p>
\t<ul><li class="muc">Hồng</li><li class="muc">Cúc</li></ul>
\t<img src="anh/hoa.svg" alt="Hoa" width="80">
</body>
</html>
`;
const CSS = `body { margin: 0; padding: 32px; font: 16px system-ui }
.ten { color: #224433; font-weight: 500 }
@media (prefers-color-scheme: dark) { body { background: #101010; color: #eeeeee } }
`;
const DECK = `<!doctype html><html><head><style>body{margin:0;font:20px system-ui}.slide{width:100vw;height:100vh;padding:60px;box-sizing:border-box}</style></head>
<body><section class="slide"><h2>Một</h2></section><section class="slide"><h2>Hai</h2></section><section class="slide"><h2>Ba</h2></section></body></html>
`;
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#b33"/></svg>';

test.before(bundle);

test("trang tĩnh: chỉ phục vụ tệp công khai trong thư mục đã cấp", async () => {
  const dir = fs.realpathSync(tmpDir("site")), out = fs.realpathSync(tmpDir("ngoai"));
  fs.mkdirSync(path.join(dir, "web/css"), { recursive: true });
  fs.writeFileSync(path.join(dir, "web/index.html"), PAGE);
  fs.writeFileSync(path.join(dir, "web/css/hoa.css"), CSS);
  fs.writeFileSync(path.join(dir, ".env"), "KHOA=1");
  fs.writeFileSync(path.join(dir, "web/khoa.pem"), "x");
  fs.writeFileSync(path.join(out, "rieng.html"), "riêng");
  fs.symlinkSync(path.join(out, "rieng.html"), path.join(dir, "web/lien-ket.html"));
  let on = true;
  const old = new Map([["web/index.html", PAGE.replace("Sớm", "Cũ")]]);
  const s = new Sites(() => on, async (_c, _p, f) => (old.has(f) ? Buffer.from(old.get(f)!) : null));
  const base = s.url("code-1", dir, "web/index.html"), at = (p: string) => base.replace("web/index.html", p);
  const html = await (await s.serve(base)).text();
  assert.match(html, /name="sx-rev"/);
  assert.match(html, /<h1 data-sx-at="\d+"   class="ten">/, "mỗi thẻ mang vị trí của nó trong tệp");
  assert.equal(await (await s.serve(at("css/hoa.css"))).text(), CSS, "địa chỉ bắt đầu bằng / dò từ thư mục của trang");
  assert.equal((await s.serve(at("web"))).status, 302);
  for (const p of [".env", "web/khoa.pem", "web/lien-ket.html", "web/%2e%2e/%2e%2e/rieng.html", "khong-co.html"])
    assert.equal((await s.serve(at(p))).status, 404, p);
  assert.equal((await s.serve(base.replace(/[a-f0-9]{24}/, "0".repeat(24)))).status, 403, "mã lạ");
  const was = s.url("code-1", dir, "web/index.html", "p1");
  assert.notEqual(was, base);
  assert.match(await (await s.serve(was)).text(), /Tiệm hoa Cũ/, "bản ở điểm khôi phục");
  on = false;
  assert.equal((await s.serve(base)).status, 403, "gỡ quyền thư mục thì mã hết tác dụng ngay");
});

const box = async (page: Win, sel: string) => (await page.locator(sel).first().boundingBox())!;
const press = async (page: Win, sel: string) => {
  const b = await box(page, sel);
  await page.mouse.click(b.x + Math.min(b.width / 2, 40), b.y + b.height / 2);
};

test("tệp trang dùng: CSS, JS, hình trong thư mục; bỏ trang ngoài, liên kết thường và icon", () => {
  assert.deepEqual(linked(`<link rel="icon" href="i.png"><link rel="preload stylesheet" href="../css/a%20b.css?v=2">
    <a href="khac.html">x</a><script src="/js/x.js"></script><script src="https://cdn.x/y.js"></script>
    <img src="data:image/png;base64,AA"><img src="anh/1.png"><img src="anh/1.png">`, "trang/p.html"),
  ["css/a b.css", "js/x.js", "trang/anh/1.png"]);
});

test("chỉ lấy tệp khung này được phép mở để lưu thành artifact", async () => {
  const dir = fs.realpathSync(tmpDir("keep")), at = { chat: "c", root: dir, path: "a.html" };
  for (const [f, x] of [["a.html", "<p>a"], [".env", "KHOA=1"], ["../ngoai.css", "b{}"]]) fs.writeFileSync(path.join(
    dir, f), x);
  let open = true;
  const sites = new Sites(() => open, async () => null);
  assert.equal(String(await sites.raw(at, "a.html")), "<p>a");
  assert.equal(await sites.raw(at, ".env"), null);
  assert.equal(await sites.raw(at, "../ngoai.css"), null);
  open = false;
  assert.equal(await sites.raw(at, "a.html"), null, "thư mục đã gỡ quyền");
  fs.rmSync(path.join(dir, "../ngoai.css"));
});

test("chỉnh trang tĩnh, slide và trang của máy chủ dev, đúng từng ký tự trên đĩa", async () => {
  const r = await rig("vi", "<!doctype html><p>trống</p>");
  const { t, until, dir, shot, port } = r;
  const file = path.join(dir, "xem/index.html"), css = path.join(dir, "xem/css/hoa.css");
  const read = (p = file) => fs.readFileSync(p, "utf8");
  const put = (p: string, s: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
  try {
    put(file, PAGE); put(css, CSS); put(path.join(dir, "xem/anh/hoa.svg"), SVG);
    put(path.join(dir, "xem/slide.html"), DECK);
    put(path.join(dir, "xem/co-dinh.html"), DECK.replace("width:100vw;height:100vh", "width:1280px;height:720px"));
    put(path.join(dir, "src/trang.html"), PAGE.replace("/css/hoa.css", "/khong"));
    await t((x) => x.panels.showPanel("preview"));
    const panel = await r.find("/panels/preview/");
    await r.look(false, 860);
    await panel.getByText("xem/index.html").waitFor();
    await shot("chon-trang");
    await panel.getByRole("button", { name: /xem\/index\.html/ }).click();
    const site = () => r.find("synchro-site://");
    let page = await site();
    await page.locator("h1").waitFor();
    assert.equal(await panel.getByLabel("Địa chỉ trang").inputValue(), "xem/index.html", "không lộ địa chỉ nội bộ");
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("h1")!).color), "rgb(34, 68, 51)");

    // Nền tối của trang mà không đổi giao diện của máy.
    await panel.getByRole("button", { name: "Nền trang: theo máy" }).click();
    await panel.getByRole("button", { name: "Nền trang: sáng" }).click();
    await until(() => page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches), "trang sang nền tối");
    await panel.getByRole("button", { name: "Nền trang: tối" }).click();
    await until(() => page.evaluate(() => !matchMedia("(prefers-color-scheme: dark)").matches), "trang về theo máy");

    // Chưa bật chỉnh thì bấm vào trang không chọn gì, và không ghi được.
    await panel.getByRole("button", { name: "Chỉnh trên trang" }).click();
    await panel.getByText("Bấm vào một phần trên trang để chỉnh.").waitFor();
    assert.equal(await page.evaluate(() => "__sx" in window), false, "mã của trang không thấy bộ chỉ phần tử");
    await press(page, "h1");
    const words = panel.locator(".vx-texts textarea");
    await until(async () => (await words.first().inputValue()) === "Tiệm hoa Sớm", "khung chỉnh mở đúng phần đó");
    await shot("chinh-1280");
    await words.first().fill("Tiệm hoa Sương");
    await words.first().blur();
    await until(() => read() === PAGE.replace("Tiệm hoa Sớm", "Tiệm hoa Sương"), "chữ vào tệp, chỗ khác y nguyên");
    // Lớp này còn dùng ở trang khác: người dùng chọn đổi cả hai nơi thì mới sửa luật chung.
    await panel.getByRole("button", { name: "Mọi .ten (2)" }).click();
    const color = panel.locator('.vx-hex[data-prop="color"]');
    await color.fill("#aa3311");
    await color.press("Enter");
    await until(() => read(css) === CSS.replace("#224433", "#aa3311"), "màu vào đúng luật CSS đang quyết định");
    assert.equal(read(), PAGE.replace("Tiệm hoa Sớm", "Tiệm hoa Sương"));

    // Hoàn tác, làm lại.
    await panel.getByRole("button", { name: "Hoàn tác" }).click();
    await until(() => read(css) === CSS, "hoàn tác màu");
    await panel.getByRole("button", { name: "Hoàn tác" }).click();
    await until(() => read() === PAGE, "hoàn tác chữ");
    await panel.getByRole("button", { name: "Làm lại" }).click();
    await until(() => read() === PAGE.replace("Tiệm hoa Sớm", "Tiệm hoa Sương"), "làm lại");

    // Trang vẫn là của người dùng: mã trong trang tự bấm, tự gửi tin thì không ghi được gì.
    const before = read();
    await until(() => page.locator("h1", { hasText: "Sương" }).count().catch(() => 0),
      "trang dựng lại sau khi làm lại");
    await new Promise((k) => setTimeout(k, 500));
    await page.evaluate(() => { document.querySelector("p")!.click();
      dispatchEvent(new MessageEvent("message", { data: { t: "text", i: 0, value: "giả" } })); });
    await new Promise((k) => setTimeout(k, 600));
    assert.equal(read(), before);

    // Tệp đổi ở nơi khác giữa chừng: trang dựng lại, lần chỉnh sau tính từ bản mới.
    put(file, before.replace("Mở cửa từ 7 giờ.", "Mở cửa cả ngày."));
    page = await site();
    await until(() => page.locator("p", { hasText: "cả ngày" }).count(), "trang dựng lại từ tệp mới");
    await press(page, "li");
    await until(async () => (await words.first().inputValue()) === "Hồng", "chọn mục");
    await words.first().fill("Hồng đỏ");
    await words.first().blur();
    await until(() => read() === before.replace("7 giờ.", "cả ngày.").replace("từ cả", "cả").replace(">Hồng<",
      ">Hồng đỏ<"),
      "giữ cả hai thay đổi");

    // Đổi chỗ, ngay trong tệp.
    await panel.getByRole("button", { name: "Ra sau" }).click();
    await until(() => read().includes('<ul><li class="muc">Cúc</li><li class="muc">Hồng đỏ</li></ul>'), "đổi chỗ");

    // Hỏi về phần này: tin kèm ảnh phần tử, đúng tệp.
    await panel.locator(".vx-ask textarea, .vx-ask input").fill("Làm nổi hơn");
    await panel.locator(".vx-ask button").click();
    const msg = await until(() => t((x) => x.sent.at(-1)?.text), "tin tới đoạn chat");
    assert.match(msg, /^Làm nổi hơn/);
    assert.match(msg, /xem\/index\.html/);
    const pic = /Ảnh của phần tử: (.*\.jpg)$/.exec(msg)?.[1];
    assert.ok(pic && fs.statSync(pic).size > 400, "ảnh của phần tử nằm trong thư mục nháp");

    // Thư mục chỉ đọc, đường dẫn ra ngoài: từ chối, không ghi.
    const send = (ch: string, p: Record<string, unknown>) => panel.evaluate(([c, q]) =>
      window.synchroLocal!.invoke(c as string, { chat: "code-1", ...(q as object) }).then(() => "được",
        (e: Error) => e.message),
    [`preview:${ch}`, p] as [string, unknown]);
    const now = await panel.evaluate(() => window.synchroLocal!.invoke("preview:read", { chat: "code-1",
      path: "xem/index.html" })) as { rev: string };
    assert.match(await send("save", { path: "../ngoai.html", text: "x", rev: now.rev, edit: "1" }), /không hợp lệ/);
    assert.match(await send("save", { path: "/etc/hosts", text: "x", rev: now.rev, edit: "1" }), /không hợp lệ/);
    fs.symlinkSync(r.data, path.join(dir, "ra-ngoai"));
    fs.writeFileSync(path.join(r.data, "a.html"), "ngoài");
    assert.match(await send("save", { path: "ra-ngoai/a.html", text: "x", rev: now.rev, edit: "1" }), /không có quyền/);
    assert.equal(fs.readFileSync(path.join(r.data, "a.html"), "utf8"), "ngoài");
    const stay = read();
    await send("save", { path: "xem/index.html", text: "x", rev: "cũ", edit: "1" });
    assert.equal(read(), stay, "tệp đã khác bản vừa đọc thì không ghi");
    await t((x) => x.mode("ro"));
    assert.match(await send("save", { path: "xem/index.html", text: "x", rev: now.rev, edit: "1" }), /chỉ được đọc/);
    await t((x) => x.mode("rw"));
    assert.equal(read(), stay);

    // Xong rồi thì không ghi được nữa.
    await panel.getByRole("button", { name: "Xong" }).click();
    await panel.getByRole("button", { name: "Chỉnh trên trang" }).waitFor();
    assert.match(await send("save", { path: "xem/index.html", text: "x", rev: now.rev, edit: "1" }), /Chưa bật chỉnh/);

    // Các bản: trước khi chỉnh và bây giờ, hai ảnh thật.
    await panel.getByRole("button", { name: "Các bản" }).click();
    await panel.getByRole("button", { name: /Trước khi chỉnh trên trang/ }).last().click();
    await until(async () => await panel.locator(".pv-half img").count() === 2, "hai ảnh");
    const size = await panel.locator(".pv-half img").evaluateAll((l) => l.map((i) =>
      (i as HTMLImageElement).naturalWidth));
    assert.ok(size[0] > 300 && size[0] === size[1], String(size));
    // Ảnh giữ đúng tỉ lệ của trang: ảnh hoa 80 điểm vẫn tròn (đo hàng và cột đỏ quanh tâm).
    const round = await panel.locator(".pv-half img").first().evaluate((el) => {
      const i = el as HTMLImageElement, c = document.createElement("canvas"), g = c.getContext("2d")!;
      c.width = i.naturalWidth; c.height = i.naturalHeight; g.drawImage(i, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data, xs: number[] = [], ys: number[] = [];
      for (let p = 0; p < d.length; p += 4) if (d[p] > 150 && d[p + 1] < 90 && d[p + 2] < 90) {
        xs.push((p / 4) % c.width); ys.push(Math.floor(p / 4 / c.width));
      }
      const span = (l: number[]) => l.reduce((a, b) => Math.max(a, b), 0) - l.reduce((a, b) => Math.min(a, b), 1e9);
      return span(xs) / span(ys);
    });
    assert.ok(Math.abs(round - 1) < 0.06, `ảnh bị kéo méo: ${round}`);
    const same = await panel.locator(".pv-half img").evaluateAll((l) => new Set(l.map((i) =>
      (i as HTMLImageElement).src)).size);
    assert.equal(same, 2, "hai bản khác nhau");
    await shot("so-vach-chia");
    const halves = () => panel.locator(".pv-half").evaluateAll((l) => l.map((x) => x.getBoundingClientRect())
      .sort((a, b) => a.left - b.left).map((r) => [Math.round(r.left), Math.round(r.right)]));
    const over = await halves();
    assert.deepEqual(over[0], over[1], "vạch chia: hai bản chồng khít lên nhau");
    await panel.getByRole("button", { name: "Cạnh nhau" }).click();
    const next = await halves();
    assert.ok(next[0][1] <= next[1][0], `cạnh nhau: hai bản không đè lên nhau ${JSON.stringify(next)}`);
    assert.ok(!await panel.locator(".pv-x").isVisible(), "cạnh nhau thì không còn vạch");
    await shot("so-canh-nhau");
    await panel.getByRole("button", { name: "Về bản hiện tại" }).click();

    // Cỡ riêng, toàn màn hình, Esc.
    await panel.getByLabel("Bề rộng trang").selectOption("own");
    await panel.getByLabel("Bề rộng riêng").fill("512");
    await panel.getByLabel("Bề rộng riêng").press("Enter");
    page = await site();
    await until(() => page.evaluate(() => innerWidth === 512), "trang rộng 512");
    await panel.getByLabel("Bề rộng trang").selectOption("fit");
    await panel.getByRole("button", { name: "Toàn màn hình", exact: true }).click();
    await until(() => panel.evaluate(() => innerWidth === 1280), "khung chiếm cả cửa sổ");
    await shot("toan-man-hinh");
    await t((x) => { for (const type of ["keyDown", "keyUp"] as const) (x.win.contentView.children.find((w) =>
      (w as Electron.WebContentsView).webContents.getURL().startsWith("synchro-site:")) as Electron.WebContentsView)
      .webContents.sendInputEvent({ type, keyCode: "Escape" }); });
    await until(() => panel.evaluate(() => innerWidth < 1000), "Esc ở trang trả khung về chỗ cũ");

    // Đưa lên web: báo trang mở hộp, với tệp đang xem.
    await panel.getByRole("button", { name: "Đưa lên web" }).click();
    assert.equal(await until(() => t((x) => (x.sent.at(-1) as unknown as { ship?: string }).ship), "xin đưa lên web"),
      "xem/index.html");
    // Lưu thành artifact: đúng nội dung trên đĩa, kèm CSS và hình trang dùng; trang Levitate lo phần nhúng và lưu.
    await panel.getByRole("button", { name: "Lưu thành artifact" }).click();
    const keep = await until(() => t((x) => {
      const m = x.sent.at(-1) as unknown as { chat: string; keep?: { path: string; text: string };
        files: { name: string; mime: string; size: number }[] };
      return m.keep ? { chat: m.chat, keep: m.keep, files: m.files.map((f) => [f.name, f.mime, f.size]) } : null;
    }), "xin lưu thành artifact");
    assert.deepEqual(keep, { chat: "code-1", keep: { path: "xem/index.html", text: read() },
      files: [["css/hoa.css", "text/css", Buffer.byteLength(read(css))], ["xem/anh/hoa.svg", "image/svg+xml",
        SVG.length]] });

    // Bộ slide: từng trang, sửa chữ ở slide 2, dấu cách gõ được.
    await panel.getByLabel("Địa chỉ trang").fill("xem/slide.html");
    await panel.getByLabel("Địa chỉ trang").press("Enter");
    await panel.getByText("1 / 3").waitFor();
    await panel.getByRole("button", { name: "Slide sau" }).click();
    await panel.getByText("2 / 3").waitFor();
    await panel.getByRole("button", { name: "Chỉnh trên trang" }).click();
    page = await r.find("slide.html");
    await until(async () => await panel.locator(".vx").count(), "khung chỉnh");
    await press(page, "section:nth-of-type(2) h2");
    await until(async () => (await words.first().inputValue()) === "Hai", "chọn chữ ở slide 2");
    await page.mouse.dblclick((await box(page, "section:nth-of-type(2) h2")).x + 10,
      (await box(page, "section:nth-of-type(2) h2")).y + 12);
    await page.keyboard.press("Meta+A");
    await page.keyboard.type("Trang hai");
    await page.keyboard.press("Enter");
    await until(() => read(path.join(dir, "xem/slide.html")) === DECK.replace(">Hai<", ">Trang hai<"),
      "gõ ngay trên slide");
    await until(async () => (await words.first().inputValue()) === "Trang hai", "khung chỉnh theo chữ vừa gõ");
    await shot("slide");
    await panel.getByRole("button", { name: "Xong" }).click();
    // Slide cỡ cố định rộng hơn khung: thu nhỏ cho thấy trọn trang, trang khác thì trở lại bình thường.
    await panel.getByLabel("Địa chỉ trang").fill("xem/co-dinh.html");
    await panel.getByLabel("Địa chỉ trang").press("Enter");
    page = await r.find("co-dinh.html");
    await until(() => page.evaluate(() => innerWidth >= 1280 && document.documentElement.scrollWidth <= innerWidth),
      "slide 1280 nằm gọn trong khung");
    await shot("slide-co-dinh");
    await panel.getByLabel("Địa chỉ trang").fill("xem/slide.html");
    await panel.getByLabel("Địa chỉ trang").press("Enter");
    page = await r.find("slide.html");
    await until(() => page.evaluate(() => innerWidth < 1200), "trang khác về cỡ của khung");

    // Tệp của trang đang xem đổi đúng lúc trang khác đang mở: việc mở trang đó không bị hủy.
    await panel.getByLabel("Địa chỉ trang").fill(`localhost:${port}/cham`);
    await panel.getByLabel("Địa chỉ trang").press("Enter");
    put(path.join(dir, "xem/slide.html"), `${read(path.join(dir, "xem/slide.html"))}\n`);
    await (await r.find("/cham")).getByText("đến nơi").waitFor();
    // Rồi tệp đổi khi đang xem nó: trang tự dựng lại.
    await panel.getByLabel("Địa chỉ trang").fill("xem/slide.html");
    await panel.getByLabel("Địa chỉ trang").press("Enter");
    page = await r.find("slide.html");
    await page.locator("h2").first().waitFor();
    put(path.join(dir, "xem/slide.html"), read(path.join(dir, "xem/slide.html")).replace(">Một<", ">Trang đầu<"));
    await page.getByText("Trang đầu").waitFor();

    // Trang của máy chủ dev: tìm đúng tệp nguồn theo nội dung.
    const src = read(path.join(dir, "src/trang.html")), twin = path.join(dir, "src/sao.html");
    put(twin, src);
    await panel.getByLabel("Địa chỉ trang").fill(`localhost:${port}/dev/xem`);
    await panel.getByLabel("Địa chỉ trang").press("Enter");
    page = await r.find("/dev/xem");
    await page.locator("h1").waitFor();
    await panel.getByRole("button", { name: "Chỉnh trên trang" }).click();
    await until(async () => await panel.locator(".vx").count(), "khung chỉnh");
    await press(page, "li:nth-of-type(2)");
    await until(async () => (await words.first().inputValue()) === "Cúc", "chọn mục");
    await words.first().fill("Cúc vàng");
    await words.first().blur();
    // Mục này có y hệt ở hai tệp: không đoán, nhờ model, và không tệp nào bị đụng.
    await until(() => t((x) => x.sent.at(-1)?.text.includes("Cúc vàng")), "hai chỗ giống nhau thì nhờ");
    assert.equal(read(path.join(dir, "src/trang.html")), src);
    assert.equal(read(twin), src);
    fs.rmSync(twin);
    await panel.getByRole("button", { name: "Tải lại" }).click();
    await until(async () => (await page.locator("p").innerText()) === "Mở cửa từ 7 giờ.", "trang về như tệp");
    await press(page, "p");
    await until(async () => (await words.first().inputValue()) === "Mở cửa từ 7 giờ.", "chọn lại");
    await words.first().fill("Mở từ 5 giờ.");
    await words.first().blur();
    await until(() => read(path.join(dir, "src/trang.html")).includes("<p>Mở từ 5 giờ.</p>"), "ghi vào tệp nguồn");
    assert.equal(read(path.join(dir, "src/trang.html")), src.replace("Mở cửa từ 7 giờ.", "Mở từ 5 giờ."));
    await panel.getByRole("button", { name: "Xong" }).click();
    await panel.getByRole("button", { name: "Các bản" }).click();
    await panel.getByRole("button", { name: /Bạn chỉnh trên trang/ }).click();
    await until(async () => await panel.locator(".pv-half img").count() === 2,
      "ảnh trước và sau của trang máy chủ dev");

    // Khung hẹp và nền tối: khung chỉnh nằm dưới trang, không tràn ngang.
    await panel.getByRole("button", { name: "Về bản hiện tại" }).click();
    await r.look(true, 420);
    // Bộ điều khiển giữ khung ở nền sáng cho tới khi được bảo.
    await panel.emulateMedia({ colorScheme: "dark" });
    await panel.getByRole("button", { name: "Chỉnh trên trang" }).click();
    await until(async () => await panel.locator(".vx").count(), "khung chỉnh");
    await press(await r.find("/dev/xem"), "h1");
    await until(async () => (await words.first().inputValue()).startsWith("Tiệm hoa"), "chọn tiêu đề");
    const wide = await panel.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `tràn ngang ${wide}px`);
    const [st, sd] = await Promise.all([".pv-stage", ".pv-side"].map((q) => panel.locator(q).boundingBox()));
    assert.ok(sd!.y >= st!.y + st!.height - 1 && sd!.width > 380, "khung chỉnh nằm dưới");
    await shot("hep-toi");
  } catch (e) {
    await shot("luc-hong");
    throw e;
  } finally {
    await r.close();
  }
});
