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
import type { Body } from "../../src/xcode/body";
import { Hands } from "../../src/xcode/hands";
import { Live } from "../../src/xcode/live";
import { run } from "../../src/xcode/run";
import { Xcode } from "../../src/xcode/service";
import { Sims } from "../../src/xcode/sim";
import { PLAIN } from "../../ui/panels/simulator/phone";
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
    if (Date.now() > end) throw new Error(`chờ quá lâu: ${f}`);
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
      await q.waitForFunction(() => !/Đang tìm máy|Đang đọc dự án|Finding devices|Reading the project/
        .test(document.body.innerText));
      // Khung mở ra ở thẻ Thiết bị; các ảnh này là của thẻ Dự án.
      const tab = q.getByRole("tab", { name: /^(Dự án|Project)$/ });
      if (await tab.count()) await tab.click();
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
    await p.getByText("Đang tìm máy").first().waitFor();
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
    await p.getByRole("tab", { name: "Dự án" }).click();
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

/** Khung nối với lõi thật; sim: kịch bản của synchro-sim giả, "" là bản không kèm helper (đường ảnh chụp). */
async function deviceRig(sim: string) {
  const t = testCore({ mode: "auto" });
  const f = fakeXcode();
  const dir = sampleProject();
  await grant(t.core, dir, "rw", CHAT);
  f.set("sim", sim);
  f.set("dests", fixture("showdestinations.txt").replace(/(\t\t\{ platform:iOS,[^\n]*\n)/,
    "$1\t\t{ platform:iOS, arch:arm64, id:00008140-000000000000002C, name:Máy thử }\n"));
  const x = new Xcode({ run, env: () => t.core.env(), pty: () => t.core.pty(), events: t.core.ptyEvents,
    scripts: SCRIPTS(),
    roots: (c) => t.core.grants.views(c).map((g) => ({ root: g.root, mode: g.mode })), deny: t.core.deny,
    memo: path.join(t.dir, "xcode.json"), cache: path.join(t.dir, "cache"), halt: () => t.core.pause.signal(),
    xcode: { places: [f.dev], select: f.select }, releaseSim: () => {} });
  const bin = path.join(t.dir, "synchro-sim");
  fs.writeFileSync(bin, `#!/bin/bash\nexec "${process.execPath}" "${path.join(process.env.SYNCHRO_DESKTOP_ROOT!,
    "test/xcode/fakesim.mjs")}" "${f.state}"\n`, { mode: 0o755 });
  const live = new Live({ bin: sim ? bin : "", xcode: () => x.now() });
  const parts = { x, live, hands: new Hands(), sims: new Sims({ x, run, live, env: () => t.core.env(),
    xcode: () => x.now(), cache: path.join(t.dir, "cache"), source: SOURCE, idb: async () => null }) };
  const rig = new PanelRig("simulator", CHAT);
  const sent: ComposeRequest[] = [];
  registerXcode({ lang: () => "vi", mainWindow: () => null, web: () => null, ipc: rig.ipc(),
    panels: { register: () => {}, open: () => {}, close: () => {}, current: () => "simulator" },
    compose: (c: ComposeRequest) => void sent.push(c) } as unknown as ShellHooks, t.core, parts);
  await rig.serve();
  const chrome = await chromium.launch({ executablePath: CHROME, headless: true });
  const close = async () => {
    await chrome.close();
    rig.close();
    await parts.sims.stopAll({ drivers: true });
    await t.close();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { t, f, rig, chrome, sent, parts, close };
}
const lit = (p: Page) => p.locator(".dv-stage.lit").waitFor();
const boxOf = async (p: Page) => (await p.locator(".dv-holder").boundingBox())!;
type Op = Record<string, unknown> & { op: string; p?: number[]; text?: string };

test("thẻ Thiết bị sống: chạm từng điểm, chụm, cuộn, gõ, bộ gõ, nút cứng, nối lại", { skip: noChrome }, async () => {
  const { f, rig, chrome, parts, close } = await deviceRig("jpeg");
  const ops = (op: string) => (f.ops() as Op[]).filter((o) => o.op === op);
  try {
    // Hồ sơ máy trong fixtures không kèm vị trí nút cứng: lấy của máy mẫu.
    const body = rig.handlers.get("sim:body")!;
    rig.handlers.set("sim:body", async (q) => ({ ...(await body(q) as Body), keys: PLAIN.keys }));
    const p = await rig.open(chrome, "vi", "light", 480);
    rig.pages.push(p);
    await lit(p);
    assert.equal(await p.getByRole("tab", { selected: true }).innerText(), "Thiết bị", "mở ra là thấy máy ngay");
    const b = await boxOf(p);
    assert.ok(Math.abs(b.width / b.height - 402 / 874) < 0.002, JSON.stringify(b));
    const at = (x: number, y: number): [number, number] => [b.x + b.width * x, b.y + b.height * y];

    // Mỗi điểm của tay được gửi đi ngay, không gom thành một cú vuốt.
    await p.mouse.move(...at(0.5, 0.8));
    await p.mouse.down();
    await p.mouse.move(...at(0.5, 0.3), { steps: 6 });
    await until(() => ops("touch").length >= 7);
    assert.ok(ops("touch").every((o) => o.phase !== "up"), "chưa nhấc tay thì máy chưa thấy nhấc");
    await p.mouse.up();
    await until(() => ops("touch").at(-1)!.phase === "up");
    const first = ops("touch")[0].p!;
    assert.ok(Math.abs(first[0] - 0.5) < 0.005 && Math.abs(first[1] - 0.8) < 0.005, String(first));
    // Vuốt từ ngoài mép kính vào: điểm đầu bị giữ ở đúng mép.
    f.set("ops", "");
    await p.mouse.move(b.x - 3, b.y + b.height / 2);
    await p.mouse.down();
    await p.mouse.move(...at(0.6, 0.5), { steps: 3 });
    await p.mouse.up();
    await until(() => ops("touch").some((o) => o.phase === "up"));
    assert.equal(ops("touch")[0].p![0], 0);

    // Giữ Option: hai ngón đối xứng qua tâm.
    f.set("ops", "");
    await p.keyboard.down("Alt");
    await p.mouse.move(...at(0.4, 0.4));
    await p.mouse.down();
    await p.mouse.move(...at(0.2, 0.3), { steps: 2 });
    await p.mouse.up();
    await p.keyboard.up("Alt");
    await until(() => ops("touch").at(-1)?.phase === "up");
    const two = ops("touch").at(-1)!.p!;
    assert.deepEqual(two.map((n) => Math.round(n * 100)), [20, 30, 80, 70]);

    f.set("ops", "");
    await p.mouse.move(...at(0.5, 0.5));
    await p.mouse.wheel(0, 120);
    await until(() => ops("scroll").length > 0);
    assert.ok((ops("scroll")[0].dy as number) < 0, "cuộn xuống là nội dung đi lên");
    // Chụm trên bàn di tới trang thành cuộn kèm Ctrl; dừng tay thì hai ngón tự nhấc.
    await p.keyboard.down("Control");
    await p.mouse.wheel(0, -30);
    await p.mouse.wheel(0, -30);
    await p.keyboard.up("Control");
    await until(() => ops("touch").at(-1)?.phase === "up");
    const [a, z] = [ops("touch")[0].p!, ops("touch").at(-1)!.p!];
    assert.ok(a.length === 4 && z[2] - z[0] > a[2] - a[0], "hai ngón xa nhau ra");

    // Gõ thẳng: chữ thường đi ngay, xóa trong từ đang gõ là xóa chữ vừa gửi, hết từ rồi thì Xóa là phím của máy.
    f.set("ops", "");
    await p.mouse.click(...at(0.5, 0.5));
    await p.keyboard.type("An");
    await p.keyboard.press("Backspace");
    await until(() => ops("text").length === 3);
    assert.deepEqual(ops("text").map((o) => [o.text, o.erase ?? 0]), [["A", 0], ["n", 0], ["", 1]]);
    await p.keyboard.press("Backspace");
    await p.keyboard.press("Backspace");
    await until(() => ops("key").length === 2);
    assert.deepEqual(ops("key").map((o) => [o.usage, o.down]), [[0x2a, true], [0x2a, false]]);
    // Bộ gõ xóa chữ vừa gõ rồi thay bằng chữ có dấu: máy nhận cả từ một lần, không thấy các bước ở giữa.
    f.set("ops", "");
    for (const k of ["V", "i", "e", "t"]) await p.keyboard.press(k);
    await p.keyboard.press("Backspace");
    await p.keyboard.press("Backspace");
    await p.keyboard.insertText("ệt");
    await p.locator(".dv-word", { hasText: "Việt" }).waitFor();
    await p.keyboard.press("Space");
    await until(() => ops("text").at(-1)?.text === "Việt ");
    let field = "";
    for (const o of ops("text")) field = field.slice(0, field.length - Number(o.erase ?? 0)) + o.text;
    assert.equal(field, "Việt ");
    assert.equal(ops("key").length, 0, "không phím Xóa nào chen vào");
    assert.ok(await p.locator(".dv-word").isHidden());
    f.set("ops", "");
    const cdp = await p.context().newCDPSession(p);
    await cdp.send("Input.imeSetComposition", { text: "tiê", selectionStart: 3, selectionEnd: 3 });
    await p.getByText("tiê", { exact: true }).waitFor();
    assert.equal(ops("text").length, 0, "đang soạn thì chưa gửi");
    await cdp.send("Input.insertText", { text: "tiếng" });
    await until(() => ops("text").at(-1)?.text === "tiếng");
    await p.keyboard.press("Escape");
    assert.equal(await p.locator(".dv-stage.typing").count(), 0, "Esc trả bàn phím lại cho app");

    // Nút cứng: nhấn xuống và thả ra là hai việc.
    f.set("ops", "");
    await btn(p, "Tăng âm lượng").click();
    await until(() => ops("button").length === 2);
    assert.deepEqual(ops("button").map((o) => [o.page, o.usage, o.down]), [[12, 233, true], [12, 233, false]]);
    await btn(p, "Xoay máy").click();
    await until(() => ops("rotate").length === 1);
    await p.waitForFunction(() => {
      const r = document.querySelector(".dv-holder")!.getBoundingClientRect();
      return r.width > r.height * 2;
    });
    // Cầm ngang: điểm trên hình được quy về màn hình gốc.
    const wide = await boxOf(p);
    f.set("ops", "");
    await p.waitForTimeout(500);
    const side = await boxOf(p);
    assert.ok(side.width <= 480 && side.x >= 0, JSON.stringify([wide, side]));
    await p.mouse.click(side.x + side.width * 0.25, side.y + side.height * 0.1);
    await until(() => ops("touch").length >= 2);
    const raw = ops("touch")[0].p!;
    const turn = parts.live.info("31C01942-5E44-4B9E-BB6D-40DFBF4BDA96")!.turn;
    const want = turn === 90 ? [0.1, 0.75] : [0.9, 0.25];
    assert.ok(raw.every((n, i) => Math.abs(n - want[i]) < 0.01), `${turn}: ${raw}`);
    await btn(p, "Xoay máy").click();
    await p.waitForFunction(() => {
      const r = document.querySelector(".dv-holder")!.getBoundingClientRect();
      return r.height > r.width * 2;
    });

    // Cổng đứt: hình cuối vẫn còn, khung tự nối lại.
    rig.cut();
    await p.waitForTimeout(100);
    assert.equal(await p.locator(".dv-stage.lit").count(), 1);
    f.set("ops", "");
    await until(() => f.ops().some((o) => o.op === "ack"));
    // Model đang chạm: chấm hiện đúng chỗ, một dòng nói đang làm gì, người dùng giành máy rồi trả lại.
    const id = "31C01942-5E44-4B9E-BB6D-40DFBF4BDA96";
    // Người thử vừa chạm máy ở trên: coi như đã buông.
    parts.hands.back(id);
    let done = () => {};
    const step = parts.hands.step(id, CHAT, "Chạm", { signal: new AbortController().signal, onWait: () => {} },
      () => new Promise<void>((r) => { done = r; }));
    await p.getByText("Synchro: Chạm").waitFor();
    await p.mouse.click(...at(0.5, 0.5));
    // Khung hẹp nhất, tiếng Anh dài hơn: câu và nút trả máy vẫn nằm gọn.
    const q = await rig.open(chrome, "en", "light", 320);
    const hand = btn(q, "Hand back to Synchro");
    await hand.waitFor();
    const say = q.locator(".dv-line .dv-say");
    assert.ok(await say.evaluate((e) => e.scrollHeight <= e.clientHeight + 1), await say.innerText());
    // Dòng chữ được vẽ lại mỗi khi có tin mới: đo ngay trong trang để không trúng nút vừa bị thay.
    const at320 = await hand.evaluate((e) => {
      const { x, width } = e.getBoundingClientRect();
      return { x, width };
    });
    assert.ok(at320.x >= 0 && at320.x + at320.width <= 320 && await fits(q), JSON.stringify(at320));
    if (SHOTS) await q.screenshot({ path: path.join(SHOTS, "tra-may-en-320.png") });
    await q.context().close();
    await btn(p, "Trả lại cho Synchro").click();
    done();
    await step;
    // Giữa hai bước vẫn nói Synchro đang dùng máy, nghỉ một lúc thì thôi.
    await p.getByText("Synchro đang dùng máy").waitFor();
    await p.waitForFunction(() => !document.querySelector(".dv-line")!.textContent);
  } finally {
    await close();
  }
});

test("thẻ Thiết bị: ảnh chụp, xoay, quay, vẽ rồi gửi, tắt bật, máy thật, thiếu iOS", { skip: noChrome }, async () => {
  const { t, f, rig, chrome, sent, parts, close } = await deviceRig("");
  const shot = async (name: string, prep: (p: Page) => Promise<unknown>) => {
    if (!SHOTS) return;
    for (const [l, th, w] of [["vi", "light", 420], ["vi", "dark", 420], ["en", "light", 320],
      ["en", "dark", 760]] as const) {
      const q = await rig.open(chrome, l, th, w);
      await prep(q);
      await q.waitForTimeout(500);
      assert.ok(await fits(q), `${name} ${l} ${w}: không cuộn ngang`);
      await q.screenshot({ path: path.join(SHOTS, `${name}-${l}-${th}-${w}.png`) });
      await q.context().close();
    }
  };
  const pickIn = (p: Page) => p.getByLabel("Máy", { exact: true });
  const more = (p: Page) => p.getByRole("button", { name: /^(Thêm|More)$/ }).click();
  try {
    const p = await rig.open(chrome, "vi", "light", 480);
    rig.pages.push(p);
    await lit(p);
    await p.getByText("Đang xem bằng ảnh chụp, chậm hơn").waitFor();
    assert.ok(await p.locator(".dv-line").getAttribute("title"), "nói rõ vì sao");
    const b = await boxOf(p);
    await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await until(() => f.ops().length === 1);
    const tap = f.ops()[0] as { op: string; x: number; y: number };
    assert.ok(tap.op === "tap" && Math.abs(tap.x - 201) < 2 && Math.abs(tap.y - 437) < 2, JSON.stringify(tap));
    await p.mouse.move(b.x + 90, b.y + 400);
    await p.mouse.down();
    await p.mouse.move(b.x + 90, b.y + 100, { steps: 5 });
    await p.mouse.up();
    await until(() => f.ops().at(-1)?.op === "swipe");
    await p.keyboard.insertText("Bánh mì");
    await until(() => f.ops().at(-1)?.text === "Bánh mì");
    assert.equal(f.ops().at(-1)!.secure, true, "chính người dùng gõ");
    await btn(p, "Màn hình chính").click();
    await until(() => f.ops().at(-1)?.op === "home");
    await btn(p, "Giao diện tối").click();
    await btn(p, "Giao diện sáng").waitFor();
    await more(p);
    await p.getByLabel("Liên kết cần mở").fill("file:///etc");
    await btn(p, "Mở").click();
    await p.getByRole("alert").getByText("Liên kết không hợp lệ").waitFor();
    await p.getByLabel("Liên kết cần mở").fill("mau://gio-hang");
    await p.getByLabel("Liên kết cần mở").press("Enter");
    await until(() => f.calls().some((c) => c.endsWith("openurl 31C01942-5E44-4B9E-BB6D-40DFBF4BDA96 mau://gio-hang")));
    await p.locator(".dv-menu").waitFor({ state: "detached" });
    await btn(p, "Xoay máy").click();
    await p.waitForFunction(() => {
      const r = document.querySelector(".dv-holder")!.getBoundingClientRect();
      return r.width > r.height * 2;
    });
    await shot("thiet-bi-ngang", lit);
    await btn(p, "Xoay máy").click();
    await p.waitForFunction(() => {
      const r = document.querySelector(".dv-holder")!.getBoundingClientRect();
      return r.height > r.width * 2;
    });
    await btn(p, "Quay màn hình").click();
    await btn(p, "Dừng quay").waitFor();
    assert.ok(await pickIn(p).isDisabled(), "đang quay thì không đổi máy");
    await p.locator(".dv-clock").waitFor();
    await shot("thiet-bi-quay", lit);
    await btn(p, "Dừng quay").click();
    await p.getByText(/^may-gia-lap-\d+\.mp4$/).waitFor();
    await shot("thiet-bi", async (q) => {
      await lit(q);
      await more(q);
    });

    // Chụp, vẽ một nét, viết cần sửa gì, gửi: tin vào đúng phiên kèm đường dẫn ảnh có nét vẽ.
    const draw = async (q: Page) => {
      await lit(q);
      await q.getByRole("button", { name: /^(Chụp và vẽ|Capture and mark up)$/ }).click();
      await q.locator(".dv-pen").waitFor();
      const r = (await q.locator(".dv-pen").boundingBox())!;
      await q.mouse.move(r.x + r.width * 0.1, r.y + r.height * 0.86);
      await q.mouse.down();
      for (const [x, y] of [[0.5, 0.83], [0.92, 0.87], [0.9, 0.94], [0.5, 0.96], [0.1, 0.93], [0.1, 0.86]])
        await q.mouse.move(r.x + r.width * x, r.y + r.height * y, { steps: 4 });
      await q.mouse.up();
      await q.locator(".dv-note textarea").fill("Nút này to hơn");
    };
    await shot("thiet-bi-ve", draw);
    const ops = f.ops().length;
    await draw(p);
    await btn(p, "Gửi").click();
    await p.getByText("Đã gửi vào đoạn chat").waitFor();
    assert.equal(f.ops().length, ops, "đang vẽ thì không chạm vào máy");
    assert.deepEqual([sent[0].chat, sent[0].send], [CHAT, true]);
    const m = /^(.+)\n\nMàn hình iPhone 18 Pro \(iOS 27\.3\), đã vẽ chỗ cần xem: (\/.+\.png)$/.exec(sent[0].text);
    assert.equal(m?.[1], "Nút này to hơn", sent[0].text);
    assert.equal(path.dirname(m![2]), t.core.draftDir(CHAT));
    const png = fs.readFileSync(m![2]);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1206, 2622], "ảnh gửi đi là cỡ gốc của máy");

    await pickIn(p).selectOption({ label: "Máy thử · iPhone 17" });
    await p.getByText("Sẵn sàng. App chạy ngay trên máy").waitFor();
    await pickIn(p).selectOption({ label: "iPad ở nhà · iPad Air" });
    await p.getByText("Chế độ nhà phát triển").waitFor();
    await shot("may-that", (q) => q.getByRole("button", { name: /^(Kiểm tra lại|Check again)$/ }).waitFor());
    await pickIn(p).selectOption({ label: "Máy thử · iPhone 17" });
    await btn(p, "Chạy trên máy này").click();
    await p.waitForFunction(() => (document.querySelector("select[aria-label='Nơi chạy']") as HTMLSelectElement)
      ?.selectedOptions[0]?.text.startsWith("Máy thử"));

    await p.getByRole("tab", { name: "Thiết bị" }).click();
    await pickIn(p).selectOption({ label: "iPhone 18 Pro · iOS 27.3" });
    await lit(p);
    await more(p);
    await btn(p, "Tắt máy").click();
    await p.getByText("Máy đang tắt").waitFor();
    assert.equal(await btn(p, "Xoay máy").count(), 0, "máy tắt chỉ còn chọn máy và một nút Bật máy");
    await shot("thiet-bi-tat", (q) => q.getByRole("button", { name: /^(Bật máy|Start)$/ }).waitFor());
    const steps: number[] = [];
    parts.x.onBoot((_, n) => void steps.push(n));
    await btn(p, "Bật máy").click();
    await p.locator('[role="progressbar"][aria-valuenow="34"]').waitFor();
    await lit(p);
    assert.deepEqual(steps, [1, 4], "mỗi cụm chữ báo bước sau cùng");
    await assert.rejects(async () => rig.handlers.get("sim:reveal")!({ chat: CHAT, file: "/etc/passwd" }), /không còn/);

    // Chưa có máy giả lập nào: một nút tải iOS, tiến độ ở Terminal.
    const real = rig.handlers.get("sim:view")!;
    rig.handlers.set("sim:view", async (q) => ({ ...(await real(q) as object), list: [], phones: [], udid: null }));
    const q = await rig.open(chrome, "vi", "light", 480);
    await q.getByText("Chưa có máy giả lập").waitFor();
    assert.ok(await btn(q, "Tải iOS").isVisible());
  } finally {
    await close();
  }
});

