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
import { run } from "../../src/xcode/run";
import { Xcode } from "../../src/xcode/service";
import { grant, SCRIPTS, testCore } from "../agent/helpers";
import { CHROME, noChrome, PanelRig } from "../panelrig";
import { fakeXcode, fixture, sampleProject } from "./fake";

const CHAT = "code-1733300000011";
const SHOTS = process.env.XCODE_SHOTS;
const btn = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: true });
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
    xcode: { places, select: f.select }, showSim: async () => {} });
  const rig = new PanelRig("simulator", CHAT);
  const sent: ComposeRequest[] = [];
  const opened: unknown[] = [];
  let spec: PanelSpec | null = null;
  const view = registerXcode({ lang: () => "vi", mainWindow: () => null, web: () => null, ipc: rig.ipc(),
    panels: { register: (p: PanelSpec) => { spec = p; }, open: (...a: unknown[]) => void opened.push(a),
      close: () => {} },
    compose: (c: ComposeRequest) => void sent.push(c) } as unknown as ShellHooks, t.core, x);
  let told = 0;
  t.core.onState(() => told++);
  await rig.serve();
  const chrome = await chromium.launch({ executablePath: CHROME, headless: true });
  const shot = async (name: string) => {
    if (!SHOTS) return;
    for (const [l, th, w] of [["vi", "light", 420], ["vi", "dark", 420], ["en", "light", 320],
      ["en", "dark", 760]] as const) {
      const q = await rig.open(chrome, l, th, w);
      await q.waitForFunction(() => !/Đang đọc dự án|Reading the project/.test(document.body.innerText));
      await q.waitForTimeout(300);
      assert.ok(await fits(q), `${name} ${l} ${w}: không cuộn ngang`);
      await q.screenshot({ path: path.join(SHOTS, `${name}-${l}-${th}-${w}.png`) });
      await q.context().close();
    }
  };
  try {
    assert.equal(spec!.when?.(), false, "chưa mở đoạn chat nào: không có nút Xcode");
    const p = await rig.open(chrome, "vi", "light", 420);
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
    assert.match(sent[0].text, /`Mau\/ContentView\.swift:10:30` Value of type 'Counter' has no member 'm'/);
    assert.ok(!sent[0].text.includes("Khac"), "chỉ gửi đúng lỗi đã bấm");
    await btn(p, "Sửa hết").click();
    await p.waitForFunction(() => !document.querySelector(".xc-head .btn"));
    assert.match(sent[1].text, /Khac\.swift:4/);
    await p.getByRole("button", { name: /Khac/ }).click();
    await p.getByText("nằm ngoài thư mục đã mở").waitFor();
    await p.getByText("1 cảnh báo").click();
    await p.getByText("Traditional headermap").waitFor();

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
