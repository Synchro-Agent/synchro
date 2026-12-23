// Khung Xcode trong Chrome ẩn, nối với lõi thật và Terminal thật qua đúng các kênh app đăng ký (registerXcode); Xcode
// là bản giả trả bản ghi thật. XCODE_SHOTS=<thư mục>: giữ ảnh các trạng thái ở hai ngôn ngữ, hai giao diện, ba bề
// ngang.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { chromium, type Page } from "playwright-core";
import type { ComposeRequest } from "../../../shared/desktop/webapi";
import type { PanelSpec, ShellHooks } from "../../src/contracts";
import { registerXcode } from "../../src/xcode";
import { Hands } from "../../src/xcode/hands";
import { Live } from "../../src/xcode/live";
import { run } from "../../src/xcode/run";
import { Xcode } from "../../src/xcode/service";
import { Sims } from "../../src/xcode/sim";
import { grant, SCRIPTS, type TestCore, testCore } from "../agent/helpers";
import { CHROME, noChrome, PanelRig } from "../panelrig";
import { fakeXcode, fixture, sampleProject } from "./fake";

const CHAT = "code-1733300000011";
const SOURCE = path.join(process.env.SYNCHRO_DESKTOP_ROOT!, "src/xcode/simdriver");
const SHOTS = process.env.XCODE_SHOTS;
const btn = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: true });
const simsOf = (t: TestCore, x: Xcode) => new Sims({ x, run, env: () => t.core.env(), xcode: () => x.now(),
  cache: path.join(t.dir, "cache"), source: SOURCE, idb: async () => null });
const partsOf = (t: TestCore, x: Xcode) => ({ x, sims: simsOf(t, x), hands: new Hands(),
  live: new Live({ bin: "", xcode: () => x.now() }) });
const until = async (f: () => boolean, ms = 15_000) => {
  for (const end = Date.now() + ms; !f(); await new Promise((r) => setTimeout(r, 30)))
    if (Date.now() > end) throw new Error("chờ quá lâu");
};
const fits = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test("khung Xcode: thiếu Xcode, dựng hỏng, sửa lỗi, dừng, cảnh báo", { skip: noChrome }, async () => {
  const t = testCore({ mode: "auto" });
  const f = fakeXcode();
  const dir = sampleProject();
  const places = ["/khong/co"];
  const x = new Xcode({ run, env: () => t.core.env(), pty: () => t.core.pty(), events: t.core.ptyEvents,
    scripts: SCRIPTS(),
    roots: (c) => t.core.grants.views(c).map((g) => ({ root: g.root, mode: g.mode })), deny: t.core.deny,
    memo: path.join(t.dir, "xcode.json"), cache: path.join(t.dir, "cache"), halt: () => t.core.pause.signal(),
    xcode: { places, select: f.select }, releaseSim: () => {} });
  const rig = new PanelRig("simulator", CHAT);
  const sent: ComposeRequest[] = [];
  const opened: unknown[] = [];
  let spec: PanelSpec | null = null;
  const view = registerXcode({ lang: () => "vi", mainWindow: () => null, web: () => null, ipc: rig.ipc(),
    panels: { register: (p: PanelSpec) => { spec = p; }, open: (...a: unknown[]) => void opened.push(a),
      close: () => {} },
    compose: (c: ComposeRequest) => void sent.push(c) } as unknown as ShellHooks, t.core, partsOf(t, x));
  let told = 0;
  t.core.onState(() => told++);
  await rig.serve();
  const chrome = await chromium.launch({ executablePath: CHROME, headless: true });
  const shot = async (name: string, prep?: (q: Page) => Promise<unknown>) => {
    if (!SHOTS) return;
    for (const [l, th, w] of [["vi", "light", 420], ["vi", "dark", 420], ["en", "light", 320],
      ["en", "dark", 760]] as const) {
      const q = await rig.open(chrome, l, th, w);
      await q.waitForFunction(() => !/Đang đọc dự án|Reading the project/.test(document.body.innerText));
      await prep?.(q);
      await q.waitForTimeout(300);
      assert.ok(await fits(q), `${name} ${l} ${w}: không cuộn ngang`);
      await q.screenshot({ path: path.join(SHOTS, `${name}-${l}-${th}-${w}.png`) });
      await q.context().close();
    }
  };
  try {
    assert.equal(spec!.when?.(), false, "chưa mở đoạn chat nào: không có nút Xcode");
    // Khung vừa mở, app chưa kịp nói đang ở đoạn chat nào: nói đang đọc, không báo nhầm là chưa có thư mục.
    const now = rig.handlers.get("panel:view")!;
    let answer = () => {};
    rig.handlers.set("panel:view", () => new Promise((r) => { answer = () => r({ chat: CHAT }); }));
    const p = await rig.open(chrome, "vi", "light", 420);
    await p.getByText("Đang đọc dự án").first().waitFor();
    assert.equal(await p.getByText("Chưa mở thư mục").count(), 0);
    answer();
    rig.handlers.set("panel:view", now);
    rig.pages.push(p);
    await p.getByText("Chưa có dự án Xcode").or(p.getByText("Cần có Xcode")).first().waitFor();
    await grant(t.core, dir, "rw", CHAT);
    view(CHAT);
    await p.getByText("Cần có Xcode").waitFor();
    assert.ok(await btn(p, "Mở App Store").isVisible());
    assert.equal(await p.getByRole("combobox").count(), 0, "chưa có Xcode thì không có thanh dựng");
    await shot("thieu-xcode");
    assert.equal(spec!.when?.(), true, "thư mục có dự án: có nút Xcode");
    assert.ok(told > 0, "trang được báo để hiện nút");

    places[0] = f.dev;
    f.set("first", "69");
    await btn(p, "Kiểm tra lại").click();
    await p.getByText("Xcode cần bạn đồng ý giấy phép").waitFor();
    f.set("first", "0");
    await btn(p, "Kiểm tra lại").click();
    await p.getByRole("combobox", { name: "Scheme" }).waitFor();
    await p.waitForFunction(() => !/Đang đọc/.test(document.body.innerText));
    const dest = p.getByRole("combobox", { name: "Nơi chạy" });
    assert.match(await dest.evaluate((s: HTMLSelectElement) => s.selectedOptions[0].text), /iPhone 18 Pro · iOS 27\.3/);
    await shot("san-sang");
    await dest.selectOption("generic/platform=iOS Simulator");
    // Chỉ dựng: Chạy và Kiểm thử tắt, Dựng vẫn dùng được.
    await p.waitForFunction(() => [...document.querySelectorAll<HTMLButtonElement>(".xc-acts .btn")]
      .map((b) => b.disabled).join() === "true,false,true");

    // Dựng hỏng: lỗi đầu mở sẵn, có đoạn mã đúng dòng, gửi được vào đúng đoạn chat.
    const two = JSON.parse(fixture("build-failed.json").replaceAll("/tmp/mau/Mau", encodeURI(dir))) as
      { errors: Record<string, string>[] };
    two.errors.push({ ...two.errors[0], message: "Cannot find 'Khac' in scope",
      sourceURL: "file:///Library/Khac.swift#StartingLineNumber=3" });
    f.set("failed", JSON.stringify(two));
    f.set("next", "fail");
    await btn(p, "Dựng").click();
    await p.getByText("2 lỗi").waitFor();
    await p.locator(".xc-code .hit").waitFor();
    assert.match(await p.locator(".xc-code .hit").innerText(), /^10\s+Text\("Số đếm: \\\(c\.m\)"\)$/);
    assert.match(await p.locator(".xc-state").innerText(), /^Có lỗi · \d+ giây$/);
    assert.ok(await p.getByText("Mau/ContentView.swift:10").isVisible(), "đường dẫn gọn theo thư mục");
    assert.ok(await fits(p));
    await shot("co-loi");
    await btn(p, /^Sửa lỗi này: Value of type/).click();
    await p.getByText("Đã gửi vào đoạn chat").waitFor();
    assert.deepEqual([sent[0].chat, sent[0].send], [CHAT, true]);
    assert.match(sent[0].text, /^- Mau\/ContentView\.swift:10:30: Value of type 'Counter' has no member 'm'$/m);
    assert.ok(!sent[0].text.includes("Khac"), "chỉ gửi đúng lỗi đã bấm");
    await btn(p, "Sửa hết").click();
    await p.waitForFunction(() => !document.querySelector(".xc-head .btn"));
    assert.match(sent[1].text, /Khac\.swift:4/);
    await p.getByRole("button", { name: /Khac/ }).click();
    await p.getByText("nằm ngoài thư mục đã mở").waitFor();
    await p.getByText("1 cảnh báo").click();
    await p.getByText("Traditional headermap").waitFor();

    // Nối với Xcode đang mở: hướng dẫn ba bước, nối xong nói rõ có bao nhiêu công cụ.
    let state: Record<string, unknown> = { phase: "off", tools: 0 };
    rig.handlers.set("xcode:bridge", () => state);
    rig.handlers.set("xcode:bridge.on", () => (state = { phase: "ready", tools: 9 }));
    await rig.push("xcode:bridge.changed", null);
    await btn(p, "Nối với Xcode").click();
    await p.getByText("bật Allow External Agents").waitFor();
    await shot("noi-xcode", (q) => q.getByRole("button", { name: /^(Nối với Xcode|Connect to Xcode)$/ }).click());
    await btn(p, "Nối").click();
    await p.getByText("dùng được 9 công cụ của Xcode").waitFor();
    await btn(p, "Nối với Xcode").click();

    // Đang dựng: nhật ký sống, nút Dừng; dừng rồi thì nói đã dừng, không phải lỗi.
    f.set("next", "slow");
    await btn(p, "Dựng").click();
    await p.locator(".xc-log", { hasText: "dòng 3" }).waitFor();
    assert.ok(await btn(p, "Dựng").isDisabled());
    await shot("dang-dung");
    await btn(p, "Mở trong Terminal").click();
    await btn(p, "Dừng").click();
    await p.locator(".xc-state", { hasText: "Đã dừng" }).waitFor();
    assert.equal((opened[0] as [string])[0], "terminal");
    assert.ok((opened[0] as [string, { tab: string }])[1].tab);

    // Model khởi động việc: khung hiện ngay dù không ai bấm ở đây.
    f.set("next", "ok");
    const job = await x.start(CHAT, "build", {}, "model");
    await job.done;
    await p.locator(".xc-state", { hasText: "Dựng xong" }).waitFor();
    f.set("next", "test");
    await dest.selectOption({ label: "iPhone 17 · iOS 27.3" });
    await p.waitForFunction(() => !(document.querySelector(".xc-acts .btn") as HTMLButtonElement).disabled);
    await btn(p, "Kiểm thử").click();
    await p.getByText("5 đạt · 1 hỏng").waitFor();
    await shot("kiem-thu");
    f.set("next", "notreq");
    await btn(p, "Dựng").click();
    await p.getByText("Unable to find a destination").first().waitFor();

    assert.throws(() => rig.handlers.get("xcode:view")!({ chat: "../x" }), /không hợp lệ/);
    await assert.rejects(async () => rig.handlers.get("xcode:stop")!({ chat: CHAT, project: "/khac" }), /không còn/);
    await rig.push("panel:view", { chat: null });
    await p.getByText("Chưa mở thư mục").waitFor();
    view(null);
    assert.equal(spec!.when?.(), false);
  } finally {
    await chrome.close();
    rig.close();
    await t.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("thẻ Thiết bị: xem, chạm, vuốt, gõ, nút, quay, vẽ rồi gửi, máy tắt, máy thật", { skip: noChrome }, async () => {
  const t = testCore({ mode: "auto" });
  const f = fakeXcode();
  const dir = sampleProject();
  await grant(t.core, dir, "rw", CHAT);
  f.set("dests", fixture("showdestinations.txt").replace(/(\t\t\{ platform:iOS,[^\n]*\n)/,
    "$1\t\t{ platform:iOS, arch:arm64, id:00008140-000000000000002C, name:Máy thử }\n"));
  const x = new Xcode({ run, env: () => t.core.env(), pty: () => t.core.pty(), events: t.core.ptyEvents,
    scripts: SCRIPTS(),
    roots: (c) => t.core.grants.views(c).map((g) => ({ root: g.root, mode: g.mode })), deny: t.core.deny,
    memo: path.join(t.dir, "xcode.json"), cache: path.join(t.dir, "cache"), halt: () => t.core.pause.signal(),
    xcode: { places: [f.dev], select: f.select }, releaseSim: () => {} });
  const parts = partsOf(t, x);
  const { sims } = parts;
  const rig = new PanelRig("simulator", CHAT);
  const sent: ComposeRequest[] = [];
  registerXcode({ lang: () => "vi", mainWindow: () => null, web: () => null, ipc: rig.ipc(),
    panels: { register: () => {}, open: () => {}, close: () => {} },
    compose: (c: ComposeRequest) => void sent.push(c) } as unknown as ShellHooks, t.core, parts);
  await rig.serve();
  const chrome = await chromium.launch({ executablePath: CHROME, headless: true });
  const ready = (p: Page) => p.locator(".dv-screen").waitFor();
  const shot = async (name: string, prep: (p: Page) => Promise<unknown>) => {
    if (!SHOTS) return;
    for (const [l, th, w] of [["vi", "light", 420], ["vi", "dark", 420], ["en", "light", 320],
      ["en", "dark", 760]] as const) {
      const q = await rig.open(chrome, l, th, w);
      await q.getByRole("tab").nth(1).click();
      await prep(q);
      await q.waitForTimeout(300);
      assert.ok(await fits(q), `${name} ${l} ${w}: không cuộn ngang`);
      await q.screenshot({ path: path.join(SHOTS, `${name}-${l}-${th}-${w}.png`) });
      await q.context().close();
    }
  };
  try {
    const p = await rig.open(chrome, "vi", "light", 420);
    rig.pages.push(p);
    await p.getByRole("tab", { name: "Thiết bị" }).click();
    await ready(p);
    const box = (await p.locator(".dv-screen").boundingBox())!;
    assert.ok(box.height < 700 && Math.abs(box.width / box.height - 1206 / 2622) < 0.01, JSON.stringify(box));
    // Bấm giữa màn hình là chạm đúng giữa máy.
    await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await p.waitForFunction(() => !document.querySelector(".xc-state")?.textContent);
    await until(() => f.ops().length === 1);
    const tap = f.ops()[0] as { op: string; x: number; y: number };
    assert.ok(tap.op === "tap" && Math.abs(tap.x - 201) < 2 && Math.abs(tap.y - 437) < 2, JSON.stringify(tap));
    await p.mouse.move(box.x + 90, box.y + 400);
    await p.mouse.down();
    await p.mouse.move(box.x + 90, box.y + 100, { steps: 5 });
    await p.mouse.up();
    await until(() => f.ops().at(-1)?.op === "swipe");
    await p.getByLabel("Gõ vào máy…").fill("Bánh mì");
    await p.getByLabel("Gõ vào máy…").press("Enter");
    await until(() => f.ops().at(-1)?.text === "Bánh mì\n");
    assert.equal(f.ops().at(-1)!.secure, true, "chính người dùng gõ");
    await p.waitForFunction(() => !(document.querySelector(".dv-foot input") as HTMLInputElement).value);
    await btn(p, "Màn hình chính").click();
    await until(() => f.ops().at(-1)?.op === "home");
    await btn(p, "Giao diện tối").click();
    await btn(p, "Giao diện sáng").waitFor();
    await btn(p, "Mở liên kết").click();
    await p.getByLabel("Liên kết cần mở").fill("file:///etc");
    await btn(p, "Mở").click();
    await p.getByText("Liên kết không hợp lệ").waitFor();
    await p.getByLabel("Liên kết cần mở").fill("mau://gio-hang");
    await p.getByLabel("Liên kết cần mở").press("Enter");
    await until(() => f.calls().some((c) => c.endsWith("openurl 31C01942-5E44-4B9E-BB6D-40DFBF4BDA96 mau://gio-hang")));
    await btn(p, "Xoay trái").click();
    await p.waitForFunction(() => {
      const c = document.querySelector("canvas")!;
      return c.width === 2622 && c.height === 1206;
    });
    await shot("thiet-bi-ngang", ready);
    await btn(p, "Xoay phải").click();
    await p.waitForFunction(() => document.querySelector("canvas")!.width === 1206);
    await btn(p, "Quay màn hình").click();
    await btn(p, "Dừng quay").waitFor();
    await shot("thiet-bi-quay", ready);
    await btn(p, "Dừng quay").click();
    await p.getByText(/^may-gia-lap-\d+\.mp4$/).waitFor();
    await shot("thiet-bi", async (q) => {
      await ready(q);
      await q.getByRole("button", { name: /^(Thêm|More)$/ }).click();
    });

    // Chụp, vẽ một nét, viết cần sửa gì, gửi: tin vào đúng phiên kèm đường dẫn ảnh có nét vẽ.
    const draw = async (q: Page) => {
      await ready(q);
      await q.getByRole("button", { name: /^(Chụp và vẽ|Capture and mark up)$/ }).click();
      const b = (await q.locator(".dv-screen").boundingBox())!;
      await q.mouse.move(b.x + b.width * 0.1, b.y + b.height * 0.86);
      await q.mouse.down();
      for (const [a, c] of [[0.5, 0.83], [0.92, 0.87], [0.9, 0.94], [0.5, 0.96], [0.1, 0.93], [0.1, 0.86]])
        await q.mouse.move(b.x + b.width * a, b.y + b.height * c, { steps: 4 });
      await q.mouse.up();
      await q.locator("textarea").fill("Nút này to hơn");
    };
    await shot("thiet-bi-ve", draw);
    await draw(p);
    const ops = f.ops().length;
    await btn(p, "Gửi").click();
    await p.getByText("Đã gửi vào đoạn chat").waitFor();
    assert.equal(f.ops().length, ops, "đang vẽ thì không chạm vào máy");
    assert.deepEqual([sent[0].chat, sent[0].send], [CHAT, true]);
    const m = /^(.+)\n\nMàn hình iPhone 18 Pro \(iOS 27\.3\), đã vẽ chỗ cần xem: (\/.+\.png)$/.exec(sent[0].text);
    assert.equal(m?.[1], "Nút này to hơn", sent[0].text);
    assert.equal(path.dirname(m![2]), t.core.draftDir(CHAT));
    assert.ok(fs.statSync(m![2]).size > 50_000);

    await p.getByLabel("Máy", { exact: true }).selectOption({ label: "Máy thử · iPhone 17" });
    await p.getByText("Sẵn sàng. App chạy ngay trên máy").waitFor();
    await p.getByLabel("Máy", { exact: true }).selectOption({ label: "iPad ở nhà · iPad Air" });
    await p.getByText("Chế độ nhà phát triển").waitFor();
    await shot("may-that", (q) => q.locator(".dv-phone").waitFor());
    await p.getByLabel("Máy", { exact: true }).selectOption({ label: "Máy thử · iPhone 17" });
    await btn(p, "Chạy trên máy này").click();
    await p.waitForFunction(() => (document.querySelector("select[aria-label='Nơi chạy']") as HTMLSelectElement)
      ?.selectedOptions[0]?.text.startsWith("Máy thử"));

    await p.getByRole("tab", { name: "Thiết bị" }).click();
    await p.getByLabel("Máy", { exact: true }).selectOption({ label: "iPhone 18 Pro · iOS 27.3" });
    await ready(p);
    await btn(p, "Tắt máy").click();
    await p.getByText("Máy đang tắt").waitFor();
    await shot("thiet-bi-tat", (q) => q.getByRole("button", { name: /^(Bật máy|Start)$/ }).first().waitFor());
    await btn(p, "Bật máy").last().click();
    await ready(p);
    await assert.rejects(async () => rig.handlers.get("sim:reveal")!({ chat: CHAT, file: "/etc/passwd" }), /không còn/);
  } finally {
    await chrome.close();
    rig.close();
    await sims.stopAll({ drivers: true });
    await t.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
